import { NextRequest } from 'next/server';
import { handleApiError, jsonNoStore } from '@/lib/api-response';
import { requireAdminApi } from '@/lib/dal';
import { prisma } from '@/lib/prisma';
import {
  createScriptSchema,
  updateScriptSchema,
  uuidSchema,
} from '@/lib/validators';

export async function GET(request: NextRequest) {
  const auth = await requireAdminApi(request);
  if ('response' in auth) return auth.response;

  try {
    const idParam = request.nextUrl.searchParams.get('id');

    if (idParam !== null) {
      const id = uuidSchema.parse(idParam);
      const script = await prisma.script.findUnique({
        where: { id },
        include: {
          _count: {
            select: { usages: true },
          },
          category: true,
        },
      });

      if (!script) {
        return jsonNoStore(
          { error: 'Script not found', code: 'NOT_FOUND' },
          { status: 404 }
        );
      }

      return jsonNoStore(script);
    }

    const scripts = await prisma.script.findMany({
      orderBy: { updatedAt: 'desc' },
      include: {
        _count: {
          select: { usages: true },
        },
        category: true,
      },
    });

    return jsonNoStore(scripts);
  } catch (error) {
    return handleApiError(error, 'scripts/get');
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireAdminApi(request);
  if ('response' in auth) return auth.response;

  try {
    const body = await request.json();
    const data = createScriptSchema.parse(body);

    const script = await prisma.script.create({
      data: {
        name: data.name,
        description: data.description ?? '',
        content: data.content,
        categoryId: data.categoryId ?? null,
        requireAdmin: data.requireAdmin,
        bypassExecutionPolicy: data.bypassExecutionPolicy,
      },
      include: {
        _count: {
          select: { usages: true },
        },
        category: true,
      },
    });

    return jsonNoStore(script, { status: 201 });
  } catch (error) {
    return handleApiError(error, 'scripts/post');
  }
}

export async function PATCH(request: NextRequest) {
  const auth = await requireAdminApi(request);
  if ('response' in auth) return auth.response;

  try {
    const body = await request.json();
    const data = updateScriptSchema.parse(body);
    const id = uuidSchema.parse(data.id);

    const script = await prisma.script.update({
      where: { id },
      data: {
        ...(data.name !== undefined && { name: data.name }),
        ...(data.description !== undefined && { description: data.description }),
        ...(data.content !== undefined && { content: data.content }),
        ...(data.categoryId !== undefined && { categoryId: data.categoryId }),
        ...(data.requireAdmin !== undefined && { requireAdmin: data.requireAdmin }),
        ...(data.bypassExecutionPolicy !== undefined && {
          bypassExecutionPolicy: data.bypassExecutionPolicy,
        }),
      },
      include: {
        _count: {
          select: { usages: true },
        },
        category: true,
      },
    });

    return jsonNoStore(script);
  } catch (error) {
    return handleApiError(error, 'scripts/patch');
  }
}

export async function DELETE(request: NextRequest) {
  const auth = await requireAdminApi(request);
  if ('response' in auth) return auth.response;

  try {
    const id = uuidSchema.parse(request.nextUrl.searchParams.get('id'));

    await prisma.script.delete({
      where: { id },
    });

    return jsonNoStore({ success: true });
  } catch (error) {
    return handleApiError(error, 'scripts/delete');
  }
}
