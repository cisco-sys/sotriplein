'use server';

import { redirect } from 'next/navigation';
import { submitPublicLead } from '@/lib/leads';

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
