import { requireAdminPageSession } from '@/lib/dal';
import { getAppUrl } from '@/lib/env';
import { prisma } from '@/lib/prisma';
import {
  AdminScriptsClient,
  type ScriptListItem,
} from '@/components/AdminScriptsClient';
import type { CategoryListItem } from '@/components/CategoryManagerModal';

export const dynamic = 'force-dynamic';

export default async function AdminPage() {
  await requireAdminPageSession();

  const [scripts, categories] = await Promise.all([
    prisma.script.findMany({
      orderBy: { updatedAt: 'desc' },
      include: {
        category: {
          select: {
            id: true,
            name: true,
            order: true,
          },
        },
        _count: {
          select: {
            usages: true,
          },
        },
      },
    }),
    prisma.category.findMany({
      orderBy: { order: 'asc' },
      include: {
        _count: {
          select: {
            scripts: true,
          },
        },
      },
    }),
  ]);

  const appUrl = getAppUrl();

  const serializedScripts: ScriptListItem[] = scripts.map((script) => ({
    id: script.id,
    name: script.name,
    description: script.description,
    category: script.category,
    createdAt: script.createdAt.toISOString(),
    updatedAt: script.updatedAt.toISOString(),
    _count: script._count,
  }));

  const serializedCategories: CategoryListItem[] = categories.map((category) => ({
    id: category.id,
    name: category.name,
    order: category.order,
    _count: category._count,
  }));

  return (
    <AdminScriptsClient
      initialScripts={serializedScripts}
      initialCategories={serializedCategories}
      appUrl={appUrl}
    />
  );
}
