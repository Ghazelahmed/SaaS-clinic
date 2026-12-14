import { StaffReset } from '@/components/staff-reset';

export const dynamic = 'force-static';

/** Where the password-reset email leads. The new password is set in the browser. */
export default function StaffResetPage() {
  return <StaffReset />;
}
