"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { PhotoStage, PinStatus } from "@/lib/campo/types";

export const PLANS_BUCKET = "plans"; // bucket real de Supabase
export const PHOTOS_BUCKET = "evidence"; // bucket real de Supabase

export interface Plan {
  id: string;
  title: string;
  image_path: string;
  milestone_id: string | null;
}
export interface Pin {
  id: string;
  plan_id: string;
  title: string;
  status: PinStatus;
  x_pct: number;
  y_pct: number;
  notes: string | null;
  milestone_id: string | null;
  work_order_id: string | null;
}
export interface PinPhoto {
  id: string;
  pinId: string;
  stage: PhotoStage;
  takenAt: string;
  url: string;
}
export interface Milestone {
  id: string;
  name: string;
}

export function usePlanos(projectId: string) {
  const supabase = useMemo(() => createClient(), []);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [milestones, setMilestones] = useState<Milestone[]>([]);
  const [planId, setPlanId] = useState<string | null>(null);
  const [planUrl, setPlanUrl] = useState<string | null>(null);
  const [pins, setPins] = useState<Pin[]>([]);
  const [photos, setPhotos] = useState<PinPhoto[]>([]);
  const [loading, setLoading] = useState(true);

  const loadProject = useCallback(async () => {
    const [p, m] = await Promise.all([
      supabase
        .from("project_plans")
        .select("id, title, image_path, milestone_id")
        .eq("project_id", projectId)
        .order("created_at", { ascending: true }),
      supabase.from("project_milestones").select("id, name").eq("project_id", projectId),
    ]);
    const list = (p.data ?? []) as Plan[];
    setPlans(list);
    setMilestones((m.data ?? []) as Milestone[]);
    setPlanId((cur) => cur ?? list[0]?.id ?? null);
    if (list.length === 0) setLoading(false);
  }, [supabase, projectId]);

  const loadPlan = useCallback(
    async (id: string, imagePath: string) => {
      const [img, pinRes] = await Promise.all([
        supabase.storage.from(PLANS_BUCKET).createSignedUrl(imagePath, 3600),
        supabase
          .from("plan_pins")
          .select("id, plan_id, title, status, x_pct, y_pct, notes, milestone_id, work_order_id")
          .eq("plan_id", id)
          .order("created_at", { ascending: true }),
      ]);
      setPlanUrl(img.data?.signedUrl ?? null);
      const list = ((pinRes.data ?? []) as Pin[]).map((p) => ({
        ...p,
        x_pct: Number(p.x_pct),
        y_pct: Number(p.y_pct),
      }));
      setPins(list);

      if (list.length) {
        const ph = await supabase
          .from("work_order_photos")
          .select("id, plan_pin_id, stage, taken_at, storage_path")
          .in("plan_pin_id", list.map((p) => p.id))
          .order("taken_at", { ascending: true });
        const rows = ph.data ?? [];
        const signed = rows.length
          ? await supabase.storage
              .from(PHOTOS_BUCKET)
              .createSignedUrls(rows.map((r) => r.storage_path), 3600)
          : { data: [] as { signedUrl: string }[] };
        setPhotos(
          rows.map((r, i) => ({
            id: r.id,
            pinId: r.plan_pin_id,
            stage: r.stage as PhotoStage,
            takenAt: r.taken_at,
            url: signed.data?.[i]?.signedUrl ?? "",
          })),
        );
      } else {
        setPhotos([]);
      }
      setLoading(false);
    },
    [supabase],
  );

  useEffect(() => {
    loadProject();
  }, [loadProject]);

  useEffect(() => {
    const plan = plans.find((p) => p.id === planId);
    if (plan) loadPlan(plan.id, plan.image_path);
  }, [planId, plans, loadPlan]);

  return {
    plans,
    milestones,
    planId,
    setPlanId,
    planUrl,
    pins,
    setPins,
    photos,
    setPhotos,
    loading,
    reloadProject: loadProject,
    reloadPlan: () => {
      const plan = plans.find((p) => p.id === planId);
      return plan ? loadPlan(plan.id, plan.image_path) : Promise.resolve();
    },
    supabase,
  };
}
