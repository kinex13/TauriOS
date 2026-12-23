import React, { useCallback, useMemo, useState } from 'react';
import {
  Briefcase,
  Car,
  Check,
  Coffee,
  Gamepad2,
  Gift,
  GraduationCap,
  Heart,
  Home,
  LucideIcon,
  Pencil,
  Plane,
  Plus,
  Search,
  Shirt,
  ShoppingCart,
  SlidersHorizontal,
  Sparkles,
  Tag,
  Trash2,
  TrendingUp,
  Utensils,
  X,
  Zap,
} from 'lucide-react';
import { usePreferences, useWorkspace } from '../../../app/LifeOSContext';
import { getIntlLocale, tr } from '../../../app/i18n';
import { BentoCard } from '../../../components/bento/BentoCard';
import { SoftModal } from '../../../components/ui/SoftModal';
import { SoftSelect } from '../../../components/ui/SoftSelect';
import { categoryRepository } from '../../../repositories/CategoryRepository';
import { ruleRepository } from '../../../repositories/RuleRepository';
import { MonthlyBudgetSource } from '../../../services/BudgetService';
import { currencyService } from '../../../services/CurrencyService';
import { Category, CategoryType } from '../../../types/finance';

export const CATEGORY_COLOR_SWATCHES = [
  '#10b981',
  '#22c55e',
  '#06b6d4',
  '#3b82f6',
  '#6366f1',
  '#8b5cf6',
  '#ec4899',
  '#ef4444',
  '#f97316',
  '#f59e0b',
  '#14b8a6',
  '#64748b',
] as const;

export const CATEGORY_ICON_KEYS = [
  'shopping-cart',
  'car',
  'coffee',
  'home',
  'heart',
  'sparkles',
  'briefcase',
  'trending-up',
  'utensils',
  'gamepad-2',
  'plane',
  'gift',
  'zap',
  'graduation-cap',
  'shirt',
  'tag',
] as const;

type CategoryIconKey = (typeof CATEGORY_ICON_KEYS)[number];

const CATEGORY_ICON_MAP: Record<CategoryIconKey, LucideIcon> = {
  'shopping-cart': ShoppingCart,
  car: Car,
  coffee: Coffee,
  home: Home,
  heart: Heart,
  sparkles: Sparkles,
  briefcase: Briefcase,
  'trending-up': TrendingUp,
  utensils: Utensils,
  'gamepad-2': Gamepad2,
  plane: Plane,
  gift: Gift,
  zap: Zap,
  'graduation-cap': GraduationCap,
  shirt: Shirt,
  tag: Tag,
};

function resolveCategoryIcon(iconKey?: string | null): LucideIcon {
  if (!iconKey) return Tag;
  return CATEGORY_ICON_MAP[iconKey as CategoryIconKey] ?? Tag;
}

interface ColorAndIconPickerProps {
  color: string;
  icon: string;
  onChangeColor: (color: string) => void;
  onChangeIcon: (icon: string) => void;
  colorLabel: string;
  iconLabel: string;
  disabled?: boolean;
}

