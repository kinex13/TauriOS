import React, { useCallback, useState } from 'react';
import { Database, Download, FileJson, RotateCcw, Upload } from 'lucide-react';
import { usePreferences } from '../../../app/LifeOSContext';
import { tr } from '../../../app/i18n';
import { BentoCard } from '../../../components/bento/BentoCard';
import { SoftModal } from '../../../components/ui/SoftModal';
import { backupService, ParsedJsonSnapshot } from '../../../services/BackupService';
import { useUIStore } from '../../../stores';

interface BackupSettingsProps {
  dbPath: string;
  hasAccounts: boolean;
  disabled: boolean;
  runAction: (action: () => Promise<void>) => Promise<void>;
  onOpenImport: () => void;
  onNotify: (msg: string) => void;
  onError: (msg: string | null) => void;
}

export const BackupSettings: React.FC<BackupSettingsProps> = ({
  dbPath,
  hasAccounts,
  disabled,
  runAction,
  onOpenImport,
  onNotify,
  onError,
}) => {
  const { locale } = usePreferences();
  const [restoreCandidate, setRestoreCandidate] = useState<ParsedJsonSnapshot | null>(null);

  const t = useCallback(
    (en: string, ruText: string, ukText: string) => tr(locale, en, ruText, ukText),
    [locale]
  );

  const handleBackupDb = async () => {
    await runAction(async () => {
      const dest = await backupService.backupSqliteFile(locale);
      if (dest) onNotify(`${t('Copy saved', 'Копия сохранена', 'Копію збережено')}: ${dest}`);
    });
  };

  const handleExportJson = async () => {
    await runAction(async () => {
      const dest = await backupService.exportJsonSnapshot(locale);
      if (dest) onNotify(`${t('JSON exported', 'Файл JSON сохранён', 'Файл JSON збережено')}: ${dest}`);
    });
  };

  const handlePickRestore = async () => {
    await runAction(async () => {
      const snapshot = await backupService.pickJsonSnapshot(locale);
      if (snapshot) setRestoreCandidate(snapshot);
    });
  };

  const handleConfirmRestore = async () => {
    const candidate = restoreCandidate;
    if (!candidate) return;
    setRestoreCandidate(null);
    await runAction(async () => {
      const restored = await backupService.applyJsonSnapshot(candidate.tables);
      useUIStore.getState().bumpRevision();
      onNotify(
        `${t('Backup restored:', 'Бэкап восстановлен:', 'Бекап відновлено:')} ${restored} ${t(
          'records',
          'записей',
          'записів'
        )}`
      );
    });
  };

  return (
    <>
      <BentoCard accent="emerald" className="p-4 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-medium text-accent-ink">
            <Database className="w-4 h-4" />
            <span>{t('Data & Backup', 'Данные и резервная копия', 'Дані та резервна копія')}</span>
          </div>
          <span className="px-2 py-0.5 rounded-full bg-inset border border-line text-[10px] font-medium text-muted">
            SQLite
          </span>
        </div>
        <p className="text-[11.5px] text-muted leading-snug">
          {t(
            'Local SQLite database · hot VACUUM backup, JSON restore and statement import.',
            'Локальная база SQLite · горячий бэкап (VACUUM INTO), восстановление JSON и импорт выписок.',
            'Локальна база SQLite · гарячий бекап (VACUUM INTO), відновлення JSON та імпорт виписок.'
          )}
        </p>
        {dbPath && (
          <details className="text-[11px] text-muted">
            <summary className="cursor-pointer hover:text-ink">
              {t('SQLite file path', 'Путь к файлу SQLite', 'Шлях до файлу SQLite')}
            </summary>
            <p className="mt-1.5 font-mono text-[11px] break-all rounded-lg bg-inset px-2.5 py-2 border border-line/60">
              {dbPath}
            </p>
          </details>
        )}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-0.5">
          <button
            type="button"
            onClick={() => void handleBackupDb()}
            disabled={disabled}
            title={t('Backup database (.db)', 'Копия базы (.db)', 'Копія бази (.db)')}
            className="inline-flex items-center justify-center gap-1.5 h-9 px-2.5 rounded-xl bg-info/10 text-info border border-info/40 text-xs font-medium hover:bg-info/15 transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 shrink-0" />
            <span>{t('Backup', 'Копия', 'Копія')}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onError(null);
              if (!hasAccounts) {
                onError(
                  t(
                    'Create at least one account in Banking first.',
                    'Сначала создайте хотя бы один счёт в разделе «Финансы».',
                    'Спочатку створіть хоча б один рахунок у розділі «Фінанси».'
                  )
                );
                return;
              }
              onOpenImport();
            }}
            disabled={disabled}
            title={t('Import statement (CSV/XLSX)', 'Импорт выписки (CSV/XLSX)', 'Імпорт виписки (CSV/XLSX)')}
            className="inline-flex items-center justify-center gap-1.5 h-9 px-2.5 rounded-xl bg-accent/20 text-accent-ink border border-accent/60 text-xs font-medium hover:bg-accent/30 transition-colors whitespace-nowrap disabled:opacity-50"
          >
            <Upload className="w-3.5 h-3.5 shrink-0" />
            <span>{t('Import', 'Импорт', 'Імпорт')}</span>
          </button>
          <button
            type="button"
            onClick={() => void handleExportJson()}
            disabled={disabled}
            title={t('Export database to JSON', 'Экспорт базы в JSON', 'Експорт бази в JSON')}
            className="inline-flex items-center justify-center gap-1.5 h-9 px-2.5 rounded-xl bg-inset border border-line text-xs font-medium text-ink hover:border-line transition-colors whitespace-nowrap disabled:opacity-50"
          >
            <FileJson className="w-3.5 h-3.5 shrink-0" />
            <span>{t('Export', 'Экспорт', 'Експорт')}</span>
          </button>
          <button
            type="button"
            onClick={() => void handlePickRestore()}
            disabled={disabled}
            title={t('Restore from JSON backup', 'Восстановить из JSON-бэкапа', 'Відновити з JSON-бекапу')}
            className="inline-flex items-center justify-center gap-1.5 h-9 px-2.5 rounded-xl bg-inset border border-line text-xs font-medium text-ink hover:border-accent-ink/50 transition-colors whitespace-nowrap disabled:opacity-50"
          >
            <RotateCcw className="w-3.5 h-3.5 shrink-0" />
            <span>{t('Restore', 'Восстановить', 'Відновити')}</span>
          </button>
        </div>
      </BentoCard>

      <SoftModal
        open={Boolean(restoreCandidate)}
        onClose={() => setRestoreCandidate(null)}
        title={t('Restore backup snapshot?', 'Восстановить резервную копию?', 'Відновити резервну копію?')}
        maxWidthClass="max-w-sm"
      >
        {restoreCandidate && (
          <div className="space-y-4">
            <p className="text-xs text-muted leading-relaxed">
              {t(
                `Records from "${restoreCandidate.fileName}" (${restoreCandidate.totalRows}) will be merged by UUID into the local SQLite database (matching IDs will be replaced).`,
                `Записи из «${restoreCandidate.fileName}» (${restoreCandidate.totalRows}) будут восстановлены в локальную базу SQLite по UUID (совпадающие ID будут перезаписаны).`,
                `Записи з «${restoreCandidate.fileName}» (${restoreCandidate.totalRows}) будуть відновлені в локальну базу SQLite за UUID (ідентичні ID буде перезаписано).`
              )}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRestoreCandidate(null)}
                className="px-3.5 py-2 rounded-xl bg-inset border border-line text-xs font-medium text-ink hover:border-line"
              >
                {t('Cancel', 'Отмена', 'Скасувати')}
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmRestore()}
                className="px-3.5 py-2 rounded-xl bg-ink text-canvas text-xs font-semibold hover:opacity-90"
              >
                {t('Restore', 'Восстановить', 'Відновити')}
              </button>
            </div>
          </div>
        )}
      </SoftModal>
    </>
  );
};
