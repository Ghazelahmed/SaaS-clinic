import type { Locale } from './i18n/messages';

/** A department or service with its optional translations. Safe to use in client components. */
export interface Localizable {
  name: string;
  name_fr?: string | null;
  name_ar?: string | null;
}

/** The name in the viewer's language. Falls back to the base name when no translation was entered. */
export function localName(row: Localizable, locale: Locale): string {
  if (locale === 'fr') return row.name_fr || row.name;
  if (locale === 'ar') return row.name_ar || row.name;
  return row.name;
}
