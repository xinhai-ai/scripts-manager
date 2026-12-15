'use client';

import { useEffect } from 'react';
import { useLanguage } from '@/contexts/LanguageContext';

interface AdminErrorProps {
  error: Error & { digest?: string };
  reset: () => void;
}

export default function AdminError({ error, reset }: AdminErrorProps) {
  const { t, language } = useLanguage();

  useEffect(() => {
    console.error('[admin] Route error:', error);
  }, [error]);

  return (
    <div className="max-w-xl mx-auto py-16 px-4">
      <div
        role="alert"
        className="bg-white border border-red-200 rounded-lg shadow-sm p-6 text-center space-y-4"
      >
        <h2 className="text-lg font-semibold text-gray-900">
          {t('errorOccurred')}
        </h2>
        <p className="text-sm text-gray-600">
          {error.message || t('errorOccurred')}
        </p>
        <div>
          <button
            type="button"
            onClick={reset}
            className="px-4 py-2 bg-blue-600 text-white text-sm font-medium rounded-md hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500"
          >
            {language === 'zh' ? '重试' : 'Try Again'}
          </button>
        </div>
      </div>
    </div>
  );
}
