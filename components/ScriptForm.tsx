'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useLanguage } from '@/contexts/LanguageContext';
import { SCRIPT_TEMPLATES, type ScriptTemplateKey } from '@/lib/script-templates';
import type { TranslationKey } from '@/lib/i18n';

export interface ScriptCategoryOption {
  id: string;
  name: string;
}

export interface EditableScriptData {
  id: string;
  name: string;
  description: string | null;
  content: string;
  categoryId: string | null;
  requireAdmin: boolean;
  bypassExecutionPolicy: boolean;
}

interface ScriptFormProps {
  mode: 'create' | 'edit';
  categories: ScriptCategoryOption[];
  appUrl: string;
  initialScript?: EditableScriptData;
}

const TEMPLATE_BUTTONS: ReadonlyArray<{
  key: ScriptTemplateKey;
  labelKey: TranslationKey;
}> = [
  { key: 'executeCommand', labelKey: 'cmdExecuteCommand' },
  { key: 'downloadAndRun', labelKey: 'cmdDownloadAndRun' },
  { key: 'createFolder', labelKey: 'cmdCreateFolder' },
  { key: 'setEnvVariable', labelKey: 'cmdSetEnvVariable' },
  { key: 'registryEdit', labelKey: 'cmdRegistryEdit' },
  { key: 'serviceControl', labelKey: 'cmdServiceControl' },
];

