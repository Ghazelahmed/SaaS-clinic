import SetupForm from '@/components/setup-form';

export const dynamic = 'force-dynamic';

/** First-time setup page. Creates the clinic and its first owner, then closes. */
export default function SetupPage() {
  return <main className="p-6"><SetupForm /></main>;
}
