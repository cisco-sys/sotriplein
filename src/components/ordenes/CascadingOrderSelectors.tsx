"use client";

import { useMemo } from "react";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export interface ClienteItem {
  id: string;
  name: string;
}

export interface SedeItem {
  id: string;
  client_id: string;
  name: string;
}

export interface ProyectoItem {
  id: string;
  client_id: string;
  site_id: string | null;
  name: string;
}

export interface HitoItem {
  id: string;
  project_id: string;
  name: string;
}

export interface ServicioItem {
  id: string;
  name: string;
  sla_business_days: number | null;
}

export interface CascadingSelection {
  clientId: string;
  siteId: string;
  projectId: string;
  milestoneId: string;
  serviceId: string;
}

interface CascadingOrderSelectorsProps {
  clients: ClienteItem[];
  sites: SedeItem[];
  projects: ProyectoItem[];
  milestones: HitoItem[];
  services: ServicioItem[];
  value: CascadingSelection;
  onChange: (next: CascadingSelection) => void;
}

export function CascadingOrderSelectors({
  clients,
  sites,
  projects,
  milestones,
  services,
  value,
  onChange,
}: CascadingOrderSelectorsProps) {
  const filteredSites = useMemo(
    () => sites.filter((s) => s.client_id === value.clientId),
    [sites, value.clientId],
  );

  const filteredProjects = useMemo(
    () =>
      projects.filter(
        (p) =>
          p.client_id === value.clientId &&
          (!value.siteId || !p.site_id || p.site_id === value.siteId),
      ),
    [projects, value.clientId, value.siteId],
  );

  const filteredMilestones = useMemo(
    () => milestones.filter((m) => m.project_id === value.projectId),
    [milestones, value.projectId],
  );

  const selectedService = useMemo(
    () => services.find((s) => s.id === value.serviceId) ?? null,
    [services, value.serviceId],
  );

  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
      {/* 1. Cliente */}
      <div className="space-y-1.5">
        <Label>Cliente *</Label>
        <Select
          value={value.clientId}
          onValueChange={(clientId) => {
            if (!clientId) return;
            onChange({
              ...value,
              clientId,
              siteId: "",
              projectId: "",
              milestoneId: "",
            });
          }}
        >
          <SelectTrigger>
            <SelectValue placeholder="Seleccione cliente" />
          </SelectTrigger>
          <SelectContent>
            {clients.map((c) => (
              <SelectItem key={c.id} value={c.id}>
                {c.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* 2. Sede (filtrada por cliente) */}
      <div className="space-y-1.5">
        <Label>Sede / Ubicación *</Label>
        <Select
          value={value.siteId}
          disabled={!value.clientId}
          onValueChange={(siteId) => {
            if (!siteId) return;
            onChange({
              ...value,
              siteId,
              projectId: "",
              milestoneId: "",
            });
          }}
        >
          <SelectTrigger>
            <SelectValue
              placeholder={
                !value.clientId
                  ? "Primero seleccione cliente"
                  : filteredSites.length === 0
                    ? "Cliente sin sedes registradas"
                    : "Seleccione sede"
              }
            />
          </SelectTrigger>
          <SelectContent>
            {filteredSites.map((s) => (
              <SelectItem key={s.id} value={s.id}>
                {s.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* 3. Proyecto (filtrado por cliente y sede) */}
      <div className="space-y-1.5">
        <Label>Proyecto *</Label>
        <Select
          value={value.projectId}
          disabled={!value.siteId}
          onValueChange={(projectId) => {
            if (!projectId) return;
            onChange({
              ...value,
              projectId,
              milestoneId: "",
            });
          }}
        >
          <SelectTrigger>
            <SelectValue
              placeholder={
                !value.siteId
                  ? "Primero seleccione sede"
                  : filteredProjects.length === 0
                    ? "Sin proyectos activos en esta sede"
                    : "Seleccione proyecto"
              }
            />
          </SelectTrigger>
          <SelectContent>
            {filteredProjects.map((p) => (
              <SelectItem key={p.id} value={p.id}>
                {p.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* 4. Hito (filtrado por proyecto) */}
      <div className="space-y-1.5">
        <Label>Hito Asociado *</Label>
        <Select
          value={value.milestoneId}
          disabled={!value.projectId}
          onValueChange={(milestoneId) => {
            if (!milestoneId) return;
            onChange({ ...value, milestoneId });
          }}
        >
          <SelectTrigger>
            <SelectValue
              placeholder={
                !value.projectId
                  ? "Primero seleccione proyecto"
                  : filteredMilestones.length === 0
                    ? "Sin hitos definidos"
                    : "Seleccione hito"
              }
            />
          </SelectTrigger>
          <SelectContent>
            {filteredMilestones.map((m) => (
              <SelectItem key={m.id} value={m.id}>
                {m.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* 5. Servicio y SLA derivado */}
      <div className="space-y-1.5 md:col-span-2">
        <div className="flex items-center justify-between">
          <Label>Catálogo de Servicio *</Label>
          {selectedService && (
            <span className="rounded bg-emerald-50 px-2 py-0.5 font-mono text-xs font-medium text-emerald-700">
              SLA aplicado: {selectedService.sla_business_days ?? 0} días hábiles
            </span>
          )}
        </div>
        <Select
          value={value.serviceId}
          onValueChange={(serviceId) => {
            if (!serviceId) return;
            onChange({ ...value, serviceId });
          }}
        >
          <SelectTrigger>
            <SelectValue placeholder="Seleccione tipo de servicio" />
          </SelectTrigger>
          <SelectContent>
            {services.map((srv) => (
              <SelectItem key={srv.id} value={srv.id}>
                {srv.name}
                {srv.sla_business_days ? ` (SLA: ${srv.sla_business_days}d)` : ""}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </div>
  );
}
