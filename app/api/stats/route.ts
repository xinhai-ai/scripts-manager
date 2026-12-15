import { NextRequest } from 'next/server';
import { handleApiError, jsonNoStore } from '@/lib/api-response';
import { requireAdminApi } from '@/lib/dal';
import { prisma } from '@/lib/prisma';

export async function GET(request: NextRequest) {
  const auth = await requireAdminApi(request);
  if ('response' in auth) return auth.response;

  try {
    const usages = await prisma.scriptUsage.findMany({
      include: {
        script: {
          select: {
            name: true,
          },
        },
      },
      orderBy: {
        timestamp: 'desc',
      },
      take: 100,
    });

    return jsonNoStore(usages);
  } catch (error) {
    return handleApiError(error, 'stats/get');
  }
}
