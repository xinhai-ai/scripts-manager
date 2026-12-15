import { requireAdminPageSession } from '@/lib/dal';
import { prisma } from '@/lib/prisma';
import { StatsClient, type ScriptUsageItem } from '@/components/StatsClient';

export const dynamic = 'force-dynamic';

export default async function StatsPage() {
  await requireAdminPageSession();

  const usages = await prisma.scriptUsage.findMany({
    take: 100,
    orderBy: { timestamp: 'desc' },
    include: {
      script: {
        select: {
          name: true,
        },
      },
    },
  });

  const serializedUsages: ScriptUsageItem[] = usages.map((usage) => ({
    id: usage.id,
    scriptName: usage.script.name,
    ip: usage.ip ?? '-',
    timestamp: usage.timestamp.toISOString(),
  }));

  return <StatsClient usages={serializedUsages} />;
}
