import { createClient } from "@/lib/supabase/client";
import { outbox, type FieldOp } from "./offline";

/** Bucket real de Supabase para evidencias (fotos de órdenes y de pines). */
export const EVIDENCE_BUCKET = "evidence";

export type Result = "synced" | "queued";

function errMessage(e: unknown) {
  return e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e);
}

function looksOffline(e: unknown) {
  return /fetch|network|offline|failed to load|timeout/i.test(errMessage(e));
}

/** Ejecuta la operación; si no hay red o falla por conectividad, la encola en IndexedDB. */
export async function runOrQueue(op: FieldOp): Promise<Result> {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    await outbox.enqueue(op);
    return "queued";
  }
  try {
    await execute(op);
    return "synced";
  } catch (e) {
    if (looksOffline(e)) {
      await outbox.enqueue(op);
      return "queued";
    }
    throw e;
  }
}

/** Drena todas las operaciones pendientes en IndexedDB cuando vuelve la conexión. */
export async function syncPendingOutbox() {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    return { synced: 0, failed: 0 };
  }
  return outbox.flush(execute);
}

/**
 * Ejecuta una operación contra Supabase.
 *
 * Reglas de la base de datos (RLS) que condicionan este código:
 *  - El técnico NO puede hacer UPDATE directo en work_orders ni INSERT en work_order_pauses:
 *    los cambios de estado pasan por las funciones start/pause/resume/close_work_order.
 *  - close_work_order exige fotos "before" y "after" y un checklist con completed_at.
 *  - El técnico solo tiene INSERT (no UPDATE) en work_order_photos y checklist_responses,
 *    por eso se usa ON CONFLICT DO NOTHING (ignoreDuplicates) para que reenviar sea seguro.
 *  - El bucket "evidence" exige que la primera carpeta de la ruta sea el id de la orden y que
 *    la orden esté en curso o pausada.
 */
export async function execute(op: FieldOp): Promise<void> {
  const supabase = createClient();

  switch (op.type) {
    case "start": {
      const { error } = await supabase.rpc("start_work_order", { p_wo: op.orderId });
      if (error) throw error;
      return;
    }
    case "pause_start": {
      // El servidor decide si la pausa descuenta SLA; no se envía desde el cliente.
      const { error } = await supabase.rpc("pause_work_order", {
        p_wo: op.orderId,
        p_reason: op.reason,
      });
      if (error) throw error;
      return;
    }
    case "pause_end": {
      const { error } = await supabase.rpc("resume_work_order", { p_wo: op.orderId });
      if (error) throw error;
      return;
    }
    case "close": {
      const { error } = await supabase.rpc("close_work_order", { p_wo: op.orderId });
      if (error) throw error;
      return;
    }
    case "photo": {
      const path = `${op.orderId}/${op.clientEventId}.jpg`;
      const up = await supabase.storage
        .from(EVIDENCE_BUCKET)
        .upload(path, op.blob, { contentType: "image/jpeg", upsert: false });
      // Si ya se subió en un intento anterior, seguimos con el registro de la foto.
      if (up.error && !/already exists|duplicate/i.test(up.error.message)) throw up.error;

      const { error } = await supabase.from("work_order_photos").upsert(
        {
          work_order_id: op.orderId,
          stage: op.stage,
          category: op.category,
          storage_path: path,
          lat: op.lat,
          lng: op.lng,
          taken_at: op.takenAt,
          client_event_id: op.clientEventId,
          plan_pin_id: op.planPinId ?? null,
        },
        { onConflict: "client_event_id", ignoreDuplicates: true },
      );
      if (error) throw error;
      return;
    }
    case "checklist": {
      // El técnico solo puede INSERTAR el checklist (una vez, ya completado).
      if (!op.completed) return;
      const { error } = await supabase.from("checklist_responses").upsert(
        {
          work_order_id: op.orderId,
          template_id: op.templateId,
          answers: op.answers,
          completed_at: new Date().toISOString(),
          client_event_id: op.clientEventId,
        },
        { onConflict: "client_event_id", ignoreDuplicates: true },
      );
      if (error) throw error;
      return;
    }
    case "pin_create": {
      const { error } = await supabase.from("plan_pins").upsert(
        {
          id: op.id,
          plan_id: op.planId,
          title: op.title,
          status: op.status,
          x_pct: op.xPct,
          y_pct: op.yPct,
          notes: op.notes,
          milestone_id: op.milestoneId,
          work_order_id: op.workOrderId,
          client_event_id: op.id,
        },
        { onConflict: "id", ignoreDuplicates: true },
      );
      if (error) throw error;
      return;
    }
    case "pin_update": {
      // Con RLS, un UPDATE sobre un pin ajeno no da error: afecta 0 filas. Lo detectamos.
      const { data, error } = await supabase
        .from("plan_pins")
        .update(op.patch)
        .eq("id", op.id)
        .select("id");
      if (error) throw error;
      if (!data || data.length === 0) {
        throw new Error("PIN_NOT_ALLOWED: solo puedes editar los puntos que creaste");
      }
      return;
    }
  }
}
