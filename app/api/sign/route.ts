import { NextRequest } from 'next/server';
import { handleApiError, jsonNoStore } from '@/lib/api-response';
import { requireAdminApi } from '@/lib/dal';
import { getAppUrl } from '@/lib/env';
import { psSingleQuote } from '@/lib/powershell';
import { prisma } from '@/lib/prisma';
import { buildSignedUrl, type SigningScope } from '@/lib/signing';
import { signRequestSchema } from '@/lib/validators';

export async function POST(request: NextRequest) {
  const auth = await requireAdminApi(request);
  if ('response' in auth) return auth.response;

  try {
    const body = await request.json();
    const { target, id, ttlSeconds } = signRequestSchema.parse(body);

    let pathname: string;
    let scope: SigningScope;

    if (target === 'menu') {
      pathname = '/s';
      scope = 'menu:loader';
    } else if (target === 'script') {
      const script = await prisma.script.findUnique({
        where: { id: id! },
        select: { id: true },
      });

      if (!script) {
        return jsonNoStore(
          { error: 'Script not found', code: 'NOT_FOUND' },
          { status: 404 }
        );
      }

      pathname = `/api/run/${script.id}`;
      scope = `run:${script.id}`;
    } else {
      const file = await prisma.uploadedFile.findUnique({
        where: { id: id! },
        select: { id: true },
      });

      if (!file) {
        return jsonNoStore(
          { error: 'File not found', code: 'NOT_FOUND' },
          { status: 404 }
        );
      }

      pathname = `/api/files/${file.id}`;
      scope = `file:${file.id}`;
    }

    const { url, exp } = buildSignedUrl(getAppUrl(), pathname, scope, ttlSeconds);

    return jsonNoStore({
      url,
      exp,
      expiresAt: new Date(exp * 1000).toISOString(),
      ...(target !== 'file' ? { command: `iex (irm ${psSingleQuote(url)})` } : {}),
    });
  } catch (error) {
    return handleApiError(error, 'sign');
  }
}
