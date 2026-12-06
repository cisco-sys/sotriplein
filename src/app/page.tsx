import Link from "next/link";
import { quoteAction } from "./actions";

const services = ["Cableado estructurado", "Fibra óptica", "Redes inalámbricas", "CCTV", "Telefonía IP", "Soporte e impresión"];

export default async function Home({ searchParams }: { searchParams: Promise<{ enviado?: string; error?: string }> }) {
  const q = await searchParams;
  return (
    <main>
      <header className="bg-navy text-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-6 py-4">
          <strong>SOTRIPLEIN</strong>
          <div className="flex items-center gap-3">
            <Link href="/prototipo" className="text-sm text-sky-100 underline">
              Prototipo de módulos
            </Link>
            <Link href="/login" className="rounded-lg bg-white px-4 py-2 text-sm font-semibold text-navy">
              Acceso clientes
            </Link>
          </div>
        </div>
      </header>
      <section className="bg-navy px-6 py-16 text-white">
        <div className="mx-auto max-w-5xl">
          <p className="text-xs tracking-widest text-sky-200">REDES · FIBRA · SEGURIDAD ELECTRÓNICA</p>
          <h1 className="mt-3 max-w-2xl text-4xl font-semibold">Infraestructura de red que funciona, con evidencia de cada trabajo.</h1>
          <p className="mt-4 max-w-xl text-slate-300">Sotriplein Cía. Ltda. · RUC 1792456269001 · Quito, Ecuador</p>
        </div>
      </section>
      <section className="mx-auto grid max-w-5xl gap-4 px-6 py-12 sm:grid-cols-3">
        {services.map((s) => (
          <article key={s} className="rounded-xl border border-line bg-white p-4">
            <h2 className="font-semibold">{s}</h2>
          </article>
        ))}
      </section>
      <section className="bg-white px-6 py-12">
        <form action={quoteAction} className="mx-auto grid max-w-3xl gap-3">
          <h2 className="text-2xl font-semibold">Solicite su cotización</h2>
          {q.enviado && <p className="text-sm text-green-800">Solicitud enviada.</p>}
          {q.error && <p className="text-sm text-red-800">{q.error}</p>}
          <input name="name" placeholder="Nombre" className="h-11 rounded-lg border border-line px-3" required />
          <input name="email" type="email" placeholder="Correo" className="h-11 rounded-lg border border-line px-3" required />
          <input name="company" placeholder="Empresa" className="h-11 rounded-lg border border-line px-3" />
          <input name="phone" placeholder="Teléfono" className="h-11 rounded-lg border border-line px-3" />
          <select name="service" className="h-11 rounded-lg border border-line px-3">
            {services.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
          <textarea name="message" placeholder="Mensaje" className="h-24 rounded-lg border border-line p-3" />
          <input name="website" tabIndex={-1} autoComplete="off" className="absolute -left-[9999px]" aria-hidden />
          <button className="h-12 rounded-xl bg-brand font-semibold text-white">Enviar solicitud</button>
        </form>
      </section>
    </main>
  );
}
