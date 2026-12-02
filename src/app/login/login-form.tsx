'use client';

import { useActionState } from 'react';
import { signIn } from './actions';
import type { LoginState } from './types';

export function LoginForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState<LoginState, FormData>(signIn, {});

  return (
    <form action={action} className="w-full max-w-[380px] rounded-2xl border border-line bg-white p-8" noValidate>
      <h2 className="text-[22px] font-semibold">Ingresar al portal</h2>
      <p className="mt-1 text-sm text-ink">El acceso es por invitación del administrador.</p>

      <input type="hidden" name="next" value={next} />

      <label htmlFor="email" className="mt-4 block text-[13px] text-ink">
        Correo
      </label>
      <input
        id="email"
        name="email"
        type="email"
        autoComplete="username"
        required
        maxLength={254}
        className="mt-1 block h-12 w-full rounded-lg border border-soft px-3 text-base"
      />

      <label htmlFor="password" className="mt-4 block text-[13px] text-ink">
        Contraseña
      </label>
      <input
        id="password"
        name="password"
        type="password"
        autoComplete="current-password"
        required
        maxLength={200}
        className="mt-1 block h-12 w-full rounded-lg border border-soft px-3 text-base"
      />

      {state.error && (
        <p role="alert" className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-danger">
          {state.error}
        </p>
      )}

      <button
        type="submit"
        disabled={pending}
        className="mt-6 h-[52px] w-full rounded-[10px] bg-brand text-base font-semibold text-white hover:bg-brand-dark disabled:opacity-60"
      >
        {pending ? 'Ingresando…' : 'Ingresar'}
      </button>

      <p className="mt-4 text-center text-sm text-ink">
        ¿Olvidó su contraseña? Solicite el cambio al administrador de Sotriplein.
      </p>
      <a href="/" className="mt-3 block text-center text-[13px] text-ink underline">
        Volver al sitio
      </a>
    </form>
  );
}
