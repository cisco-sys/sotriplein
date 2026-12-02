import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getCurrentUser, homeFor, safeNext } from '@/lib/auth';
import { LoginForm } from './login-form';

export const metadata: Metadata = { title: 'Acceso al portal', robots: { index: false, follow: false } };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const user = await getCurrentUser();
  if (user) redirect(homeFor(user));

  const { next } = await searchParams;

  return (
    <div className="flex min-h-screen flex-wrap">
      <section className="flex min-h-[320px] flex-[1_1_420px] flex-col justify-between gap-8 bg-navy px-8 py-12 text-white md:px-12 md:py-14">
        <strong className="tracking-[0.04em]">SOTRIPLEIN</strong>
        <div>
          <h1 className="max-w-[460px] text-[34px] leading-[1.15] font-bold md:text-[38px]">
            Proyectos, órdenes y evidencias en un solo lugar.
          </h1>
          <p className="mt-3.5 max-w-[440px] text-base leading-relaxed text-slate-300">
            Portal para el equipo de Sotriplein y para clientes con acceso autorizado.
          </p>
        </div>
        <div className="text-[13px] text-[#9cc9e6]">Sotriplein Cía. Ltda. · Quito, Ecuador</div>
      </section>
      <main className="flex flex-[1_1_420px] items-center justify-center bg-surface px-6 py-10">
        <LoginForm next={safeNext(next) ?? ''} />
      </main>
    </div>
  );
}
