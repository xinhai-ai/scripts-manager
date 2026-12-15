import { createReadStream } from 'fs';
import { stat } from 'fs/promises';
import { Readable } from 'stream';
import { NextRequest, NextResponse } from 'next/server';
import { handleApiError, jsonNoStore } from '@/lib/api-response';
import { getAdminSessionFromRequest } from '@/lib/dal';
import { allowPublicScriptAccess } from '@/lib/env';
import { prisma } from '@/lib/prisma';
import { verifySignature } from '@/lib/signing';
import { buildContentDisposition, resolveSafeUploadPath } from '@/lib/storage';
import { uuidSchema } from '@/lib/validators';

export const runtime = 'nodejs';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id: rawId } = await params;
    const id = uuidSchema.parse(rawId);

    const { searchParams } = request.nextUrl;
    const querySig = verifySignature(
      `file:${id}`,
      searchParams.get('exp'),
      searchParams.get('sig')
    );

    const headerSig = verifySignature(
      'file:*',
      request.headers.get('x-file-exp'),
      request.headers.get('x-file-sig')
    );

    const adminSession =
      querySig.valid || headerSig.valid || allowPublicScriptAccess()
        ? null
        : await getAdminSessionFromRequest(request);

    const authorized =
      querySig.valid ||
      headerSig.valid ||
      allowPublicScriptAccess() ||
      Boolean(adminSession);

    if (!authorized) {
      return jsonNoStore(
        { error: 'Unauthorized', code: 'UNAUTHORIZED' },
        { status: 401 }
      );
    }

    const file = await prisma.uploadedFile.findUnique({
      where: { id },
    });

    if (!file) {
      return jsonNoStore(
        { error: 'File not found', code: 'NOT_FOUND' },
        { status: 404 }
      );
    }

    const filepath = resolveSafeUploadPath(file.filename);

    let fileStat;
    try {
      fileStat = await stat(filepath);
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
        return jsonNoStore(
          { error: 'File not found on disk', code: 'NOT_FOUND' },
          { status: 404 }
        );
      }
      throw err;
    }

    if (!fileStat.isFile()) {
      return jsonNoStore(
        { error: 'File not found on disk', code: 'NOT_FOUND' },
        { status: 404 }
      );
    }

    const stream = createReadStream(filepath);
    const webStream = Readable.toWeb(stream) as unknown as ReadableStream;

    return new NextResponse(webStream, {
      status: 200,
      headers: {
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': buildContentDisposition(file.originalName),
        'Content-Length': String(fileStat.size),
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': 'sandbox',
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (error) {
    return handleApiError(error, 'files/download');
  }
}
