import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Banknote, CalendarClock, CheckCircle2, Download, FilePlus2, Flame, Hand, MessageSquare, RotateCcw, Trash2, X, XCircle } from "lucide-react";
import ConfirmModal from "../ConfirmModal";
import { api } from "../../lib/api";
import DropdownSelect from "../ui/DropdownSelect";
import AdjuntarArchivo from "./AdjuntarArchivo";
import { RESULTADOS_PAGO, chipEstado, clp, diaLocal, esAbierta, fechaCorta, fechaHora, persona, semaforoVencimiento, textoDocumento } from "./pagosComun";
import CampoFecha from "../ui/CampoFecha";

/* ── Ventana de una solicitud de pago a proveedor (2026-12-03) ───────────────
   A la izquierda los datos del pago; a la derecha el TIMELINE de actividades
   (creación, comentarios, toma, pago, rechazo, reapertura; cada una con quién,
   cuándo y su archivo para descargar) y, debajo, las acciones:
     · quien gestiona los pagos: Tomar, Registrar pago (fecha, medio, N° de
       comprobante, archivo y comentario), Rechazar (motivo) y Reabrir;
     · cualquiera que vea la solicitud: comentar, con adjunto opcional.
   `accionInicial` («pagar» o «reabrir») abre ese formulario de entrada: así
   llega quien arrastró la tarjeta en el tablero. El servidor vuelve a validar
   todo (pagos-proveedores.service.ts). */

const ACTIVIDAD = {
  creada: { icono: FilePlus2, color: "#1d4ed8", bg: "#dbeafe" },
  comentario: { icono: MessageSquare, color: "#475569", bg: "#e2e8f0" },
  tomada: { icono: Hand, color: "#b45309", bg: "#fef3c7" },
  pago: { icono: CheckCircle2, color: "#15803d", bg: "#dcfce7" },
  rechazo: { icono: XCircle, color: "#b91c1c", bg: "#fee2e2" },
  reapertura: { icono: RotateCcw, color: "#7c3aed", bg: "#ede9fe" },
};

const titulo = { fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".4px", color: "var(--text-muted)", marginBottom: 8 };
const etiqueta = { fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".4px", color: "var(--text-muted)", display: "block", marginBottom: 4 };
const bloque = { background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 10, padding: "12px 14px", minWidth: 0 };
const areaTexto = { width: "100%", height: "auto", minHeight: 56, padding: "8px 10px", resize: "vertical" };
const conIcono = { display: "inline-flex", alignItems: "center", gap: 6 };

const dato = (nombre, valor) => (
  <div style={{ display: "flex", gap: 8, fontSize: 12.5, padding: "3px 0" }}>
    <span style={{ color: "var(--text-muted)", flex: "0 0 96px" }}>{nombre}</span>
    <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>{valor}</span>
  </div>
);

/* (2026-12-10) Cada actividad tiene su botón para eliminarla (con confirmación):
   quien gestiona los pagos, cualquiera; el resto, sus propios comentarios. */
