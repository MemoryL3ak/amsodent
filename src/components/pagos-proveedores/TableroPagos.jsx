import { useState } from "react";
import { CalendarClock, CheckCircle2, Flame, Hand, MessageSquare, Paperclip, RotateCcw } from "lucide-react";
import {
  COLUMNAS_PAGOS,
  RESULTADOS_PAGO,
  TEXTO_ARRASTRE,
  accionArrastre,
  clp,
  fechaCorta,
  haceCuanto,
  ordenarAbiertas,
  ordenarResueltas,
  persona,
  semaforoVencimiento,
  textoDocumento,
} from "./pagosComun";

/* ── Tablero de Pagos a proveedores (2026-12-03) ─────────────────────────────
   Las tres columnas que pidió Ariel: «Solicitudes / Pendientes», «En gestión»
   y «Resueltas», cada una con su contador, su monto total y sus tarjetas.

   Clic en una tarjeta = abrir la solicitud (datos + timeline). Quien gestiona
   los pagos puede además ARRASTRAR la tarjeta: Pendientes → En gestión la
   toma; hacia Resueltas abre la ventana para registrar el pago o rechazarla;
   Resueltas → En gestión abre la ventana para reabrirla. Los botones de cada
   tarjeta hacen lo mismo sin arrastrar.

   (2026-12-22) Resueltas tiene su propio scroll: no alarga el tablero, y queda
   fija a la vista mientras se recorren las otras dos columnas (así también se
   le puede soltar una tarjeta desde abajo). Va mostrando de a 30 al bajar. Las
   columnas se apilan bajo 900 px de ancho. */

const RESUELTAS_POR_TANDA = 30;

const ESTILOS = `
  .pp-tablero { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; align-items: stretch; }
  @media (max-width: 900px) { .pp-tablero { grid-template-columns: minmax(0, 1fr); } }
  .pp-columna { position: relative; display: flex; flex-direction: column; min-width: 0; min-height: 200px; background: rgba(100, 116, 139, .09); border: 1px solid var(--border); border-radius: var(--radius-lg); transition: background .15s, opacity .15s; }
  @media (max-width: 900px) { .pp-columna { min-height: 0; } }
  .pp-columna.pp-columna-resuelta { position: sticky; top: 12px; align-self: start; max-height: max(420px, calc(100vh - 24px)); }
  .pp-columna-resuelta .pp-columna-cuerpo { min-height: 0; overflow-y: auto; scrollbar-gutter: stable; scrollbar-width: thin; }
  .pp-columna-resuelta .pp-tarjeta { flex-shrink: 0; }
  @media (max-width: 900px) { .pp-columna.pp-columna-resuelta { position: relative; top: 0; align-self: stretch; max-height: 75vh; } }
  .pp-columna.pp-acepta { outline: 2px dashed var(--primary); outline-offset: -2px; }
  .pp-columna.pp-sobre { background: var(--primary-light); }
  .pp-columna.pp-no-acepta { opacity: .5; }
  .pp-columna-cabecera { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 4px 8px; padding: 10px 12px; border-bottom: 1px solid var(--border); border-top: 3px solid var(--border); border-radius: var(--radius-lg) var(--radius-lg) 0 0; background: var(--surface); }
  .pp-columna-titulo { display: inline-flex; align-items: center; gap: 8px; min-width: 0; font-size: 13px; font-weight: 700; color: var(--text); }
  .pp-contador { display: inline-block; min-width: 22px; text-align: center; font-size: 11.5px; font-weight: 700; border-radius: 999px; padding: 1px 7px; }
  .pp-columna-monto { font-size: 12.5px; font-weight: 700; color: var(--text-soft); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .pp-columna-cuerpo { display: flex; flex-direction: column; gap: 10px; padding: 10px; flex: 1; min-width: 0; }
  .pp-columna-vacia { font-size: 12.5px; color: var(--text-muted); text-align: center; padding: 22px 8px; }
  .pp-suelta { position: absolute; left: 50%; top: 52px; transform: translateX(-50%); z-index: 2; pointer-events: none; white-space: nowrap; font-size: 12px; font-weight: 700; color: #fff; background: var(--primary); border-radius: 999px; padding: 4px 12px; box-shadow: var(--shadow); }
  .pp-tarjeta { display: flex; flex-direction: column; gap: 6px; min-width: 0; text-align: left; background: var(--surface); border: 1px solid var(--border); border-radius: 10px; padding: 10px 12px; cursor: pointer; box-shadow: var(--shadow-sm); transition: border-color .15s, box-shadow .15s, opacity .15s; }
  .pp-tarjeta:hover { border-color: var(--primary); box-shadow: var(--shadow); }
  .pp-tarjeta:focus-visible { outline: 2px solid var(--primary); outline-offset: 1px; }
  .pp-tarjeta[draggable="true"] { cursor: grab; }
  .pp-tarjeta[draggable="true"]:active { cursor: grabbing; }
  .pp-tarjeta.pp-urgente { border-left: 3px solid #dc2626; }
  .pp-tarjeta.pp-arrastrando { opacity: .45; }
  .pp-tarjeta-fila { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 4px 8px; min-width: 0; }
  .pp-tarjeta-proveedor { font-size: 13.5px; font-weight: 700; color: var(--text); overflow-wrap: anywhere; line-height: 1.25; }
  .pp-tarjeta-concepto { font-size: 12.5px; color: var(--text-soft); line-height: 1.35; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; }
  .pp-tarjeta-monto { font-size: 17px; font-weight: 700; color: var(--text); font-variant-numeric: tabular-nums; letter-spacing: -.3px; white-space: nowrap; }
  .pp-tarjeta-menor { font-size: 11.5px; color: var(--text-muted); overflow-wrap: anywhere; min-width: 0; }
  .pp-chip { display: inline-flex; align-items: center; gap: 4px; max-width: 100%; font-size: 11.5px; font-weight: 700; border-radius: 999px; padding: 2px 9px; }
  .pp-tarjeta-acciones { display: flex; flex-wrap: wrap; gap: 6px; padding-top: 2px; }
`;

