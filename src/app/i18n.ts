import type { Locale as DateFnsLocale } from 'date-fns';
import { enUS, ru, uk } from 'date-fns/locale';
import { Locale } from './navigation';

/** Select localized text across English, Russian and Ukrainian. */
export function tr(locale: Locale, en: string, ruText: string, ukText: string): string {
  if (locale === 'ru') return ruText;
  if (locale === 'uk') return ukText;
  return en;
}

export function getDateFnsLocale(locale: Locale): DateFnsLocale {
  if (locale === 'ru') return ru;
  if (locale === 'uk') return uk;
  return enUS;
}

export function getIntlLocale(locale: Locale): 'en-US' | 'ru-RU' | 'uk-UA' {
  if (locale === 'ru') return 'ru-RU';
  if (locale === 'uk') return 'uk-UA';
  return 'en-US';
}

export function loadStoredLocale(): Locale {
  try {
    const raw = localStorage.getItem('lifeos_locale');
    if (raw === 'ru' || raw === 'uk' || raw === 'en') return raw;
    return 'en';
  } catch {
    return 'en';
  }
}
