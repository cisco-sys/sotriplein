import { PlanoInteractivo } from "@/components/planos/plano-interactivo";

export const dynamic = "force-dynamic";

// Next.js 16: params y searchParams son Promises.
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ orden?: string }>;
}) {
  const { id } = await params;
  const { orden } = await searchParams;
  // ?orden=<uuid> vincula los pines y fotos nuevos a esa orden de trabajo.
  return <PlanoInteractivo projectId={id} workOrderId={orden ?? null} />;
}