function Chip({ texto, color, bg, icono: Icono, title }) {
  return (
    <span className="pp-chip" title={title} style={{ color, background: bg }}>
      {Icono && <Icono size={12} style={{ flexShrink: 0 }} />}
      <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>{texto}</span>
    </span>
  );
}

function Tarjeta({ p, esGestor, hoy, ahora, ocupado, arrastrando, onAbrir, onTomar, alArrastrar, alSoltar }) {
  const semaforo = semaforoVencimiento(p, hoy);
  const resultado = p.estado === "resuelta" ? RESULTADOS_PAGO[p.resultado] : null;
  const documento = textoDocumento(p);
  const ultima = p.ultima_actividad;
  const movida = ultima?.created_at || p.updated_at || p.created_at;
  const boton = (e, hacer) => { e.stopPropagation(); hacer(); };

  return (
    <div
      className={`pp-tarjeta${p.prioridad === "urgente" && p.estado !== "resuelta" ? " pp-urgente" : ""}${arrastrando ? " pp-arrastrando" : ""}`}
      role="button"
      tabIndex={0}
      draggable={esGestor && !ocupado}
      onDragStart={(e) => alArrastrar(e, p)}
      onDragEnd={alSoltar}
      onClick={() => onAbrir(p.id)}
      onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); onAbrir(p.id); } }}
      title={esGestor ? "Clic para ver la solicitud; arrástrala para cambiarla de columna" : "Ver la solicitud y su timeline"}
    >
      <div className="pp-tarjeta-fila">
        <span className="pp-tarjeta-menor" style={{ fontWeight: 700 }}>N° {p.id}</span>
        <span style={{ display: "inline-flex", gap: 4, flexWrap: "wrap", justifyContent: "flex-end" }}>
          {p.prioridad === "urgente" && p.estado !== "resuelta" && <Chip texto="Urgente" color="#b91c1c" bg="#fee2e2" icono={Flame} />}
          {resultado && <Chip texto={resultado.nombre} color={resultado.color} bg={resultado.bg} />}
        </span>
      </div>
      <div className="pp-tarjeta-proveedor">{p.proveedor_nombre || "—"}</div>
      <div className="pp-tarjeta-concepto">{p.concepto}</div>
      <div className="pp-tarjeta-fila">
        <span className="pp-tarjeta-monto">{clp(p.monto)}</span>
        {documento && <span className="pp-tarjeta-menor">{documento}</span>}
      </div>
      {resultado && p.resultado === "pagada" && p.fecha_pago && (
        <div className="pp-tarjeta-menor" style={{ color: "#15803d", fontWeight: 600 }}>Pagada el {fechaCorta(p.fecha_pago)}{p.medio_pago_nombre ? ` · ${p.medio_pago_nombre}` : ""}</div>
      )}
      {!resultado && semaforo && (
        <div><Chip texto={semaforo.texto} color={semaforo.color} bg={semaforo.bg} icono={CalendarClock} /></div>
      )}
      <div className="pp-tarjeta-menor">
        Solicitó {persona(p.solicitada_por_nombre, p.solicitada_por)}
        {p.responsable_email ? <> · Responsable: <strong style={{ color: "var(--text-soft)" }}>{persona(p.responsable_nombre, p.responsable_email)}</strong></> : p.estado === "pendiente" ? " · sin responsable" : ""}
      </div>
      <div className="pp-tarjeta-fila pp-tarjeta-menor">
        <span style={{ display: "inline-flex", gap: 10, alignItems: "center" }}>
          <span style={{ display: "inline-flex", gap: 3, alignItems: "center" }} title={`${p.n_actividades} actividad${p.n_actividades === 1 ? "" : "es"} en el timeline`}><MessageSquare size={12} /> {p.n_actividades}</span>
          {p.n_adjuntos > 0 && <span style={{ display: "inline-flex", gap: 3, alignItems: "center" }} title={`${p.n_adjuntos} archivo${p.n_adjuntos === 1 ? "" : "s"} adjunto${p.n_adjuntos === 1 ? "" : "s"}`}><Paperclip size={12} /> {p.n_adjuntos}</span>}
        </span>
        <span title={ultima ? `Última actividad: ${ultima.tipo_nombre}${ultima.usuario_nombre ? ` · ${ultima.usuario_nombre}` : ""}` : undefined}>{haceCuanto(movida, ahora)}</span>
      </div>
      {esGestor && (
        <div className="pp-tarjeta-acciones">
          {p.estado === "pendiente" && (
            <button type="button" className="btn btn-primary btn-sm" disabled={ocupado} onClick={(e) => boton(e, () => onTomar(p))} style={{ display: "inline-flex", alignItems: "center", gap: 5 }} title="Pasa a «En gestión» a tu nombre">
              <Hand size={13} /> {ocupado ? "Tomando…" : "Tomar"}
            </button>
          )}
          {p.estado !== "resuelta" && (
            <button type="button" className="btn btn-secondary btn-sm" disabled={ocupado} onClick={(e) => boton(e, () => onAbrir(p.id, "pagar"))} style={{ display: "inline-flex", alignItems: "center", gap: 5 }} title="Registrar el pago o rechazar la solicitud">
              <CheckCircle2 size={13} /> Resolver
            </button>
          )}
          {p.estado === "resuelta" && (
            <button type="button" className="btn btn-secondary btn-sm" disabled={ocupado} onClick={(e) => boton(e, () => onAbrir(p.id, "reabrir"))} style={{ display: "inline-flex", alignItems: "center", gap: 5 }} title="Vuelve a «En gestión»">
              <RotateCcw size={13} /> Reabrir
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export default function TableroPagos({ pagos, esGestor, hoy, ahora, ocupadoId, cargando, onAbrir, onTomar }) {
  const [arrastre, setArrastre] = useState(null); // { id, estado } de la tarjeta en el aire
  const [sobre, setSobre] = useState(null); // columna bajo el cursor
  const [limiteResueltas, setLimiteResueltas] = useState(RESUELTAS_POR_TANDA);

  /* Cerca del final de Resueltas se muestra la tanda siguiente. */
  function alBajar(e) {
    const c = e.currentTarget;
    if (c.scrollHeight - c.scrollTop - c.clientHeight > 300) return;
    const total = pagos.filter((p) => p.estado === "resuelta").length;
    setLimiteResueltas((n) => (n < total ? n + RESUELTAS_POR_TANDA : n));
  }

  function alArrastrar(e, p) {
    // Solo quien gestiona los pagos mueve tarjetas (arrastrar un texto seleccionado también dispara dragstart).
    if (!esGestor || ocupadoId === p.id) return;
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", String(p.id));
    // Diferido: Chrome cancela el arrastre si la página cambia dentro de dragstart.
    setTimeout(() => setArrastre({ id: p.id, estado: p.estado }), 0);
  }
  function alSoltar() {
    setArrastre(null);
    setSobre(null);
  }

  function soltarEn(e, columna) {
    e.preventDefault();
    const a = arrastre;
    alSoltar();
    if (!a || !esGestor) return;
    const accion = accionArrastre(a.estado, columna);
    const pago = pagos.find((x) => x.id === a.id);
    if (!accion || !pago) return;
    if (accion === "tomar") onTomar(pago);
    else onAbrir(pago.id, accion === "resolver" ? "pagar" : "reabrir");
  }

  return (
    <div className="pp-tablero">
      <style>{ESTILOS}</style>
      {COLUMNAS_PAGOS.map((col) => {
        const propias = pagos.filter((p) => p.estado === col.clave);
        const ordenadas = col.clave === "resuelta" ? ordenarResueltas(propias) : ordenarAbiertas(propias);
        const visibles = col.clave === "resuelta" ? ordenadas.slice(0, limiteResueltas) : ordenadas;
        const monto = propias.reduce((s, p) => s + (Number(p.monto) || 0), 0);
        const accion = arrastre ? accionArrastre(arrastre.estado, col.clave) : null;
        const propia = arrastre?.estado === col.clave;
        const clase = `pp-columna pp-columna-${col.clave}${accion ? " pp-acepta" : ""}${accion && sobre === col.clave ? " pp-sobre" : ""}${arrastre && !accion && !propia ? " pp-no-acepta" : ""}`;
        return (
          <section
            key={col.clave}
            className={clase}
            aria-label={col.titulo}
            onDragOver={(e) => {
              if (!accion) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = "move";
              if (sobre !== col.clave) setSobre(col.clave);
            }}
            onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setSobre((s) => (s === col.clave ? null : s)); }}
            onDrop={(e) => soltarEn(e, col.clave)}
          >
            <header className="pp-columna-cabecera" style={{ borderTopColor: col.color }}>
              <span className="pp-columna-titulo">
                {col.titulo}
                <span className="pp-contador" style={{ color: col.color, background: col.bg }}>{propias.length}</span>
              </span>
              <span className="pp-columna-monto" title={`Monto total de la columna${col.clave === "resuelta" ? " (pagadas y rechazadas)" : ""}`}>{clp(monto)}</span>
            </header>
            <div className="pp-columna-cuerpo" onScroll={col.clave === "resuelta" ? alBajar : undefined}>
              {visibles.length === 0 && <div className="pp-columna-vacia">{cargando ? "Cargando…" : col.vacia}</div>}
              {visibles.map((p) => (
                <Tarjeta
                  key={p.id}
                  p={p}
                  esGestor={esGestor}
                  hoy={hoy}
                  ahora={ahora}
                  ocupado={ocupadoId === p.id}
                  arrastrando={arrastre?.id === p.id}
                  onAbrir={onAbrir}
                  onTomar={onTomar}
                  alArrastrar={alArrastrar}
                  alSoltar={alSoltar}
                />
              ))}
              {col.clave === "resuelta" && ordenadas.length > visibles.length && (
                <button type="button" className="btn btn-secondary btn-sm pp-ver-mas" onClick={() => setLimiteResueltas((n) => n + RESUELTAS_POR_TANDA)} style={{ alignSelf: "center" }}>
                  Ver más ({ordenadas.length - visibles.length} restante{ordenadas.length - visibles.length === 1 ? "" : "s"})
                </button>
              )}
            </div>
            {accion && <span className="pp-suelta">{TEXTO_ARRASTRE[accion]}</span>}
          </section>
        );
      })}
    </div>
  );
}
