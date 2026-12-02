"use server";

import { redirect } from "next/navigation";
import { homeFor, getCurrentUser } from "@/lib/auth";
import { submitPublicLead } from "@/lib/leads";
import { createClient, supabaseConfigured } from "@/lib/supabase/server";

export async function loginAction(formData: FormData) {
  if (!supabaseConfigured()) redirect("/login?error=config");
  const supabase = await createClient();
  const email = String(formData.get("email") ?? "");
  const password = String(formData.get("password") ?? "");
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) redirect("/login?error=credenciales");
  const user = await getCurrentUser();
  if (!user) redirect("/login?error=perfil");
  redirect(homeFor(user));
}

export async function logoutAction() {
  if (supabaseConfigured()) {
    const supabase = await createClient();
    await supabase.auth.signOut();
  }
  redirect("/");
}

export async function quoteAction(formData: FormData) {
  const result = await submitPublicLead({
    name: String(formData.get("name") ?? ""),
    email: String(formData.get("email") ?? ""),
    company: String(formData.get("company") ?? ""),
    phone: String(formData.get("phone") ?? ""),
    service: String(formData.get("service") ?? ""),
    message: String(formData.get("message") ?? ""),
    website: String(formData.get("website") ?? ""),
    turnstileToken: String(formData.get("cf-turnstile-response") ?? ""),
  });
  if (result.ok) redirect("/?enviado=1");
  redirect(`/?error=${encodeURIComponent(result.message)}`);
}