const ColorAndIconPicker: React.FC<ColorAndIconPickerProps> = ({
  color,
  icon,
  onChangeColor,
  onChangeIcon,
  colorLabel,
  iconLabel,
  disabled = false,
}) => (
  <div className="bento-inner p-3 space-y-3">
    <div className="space-y-1.5">
      <div className="text-[11px] font-medium text-muted">{colorLabel}</div>
      <div role="radiogroup" aria-label={colorLabel} className="flex flex-wrap items-center gap-2">
        {CATEGORY_COLOR_SWATCHES.map((swatch) => {
          const selected = color.toLowerCase() === swatch.toLowerCase();
          return (
            <button
              key={swatch}
              type="button"
              role="radio"
              aria-checked={selected}
              aria-label={swatch}
              disabled={disabled}
              onClick={() => onChangeColor(swatch)}
              className={`w-6 h-6 rounded-full flex items-center justify-center transition-transform ${
                selected ? 'ring-2 ring-offset-2 ring-offset-card ring-ink scale-105' : 'hover:scale-110'
              }`}
              style={{ backgroundColor: swatch }}
            >
              {selected && <Check className="w-3.5 h-3.5 text-white drop-shadow-xs" strokeWidth={3} />}
            </button>
          );
        })}
      </div>
    </div>

    <div className="space-y-1.5">
      <div className="text-[11px] font-medium text-muted">{iconLabel}</div>
      <div role="radiogroup" aria-label={iconLabel} className="grid grid-cols-8 gap-1.5">
        {CATEGORY_ICON_KEYS.map((key) => {
          const IconComp = CATEGORY_ICON_MAP[key];
          const selected = icon === key;
          return (
            <button
              key={key}
              type="button"
              role="radio"
              aria-checked={selected}
              aria-label={key}
              title={key}
              disabled={disabled}
              onClick={() => onChangeIcon(key)}
              className={`h-8 rounded-lg flex items-center justify-center border transition-colors ${
                selected
                  ? 'border-accent-ink bg-accent/15 text-ink'
                  : 'border-line/70 bg-card/70 text-muted hover:text-ink hover:border-line'
              }`}
              style={selected ? { color, borderColor: color, backgroundColor: `${color}22` } : undefined}
            >
              <IconComp className="w-3.5 h-3.5" />
            </button>
          );
        })}
      </div>
    </div>
  </div>
);

interface CategoriesSettingsProps {
  categories: Category[];
  spentByCategoryId: Map<string, number>;
  rulesCountByCategoryId: Map<string, number>;
  effectiveBudgetPreview: {
    source: MonthlyBudgetSource;
    amount: number | null;
    spentInDisplay: number;
  };
  loading: boolean;
  loadError: string | null;
  busy: boolean;
  disabled: boolean;
  runAction: (action: () => Promise<void>) => Promise<void>;
  onOpenBudgetModal: () => void;
  onNotify: (msg: string) => void;
}

