import type { PauseReason, PhotoCategory, PhotoStage, PinStatus, WoStatus } from "./types";

export type FieldOp =
  | { type: "start"; orderId: string }
  | {
      type: "pause_start";
      orderId: string;
      reason: PauseReason;
      status: WoStatus;
      excludesSla: boolean;
    }
  | { type: "pause_end"; orderId: string; pauseId: string }
  | { type: "close"; orderId: string }
  | {
      type: "photo";
      clientEventId: string;
      orderId: string;
      stage: PhotoStage;
      category: PhotoCategory;
      blob: Blob;
      lat: number | null;
      lng: number | null;
      takenAt: string;
      /** Si la foto se toma sobre un pin del plano. */
      planPinId?: string | null;
    }
  | {
      type: "pin_create";
      /** uuid generado en el cliente; también sirve de client_event_id. */
      id: string;
      planId: string;
      title: string;
      status: PinStatus;
      xPct: number;
      yPct: number;
      notes: string | null;
      milestoneId: string | null;
      workOrderId: string | null;
    }
  | {
      type: "pin_update";
      id: string;
      patch: Partial<{
        title: string;
        status: PinStatus;
        notes: string | null;
        milestone_id: string | null;
      }>;
    }
  | {
      type: "checklist";
      clientEventId: string;
      orderId: string;
      responseId: string | null;
      templateId: string | null;
      answers: Record<string, boolean>;
      completed: boolean;
    };

export interface QueuedEntry {
  id?: number;
  createdAt: number;
  op: FieldOp;
}

export interface Outbox {
  enqueue(op: FieldOp): Promise<void>;
  pending(): Promise<number>;
  subscribe(cb: (pending: number) => void): () => void;
  flush(executor: (op: FieldOp) => Promise<void>): Promise<{ synced: number; failed: number }>;
}

const DB_NAME = "sotriplein_campo_outbox";
const STORE_NAME = "ops";
const DB_VERSION = 1;

const listeners = new Set<(pending: number) => void>();

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      return reject(new Error("INDEXEDDB_UNAVAILABLE"));
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "id", autoIncrement: true });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function notifyListeners() {
  const count = await outbox.pending();
  listeners.forEach((cb) => cb(count));
}

export const outbox: Outbox = {
  async enqueue(op: FieldOp): Promise<void> {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      // Si es actualización de checklist con el mismo clientEventId, reemplazamos la anterior pendiente
      if (op.type === "checklist") {
        const getAllReq = store.getAll();
        getAllReq.onsuccess = () => {
          const existing = (getAllReq.result as QueuedEntry[]).find(
            (e) => e.op.type === "checklist" && e.op.clientEventId === op.clientEventId,
          );
          if (existing?.id != null) {
            store.put({ id: existing.id, createdAt: Date.now(), op });
          } else {
            store.add({ createdAt: Date.now(), op });
          }
        };
      } else {
        store.add({ createdAt: Date.now(), op });
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    await notifyListeners();
  },

  async pending(): Promise<number> {
    try {
      const db = await openDb();
      return await new Promise<number>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readonly");
        const req = tx.objectStore(STORE_NAME).count();
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    } catch {
      return 0;
    }
  },

  subscribe(cb: (pending: number) => void): () => void {
    listeners.add(cb);
    return () => {
      listeners.delete(cb);
    };
  },

  async flush(executor: (op: FieldOp) => Promise<void>): Promise<{ synced: number; failed: number }> {
    const db = await openDb();
    const entries = await new Promise<QueuedEntry[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve(req.result as QueuedEntry[]);
      req.onerror = () => reject(req.error);
    });

    entries.sort((a, b) => (a.id ?? 0) - (b.id ?? 0));

    let synced = 0;
    let failed = 0;

    for (const entry of entries) {
      try {
        await executor(entry.op);
        if (entry.id != null) {
          await new Promise<void>((resolve, reject) => {
            const tx = db.transaction(STORE_NAME, "readwrite");
            tx.objectStore(STORE_NAME).delete(entry.id!);
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
          });
        }
        synced++;
        await notifyListeners();
      } catch (e) {
        failed++;
        const msg = e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e);
        // Sin red: detener (se reintenta al volver). Error permanente: dejar la operación
        // en la cola, seguir con las demás y que el contador de pendientes lo muestre.
        if (/fetch|network|offline|failed to load|timeout/i.test(msg)) break;
      }
    }

    return { synced, failed };
  },
};
