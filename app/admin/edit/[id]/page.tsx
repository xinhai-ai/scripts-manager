import { notFound } from 'next/navigation';
import { requireAdminPageSession } from '@/lib/dal';
import { getAppUrl } from '@/lib/env';
import { prisma } from '@/lib/prisma';
import { uuidSchema } from '@/lib/validators';
import { ScriptForm } from '@/components/ScriptForm';

export const dynamic = 'force-dynamic';

interface EditScriptPageProps {
  params: Promise<{ id: string }>;
}

export default async function EditScriptPage({ params }: EditScriptPageProps) {
  await requireAdminPageSession();

  const { id } = await params;
  const parsedId = uuidSchema.safeParse(id);
  if (!parsedId.success) {
    notFound();
  }

  const [script, categories] = await Promise.all([
    prisma.script.findUnique({
      where: { id: parsedId.data },
      select: {
        id: true,
        name: true,
        description: true,
        content: true,
        categoryId: true,
        requireAdmin: true,
        bypassExecutionPolicy: true,
      },
    }),
    prisma.category.findMany({
      orderBy: { order: 'asc' },
      select: {
        id: true,
        name: true,
      },
    }),
  ]);

  if (!script) {
    notFound();
  }

  const appUrl = getAppUrl();

  return (
    <ScriptForm
      mode="edit"
      categories={categories}
      appUrl={appUrl}
      initialScript={script}
    />
  );
}
