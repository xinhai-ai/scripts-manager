import { requireAdminPageSession } from '@/lib/dal';
import { getAppUrl, getMaxUploadSizeBytes } from '@/lib/env';
import { prisma } from '@/lib/prisma';
import { FilesClient, type UploadedFileItem } from '@/components/FilesClient';

export const dynamic = 'force-dynamic';

export default async function FilesPage() {
  await requireAdminPageSession();

  const files = await prisma.uploadedFile.findMany({
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      originalName: true,
      mimeType: true,
      size: true,
      createdAt: true,
    },
  });

  const appUrl = getAppUrl();
  const maxUploadBytes = getMaxUploadSizeBytes();

  const serializedFiles: UploadedFileItem[] = files.map((file) => ({
    id: file.id,
    originalName: file.originalName,
    mimeType: file.mimeType,
    size: file.size,
    createdAt: file.createdAt.toISOString(),
  }));

  return (
    <FilesClient
      initialFiles={serializedFiles}
      appUrl={appUrl}
      maxUploadBytes={maxUploadBytes}
    />
  );
}