export function ScriptForm({
  mode,
  categories,
  appUrl,
  initialScript,
}: ScriptFormProps) {
  const router = useRouter();
  const { t } = useLanguage();
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const [name, setName] = useState(initialScript?.name ?? '');
  const [description, setDescription] = useState(initialScript?.description ?? '');
  const [content, setContent] = useState(initialScript?.content ?? '');
  const [categoryId, setCategoryId] = useState(initialScript?.categoryId ?? '');
  const [requireAdmin, setRequireAdmin] = useState(
    initialScript?.requireAdmin ?? false
  );
  const [bypassExecutionPolicy, setBypassExecutionPolicy] = useState(
    initialScript?.bypassExecutionPolicy ?? true
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const insertTemplate = (template: string) => {
    const textarea = textareaRef.current;
    if (!textarea) {
      setContent((prev) => `${prev}${template}`);
      return;
    }

    const startPos = textarea.selectionStart;
    const endPos = textarea.selectionEnd;
    const beforeText = content.substring(0, startPos);
    const afterText = content.substring(endPos);
    const nextContent = `${beforeText}${template}${afterText}`;

    setContent(nextContent);

    const nextCursorPos = startPos + template.length;
    requestAnimationFrame(() => {
      textarea.focus();
      textarea.setSelectionRange(nextCursorPos, nextCursorPos);
    });
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);

    try {
      const endpoint =
        mode === 'edit' && initialScript
          ? `/api/scripts/${initialScript.id}`
          : '/api/scripts';
      const method = mode === 'edit' ? 'PATCH' : 'POST';

      const response = await fetch(endpoint, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          description: description.trim() ? description : null,
          content,
          categoryId: categoryId || null,
          requireAdmin,
          bypassExecutionPolicy,
        }),
      });

      if (response.ok) {
        router.push('/admin');
        router.refresh();
        return;
      }

      let message =
        mode === 'edit' ? t('failedToUpdateScript') : t('failedToCreateScript');
      try {
        const data: { error?: string } = await response.json();
        if (data.error) message = data.error;
      } catch {
        // Use default localized error
      }
      setError(message);
    } catch {
      setError(t('errorOccurred'));
    } finally {
      setSubmitting(false);
    }
  };

  const title = mode === 'edit' ? t('editScript') : t('createNewScript');
  const submitLabel =
    mode === 'edit'
      ? submitting
        ? t('saving')
        : t('saveChanges')
      : submitting
        ? t('creating')
        : t('createScript');

  return (
    <div className="max-w-3xl mx-auto py-6 sm:px-6 lg:px-8">
      <div className="bg-white shadow sm:rounded-lg">
        <div className="px-4 py-5 sm:p-6">
          <h2 className="text-lg font-medium leading-6 text-gray-900 mb-4">
            {title}
          </h2>

          {error && (
            <div
              role="alert"
              className="mb-4 bg-red-50 border border-red-200 text-red-600 px-4 py-3 rounded text-sm"
            >
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="name"
                className="block text-sm font-medium text-gray-700"
              >
                {t('scriptName')}
              </label>
              <input
                type="text"
                id="name"
                required
                maxLength={120}
                className="mt-1 block w-full rounded-md border border-gray-300 px-3 py-2 text-gray-900 shadow-sm focus:border-blue-500 focus:outline-none focus:ring-blue-500 sm:text-sm"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>

            <div>
              <label
                htmlFor="category"
                className="block text-sm font-medium text-gray-700"
              >
                {t('categoryOptional')}
              </label>
              <select
                id="category"
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className="mt-1 block w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-gray-900 shadow-sm focus:border-blue-500 focus:outline-none focus:ring-blue-500 sm:text-sm"
              >
                <option value="">{t('uncategorized')}</option>
                {categories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="description"
                className="block text-sm font-medium text-gray-700"
              >
                {t('descriptionOptional')}
              </label>
              <input
                type="text"
                id="description"
                maxLength={500}
                className="mt-1 block w-full rounded-md border border-gray-300 px-3 py-2 text-gray-900 shadow-sm focus:border-blue-500 focus:outline-none focus:ring-blue-500 sm:text-sm"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>

            <div>
              <label
                htmlFor="content"
                className="block text-sm font-medium text-gray-700"
              >
                {t('powershellContent')}
              </label>

              <div className="mt-2 mb-2 p-3 bg-gray-50 border border-gray-200 rounded-lg">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <h3 className="text-sm font-medium text-gray-700">
                    {t('quickCommands')}
                  </h3>
                  <span className="text-xs text-gray-500">
                    {t('quickCommandsDesc')}
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {TEMPLATE_BUTTONS.map(({ key, labelKey }) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => insertTemplate(SCRIPT_TEMPLATES[key])}
                      className="px-3 py-1 text-xs bg-white border border-gray-300 rounded hover:bg-gray-100 text-gray-700"
                    >
                      {t(labelKey)}
                    </button>
                  ))}
                </div>
              </div>

              <textarea
                ref={textareaRef}
                id="content"
                required
                rows={15}
                className="mt-1 block w-full rounded-md border border-gray-300 px-3 py-2 font-mono text-sm text-gray-900 shadow-sm focus:border-blue-500 focus:outline-none focus:ring-blue-500"
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder="Write-Host 'Hello, World!'"
              />
            </div>

            <div className="border-t pt-4">
              <h3 className="text-sm font-medium text-gray-900 mb-3">
                {t('scriptOptions')}
              </h3>

              <div className="space-y-3">
                <div className="flex items-start">
                  <div className="flex items-center h-5">
                    <input
                      id="bypassExecutionPolicy"
                      type="checkbox"
                      checked={bypassExecutionPolicy}
                      onChange={(e) => setBypassExecutionPolicy(e.target.checked)}
                      className="h-4 w-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
                    />
                  </div>
                  <div className="ml-3 text-sm">
                    <label
                      htmlFor="bypassExecutionPolicy"
                      className="font-medium text-gray-700"
                    >
                      {t('bypassExecutionPolicy')}
                    </label>
                    <p className="text-gray-500">
                      {t('bypassExecutionPolicyDesc')}
                    </p>
                  </div>
                </div>

                <div className="flex items-start">
                  <div className="flex items-center h-5">
                    <input
                      id="requireAdmin"
                      type="checkbox"
                      checked={requireAdmin}
                      onChange={(e) => setRequireAdmin(e.target.checked)}
                      className="h-4 w-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
                    />
                  </div>
                  <div className="ml-3 text-sm">
                    <label
                      htmlFor="requireAdmin"
                      className="font-medium text-gray-700"
                    >
                      {t('requireAdmin')}
                    </label>
                    <p className="text-gray-500">{t('requireAdminDesc')}</p>
                  </div>
                </div>
              </div>
            </div>

            <div className="border-t pt-4">
              <h3 className="text-sm font-medium text-gray-900 mb-2">
                {t('availableHelpers')}
              </h3>
              <div className="bg-gray-50 p-3 rounded text-sm space-y-3">
                <div>
                  <p className="text-gray-600 mb-1">{t('helperDomainConstant')}</p>
                  <p className="font-mono text-blue-600 mb-1 break-all">
                    {t('helperDomainExample', { domain: appUrl })}
                  </p>
                  <p className="text-xs text-gray-500 italic">
                    {t('helperDomainUsage')}
                  </p>
                </div>
                <div>
                  <p className="text-gray-600 mb-1">{t('helperDownload')}</p>
                  <p className="font-mono text-blue-600 break-all">
                    {t('helperDownloadExample')}
                  </p>
                </div>
                <div>
                  <p className="text-gray-600 mb-1">
                    {t('helperDownloadFromFiles')}
                  </p>
                  <p className="font-mono text-blue-600 break-all">
                    {'Download-File -Url "$domain/api/files/FILE_ID" -OutputPath "C:\\myfile.exe"'}
                  </p>
                </div>
              </div>
            </div>

            <div className="flex justify-end space-x-3 pt-2">
              <Link
                href="/admin"
                className="px-4 py-2 border border-gray-300 rounded-md text-sm font-medium text-gray-700 hover:bg-gray-50"
              >
                {t('cancel')}
              </Link>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 border border-transparent rounded-md shadow-sm text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500 disabled:opacity-50"
              >
                {submitLabel}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
