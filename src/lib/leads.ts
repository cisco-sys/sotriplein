import "server-only";
import { createClient } from "@supabase/supabase-js";

export type LeadResult =
  | { ok: true }
  | { ok: false; code: "not_configured" | "invalid" | "rate_limited" | "captcha" | "error"; message: string };

export interface LeadInput {
  name: string;
  email: string;
  company?: string;
  phone?: string;
  service?: string;
  message?: string;
  website?: string;
  turnstileToken?: string;
}

async function verifyTurnstile(secret: string, token: string | undefined) {
  if (!token) return false;
  try {
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ secret, response: token }),
      cache: "no-store",
    });
    const json = (await res.json()) as { success?: boolean };
    return json.success === true;
  } catch {
    return false;
  }
}

export async function submitPublicLead(input: LeadInput): Promise<LeadResult> {
  if ((input.website ?? "").trim() !== "") return { ok: true };
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    return { ok: false, code: "not_configured", message: "pendiente de configurar" };
  }
  const turnstileSecret = process.env.TURNSTILE_SECRET_KEY;
  if (turnstileSecret && !(await verifyTurnstile(turnstileSecret, input.turnstileToken))) {
    return { ok: false, code: "captcha", message: "No pudimos verificar que usted es una persona." };
  }
  const message =
    [input.service ? `Servicio: ${input.service}` : null, input.message?.trim() || null].filter(Boolean).join("\n\n") ||
    null;
  const supabase = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await supabase.rpc("submit_public_lead", {
    p_name: input.name,
    p_email: input.email,
    p_company: input.company || null,
    p_phone: input.phone || null,
    p_message: message,
  });
  if (!error) return { ok: true };
  if (error.code === "22023") return { ok: false, code: "invalid", message: "datos no válidos" };
  if (error.code === "54000") return { ok: false, code: "rate_limited", message: "demasiadas solicitudes" };
  return { ok: false, code: "error", message: "No se pudo enviar la solicitud." };
}
