import { requireAdminPageSession } from '@/lib/dal';
import { getAppUrl } from '@/lib/env';
import { prisma } from '@/lib/prisma';
import { ScriptForm } from '@/components/ScriptForm';

export const dynamic = 'force-dynamic';

export default async function NewScriptPage() {
  await requireAdminPageSession();

  const categories = await prisma.category.findMany({
    orderBy: { order: 'asc' },
    select: {
      id: true,
      name: true,
    },
  });

  const appUrl = getAppUrl();

  return <ScriptForm mode="create" categories={categories} appUrl={appUrl} />;
}
