import { createPortal } from "react-dom";
import { AlertTriangle, CheckCircle2, X } from "lucide-react";
import { NOMBRE_RESULTADO, pasoDe } from "./comun";

/* ── Flujo de campaña: piezas compartidas (2026-12-03) ───────────────────────
   Aviso, ventana, chips y los estilos propios del flujo (prefijo `fc-`; van
   en un <style> local para no tocar styles.css). */

const ESTILOS = `
.fc-embudo { display: grid; grid-template-columns: var(--fc-cols, minmax(0,1fr) auto minmax(0,1fr) auto minmax(0,1fr) auto minmax(0,1fr)); gap: 6px; align-items: stretch; margin-bottom: 12px; }
.fc-paso { --fc-color: var(--primary-dark); --fc-bg: var(--primary-light); text-align: left; border: 1px solid var(--border); border-radius: var(--radius-lg); background: var(--surface); padding: 10px 12px; cursor: pointer; font-family: inherit; color: var(--text); min-width: 0; display: flex; flex-direction: column; gap: 3px; transition: border-color .15s, background .15s, box-shadow .15s; }
.fc-paso:hover { border-color: var(--fc-color); }
.fc-paso.activo { border-color: var(--fc-color); background: var(--fc-bg); box-shadow: inset 0 0 0 1px var(--fc-color); }
.fc-paso-titulo { display: flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 700; color: var(--fc-color); text-transform: uppercase; letter-spacing: .4px; min-width: 0; }
.fc-paso-n { font-size: 24px; font-weight: 800; line-height: 1.1; font-variant-numeric: tabular-nums; }
.fc-paso-n small { font-size: 12px; font-weight: 600; color: var(--text-soft); margin-left: 5px; }
.fc-paso-sub { font-size: 11.5px; color: var(--text-soft); line-height: 1.4; overflow-wrap: anywhere; }
.fc-flecha { display: flex; align-items: center; justify-content: center; color: var(--text-muted); }
@media (max-width: 900px) {
  .fc-embudo { grid-template-columns: minmax(0,1fr); }
  .fc-flecha { transform: rotate(90deg); }
}
.fc-chip { display: inline-flex; align-items: center; gap: 4px; padding: 2px 8px; border-radius: 999px; font-size: 11.5px; font-weight: 700; white-space: nowrap; }
.fc-mini { display: inline-flex; align-items: center; gap: 4px; flex-wrap: wrap; font-size: 12px; font-variant-numeric: tabular-nums; }
.fc-mini > span { display: inline-flex; align-items: center; gap: 3px; padding: 2px 7px; border-radius: 999px; font-weight: 700; }
.fc-acciones { display: flex; gap: 4px; flex-wrap: wrap; align-items: center; }
.fc-btn { display: inline-flex; align-items: center; gap: 4px; height: 26px; padding: 0 8px; border-radius: 7px; border: 1px solid var(--border); background: var(--surface); color: var(--text); font-family: inherit; font-size: 11.5px; font-weight: 700; cursor: pointer; text-decoration: none; white-space: nowrap; }
.fc-btn:hover:not(:disabled) { border-color: var(--border-strong); background: var(--neutral-bg); }
.fc-btn:disabled { opacity: .5; cursor: default; }
.fc-btn.fc-icono { width: 26px; padding: 0; justify-content: center; }
.fc-btn.fc-wsp { background: #16a34a; border-color: #16a34a; color: #fff; }
.fc-btn.fc-wsp:hover:not(:disabled) { background: #15803d; border-color: #15803d; }
.fc-btn.fc-fuerte { background: var(--primary); border-color: var(--primary); color: #fff; }
.fc-btn.fc-fuerte:hover:not(:disabled) { background: var(--primary-dark); border-color: var(--primary-dark); }
.fc-enlace { color: var(--primary-dark); text-decoration: none; }
.fc-enlace:hover { text-decoration: underline; }
.fc-historial { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.fc-historial li { display: grid; grid-template-columns: 112px minmax(0,1fr); gap: 2px 10px; font-size: 12.5px; line-height: 1.45; }
.fc-historial time { color: var(--text-muted); font-variant-numeric: tabular-nums; white-space: nowrap; }
@media (max-width: 560px) { .fc-historial li { grid-template-columns: minmax(0,1fr); } }
.fc-pildoras { display: flex; gap: 8px; flex-wrap: wrap; }
.fc-pildora { display: inline-flex; flex-direction: column; gap: 1px; padding: 7px 12px; border-radius: 10px; border: 1px solid var(--border); background: var(--surface); font-family: inherit; text-align: left; cursor: pointer; flex: 1 1 180px; min-width: 0; color: var(--text); }
.fc-pildora b { font-size: 13px; }
.fc-pildora span { font-size: 11.5px; color: var(--text-soft); }
.fc-pildora.activo { border-color: var(--fc-color); background: var(--fc-bg); box-shadow: inset 0 0 0 1px var(--fc-color); }
.fc-wsp-panel { border: 1px solid #bbf7d0; background: linear-gradient(90deg, #f0fdf4, var(--surface) 60%); border-radius: var(--radius-lg); padding: 8px 12px; margin-bottom: 12px; display: flex; flex-direction: column; gap: 4px; font-size: 12.5px; }
.fc-wsp-panel.fc-wsp-off { flex-direction: row; gap: 8px; align-items: flex-start; border-color: var(--border); background: var(--surface); color: var(--text-soft); line-height: 1.5; }
.fc-wsp-fila { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; min-width: 0; }
.fc-wsp-titulo { display: inline-flex; align-items: center; gap: 6px; font-weight: 800; color: #15803d; white-space: nowrap; }
.fc-wsp-dato { display: inline-flex; align-items: center; gap: 5px; color: var(--text-soft); white-space: nowrap; font-variant-numeric: tabular-nums; }
.fc-punto { display: inline-block; width: 8px; height: 8px; border-radius: 50%; }
.fc-wsp-espera { font-size: 11.5px; color: #b45309; overflow-wrap: anywhere; }
.fc-respuesta { font-size: 12.5px; background: var(--surface); border: 1px solid var(--border); border-radius: 10px 10px 2px 10px; padding: 7px 10px; white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.5; }
.fc-chip.fc-ejecutivo { background: #ede9fe; color: #5b21b6; max-width: 100%; overflow: hidden; text-overflow: ellipsis; }
.fc-pestanas { display: inline-flex; border: 1px solid var(--border); border-radius: 9px; overflow: hidden; background: var(--surface); margin-bottom: 12px; }
.fc-pestanas button { display: inline-flex; align-items: center; gap: 6px; height: 32px; padding: 0 14px; border: none; background: none; font-family: inherit; font-size: 12.5px; font-weight: 700; color: var(--text-soft); cursor: pointer; }
.fc-pestanas button + button { border-left: 1px solid var(--border); }
.fc-pestanas button.activo { background: var(--primary-light); color: var(--primary-dark); }
.fc-fin { display: flex; gap: 8px 14px; flex-wrap: wrap; align-items: center; justify-content: space-between; border: 1px solid #c4b5fd; background: linear-gradient(90deg, #f5f3ff, var(--surface) 70%); border-radius: var(--radius-lg); padding: 9px 12px; margin-bottom: 12px; font-size: 12.5px; line-height: 1.5; }
.fc-fin b { color: #5b21b6; }
.fc-res { display: grid; grid-template-columns: minmax(0, 1.7fr) minmax(0, 1fr); gap: 12px; align-items: start; margin-bottom: 12px; }
@media (max-width: 1020px) { .fc-res { grid-template-columns: minmax(0, 1fr); } }
.fc-res-caja { border: 1px solid var(--border); border-radius: var(--radius-lg); background: var(--surface); padding: 12px 14px; min-width: 0; }
.fc-res-titulo { font-size: 12px; font-weight: 800; text-transform: uppercase; letter-spacing: .4px; color: var(--text-soft); margin-bottom: 8px; display: flex; align-items: center; gap: 6px; }
.fc-res-etapa { display: grid; grid-template-columns: minmax(0, 168px) minmax(0, 1fr) 132px; gap: 10px; align-items: center; padding: 3px 0; font-size: 12.5px; }
.fc-res-etapa > span:first-child { font-weight: 600; overflow-wrap: anywhere; line-height: 1.3; }
.fc-res-pista { display: flex; justify-content: center; min-width: 0; }
.fc-res-barra { height: 30px; min-width: 46px; border-radius: 7px; background: var(--fc-color); color: #fff; display: flex; align-items: center; justify-content: center; font-weight: 800; font-size: 14px; font-variant-numeric: tabular-nums; transition: width .3s; }
.fc-res-barra.vacia { background: var(--neutral-bg); color: var(--text-muted); }
.fc-res-pct { text-align: right; font-size: 11.5px; color: var(--text-soft); font-variant-numeric: tabular-nums; line-height: 1.3; }
.fc-res-pct b { display: block; font-size: 13px; color: var(--text); }
@media (max-width: 560px) { .fc-res-etapa { grid-template-columns: minmax(0, 1fr) 132px; } .fc-res-pista { grid-column: 1 / -1; order: 3; } }
.fc-res-lista { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 5px; font-size: 12.5px; }
.fc-res-lista li { display: flex; justify-content: space-between; gap: 10px; align-items: baseline; }
.fc-res-lista li b { font-variant-numeric: tabular-nums; }
.fc-res-lista + .fc-res-titulo { margin-top: 12px; }
`;

