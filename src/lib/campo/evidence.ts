import type { OrderDetail, PhotoStage, WoStatus } from "./types";

/** Etapas con foto obligatoria para poder cerrar. */
export const REQUIRED_STAGES: PhotoStage[] = ["before", "after"];

export interface Requirement {
  id: string;
  label: string;
  detail?: string;
  ok: boolean;
}

export function isPaused(status: WoStatus) {
  return status.startsWith("paused_");
}

export function evaluateClosure(input: {
  order: OrderDetail;
  checklistRequired: boolean;
  checklistComplete: boolean;
  pendingOps: number;
}): { requirements: Requirement[]; canClose: boolean } {
  const { order, checklistRequired, checklistComplete, pendingOps } = input;

  const stageCount = (s: PhotoStage) =>
    order.photos.filter((p) => p.stage === s).length;

  const requirements: Requirement[] = [
    {
      id: "running",
      label: "La orden está en ejecución",
      detail: order.status === "in_progress" ? undefined : "Reanuda o inicia el trabajo",
      ok: order.status === "in_progress",
    },
    ...REQUIRED_STAGES.map<Requirement>((s) => ({
      id: `photo-${s}`,
      label: `Foto de ${s === "before" ? "antes" : s === "after" ? "después" : "durante"}`,
      detail: stageCount(s) === 0 ? "Falta al menos una" : `${stageCount(s)} subidas`,
      ok: stageCount(s) > 0,
    })),
  ];

  if (checklistRequired) {
    requirements.push({
      id: "checklist",
      label: "Checklist completo",
      detail: checklistComplete ? undefined : "Hay ítems obligatorios sin marcar",
      ok: checklistComplete,
    });
  }

  requirements.push({
    id: "sync",
    label: "Todo sincronizado",
    detail: pendingOps > 0 ? `${pendingOps} pendientes de enviar, falta señal` : undefined,
    ok: pendingOps === 0,
  });

  return { requirements, canClose: requirements.every((r) => r.ok) };
}
