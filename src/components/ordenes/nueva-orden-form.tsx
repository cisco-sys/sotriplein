"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  CascadingOrderSelectors,
  type CascadingSelection,
  type ClienteItem,
  type HitoItem,
  type ProyectoItem,
  type SedeItem,
  type ServicioItem,
} from "./CascadingOrderSelectors";

const TIPOS = [
  { value: "preventive", label: "Preventiva" },
  { value: "corrective", label: "Correctiva" },
  { value: "project", label: "De proyecto" },
  { value: "event", label: "Evento" },
];

interface Tecnico {
  id: string;
  full_name: string;
}

const EMPTY: CascadingSelection = {
  clientId: "",
  siteId: "",
  projectId: "",
  milestoneId: "",
  serviceId: "",
};

export function NuevaOrdenForm() {
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [clients, setClients] = useState<ClienteItem[]>([]);
  const [sites, setSites] = useState<SedeItem[]>([]);
  const [projects, setProjects] = useState<ProyectoItem[]>([]);
  const [milestones, setMilestones] = useState<HitoItem[]>([]);
  const [services, setServices] = useState<ServicioItem[]>([]);
  const [techs, setTechs] = useState<Tecnico[]>([]);

  const [sel, setSel] = useState<CascadingSelection>(EMPTY);
  const [tipo, setTipo] = useState("preventive");
  const [scheduled, setScheduled] = useState("");
  const [description, setDescription] = useState("");
  const [tech, setTech] = useState("none");

  useEffect(() => {
    (async () => {
      const [c, s, p, m, sv, t] = await Promise.all([
        supabase.from("clients").select("id, name").order("name"),
        supabase.from("client_sites").select("id, client_id, name").order("name"),
        supabase
          .from("projects")
          .select("id, client_id, site_id, name")
          .in("status", ["planned", "active"])
          .order("name"),
        supabase.from("project_milestones").select("id, project_id, name").order("due_date"),
        supabase
          .from("service_catalog")
          .select("id, name, sla_business_days")
          .eq("active", true)
          .order("name"),
        supabase
          .from("profiles")
          .select("id, full_name")
          .eq("role", "technician")
          .eq("active", true)
          .order("full_name"),
      ]);
      setClients((c.data ?? []) as ClienteItem[]);
      setSites((s.data ?? []) as SedeItem[]);
      setProjects((p.data ?? []) as ProyectoItem[]);
      setMilestones((m.data ?? []) as HitoItem[]);
      setServices((sv.data ?? []) as ServicioItem[]);
      setTechs((t.data ?? []) as Tecnico[]);
      setLoading(false);
    })();
  }, [supabase]);

  const complete =
    sel.clientId && sel.siteId && sel.projectId && sel.milestoneId && sel.serviceId && scheduled;

  async function submit() {
    if (!complete) return;
    setSaving(true);
    const { data, error } = await supabase.rpc("create_work_order", {
      p_client: sel.clientId,
      p_site: sel.siteId,
      p_project: sel.projectId,
      p_milestone: sel.milestoneId,
      p_service: sel.serviceId,
      p_type: tipo,
      p_scheduled: new Date(scheduled).toISOString(),
      p_description: description,
      p_assignee: tech === "none" ? null : tech,
    });
    setSaving(false);
    if (error) {
      // La función devuelve el motivo exacto (p. ej. "el proyecto no pertenece al cliente").
      toast.error(error.message);
      return;
    }
    toast.success(tech === "none" ? "Orden creada sin técnico asignado" : "Orden creada y asignada");
    router.push(`/portal/campo/ordenes/${data as string}`);
  }

  if (loading) {
    return (
      <div className="flex h-[40dvh] items-center justify-center">
        <Loader2 className="size-6 animate-spin text-muted-foreground" aria-label="Cargando" />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6 p-4">
      <div>
        <h1 className="text-2xl font-semibold">Nueva orden de trabajo</h1>
        <p className="text-sm text-muted-foreground">
          El plazo (SLA) se toma del servicio que elijas.
        </p>
      </div>

      <CascadingOrderSelectors
        clients={clients}
        sites={sites}
        projects={projects}
        milestones={milestones}
        services={services}
        value={sel}
        onChange={setSel}
      />

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="space-y-1.5">
          <Label>Tipo de orden *</Label>
          <Select value={tipo} onValueChange={(v) => v && setTipo(v)}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {TIPOS.map((t) => (
                <SelectItem key={t.value} value={t.value}>
                  {t.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="programada">Fecha y hora programada *</Label>
          <Input
            id="programada"
            type="datetime-local"
            value={scheduled}
            onChange={(e) => setScheduled(e.target.value)}
          />
        </div>
        <div className="space-y-1.5 md:col-span-2">
          <Label>Técnico asignado</Label>
          <Select value={tech} onValueChange={(v) => v && setTech(v)}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">Asignar después</SelectItem>
              {techs.map((t) => (
                <SelectItem key={t.id} value={t.id}>
                  {t.full_name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5 md:col-span-2">
          <Label htmlFor="descripcion">Descripción del trabajo</Label>
          <Textarea
            id="descripcion"
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Qué hay que hacer, en qué zona y qué materiales llevar"
            className="resize-none"
          />
        </div>
      </div>

      <Button className="h-12 w-full text-base md:w-auto md:px-8" disabled={!complete || saving} onClick={submit}>
        {saving && <Loader2 className="mr-2 size-4 animate-spin" />}
        Crear orden
      </Button>
    </div>
  );
}
