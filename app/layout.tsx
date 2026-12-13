import type { Metadata, Viewport } from 'next';
import { cookies, headers } from 'next/headers';
import { LOCALE_DIR } from '@/lib/i18n/messages';
import { LOCALE_COOKIE, resolveLocale } from '@/lib/i18n/resolve';
import { LocaleProvider } from '@/components/i18n-provider';
import { AdminBar } from '@/components/admin-bar';
import './globals.css';

export const metadata: Metadata = {
  title: 'Clinic & Dental Appointments',
  description: 'Online booking, reception queue, and lobby display for multi-specialty clinics.',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#0F766E',
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const jar = await cookies();
  const hdr = await headers();
  const locale = resolveLocale(jar.get(LOCALE_COOKIE)?.value, hdr.get('accept-language'));

  return (
    <html lang={locale} dir={LOCALE_DIR[locale]}>
      <body className="min-h-screen antialiased">
        <LocaleProvider initial={locale}>{children}<AdminBar /></LocaleProvider>
      </body>
    </html>
  );
}
