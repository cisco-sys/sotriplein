import { redirect } from 'next/navigation';
import { getCurrentUser, homeFor } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export default async function PortalPage() {
  const user = await getCurrentUser();
  redirect(user ? homeFor(user) : '/login');
}
