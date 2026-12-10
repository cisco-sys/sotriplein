// /api/health — commit en vivo + ping a la base. No expone datos.
import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

export const dynamic = 'force-dynamic';

export async function GET() {
  const started = Date.now();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  let db: 'ok' | 'error' | 'sin_configurar' = 'sin_configurar';
  if (url && key) {
    try {
      const supabase = createClient(url, key, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      // consulta real a la base: también ayuda a evitar pausa por inactividad
      const { error } = await supabase.rpc('health_ping');
      db = error ? 'error' : 'ok';
    } catch {
      db = 'error';
    }
  }

  const body = {
    status: db === 'ok' ? 'ok' : 'degradado',
    db,
    commit: process.env.VERCEL_GIT_COMMIT_SHA ?? null,
    entorno: process.env.VERCEL_ENV ?? null,
    ms: Date.now() - started,
    hora: new Date().toISOString(),
  };

  return NextResponse.json(body, {
    status: db === 'ok' ? 200 : 503,
    headers: { 'Cache-Control': 'no-store' },
  });
}
