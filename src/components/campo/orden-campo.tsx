"use client";

import { useMemo, useRef, useState } from "react";
import {
  Camera,
  CheckCircle2,
  Circle,
  Loader2,
  MapPin,
  Pause,
  Play,
  RefreshCw,
  WifiOff,
} from "lucide-react";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { evaluateClosure, isPaused } from "@/lib/campo/evidence";
import { useOnline, useOrderDetail, usePendingOps } from "@/lib/campo/hooks";
import { runOrQueue, syncPendingOutbox } from "@/lib/campo/mutations";
import { compressImage } from "@/lib/campo/image";
import type { FieldOp } from "@/lib/campo/offline";
import {
  CATEGORY_LABEL,
  PAUSE_REASONS,
  STAGE_LABEL,
  STATUS_LABEL,
  type PauseReason,
  type PhotoCategory,
  type PhotoStage,
  type WoStatus,
} from "@/lib/campo/types";

const STAGES: PhotoStage[] = ["before", "during", "after"];
const CATEGORIES = Object.keys(CATEGORY_LABEL) as PhotoCategory[];

function statusTone(s: WoStatus) {
  if (s === "in_progress") return "bg-emerald-600 text-white hover:bg-emerald-600";
  if (isPaused(s)) return "bg-amber-500 text-black hover:bg-amber-500";
  if (s === "completed" || s === "approved") return "bg-sky-700 text-white hover:bg-sky-700";
  if (s === "cancelled") return "bg-muted text-muted-foreground hover:bg-muted";
  return "bg-secondary text-secondary-foreground hover:bg-secondary";
}

function getPosition(): Promise<{ lat: number; lng: number } | null> {
  return new Promise((resolve) => {
    if (!("geolocation" in navigator)) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => resolve(null),
      { timeout: 3000, maximumAge: 60_000 },
    );
  });
}

