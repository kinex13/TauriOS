import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Pencil, Plus, Search, Sparkles, Trash2, X } from 'lucide-react';
import { usePreferences, useWorkspace } from '../../../app/LifeOSContext';
import { tr } from '../../../app/i18n';
import { BentoCard } from '../../../components/bento/BentoCard';
import { SoftModal } from '../../../components/ui/SoftModal';
import { SoftSelect } from '../../../components/ui/SoftSelect';
import { ruleRepository } from '../../../repositories/RuleRepository';
import { CategorizationRule, Category, RuleMatchType } from '../../../types/finance';

type RuleSortBy = 'keyword' | 'category';

interface RulesSettingsProps {
  categories: Category[];
  rules: CategorizationRule[];
  loading: boolean;
  loadError: string | null;
  busy: boolean;
  disabled: boolean;
  runAction: (action: () => Promise<void>) => Promise<void>;
  onNotify: (msg: string) => void;
}

export const RulesSettings: React.FC<RulesSettingsProps> = ({
  categories,
  rules,
  loading,
  loadError,
  busy,
  disabled,
  runAction,
  onNotify,
}) => {
  const { locale } = usePreferences();
  const { bumpRevision } = useWorkspace();

  const t = useCallback(
    (en: string, ruText: string, ukText: string) => tr(locale, en, ruText, ukText),
    [locale]
  );

  const [ruleSearch, setRuleSearch] = useState('');
  const [ruleSort, setRuleSort] = useState<RuleSortBy>('keyword');
  const [ruleKeyword, setRuleKeyword] = useState('');
  const [ruleCategoryId, setRuleCategoryId] = useState(() => categories[0]?.id ?? '');

  const [editRule, setEditRule] = useState<CategorizationRule | null>(null);
  const [editRuleKeyword, setEditRuleKeyword] = useState('');
  const [editRuleMatchType, setEditRuleMatchType] = useState<RuleMatchType>('contains');
  const [editRuleCategoryId, setEditRuleCategoryId] = useState('');

  const [deleteRuleTarget, setDeleteRuleTarget] = useState<CategorizationRule | null>(null);

  useEffect(() => {
    setRuleCategoryId((selected) =>
      categories.some((cat) => cat.id === selected) ? selected : categories[0]?.id ?? ''
    );
  }, [categories]);

  const catMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);

  const filteredRules = useMemo(() => {
    const q = ruleSearch.trim().toLowerCase();
    const list = q
      ? rules.filter((r) => {
          const catName = catMap.get(r.category_id)?.name.toLowerCase() ?? '';
          return r.keyword.toLowerCase().includes(q) || catName.includes(q);
        })
      : [...rules];

    list.sort((a, b) => {
      if (ruleSort === 'category') {
        const ca = catMap.get(a.category_id)?.name ?? '';
        const cb = catMap.get(b.category_id)?.name ?? '';
        return ca.localeCompare(cb) || a.keyword.localeCompare(b.keyword);
      }
      return a.keyword.localeCompare(b.keyword);
    });
    return list;
  }, [rules, ruleSearch, ruleSort, catMap]);

  const handleAddRule = async (e: React.FormEvent) => {
    e.preventDefault();
    await runAction(async () => {
      if (!ruleKeyword.trim()) {
        throw new Error(t('Enter a keyword.', 'Введите ключевое слово.', 'Введіть ключове слово.'));
      }
      if (!categories.some((category) => category.id === ruleCategoryId)) {
        throw new Error(t('Choose an existing category.', 'Выберите существующую категорию.', 'Оберіть наявну категорію.'));
      }
      await ruleRepository.create({ keyword: ruleKeyword.trim(), category_id: ruleCategoryId });
      setRuleKeyword('');
      bumpRevision();
      onNotify(t('Rule added.', 'Правило добавлено.', 'Правило додано.'));
    });
  };

  const openEditRule = (rule: CategorizationRule) => {
    setEditRule(rule);
    setEditRuleKeyword(rule.keyword);
    setEditRuleMatchType(rule.match_type);
    setEditRuleCategoryId(rule.category_id);
  };

  const handleSaveRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editRule) return;
    await runAction(async () => {
      if (!editRuleKeyword.trim()) {
        throw new Error(t('Enter a keyword.', 'Введите ключевое слово.', 'Введіть ключове слово.'));
      }
      if (!categories.some((c) => c.id === editRuleCategoryId)) {
        throw new Error(t('Choose a category.', 'Выберите категорию.', 'Оберіть категорію.'));
      }
      await ruleRepository.update(editRule.id, {
        keyword: editRuleKeyword.trim(),
        match_type: editRuleMatchType,
        category_id: editRuleCategoryId,
      });
      setEditRule(null);
      bumpRevision();
      onNotify(t('Rule updated.', 'Правило обновлено.', 'Правило оновлено.'));
    });
  };

  const handleToggleRule = (rule: CategorizationRule) => {
    const nextActive = rule.is_active === 0 ? 1 : 0;
    void runAction(async () => {
      await ruleRepository.update(rule.id, { is_active: nextActive });
      bumpRevision();
    });
  };

  const handleDeleteRule = () => {
    if (!deleteRuleTarget) return;
    const id = deleteRuleTarget.id;
    void runAction(async () => {
      await ruleRepository.softDelete(id);
      setDeleteRuleTarget(null);
      bumpRevision();
      onNotify(t('Deleted.', 'Удалено.', 'Видалено.'));
    });
  };

  return (
    <>
      <BentoCard className="lg:col-span-6 p-5 flex flex-col gap-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-medium text-ink">
            <Sparkles className="w-4 h-4 text-warn" />
            <h2>{t('Auto-Categorization Rules', 'Правила автокатегоризации', 'Правила автокатегоризації')}</h2>
          </div>
          <span className="px-2 py-0.5 rounded-full bg-inset border border-line text-[11px] text-muted tabular-nums">
            {rules.length}
          </span>
        </div>

        <form onSubmit={handleAddRule} className="space-y-2">
          <fieldset disabled={disabled || categories.length === 0} className="min-w-0 space-y-2">
            <input
              id="settings-rule-keyword"
              type="text"
              required
              placeholder={t('Keyword (e.g. ATB, Bolt)…', 'Ключевое слово (напр. АТБ, Bolt)…', 'Ключове слово (напр. АТБ, Bolt)…')}
              value={ruleKeyword}
              onChange={(e) => setRuleKeyword(e.target.value)}
              className="w-full h-9 rounded-xl bg-inset border border-line px-3 text-xs text-ink outline-none focus:border-accent-ink/60"
            />
            <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 items-center">
              <SoftSelect
                ariaLabel={t('Category for rule', 'Категория для правила', 'Категорія для правила')}
                value={ruleCategoryId}
                onChange={(val) => setRuleCategoryId(val)}
                disabled={disabled || categories.length === 0}
                fullWidth
                placeholder={t('Add a category first', 'Сначала добавьте категорию', 'Спочатку додайте категорію')}
                options={categories.map((c) => ({
                  value: c.id,
                  label: c.name,
                  dotColor: c.color,
                }))}
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1 h-9 px-3.5 rounded-xl bg-ink text-canvas text-xs font-semibold hover:opacity-90 shrink-0 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                {t('Add rule', 'Добавить', 'Додати')}
              </button>
            </div>
          </fieldset>
        </form>

        <div className="flex items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <Search className="w-3.5 h-3.5 text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={ruleSearch}
              onChange={(e) => setRuleSearch(e.target.value)}
              placeholder={t('Filter rules…', 'Поиск по правилам…', 'Пошук за правилами…')}
              className="w-full h-9 rounded-xl bg-inset border border-line pl-8 pr-8 text-xs text-ink outline-none focus:border-accent-ink/60"
            />
            {ruleSearch && (
              <button
                type="button"
                onClick={() => setRuleSearch('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted hover:text-ink"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <div className="inline-flex rounded-xl bg-inset border border-line p-0.5 text-[11px] shrink-0">
            {(
              [
                ['keyword', t('Keyword', 'По слову', 'За словом')],
                ['category', t('Category', 'По катег.', 'За катег.')],
              ] as [RuleSortBy, string][]
            ).map(([s, lbl]) => (
              <button
                key={s}
                type="button"
                onClick={() => setRuleSort(s)}
                className={`px-2.5 py-1.5 rounded-[10px] font-medium transition-colors ${
                  ruleSort === s ? 'bg-card text-ink shadow-sm' : 'text-muted hover:text-ink'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>

        <div className="divide-y divide-line max-h-[460px] overflow-y-auto pr-0.5 flex-1">
          {!loading && !loadError && filteredRules.length === 0 && (
            <p className="py-6 text-center text-xs text-muted">
              {t('No rules found.', 'Правила не найдены.', 'Правил не знайдено.')}
            </p>
          )}
          {filteredRules.map((r) => {
            const cat = catMap.get(r.category_id);
            const isActive = r.is_active !== 0;
            return (
              <div
                key={r.id}
                className={`bento-row px-2.5 py-2.5 flex items-center justify-between text-xs gap-2 ${
                  isActive ? '' : 'opacity-55'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="font-mono text-ink truncate">&ldquo;{r.keyword}&rdquo;</span>
                  <span className="text-faint shrink-0">→</span>
                  <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-inset border border-line/70 min-w-0">
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: cat?.color ?? '#94a3b8' }}
                    />
                    <span className="truncate text-ink">
                      {cat?.name ?? t('Deleted', 'Удалена', 'Видалена')}
                    </span>
                  </span>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={isActive}
                    aria-label={`${t('Toggle rule', 'Переключить правило', 'Перемкнути правило')} ${r.keyword}`}
                    disabled={disabled}
                    onClick={() => handleToggleRule(r)}
                    className={`relative w-8 h-[18px] rounded-full transition-colors ${
                      isActive ? 'bg-accent-ink' : 'bg-line'
                    }`}
                  >
                    <span
                      className={`block w-3.5 h-3.5 rounded-full bg-canvas shadow transition-transform ${
                        isActive ? 'translate-x-[15px]' : 'translate-x-[2px]'
                      }`}
                    />
                  </button>
                  <button
                    type="button"
                    disabled={disabled}
                    aria-label={`${t('Edit rule', 'Редактировать правило', 'Редагувати правило')} ${r.keyword}`}
                    onClick={() => openEditRule(r)}
                    className="p-1 text-muted hover:text-ink transition-colors"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={disabled}
                    aria-label={`${t('Delete rule', 'Удалить правило', 'Видалити правило')} ${r.keyword}`}
                    onClick={() => setDeleteRuleTarget(r)}
                    className="p-1 text-muted hover:text-danger transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </BentoCard>

      {/* Edit Rule Modal */}
      <SoftModal
        open={Boolean(editRule)}
        onClose={() => !busy && setEditRule(null)}
        title={t('Edit rule', 'Редактировать правило', 'Редагувати правило')}
        maxWidthClass="max-w-sm"
      >
        <form onSubmit={handleSaveRule} className="space-y-3.5">
          <input
            type="text"
            required
            value={editRuleKeyword}
            onChange={(e) => setEditRuleKeyword(e.target.value)}
            placeholder={t('Keyword', 'Ключевое слово', 'Ключове слово')}
            className="w-full h-10 rounded-xl bg-inset border border-line px-3 text-xs text-ink outline-none focus:border-accent-ink/60"
          />
          <SoftSelect<RuleMatchType>
            ariaLabel={t('Match type', 'Тип совпадения', 'Тип збігу')}
            value={editRuleMatchType}
            onChange={(val) => setEditRuleMatchType(val)}
            fullWidth
            options={[
              { value: 'contains', label: t('Contains', 'Содержит', 'Містить') },
              { value: 'starts_with', label: t('Starts with', 'Начинается с', 'Починається з') },
              { value: 'exact', label: t('Exact match', 'Точное совпадение', 'Точний збіг') },
            ]}
          />
          <SoftSelect
            ariaLabel={t('Category', 'Категория', 'Категорія')}
            value={editRuleCategoryId}
            onChange={(val) => setEditRuleCategoryId(val)}
            fullWidth
            options={categories.map((c) => ({
              value: c.id,
              label: c.name,
              dotColor: c.color,
            }))}
          />
          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={busy}
              onClick={() => setEditRule(null)}
              className="px-4 py-2 rounded-xl text-xs text-muted hover:text-ink"
            >
              {t('Cancel', 'Отмена', 'Скасувати')}
            </button>
            <button
              type="submit"
              disabled={busy}
              className="px-4 py-2 rounded-xl bg-ink text-canvas text-xs font-semibold hover:opacity-90"
            >
              {t('Save', 'Сохранить', 'Зберегти')}
            </button>
          </div>
        </form>
      </SoftModal>

      {/* Delete Rule Confirmation */}
      <SoftModal
        open={Boolean(deleteRuleTarget)}
        onClose={() => !busy && setDeleteRuleTarget(null)}
        title={deleteRuleTarget ? `${t('Delete', 'Удалить', 'Видалити')} “${deleteRuleTarget.keyword}”?` : ''}
        maxWidthClass="max-w-sm"
      >
        <div className="flex justify-end gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => setDeleteRuleTarget(null)}
            className="px-4 py-2 rounded-xl text-xs text-muted hover:text-ink"
          >
            {t('Cancel', 'Отмена', 'Скасувати')}
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={handleDeleteRule}
            className="px-4 py-2 rounded-xl bg-danger text-white text-xs font-semibold hover:opacity-90"
          >
            {t('Delete', 'Удалить', 'Видалити')}
          </button>
        </div>
      </SoftModal>
    </>
  );
};
