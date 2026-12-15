import { unlink } from 'fs/promises';
import { NextRequest } from 'next/server';
import { handleApiError, jsonNoStore } from '@/lib/api-response';
import { requireAdminApi } from '@/lib/dal';
import { getMaxUploadSizeBytes } from '@/lib/env';
import { prisma } from '@/lib/prisma';
import {
  buildStoredFilename,
  resolveSafeUploadPath,
  sanitizeOriginalFilename,
  streamFileToDisk,
} from '@/lib/storage';
import { uuidSchema } from '@/lib/validators';

export const runtime = 'nodejs';

export async function GET(request: NextRequest) {
  const auth = await requireAdminApi(request);
  if ('response' in auth) return auth.response;

  try {
    const files = await prisma.uploadedFile.findMany({
      orderBy: { createdAt: 'desc' },
    });

    return jsonNoStore(
      files.map((file) => ({
        id: file.id,
        filename: file.filename,
        originalName: file.originalName,
        size: file.size,
        mimeType: file.mimeType,
        createdAt: file.createdAt,
        url: `/api/files/${file.id}`,
      }))
    );
  } catch (error) {
    return handleApiError(error, 'upload/get');
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireAdminApi(request);
  if ('response' in auth) return auth.response;

  try {
    const formData = await request.formData();
    const entry = formData.get('file');

    if (!entry || !(entry instanceof File)) {
      return jsonNoStore(
        { error: 'No file provided', code: 'VALIDATION_ERROR' },
        { status: 400 }
      );
    }

    const safeOriginalName = sanitizeOriginalFilename(entry.name || 'download.bin');
    const storedFilename = buildStoredFilename(safeOriginalName);
    const destPath = resolveSafeUploadPath(storedFilename);

    const writtenBytes = await streamFileToDisk(
      entry,
      destPath,
      getMaxUploadSizeBytes()
    );

    let uploadedFile;
    try {
      uploadedFile = await prisma.uploadedFile.create({
        data: {
          filename: storedFilename,
          originalName: safeOriginalName,
          mimeType: entry.type || 'application/octet-stream',
          size: writtenBytes,
        },
      });
    } catch (dbError) {
      await unlink(destPath).catch(() => {});
      throw dbError;
    }

    return jsonNoStore(
      {
        id: uploadedFile.id,
        filename: uploadedFile.filename,
        originalName: uploadedFile.originalName,
        mimeType: uploadedFile.mimeType,
        size: uploadedFile.size,
        createdAt: uploadedFile.createdAt,
        url: `/api/files/${uploadedFile.id}`,
      },
      { status: 201 }
    );
  } catch (error) {
    return handleApiError(error, 'upload/post');
  }
}

export async function DELETE(request: NextRequest) {
  const auth = await requireAdminApi(request);
  if ('response' in auth) return auth.response;

  try {
    const id = uuidSchema.parse(request.nextUrl.searchParams.get('id'));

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

    await prisma.uploadedFile.delete({
      where: { id },
    });

    try {
      await unlink(filepath);
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code !== 'ENOENT') {
        console.warn('[api:upload] Failed to remove uploaded file from disk:', err);
      }
    }

    return jsonNoStore({ success: true });
  } catch (error) {
    return handleApiError(error, 'upload/delete');
  }
}
