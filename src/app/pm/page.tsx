import { NominaMenuLink } from "@/components/nomina/NominaMenuLink";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export default async function Pm() {
  const user = await requireRole(["admin", "pm"]);
  const supabase = await createClient();
  const { data, error } = await supabase.from("projects").select("id, name").limit(50);
  const rows = data ?? [];
  return (
    <main className="mx-auto max-w-3xl px-6 py-8">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Centro de control</h1>
        <form action="/auth/signout" method="post">
          <button className="h-11 rounded-lg border border-line px-3">Salir</button>
        </form>
      </div>
      <p className="mt-1 text-sm text-ink">{user.fullName}</p>
      <nav className="mt-4" aria-label="Módulos">
        <NominaMenuLink role={user.role} />
      </nav>
      <section className="mt-6 grid gap-3 sm:grid-cols-3">
        <article className="rounded-xl border border-line bg-white p-4"><p className="text-xs text-ink">SPI</p><p className="text-2xl font-bold">Pendiente</p></article>
        <article className="rounded-xl border border-line bg-white p-4"><p className="text-xs text-ink">CPI</p><p className="text-2xl font-bold">Pendiente</p></article>
        <article className="rounded-xl border border-line bg-white p-4"><p className="text-xs text-ink">Proyección</p><p className="text-2xl font-bold">Pendiente</p></article>
      </section>
      <h2 className="mt-8 text-xl font-semibold">Proyectos</h2>
      {error && <p className="mt-2 text-sm text-red-800">No se pudieron leer los proyectos.</p>}
      {!error && rows.length === 0 && <p className="mt-2 text-sm text-ink">No hay proyectos asignados.</p>}
      <ul className="mt-3 space-y-2">
        {rows.map((p) => (
          <li key={p.id as string} className="rounded-xl border border-line bg-white p-4">{String(p.name ?? "Sin nombre")}</li>
        ))}
      </ul>
    </main>
  );
}
