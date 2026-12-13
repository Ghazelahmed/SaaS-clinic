'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { format, INTL_TAG, LOCALE_DIR, MESSAGES, type Locale, type MessageKey } from '@/lib/i18n/messages';
import { LOCALE_COOKIE, resolveFromList } from '@/lib/i18n/resolve';

interface I18nValue {
  locale: Locale;
  dir: 'ltr' | 'rtl';
  intlTag: string;
  t: (key: MessageKey, vars?: Record<string, string | number>) => string;
  setLocale: (next: Locale) => void;
}

const Ctx = createContext<I18nValue | null>(null);

function hasExplicitChoice(): boolean {
  return document.cookie.split('; ').some((c) => c.startsWith(`${LOCALE_COOKIE}=`));
}

/**
 * The server sets the first render from the Accept-Language header.
 * On the client, a person with no saved choice is matched to the browser's own language list.
 * Only an explicit pick from the switcher is saved in a cookie.
 */
export function LocaleProvider({ initial, children }: { initial: Locale; children: React.ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(initial);

  useEffect(() => {
    if (hasExplicitChoice()) return;
    const detected = resolveFromList(navigator.languages ?? [navigator.language]);
    if (detected !== initial) setLocaleState(detected);
    // initial is fixed for the life of the page
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = LOCALE_DIR[locale];
  }, [locale]);

  const setLocale = useCallback((next: Locale) => {
    document.cookie = `${LOCALE_COOKIE}=${next}; path=/; max-age=31536000; SameSite=Lax`;
    setLocaleState(next);
  }, []);

  const value = useMemo<I18nValue>(() => ({
    locale,
    dir: LOCALE_DIR[locale],
    intlTag: INTL_TAG[locale],
    t: (key, vars) => format(MESSAGES[locale][key], vars),
    setLocale,
  }), [locale, setLocale]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useI18n(): I18nValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useI18n must be used inside LocaleProvider');
  return v;
}