export function OrdenCampo({ id }: { id: string }) {
  const { order, template, loading, error, reload } = useOrderDetail(id);
  const online = useOnline();
  const pending = usePendingOps();

  const [stage, setStage] = useState<PhotoStage>("before");
  const [category, setCategory] = useState<PhotoCategory>("site");
  const draftKey = `sotriplein_wo_draft_${id}`;
  const [answers, setAnswers] = useState<Record<string, boolean> | null>(() => {
    try {
      const raw = typeof window !== "undefined" ? localStorage.getItem(draftKey) : null;
      return raw ? (JSON.parse(raw) as Record<string, boolean>) : null;
    } catch {
      return null;
    }
  });
  const [optimisticStatus, setOptimisticStatus] = useState<WoStatus | null>(null);
  const [optimisticPhotos, setOptimisticPhotos] = useState<{ stage: PhotoStage }[]>([]);
  const [busy, setBusy] = useState(false);
  const [pauseOpen, setPauseOpen] = useState(false);
  const [closeOpen, setCloseOpen] = useState(false);
  const [pauseReason, setPauseReason] = useState<PauseReason>("weather_access");
  const fileRef = useRef<HTMLInputElement>(null);
  const checklistEventId = useRef<string>(crypto.randomUUID());

  const effectiveOrder = useMemo(() => {
    if (!order) return null;
    return {
      ...order,
      status: optimisticStatus ?? order.status,
      photos: [
        ...order.photos,
        ...optimisticPhotos.map((p, i) => ({
          id: `local-${i}`,
          stage: p.stage,
          category: "site",
          approved: false,
        })),
      ],
    };
  }, [order, optimisticStatus, optimisticPhotos]);

  const response = effectiveOrder?.checklist[0] ?? null;
  const currentAnswers = answers ?? response?.answers ?? {};
  const requiredItems = template.items.filter((i) => i.required !== false);
  const checklistComplete = requiredItems.every((i) => currentAnswers[i.id]);
  const openPause = effectiveOrder?.pauses.find((p) => !p.ended_at) ?? null;

  const closure = useMemo(
    () =>
      effectiveOrder
        ? evaluateClosure({
            order: effectiveOrder,
            checklistRequired: template.items.length > 0,
            checklistComplete,
            pendingOps: pending,
          })
        : null,
    [effectiveOrder, template.items.length, checklistComplete, pending],
  );

  if (loading) {
    return (
      <div className="flex min-h-dvh items-center justify-center">
        <Loader2 className="size-6 animate-spin text-muted-foreground" aria-label="Cargando orden" />
      </div>
    );
  }
  if (!effectiveOrder || !closure) {
    return (
      <div className="mx-auto max-w-md p-6 text-center">
        <p className="font-medium">No se pudo abrir la orden</p>
        <p className="mt-1 text-sm text-muted-foreground">
          {error ?? "Conéctate a internet una vez para descargarla y poder trabajar sin señal."}
        </p>
        <Button className="mt-4 h-12" onClick={reload}>
          Reintentar
        </Button>
      </div>
    );
  }

  const readOnly = ["completed", "approved", "cancelled"].includes(effectiveOrder.status);
  const stageCount = (s: PhotoStage) => effectiveOrder.photos.filter((p) => p.stage === s).length;

  async function act(op: FieldOp, doneMsg: string) {
    setBusy(true);
    try {
      const r = await runOrQueue(op);
      if (r === "queued") {
        // Actualización optimista inmediata para que el técnico siga trabajando sin señal
        if (op.type === "start" || op.type === "pause_end") setOptimisticStatus("in_progress");
        if (op.type === "pause_start") setOptimisticStatus(op.status);
        if (op.type === "photo") setOptimisticPhotos((prev) => [...prev, { stage: op.stage }]);
        toast.success(`${doneMsg}. Guardado en teléfono para enviar al volver señal`);
      } else {
        toast.success(doneMsg);
        setOptimisticStatus(null);
        setOptimisticPhotos([]);
        await reload();
      }
    } catch (e) {
      const m = (e as { message?: string })?.message;
      toast.error(m && !/fetch|network/i.test(m) ? m : "No se pudo guardar. Inténtalo de nuevo");
    } finally {
      setBusy(false);
    }
  }

  async function onPhoto(file: File | undefined) {
    if (!file || !effectiveOrder) return;
    const pos = await getPosition();
    await act(
      {
        type: "photo",
        clientEventId: crypto.randomUUID(),
        orderId: effectiveOrder.id,
        stage,
        category,
        blob: await compressImage(file),
        lat: pos?.lat ?? null,
        lng: pos?.lng ?? null,
        takenAt: new Date().toISOString(),
      },
      `Foto de ${STAGE_LABEL[stage].toLowerCase()} guardada`,
    );
    if (fileRef.current) fileRef.current.value = "";
  }

  // El técnico solo puede INSERTAR el checklist (no editarlo), así que el avance se guarda en el
  // teléfono y se envía una sola vez, cuando todos los ítems obligatorios están marcados.
  const checklistSaved = !!response?.completed_at;

  function toggle(itemId: string) {
    if (readOnly || checklistSaved || !effectiveOrder) return;
    const next = { ...currentAnswers, [itemId]: !currentAnswers[itemId] };
    setAnswers(next);
    try {
      localStorage.setItem(draftKey, JSON.stringify(next));
    } catch {}
    if (!requiredItems.every((i) => next[i.id])) return;
    void runOrQueue({
      type: "checklist",
      clientEventId: response?.client_event_id ?? checklistEventId.current,
      orderId: effectiveOrder.id,
      responseId: null,
      templateId: template.templateId,
      answers: next,
      completed: true,
    })
      .then((r) => {
        if (r === "synced") {
          try {
            localStorage.removeItem(draftKey);
          } catch {}
          void reload();
        }
        toast.success("Checklist completo");
      })
      .catch(() => toast.error("No se pudo guardar el checklist"));
  }

  const mapsHref =
    effectiveOrder.site?.lat != null && effectiveOrder.site?.lng != null
      ? `https://www.google.com/maps/dir/?api=1&destination=${effectiveOrder.site.lat},${effectiveOrder.site.lng}`
      : null;

  return (
    <div className="mx-auto min-h-dvh max-w-md pb-44">
      {/* Estado de conexión y sincronización */}
      {(!online || pending > 0) && (
        <div
          role="status"
          className={cn(
            "sticky top-0 z-20 flex items-center justify-between gap-2 px-4 py-2 text-sm font-medium",
            online ? "bg-sky-100 text-sky-900" : "bg-amber-400 text-black",
          )}
        >
          <div className="flex items-center gap-2">
            {online ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <WifiOff className="size-4" />
            )}
            <span>
              {online
                ? `Enviando ${pending} cambios guardados...`
                : pending > 0
                  ? `Sin señal. ${pending} cambios guardados en el teléfono`
                  : "Sin señal. Puedes seguir trabajando, se envía al volver"}
            </span>
          </div>
          {online && pending > 0 && (
            <button
              type="button"
              onClick={async () => {
                await syncPendingOutbox();
                await reload();
              }}
              className="rounded bg-sky-900 px-2 py-1 text-xs text-white"
            >
              <RefreshCw className="size-3.5" />
            </button>
          )}
        </div>
      )}

      {/* Cabecera */}
      <header className="space-y-2 px-4 pt-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold leading-tight">Orden {effectiveOrder.number}</h1>
            <p className="text-base">{effectiveOrder.client?.name}</p>
          </div>
          <Badge className={cn("shrink-0 px-3 py-1 text-sm", statusTone(effectiveOrder.status))}>
            {STATUS_LABEL[effectiveOrder.status]}
          </Badge>
        </div>
        {effectiveOrder.site && (
          <p className="flex items-start gap-1.5 text-sm text-muted-foreground">
            <MapPin className="mt-0.5 size-4 shrink-0" />
            <span>
              {effectiveOrder.site.name}
              {effectiveOrder.site.address ? `, ${effectiveOrder.site.address}` : ""}
              {effectiveOrder.site.city ? `, ${effectiveOrder.site.city}` : ""}
            </span>
          </p>
        )}
        {mapsHref && (
          <a
            href={mapsHref}
            target="_blank"
            rel="noreferrer"
            className={cn(buttonVariants({ variant: "outline" }), "h-11 w-full")}
          >
            Cómo llegar
          </a>
        )}
        {effectiveOrder.service && (
          <p className="text-sm">
            <span className="font-medium">{effectiveOrder.service.name}</span>
            {effectiveOrder.sla_business_days ? (
              <span className="text-muted-foreground">
                {" "}
                · plazo de {effectiveOrder.sla_business_days} días hábiles
              </span>
            ) : null}
          </p>
        )}
        {effectiveOrder.description && (
          <p className="text-sm text-muted-foreground">{effectiveOrder.description}</p>
        )}
        {openPause && (
          <p className="rounded-lg bg-amber-100 p-3 text-sm text-amber-950">
            Pausada por {PAUSE_REASONS[openPause.reason].label.toLowerCase()}.{" "}
            {openPause.excludes_sla
              ? "Este tiempo no cuenta para el plazo."
              : "Este tiempo sí cuenta para el plazo."}
          </p>
        )}
      </header>

      {/* Fotos */}
      <section className="mt-6 space-y-3 px-4" aria-labelledby="fotos">
        <h2 id="fotos" className="text-lg font-semibold">
          Fotos de evidencia
        </h2>
        <div className="grid grid-cols-3 gap-2" role="tablist" aria-label="Etapa de la foto">
          {STAGES.map((s) => (
            <button
              key={s}
              role="tab"
              aria-selected={stage === s}
              onClick={() => setStage(s)}
              className={cn(
                "flex h-14 flex-col items-center justify-center rounded-xl border text-sm font-medium transition-colors",
                stage === s ? "border-primary bg-primary text-primary-foreground" : "bg-card",
              )}
            >
              {STAGE_LABEL[s]}
              <span className="text-xs font-normal opacity-80">
                {stageCount(s)} {stageCount(s) === 1 ? "foto" : "fotos"}
              </span>
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          {CATEGORIES.map((c) => (
            <button
              key={c}
              onClick={() => setCategory(c)}
              aria-pressed={category === c}
              className={cn(
                "h-10 rounded-full border px-4 text-sm",
                category === c ? "border-primary bg-primary/10 font-medium" : "bg-card",
              )}
            >
              {CATEGORY_LABEL[c]}
            </button>
          ))}
        </div>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={(e) => onPhoto(e.target.files?.[0])}
        />
        <Button
          className="h-14 w-full text-base"
          disabled={
            readOnly || busy || isPaused(effectiveOrder.status) || effectiveOrder.status === "scheduled"
          }
          onClick={() => fileRef.current?.click()}
        >
          <Camera className="mr-2 size-5" />
          Tomar foto de {STAGE_LABEL[stage].toLowerCase()}
        </Button>
        {effectiveOrder.status === "scheduled" && (
          <p className="text-sm text-muted-foreground">Inicia el trabajo para subir fotos.</p>
        )}
      </section>

      {/* Checklist */}
      {template.items.length > 0 && (
        <section className="mt-8 space-y-2 px-4" aria-labelledby="checklist">
          <h2 id="checklist" className="text-lg font-semibold">
            Checklist
          </h2>
          <ul className="space-y-2">
            {template.items.map((item) => (
              <li key={item.id}>
                <button
                  onClick={() => toggle(item.id)}
                  disabled={readOnly || checklistSaved}
                  className="flex min-h-14 w-full items-center gap-3 rounded-xl border bg-card px-4 py-3 text-left"
                >
                  <Checkbox
                    checked={!!currentAnswers[item.id]}
                    tabIndex={-1}
                    className="pointer-events-none size-6"
                  />
                  <span className="text-base">
                    {item.label}
                    {item.required === false && (
                      <span className="text-sm text-muted-foreground"> (opcional)</span>
                    )}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Barra de acción en la zona del pulgar */}
      {!readOnly && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t bg-background/95 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur">
          <div className="mx-auto max-w-md space-y-2">
            {effectiveOrder.status === "in_progress" && (
              <p className="text-center text-sm text-muted-foreground">
                {closure.canClose
                  ? "Todo listo para cerrar"
                  : `Para cerrar falta: ${closure.requirements.filter((r) => !r.ok).length} requisito(s)`}
              </p>
            )}
            {effectiveOrder.status === "scheduled" && (
              <Button
                className="h-14 w-full text-base"
                disabled={busy}
                onClick={() => act({ type: "start", orderId: effectiveOrder.id }, "Trabajo iniciado")}
              >
                <Play className="mr-2 size-5" />
                Iniciar trabajo
              </Button>
            )}
            {isPaused(effectiveOrder.status) && (
              <Button
                className="h-14 w-full text-base"
                disabled={busy || !openPause}
                onClick={() =>
                  openPause &&
                  act(
                    { type: "pause_end", orderId: effectiveOrder.id, pauseId: openPause.id },
                    "Trabajo reanudado",
                  )
                }
              >
                <Play className="mr-2 size-5" />
                Reanudar trabajo
              </Button>
            )}
            {effectiveOrder.status === "in_progress" && (
              <div className="grid grid-cols-[1fr_2fr] gap-2">
                <Button
                  variant="outline"
                  className="h-14 text-base"
                  disabled={busy}
                  onClick={() => setPauseOpen(true)}
                >
                  <Pause className="mr-2 size-5" />
                  Pausar
                </Button>
                <Button className="h-14 text-base" disabled={busy} onClick={() => setCloseOpen(true)}>
                  Cerrar orden
                </Button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Pausa con motivo */}
      <Sheet open={pauseOpen} onOpenChange={setPauseOpen}>
        <SheetContent side="bottom" className="rounded-t-2xl pb-[max(1rem,env(safe-area-inset-bottom))]">
          <SheetHeader>
            <SheetTitle>¿Por qué pausas la orden?</SheetTitle>
            <SheetDescription>El motivo queda registrado en la orden.</SheetDescription>
          </SheetHeader>
          <div className="space-y-2 px-4">
            {(Object.keys(PAUSE_REASONS) as PauseReason[]).map((r) => (
              <button
                key={r}
                onClick={() => setPauseReason(r)}
                aria-pressed={pauseReason === r}
                className={cn(
                  "flex min-h-16 w-full flex-col items-start justify-center rounded-xl border px-4 py-3 text-left",
                  pauseReason === r ? "border-primary bg-primary/10" : "bg-card",
                )}
              >
                <span className="font-medium">{PAUSE_REASONS[r].label}</span>
                <span className="text-sm text-muted-foreground">{PAUSE_REASONS[r].hint}</span>
              </button>
            ))}
            <Button
              className="h-14 w-full text-base"
              disabled={busy}
              onClick={async () => {
                await act(
                  {
                    type: "pause_start",
                    orderId: effectiveOrder.id,
                    reason: pauseReason,
                    status: PAUSE_REASONS[pauseReason].status,
                    excludesSla: PAUSE_REASONS[pauseReason].defaultExcludesSla,
                  },
                  "Orden pausada",
                );
                setPauseOpen(false);
              }}
            >
              Pausar orden
            </Button>
          </div>
        </SheetContent>
      </Sheet>

      {/* Validación de evidencias antes de cerrar */}
      <Sheet open={closeOpen} onOpenChange={setCloseOpen}>
        <SheetContent side="bottom" className="rounded-t-2xl pb-[max(1rem,env(safe-area-inset-bottom))]">
          <SheetHeader>
            <SheetTitle>
              {closure.canClose ? "Listo para cerrar" : "Aún no puedes cerrar"}
            </SheetTitle>
            <SheetDescription>
              {closure.canClose
                ? "Revisa y confirma. Después de cerrar no podrás subir más fotos."
                : "Completa lo que está pendiente."}
            </SheetDescription>
          </SheetHeader>
          <ul className="space-y-2 px-4">
            {closure.requirements.map((r) => (
              <li
                key={r.id}
                className={cn(
                  "flex items-start gap-3 rounded-xl border px-4 py-3",
                  r.ok ? "bg-card" : "border-amber-500 bg-amber-50 text-amber-950",
                )}
              >
                {r.ok ? (
                  <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-emerald-600" />
                ) : (
                  <Circle className="mt-0.5 size-5 shrink-0" />
                )}
                <div>
                  <p className="font-medium">{r.label}</p>
                  {r.detail && <p className="text-sm opacity-80">{r.detail}</p>}
                </div>
              </li>
            ))}
          </ul>
          <div className="px-4">
            <Button
              className="h-14 w-full text-base"
              disabled={!closure.canClose || busy}
              onClick={async () => {
                await act({ type: "close", orderId: effectiveOrder.id }, "Orden cerrada");
                setCloseOpen(false);
              }}
            >
              Cerrar orden
            </Button>
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
