import { trapDialogTab } from '../ui/dialogFocus';
import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Check, ChevronDown, Clock, Plus, Search, Tag, X } from 'lucide-react';
import { tr } from '../../app/i18n';
import { usePreferences } from '../../app/LifeOSContext';
import { categoryRepository } from '../../repositories/CategoryRepository';
import { Category, CategoryType } from '../../types/finance';
import { CATEGORY_COLOR_PALETTE, CATEGORY_ICON_KEYS, CategoryIcon } from './CategoryIcon';

const RECENT_STORAGE_KEY = 'lifeos_recent_categories_v1';
const MAX_RECENTS = 5;

function loadRecentCategoryIds(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

function recordRecentCategoryId(categoryId: string): string[] {
  if (!categoryId) return loadRecentCategoryIds();
  const next = [categoryId, ...loadRecentCategoryIds().filter((id) => id !== categoryId)].slice(
    0,
    MAX_RECENTS
  );
  try {
    localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(next));
  } catch {
    /* ignore storage errors */
  }
  return next;
}

interface MenuPos {
  top?: number;
  bottom?: number;
  left: number;
  width: number;
  maxHeight: number;
  openUp: boolean;
}

export interface CategoryPickerProps {
  /** Selected category ID, or `''` for uncategorized. */
  value: string;
  onChange: (categoryId: string) => void;
  categories: Category[];
  type: CategoryType;
  onCategoryCreated?: (category: Category) => void;
  /** `'field'` for modals/sheets, `'inline'` for compact click-to-tag pills in transaction rows. */
  variant?: 'field' | 'inline';
  ariaLabel?: string;
  disabled?: boolean;
  className?: string;
}

