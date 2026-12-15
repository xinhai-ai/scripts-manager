'use client';

import { useMemo, useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useLanguage } from '@/contexts/LanguageContext';
import { useToast } from '@/components/ToastProvider';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import {
  CategoryManagerModal,
  type CategoryListItem,
} from '@/components/CategoryManagerModal';
import type { TranslationKey } from '@/lib/i18n';

export interface ScriptListItem {
  id: string;
  name: string;
  description: string | null;
  category: {
    id: string;
    name: string;
    order: number;
  } | null;
  createdAt: string;
  updatedAt: string;
  _count: {
    usages: number;
  };
}

interface AdminScriptsClientProps {
  initialScripts: ScriptListItem[];
  initialCategories: CategoryListItem[];
  appUrl: string;
}

const TTL_OPTIONS: ReadonlyArray<{ seconds: number; labelKey: TranslationKey }> = [
  { seconds: 900, labelKey: 'ttl15m' },
  { seconds: 3600, labelKey: 'ttl1h' },
  { seconds: 21600, labelKey: 'ttl6h' },
  { seconds: 86400, labelKey: 'ttl24h' },
  { seconds: 604800, labelKey: 'ttl7d' },
];

export function AdminScriptsClient({
  initialScripts,
  initialCategories,
  appUrl,
}: AdminScriptsClientProps) {
  const router = useRouter();
  const { language, t } = useLanguage();
  const { showToast } = useToast();
  const [, startTransition] = useTransition();

  const [showCategoryModal, setShowCategoryModal] = useState(false);
  const [ttlSeconds, setTtlSeconds] = useState<number>(3600);
  const [signingKey, setSigningKey] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ScriptListItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  const directMenuCommand = `iex (irm ${appUrl})`;

  const copyDirectMenuCommand = async () => {
    try {
      await navigator.clipboard.writeText(directMenuCommand);
      showToast(t('commandCopied'), 'success');
    } catch {
      showToast(t('copyFailed'), 'error');
    }
  };

  const refreshData = () => {
    startTransition(() => {
      router.refresh();
    });
  };

  const { uncategorizedScripts, orderedCategorySections } = useMemo(() => {
    const categoryOrderById = new Map(
      initialCategories.map((cat) => [cat.id, cat.order])
    );

    const uncategorized: ScriptListItem[] = [];
    const groupedMap = new Map<
      string,
      { id: string; name: string; order: number; scripts: ScriptListItem[] }
    >();

    for (const script of initialScripts) {
      if (!script.category) {
        uncategorized.push(script);
        continue;
      }

      const existing = groupedMap.get(script.category.id);
      if (existing) {
        existing.scripts.push(script);
      } else {
        groupedMap.set(script.category.id, {
          id: script.category.id,
          name: script.category.name,
          order: categoryOrderById.get(script.category.id) ?? script.category.order,
          scripts: [script],
        });
      }
    }

    const sections = Array.from(groupedMap.values()).sort(
      (a, b) => a.order - b.order || a.name.localeCompare(b.name)
    );

    return {
      uncategorizedScripts: uncategorized,
      orderedCategorySections: sections,
    };
  }, [initialScripts, initialCategories]);

  const copySignedCommand = async (target: 'menu' | 'script', id?: string) => {
    const key = target === 'menu' ? 'menu' : `script:${id ?? ''}`;
    setSigningKey(key);

    try {
      const response = await fetch('/api/sign', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          target === 'menu'
            ? { target: 'menu', ttlSeconds }
            : { target: 'script', id, ttlSeconds }
        ),
      });

      if (!response.ok) {
        showToast(t('copyFailed'), 'error');
        return;
      }

      const data: { command?: string; url?: string } = await response.json();
      const command =
        data.command ?? (data.url ? `iex (irm '${data.url}')` : '');

      if (!command) {
        showToast(t('copyFailed'), 'error');
        return;
      }

      await navigator.clipboard.writeText(command);
      showToast(t('signedCommandCopied'), 'success');
    } catch {
      showToast(t('copyFailed'), 'error');
    } finally {
      setSigningKey(null);
    }
  };

  const confirmDeleteScript = async () => {
    if (!deleteTarget) return;

    setDeleting(true);
    try {
      const response = await fetch(`/api/scripts/${deleteTarget.id}`, {
        method: 'DELETE',
      });

      if (response.ok) {
        setDeleteTarget(null);
        refreshData();
      } else {
        showToast(t('errorOccurred'), 'error');
      }
    } catch {
      showToast(t('errorOccurred'), 'error');
    } finally {
      setDeleting(false);
    }
  };

  const renderScriptItem = (script: ScriptListItem) => (
    <li key={script.id}>
      <div className="px-4 py-4 sm:px-6 hover:bg-gray-50">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex-1 min-w-0">
            <h3 className="text-lg font-medium text-gray-900 truncate">
              {script.name}
            </h3>
            {script.description && (
              <p className="mt-1 text-sm text-gray-600">{script.description}</p>
            )}
            <div className="mt-2 flex items-center text-sm text-gray-500">
              <span>{t('usedTimes', { count: script._count.usages })}</span>
              <span className="mx-2" aria-hidden="true">
                •
              </span>
              <span suppressHydrationWarning>
                {t('updated')}{' '}
                {new Date(script.updatedAt).toLocaleDateString(
                  language === 'zh' ? 'zh-CN' : 'en-US'
                )}
              </span>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={signingKey === `script:${script.id}`}
              onClick={() => copySignedCommand('script', script.id)}
              className="px-3 py-1.5 text-sm bg-green-600 text-white rounded hover:bg-green-700 disabled:opacity-50"
            >
              {t('copySignedCommand')}
            </button>
            <Link
              href={`/admin/edit/${script.id}`}
              className="px-3 py-1.5 text-sm bg-blue-600 text-white rounded hover:bg-blue-700"
            >
              {t('edit')}
            </Link>
            <button
              type="button"
              onClick={() => setDeleteTarget(script)}
              className="px-3 py-1.5 text-sm bg-red-600 text-white rounded hover:bg-red-700"
            >
              {t('delete')}
            </button>
          </div>
        </div>
      </div>
    </li>
  );

  return (
    <div className="max-w-7xl mx-auto py-6 sm:px-6 lg:px-8">
      <div className="px-4 py-6 sm:px-0">
        <div className="flex flex-wrap justify-between items-center gap-4 mb-6">
          <h2 className="text-2xl font-bold text-gray-900">{t('scripts')}</h2>
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <label
                htmlFor="signed-ttl-select"
                className="text-sm font-medium text-gray-700"
              >
                {t('signedLinkTtl')}
              </label>
              <select
                id="signed-ttl-select"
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
            <button
              type="button"
              onClick={() => setShowCategoryModal(true)}
              className="px-4 py-2 bg-gray-700 text-white text-sm font-medium rounded-md hover:bg-gray-800"
            >
              {t('categories')}
            </button>
          </div>
        </div>

        {initialScripts.length > 0 && (
          <div className="mb-6 bg-blue-50 border border-blue-200 rounded-lg p-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div className="flex-1 min-w-0">
                <h3 className="text-sm font-semibold text-blue-900">
                  {t('quickAccess')}
                </h3>
                <p className="mt-1 text-sm text-blue-800">
                  {t('quickAccessDesc')}
                </p>
                <code className="mt-2 block overflow-x-auto bg-white px-3 py-2 rounded border border-blue-200 text-sm font-mono text-gray-900">
                  {directMenuCommand}
                </code>
                <p className="mt-1.5 text-xs text-blue-700">
                  {t('signedModeHint')}
                </p>
              </div>
              <div className="flex flex-wrap sm:flex-col gap-2 shrink-0">
                <button
                  type="button"
                  onClick={copyDirectMenuCommand}
                  className="px-4 py-2 bg-blue-600 text-white text-sm font-medium rounded-md hover:bg-blue-700"
                >
                  {t('copyCommand')}
                </button>
                <button
                  type="button"
                  disabled={signingKey === 'menu'}
                  onClick={() => copySignedCommand('menu')}
                  className="px-4 py-1.5 bg-white text-blue-700 border border-blue-300 text-xs font-medium rounded-md hover:bg-blue-100 disabled:opacity-50"
                >
                  {t('copySignedCommand')}
                </button>
              </div>
            </div>
          </div>
        )}

        {initialScripts.length === 0 ? (
          <div className="text-center py-12 bg-white rounded-lg shadow-sm border border-gray-200">
            <p className="text-gray-600">{t('noScriptsYet')}</p>
          </div>
        ) : (
          <div className="space-y-6">
            {uncategorizedScripts.length > 0 && (
              <div>
                <h3 className="text-lg font-semibold text-gray-700 mb-3 px-1">
                  {t('uncategorized')}
                </h3>
                <div className="bg-white shadow overflow-hidden sm:rounded-md">
                  <ul className="divide-y divide-gray-200">
                    {uncategorizedScripts.map(renderScriptItem)}
                  </ul>
                </div>
              </div>
            )}

            {orderedCategorySections.map((section) => (
              <div key={section.id}>
                <h3 className="text-xl font-semibold text-gray-900 mb-3 px-1">
                  {section.name}
                </h3>
                <div className="bg-white shadow overflow-hidden sm:rounded-md">
                  <ul className="divide-y divide-gray-200">
                    {section.scripts.map(renderScriptItem)}
                  </ul>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <CategoryManagerModal
        open={showCategoryModal}
        categories={initialCategories}
        onClose={() => setShowCategoryModal(false)}
        onMutated={refreshData}
      />

      <ConfirmDialog
        open={deleteTarget !== null}
        title={t('confirmTitle')}
        message={t('confirmDelete')}
        confirmLabel={t('delete')}
        cancelLabel={t('cancel')}
        destructive
        busy={deleting}
        onConfirm={confirmDeleteScript}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
