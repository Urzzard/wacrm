"use client";

// [Salesland] Sección "Atención GLPI" del panel derecho del inbox.
// Muestra el ticket de GLPI de la atención actual de la conversación y sus
// timers. Lee public.glpi_atencion (RLS: solo si se ve la conversación) y
// escucha sus cambios en vivo. Si no hay fila, no se muestra nada.
// Montarla con key={conversationId} para que el estado se reinicie al
// cambiar de conversación.

import { useEffect, useState, type ReactNode } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { useTranslations } from "next-intl";
import {
  CircleAlert,
  CircleCheck,
  Clock,
  ExternalLink,
  Headset,
  Ticket,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import {
  centroCostoTexto,
  formatDuracion,
  glpiFase,
  glpiTimers,
  motivoConocido,
  tituloSinTipo,
  urlSegura,
  type GlpiAtencion,
  type GlpiFase,
} from "@/lib/inbox/glpi-atencion";

const COLUMNAS = "*";
// A partir de cuántos caracteres un texto se recorta con "ver más".
const LARGO_RECORTE = 140;

const FASE_ESTILO: Record<GlpiFase, string> = {
  cola: "bg-amber-500/15 text-amber-600 dark:text-amber-300",
  atencion: "bg-primary/15 text-primary",
  ausencia: "bg-amber-500/15 text-amber-600 dark:text-amber-300",
  finalizada: "bg-muted text-muted-foreground",
};

export function GlpiAtencionSection({
  conversationId,
}: {
  conversationId: string;
}) {
  const t = useTranslations("Inbox.glpi");
  // undefined = cargando, null = sin fila (no se muestra nada).
  const [row, setRow] = useState<GlpiAtencion | null | undefined>(undefined);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const supabase = createClient();
    let cancelled = false;

    // Primero la suscripción y luego la lectura, para no perder un cambio
    // que llegue mientras se lee. Si la lectura llega después de un evento
    // más nuevo, se queda la fila con updated_at más reciente.
    const keepNewest = (incoming: GlpiAtencion) =>
      setRow((prev) =>
        prev && Date.parse(prev.updated_at) > Date.parse(incoming.updated_at)
          ? prev
          : incoming,
      );

    const channel: RealtimeChannel = supabase
      .channel(`glpi_atencion:${conversationId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "glpi_atencion",
          filter: `conversation_id=eq.${conversationId}`,
        },
        (payload) => {
          if (cancelled) return;
          if (payload.eventType === "DELETE") {
            setRow(null);
            return;
          }
          keepNewest(payload.new as GlpiAtencion);
        },
      )
      .subscribe();

    supabase
      .from("glpi_atencion")
      .select(COLUMNAS)
      .eq("conversation_id", conversationId)
      .maybeSingle()
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) {
          // Tabla ausente (rollback) o sin permiso: la sección no se muestra.
          console.warn("[GlpiAtencion] lectura:", error.message);
          setRow((prev) => prev ?? null);
          return;
        }
        if (data) keepNewest(data as GlpiAtencion);
        else setRow((prev) => prev ?? null);
      });

    return () => {
      cancelled = true;
      supabase.removeChannel(channel);
    };
  }, [conversationId]);

  const fase = row ? glpiFase(row) : null;

  // Reloj de los timers: solo corre mientras la atención está abierta.
  useEffect(() => {
    if (!fase || fase === "finalizada") return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [fase]);

  if (!row || !fase) return null;

  const timers = glpiTimers(row, now);
  const url = urlSegura(row.ticket_url);
  const titulo = tituloSinTipo(row.titulo);
  const centro = centroCostoTexto(row);
  const motivo = motivoConocido(row.motivo_fin);

  return (
    <>
      <div className="my-4 border-t border-border" />
      <section
        aria-label={t("title")}
        className="flex flex-col gap-3 rounded-lg border border-primary/30 bg-primary/5 p-3"
      >
        <div className="flex items-center gap-2">
          <Ticket className="h-3 w-3 text-primary" />
          <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
            {t("title")}
          </span>
          <span
            className={cn(
              "ml-auto rounded-full px-2 py-0.5 text-[10px] font-semibold",
              FASE_ESTILO[fase],
            )}
          >
            {t(`fase.${fase}`)}
          </span>
        </div>

        <div className="flex flex-col gap-0.5">
          {url ? (
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex w-fit items-center gap-1 text-xs font-semibold text-primary hover:underline"
            >
              {t("ticket", { id: row.ticket_id })}
              <ExternalLink className="h-3 w-3" />
            </a>
          ) : (
            <span className="text-xs font-semibold text-primary">
              {t("ticket", { id: row.ticket_id })}
            </span>
          )}
          {titulo && (
            <span className="break-words text-sm font-semibold leading-snug text-foreground">
              {titulo}
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 gap-x-3 gap-y-2">
          <Campo label={t("usuario")} value={row.usuario} wide />
          <Campo label={t("area")} value={row.area} />
          <Campo label={t("centroCosto")} value={centro} />
          <Campo label={t("tipo")} value={row.tipo} wide />
        </div>

        <TextoLargo label={t("detalle")} text={row.detalle} />
        <TextoLargo label={t("descripcion")} text={row.descripcion} boxed />

        <div className="flex flex-col gap-2 border-t border-border pt-3 text-xs">
          <Timer
            icon={<Clock className="h-3.5 w-3.5" />}
            label={t("enCola")}
            value={formatDuracion(timers.colaMs)}
          />
          <Timer
            icon={<Headset className="h-3.5 w-3.5" />}
            label={t("enAtencion")}
            value={
              timers.atencionMs === null ? "—" : formatDuracion(timers.atencionMs)
            }
          />

          {timers.ausencia && (
            <div className="flex flex-col gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2">
              <div className="flex items-center gap-2 text-amber-700 dark:text-amber-300">
                <CircleAlert className="h-3.5 w-3.5" />
                <span className="font-medium">
                  {timers.ausencia.etapa === "aviso"
                    ? t("avisoEn")
                    : t("cierreEn")}
                </span>
                <span className="ml-auto font-bold tabular-nums">
                  {formatDuracion(timers.ausencia.restanteMs)}
                </span>
              </div>
              {timers.ausencia.progreso !== null && (
                <div className="h-1.5 overflow-hidden rounded-full bg-amber-500/20">
                  <div
                    className="h-1.5 rounded-full bg-amber-500 transition-[width] duration-1000 ease-linear"
                    style={{ width: `${(timers.ausencia.progreso * 100).toFixed(1)}%` }}
                  />
                </div>
              )}
              <span className="text-[10px] text-amber-700/80 dark:text-amber-200/70">
                {t("ausenciaNota")}
              </span>
            </div>
          )}

          {fase === "finalizada" && (
            <div className="flex items-center gap-2 rounded-lg bg-muted px-3 py-2 text-muted-foreground">
              <CircleCheck className="h-3.5 w-3.5" />
              <span>
                {t("finalizada")}
                {row.motivo_fin &&
                  ` · ${motivo ? t(`motivo.${motivo}`) : row.motivo_fin}`}
              </span>
            </div>
          )}
        </div>
      </section>
    </>
  );
}

function Campo({
  label,
  value,
  wide,
}: {
  label: string;
  value: string | null;
  wide?: boolean;
}) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-0.5", wide && "col-span-2")}>
      <span className="text-[10px] text-muted-foreground">{label}</span>
      <span className="break-words text-xs font-medium text-foreground">
        {value?.trim() || "—"}
      </span>
    </div>
  );
}

function TextoLargo({
  label,
  text,
  boxed,
}: {
  label: string;
  text: string | null;
  boxed?: boolean;
}) {
  const t = useTranslations("Inbox.glpi");
  const [open, setOpen] = useState(false);
  const value = text?.trim();
  if (!value) return null;
  const largo = value.length > LARGO_RECORTE;

  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-[10px] text-muted-foreground">{label}</span>
      <p
        className={cn(
          "whitespace-pre-wrap break-words text-xs text-foreground",
          boxed && "rounded-lg bg-muted px-3 py-2 leading-relaxed",
          largo && !open && "line-clamp-3",
        )}
      >
        {value}
      </p>
      {largo && (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="w-fit text-[10px] font-medium text-primary hover:underline"
        >
          {open ? t("verMenos") : t("verMas")}
        </button>
      )}
    </div>
  );
}

function Timer({
  icon,
  label,
  value,
}: {
  icon: ReactNode;
  label: string;
  value: string;
}) {
  return (
    <div className="flex items-center gap-2 text-muted-foreground">
      {icon}
      <span>{label}</span>
      <span className="ml-auto font-semibold tabular-nums text-foreground">
        {value}
      </span>
    </div>
  );
}