export const CategoriesSettings: React.FC<CategoriesSettingsProps> = ({
  categories,
  spentByCategoryId,
  rulesCountByCategoryId,
  effectiveBudgetPreview,
  loading,
  loadError,
  busy,
  disabled,
  runAction,
  onOpenBudgetModal,
  onNotify,
}) => {
  const { locale, displayCurrency } = usePreferences();
  const { bumpRevision } = useWorkspace();

  const t = useCallback(
    (en: string, ruText: string, ukText: string) => tr(locale, en, ruText, ukText),
    [locale]
  );
  const intlLoc = getIntlLocale(locale);

  const [catSearch, setCatSearch] = useState('');
  const [catName, setCatName] = useState('');
  const [catType, setCatType] = useState<CategoryType>('expense');
  const [catColor, setCatColor] = useState<string>(CATEGORY_COLOR_SWATCHES[0]);
  const [catIcon, setCatIcon] = useState<string>('tag');
  const [catLimit, setCatLimit] = useState('');
  const [showAddPicker, setShowAddPicker] = useState(false);

  const [editCat, setEditCat] = useState<Category | null>(null);
  const [editCatName, setEditCatName] = useState('');
  const [editCatType, setEditCatType] = useState<CategoryType>('expense');
  const [editCatColor, setEditCatColor] = useState<string>(CATEGORY_COLOR_SWATCHES[0]);
  const [editCatIcon, setEditCatIcon] = useState<string>('tag');
  const [editCatLimit, setEditCatLimit] = useState('');

  const [deleteCatTarget, setDeleteCatTarget] = useState<Category | null>(null);

  const filteredCategories = useMemo(() => {
    const q = catSearch.trim().toLowerCase();
    if (!q) return categories;
    return categories.filter((c) => c.name.toLowerCase().includes(q));
  }, [categories, catSearch]);

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    await runAction(async () => {
      if (!catName.trim()) {
        throw new Error(
          t('Enter a category name.', 'Введите название категории.', 'Введіть назву категорії.')
        );
      }
      const rawLimit = catType === 'expense' && catLimit.trim() ? Number(catLimit) : null;
      if (rawLimit !== null && (!Number.isFinite(rawLimit) || rawLimit < 0)) {
        throw new Error(
          t(
            'The limit must be a number of zero or more.',
            'Лимит должен быть числом от нуля.',
            'Ліміт має бути числом від нуля.'
          )
        );
      }
      const limit =
        rawLimit === null
          ? null
          : Math.round(currencyService.convert(rawLimit, displayCurrency, 'UAH') * 100) / 100;
      await categoryRepository.create({
        name: catName.trim(),
        type: catType,
        color: catColor,
        icon: catIcon,
        monthly_limit: limit,
      });
      setCatName('');
      setCatLimit('');
      setShowAddPicker(false);
      bumpRevision();
      onNotify(t('Category added.', 'Категория добавлена.', 'Категорію додано.'));
    });
  };

  const openEditCategory = (cat: Category) => {
    setEditCat(cat);
    setEditCatName(cat.name);
    setEditCatType(cat.type);
    setEditCatColor(cat.color || CATEGORY_COLOR_SWATCHES[0]);
    setEditCatIcon(cat.icon || 'tag');
    setEditCatLimit(
      cat.monthly_limit !== null
        ? String(Math.round(currencyService.convert(cat.monthly_limit, 'UAH', displayCurrency) * 100) / 100)
        : ''
    );
  };

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editCat) return;
    await runAction(async () => {
      if (!editCatName.trim()) {
        throw new Error(
          t('Enter a category name.', 'Введите название категории.', 'Введіть назву категорії.')
        );
      }
      const rawLimit = editCatType === 'expense' && editCatLimit.trim() ? Number(editCatLimit) : null;
      if (rawLimit !== null && (!Number.isFinite(rawLimit) || rawLimit < 0)) {
        throw new Error(
          t(
            'The limit must be a number of zero or more.',
            'Лимит должен быть числом от нуля.',
            'Ліміт має бути числом від нуля.'
          )
        );
      }
      const limit =
        rawLimit === null
          ? null
          : Math.round(currencyService.convert(rawLimit, displayCurrency, 'UAH') * 100) / 100;
      await categoryRepository.update(editCat.id, {
        name: editCatName.trim(),
        type: editCatType,
        color: editCatColor,
        icon: editCatIcon,
        monthly_limit: limit,
      });
      setEditCat(null);
      bumpRevision();
      onNotify(t('Category updated.', 'Категория обновлена.', 'Категорію оновлено.'));
    });
  };

  const handleDeleteCategory = () => {
    if (!deleteCatTarget) return;
    const id = deleteCatTarget.id;
    void runAction(async () => {
      await ruleRepository.softDeleteByCategoryId(id);
      await categoryRepository.softDelete(id);
      setDeleteCatTarget(null);
      bumpRevision();
      onNotify(t('Deleted.', 'Удалено.', 'Видалено.'));
    });
  };

  const linkedRulesCount = deleteCatTarget ? (rulesCountByCategoryId.get(deleteCatTarget.id) ?? 0) : 0;
  const ActiveAddIcon = resolveCategoryIcon(catIcon);

  return (
    <>
      <BentoCard tone="settings" className="lg:col-span-6 p-5 flex flex-col gap-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-medium text-ink">
            <Tag className="w-4 h-4 text-accent-ink" />
            <h2>{t('Categories & Monthly Limits', 'Категории и лимиты', 'Категорії та ліміти')}</h2>
          </div>
          <span className="px-2 py-0.5 rounded-full bg-inset border border-line text-[11px] text-muted tabular-nums">
            {categories.length}
          </span>
        </div>

        <div className="bento-inner p-3 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-ink">
              <span>{t('Overall Monthly Budget', 'Общий бюджет месяца', 'Загальний бюджет місяця')}</span>
              {effectiveBudgetPreview.source !== 'none' && (
                <span className="px-2 py-0.5 rounded-full bg-card border border-line text-[10px] text-muted font-normal">
                  {effectiveBudgetPreview.source === 'month_override'
                    ? t('This month', 'Этот месяц', 'Цей місяць')
                    : effectiveBudgetPreview.source === 'default'
                      ? t('Default', 'Базовый', 'Базовий')
                      : t('Sum of categories', 'Сумма категорий', 'Сума категорій')}
                </span>
              )}
            </div>
            <div className="text-[11px] text-muted tabular-nums mt-0.5 truncate">
              {effectiveBudgetPreview.amount !== null
                ? `${effectiveBudgetPreview.spentInDisplay.toLocaleString(intlLoc, {
                    maximumFractionDigits: 0,
                  })} / ${effectiveBudgetPreview.amount.toLocaleString(intlLoc, {
                    maximumFractionDigits: 0,
                  })} ${displayCurrency}`
                : t(
                    'Not set — click Configure to set a limit',
                    'Не задан — нажмите «Настроить»',
                    'Не задано — натисніть «Налаштувати»'
                  )}
            </div>
          </div>
          <button
            type="button"
            disabled={disabled}
            onClick={onOpenBudgetModal}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-xl bg-card border border-line text-xs font-medium text-ink hover:border-accent/60 transition-colors shrink-0"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-accent-ink" />
            {t('Configure', 'Настроить', 'Налаштувати')}
          </button>
        </div>

        {/* Add Category Form with Curated Swatch + Lucide Icon Picker */}
        <form onSubmit={handleAddCategory} className="space-y-2">
          <fieldset disabled={disabled} className="min-w-0 space-y-2">
            <div className="flex gap-2">
              <button
                type="button"
                aria-expanded={showAddPicker}
                aria-label={t(
                  'Choose category color and icon',
                  'Выбрать цвет и иконку категории',
                  'Обрати колір та іконку категорії'
                )}
                title={t('Color & Icon', 'Цвет и иконка', 'Колір та іконка')}
                onClick={() => setShowAddPicker((v) => !v)}
                className="w-9 h-9 rounded-xl border border-line flex items-center justify-center shrink-0 transition-transform hover:scale-105"
                style={{ backgroundColor: `${catColor}22`, color: catColor, borderColor: `${catColor}66` }}
              >
                <ActiveAddIcon className="w-4 h-4" />
              </button>
              <input
                id="settings-category-name"
                type="text"
                required
                placeholder={t(
                  'Category name (e.g. Groceries)…',
                  'Название категории (напр. Продукты)…',
                  'Назва категорії (напр. Продукти)…'
                )}
                value={catName}
                onChange={(e) => setCatName(e.target.value)}
                className="min-w-0 flex-1 h-9 rounded-xl bg-inset border border-line px-3 text-xs text-ink outline-none focus:border-accent-ink/60"
              />
            </div>

            {showAddPicker && (
              <ColorAndIconPicker
                color={catColor}
                icon={catIcon}
                onChangeColor={setCatColor}
                onChangeIcon={setCatIcon}
                colorLabel={t('Color palette', 'Палитра цветов', 'Палітра кольорів')}
                iconLabel={t('Category icon', 'Иконка категории', 'Іконка категорії')}
                disabled={disabled}
              />
            )}

            <div
              className={`grid gap-2 items-center ${
                catType === 'expense'
                  ? 'grid-cols-[112px_minmax(0,1fr)_auto]'
                  : 'grid-cols-[minmax(0,1fr)_auto]'
              }`}
            >
              <SoftSelect<CategoryType>
                ariaLabel={t('Category type', 'Тип категории', 'Тип категорії')}
                value={catType}
                onChange={(val) => setCatType(val)}
                disabled={disabled}
                fullWidth
                menuMinWidth={124}
                options={[
                  { value: 'expense', label: t('Expense', 'Расход', 'Витрата') },
                  { value: 'income', label: t('Income', 'Доход', 'Дохід') },
                ]}
              />
              {catType === 'expense' && (
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  aria-label={`${t('Limit', 'Лимит', 'Ліміт')}, ${displayCurrency}`}
                  placeholder={`${t('Monthly limit', 'Лимит в мес.', 'Ліміт на міс.')}, ${displayCurrency}`}
                  value={catLimit}
                  onChange={(e) => setCatLimit(e.target.value)}
                  className="min-w-0 w-full h-9 rounded-xl bg-inset border border-line px-3 text-xs text-ink outline-none focus:border-accent-ink/60"
                />
              )}
              <button
                type="submit"
                className="inline-flex items-center gap-1 h-9 px-3.5 rounded-xl bg-ink text-canvas text-xs font-semibold hover:opacity-90 shrink-0 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                {t('Add', 'Добавить', 'Додати')}
              </button>
            </div>
          </fieldset>
        </form>

        <div className="relative">
          <Search className="w-3.5 h-3.5 text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={catSearch}
            onChange={(e) => setCatSearch(e.target.value)}
            placeholder={t('Filter categories…', 'Поиск категорий…', 'Пошук категорій…')}
            className="w-full h-9 rounded-xl bg-inset border border-line pl-8 pr-8 text-xs text-ink outline-none focus:border-accent-ink/60"
          />
          {catSearch && (
            <button
              type="button"
              onClick={() => setCatSearch('')}
              aria-label={t('Clear search', 'Очистить поиск', 'Очистити пошук')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted hover:text-ink"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="divide-y divide-line max-h-[460px] overflow-y-auto pr-0.5 flex-1">
          {!loading && !loadError && filteredCategories.length === 0 && (
            <p className="py-6 text-center text-xs text-muted">
              {t('No categories found.', 'Категории не найдены.', 'Категорії не знайдені.')}
            </p>
          )}
          {filteredCategories.map((cat) => {
            const spent = spentByCategoryId.get(cat.id) ?? 0;
            const limit = cat.monthly_limit ?? 0;
            const pct = limit > 0 ? Math.min(100, Math.round((spent / limit) * 100)) : 0;
            const pctColor =
              limit <= 0 ? 'bg-accent' : spent > limit ? 'bg-danger' : pct >= 80 ? 'bg-warn' : 'bg-accent';
            const CatIcon = resolveCategoryIcon(cat.icon);

            return (
              <div key={cat.id} className="bento-row px-2.5 py-2.5 space-y-1.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <span
                      className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0"
                      style={{ backgroundColor: `${cat.color}20`, color: cat.color }}
                    >
                      <CatIcon className="w-3.5 h-3.5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-medium text-ink truncate">{cat.name}</span>
                        <span className="px-1.5 py-0.5 rounded-md bg-inset border border-line/70 text-[10px] text-muted shrink-0">
                          {cat.type === 'expense'
                            ? t('Expense', 'Расход', 'Витрата')
                            : t('Income', 'Доход', 'Дохід')}
                        </span>
                      </div>
                      {cat.monthly_limit !== null && (
                        <div className="tabular-nums text-[10.5px] text-muted mt-0.5">
                          {Math.round(currencyService.convert(spent, 'UAH', displayCurrency)).toLocaleString(
                            intlLoc
                          )}{' '}
                          /{' '}
                          {Math.round(
                            currencyService.convert(cat.monthly_limit, 'UAH', displayCurrency)
                          ).toLocaleString(intlLoc)}{' '}
                          {displayCurrency}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={disabled}
                      aria-label={`${t('Edit', 'Редактировать', 'Редагувати')} ${cat.name}`}
                      onClick={() => openEditCategory(cat)}
                      className="p-1.5 rounded-lg text-muted hover:text-ink hover:bg-inset transition-colors"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={disabled}
                      aria-label={`${t('Delete', 'Удалить', 'Видалити')} ${cat.name}`}
                      onClick={() => setDeleteCatTarget(cat)}
                      className="p-1.5 rounded-lg text-muted hover:text-danger hover:bg-danger/10 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {cat.type === 'expense' && limit > 0 && (
                  <div className="flex items-center gap-2 pl-9">
                    <div className="flex-1 h-1.5 rounded-full bg-inset overflow-hidden">
                      <div
                        className={`h-full rounded-full ${pctColor} transition-all`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <span
                      className={`text-[10.5px] tabular-nums shrink-0 ${
                        spent > limit ? 'text-danger' : pct >= 80 ? 'text-warn' : 'text-muted'
                      }`}
                    >
                      {Math.round((spent / limit) * 100)}%
                    </span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </BentoCard>

      {/* Edit Category Modal */}
      <SoftModal
        open={Boolean(editCat)}
        onClose={() => !busy && setEditCat(null)}
        title={t('Edit category', 'Редактировать категорию', 'Редагувати категорію')}
        maxWidthClass="max-w-sm"
      >
        <form onSubmit={handleSaveCategory} className="space-y-3.5">
          <div className="flex items-center gap-2">
            {(() => {
              const EditIcon = resolveCategoryIcon(editCatIcon);
              return (
                <span
                  className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border"
                  style={{
                    backgroundColor: `${editCatColor}22`,
                    color: editCatColor,
                    borderColor: `${editCatColor}66`,
                  }}
                >
                  <EditIcon className="w-4 h-4" />
                </span>
              );
            })()}
            <input
              type="text"
              required
              value={editCatName}
              onChange={(e) => setEditCatName(e.target.value)}
              className="flex-1 min-w-0 h-10 rounded-xl bg-inset border border-line px-3 text-xs text-ink outline-none focus:border-accent-ink/60"
            />
          </div>

          <ColorAndIconPicker
            color={editCatColor}
            icon={editCatIcon}
            onChangeColor={setEditCatColor}
            onChangeIcon={setEditCatIcon}
            colorLabel={t('Color palette', 'Палитра цветов', 'Палітра кольорів')}
            iconLabel={t('Category icon', 'Иконка категории', 'Іконка категорії')}
            disabled={busy}
          />

          <div className="grid grid-cols-2 gap-2">
            <SoftSelect<CategoryType>
              ariaLabel={t('Category type', 'Тип категории', 'Тип категорії')}
              value={editCatType}
              onChange={(val) => setEditCatType(val)}
              fullWidth
              options={[
                { value: 'expense', label: t('Expense', 'Расход', 'Витрата') },
                { value: 'income', label: t('Income', 'Доход', 'Дохід') },
              ]}
            />
            {editCatType === 'expense' && (
              <input
                type="number"
                min="0"
                step="0.01"
                placeholder={`${t('Limit', 'Лимит', 'Ліміт')}, ${displayCurrency}`}
                value={editCatLimit}
                onChange={(e) => setEditCatLimit(e.target.value)}
                className="h-10 rounded-xl bg-inset border border-line px-3 text-xs text-ink outline-none focus:border-accent-ink/60"
              />
            )}
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={busy}
              onClick={() => setEditCat(null)}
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

      {/* Delete Category Confirmation */}
      <SoftModal
        open={Boolean(deleteCatTarget)}
        onClose={() => !busy && setDeleteCatTarget(null)}
        title={deleteCatTarget ? `${t('Delete', 'Удалить', 'Видалити')} “${deleteCatTarget.name}”?` : ''}
        maxWidthClass="max-w-sm"
      >
        <div className="space-y-4">
          <p className="text-xs text-muted leading-relaxed">
            {linkedRulesCount > 0
              ? t(
                  `Linked auto-categorization rules (${linkedRulesCount}) will also be deleted. Existing transactions will remain uncategorized.`,
                  `Также будут удалены связанные правила автокатегоризации (${linkedRulesCount} шт.). Существующие операции сохранятся без категории.`,
                  `Також буде видалено пов’язані правила автокатегоризації (${linkedRulesCount} шт.). Існуючі операції збережуться без категорії.`
                )
              : t(
                  'Existing transactions will be kept as uncategorized. This action cannot be undone.',
                  'Существующие операции сохранятся, но станут без категории. Это действие нельзя отменить.',
                  'Існуючі операції збережуться без категорії. Цю дію неможливо скасувати.'
                )}
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => setDeleteCatTarget(null)}
              className="px-4 py-2 rounded-xl text-xs text-muted hover:text-ink"
            >
              {t('Cancel', 'Отмена', 'Скасувати')}
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={handleDeleteCategory}
              className="px-4 py-2 rounded-xl bg-danger text-white text-xs font-semibold hover:opacity-90"
            >
              {t('Delete', 'Удалить', 'Видалити')}
            </button>
          </div>
        </div>
      </SoftModal>
    </>
  );
};
