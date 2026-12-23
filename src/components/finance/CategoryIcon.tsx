import React, { memo } from 'react';
import {
  Banknote,
  Book,
  Briefcase,
  Bus,
  Car,
  Coffee,
  CreditCard,
  Dumbbell,
  Film,
  Fuel,
  Gamepad2,
  Gift,
  GraduationCap,
  Heart,
  Home,
  Landmark,
  Layers,
  Music,
  PawPrint,
  Phone,
  Pill,
  Plane,
  Receipt,
  Shirt,
  ShoppingBag,
  ShoppingCart,
  Sparkles,
  Tag,
  TrendingUp,
  Utensils,
  Wallet,
  Wifi,
  Zap,
  type LucideIcon,
} from 'lucide-react';

/** Curated kebab-case icon keys aligned with SeedService, SpendingCategoryWidget, and CategoriesSettings. */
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

export type CategoryIconKey = (typeof CATEGORY_ICON_KEYS)[number];

export const CATEGORY_COLOR_PALETTE = [
  '#10b981',
  '#3b82f6',
  '#f59e0b',
  '#8b5cf6',
  '#ef4444',
  '#ec4899',
  '#06b6d4',
  '#22c55e',
  '#6366f1',
  '#64748b',
] as const;

const ICON_MAP: Record<string, LucideIcon> = {
  'shopping-cart': ShoppingCart,
  'shopping-bag': ShoppingBag,
  car: Car,
  coffee: Coffee,
  home: Home,
  heart: Heart,
  sparkles: Sparkles,
  briefcase: Briefcase,
  'trending-up': TrendingUp,
  tag: Tag,
  'credit-card': CreditCard,
  banknote: Banknote,
  landmark: Landmark,
  wallet: Wallet,
  utensils: Utensils,
  plane: Plane,
  film: Film,
  music: Music,
  book: Book,
  gift: Gift,
  zap: Zap,
  wifi: Wifi,
  phone: Phone,
  'gamepad-2': Gamepad2,
  dumbbell: Dumbbell,
  'graduation-cap': GraduationCap,
  pill: Pill,
  bus: Bus,
  fuel: Fuel,
  shirt: Shirt,
  'paw-print': PawPrint,
  receipt: Receipt,
  layers: Layers,
};

export function resolveCategoryLucideIcon(icon?: string | null): LucideIcon | null {
  const key = icon?.trim().toLowerCase();
  if (!key) return null;
  return ICON_MAP[key] ?? null;
}

function isEmojiGlyph(icon?: string | null): string | null {
  const trimmed = icon?.trim();
  if (!trimmed) return null;
  if (/[^\x20-\x7E]/.test(trimmed) && trimmed.length <= 4) {
    return trimmed;
  }
  return null;
}

export interface CategoryIconProps {
  icon?: string | null;
  color?: string | null;
  /** `'badge'` renders a tinted rounded container; `'plain'` renders only the glyph. */
  variant?: 'badge' | 'plain';
  size?: 'xs' | 'sm' | 'md';
  className?: string;
}

const SIZE_MAP = {
  xs: { box: 'w-4 h-4 rounded', icon: 'w-2.5 h-2.5', emoji: 'text-[10px]' },
  sm: { box: 'w-5 h-5 rounded-md', icon: 'w-3 h-3', emoji: 'text-[11px]' },
  md: { box: 'w-6 h-6 rounded-lg', icon: 'w-3.5 h-3.5', emoji: 'text-xs' },
} as const;

export const CategoryIcon: React.FC<CategoryIconProps> = memo(
  ({ icon, color, variant = 'badge', size = 'sm', className = '' }) => {
    const resolvedColor = color?.trim() || '#64748b';
    const IconComponent = resolveCategoryLucideIcon(icon);
    const emoji = IconComponent ? null : isEmojiGlyph(icon);
    const sz = SIZE_MAP[size];

    const glyph = emoji ? (
      <span className={`leading-none ${sz.emoji}`} aria-hidden="true">
        {emoji}
      </span>
    ) : IconComponent ? (
      <IconComponent className={sz.icon} strokeWidth={2} aria-hidden="true" />
    ) : (
      <Tag className={sz.icon} strokeWidth={2} aria-hidden="true" />
    );

    if (variant === 'plain') {
      return (
        <span
          className={`inline-flex items-center justify-center shrink-0 ${className}`}
          style={{ color: resolvedColor }}
          aria-hidden="true"
        >
          {glyph}
        </span>
      );
    }

    return (
      <span
        className={`inline-flex items-center justify-center shrink-0 ${sz.box} ${className}`}
        style={{
          color: resolvedColor,
          backgroundColor: `color-mix(in srgb, ${resolvedColor} 15%, transparent)`,
        }}
        aria-hidden="true"
      >
        {glyph}
      </span>
    );
  }
);
CategoryIcon.displayName = 'CategoryIcon';
