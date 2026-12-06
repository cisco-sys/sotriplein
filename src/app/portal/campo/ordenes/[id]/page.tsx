import { OrdenCampo } from "@/components/campo/orden-campo";

export const dynamic = "force-dynamic";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <OrdenCampo id={id} />;
}
