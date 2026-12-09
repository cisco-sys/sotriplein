import Link from "next/link";
import type { Role } from "@/lib/auth";

export function NominaMenuLink({ role }: { role: Role }) {
  if (role !== "admin" && role !== "finance") return null;
  return (
    <Link href="/portal/finanzas/nomina" className="text-sm font-semibold text-brand underline">
      Nómina y finanzas
    </Link>
  );
}
