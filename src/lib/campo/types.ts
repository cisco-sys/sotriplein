export type WoStatus =
  | "scheduled"
  | "in_progress"
  | "paused_parts"
  | "paused_client"
  | "paused_access"
  | "completed"
  | "approved"
  | "cancelled";

export type PauseReason = "parts" | "client_approval" | "weather_access";
export type PhotoStage = "before" | "during" | "after";
export type PhotoCategory =
  | "rack"
  | "cable_management"
  | "fiber_test"
  | "equipment_serial"
  | "site"
  | "other";

export interface ChecklistItem {
  id: string;
  label: string;
  required?: boolean;
}

export interface OrderDetail {
  id: string;
  number: number;
  status: WoStatus;
  type: "preventive" | "corrective" | "project" | "event";
  description: string | null;
  scheduled_for: string | null;
  started_at: string | null;
  sla_business_days: number | null;
  client: { name: string } | null;
  site: {
    name: string;
    address: string | null;
    city: string | null;
    lat: number | null;
    lng: number | null;
  } | null;
  service: { id: string; name: string; technical_standard: string | null } | null;
  pauses: {
    id: string;
    reason: PauseReason;
    started_at: string;
    ended_at: string | null;
    excludes_sla: boolean;
  }[];
  photos: { id: string; stage: PhotoStage; category: string; approved: boolean }[];
  checklist: {
    id: string;
    template_id: string | null;
    answers: Record<string, boolean>;
    completed_at: string | null;
    client_event_id: string | null;
  }[];
}

export const PAUSE_REASONS: Record<
  PauseReason,
  { label: string; hint: string; status: WoStatus; defaultExcludesSla: boolean }
> = {
  parts: {
    label: "Faltan repuestos o materiales",
    hint: "Esperando que lleguen a la obra",
    status: "paused_parts",
    defaultExcludesSla: false,
  },
  client_approval: {
    label: "Esperando aprobación del cliente",
    hint: "El cliente debe autorizar antes de seguir",
    status: "paused_client",
    defaultExcludesSla: true,
  },
  weather_access: {
    label: "Clima o acceso al sitio",
    hint: "Lluvia, viento o sin permiso de ingreso",
    status: "paused_access",
    defaultExcludesSla: true,
  },
};

export const STATUS_LABEL: Record<WoStatus, string> = {
  scheduled: "Programada",
  in_progress: "En ejecución",
  paused_parts: "Pausada: repuestos",
  paused_client: "Pausada: cliente",
  paused_access: "Pausada: acceso",
  completed: "Cerrada",
  approved: "Aprobada",
  cancelled: "Cancelada",
};

export const STAGE_LABEL: Record<PhotoStage, string> = {
  before: "Antes",
  during: "Durante",
  after: "Después",
};

export const CATEGORY_LABEL: Record<PhotoCategory, string> = {
  rack: "Rack",
  cable_management: "Cableado",
  fiber_test: "Prueba de fibra",
  equipment_serial: "Serie del equipo",
  site: "Sitio",
  other: "Otra",
};

/** Plantilla de respaldo cuando checklist_templates aún no tiene registros para el servicio */
export const DEFAULT_CHECKLIST_ITEMS: ChecklistItem[] = [
  { id: "epp_seguridad", label: "Verificación de EPP y seguridad en sitio / altura", required: true },
  { id: "instalacion_fisica", label: "Instalación física, fijación y etiquetado conforme", required: true },
  { id: "pruebas_operativas", label: "Pruebas operativas, continuidad y limpieza del área", required: true },
];

export type PinStatus = "open" | "in_progress" | "done" | "blocked";

export const PIN_STATUS_LABEL: Record<PinStatus, string> = {
  open: "Pendiente",
  in_progress: "En proceso",
  done: "Completado",
  blocked: "Observado",
};
