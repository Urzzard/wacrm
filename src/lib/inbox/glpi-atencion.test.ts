import { describe, expect, it } from "vitest";
import {
  centroCostoTexto,
  formatDuracion,
  glpiFase,
  glpiTimers,
  motivoConocido,
  tituloSinTipo,
  urlSegura,
  type GlpiAtencion,
} from "./glpi-atencion";

const T0 = Date.parse("2026-12-07T21:00:00Z");
const iso = (offsetSec: number) => new Date(T0 + offsetSec * 1000).toISOString();

function row(over: Partial<GlpiAtencion> = {}): GlpiAtencion {
  return {
    conversation_id: "c1",
    ticket_id: 118,
    ticket_url: "http://172.23.4.23:8200/front/ticket.form.php?id=118",
    titulo: "[Sistema o aplicaciones] El SP no carga",
    usuario: "USUARIO",
    area: "FUERZA DE VENTA",
    centro_costo: "MOVISTAR",
    centro_costo_codigo: "2001",
    tipo: "Sistema o aplicaciones",
    detalle: "detalle",
    descripcion: "descripcion",
    derivado_at: iso(0),
    tomado_at: null,
    aviso_ausencia_at: null,
    cierre_ausencia_at: null,
    finalizado_at: null,
    motivo_fin: null,
    updated_at: iso(0),
    ...over,
  };
}

describe("glpiFase", () => {
  it("cola → atención → ausencia → finalizada", () => {
    expect(glpiFase(row())).toBe("cola");
    expect(glpiFase(row({ tomado_at: iso(60) }))).toBe("atencion");
    expect(
      glpiFase(row({ tomado_at: iso(60), aviso_ausencia_at: iso(600), cierre_ausencia_at: iso(900) })),
    ).toBe("ausencia");
    expect(glpiFase(row({ finalizado_at: iso(1000), motivo_fin: "crm_closed" }))).toBe("finalizada");
  });
});

describe("glpiTimers", () => {
  it("en cola: el timer de cola corre y no hay atención", () => {
    const t = glpiTimers(row(), T0 + 192_000);
    expect(t.colaMs).toBe(192_000);
    expect(t.colaCorriendo).toBe(true);
    expect(t.atencionMs).toBeNull();
    expect(t.ausencia).toBeNull();
  });

  it("en atención: cola fija, atención corre", () => {
    const t = glpiTimers(row({ tomado_at: iso(100) }), T0 + 400_000);
    expect(t.colaMs).toBe(100_000);
    expect(t.colaCorriendo).toBe(false);
    expect(t.atencionMs).toBe(300_000);
  });

  it("finalizada: los timers se detienen en el fin", () => {
    const r = row({ tomado_at: iso(100), finalizado_at: iso(700) });
    const t = glpiTimers(r, T0 + 9_999_000);
    expect(t.colaMs).toBe(100_000);
    expect(t.atencionMs).toBe(600_000);
    expect(t.ausencia).toBeNull();
  });

  it("finalizada sin técnico: la cola llega hasta el fin", () => {
    const t = glpiTimers(row({ finalizado_at: iso(3600) }), T0 + 9_999_000);
    expect(t.colaMs).toBe(3_600_000);
    expect(t.colaCorriendo).toBe(false);
    expect(t.atencionMs).toBeNull();
  });

  it("ausencia antes del aviso y después", () => {
    const r = row({ tomado_at: iso(0), aviso_ausencia_at: iso(600), cierre_ausencia_at: iso(900) });
    expect(glpiTimers(r, T0 + 500_000).ausencia).toEqual({
      etapa: "aviso",
      restanteMs: 100_000,
      progreso: null,
    });
    expect(glpiTimers(r, T0 + 750_000).ausencia).toEqual({
      etapa: "cierre",
      restanteMs: 150_000,
      progreso: 0.5,
    });
    expect(glpiTimers(r, T0 + 999_000).ausencia).toEqual({
      etapa: "cierre",
      restanteMs: 0,
      progreso: 1,
    });
  });

  it("sin derivado válido no revienta", () => {
    expect(glpiTimers(row({ derivado_at: "x" }), T0).colaMs).toBe(0);
  });
});

describe("textos", () => {
  it("quita el [tipo] del título", () => {
    expect(tituloSinTipo("[Sistema o aplicaciones] El SP no carga")).toBe("El SP no carga");
    expect(tituloSinTipo("Sin prefijo")).toBe("Sin prefijo");
    expect(tituloSinTipo("[Otros]")).toBe("[Otros]");
    expect(tituloSinTipo(null)).toBeNull();
  });

  it("centro de costo con código", () => {
    expect(centroCostoTexto(row())).toBe("MOVISTAR · 2001");
    expect(centroCostoTexto(row({ centro_costo_codigo: null }))).toBe("MOVISTAR");
    expect(centroCostoTexto(row({ centro_costo: null, centro_costo_codigo: null }))).toBeNull();
  });

  it("formatDuracion", () => {
    expect(formatDuracion(75_000)).toBe("01:15");
    expect(formatDuracion(3_725_000)).toBe("1:02:05");
    expect(formatDuracion(-5)).toBe("00:00");
  });

  it("motivo y url", () => {
    expect(motivoConocido("crm_closed")).toBe("crm_closed");
    expect(motivoConocido("otro")).toBeNull();
    expect(urlSegura("javascript:alert(1)")).toBeNull();
    expect(urlSegura("http://x/y")).toBe("http://x/y");
  });
});
