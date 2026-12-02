'use server';

import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { safeNext } from '@/lib/auth';
import type { LoginState } from './types';

export async function signIn(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const email = String(formData.get('email') ?? '').trim().toLowerCase();
  const password = String(formData.get('password') ?? '');
  const next = safeNext(String(formData.get('next') ?? ''));

  if (!email || !password) return { error: 'Ingrese su correo y su contraseña.' };
  if (email.length > 254 || password.length > 200) return { error: 'Correo o contraseña incorrectos.' };

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  // Mensaje genérico: no revelar si el correo existe.
  if (error) return { error: 'Correo o contraseña incorrectos.' };

  redirect(next ?? '/portal');
}
