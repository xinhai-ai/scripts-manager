import { NextRequest } from 'next/server';
import { handleApiError, jsonNoStore } from '@/lib/api-response';
import { requireAdminApi } from '@/lib/dal';
import { prisma } from '@/lib/prisma';
import { reorderCategoriesSchema } from '@/lib/validators';

export async function POST(request: NextRequest) {
  const auth = await requireAdminApi(request);
  if ('response' in auth) return auth.response;

  try {
    const body = await request.json();
    const { orderedIds } = reorderCategoriesSchema.parse(body);

    if (new Set(orderedIds).size !== orderedIds.length) {
      return jsonNoStore(
        { error: 'orderedIds must not contain duplicates', code: 'VALIDATION_ERROR' },
        { status: 400 }
      );
    }

    await prisma.$transaction(
      orderedIds.map((id, index) =>
        prisma.category.update({
          where: { id },
          data: { order: index },
        })
      )
    );

    const categories = await prisma.category.findMany({
      orderBy: { order: 'asc' },
      include: {
        _count: {
          select: { scripts: true },
        },
      },
    });

    return jsonNoStore({ success: true, categories });
  } catch (error) {
    return handleApiError(error, 'categories/reorder');
  }
}