export function EstilosFlujo() {
  return <style>{ESTILOS}</style>;
}

export function Aviso({ tipo = "alerta", children }) {
  const c = tipo === "error" ? { color: "#991b1b", bg: "#fef2f2", borde: "#fecaca", icono: "#dc2626" } : tipo === "ok" ? { color: "#14532d", bg: "#f0fdf4", borde: "#bbf7d0", icono: "#16a34a" } : { color: "#78350f", bg: "#fffbeb", borde: "#fde68a", icono: "#d97706" };
  const Icono = tipo === "ok" ? CheckCircle2 : AlertTriangle;
  return (
    <div role={tipo === "error" ? "alert" : "status"} style={{ display: "flex", gap: 9, fontSize: 12.5, color: c.color, background: c.bg, border: `1px solid ${c.borde}`, borderRadius: 10, padding: "8px 12px", lineHeight: 1.5 }}>
      <Icono size={15} style={{ flexShrink: 0, marginTop: 2, color: c.icono }} />
      <div style={{ minWidth: 0, overflowWrap: "anywhere" }}>{children}</div>
    </div>
  );
}

/* Ventana flotante: título, cuerpo con scroll y pie con los botones. */
export function Ventana({ titulo, Icono, ancho = 560, onCerrar, bloqueada = false, pie, children }) {
  return createPortal(
    <div
      onMouseDown={(e) => { if (e.target === e.currentTarget && !bloqueada) onCerrar?.(); }}
      style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,.55)", zIndex: 10900, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}
    >
      <div className="fc-ventana" role="dialog" aria-modal="true" aria-label={titulo} style={{ width: ancho, maxWidth: "100%", maxHeight: "94vh", display: "flex", flexDirection: "column", background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius-lg)", boxShadow: "var(--shadow-lg)" }}>
        <div style={{ padding: "12px 18px", borderBottom: "1px solid var(--border)", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
          <strong style={{ fontSize: 15, display: "inline-flex", alignItems: "center", gap: 8, minWidth: 0 }}>
            {Icono ? <Icono size={17} style={{ color: "var(--primary)", flexShrink: 0 }} /> : null}
            <span style={{ overflowWrap: "anywhere" }}>{titulo}</span>
          </strong>
          <button type="button" onClick={onCerrar} disabled={bloqueada} className="btn btn-ghost" style={{ padding: 6 }} aria-label="Cerrar"><X size={18} /></button>
        </div>
        <div style={{ padding: "14px 18px", display: "flex", flexDirection: "column", gap: 12, overflowY: "auto", minHeight: 0 }}>{children}</div>
        {pie ? <div style={{ padding: "12px 18px", borderTop: "1px solid var(--border)", display: "flex", justifyContent: "flex-end", gap: 8, flexWrap: "wrap" }}>{pie}</div> : null}
      </div>
    </div>,
    document.body,
  );
}

export function ChipPaso({ paso }) {
  const p = pasoDe(paso);
  return <span className="fc-chip" style={{ background: p.bg, color: p.color }}>{p.nombre}</span>;
}

/* Cómo quedó un contacto que ya no está en curso. */
export function ChipEstado({ contacto }) {
  if (contacto.estado === "respondio") return <span className="fc-chip" style={{ background: "#dcfce7", color: "#15803d" }}>Respondió</span>;
  if (contacto.estado === "cerrado") return <span className="fc-chip" style={{ background: "#f1f5f9", color: "#475569" }} title="Cerrado sin respuesta">{NOMBRE_RESULTADO[contacto.resultado] || "Cerrado"}</span>;
  return null;
}
