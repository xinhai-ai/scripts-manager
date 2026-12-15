import { NextRequest } from 'next/server';
import { handleApiError, jsonNoStore } from '@/lib/api-response';
import { requireAdminApi } from '@/lib/dal';
import { prisma } from '@/lib/prisma';
import {
  createCategorySchema,
  updateCategorySchema,
  uuidSchema,
} from '@/lib/validators';

export async function GET(request: NextRequest) {
  const auth = await requireAdminApi(request);
  if ('response' in auth) return auth.response;

  try {
    const categories = await prisma.category.findMany({
      orderBy: { order: 'asc' },
      include: {
        _count: {
          select: { scripts: true },
        },
      },
    });

    return jsonNoStore(categories);
  } catch (error) {
    return handleApiError(error, 'categories/get');
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireAdminApi(request);
  if ('response' in auth) return auth.response;

  try {
    const body = await request.json();
    const { name } = createCategorySchema.parse(body);

    const existing = await prisma.category.findUnique({
      where: { name },
      select: { id: true },
    });

    if (existing) {
      return jsonNoStore(
        { error: 'Category already exists', code: 'CONFLICT' },
        { status: 409 }
      );
    }

    const maxOrder = await prisma.category.findFirst({
      orderBy: { order: 'desc' },
      select: { order: true },
    });

    const category = await prisma.category.create({
      data: {
        name,
        order: (maxOrder?.order ?? -1) + 1,
      },
      include: {
        _count: {
          select: { scripts: true },
        },
      },
    });

    return jsonNoStore(category, { status: 201 });
  } catch (error) {
    return handleApiError(error, 'categories/post');
  }
}

export async function PATCH(request: NextRequest) {
  const auth = await requireAdminApi(request);
  if ('response' in auth) return auth.response;

  try {
    const body = await request.json();
    const data = updateCategorySchema.parse(body);
    const id = uuidSchema.parse(data.id);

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
    return handleApiError(error, 'categories/patch');
  }
}

export async function DELETE(request: NextRequest) {
  const auth = await requireAdminApi(request);
  if ('response' in auth) return auth.response;

  try {
    const id = uuidSchema.parse(request.nextUrl.searchParams.get('id'));

    await prisma.category.delete({
      where: { id },
    });

    return jsonNoStore({ success: true });
  } catch (error) {
    return handleApiError(error, 'categories/delete');
  }
}
