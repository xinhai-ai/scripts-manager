import { NextRequest } from 'next/server';
import { handleApiError, jsonNoStore } from '@/lib/api-response';
import { requireAdminApi } from '@/lib/dal';
import { prisma } from '@/lib/prisma';
import { updateCategorySchema, uuidSchema } from '@/lib/validators';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminApi(request);
  if ('response' in auth) return auth.response;

  try {
    const { id: rawId } = await params;
    const id = uuidSchema.parse(rawId);

    const category = await prisma.category.findUnique({
      where: { id },
      include: {
        _count: {
          select: { scripts: true },
        },
      },
    });

    if (!category) {
      return jsonNoStore(
        { error: 'Category not found', code: 'NOT_FOUND' },
        { status: 404 }
      );
    }

    return jsonNoStore(category);
  } catch (error) {
    return handleApiError(error, 'categories/[id]/get');
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminApi(request);
  if ('response' in auth) return auth.response;

  try {
    const { id: rawId } = await params;
    const id = uuidSchema.parse(rawId);
    const body = await request.json();
    const data = updateCategorySchema.parse(body);

    const category = await prisma.category.update({
      where: { id },
      data: {
        ...(data.name !== undefined && { name: data.name }),
        ...(data.order !== undefined && { order: data.order }),
      },
      include: {
        _count: {
          select: { scripts: true },
        },
      },
    });

    return jsonNoStore(category);
  } catch (error) {
    return handleApiError(error, 'categories/[id]/patch');
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminApi(request);
  if ('response' in auth) return auth.response;

  try {
    const { id: rawId } = await params;
    const id = uuidSchema.parse(rawId);

    await prisma.category.delete({
      where: { id },
    });

    return jsonNoStore({ success: true });
  } catch (error) {
    return handleApiError(error, 'categories/[id]/delete');
  }
}
