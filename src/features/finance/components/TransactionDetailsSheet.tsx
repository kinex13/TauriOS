import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { format } from 'date-fns';
import {
  ArrowUpRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Lock,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { usePreferences } from '../../../app/LifeOSContext';
import { getDateFnsLocale, getIntlLocale, tr } from '../../../app/i18n';
import { SoftModal } from '../../../components/ui/SoftModal';
import { SoftSelect } from '../../../components/ui/SoftSelect';
import { AttachmentsSection } from '../../../components/attachments/AttachmentsSection';
import { dbClient } from '../../../db/client';
import { categoryRepository } from '../../../repositories/CategoryRepository';
import { noteRepository } from '../../../repositories/NoteRepository';
import { ruleRepository } from '../../../repositories/RuleRepository';
import { transactionRepository } from '../../../repositories/TransactionRepository';
import { currencyService } from '../../../services/CurrencyService';
import { Category, TransactionWithMeta } from '../../../types/finance';
import { NoteItem } from '../../../types/notes';

export interface UndoEntry {
  label: string;
  restore: () => Promise<void>;
}

interface TransactionDetailsSheetProps {
  tx: TransactionWithMeta | null;
  categories: Category[];
  canPrev: boolean;
  canNext: boolean;
  onPrev: () => void;
  onNext: () => void;
  onClose: () => void;
  onSaved: (undo?: UndoEntry) => Promise<void>;
  onDelete: (tx: TransactionWithMeta) => void;
  onOpenInNotes: (tx: TransactionWithMeta) => void;
  onCategoryCreated: (cat: Category) => void;
}

const CATEGORY_COLORS = ['#7CBE8E', '#807CEC', '#E27C66', '#D6983C', '#38BDF8', '#F472B6', '#94A3B8'];

function deriveKeyword(description: string): string {
  const cleaned = description.split(/[—–|]/)[0].replace(/\s+/g, ' ').trim();
  if (cleaned.length <= 28) return cleaned;
  return cleaned.split(' ').slice(0, 2).join(' ').slice(0, 28);
}

function toLocalDateInput(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return format(d, 'yyyy-MM-dd');
}

export const TransactionDetailsSheet: React.FC<TransactionDetailsSheetProps> = ({
  tx,
  categories,
  canPrev,
  canNext,
  onPrev,
  onNext,
  onClose,
  onSaved,
  onDelete,
  onOpenInNotes,
  onCategoryCreated,
}) => {
  const { locale, displayCurrency } = usePreferences();
  const t = useCallback(
    (en: string, ruText: string, ukText: string) => tr(locale, en, ruText, ukText),
    [locale]
  );
  const intlLoc = getIntlLocale(locale);
  const dfLocale = getDateFnsLocale(locale);

  const [description, setDescription] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [amountInput, setAmountInput] = useState('');
  const [dateInput, setDateInput] = useState('');

  // Linked note (lazy — never creates an empty note on open)
  const [linkedNote, setLinkedNote] = useState<NoteItem | null>(null);
  const [noteContent, setNoteContent] = useState('');
  const [initialNoteContent, setInitialNoteContent] = useState('');
  const [noteLoading, setNoteLoading] = useState(false);

  // Auto-categorization rule helper
  const [createRule, setCreateRule] = useState(false);
  const [ruleKeyword, setRuleKeyword] = useState('');
  const [applyToSimilar, setApplyToSimilar] = useState(true);
  const [similarIds, setSimilarIds] = useState<string[]>([]);

  // Inline new category creator
  const [showNewCat, setShowNewCat] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [newCatColor, setNewCatColor] = useState(CATEGORY_COLORS[0]);
  const [creatingCat, setCreatingCat] = useState(false);

  // Feedback / save state
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState(false);

  const isManual = (tx?.source ?? 'manual') === 'manual';
  const isTransfer = tx?.type === 'transfer';

  // Reset form state whenever selected transaction changes
  useEffect(() => {
    if (!tx) return;
    setDescription(tx.description ?? '');
    setCategoryId(tx.category_id ?? '');
    setAmountInput(String(tx.amount));
    setDateInput(toLocalDateInput(tx.occurred_at));
    setCreateRule(false);
    setRuleKeyword(deriveKeyword(tx.description ?? ''));
    setApplyToSimilar(true);
    setSimilarIds([]);
    setShowNewCat(false);
    setNewCatName('');
    setError(null);
    setCopiedId(false);

    let cancelled = false;
    setNoteLoading(true);
    setLinkedNote(null);
    setNoteContent('');
    setInitialNoteContent('');
    void noteRepository
      .findByTransactionId(tx.id)
      .then((found) => {
        if (cancelled) return;
        setLinkedNote(found);
        const text = found?.content ?? '';
        setNoteContent(text);
        setInitialNoteContent(text);
      })
      .catch(() => {
        if (!cancelled) setLinkedNote(null);
      })
      .finally(() => {
        if (!cancelled) setNoteLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [tx?.id]);

  // Keyboard navigation ↑ / ↓ when not editing text
  useEffect(() => {
    if (!tx) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inField =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (inField) return;
      if (e.key === 'ArrowUp' && canPrev) {
        e.preventDefault();
        onPrev();
      } else if (e.key === 'ArrowDown' && canNext) {
        e.preventDefault();
        onNext();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [tx, canPrev, canNext, onPrev, onNext]);

  // Live count of similar uncategorized transactions when auto-rule is toggled
  useEffect(() => {
    if (!tx || isTransfer || !createRule || !categoryId || ruleKeyword.trim().length < 2) {
      setSimilarIds([]);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void transactionRepository
        .findSimilarUncategorizedIds(ruleKeyword.trim(), tx.type as 'income' | 'expense', tx.id)
        .then((ids) => {
          if (!cancelled) setSimilarIds(ids);
        })
        .catch(() => {
          if (!cancelled) setSimilarIds([]);
        });
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [tx, isTransfer, createRule, categoryId, ruleKeyword]);

  const matchingCategories = useMemo(
    () => (tx && !isTransfer ? categories.filter((c) => c.type === tx.type) : []),
    [categories, tx, isTransfer]
  );

  const isDirty = useMemo(() => {
    if (!tx) return false;
    if (description.trim() !== (tx.description ?? '').trim()) return true;
    if (!isTransfer && (categoryId || null) !== (tx.category_id ?? null)) return true;
    if (isManual && Number(amountInput) !== tx.amount) return true;
    if (isManual && dateInput !== toLocalDateInput(tx.occurred_at)) return true;
    if (noteContent !== initialNoteContent) return true;
    if (createRule && categoryId && ruleKeyword.trim().length >= 2) return true;
    return false;
  }, [
    tx,
    description,
    categoryId,
    isTransfer,
    isManual,
    amountInput,
    dateInput,
    noteContent,
    initialNoteContent,
    createRule,
    ruleKeyword,
  ]);

  const handleCreateInlineCategory = async () => {
    if (!tx || isTransfer || creatingCat) return;
    const trimmed = newCatName.trim();
    if (!trimmed) return;
    setCreatingCat(true);
    setError(null);
    try {
      const created = await categoryRepository.create({
        name: trimmed,
        type: tx.type as 'income' | 'expense',
        color: newCatColor,
        icon: 'tag',
      });
      onCategoryCreated(created);
      setCategoryId(created.id);
      setNewCatName('');
      setShowNewCat(false);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : t('Could not create category.', 'Не удалось создать категорию.', 'Не вдалося створити категорію.')
      );
    } finally {
      setCreatingCat(false);
    }
  };

  const handleSave = async () => {
    if (!tx || saving) return;
    setSaving(true);
    setError(null);

    const prevCategoryId = tx.category_id;
    const prevCategorySource = tx.category_source;
    const nextCategoryId = categoryId || null;
    const categoryChanged = !isTransfer && nextCategoryId !== prevCategoryId;

    try {
      const patch: Parameters<typeof transactionRepository.update>[1] = {};
      if (description.trim() !== (tx.description ?? '').trim()) {
        patch.description = description.trim();
      }
      if (categoryChanged) {
        patch.category_id = nextCategoryId;
        patch.category_source = nextCategoryId ? 'manual' : null;
      }
      if (isManual) {
        const num = Number(amountInput);
        if (!Number.isFinite(num) || num <= 0) {
          throw new Error(
            t(
              'Transaction amount must be greater than zero.',
              'Сумма операции должна быть больше нуля.',
              'Сума операції має бути більшою за нуль.'
            )
          );
        }
        if (num !== tx.amount) patch.amount = num;
        if (dateInput && dateInput !== toLocalDateInput(tx.occurred_at)) {
          const [yy, mm, dd] = dateInput.split('-').map(Number);
          const orig = new Date(tx.occurred_at);
          const localDt = new Date(
            yy,
            (mm || 1) - 1,
            dd || 1,
            Number.isNaN(orig.getTime()) ? 12 : orig.getHours(),
            Number.isNaN(orig.getTime()) ? 0 : orig.getMinutes(),
            Number.isNaN(orig.getTime()) ? 0 : orig.getSeconds()
          );
          if (!Number.isNaN(localDt.getTime())) {
            patch.occurred_at = localDt.toISOString();
          }
        }
      }

      const appliedBulkIds: string[] = [];
      await dbClient.withWriteLock(async () => {
        if (Object.keys(patch).length > 0) {
          await transactionRepository.update(tx.id, patch);
        }

        // Save or lazily create linked note only when user actually typed something
        if (noteContent !== initialNoteContent) {
          const trimmedNote = noteContent.trim();
          if (linkedNote) {
            await noteRepository.update(linkedNote.id, { content: noteContent });
          } else if (trimmedNote.length > 0) {
            const titleBase =
              description.trim() ||
              tx.description ||
              t('Transaction note', 'Заметка к операции', 'Нотатка до операції');
            const createdNote = await noteRepository.create({
              title: `${titleBase} · ${tx.amount} ${tx.currency}`,
              content: noteContent,
              notebook: tr(locale, 'Finance', 'Финансы', 'Фінанси'),
              tags: ['finance'],
              linked_transaction_id: tx.id,
            });
            setLinkedNote(createdNote);
          }
        }

        // Create/update auto-categorization rule and optionally apply to similar uncategorized rows
        if (!isTransfer && createRule && nextCategoryId && ruleKeyword.trim().length >= 2) {
          const kw = ruleKeyword.trim();
          const existingRules = await ruleRepository.findAllOrdered();
          const match = existingRules.find((r) => r.keyword.trim().toLowerCase() === kw.toLowerCase());
          if (match) {
            await ruleRepository.update(match.id, {
              category_id: nextCategoryId,
              match_type: 'contains',
              is_active: 1,
            });
          } else {
            await ruleRepository.create({
              keyword: kw,
              match_type: 'contains',
              category_id: nextCategoryId,
              priority: 100,
              is_active: 1,
            });
          }

          if (applyToSimilar && similarIds.length > 0) {
            await transactionRepository.bulkSetCategory(similarIds, nextCategoryId, 'rule');
            appliedBulkIds.push(...similarIds);
          }
        }
      });

      setInitialNoteContent(noteContent);
      setCreateRule(false);

      let undo: UndoEntry | undefined;
      if (categoryChanged) {
        const nextCatName =
          categories.find((c) => c.id === nextCategoryId)?.name ??
          t('Uncategorized', 'Без категории', 'Без категорії');
        undo = {
          label:
            appliedBulkIds.length > 0
              ? t(
                  `Category "${nextCatName}" set (+${appliedBulkIds.length} similar)`,
                  `Категория «${nextCatName}» (+${appliedBulkIds.length} похожих)`,
                  `Категорія «${nextCatName}» (+${appliedBulkIds.length} схожих)`
                )
              : t(
                  `Category set: ${nextCatName}`,
                  `Категория изменена: ${nextCatName}`,
                  `Категорію змінено: ${nextCatName}`
                ),
          restore: async () => {
            await dbClient.withWriteLock(async () => {
              await transactionRepository.update(tx.id, {
                category_id: prevCategoryId,
                category_source: prevCategorySource ?? null,
              });
              if (appliedBulkIds.length > 0) {
                await transactionRepository.bulkSetCategory(appliedBulkIds, null);
              }
            });
          },
        };
      }

      await onSaved(undo);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : t('Could not save changes.', 'Не удалось сохранить изменения.', 'Не вдалося зберегти зміни.')
      );
    } finally {
      setSaving(false);
    }
  };

  const handleCopyRef = () => {
    if (!tx) return;
    const text = tx.import_hash || tx.id;
    void navigator.clipboard?.writeText(text).then(() => {
      setCopiedId(true);
      window.setTimeout(() => setCopiedId(false), 1800);
    });
  };

  const sourceLabel = (src?: string) => {
    if (src === 'monobank') return 'Monobank';
    if (src === 'privatbank') return 'PrivatBank';
    if (src === 'import') return t('CSV/XLSX import', 'Импорт CSV/XLSX', 'Імпорт CSV/XLSX');
    return t('Manual entry', 'Ручная операция', 'Ручна операція');
  };

  const typeLabel =
    tx?.type === 'income'
      ? t('Income', 'Доход', 'Дохід')
      : tx?.type === 'transfer'
        ? t('Transfer', 'Перевод', 'Переказ')
        : t('Expense', 'Расход', 'Витрата');

  const dateFormatted = useMemo(() => {
    if (!tx) return '';
    const d = new Date(tx.occurred_at);
    if (Number.isNaN(d.getTime())) return tx.occurred_at;
    return format(d, 'dd MMM yyyy, HH:mm', { locale: dfLocale });
  }, [tx, dfLocale]);

  return (
    <SoftModal
      open={Boolean(tx)}
      onClose={onClose}
      placement="right"
      title={
        tx?.description || tx?.category_name || t('Transaction details', 'Детали операции', 'Деталі операції')
      }
      subtitle={tx ? `${typeLabel} · ${dateFormatted}` : undefined}
      footer={
        tx && (
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={!canPrev}
                onClick={onPrev}
                aria-label={t('Previous transaction', 'Предыдущая операция', 'Попередня операція')}
                className="inline-flex items-center gap-1 h-9 px-2.5 rounded-xl bg-inset border border-line text-xs text-ink hover:border-accent-ink/50 disabled:opacity-40"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                {t('Prev', 'Пред.', 'Поп.')}
              </button>
              <button
                type="button"
                disabled={!canNext}
                onClick={onNext}
                aria-label={t('Next transaction', 'Следующая операция', 'Наступна операція')}
                className="inline-flex items-center gap-1 h-9 px-2.5 rounded-xl bg-inset border border-line text-xs text-ink hover:border-accent-ink/50 disabled:opacity-40"
              >
                {t('Next', 'След.', 'Наст.')}
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onDelete(tx)}
                aria-label={t('Delete transaction', 'Удалить операцию', 'Видалити операцію')}
                title={t('Delete transaction', 'Удалить операцию', 'Видалити операцію')}
                className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-danger/10 text-danger border border-danger/30 hover:bg-danger/20 transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={saving || !isDirty}
                onClick={() => void handleSave()}
                className="h-9 px-4 rounded-xl bg-ink text-canvas text-xs font-semibold hover:opacity-90 disabled:opacity-40 transition-opacity"
              >
                {saving ? t('Saving…', 'Сохранение…', 'Збереження…') : t('Save', 'Сохранить', 'Зберегти')}
              </button>
            </div>
          </div>
        )
      }
    >
      {tx && (
        <div className="space-y-5">
          {error && (
            <p
              role="alert"
              className="rounded-xl border border-danger/40 bg-danger/10 px-3 py-2 text-xs text-danger"
            >
              {error}
            </p>
          )}

          {/* Hero Amount & Account */}
          <div className="bento-inner p-4 space-y-2">
            <div className="flex items-baseline justify-between gap-2 flex-wrap">
              <span
                className={`text-2xl font-semibold tabular-nums tracking-tight ${
                  tx.type === 'income' ? 'text-accent-ink' : 'text-ink'
                }`}
              >
                {tx.type === 'transfer' ? '↔ ' : tx.type === 'income' ? '+' : '−'}
                {tx.amount.toLocaleString(intlLoc, {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}{' '}
                <span className="text-sm font-normal text-muted">{tx.currency}</span>
              </span>
              {tx.currency !== displayCurrency && (
                <span className="text-xs text-muted tabular-nums">
                  ≈{' '}
                  {currencyService
                    .convert(tx.amount, tx.currency, displayCurrency)
                    .toLocaleString(intlLoc, { maximumFractionDigits: 2 })}{' '}
                  {displayCurrency}
                </span>
              )}
            </div>
            <div className="text-xs text-muted flex items-center justify-between gap-2">
              <span className="truncate">
                {isTransfer
                  ? `${tx.account_name ?? ''} → ${tx.to_account_name ?? ''}`
                  : (tx.account_name ?? '')}
              </span>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-card border border-line text-[10.5px] shrink-0">
                {!isManual && <Lock className="w-2.5 h-2.5" />}
                {sourceLabel(tx.source)}
              </span>
            </div>
          </div>

          {/* Editable amount/date only for manual transactions */}
          {isManual && (
            <div className="grid grid-cols-2 gap-3">
              <label className="space-y-1">
                <span className="text-[11px] text-muted">{t('Amount', 'Сумма', 'Сума')}</span>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                  className="w-full h-9 rounded-xl bg-inset border border-line px-3 text-xs tabular-nums text-ink outline-none focus:border-accent-ink/60"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-muted">{t('Date', 'Дата', 'Дата')}</span>
                <input
                  type="date"
                  value={dateInput}
                  onChange={(e) => setDateInput(e.target.value)}
                  className="w-full h-9 rounded-xl bg-inset border border-line px-3 text-xs text-ink outline-none focus:border-accent-ink/60"
                />
              </label>
            </div>
          )}

          {/* Category Assignment + Auto-rule */}
          {!isTransfer && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-ink">
                  {t('Category', 'Категория', 'Категорія')}
                </span>
                <button
                  type="button"
                  onClick={() => setShowNewCat((v) => !v)}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-accent-ink hover:underline"
                >
                  <Plus className="w-3 h-3" />
                  {t('New category', 'Новая категория', 'Нова категорія')}
                </button>
              </div>

              <SoftSelect
                value={categoryId}
                onChange={setCategoryId}
                ariaLabel={t('Category', 'Категория', 'Категорія')}
                options={[
                  { value: '', label: t('Uncategorized', 'Без категории', 'Без категорії') },
                  ...matchingCategories.map((c) => ({
                    value: c.id,
                    label: c.name,
                    dotColor: c.color,
                  })),
                ]}
              />

              {showNewCat && (
                <div className="bento-inner p-3 space-y-2.5">
                  <input
                    type="text"
                    value={newCatName}
                    onChange={(e) => setNewCatName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void handleCreateInlineCategory();
                      }
                    }}
                    placeholder={t('Category name…', 'Название категории…', 'Назва категорії…')}
                    className="w-full h-9 rounded-lg bg-card border border-line px-2.5 text-xs text-ink outline-none focus:border-accent-ink/60"
                  />
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      {CATEGORY_COLORS.map((color) => (
                        <button
                          key={color}
                          type="button"
                          onClick={() => setNewCatColor(color)}
                          aria-label={color}
                          className={`w-5 h-5 rounded-full transition-transform ${
                            newCatColor === color
                              ? 'scale-110 ring-2 ring-ink/60 ring-offset-1 ring-offset-inset'
                              : ''
                          }`}
                          style={{ backgroundColor: color }}
                        />
                      ))}
                    </div>
                    <button
                      type="button"
                      disabled={creatingCat || !newCatName.trim()}
                      onClick={() => void handleCreateInlineCategory()}
                      className="px-3 py-1.5 rounded-lg bg-ink text-canvas text-[11px] font-semibold hover:opacity-90 disabled:opacity-40"
                    >
                      {t('Add', 'Добавить', 'Додати')}
                    </button>
                  </div>
                </div>
              )}

              {categoryId && (description.trim().length >= 2 || tx.description.trim().length >= 2) && (
                <div className="bento-inner p-3 space-y-2 text-xs">
                  <label className="flex items-start gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={createRule}
                      onChange={(e) => {
                        setCreateRule(e.target.checked);
                        if (e.target.checked && !ruleKeyword.trim()) {
                          setRuleKeyword(deriveKeyword(description || tx.description));
                        }
                      }}
                      className="mt-0.5 w-4 h-4 rounded accent-emerald-500 shrink-0"
                    />
                    <span className="min-w-0 flex-1 space-y-1.5">
                      <span className="inline-flex items-center gap-1 text-ink font-medium">
                        <Sparkles className="w-3 h-3 text-accent-ink" />
                        {t(
                          'Always categorize matching entries',
                          'Всегда применять правило',
                          'Завжди застосовувати правило'
                        )}
                      </span>
                      {createRule && (
                        <input
                          type="text"
                          value={ruleKeyword}
                          onChange={(e) => setRuleKeyword(e.target.value)}
                          placeholder={t('Keyword…', 'Ключевое слово…', 'Ключове слово…')}
                          className="w-full h-8 rounded-lg bg-card border border-line px-2.5 text-[11.5px] text-ink outline-none focus:border-accent-ink/60"
                        />
                      )}
                    </span>
                  </label>

                  {createRule && similarIds.length > 0 && (
                    <label className="flex items-center gap-2 pl-6 text-[11px] text-muted cursor-pointer">
                      <input
                        type="checkbox"
                        checked={applyToSimilar}
                        onChange={(e) => setApplyToSimilar(e.target.checked)}
                        className="w-3.5 h-3.5 rounded accent-emerald-500 shrink-0"
                      />
                      <span>
                        {t(
                          `Also apply to ${similarIds.length} similar uncategorized`,
                          `Также применить к ${similarIds.length} похожим без категории`,
                          `Також застосувати до ${similarIds.length} схожих без категорії`
                        )}
                      </span>
                    </label>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Description */}
          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-ink">{t('Title / Merchant', 'Название', 'Назва')}</span>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t('Description…', 'Описание…', 'Опис…')}
              className="w-full h-10 rounded-xl bg-inset border border-line px-3 text-xs text-ink outline-none focus:border-accent-ink/60"
            />
          </label>

          {/* Linked Note */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-ink">{t('Note', 'Заметка', 'Нотатка')}</span>
              <button
                type="button"
                onClick={() => onOpenInNotes(tx)}
                className="inline-flex items-center gap-1 text-[11px] text-info hover:underline"
              >
                {t('Open in Notes', 'Открыть в «Заметках»', 'Відкрити в «Нотатках»')}
                <ArrowUpRight className="w-3 h-3" />
              </button>
            </div>
            <textarea
              rows={3}
              disabled={noteLoading}
              value={noteContent}
              onChange={(e) => setNoteContent(e.target.value)}
              placeholder={
                noteLoading
                  ? t('Loading note…', 'Загрузка заметки…', 'Завантаження нотатки…')
                  : t(
                      'Add context, receipt details, warranty…',
                      'Комментарий, детали чека, гарантия…',
                      'Коментар, деталі чеку, гарантія…'
                    )
              }
              className="w-full rounded-xl bg-inset border border-line p-3 text-xs text-ink leading-relaxed outline-none focus:border-accent-ink/60 resize-y"
            />
          </div>

          {/* Attachments */}
          <div className="pt-2 border-t border-line/60">
            <AttachmentsSection entityType="transaction" entityId={tx.id} />
          </div>

          {/* Read-only provenance metadata */}
          <div className="pt-2 border-t border-line/60 space-y-1.5 text-[11px] text-muted">
            <div className="flex items-center justify-between">
              <span>{t('Source', 'Источник', 'Джерело')}</span>
              <span className="text-ink">
                {sourceLabel(tx.source)}
                {tx.mcc ? ` · MCC ${tx.mcc}` : ''}
              </span>
            </div>
            {tx.category_source && (
              <div className="flex items-center justify-between">
                <span>{t('Category source', 'Категория назначена', 'Категорію призначено')}</span>
                <span className="text-ink">
                  {tx.category_source === 'rule'
                    ? t('Auto-rule', 'Автоправило', 'Автоправило')
                    : tx.category_source === 'mcc'
                      ? 'MCC'
                      : t('Manual', 'Вручную', 'Вручну')}
                </span>
              </div>
            )}
            <div className="flex items-center justify-between gap-2">
              <span>ID</span>
              <button
                type="button"
                onClick={handleCopyRef}
                className="inline-flex items-center gap-1 max-w-[230px] font-mono text-[10.5px] text-ink hover:text-accent-ink transition-colors"
                title={tx.import_hash || tx.id}
              >
                <span className="truncate">{tx.import_hash || tx.id}</span>
                {copiedId ? (
                  <Check className="w-3 h-3 text-accent-ink shrink-0" />
                ) : (
                  <Copy className="w-3 h-3 shrink-0" />
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </SoftModal>
  );
};
