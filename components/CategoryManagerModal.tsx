'use client';

import { useEffect, useId, useState } from 'react';
import { useLanguage } from '@/contexts/LanguageContext';
import { ConfirmDialog } from '@/components/ConfirmDialog';

export interface CategoryListItem {
  id: string;
  name: string;
  order: number;
  _count: {
    scripts: number;
  };
}

interface CategoryManagerModalProps {
  open: boolean;
  categories: CategoryListItem[];
  onClose: () => void;
  onMutated: () => void;
}

export function CategoryManagerModal({
  open,
  categories,
  onClose,
  onMutated,
}: CategoryManagerModalProps) {
  const { t } = useLanguage();
  const titleId = useId();

  const [newCategoryName, setNewCategoryName] = useState('');
  const [editingCategory, setEditingCategory] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const [pendingDelete, setPendingDelete] = useState<CategoryListItem | null>(null);
  const [categoryError, setCategoryError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !pendingDelete && !busy) {
        event.preventDefault();
        setCategoryError('');
        setEditingCategory(null);
        onClose();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open, pendingDelete, busy, onClose]);

  if (!open) return null;

  const handleClose = () => {
    if (busy) return;
    setCategoryError('');
    setEditingCategory(null);
    setPendingDelete(null);
    onClose();
  };

  const handleCreateCategory = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setCategoryError('');

    const trimmed = newCategoryName.trim();
    if (!trimmed) {
      setCategoryError(t('categoryNameRequired'));
      return;
    }

    setBusy(true);
    try {
      const response = await fetch('/api/categories', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: trimmed }),
      });

      if (response.ok) {
        setNewCategoryName('');
        onMutated();
      } else {
        let message = t('failedToCreateCategory');
        try {
          const data: { error?: string } = await response.json();
          if (data.error) message = data.error;
        } catch {
          // Use default error message
        }
        setCategoryError(message);
      }
    } catch {
      setCategoryError(t('errorOccurred'));
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateCategory = async (id: string, name: string) => {
    setCategoryError('');

    const trimmed = name.trim();
    if (!trimmed) {
      setCategoryError(t('categoryNameRequired'));
      return;
    }

    setBusy(true);
    try {
      const response = await fetch(`/api/categories/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: trimmed }),
      });

      if (response.ok) {
        setEditingCategory(null);
        onMutated();
      } else {
        let message = t('failedToUpdateCategory');
        try {
          const data: { error?: string } = await response.json();
          if (data.error) message = data.error;
        } catch {
          // Use default error message
        }
        setCategoryError(message);
      }
    } catch {
      setCategoryError(t('errorOccurred'));
    } finally {
      setBusy(false);
    }
  };

  const confirmDeleteCategory = async () => {
    if (!pendingDelete) return;

    setCategoryError('');
    setBusy(true);
    try {
      const response = await fetch(`/api/categories/${pendingDelete.id}`, {
        method: 'DELETE',
      });

      if (response.ok) {
        setPendingDelete(null);
        onMutated();
      } else {
        setCategoryError(t('failedToDeleteCategory'));
      }
    } catch {
      setCategoryError(t('errorOccurred'));
    } finally {
      setBusy(false);
    }
  };

  const moveCategory = async (id: string, direction: 'up' | 'down') => {
    const currentIndex = categories.findIndex((c) => c.id === id);
    if (currentIndex === -1) return;

    const targetIndex = direction === 'up' ? currentIndex - 1 : currentIndex + 1;
    if (targetIndex < 0 || targetIndex >= categories.length) return;

    const reordered = [...categories];
    const [moved] = reordered.splice(currentIndex, 1);
    reordered.splice(targetIndex, 0, moved);
    const orderedIds = reordered.map((c) => c.id);

    setCategoryError('');
    setBusy(true);
    try {
      const response = await fetch('/api/categories/reorder', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderedIds }),
      });

      if (response.ok) {
        onMutated();
      } else {
        setCategoryError(t('failedToReorderCategories'));
      }
    } catch {
      setCategoryError(t('failedToReorderCategories'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div
        className="fixed inset-0 z-40 flex items-start justify-center bg-gray-900/50 overflow-y-auto p-4 pt-16 sm:pt-20"
        onClick={(event) => {
          if (event.target === event.currentTarget) {
            handleClose();
          }
        }}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          className="relative w-full max-w-2xl rounded-lg border border-gray-200 bg-white p-5 shadow-xl"
        >
          <div className="flex justify-between items-center mb-4">
            <h3 id={titleId} className="text-lg font-medium text-gray-900">
              {t('categories')}
            </h3>
            <button
              type="button"
              onClick={handleClose}
              aria-label={t('cancel')}
              className="rounded p-1 text-gray-400 hover:text-gray-600 focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>

          {categoryError && (
            <div
              role="alert"
              className="mb-4 bg-red-50 border border-red-200 text-red-600 px-4 py-3 rounded text-sm"
            >
              {categoryError}
            </div>
          )}

          <form onSubmit={handleCreateCategory} className="mb-6">
            <div className="flex space-x-3">
              <input
                type="text"
                value={newCategoryName}
                onChange={(e) => setNewCategoryName(e.target.value)}
                placeholder={t('categoryName')}
                disabled={busy}
                className="flex-1 rounded-md border border-gray-300 px-3 py-2 text-gray-900 shadow-sm focus:border-blue-500 focus:outline-none focus:ring-blue-500 sm:text-sm"
              />
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 bg-blue-600 text-white text-sm font-medium rounded-md hover:bg-blue-700 disabled:opacity-50"
              >
                {t('create')}
              </button>
            </div>
          </form>

          {categories.length === 0 ? (
            <p className="text-gray-500 text-center py-8">{t('noCategoriesYet')}</p>
          ) : (
            <div className="space-y-2 max-h-96 overflow-y-auto">
              {categories.map((category, index) => (
                <div
                  key={category.id}
                  className="flex items-center justify-between p-3 border border-gray-200 rounded-lg hover:bg-gray-50"
                >
                  {editingCategory?.id === category.id ? (
                    <>
                      <input
                        type="text"
                        value={editingCategory.name}
                        onChange={(e) =>
                          setEditingCategory({
                            ...editingCategory,
                            name: e.target.value,
                          })
                        }
                        disabled={busy}
                        aria-label={t('categoryName')}
                        className="flex-1 rounded-md border border-gray-300 px-3 py-1 text-sm text-gray-900"
                        autoFocus
                      />
                      <div className="flex space-x-2 ml-3">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            handleUpdateCategory(editingCategory.id, editingCategory.name)
                          }
                          className="px-3 py-1 text-sm bg-green-600 text-white rounded hover:bg-green-700 disabled:opacity-50"
                        >
                          {t('save')}
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setEditingCategory(null)}
                          className="px-3 py-1 text-sm bg-gray-600 text-white rounded hover:bg-gray-700 disabled:opacity-50"
                        >
                          {t('cancel')}
                        </button>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="flex items-center space-x-3">
                        <div className="flex flex-col space-y-0.5">
                          <button
                            type="button"
                            onClick={() => moveCategory(category.id, 'up')}
                            disabled={busy || index === 0}
                            className="text-gray-400 hover:text-gray-700 disabled:opacity-30 disabled:cursor-not-allowed leading-none p-0.5"
                            title={t('moveUp')}
                            aria-label={`${t('moveUp')}: ${category.name}`}
                          >
                            ▲
                          </button>
                          <button
                            type="button"
                            onClick={() => moveCategory(category.id, 'down')}
                            disabled={busy || index === categories.length - 1}
                            className="text-gray-400 hover:text-gray-700 disabled:opacity-30 disabled:cursor-not-allowed leading-none p-0.5"
                            title={t('moveDown')}
                            aria-label={`${t('moveDown')}: ${category.name}`}
                          >
                            ▼
                          </button>
                        </div>
                        <div>
                          <p className="font-medium text-gray-900">{category.name}</p>
                          <p className="text-sm text-gray-500">
                            {category._count.scripts === 1
                              ? t('scriptsCount', { count: category._count.scripts })
                              : t('scriptsCountPlural', { count: category._count.scripts })}
                          </p>
                        </div>
                      </div>
                      <div className="flex space-x-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            setEditingCategory({ id: category.id, name: category.name })
                          }
                          className="px-3 py-1 text-sm bg-blue-600 text-white rounded hover:bg-blue-700 disabled:opacity-50"
                        >
                          {t('edit')}
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setPendingDelete(category)}
                          className="px-3 py-1 text-sm bg-red-600 text-white rounded hover:bg-red-700 disabled:opacity-50"
                        >
                          {t('delete')}
                        </button>
                      </div>
                    </>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={pendingDelete !== null}
        title={t('confirmTitle')}
        message={
          pendingDelete
            ? pendingDelete._count.scripts > 0
              ? t('confirmDeleteCategory', {
                  name: pendingDelete.name,
                  count: pendingDelete._count.scripts,
                })
              : t('confirmDeleteCategoryEmpty', { name: pendingDelete.name })
            : ''
        }
        confirmLabel={t('delete')}
        cancelLabel={t('cancel')}
        destructive
        busy={busy}
        onConfirm={confirmDeleteCategory}
        onCancel={() => setPendingDelete(null)}
      />
    </>
  );
}
