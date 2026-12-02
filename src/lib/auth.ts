import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient, supabaseConfigured } from "@/lib/supabase/server";

export type Role = "admin" | "pm" | "technician" | "finance" | "commercial" | "client";

export interface CurrentUser {
  id: string;
  email: string | null;
  fullName: string;
  role: Role;
  active: boolean;
  clientId: string | null;
}

export function homeFor(user: CurrentUser): string {
  if (!user.active) return "/pendiente";
  switch (user.role) {
    case "admin":
    case "pm":
      return "/pm";
    case "technician":
      return "/tecnico";
    case "client":
      return "/planos";
    default:
      return "/bienvenida";
  }
}

export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  if (!supabaseConfigured()) return null;
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims as Record<string, unknown> | undefined;
  const sub = typeof claims?.sub === "string" ? claims.sub : null;
  if (!sub) return null;
  const { data: profile } = await supabase
    .from("profiles")
    .select("id, full_name, role, active, client_id")
    .eq("id", sub)
    .maybeSingle();
  if (!profile) return null;
  return {
    id: profile.id as string,
    email: typeof claims?.email === "string" ? claims.email : null,
    fullName: ((profile.full_name as string | null) || (typeof claims?.email === "string" ? claims.email : "") || "Usuario"),
    role: profile.role as Role,
    active: Boolean(profile.active),
    clientId: (profile.client_id as string | null) ?? null,
  };
});

export async function requireUser() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!user.active) redirect("/pendiente");
  return user;
}

const ALLOWED_NEXT = ["/pm", "/tecnico", "/planos", "/bienvenida", "/portal"];

export function safeNext(value: string | undefined | null): string | null {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return null;
  const path = value.split("?")[0];
  return ALLOWED_NEXT.some((p) => path === p || path.startsWith(`${p}/`)) ? value : null;
}

export async function requireRole(allowed: Role[]) {
  const user = await requireUser();
  if (!allowed.includes(user.role)) redirect(homeFor(user));
  return user;
}
