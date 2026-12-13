'use client';

import { LOCALES, LOCALE_NAMES, type Locale } from '@/lib/i18n/messages';
import { useI18n } from './i18n-provider';

/** Compact three-way switch. Styled for light and dark headers via the `tone` prop. */
export default function LocaleSwitcher({ tone = 'light' }: { tone?: 'light' | 'dark' }) {
  const { locale, setLocale, t } = useI18n();
  const base = tone === 'dark' ? 'border-white/20 text-white/80' : 'border-slate-200 text-slate-600 bg-white';
  const active = tone === 'dark' ? 'bg-white/15 text-white' : 'bg-brand text-white';

  return (
    <div role="group" aria-label={t('locale.label')} className={`inline-flex overflow-hidden rounded-lg border text-xs font-medium ${base}`}>
      {LOCALES.map((l: Locale) => (
        <button
          key={l}
          type="button"
          lang={l}
          onClick={() => setLocale(l)}
          aria-pressed={locale === l}
          className={`px-2.5 py-1.5 transition ${locale === l ? active : 'hover:bg-slate-100/10'}`}
        >
          {LOCALE_NAMES[l]}
        </button>
      ))}
    </div>
  );
}
