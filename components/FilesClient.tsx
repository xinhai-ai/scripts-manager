'use client';

import { useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { useLanguage } from '@/contexts/LanguageContext';
import { useToast } from '@/components/ToastProvider';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import type { TranslationKey } from '@/lib/i18n';

export interface UploadedFileItem {
  id: string;
  originalName: string;
  size: number;
  mimeType: string;
  createdAt: string;
}

interface FilesClientProps {
  initialFiles: UploadedFileItem[];
  appUrl: string;
  maxUploadBytes: number;
}

const TTL_OPTIONS: ReadonlyArray<{ seconds: number; labelKey: TranslationKey }> = [
  { seconds: 900, labelKey: 'ttl15m' },
  { seconds: 3600, labelKey: 'ttl1h' },
  { seconds: 21600, labelKey: 'ttl6h' },
  { seconds: 86400, labelKey: 'ttl24h' },
  { seconds: 604800, labelKey: 'ttl7d' },
];

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(2)} KB`;
  if (bytes < 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function FilesClient({
  initialFiles,
  appUrl,
  maxUploadBytes,
}: FilesClientProps) {
  const router = useRouter();
  const { language, t } = useLanguage();
  const { showToast } = useToast();
  const [, startTransition] = useTransition();
  const formRef = useRef<HTMLFormElement>(null);

  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [ttlSeconds, setTtlSeconds] = useState<number>(3600);
  const [signingFileId, setSigningFileId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<UploadedFileItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  const refreshData = () => {
    startTransition(() => {
      router.refresh();
    });
  };

  const handleUpload = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError('');

    const formData = new FormData(e.currentTarget);
    const entry = formData.get('file');
    const file = entry instanceof File ? entry : null;

    if (!file || file.size === 0) {
      setError(t('pleaseSelectFile'));
      return;
    }

    if (file.size > maxUploadBytes) {
      setError(t('fileTooLarge'));
      return;
    }

    setUploading(true);
    try {
      const response = await fetch('/api/upload', {
        method: 'POST',
        body: formData,
      });

      if (response.ok) {
        formRef.current?.reset();
        refreshData();
      } else {
        let message = t('failedToUploadFile');
        try {
          const data: { error?: string } = await response.json();
          if (data.error) message = data.error;
        } catch {
          // Use default localized error
        }
        setError(message);
      }
    } catch {
      setError(t('errorOccurred'));
    } finally {
      setUploading(false);
    }
  };

  const confirmDeleteFile = async () => {
    if (!deleteTarget) return;

    setDeleting(true);
    setError('');
    try {
      const response = await fetch(
        `/api/upload?id=${encodeURIComponent(deleteTarget.id)}`,
        {
          method: 'DELETE',
        }
      );

      if (response.ok) {
        setDeleteTarget(null);
        refreshData();
      } else {
        setError(t('failedToDeleteFile'));
      }
    } catch {
      setError(t('errorOccurred'));
    } finally {
      setDeleting(false);
    }
  };

  const copySignedUrl = async (id: string) => {
    setSigningFileId(id);
    try {
      const response = await fetch('/api/sign', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ target: 'file', id, ttlSeconds }),
      });

      if (!response.ok) {
        showToast(t('copyFailed'), 'error');
        return;
      }

      const data: { url?: string } = await response.json();
      if (!data.url) {
        showToast(t('copyFailed'), 'error');
        return;
      }

      await navigator.clipboard.writeText(data.url);
      showToast(t('urlCopied'), 'success');
    } catch {
      showToast(t('copyFailed'), 'error');
    } finally {
      setSigningFileId(null);
    }
  };

  const usageExample = `Download-File -Url "${appUrl}/api/files/FILE_ID?exp=...&sig=..." -OutputPath "C:\\filename.ext"`;

  return (
    <div className="max-w-7xl mx-auto py-6 sm:px-6 lg:px-8">
      <div className="bg-white shadow sm:rounded-lg mb-6">
        <div className="px-4 py-5 sm:p-6">
          <h2 className="text-lg font-medium leading-6 text-gray-900 mb-4">
            {t('uploadFile')}
          </h2>

          {error && (
            <div
              role="alert"
              className="mb-4 bg-red-50 border border-red-200 text-red-600 px-4 py-3 rounded text-sm"
            >
              {error}
            </div>
          )}

          <form ref={formRef} onSubmit={handleUpload} className="space-y-4">
            <div>
              <label
                htmlFor="file-upload"
                className="block text-sm font-medium text-gray-700 mb-2"
              >
                {t('selectFile')}
              </label>
              <input
                id="file-upload"
                type="file"
                name="file"
                required
                className="block w-full text-sm text-gray-500 file:mr-4 file:py-2 file:px-4 file:rounded-md file:border-0 file:text-sm file:font-medium file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100"
              />
              <p className="mt-1.5 text-xs text-gray-500">
                {t('maxFileSizeHint', { size: formatSize(maxUploadBytes) })}
              </p>
            </div>
            <button
              type="submit"
              disabled={uploading}
              className="px-4 py-2 border border-transparent rounded-md shadow-sm text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500 disabled:opacity-50"
            >
              {uploading ? t('uploading') : t('upload')}
            </button>
          </form>
        </div>
      </div>

      <div className="bg-white shadow sm:rounded-lg">
        <div className="px-4 py-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
            <h2 className="text-lg font-medium leading-6 text-gray-900">
              {t('uploadedFiles')}
            </h2>
            <div className="flex items-center gap-2">
              <label
                htmlFor="file-signed-ttl"
                className="text-sm font-medium text-gray-700"
              >
                {t('signedLinkTtl')}
              </label>
              <select
                id="file-signed-ttl"
                aria-label={t('signedLinkTtl')}
                value={ttlSeconds}
                onChange={(e) => setTtlSeconds(Number(e.target.value))}
                className="rounded-md border border-gray-300 bg-white px-3 py-1.5 text-sm text-gray-900 focus:border-blue-500 focus:outline-none focus:ring-blue-500"
              >
                {TTL_OPTIONS.map((option) => (
                  <option key={option.seconds} value={option.seconds}>
                    {t(option.labelKey)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {initialFiles.length === 0 ? (
            <p className="text-gray-500 text-center py-8">{t('noFilesYet')}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-gray-200">
                <thead className="bg-gray-50">
                  <tr>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                      {t('fileName')}
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                      {t('type')}
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                      {t('size')}
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                      {t('uploaded')}
                    </th>
                    <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">
                      {t('actions')}
                    </th>
                  </tr>
                </thead>
                <tbody className="bg-white divide-y divide-gray-200">
                  {initialFiles.map((file) => (
                    <tr key={file.id}>
                      <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-gray-900">
                        {file.originalName}
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
                        {file.mimeType}
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
                        {formatSize(file.size)}
                      </td>
                      <td
                        className="px-6 py-4 whitespace-nowrap text-sm text-gray-500"
                        suppressHydrationWarning
                      >
                        {new Date(file.createdAt).toLocaleString(
                          language === 'zh' ? 'zh-CN' : 'en-US'
                        )}
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-right text-sm font-medium space-x-3">
                        <button
                          type="button"
                          disabled={signingFileId === file.id}
                          onClick={() => copySignedUrl(file.id)}
                          className="text-blue-600 hover:text-blue-900 disabled:opacity-50"
                        >
                          {t('copyUrl')}
                        </button>
                        <a
                          href={`/api/files/${file.id}`}
                          className="text-green-600 hover:text-green-900"
                          download
                        >
                          {t('download')}
                        </a>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(file)}
                          className="text-red-600 hover:text-red-900"
                        >
                          {t('delete')}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      <div className="bg-blue-50 border border-blue-200 rounded-lg p-4 mt-6">
        <h3 className="text-sm font-medium text-blue-900 mb-2">
          {t('usageInScripts')}
        </h3>
        <p className="text-sm text-blue-700 mb-2">{t('usageInScriptsDesc')}</p>
        <div className="bg-white p-3 rounded text-sm font-mono text-gray-700 overflow-x-auto">
          <p className="text-blue-600">{usageExample}</p>
        </div>
      </div>

      <ConfirmDialog
        open={deleteTarget !== null}
        title={t('confirmTitle')}
        message={t('confirmDeleteFile')}
        confirmLabel={t('delete')}
        cancelLabel={t('cancel')}
        destructive
        busy={deleting}
        onConfirm={confirmDeleteFile}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
