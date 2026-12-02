import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getCurrentUser, homeFor } from '@/lib/auth';

export const metadata: Metadata = { title: 'Cuenta pendiente', robots: { index: false, follow: false } };

export default async function PendientePage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  if (user.active) redirect(homeFor(user));

  return (
    <main className="flex min-h-screen items-center justify-center px-6">
      <div className="w-full max-w-md rounded-2xl border border-line bg-white p-8 text-center">
        <h1 className="text-xl font-semibold">Cuenta pendiente de activación</h1>
        <p className="mt-3 text-sm leading-relaxed text-ink">
          Su cuenta ({user.email}) ya existe, pero un administrador de Sotriplein debe activarla antes de que pueda
          usar el portal. Cuando esté lista, vuelva a ingresar.
        </p>
        <form action="/auth/signout" method="post" className="mt-6">
          <button type="submit" className="h-11 rounded-lg border border-line px-5 text-sm font-medium hover:bg-surface">
            Cerrar sesión
          </button>
        </form>
      </div>
    </main>
  );
}
