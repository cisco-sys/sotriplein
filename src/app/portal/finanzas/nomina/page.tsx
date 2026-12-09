import { NominaCargador } from "@/components/nomina/NominaCargador";
import { requireRole } from "@/lib/auth";

export const dynamic = "force-dynamic";

// Período por defecto: el mes actual en hora de Ecuador. Se puede forzar con ?periodo=2026-12
function periodoActual() {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Guayaquil", year: "numeric", month: "2-digit" })
    .formatToParts(new Date());
  const y = p.find((x) => x.type === "year")?.value;
  const m = p.find((x) => x.type === "month")?.value;
  return `${y}-${m}`;
}

export default async function Page({ searchParams }: { searchParams: Promise<{ periodo?: string }> }) {
  await requireRole(["admin", "finance"]);
  const { periodo } = await searchParams;
  const valido = periodo && /^\d{4}-(0[1-9]|1[0-2])$/.test(periodo) ? periodo : periodoActual();
  return <NominaCargador periodo={valido} />;
}
