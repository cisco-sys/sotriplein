import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { logoutAction } from "../actions";

export default async function Tecnico() {
  await requireRole(["technician", "admin"]);
  const supabase = await createClient();
  const { data, error } = await supabase.from("work_orders").select("id, title, status").limit(30);
  const rows = data ?? [];
  return (
    <main className="mx-auto max-w-md px-4 py-6">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold">Órdenes</h1>
        <form action={logoutAction}><button className="h-11 px-2">Salir</button></form>
      </div>
      {error && <p className="mt-4 text-sm text-ink">No hay órdenes visibles para este usuario.</p>}
      {!error && rows.length === 0 && <p className="mt-4 text-sm text-ink">No hay órdenes asignadas.</p>}
      <ul className="mt-4 space-y-2">
        {rows.map((r) => (
          <li key={r.id as string} className="rounded-xl border border-line bg-white p-4">
            <p className="font-semibold">{String(r.title ?? "Orden")}</p>
            <p className="text-sm text-ink">{String(r.status ?? "")}</p>
          </li>
        ))}
      </ul>
    </main>
  );
}
