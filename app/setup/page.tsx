import SetupForm from '@/components/setup-form';
import LocaleSwitcher from '@/components/locale-switcher';

export const dynamic = 'force-dynamic';

/** First-time setup page. Creates the clinic and its first owner, then closes. */
export default function SetupPage() {
  return (
    <main className="p-6">
      <div className="mx-auto mb-4 flex max-w-xl justify-end"><LocaleSwitcher /></div>
      <SetupForm />
    </main>
  );
}
