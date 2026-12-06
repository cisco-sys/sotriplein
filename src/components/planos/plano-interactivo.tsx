"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Camera, Loader2, MapPin, Plus, Upload, X, ZoomIn, ZoomOut } from "lucide-react";
import { toast } from "sonner";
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
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { compressImage } from "@/lib/campo/image";
import { runOrQueue } from "@/lib/campo/mutations";
import type { FieldOp } from "@/lib/campo/offline";
import {
  PIN_STATUS_LABEL,
  STAGE_LABEL,
  type PhotoStage,
  type PinStatus,
} from "@/lib/campo/types";
import { PLANS_BUCKET, usePlanos, type Pin, type PinPhoto } from "@/lib/planos/hooks";

const STATUSES = Object.keys(PIN_STATUS_LABEL) as PinStatus[];
const STAGES: PhotoStage[] = ["before", "during", "after"];

const PIN_TONE: Record<PinStatus, string> = {
  open: "bg-amber-400 text-black border-black/70",
  in_progress: "bg-sky-600 text-white border-white",
  done: "bg-emerald-600 text-white border-white",
  blocked: "bg-red-600 text-white border-white",
};

function useIsDesktop() {
  const [v, setV] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const on = () => setV(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return v;
}

export function PlanoInteractivo({
  projectId,
  workOrderId,
}: {
  projectId: string;
  workOrderId: string | null;
}) {
  const d = usePlanos(projectId);
  const isDesktop = useIsDesktop();
  const [zoom, setZoom] = useState(1);
  const [placing, setPlacing] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [localPhotos, setLocalPhotos] = useState<PinPhoto[]>([]);
  const [uploading, setUploading] = useState(false);
  const canvasRef = useRef<HTMLDivElement>(null);
  const planFileRef = useRef<HTMLInputElement>(null);
  const photoFileRef = useRef<HTMLInputElement>(null);
  const photoStage = useRef<PhotoStage>("before");

  const selected = d.pins.find((p) => p.id === selectedId) ?? null;
  const pinPhotos = (id: string) => [
    ...d.photos.filter((p) => p.pinId === id),
    ...localPhotos.filter((p) => p.pinId === id),
  ];

  async function send(op: FieldOp, okMsg?: string) {
    try {
      const r = await runOrQueue(op);
      if (okMsg) toast.success(r === "queued" ? `${okMsg}. Se enviará cuando haya señal` : okMsg);
    } catch (e) {
      const m = (e as { message?: string })?.message ?? "";
      toast.error(
        m.startsWith("PIN_NOT_ALLOWED") ? "Solo puedes editar los puntos que creaste" : "No se pudo guardar el cambio",
      );
      throw e;
    }
  }

  function patchPin(id: string, patch: Partial<Pin>) {
    d.setPins((prev) => prev.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  }

  async function updatePin(
    pin: Pin,
    patch: Partial<{
      title: string;
      status: PinStatus;
      notes: string | null;
      milestone_id: string | null;
    }>,
  ) {
    const before = { ...pin };
    patchPin(pin.id, patch);
    try {
      await send({ type: "pin_update", id: pin.id, patch });
    } catch {
      patchPin(pin.id, before); // revierte si falló
    }
  }

  async function onCanvasClick(e: React.MouseEvent<HTMLDivElement>) {
    if (!placing || !canvasRef.current || !d.planId) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const x = Math.min(100, Math.max(0, ((e.clientX - rect.left) / rect.width) * 100));
    const y = Math.min(100, Math.max(0, ((e.clientY - rect.top) / rect.height) * 100));
    const next =
      d.pins.reduce((m, p) => Math.max(m, Number(p.title.match(/(\d+)$/)?.[1] ?? 0)), 0) + 1;
    const pin: Pin = {
      id: crypto.randomUUID(),
      plan_id: d.planId,
      title: `PT-${String(next).padStart(2, "0")}`,
      status: "open",
      x_pct: Number(x.toFixed(2)),
      y_pct: Number(y.toFixed(2)),
      notes: null,
      milestone_id: null,
      work_order_id: workOrderId,
    };
    setPlacing(false);
    d.setPins((prev) => [...prev, pin]);
    setSelectedId(pin.id);
    try {
      await send(
        {
          type: "pin_create",
          id: pin.id,
          planId: pin.plan_id,
          title: pin.title,
          status: pin.status,
          xPct: pin.x_pct,
          yPct: pin.y_pct,
          notes: null,
          milestoneId: null,
          workOrderId,
        },
        `Punto ${pin.title} creado`,
      );
    } catch {
      d.setPins((prev) => prev.filter((p) => p.id !== pin.id));
      setSelectedId(null);
    }
  }

  async function onPhoto(file: File | undefined) {
    if (!file || !selected) return;
    const woId = selected.work_order_id ?? workOrderId;
    if (!woId) {
      toast.error("Abre el plano desde una orden de trabajo para subir fotos");
      return;
    }
    const stage = photoStage.current;
    const blob = await compressImage(file);
    const eventId = crypto.randomUUID();
    setLocalPhotos((prev) => [
      ...prev,
      {
        id: eventId,
        pinId: selected.id,
        stage,
        takenAt: new Date().toISOString(),
        url: URL.createObjectURL(blob),
      },
    ]);
    if (selected.status === "open") await updatePin(selected, { status: "in_progress" });
    try {
      await send(
        {
          type: "photo",
          clientEventId: eventId,
          orderId: woId,
          stage,
          category: "site",
          blob,
          lat: null,
          lng: null,
          takenAt: new Date().toISOString(),
          planPinId: selected.id,
        },
        `Foto de ${STAGE_LABEL[stage].toLowerCase()} guardada`,
      );
    } catch {
      setLocalPhotos((prev) => prev.filter((p) => p.id !== eventId));
    }
    if (photoFileRef.current) photoFileRef.current.value = "";
  }

  async function onUploadPlan(file: File | undefined) {
    if (!file) return;
    if (!navigator.onLine) {
      toast.error("Subir un plano necesita conexión a internet");
      return;
    }
    setUploading(true);
    try {
      const ext = file.name.split(".").pop()?.toLowerCase() || "png";
      const path = `${projectId}/${crypto.randomUUID()}.${ext}`;
      const up = await d.supabase.storage.from(PLANS_BUCKET).upload(path, file);
      if (up.error) throw up.error;
      const ins = await d.supabase
        .from("project_plans")
        .insert({
          project_id: projectId,
          title: file.name.replace(/\.[^.]+$/, ""),
          image_path: path,
        })
        .select("id")
        .single();
      if (ins.error) throw ins.error;
      await d.reloadProject();
      d.setPlanId(ins.data.id);
      toast.success("Plano subido");
    } catch {
      toast.error("No se pudo subir el plano. Solo administradores y PM pueden subir planos");
    } finally {
      setUploading(false);
      if (planFileRef.current) planFileRef.current.value = "";
    }
  }

  const hasAfter = (id: string) => pinPhotos(id).some((p) => p.stage === "after");

  const panel = selected && (
    <PinPanel
      key={selected.id}
      pin={selected}
      photos={pinPhotos(selected.id)}
      milestones={d.milestones}
      canPhoto={!!(selected.work_order_id ?? workOrderId)}
      hasAfter={hasAfter(selected.id)}
      onUpdate={(patch) => updatePin(selected, patch)}
      onTakePhoto={(stage) => {
        photoStage.current = stage;
        photoFileRef.current?.click();
      }}
      onClose={() => setSelectedId(null)}
    />
  );

  if (d.loading) {
    return (
      <div className="flex h-[60dvh] items-center justify-center">
        <Loader2 className="size-6 animate-spin text-muted-foreground" aria-label="Cargando plano" />
      </div>
    );
  }

  return (
    <div className="flex h-[calc(100dvh-4rem)] flex-col overflow-hidden rounded-xl border bg-card lg:flex-row">
      <input
        ref={photoFileRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => onPhoto(e.target.files?.[0])}
      />
      <input
        ref={planFileRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => onUploadPlan(e.target.files?.[0])}
      />

      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2">
          {d.plans.length > 1 ? (
            <Select value={d.planId ?? undefined} onValueChange={d.setPlanId}>
              <SelectTrigger className="h-10 w-48">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {d.plans.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.title}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : (
            <span className="text-sm font-medium">{d.plans[0]?.title ?? "Sin planos"}</span>
          )}
          <span className="text-sm text-muted-foreground">{d.pins.length} puntos</span>

          <div className="ml-auto flex items-center gap-2">
            <Button
              variant="outline"
              className="h-10"
              disabled={uploading}
              onClick={() => planFileRef.current?.click()}
            >
              {uploading ? (
                <Loader2 className="mr-1.5 size-4 animate-spin" />
              ) : (
                <Upload className="mr-1.5 size-4" />
              )}
              Subir plano
            </Button>
            <div className="hidden items-center rounded-md border sm:flex">
              <button
                aria-label="Alejar"
                className="p-2.5"
                onClick={() => setZoom((z) => Math.max(1, z - 0.5))}
              >
                <ZoomOut className="size-4" />
              </button>
              <span className="w-12 text-center text-sm tabular-nums">{Math.round(zoom * 100)}%</span>
              <button
                aria-label="Acercar"
                className="p-2.5"
                onClick={() => setZoom((z) => Math.min(4, z + 0.5))}
              >
                <ZoomIn className="size-4" />
              </button>
            </div>
          </div>
        </div>

        {d.plans.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
            <p className="font-medium">Este proyecto aún no tiene planos</p>
            <p className="max-w-xs text-sm text-muted-foreground">
              Sube una imagen del plano para empezar a marcar puntos en él.
            </p>
            <Button className="h-12" onClick={() => planFileRef.current?.click()}>
              Subir plano
            </Button>
          </div>
        ) : (
          <div className="min-h-0 flex-1 overflow-auto bg-muted/40 p-3">
            {/* El zoom cambia el ancho (no transform) para que el scroll y los clics sigan exactos. */}
            <div
              ref={canvasRef}
              onClick={onCanvasClick}
              style={{ width: `${zoom * 100}%` }}
              className={cn(
                "relative mx-auto",
                placing && "cursor-crosshair outline outline-4 outline-primary/60",
              )}
            >
              {d.planUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={d.planUrl}
                  alt="Plano del proyecto"
                  draggable={false}
                  className="block h-auto w-full select-none bg-white"
                />
              )}
              {d.pins.map((pin) => {
                const n = pinPhotos(pin.id).length;
                return (
                  <button
                    key={pin.id}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedId(pin.id);
                    }}
                    style={{ left: `${pin.x_pct}%`, top: `${pin.y_pct}%` }}
                    aria-label={`Punto ${pin.title}, ${PIN_STATUS_LABEL[pin.status]}`}
                    className={cn(
                      "absolute z-10 flex h-8 -translate-x-1/2 -translate-y-full items-center gap-1 rounded-full border-2 px-2 text-xs font-bold shadow-md",
                      PIN_TONE[pin.status],
                      pin.id === selectedId && "z-20 ring-4 ring-primary/50",
                    )}
                  >
                    <MapPin className="size-3.5 shrink-0" />
                    {pin.title}
                    {n > 0 && <span className="rounded-full bg-black/25 px-1.5 text-[10px]">{n}</span>}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {d.plans.length > 0 && (
          <div className="border-t p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <Button
              className="h-14 w-full text-base"
              variant={placing ? "destructive" : "default"}
              onClick={() => setPlacing((v) => !v)}
            >
              <Plus className="mr-2 size-5" />
              {placing ? "Toca el plano para ubicar el punto (cancelar)" : "Marcar punto en el plano"}
            </Button>
          </div>
        )}
      </div>

      {isDesktop ? (
        selected && (
          <aside className="flex w-96 shrink-0 flex-col border-l">{panel}</aside>
        )
      ) : (
        <Sheet open={!!selected} onOpenChange={(o) => !o && setSelectedId(null)}>
          <SheetContent
            side="bottom"
            className="max-h-[80dvh] overflow-y-auto rounded-t-2xl pb-[max(1rem,env(safe-area-inset-bottom))]"
          >
            <SheetHeader className="sr-only">
              <SheetTitle>Punto {selected?.title}</SheetTitle>
            </SheetHeader>
            {panel}
          </SheetContent>
        </Sheet>
      )}
    </div>
  );
}

function PinPanel({
  pin,
  photos,
  milestones,
  canPhoto,
  hasAfter,
  onUpdate,
  onTakePhoto,
  onClose,
}: {
  pin: Pin;
  photos: PinPhoto[];
  milestones: { id: string; name: string }[];
  canPhoto: boolean;
  hasAfter: boolean;
  onUpdate: (patch: {
    title?: string;
    status?: PinStatus;
    notes?: string | null;
    milestone_id?: string | null;
  }) => void;
  onTakePhoto: (stage: PhotoStage) => void;
  onClose: () => void;
}) {
  const [title, setTitle] = useState(pin.title);
  const [notes, setNotes] = useState(pin.notes ?? "");

  return (
    <div className="flex flex-1 flex-col overflow-y-auto">
      <div className="flex items-center justify-between gap-2 border-b px-4 py-3">
        <h3 className="text-lg font-semibold">Punto {pin.title}</h3>
        <Button variant="ghost" size="icon" aria-label="Cerrar" onClick={onClose}>
          <X className="size-5" />
        </Button>
      </div>

      <div className="space-y-4 p-4">
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <Label htmlFor="pin-title">Código</Label>
            <Input
              id="pin-title"
              className="h-11"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              onBlur={() => title.trim() && title !== pin.title && onUpdate({ title: title.trim() })}
            />
          </div>
          <div className="space-y-1">
            <Label>Estado</Label>
            <Select value={pin.status} onValueChange={(v) => onUpdate({ status: v as PinStatus })}>
              <SelectTrigger className="h-11">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {STATUSES.map((s) => (
                  <SelectItem key={s} value={s} disabled={s === "done" && !hasAfter}>
                    {PIN_STATUS_LABEL[s]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        {!hasAfter && pin.status !== "done" && (
          <p className="text-sm text-muted-foreground">
            Para marcarlo como completado, sube primero una foto de después.
          </p>
        )}

        <div className="space-y-1">
          <Label>Hito del proyecto</Label>
          <Select
            value={pin.milestone_id ?? "none"}
            onValueChange={(v) => onUpdate({ milestone_id: v === "none" ? null : v })}
          >
            <SelectTrigger className="h-11">
              <SelectValue placeholder="Sin hito" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">Sin hito</SelectItem>
              {milestones.map((m) => (
                <SelectItem key={m.id} value={m.id}>
                  {m.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-2">
          <Label>Fotos de este punto</Label>
          <div className="grid grid-cols-3 gap-2">
            {STAGES.map((s) => (
              <Button
                key={s}
                variant="outline"
                className="h-14 flex-col gap-0.5 px-1 text-sm"
                disabled={!canPhoto}
                onClick={() => onTakePhoto(s)}
              >
                <Camera className="size-4" />
                {STAGE_LABEL[s]}
              </Button>
            ))}
          </div>
          {!canPhoto && (
            <p className="text-sm text-muted-foreground">
              Para subir fotos abre el plano desde una orden de trabajo.
            </p>
          )}
          {photos.length > 0 && (
            <div className="grid grid-cols-2 gap-2 pt-1">
              {photos.map((f) => (
                <div key={f.id} className="relative aspect-video overflow-hidden rounded-lg border">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={f.url} alt={STAGE_LABEL[f.stage]} className="size-full object-cover" />
                  <span className="absolute bottom-1 left-1 rounded bg-black/70 px-1.5 py-0.5 text-xs text-white">
                    {STAGE_LABEL[f.stage]}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="space-y-1">
          <Label htmlFor="pin-notes">Notas técnicas</Label>
          <Textarea
            id="pin-notes"
            rows={3}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            onBlur={() => notes !== (pin.notes ?? "") && onUpdate({ notes: notes.trim() || null })}
            placeholder="Altura, tipo de montaje, serie del equipo..."
            className="resize-none"
          />
        </div>
      </div>
    </div>
  );
}