export const CategoryPicker: React.FC<CategoryPickerProps> = ({
  value,
  onChange,
  categories,
  type,
  onCategoryCreated,
  variant = 'field',
  ariaLabel,
  disabled = false,
  className = '',
}) => {
  const reduceMotion = useReducedMotion();
  const { locale } = usePreferences();
  const t = useCallback(
    (en: string, ruText: string, ukText: string) => tr(locale, en, ruText, ukText),
    [locale]
  );

  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<MenuPos | null>(null);
  const [query, setQuery] = useState('');
  const [recentIds, setRecentIds] = useState<string[]>(() => loadRecentCategoryIds());

  // Inline "+ New category" state
  const [creatingMode, setCreatingMode] = useState(false);
  const [newName, setNewName] = useState('');
  const [newColor, setNewColor] = useState<string>(CATEGORY_COLOR_PALETTE[0]);
  const [newIcon, setNewIcon] = useState<string>(CATEGORY_ICON_KEYS[0]);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const newNameInputRef = useRef<HTMLInputElement>(null);
  const listId = useId();

  const typedCategories = useMemo(
    () => categories.filter((c) => c.type === type).sort((a, b) => a.name.localeCompare(b.name)),
    [categories, type]
  );

  const selectedCategory = useMemo(
    () => (value ? (categories.find((c) => c.id === value) ?? null) : null),
    [categories, value]
  );

  const normalizedQuery = query.trim().toLowerCase();

  const filteredCategories = useMemo(() => {
    if (!normalizedQuery) return typedCategories;
    return typedCategories.filter((c) => c.name.toLowerCase().includes(normalizedQuery));
  }, [typedCategories, normalizedQuery]);

  const recentCategories = useMemo(() => {
    if (normalizedQuery) return [];
    const byId = new Map(typedCategories.map((c) => [c.id, c]));
    return recentIds.map((id) => byId.get(id)).filter((c): c is Category => Boolean(c));
  }, [typedCategories, recentIds, normalizedQuery]);

  const computeMenuPos = useCallback((): MenuPos | null => {
    const el = triggerRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const gap = 6;
    const spaceBelow = vh - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const openUp = spaceBelow < 280 && spaceAbove > spaceBelow;
    const maxHeight = Math.max(220, Math.min(360, openUp ? spaceAbove - gap : spaceBelow - gap));
    const minW = 264;
    const width = Math.min(vw - 24, Math.max(rect.width, minW));
    const left = Math.max(12, Math.min(rect.left, vw - width - 12));

    return openUp
      ? { bottom: vh - rect.top + gap, left, width, maxHeight, openUp: true }
      : { top: rect.bottom + gap, left, width, maxHeight, openUp: false };
  }, []);

  const closePicker = useCallback(() => {
    setOpen(false);
    setQuery('');
    setCreatingMode(false);
    setCreateError(null);
  }, []);

  const openPicker = useCallback(() => {
    if (disabled) return;
    const nextPos = computeMenuPos();
    if (nextPos) setPos(nextPos);
    setRecentIds(loadRecentCategoryIds());
    setQuery('');
    setCreatingMode(false);
    setCreateError(null);
    setOpen(true);
  }, [computeMenuPos, disabled]);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => {
      if (creatingMode) newNameInputRef.current?.focus();
      else searchInputRef.current?.focus();
    }, 20);
    return () => window.clearTimeout(timer);
  }, [open, creatingMode]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      closePicker();
    };
    const onResize = () => {
      const nextPos = computeMenuPos();
      if (nextPos) setPos(nextPos);
    };
    const onScroll = (e: Event) => {
      if (menuRef.current && (e.target === menuRef.current || menuRef.current.contains(e.target as Node))) {
        return;
      }
      const nextPos = computeMenuPos();
      if (nextPos) setPos(nextPos);
    };
    const onKeyCapture = (e: KeyboardEvent) => {
      if (e.key === 'Tab' && menuRef.current) {
        // The picker lives in a portal outside the transaction dialog.
        e.stopPropagation();
        trapDialogTab(menuRef.current, e);
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (creatingMode) {
          setCreatingMode(false);
          setCreateError(null);
        } else {
          closePicker();
          triggerRef.current?.focus();
        }
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('resize', onResize);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('keydown', onKeyCapture, true);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('keydown', onKeyCapture, true);
    };
  }, [open, creatingMode, computeMenuPos, closePicker]);

  const handleSelect = useCallback(
    (categoryId: string) => {
      if (categoryId) {
        setRecentIds(recordRecentCategoryId(categoryId));
      }
      onChange(categoryId);
      closePicker();
      triggerRef.current?.focus();
    },
    [onChange, closePicker]
  );

  const openCreateForm = useCallback(() => {
    setNewName(query.trim());
    setNewColor(CATEGORY_COLOR_PALETTE[typedCategories.length % CATEGORY_COLOR_PALETTE.length]);
    setNewIcon(type === 'income' ? 'briefcase' : CATEGORY_ICON_KEYS[0]);
    setCreateError(null);
    setCreatingMode(true);
  }, [query, typedCategories.length, type]);

  const handleCreateCategory = useCallback(async () => {
    const trimmed = newName.trim();
    if (!trimmed || creating) return;
    setCreating(true);
    setCreateError(null);
    try {
      const created = await categoryRepository.create({
        name: trimmed,
        type,
        color: newColor,
        icon: newIcon,
      });
      onCategoryCreated?.(created);
      setRecentIds(recordRecentCategoryId(created.id));
      onChange(created.id);
      closePicker();
      triggerRef.current?.focus();
    } catch (cause) {
      setCreateError(
        cause instanceof Error
          ? cause.message
          : t('Could not create category.', 'Не удалось создать категорию.', 'Не вдалося створити категорію.')
      );
    } finally {
      setCreating(false);
    }
  }, [newName, creating, type, newColor, newIcon, onCategoryCreated, onChange, closePicker, t]);

  const uncatLabel = t('Uncategorized', 'Без категории', 'Без категорії');
  const effectiveAriaLabel = ariaLabel ?? t('Category', 'Категория', 'Категорія');

  return (
    <>
      {variant === 'inline' ? (
        <button
          ref={triggerRef}
          type="button"
          disabled={disabled}
          aria-label={effectiveAriaLabel}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          onClick={(e) => {
            e.stopPropagation();
            if (open) closePicker();
            else openPicker();
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.stopPropagation();
            }
          }}
          className={`inline-flex items-center gap-1 min-w-0 max-w-full rounded-md px-1.5 py-0.5 text-[10.5px] border transition-colors ${
            selectedCategory
              ? 'bg-inset border-line text-ink hover:border-accent-ink/50'
              : 'bg-inset/60 border-dashed border-line text-muted hover:text-ink hover:border-accent-ink/50'
          } ${open ? 'border-accent-ink/60 text-ink' : ''} ${className}`}
          title={t(
            'Click to change category',
            'Нажмите, чтобы выбрать категорию',
            'Натисніть, щоб обрати категорію'
          )}
        >
          {selectedCategory ? (
            <>
              <CategoryIcon
                icon={selectedCategory.icon}
                color={selectedCategory.color}
                variant="plain"
                size="xs"
              />
              <span className="truncate">{selectedCategory.name}</span>
            </>
          ) : (
            <>
              <Plus className="w-2.5 h-2.5 shrink-0 opacity-70" />
              <span className="truncate">{uncatLabel}</span>
            </>
          )}
        </button>
      ) : (
        <button
          ref={triggerRef}
          type="button"
          disabled={disabled}
          aria-label={effectiveAriaLabel}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          onClick={() => (open ? closePicker() : openPicker())}
          className={`w-full h-10 px-3 rounded-xl bg-inset border border-line inline-flex items-center justify-between gap-2 text-left text-[13px] transition-colors select-none hover:border-accent-ink/40 ${
            open ? 'border-accent-ink/60 text-ink' : 'text-ink'
          } ${className}`}
        >
          <span className="inline-flex items-center gap-2 min-w-0 truncate">
            {selectedCategory ? (
              <>
                <CategoryIcon
                  icon={selectedCategory.icon}
                  color={selectedCategory.color}
                  variant="badge"
                  size="sm"
                />
                <span className="truncate font-medium text-ink">{selectedCategory.name}</span>
              </>
            ) : (
              <>
                <span className="w-5 h-5 rounded-md bg-card border border-line inline-flex items-center justify-center shrink-0 text-muted">
                  <Tag className="w-3 h-3" />
                </span>
                <span className="truncate text-muted">{uncatLabel}</span>
              </>
            )}
          </span>
          <ChevronDown
            className={`w-3.5 h-3.5 shrink-0 text-muted transition-transform duration-150 ${
              open ? 'rotate-180 text-ink' : ''
            }`}
            strokeWidth={1.75}
          />
        </button>
      )}

      {typeof document !== 'undefined' &&
        (open || !reduceMotion) &&
        createPortal(
          <AnimatePresence>
            {open && pos && (
              <motion.div
                ref={menuRef}
                id={listId}
                role="dialog"
                aria-label={effectiveAriaLabel}
                onClick={(e) => e.stopPropagation()}
                initial={{ opacity: 0, scale: 0.97, y: pos.openUp ? 4 : -4 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.98, y: pos.openUp ? 3 : -3 }}
                transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                style={{
                  position: 'fixed',
                  top: pos.top,
                  bottom: pos.bottom,
                  left: pos.left,
                  width: pos.width,
                  maxHeight: pos.maxHeight,
                  transformOrigin: pos.openUp ? 'bottom center' : 'top center',
                  willChange: 'transform, opacity',
                }}
                className="z-[130] flex flex-col rounded-[16px] glass-popover border overflow-hidden"
              >
                {creatingMode ? (
                  <div className="p-3 space-y-3 overflow-y-auto">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-ink">
                        {t('New category', 'Новая категория', 'Нова категорія')}
                      </span>
                      <button
                        type="button"
                        onClick={() => setCreatingMode(false)}
                        className="p-1 rounded-lg text-muted hover:text-ink"
                        aria-label={t('Back', 'Назад', 'Назад')}
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {createError && (
                      <p role="alert" className="text-[11px] text-danger">
                        {createError}
                      </p>
                    )}

                    <div className="flex items-center gap-2">
                      <CategoryIcon icon={newIcon} color={newColor} variant="badge" size="md" />
                      <input
                        ref={newNameInputRef}
                        type="text"
                        value={newName}
                        onChange={(e) => setNewName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            void handleCreateCategory();
                          }
                        }}
                        placeholder={t('Category name…', 'Название категории…', 'Назва категорії…')}
                        className="flex-1 min-w-0 h-8 rounded-lg bg-inset border border-line px-2.5 text-xs text-ink outline-none focus:border-accent-ink/60"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <span className="text-[10.5px] font-medium text-muted">
                        {t('Color', 'Цвет', 'Колір')}
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {CATEGORY_COLOR_PALETTE.map((color) => (
                          <button
                            key={color}
                            type="button"
                            onClick={() => setNewColor(color)}
                            aria-label={color}
                            aria-pressed={newColor === color}
                            className={`w-5 h-5 rounded-full transition-transform ${
                              newColor === color
                                ? 'scale-110 ring-2 ring-ink/70 ring-offset-1 ring-offset-card'
                                : 'hover:scale-105'
                            }`}
                            style={{ backgroundColor: color }}
                          />
                        ))}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <span className="text-[10.5px] font-medium text-muted">
                        {t('Icon', 'Иконка', 'Іконка')}
                      </span>
                      <div className="grid grid-cols-8 gap-1">
                        {CATEGORY_ICON_KEYS.map((iconKey) => {
                          const active = newIcon === iconKey;
                          return (
                            <button
                              key={iconKey}
                              type="button"
                              onClick={() => setNewIcon(iconKey)}
                              aria-label={iconKey}
                              aria-pressed={active}
                              className={`h-7 rounded-lg flex items-center justify-center border transition-colors ${
                                active
                                  ? 'bg-inset border-accent-ink/60'
                                  : 'border-transparent hover:bg-inset/70'
                              }`}
                            >
                              <CategoryIcon
                                icon={iconKey}
                                color={active ? newColor : undefined}
                                variant="plain"
                                size="sm"
                              />
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="flex items-center justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setCreatingMode(false)}
                        className="px-2.5 py-1.5 rounded-lg text-[11px] text-muted hover:text-ink"
                      >
                        {t('Cancel', 'Отмена', 'Скасувати')}
                      </button>
                      <button
                        type="button"
                        disabled={creating || !newName.trim()}
                        onClick={() => void handleCreateCategory()}
                        className="px-3 py-1.5 rounded-lg bg-ink text-canvas text-[11px] font-semibold hover:opacity-90 disabled:opacity-40"
                      >
                        {creating
                          ? t('Creating…', 'Создание…', 'Створення…')
                          : t('Create', 'Создать', 'Створити')}
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    {/* Search box */}
                    <div className="p-2 border-b border-line/60 shrink-0">
                      <div className="relative flex items-center">
                        <Search className="w-3.5 h-3.5 text-muted absolute left-2.5 pointer-events-none" />
                        <input
                          ref={searchInputRef}
                          type="text"
                          value={query}
                          onChange={(e) => setQuery(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && filteredCategories.length === 1) {
                              e.preventDefault();
                              handleSelect(filteredCategories[0].id);
                            }
                          }}
                          placeholder={t('Search category…', 'Поиск категории…', 'Пошук категорії…')}
                          className="w-full h-8 rounded-lg bg-inset border border-line pl-8 pr-7 text-xs text-ink outline-none focus:border-accent-ink/60"
                        />
                        {query && (
                          <button
                            type="button"
                            onClick={() => setQuery('')}
                            className="absolute right-2 text-muted hover:text-ink"
                            aria-label={t('Clear search', 'Очистить поиск', 'Очистити пошук')}
                          >
                            <X className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Scrollable options list */}
                    <div
                      role="listbox"
                      aria-label={effectiveAriaLabel}
                      className="flex-1 min-h-0 overflow-y-auto p-1.5 space-y-1"
                    >
                      {/* Recent section */}
                      {recentCategories.length > 0 && (
                        <div className="space-y-0.5 pb-1">
                          <div className="px-2 py-1 text-[11px] font-medium text-muted inline-flex items-center gap-1">
                            <Clock className="w-2.5 h-2.5" />
                            {t('Recent', 'Недавние', 'Нещодавні')}
                          </div>
                          {recentCategories.map((cat) => {
                            const isSelected = value === cat.id;
                            return (
                              <button
                                key={`recent-${cat.id}`}
                                type="button"
                                role="option"
                                aria-selected={isSelected}
                                onClick={() => handleSelect(cat.id)}
                                className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-left text-xs transition-colors ${
                                  isSelected
                                    ? 'bg-inset text-ink font-medium'
                                    : 'text-ink/85 hover:bg-inset/70'
                                }`}
                              >
                                <span className="inline-flex items-center gap-2 min-w-0">
                                  <CategoryIcon icon={cat.icon} color={cat.color} size="sm" />
                                  <span className="truncate">{cat.name}</span>
                                </span>
                                {isSelected && (
                                  <Check className="w-3.5 h-3.5 text-accent-ink shrink-0" strokeWidth={2.4} />
                                )}
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {/* All categories section */}
                      <div className="space-y-0.5">
                        <div className="px-2 py-1 text-[11px] font-medium text-muted">
                          {t('All categories', 'Все категории', 'Усі категорії')}
                        </div>
                        {filteredCategories.length === 0 ? (
                          <div className="px-2 py-3 text-center text-[11px] text-muted">
                            {t('No matching categories', 'Категории не найдены', 'Категорій не знайдено')}
                          </div>
                        ) : (
                          filteredCategories.map((cat) => {
                            const isSelected = value === cat.id;
                            return (
                              <button
                                key={cat.id}
                                type="button"
                                role="option"
                                aria-selected={isSelected}
                                onClick={() => handleSelect(cat.id)}
                                className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-left text-xs transition-colors ${
                                  isSelected
                                    ? 'bg-inset text-ink font-medium'
                                    : 'text-ink/85 hover:bg-inset/70'
                                }`}
                              >
                                <span className="inline-flex items-center gap-2 min-w-0">
                                  <CategoryIcon icon={cat.icon} color={cat.color} size="sm" />
                                  <span className="truncate">{cat.name}</span>
                                </span>
                                {isSelected && (
                                  <Check className="w-3.5 h-3.5 text-accent-ink shrink-0" strokeWidth={2.4} />
                                )}
                              </button>
                            );
                          })
                        )}
                      </div>

                      {/* Uncategorized option */}
                      {!normalizedQuery && (
                        <div className="pt-1 border-t border-line/60">
                          <button
                            type="button"
                            role="option"
                            aria-selected={value === ''}
                            onClick={() => handleSelect('')}
                            className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-left text-xs transition-colors ${
                              value === ''
                                ? 'bg-inset text-ink font-medium'
                                : 'text-muted hover:text-ink hover:bg-inset/70'
                            }`}
                          >
                            <span className="inline-flex items-center gap-2 min-w-0">
                              <span className="w-5 h-5 rounded-md bg-card border border-line inline-flex items-center justify-center shrink-0 text-muted">
                                <Tag className="w-3 h-3" />
                              </span>
                              <span className="truncate">{uncatLabel}</span>
                            </span>
                            {value === '' && (
                              <Check className="w-3.5 h-3.5 text-accent-ink shrink-0" strokeWidth={2.4} />
                            )}
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Footer: "+ New category" */}
                    <div className="p-1.5 border-t border-line/60 shrink-0">
                      <button
                        type="button"
                        onClick={openCreateForm}
                        className="w-full flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-accent-ink hover:bg-accent/15 transition-colors"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>
                          {query.trim()
                            ? `${t('New category', 'Новая категория', 'Нова категорія')}: «${query.trim()}»`
                            : t('New category', 'Новая категория', 'Нова категорія')}
                        </span>
                      </button>
                    </div>
                  </>
                )}
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </>
  );
};
