'use client';

import { useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useLanguage } from '@/contexts/LanguageContext';
import { useToast } from '@/components/ToastProvider';
import type { Language } from '@/lib/i18n';

export function AdminNav() {
  const router = useRouter();
  const pathname = usePathname();
  const { language, setLanguage, t } = useLanguage();
  const { showToast } = useToast();
  const [loggingOut, setLoggingOut] = useState(false);

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      const response = await fetch('/api/auth/logout', { method: 'POST' });
      if (!response.ok) {
        showToast(t('errorOccurred'), 'error');
      }
      router.push('/login');
      router.refresh();
    } catch {
      showToast(t('errorOccurred'), 'error');
      setLoggingOut(false);
    }
  };

  const navLinkClass = (active: boolean) =>
    active
      ? 'text-blue-600 font-medium text-sm'
      : 'text-gray-600 hover:text-gray-900 text-sm';

  return (
    <nav className="bg-white shadow-sm border-b border-gray-200">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-center justify-between gap-4 min-h-16 py-2">
          <div className="flex items-center space-x-6 sm:space-x-8">
            <Link href="/admin" className="text-xl font-bold text-gray-900">
              {t('scriptsManager')}
            </Link>
            <Link
              href="/admin"
              className={navLinkClass(
                pathname === '/admin' || pathname.startsWith('/admin/edit')
              )}
            >
              {t('scripts')}
            </Link>
            <Link
              href="/admin/files"
              className={navLinkClass(pathname === '/admin/files')}
            >
              {t('files')}
            </Link>
            <Link
              href="/admin/stats"
              className={navLinkClass(pathname === '/admin/stats')}
            >
              {t('statistics')}
            </Link>
          </div>
          <div className="flex items-center space-x-3 sm:space-x-4">
            <select
              aria-label="Language"
              value={language}
              onChange={(e) => setLanguage(e.target.value as Language)}
              className="px-3 py-1.5 border border-gray-300 rounded-md text-sm bg-white text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="en">English</option>
              <option value="zh">中文</option>
            </select>
            <Link
              href="/admin/new"
              className="px-4 py-2 bg-blue-600 text-white text-sm font-medium rounded-md hover:bg-blue-700"
            >
              {t('newScript')}
            </Link>
            <button
              type="button"
              onClick={handleLogout}
              disabled={loggingOut}
              className="px-3 py-2 text-sm font-medium text-gray-700 hover:text-gray-900 disabled:opacity-50"
            >
              {t('logout')}
            </button>
          </div>
        </div>
      </div>
    </nav>
  );
}
