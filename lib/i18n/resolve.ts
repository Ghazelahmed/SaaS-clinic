import { DEFAULT_LOCALE, LOCALES, type Locale } from './messages';

export const LOCALE_COOKIE = 'locale';

export function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && (LOCALES as readonly string[]).includes(value);
}

/**
 * Picks the display language. Order:
 *   1. an explicit choice the person made (cookie set by the language switcher)
 *   2. the browser or phone language list (Accept-Language, or navigator.languages on the client)
 *   3. English
 */
export function resolveLocale(cookieValue?: string | null, acceptLanguage?: string | null): Locale {
  if (isLocale(cookieValue)) return cookieValue;

  if (acceptLanguage) {
    const ranked = acceptLanguage
      .split(',')
      .map((part) => {
        const [tag, q] = part.trim().split(';q=');
        return { tag: tag.toLowerCase(), q: q ? Number(q) : 1 };
      })
      .filter((x) => x.tag && !Number.isNaN(x.q))
      .sort((a, b) => b.q - a.q);

    for (const { tag } of ranked) {
      const primary = tag.split('-')[0];
      if (isLocale(primary)) return primary;
    }
  }
  return DEFAULT_LOCALE;
}

export function resolveFromList(languages: readonly string[]): Locale {
  return resolveLocale(null, languages.join(','));
}
