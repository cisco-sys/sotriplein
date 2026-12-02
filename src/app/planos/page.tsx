import { requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { logoutAction } from "../actions";

export default async function Planos() {
  await requireUser();
  const supabase = await createClient();
  const { data, error } = await supabase.from("plan_pins").select("id, label, x, y").limit(50);
  const pins = data ?? [];
  return (
    <main className="mx-auto max-w-md px-4 py-6">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold">Planos</h1>
        <form action={logoutAction}><button className="h-11 px-2">Salir</button></form>
      </div>
      {error && <p className="mt-4 text-sm text-ink">No hay planos visibles.</p>}
      {!error && pins.length === 0 && <p className="mt-4 text-sm text-ink">No hay pines.</p>}
      <ul className="mt-4 space-y-2">
        {pins.map((p) => (
          <li key={p.id as string} className="rounded-xl border border-line bg-white p-4 text-sm">
            {String(p.label ?? "Pin")} · x {String(p.x ?? "—")}% · y {String(p.y ?? "—")}%
          </li>
        ))}
      </ul>
    </main>
  );
}