function Timeline({ actividades, onDescargar, bajando, puedeEliminar, onEliminar, ocupado }) {
  if (!actividades.length) return <div style={{ fontSize: 12.5, color: "var(--text-muted)" }}>Todavía no hay actividades.</div>;
  return (
    <ol className="pp-timeline" style={{ listStyle: "none", margin: 0, padding: 0 }}>
      {actividades.map((a, i) => {
        const t = ACTIVIDAD[a.tipo] || ACTIVIDAD.comentario;
        const Icono = t.icono;
        const ultima = i === actividades.length - 1;
        return (
          <li key={a.id} className="pp-timeline-item" style={{ display: "flex", gap: 10, minWidth: 0 }}>
            {/* Punto con su icono y la línea vertical hasta la actividad siguiente */}
            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", flexShrink: 0 }}>
              <span style={{ width: 26, height: 26, borderRadius: "50%", background: t.bg, color: t.color, display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                <Icono size={14} />
              </span>
              {!ultima && <span style={{ flex: 1, width: 2, minHeight: 10, background: "var(--border)", margin: "3px 0" }} />}
            </div>
            <div style={{ flex: 1, minWidth: 0, paddingBottom: ultima ? 0 : 12, fontSize: 12.5 }}>
              <div style={{ display: "flex", gap: "2px 8px", flexWrap: "wrap", alignItems: "baseline" }}>
                <strong style={{ color: a.tipo === "comentario" ? "var(--text)" : t.color }}>{a.tipo_nombre}</strong>
                <span style={{ fontSize: 11.5, color: "var(--text-muted)" }}>{persona(a.usuario_nombre, a.usuario_email)} · {fechaHora(a.created_at)}</span>
                {puedeEliminar?.(a) && (
                  <button
                    type="button"
                    className="pp-eliminar-actividad"
                    onClick={() => onEliminar?.(a)}
                    disabled={!!ocupado}
                    title="Eliminar esta actividad del timeline"
                    aria-label="Eliminar esta actividad"
                    style={{ ...conIcono, marginLeft: "auto", border: "none", background: "transparent", color: "#b91c1c", cursor: ocupado ? "default" : "pointer", padding: 3, borderRadius: 6, opacity: ocupado ? 0.5 : 0.75 }}
                  >
                    <Trash2 size={13} />
                  </button>
                )}
              </div>
              {a.detalle && <div style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", color: "var(--text-soft)", marginTop: 2 }}>{a.detalle}</div>}
              {(a.archivos || []).map((nombre, n) => (
                <button
                  key={n}
                  type="button"
                  className="pp-descargar"
                  onClick={() => onDescargar(a, n)}
                  disabled={bajando === `${a.id}-${n}`}
                  title="Descargar el archivo adjunto"
                  style={{ ...conIcono, display: "flex", gap: 5, marginTop: 3, border: "none", background: "transparent", color: "var(--primary-dark)", fontWeight: 700, fontSize: 12, cursor: "pointer", padding: "2px 0", fontFamily: "inherit", maxWidth: "100%", textAlign: "left" }}
                >
                  <Download size={12} style={{ flexShrink: 0 }} />
                  <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>{bajando === `${a.id}-${n}` ? "Abriendo…" : `Descargar ${nombre}`}</span>
                </button>
              ))}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export default function DetallePago({ id, contexto, accionInicial = null, hoy, onCerrar, onCambio, onEliminada }) {
  const [detalle, setDetalle] = useState(null);
  const [errorCarga, setErrorCarga] = useState("");
  const [ocupado, setOcupado] = useState("");
  const [aviso, setAviso] = useState(null); // { tipo: "ok" | "error", texto }
  const [panel, setPanel] = useState(accionInicial); // null | "pagar" | "rechazar" | "reabrir"
  const [fechaPago, setFechaPago] = useState(() => diaLocal(Date.now()));
  const [medio, setMedio] = useState("transferencia");
  const [comprobante, setComprobante] = useState("");
  const [comentarioPago, setComentarioPago] = useState("");
  const [archivoPago, setArchivoPago] = useState(null);
  const [motivo, setMotivo] = useState("");
  const [comentario, setComentario] = useState("");
  const [archivoComentario, setArchivoComentario] = useState(null);
  const [bajando, setBajando] = useState(null);
  const [porEliminar, setPorEliminar] = useState(null); // actividad a eliminar (confirmación)
  const [borrarSolicitud, setBorrarSolicitud] = useState(false); // eliminar la solicitud completa (confirmación)

  useEffect(() => {
    let vivo = true;
    api
      .get(`/pagos-proveedores/${id}`)
      .then((r) => vivo && setDetalle(r))
      .catch((e) => vivo && setErrorCarga(e?.message || "No se pudo cargar la solicitud de pago."));
    return () => { vivo = false; };
  }, [id]);

  const cerrar = () => { if (!ocupado) onCerrar?.(); };

  const error = (texto) => setAviso(texto ? { tipo: "error", texto } : null);

  async function ejecutar(clave, pedido, mensaje) {
    if (ocupado) return false;
    setOcupado(clave);
    setAviso(null);
    try {
      const r = await pedido();
      if (r?.pago) {
        setDetalle(r);
        onCambio?.(r.pago);
      }
      if (mensaje) setAviso({ tipo: "ok", texto: mensaje });
      return true;
    } catch (e) {
      error(e?.message || "No se pudo completar la acción.");
      return false;
    } finally {
      setOcupado("");
    }
  }

  async function descargar(a, n) {
    if (bajando) return;
    setBajando(`${a.id}-${n}`);
    try {
      const r = await api.get(`/pagos-proveedores/actividades/${a.id}/archivo?n=${n}`);
      if (r?.url) window.open(r.url, "_blank", "noopener");
    } catch (e) {
      error(e?.message || "No se pudo abrir el archivo.");
    } finally {
      setBajando(null);
    }
  }

  const p = detalle?.pago || null;
  const esGestor = !!contexto?.es_gestor;
  const abierta = p ? esAbierta(p.estado) : false;
  // El formulario pedido solo se muestra si calza con el estado actual (pudo cambiar mientras tanto).
  const panelVisible = !p || !esGestor ? null : (panel === "pagar" || panel === "rechazar") && abierta ? panel : panel === "reabrir" && !abierta ? panel : null;
  const abrirPanel = (cual) => { setPanel(panel === cual ? null : cual); setMotivo(""); setAviso(null); };

  async function tomar() {
    await ejecutar("tomar", () => api.post(`/pagos-proveedores/${p.id}/tomar`, {}), "Tomaste la solicitud: pasó a «En gestión».");
  }
  async function registrarPago() {
    if (!fechaPago) return error("Indica la fecha en que se hizo el pago.");
    if (fechaPago > diaLocal(Date.now())) return error("La fecha del pago no puede ser futura.");
    const fd = new FormData();
    fd.append("fecha_pago", fechaPago);
    fd.append("medio_pago", medio);
    fd.append("comprobante_numero", comprobante.trim());
    fd.append("comentario", comentarioPago.trim());
    if (archivoPago) fd.append("comprobante", archivoPago);
    const ok = await ejecutar("pagar", () => api.postForm(`/pagos-proveedores/${p.id}/pagar`, fd), "Pago registrado: la solicitud quedó «Pagada».");
    if (ok) { setPanel(null); setComprobante(""); setComentarioPago(""); setArchivoPago(null); }
    return ok;
  }
  async function rechazar() {
    if (motivo.trim().length < 3) return error("Escribe el motivo del rechazo.");
    const ok = await ejecutar("rechazar", () => api.post(`/pagos-proveedores/${p.id}/rechazar`, { motivo: motivo.trim() }), "Solicitud rechazada.");
    if (ok) { setPanel(null); setMotivo(""); }
    return ok;
  }
  async function reabrir() {
    const ok = await ejecutar("reabrir", () => api.post(`/pagos-proveedores/${p.id}/reabrir`, { motivo: motivo.trim() }), "Solicitud reabierta: volvió a «En gestión».");
    if (ok) { setPanel(null); setMotivo(""); }
    return ok;
  }
  async function comentar() {
    const texto = comentario.trim();
    if (texto.length < 2 && !archivoComentario) return;
    const fd = new FormData();
    fd.append("detalle", texto);
    if (archivoComentario) fd.append("archivo", archivoComentario);
    const ok = await ejecutar("comentario", () => api.postForm(`/pagos-proveedores/${p.id}/comentario`, fd));
    if (ok) { setComentario(""); setArchivoComentario(null); }
  }

  // (2026-12-10) Eliminar una actividad: el servidor vuelve a revisar el permiso.
  const yo = String(contexto?.usuario_email || "").toLowerCase();
  const puedeEliminar = (a) => esGestor || (a.tipo === "comentario" && !!yo && String(a.usuario_email || "").toLowerCase() === yo);
  async function eliminarActividad() {
    const a = porEliminar;
    if (!a) return;
    setPorEliminar(null);
    await ejecutar("eliminar", () => api.delete(`/pagos-proveedores/actividades/${a.id}`), "Actividad eliminada del timeline.");
  }
  // (2026-12-10) Eliminar la solicitud COMPLETA: gestores cualquiera; quien la pidió, la suya mientras siga pendiente.
  const puedeEliminarSolicitud = !!p && (esGestor || (p.estado === "pendiente" && !!yo && String(p.solicitada_por || "").toLowerCase() === yo));
  async function eliminarSolicitud() {
    setBorrarSolicitud(false);
    if (!p || ocupado) return;
    setOcupado("borrar");
    setAviso(null);
    try {
      await api.delete(`/pagos-proveedores/${p.id}`);
      onEliminada?.(p);
    } catch (e) {
      error(e?.message || "No se pudo eliminar la solicitud.");
      setOcupado("");
    }
  }
  const mensajeEliminar = (a) => {
    if (!a) return "";
    const que = a.tipo === "comentario" ? "este comentario" : `la actividad «${a.tipo_nombre}»`;
    const texto = a.detalle ? ` («${String(a.detalle).slice(0, 120)}${String(a.detalle).length > 120 ? "…" : ""}»)` : "";
    const nombres = a.archivos || [];
    const archivo = nombres.length > 1 ? ` También se borran sus ${nombres.length} archivos adjuntos (${nombres.join(", ")}).` : nombres.length ? ` También se borra su archivo adjunto (${nombres[0]}).` : "";
    const estado = a.tipo === "comentario" ? "" : " Solo sale del timeline: el estado de la solicitud no cambia.";
    return `¿Eliminar ${que}${texto} de ${persona(a.usuario_nombre, a.usuario_email)}?${archivo}${estado} No se puede deshacer.`;
  };

  const chip = p ? chipEstado(p) : null;
  const semaforo = p ? semaforoVencimiento(p, hoy) : null;
  const resultado = p?.estado === "resuelta" ? RESULTADOS_PAGO[p.resultado] : null;
  const documento = p ? textoDocumento(p) : "";
  const gestores = (contexto?.gestores || []).map((g) => persona(g.nombre, g.email)).join(" y ");

  return createPortal(
    <div
      onMouseDown={(e) => { if (e.target === e.currentTarget) cerrar(); }}
      style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,.55)", zIndex: 11000, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}
    >
      <div className="pp-ventana-detalle" role="dialog" aria-modal="true" aria-label={`Solicitud de pago N° ${id}`} style={{ width: 1020, maxWidth: "100%", maxHeight: "94vh", display: "flex", flexDirection: "column", background: "var(--bg)", border: "1px solid var(--border)", borderRadius: "var(--radius-lg)", boxShadow: "var(--shadow-lg)" }}>
        <div style={{ padding: "12px 18px", borderBottom: "1px solid var(--border)", background: "var(--surface)", borderRadius: "var(--radius-lg) var(--radius-lg) 0 0", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: "6px 10px", flexWrap: "wrap", minWidth: 0 }}>
            <strong style={{ fontSize: 15, ...conIcono, gap: 8 }}><Banknote size={18} style={{ color: "var(--primary)" }} /> Solicitud de pago N° {id}</strong>
            {chip && <span style={{ fontSize: 11.5, fontWeight: 700, color: chip.color, background: chip.bg, borderRadius: 999, padding: "2px 9px", whiteSpace: "nowrap" }}>{chip.texto}</span>}
            {p?.prioridad === "urgente" && abierta && <span style={{ ...conIcono, gap: 4, fontSize: 11.5, fontWeight: 700, color: "#b91c1c", background: "#fee2e2", borderRadius: 999, padding: "2px 9px" }}><Flame size={12} /> Urgente</span>}
          </span>
          <button type="button" onClick={cerrar} disabled={!!ocupado} className="btn btn-ghost" style={{ padding: 6, flexShrink: 0 }} aria-label="Cerrar"><X size={18} /></button>
        </div>

        <div style={{ padding: "14px 18px", overflowY: "auto", minHeight: 0 }}>
          {errorCarga && <div style={{ fontSize: 13, color: "#dc2626", fontWeight: 600, padding: "18px 0" }}>{errorCarga}</div>}
          {!errorCarga && !p && <div style={{ fontSize: 13, color: "var(--text-muted)", padding: "18px 0" }}>Cargando la solicitud…</div>}
          {p && (
            <div style={{ display: "flex", gap: 14, flexWrap: "wrap", alignItems: "flex-start" }}>
              {/* Datos del pago */}
              <div className="pp-datos-pago" style={{ ...bloque, flex: "1 1 300px" }}>
                <div style={titulo}>Datos del pago</div>
                <div style={{ fontSize: 15, fontWeight: 700, overflowWrap: "anywhere" }}>{p.proveedor_nombre}</div>
                {p.proveedor_rut && <div style={{ fontSize: 12, color: "var(--text-muted)" }}>RUT {p.proveedor_rut}</div>}
                <div style={{ fontSize: 26, fontWeight: 700, letterSpacing: "-.5px", fontVariantNumeric: "tabular-nums", margin: "8px 0 2px" }}>{clp(p.monto)}</div>
                <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginBottom: 8 }}>Total a pagar, con impuestos</div>
                <div style={{ fontSize: 13, whiteSpace: "pre-wrap", overflowWrap: "anywhere", marginBottom: 8 }}>{p.concepto}</div>
                {documento && dato("Documento", documento)}
                {p.orden_compra_id && dato("Orden de compra", p.orden_compra_numero ? `OC N° ${p.orden_compra_numero}` : `OC #${p.orden_compra_id}`)}
                {dato("Vencimiento", semaforo ? (
                  <span style={{ ...conIcono, gap: 4, fontSize: 11.5, fontWeight: 700, color: semaforo.color, background: semaforo.bg, borderRadius: 999, padding: "2px 9px" }}><CalendarClock size={12} /> {semaforo.texto}</span>
                ) : "Sin fecha de vencimiento")}
                {dato("Prioridad", p.prioridad === "urgente" ? "Urgente" : "Normal")}
                {dato("Solicitó", <>{persona(p.solicitada_por_nombre, p.solicitada_por)} <span style={{ color: "var(--text-muted)" }}>· {fechaHora(p.created_at)}</span></>)}
                {dato("Responsable", p.responsable_email ? <>{persona(p.responsable_nombre, p.responsable_email)}{p.tomada_at ? <span style={{ color: "var(--text-muted)" }}> · desde el {fechaHora(p.tomada_at)}</span> : null}</> : <span style={{ color: "#b45309", fontWeight: 600 }}>Nadie la ha tomado</span>)}
                {resultado && (
                  <div className="pp-resultado" style={{ marginTop: 10, fontSize: 12.5, background: resultado.fondo, border: `1px solid ${resultado.borde}`, color: resultado.color, borderRadius: 8, padding: "8px 10px", overflowWrap: "anywhere" }}>
                    <strong>{p.resultado === "pagada" ? `Pagada el ${fechaCorta(p.fecha_pago)}` : "Rechazada"}</strong>
                    {p.resultado === "pagada" && (
                      <div>{p.medio_pago_nombre || "—"}{p.comprobante_numero ? ` · comprobante N° ${p.comprobante_numero}` : ""}</div>
                    )}
                    {p.resolucion && <div style={{ whiteSpace: "pre-wrap", marginTop: 2 }}>{p.resultado === "rechazada" ? "Motivo: " : ""}{p.resolucion}</div>}
                    <div style={{ fontSize: 11.5, opacity: 0.85, marginTop: 3 }}>{fechaHora(p.resuelta_at)} · {persona(p.resuelta_por_nombre, p.resuelta_por)}</div>
                  </div>
                )}
              </div>

              {/* Timeline y acciones */}
              <div style={{ flex: "1.5 1 400px", minWidth: 0, display: "flex", flexDirection: "column", gap: 12 }}>
                <div style={bloque}>
                  <div style={titulo}>Timeline de actividades</div>
                  <Timeline actividades={detalle.actividades || []} onDescargar={descargar} bajando={bajando} puedeEliminar={puedeEliminar} onEliminar={setPorEliminar} ocupado={ocupado} />
                </div>

                <div className="pp-acciones-pago" style={bloque}>
                  <div style={titulo}>Acciones</div>
                  {esGestor ? (
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
                      {p.estado === "pendiente" && (
                        <button type="button" className="btn btn-primary btn-sm pp-btn-tomar" disabled={!!ocupado} onClick={tomar} style={conIcono} title="Pasa a «En gestión» a tu nombre">
                          <Hand size={14} /> {ocupado === "tomar" ? "Tomando…" : "Tomar"}
                        </button>
                      )}
                      {abierta && (
                        <>
                          <button type="button" className="btn btn-secondary btn-sm pp-btn-pagar" disabled={!!ocupado} onClick={() => abrirPanel("pagar")} style={{ ...conIcono, color: "#15803d", outline: panelVisible === "pagar" ? "2px solid #86efac" : "none" }}>
                            <CheckCircle2 size={14} /> Registrar pago
                          </button>
                          <button type="button" className="btn btn-secondary btn-sm pp-btn-rechazar" disabled={!!ocupado} onClick={() => abrirPanel("rechazar")} style={{ ...conIcono, color: "#b91c1c", outline: panelVisible === "rechazar" ? "2px solid #fca5a5" : "none" }}>
                            <XCircle size={14} /> Rechazar
                          </button>
                        </>
                      )}
                      {!abierta && (
                        <button type="button" className="btn btn-secondary btn-sm pp-btn-reabrir" disabled={!!ocupado} onClick={() => abrirPanel("reabrir")} style={{ ...conIcono, outline: panelVisible === "reabrir" ? "2px solid #c4b5fd" : "none" }} title="Vuelve a «En gestión»">
                          <RotateCcw size={14} /> Reabrir
                        </button>
                      )}
                    </div>
                  ) : (
                    <div style={{ fontSize: 12.5, color: "var(--text-soft)", marginBottom: 10 }}>
                      {abierta ? `${gestores || "Finanzas"} gestiona${(contexto?.gestores || []).length > 1 ? "n" : ""} esta solicitud: te llegará un aviso con cada cambio.` : "Esta solicitud ya está resuelta. Si falta algo, deja un comentario."}
                    </div>
                  )}

                  {panelVisible === "pagar" && (
                    <div className="pp-panel-pagar" style={{ border: "1px solid #bbf7d0", background: "#f0fdf4", borderRadius: 10, padding: "10px 12px", marginBottom: 10, display: "flex", flexDirection: "column", gap: 10 }}>
                      <strong style={{ fontSize: 12.5 }}>Registrar el pago: la solicitud queda «Pagada»</strong>
                      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                        <div style={{ flex: "1 1 140px", minWidth: 0 }}>
                          <span style={etiqueta}>Fecha del pago *</span>
                          <CampoFecha type="date" className="input" value={fechaPago} max={hoy} onChange={(e) => setFechaPago(e.target.value)} disabled={!!ocupado} />
                        </div>
                        <div style={{ flex: "1 1 150px", minWidth: 0 }}>
                          <span style={etiqueta}>Medio de pago *</span>
                          <DropdownSelect value={medio} onChange={setMedio} disabled={!!ocupado} minWidth={180} style={{ width: "100%" }} options={(contexto?.medios_pago || []).map((m) => ({ value: m.clave, label: m.nombre }))} />
                        </div>
                        <div style={{ flex: "1 1 140px", minWidth: 0 }}>
                          <span style={etiqueta}>N° de comprobante</span>
                          <input className="input" value={comprobante} onChange={(e) => setComprobante(e.target.value.slice(0, 60))} disabled={!!ocupado} placeholder="Opcional" />
                        </div>
                      </div>
                      <div>
                        <span style={etiqueta}>Comentario</span>
                        <textarea className="input" value={comentarioPago} onChange={(e) => setComentarioPago(e.target.value.slice(0, 1500))} disabled={!!ocupado} rows={2} placeholder="Opcional" style={areaTexto} />
                      </div>
                      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "space-between", alignItems: "center" }}>
                        <AdjuntarArchivo archivo={archivoPago} onCambiar={setArchivoPago} onError={error} disabled={!!ocupado} etiqueta="Adjuntar comprobante" compacto />
                        <span style={{ display: "inline-flex", gap: 8, flexWrap: "wrap", marginLeft: "auto" }}>
                          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setPanel(null)} disabled={!!ocupado}>Cancelar</button>
                          <button type="button" className="btn btn-primary btn-sm pp-btn-confirmar-pago" onClick={registrarPago} disabled={!!ocupado || !fechaPago || !medio}>{ocupado === "pagar" ? "Guardando…" : "Marcar pagada"}</button>
                        </span>
                      </div>
                    </div>
                  )}

                  {panelVisible === "rechazar" && (
                    <div className="pp-panel-rechazar" style={{ border: "1px solid #fecaca", background: "#fef2f2", borderRadius: 10, padding: "10px 12px", marginBottom: 10, display: "flex", flexDirection: "column", gap: 8 }}>
                      <strong style={{ fontSize: 12.5 }}>Rechazar la solicitud</strong>
                      <textarea className="input" autoFocus value={motivo} onChange={(e) => setMotivo(e.target.value.slice(0, 1500))} disabled={!!ocupado} rows={2} placeholder="Motivo del rechazo (lo lee quien la solicitó)" style={areaTexto} />
                      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "flex-end" }}>
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => setPanel(null)} disabled={!!ocupado}>Cancelar</button>
                        <button type="button" className="btn btn-primary btn-sm pp-btn-confirmar-rechazo" onClick={rechazar} disabled={!!ocupado || motivo.trim().length < 3}>{ocupado === "rechazar" ? "Guardando…" : "Marcar rechazada"}</button>
                      </div>
                    </div>
                  )}

                  {panelVisible === "reabrir" && (
                    <div className="pp-panel-reabrir" style={{ border: "1px solid #ddd6fe", background: "#f5f3ff", borderRadius: 10, padding: "10px 12px", marginBottom: 10, display: "flex", flexDirection: "column", gap: 8 }}>
                      <strong style={{ fontSize: 12.5 }}>Reabrir: vuelve a «En gestión»</strong>
                      <span style={{ fontSize: 12, color: "var(--text-soft)" }}>
                        Se quita el resultado ({p.resultado === "pagada" ? "el pago registrado" : "el rechazo"}) de la ficha; lo anterior sigue en el timeline.
                      </span>
                      <textarea className="input" value={motivo} onChange={(e) => setMotivo(e.target.value.slice(0, 1500))} disabled={!!ocupado} rows={2} placeholder="Motivo (opcional)" style={areaTexto} />
                      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "flex-end" }}>
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => setPanel(null)} disabled={!!ocupado}>Cancelar</button>
                        <button type="button" className="btn btn-primary btn-sm pp-btn-confirmar-reabrir" onClick={reabrir} disabled={!!ocupado}>{ocupado === "reabrir" ? "Reabriendo…" : "Reabrir solicitud"}</button>
                      </div>
                    </div>
                  )}

                  {/* Comentario con adjunto opcional */}
                  <div className="pp-comentar" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    <textarea className="input pp-campo-comentario" value={comentario} onChange={(e) => setComentario(e.target.value.slice(0, 1500))} disabled={!!ocupado} rows={2} placeholder="Agregar un comentario al timeline…" style={areaTexto} />
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "space-between", alignItems: "center" }}>
                      <AdjuntarArchivo archivo={archivoComentario} onCambiar={setArchivoComentario} onError={error} disabled={!!ocupado} compacto />
                      <button type="button" className="btn btn-secondary btn-sm pp-btn-comentar" onClick={comentar} disabled={!!ocupado || (comentario.trim().length < 2 && !archivoComentario)} style={{ marginLeft: "auto" }}>{ocupado === "comentario" ? "Guardando…" : "Comentar"}</button>
                    </div>
                  </div>

                  {aviso && (
                    <div role="status" style={{ marginTop: 10, fontSize: 12.5, fontWeight: 600, color: aviso.tipo === "error" ? "#dc2626" : "#15803d" }}>{aviso.texto}</div>
                  )}

                  {puedeEliminarSolicitud && (
                    <div style={{ marginTop: 12, paddingTop: 10, borderTop: "1px dashed var(--border)", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                      <span style={{ fontSize: 12, color: "var(--text-muted)", flex: "1 1 220px", minWidth: 0 }}>Elimina la solicitud completa: sus datos, todo el timeline y los archivos adjuntos.</span>
                      <button type="button" className="btn btn-secondary btn-sm pp-btn-eliminar-solicitud" disabled={!!ocupado} onClick={() => setBorrarSolicitud(true)} style={{ ...conIcono, color: "#b91c1c" }}>
                        <Trash2 size={14} /> {ocupado === "borrar" ? "Eliminando…" : "Eliminar solicitud"}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
      <ConfirmModal
        open={!!porEliminar}
        title="Eliminar actividad"
        message={mensajeEliminar(porEliminar)}
        confirmText="Eliminar"
        confirmTone="danger"
        onConfirm={eliminarActividad}
        onCancel={() => setPorEliminar(null)}
      />
      <ConfirmModal
        open={borrarSolicitud}
        title={`Eliminar la solicitud de pago N° ${id}`}
        message={p ? `¿Eliminar la solicitud de pago a ${p.proveedor_nombre || "este proveedor"} por ${clp(p.monto)}? Se borran sus datos, todo el timeline (${(detalle?.actividades || []).length} actividad${(detalle?.actividades || []).length === 1 ? "" : "es"}) y los archivos adjuntos. No se puede deshacer.` : ""}
        confirmText="Eliminar solicitud"
        confirmTone="danger"
        onConfirm={eliminarSolicitud}
        onCancel={() => setBorrarSolicitud(false)}
      />
    </div>,
    document.body,
  );
}
