// [Salesland] Panel "Atención GLPI" — lógica pura (fase, timers, textos).
// Los datos los escribe el bot en public.glpi_atencion (HANDOFF 37-42);
// el CRM solo los lee. Sin dependencias de React para poder testearlo.

export interface GlpiAtencion {
  conversation_id: string;
  ticket_id: number;
  ticket_url: string | null;
  titulo: string | null;
  usuario: string | null;
  area: string | null;
  centro_costo: string | null;
  centro_costo_codigo: string | null;
  tipo: string | null;
  detalle: string | null;
  descripcion: string | null;
  derivado_at: string;
  tomado_at: string | null;
  aviso_ausencia_at: string | null;
  cierre_ausencia_at: string | null;
  finalizado_at: string | null;
  motivo_fin: string | null;
  updated_at: string;
}

export type GlpiFase = "cola" | "atencion" | "ausencia" | "finalizada";

export const MOTIVOS_FIN = [
  "crm_closed",
  "sin_respuesta",
  "usuario_ausente",
  "manual",
] as const;
export type MotivoFin = (typeof MOTIVOS_FIN)[number];

function ms(iso: string | null): number | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? null : t;
}

export function glpiFase(row: GlpiAtencion): GlpiFase {
  if (row.finalizado_at) return "finalizada";
  if (row.cierre_ausencia_at) return "ausencia";
  if (row.tomado_at) return "atencion";
  return "cola";
}

/** "[Sistema o aplicaciones] El SP…" → "El SP…" (el tipo ya va aparte). */
export function tituloSinTipo(titulo: string | null): string | null {
  if (!titulo) return null;
  const limpio = titulo.replace(/^\s*\[[^\]]*\]\s*/, "").trim();
  return limpio || titulo.trim() || null;
}

/** "MOVISTAR" + "2001" → "MOVISTAR · 2001". */
export function centroCostoTexto(row: GlpiAtencion): string | null {
  const partes = [row.centro_costo, row.centro_costo_codigo]
    .map((p) => p?.trim())
    .filter(Boolean);
  return partes.length ? partes.join(" · ") : null;
}

/** 75_000 → "01:15"; 3_725_000 → "1:02:05". Negativos cuentan como 0. */
export function formatDuracion(msDur: number): string {
  const s = Math.max(0, Math.floor(msDur / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  const mm = String(m).padStart(2, "0");
  const rr = String(r).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${rr}` : `${mm}:${rr}`;
}

export interface GlpiTimers {
  /** derivado → primer mensaje del técnico (o fin, o ahora). */
  colaMs: number;
  /** true mientras sigue en cola (el timer corre). */
  colaCorriendo: boolean;
  /** primer mensaje del técnico → fin (o ahora); null si nunca escribió. */
  atencionMs: number | null;
  /** Cuenta regresiva de ausencia; null si no hay. */
  ausencia: null | {
    etapa: "aviso" | "cierre";
    restanteMs: number;
    /** 0-1; solo en etapa "cierre" (aviso → cierre). */
    progreso: number | null;
  };
}

export function glpiTimers(row: GlpiAtencion, now: number): GlpiTimers {
  const derivado = ms(row.derivado_at) ?? now;
  const tomado = ms(row.tomado_at);
  const fin = ms(row.finalizado_at);
  const hasta = fin ?? now;

  const colaFin = tomado ?? hasta;
  const colaMs = Math.max(0, colaFin - derivado);
  const colaCorriendo = tomado === null && fin === null;
  const atencionMs = tomado === null ? null : Math.max(0, hasta - tomado);

  let ausencia: GlpiTimers["ausencia"] = null;
  const aviso = ms(row.aviso_ausencia_at);
  const cierre = ms(row.cierre_ausencia_at);
  if (fin === null && cierre !== null) {
    if (aviso !== null && now < aviso) {
      ausencia = { etapa: "aviso", restanteMs: aviso - now, progreso: null };
    } else {
      const total = aviso !== null ? cierre - aviso : 0;
      const progreso =
        total > 0 ? Math.min(1, Math.max(0, (now - (aviso as number)) / total)) : 1;
      ausencia = {
        etapa: "cierre",
        restanteMs: Math.max(0, cierre - now),
        progreso,
      };
    }
  }

  return { colaMs, colaCorriendo, atencionMs, ausencia };
}

/** Motivo conocido para traducir, o null (se muestra tal cual). */
export function motivoConocido(motivo: string | null): MotivoFin | null {
  return (MOTIVOS_FIN as readonly string[]).includes(motivo ?? "")
    ? (motivo as MotivoFin)
    : null;
}

/** Solo enlaces http(s) (la base ya lo valida; doble seguro en la UI). */
export function urlSegura(url: string | null): string | null {
  return url && /^https?:\/\//i.test(url) ? url : null;
}
