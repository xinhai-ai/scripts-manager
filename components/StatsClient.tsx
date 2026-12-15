'use client';

import { useLanguage } from '@/contexts/LanguageContext';

export interface ScriptUsageItem {
  id: string;
  scriptName: string;
  ip: string;
  timestamp: string;
}

interface StatsClientProps {
  usages: ScriptUsageItem[];
}

export function StatsClient({ usages }: StatsClientProps) {
  const { language, t } = useLanguage();

  return (
    <div className="max-w-7xl mx-auto py-6 sm:px-6 lg:px-8">
      <div className="bg-white shadow sm:rounded-lg">
        <div className="px-4 py-5 sm:p-6">
          <h2 className="text-lg font-medium leading-6 text-gray-900 mb-4">
            {t('usageStatistics')}
          </h2>

          {usages.length === 0 ? (
            <p className="text-gray-500 text-center py-8">{t('noUsageYet')}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-gray-200">
                <thead className="bg-gray-50">
                  <tr>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                      {t('script')}
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                      {t('ipAddress')}
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                      {t('timestamp')}
                    </th>
                  </tr>
                </thead>
                <tbody className="bg-white divide-y divide-gray-200">
                  {usages.map((usage) => (
                    <tr key={usage.id}>
                      <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-gray-900">
                        {usage.scriptName}
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
                        {usage.ip}
                      </td>
                      <td
                        className="px-6 py-4 whitespace-nowrap text-sm text-gray-500"
                        suppressHydrationWarning
                      >
                        {new Date(usage.timestamp).toLocaleString(
                          language === 'zh' ? 'zh-CN' : 'en-US'
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
