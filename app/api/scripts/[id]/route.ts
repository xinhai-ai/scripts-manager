import { NextRequest } from 'next/server';
import { handleApiError, jsonNoStore } from '@/lib/api-response';
import { requireAdminApi } from '@/lib/dal';
import { prisma } from '@/lib/prisma';
import { updateScriptSchema, uuidSchema } from '@/lib/validators';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminApi(request);
  if ('response' in auth) return auth.response;

  try {
    const { id: rawId } = await params;
    const id = uuidSchema.parse(rawId);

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
  } catch (error) {
    return handleApiError(error, 'scripts/[id]/get');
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
    const data = updateScriptSchema.parse(body);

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
    return handleApiError(error, 'scripts/[id]/patch');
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

    await prisma.script.delete({
      where: { id },
    });

    return jsonNoStore({ success: true });
  } catch (error) {
    return handleApiError(error, 'scripts/[id]/delete');
  }
}
