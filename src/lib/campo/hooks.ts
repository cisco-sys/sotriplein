"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { createClient } from "@/lib/supabase/client";
import { syncPendingOutbox } from "./mutations";
import { outbox } from "./offline";
import { DEFAULT_CHECKLIST_ITEMS, type ChecklistItem, type OrderDetail } from "./types";

export function useOnline() {
  return useSyncExternalStore(
    (cb) => {
      window.addEventListener("online", cb);
      window.addEventListener("offline", cb);
      return () => {
        window.removeEventListener("online", cb);
        window.removeEventListener("offline", cb);
      };
    },
    () => navigator.onLine,
    () => true,
  );
}

export function usePendingOps() {
  const [n, setN] = useState(0);
  useEffect(() => {
    let alive = true;
    outbox.pending().then((v) => alive && setN(v));
    const off = outbox.subscribe(setN);
    return () => {
      alive = false;
      off();
    };
  }, []);
  return n;
}

const SELECT = `
  id, number, status, type, description, scheduled_for, started_at, sla_business_days,
  client:clients(name),
  site:client_sites(name, address, city, lat, lng),
  service:service_catalog(id, name, technical_standard),
  pauses:work_order_pauses(id, reason, started_at, ended_at, excludes_sla),
  photos:work_order_photos(id, stage, category, approved),
  checklist:checklist_responses(id, template_id, answers, completed_at, client_event_id)
`;

const CACHE_PREFIX = "sotriplein_wo_cache_";

export function useOrderDetail(id: string) {
  const [order, setOrder] = useState<OrderDetail | null>(null);
  const [items, setItems] = useState<{ templateId: string | null; items: ChecklistItem[] }>({
    templateId: null,
    items: DEFAULT_CHECKLIST_ITEMS,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    const cacheKey = `${CACHE_PREFIX}${id}`;

    // Si no hay señal, intentar hidratar desde caché local
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      const cached = localStorage.getItem(cacheKey);
      if (cached) {
        const parsed = JSON.parse(cached) as {
          order: OrderDetail;
          template: { templateId: string | null; items: ChecklistItem[] };
        };
        setOrder(parsed.order);
        setItems(parsed.template);
        setError(null);
      }
      setLoading(false);
      return;
    }

    const supabase = createClient();
    const { data, error } = await supabase
      .from("work_orders")
      .select(SELECT)
      .eq("id", id)
      .single();

    if (error) {
      const cached = localStorage.getItem(cacheKey);
      if (cached) {
        const parsed = JSON.parse(cached);
        setOrder(parsed.order);
        setItems(parsed.template);
        setError(null);
      } else {
        setError(error.message);
      }
      setLoading(false);
      return;
    }

    const o = data as unknown as OrderDetail;
    setOrder(o);
    setError(null);

    let resolvedTemplate: { templateId: string | null; items: ChecklistItem[] } = {
      templateId: null,
      items: DEFAULT_CHECKLIST_ITEMS,
    };

    if (o.service?.id) {
      const t = await supabase
        .from("checklist_templates")
        .select("id, items")
        .eq("service_id", o.service.id)
        .limit(1)
        .maybeSingle();

      if (t.data && Array.isArray(t.data.items) && t.data.items.length > 0) {
        resolvedTemplate = {
          templateId: t.data.id,
          items: t.data.items as ChecklistItem[],
        };
      }
    }

    setItems(resolvedTemplate);
    try {
      localStorage.setItem(cacheKey, JSON.stringify({ order: o, template: resolvedTemplate }));
    } catch {
      // Ignorar si quota de localStorage está llena
    }
    setLoading(false);
  }, [id]);

  // Auto-sincronización de cola offline al recuperar conexión
  useEffect(() => {
    const handleOnline = async () => {
      const res = await syncPendingOutbox();
      if (res.synced > 0) {
        await reload();
      }
    };
    window.addEventListener("online", handleOnline);
    // Intentar drenar si ya estamos online al montar
    if (typeof navigator !== "undefined" && navigator.onLine) {
      void handleOnline();
    }
    return () => window.removeEventListener("online", handleOnline);
  }, [reload]);

  useEffect(() => {
    reload();
  }, [reload]);

  return { order, template: items, loading, error, reload };
}
