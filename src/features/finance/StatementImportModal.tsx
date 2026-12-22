import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Upload } from 'lucide-react';
import { tr } from '../../app/i18n';
import { usePreferences } from '../../app/LifeOSContext';
import { SoftModal } from '../../components/ui/SoftModal';
import { SoftSelect } from '../../components/ui/SoftSelect';
import { RawStatementData, statementImportService } from '../../services/StatementImportService';
import { AccountWithBalance, Category, ColumnMapping, ParsedStatementRow } from '../../types/finance';

interface Props {
  accounts: AccountWithBalance[];
  categories: Category[];
  onClose: () => void;
  onImported: () => Promise<void>;
}

export const StatementImportModal: React.FC<Props> = ({ accounts, categories, onClose, onImported }) => {
  const { locale } = usePreferences();
  const t = useCallback(
    (en: string, ruText: string, ukText: string) => tr(locale, en, ruText, ukText),
    [locale]
  );

  const [accountId, setAccountId] = useState(accounts[0]?.id ?? '');
  const [raw, setRaw] = useState<RawStatementData | null>(null);
  const [mapping, setMapping] = useState<ColumnMapping>({
    dateColumn: '',
    amountColumn: '',
    descriptionColumn: '',
  });
  const [preview, setPreview] = useState<ParsedStatementRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [resultMsg, setResultMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    setResultMsg(null);
    try {
      const parsed = await statementImportService.parseFile(file);
      if (parsed.headers.length === 0) {
        setErrorMsg(
          t(
            'Could not read file columns.',
            'Не удалось прочитать колонки файла.',
            'Не вдалося прочитати колонки файлу.'
          )
        );
        return;
      }
      setRaw(parsed);
      setMapping(statementImportService.guessMapping(parsed.headers));
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : t('File read error', 'Ошибка чтения файла', 'Помилка читання файлу')
      );
    }
  };

  useEffect(() => {
    if (!raw || !accountId || !mapping.dateColumn || !mapping.amountColumn) return;
    let cancelled = false;
    void (async () => {
      try {
        const rows = await statementImportService.buildPreview(raw, mapping, accountId);
        if (!cancelled) {
          setPreview(rows);
          setErrorMsg(null);
        }
      } catch (err) {
        if (!cancelled) {
          setPreview([]);
          setErrorMsg(
            err instanceof Error
              ? err.message
              : t(
                  'Could not build preview.',
                  'Не удалось построить предпросмотр.',
                  'Не вдалося побудувати попередній перегляд.'
                )
          );
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [raw, mapping, accountId, t]);

  const handleCommit = async () => {
    if (!raw || !accountId) return;
    setBusy(true);
    try {
      const acc = accounts.find((a) => a.id === accountId);
      const res = await statementImportService.commitImport(raw, preview, accountId, acc?.currency ?? 'UAH');
      setResultMsg(
        `${t('Imported:', 'Импортировано:', 'Імпортовано:')} ${res.imported}. ${t('Skipped duplicates:', 'Пропущено дубликатов:', 'Пропущено дублікатів:')} ${res.skippedDuplicates}. ${t('Errors:', 'Ошибок:', 'Помилок:')} ${res.errors}.`
      );
      await onImported();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : t('Import error', 'Ошибка импорта', 'Помилка імпорту')
      );
    } finally {
      setBusy(false);
    }
  };

  const readyCount = preview.filter((r) => !r.rawError && !r.isDuplicate).length;
  const dupCount = preview.filter((r) => !r.rawError && r.isDuplicate).length;
  const catMap = new Map(categories.map((c) => [c.id, c]));

  return (
    <SoftModal
      open
      onClose={onClose}
      maxWidthClass="max-w-4xl"
      title={t(
        'Import Bank Statement (CSV / XLSX)',
        'Импорт банковской выписки (CSV / XLSX)',
        'Імпорт банківської виписки (CSV / XLSX)'
      )}
      subtitle={t(
        'Preview, column mapping, auto-categorization & SHA-256 duplicate protection',
        'Предпросмотр, сопоставление колонок, автокатегоризация и защита от дубликатов по SHA-256 хэшу',
        'Попередній перегляд, зіставлення колонок, автокатегоризація та захист від дублікатів'
      )}
    >
      <div className="space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs text-muted mb-1">
              {t('Target account', 'Целевой счет', 'Цільовий рахунок')}
            </label>
            <SoftSelect
              value={accountId}
              onChange={(val) => setAccountId(val)}
              ariaLabel={t('Target account', 'Целевой счет', 'Цільовий рахунок')}
              options={accounts.map((a) => ({
                value: a.id,
                label: a.name,
                hint: a.currency,
              }))}
            />
          </div>

          <div>
            <label className="block text-xs text-muted mb-1">
              {t('Statement file (.csv, .xlsx)', 'Файл выписки (.csv, .xlsx)', 'Файл виписки (.csv, .xlsx)')}
            </label>
            <label className="flex items-center justify-center gap-2 w-full h-10 rounded-xl border border-dashed border-line px-3 text-xs font-medium cursor-pointer hover:border-accent-ink/60 transition-colors">
              <Upload className="w-4 h-4 text-accent-ink" />
              {raw
                ? `${raw.fileName} (${raw.rows.length} ${t('rows', 'строк', 'рядків')})`
                : t('Choose CSV or XLSX file', 'Выбрать CSV или XLSX файл', 'Обрати CSV або XLSX файл')}
              <input type="file" accept=".csv,.xlsx,.xls" onChange={handleFileChange} className="hidden" />
            </label>
          </div>
        </div>

        {errorMsg && (
          <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-danger/10 text-danger text-xs">
            <AlertCircle className="w-4 h-4 shrink-0" />
            {errorMsg}
          </div>
        )}

        {resultMsg && (
          <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-accent/20 text-accent-ink text-xs font-medium">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            {resultMsg}
          </div>
        )}

        {raw && (
          <div className="rounded-2xl border border-line p-3.5 bg-inset space-y-2.5">
            <div className="text-xs font-medium text-muted">
              {t('Column Mapping', 'Сопоставление колонок', 'Зіставлення колонок')}
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              {(
                [
                  ['dateColumn', t('Date *', 'Дата *', 'Дата *')],
                  ['amountColumn', t('Amount *', 'Сумма *', 'Сума *')],
                  ['descriptionColumn', t('Description *', 'Описание *', 'Опис *')],
                  ['typeColumn', t('Type (optional)', 'Тип (опционально)', 'Тип (необов’язково)')],
                ] as const
              ).map(([field, label]) => (
                <div key={field}>
                  <label className="block text-[11px] text-muted mb-1">{label}</label>
                  <SoftSelect
                    variant="compact"
                    value={mapping[field] ?? ''}
                    ariaLabel={label}
                    className="w-full h-8"
                    onChange={(val) =>
                      setMapping((prev) => ({
                        ...prev,
                        [field]: val || undefined,
                      }))
                    }
                    options={[
                      ...(field === 'typeColumn'
                        ? [
                            {
                              value: '',
                              label: t('Auto (+/- sign)', 'Авто (по знаку +/-)', 'Авто (за знаком +/-)'),
                            },
                          ]
                        : []),
                      ...raw.headers.map((h) => ({ value: h, label: h })),
                    ]}
                  />
                </div>
              ))}
            </div>
          </div>
        )}

        {preview.length > 0 && (
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs text-muted">
              <span>
                {t('Preview:', 'Предпросмотр:', 'Попередній перегляд:')}{' '}
                <strong className="text-accent-ink">
                  {readyCount} {t('new', 'новых', 'нових')}
                </strong>
                ,{' '}
                <strong className="text-warn">
                  {dupCount} {t('duplicates', 'дубликатов', 'дублікатів')}
                </strong>
              </span>
              <span>
                {t(
                  `Showing first ${Math.min(preview.length, 50)} rows`,
                  `Показаны первые ${Math.min(preview.length, 50)} строк`,
                  `Показано перші ${Math.min(preview.length, 50)} рядків`
                )}
              </span>
            </div>

            <div className="rounded-xl border border-line overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-inset text-muted border-b border-line">
                  <tr>
                    <th className="px-3 py-2">{t('Date', 'Дата', 'Дата')}</th>
                    <th className="px-3 py-2">{t('Description', 'Описание', 'Опис')}</th>
                    <th className="px-3 py-2">{t('Category', 'Категория', 'Категорія')}</th>
                    <th className="px-3 py-2 text-right">{t('Amount', 'Сумма', 'Сума')}</th>
                    <th className="px-3 py-2">{t('Status', 'Статус', 'Статус')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {preview.slice(0, 50).map((row) => {
                    const cat = row.categoryId ? catMap.get(row.categoryId) : null;
                    return (
                      <tr
                        key={row.rowIndex}
                        className={row.isDuplicate || row.rawError ? 'opacity-50 bg-inset' : ''}
                      >
                        <td className="px-3 py-2 font-mono whitespace-nowrap">
                          {row.occurredAt.slice(0, 10)}
                        </td>
                        <td className="px-3 py-2 max-w-[240px] truncate">{row.description}</td>
                        <td className="px-3 py-2">
                          {cat ? (
                            <span
                              className="px-2 py-0.5 rounded-full text-[11px] font-medium"
                              style={{ backgroundColor: `${cat.color}20`, color: cat.color }}
                            >
                              {cat.name}
                            </span>
                          ) : (
                            <span className="text-muted">
                              {t('Uncategorized', 'Без категории', 'Без категорії')}
                            </span>
                          )}
                        </td>
                        <td
                          className={`px-3 py-2 text-right font-mono font-medium whitespace-nowrap ${row.type === 'income' ? 'text-accent-ink' : 'text-ink'}`}
                        >
                          {row.type === 'income' ? '+' : '-'}
                          {row.amount.toFixed(2)}
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap">
                          {row.rawError ? (
                            <span className="text-danger">{row.rawError}</span>
                          ) : row.isDuplicate ? (
                            <span className="text-warn">{t('Duplicate', 'Дубликат', 'Дублікат')}</span>
                          ) : (
                            <span className="text-accent-ink">{t('Ready', 'Готово', 'Готово')}</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <div className="pt-3 border-t border-line flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 rounded-xl text-xs font-medium text-muted hover:text-ink"
          >
            {t('Close', 'Закрыть', 'Закрити')}
          </button>
          <button
            type="button"
            disabled={busy || readyCount === 0}
            onClick={() => void handleCommit()}
            className="px-4 py-2 rounded-xl bg-ink hover:opacity-90 disabled:opacity-40 text-canvas text-xs font-semibold transition-colors"
          >
            {busy
              ? t('Importing...', 'Импорт...', 'Імпорт...')
              : `${t('Import', 'Импортировать', 'Імпортувати')} (${readyCount})`}
          </button>
        </div>
      </div>
    </SoftModal>
  );
};
