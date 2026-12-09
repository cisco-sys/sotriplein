import { NominaMenuLink } from "@/components/nomina/NominaMenuLink";
import { requireUser } from "@/lib/auth";
export default async function Bienvenida() {
  const user = await requireUser();
  return (
    <main className="mx-auto max-w-lg px-6 py-16">
      <h1 className="text-2xl font-semibold">Bienvenido</h1>
      <p className="mt-2 text-sm text-ink">{user.fullName}. Este módulo todavía no tiene pantalla.</p>
      <nav className="mt-4" aria-label="Módulos">
        <NominaMenuLink role={user.role} />
      </nav>
      <form action="/auth/signout" method="post" className="mt-6">
        <button className="h-11 rounded-lg border border-line px-4">Cerrar sesión</button>
      </form>
    </main>
  );
}
