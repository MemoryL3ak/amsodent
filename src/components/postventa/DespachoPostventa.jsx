import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { CheckCircle2, PackagePlus, X } from "lucide-react";
import { api } from "../../lib/api";
import DropdownSelect from "../ui/DropdownSelect";
import { EMPRESAS_DESPACHO_PV, esInternoPv, fechaCorta, fechaHora, llevaSeguimientoPv } from "./postventaComun";

/* ── Despacho Post Venta desde la solicitud (2026-12-10) ─────────────────────
   Pedido de Ariel (punto 14): «Permitir agregar más de un despacho a una
   misma guía de despacho. Permitir agregar nota y agregar check "Post Venta".
   Adicionalmente este nuevo despacho se puede agregar mediante ticket post
   venta».

   Se elige una guía de despacho de la cotización de la solicitud y se
   escribe la nota (qué se envía o por qué). El despacho queda en «Por
   despachar» de Despachos y Choferes, marcado «Post Venta» y con el N° de
   la solicitud, hasta que se le asigna chofer. Abajo se ven los despachos
   ya pedidos desde esta solicitud y en qué van.

   (2026-12-10) Tipo de despacho (interno, Starken, Blue Express…) y N° de
   seguimiento: solo el interno pasa por choferes; a un externo sin N° se le
   puede agregar después desde la lista de abajo. */

const etiqueta = { fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".4px", color: "var(--text-muted)", display: "block", marginBottom: 4 };
const COLOR_ESTADO = { Enviado: "#15803d", "Falta N° de seguimiento": "#b45309", "Entrega inmediata": "#0d9488", "Por despachar": "#b45309", Asignado: "#1d4ed8", "En ruta": "#0d9488", Entregado: "#15803d", "No entregado": "#b91c1c", Cancelado: "#64748b", "Quitado del listado": "#64748b" };

export default function DespachoPostventa({ solicitud, onCerrar, onCreado }) {
  const [datos, setDatos] = useState(null);
  const [error, setError] = useState("");
  const [guia, setGuia] = useState("");
  const [nota, setNota] = useState("");
  const [empresa, setEmpresa] = useState("Despacho interno");
  const [seguimiento, setSeguimiento] = useState("");
  const [editSeg, setEditSeg] = useState({}); // { [despachoId]: texto } para agregar el N° después
  const [guardandoSeg, setGuardandoSeg] = useState(null);
  const [enviando, setEnviando] = useState(false);
  const [hecho, setHecho] = useState("");

  async function cargar() {
    try {
      const r = await api.get(`/despachos-postventa/${solicitud.id}`);
      setDatos(r);
      if (Array.isArray(r?.guias) && r.guias.length) {
        // Por omisión la guía afectada de la solicitud, o la última de la cotización.
        const afectada = r.guias.find((g) => g.documento_id === solicitud.documento_id);
        setGuia((g) => g || String((afectada || r.guias[r.guias.length - 1]).documento_id));
      }
    } catch (e) {
      setError(e?.message || "No se pudieron cargar las guías de la solicitud.");
    }
  }
  useEffect(() => { cargar(); }, [solicitud.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const listo = datos?.listo !== false;
  const guias = datos?.guias || [];
  const puedeEnviar = listo && datos?.abierta && !!guia && nota.trim().length >= 3 && !!empresa && !enviando;

  async function guardarSeguimiento(d) {
    const texto = String(editSeg[d.id] ?? "").trim();
    if (!texto) return;
    setGuardandoSeg(d.id);
    setError("");
    try {
      await api.put(`/despachos-postventa/${solicitud.id}/despachos/${d.id}`, { n_seguimiento: texto });
      setEditSeg((m) => { const n = { ...m }; delete n[d.id]; return n; });
      onCreado?.();
      await cargar();
    } catch (e) {
      setError(e?.message || "No se pudo guardar el N° de seguimiento.");
    } finally {
      setGuardandoSeg(null);
    }
  }

  async function enviar() {
    if (!puedeEnviar) return;
    setEnviando(true);
    setError("");
    try {
      const r = await api.post(`/despachos-postventa/${solicitud.id}`, { documento_id: Number(guia), nota: nota.trim(), empresa_despacho: empresa, n_seguimiento: llevaSeguimientoPv(empresa) ? seguimiento.trim() : "" });
      const g = guias.find((x) => String(x.documento_id) === String(guia));
      const numeroGuia = g?.numero_amso || g?.numero_guia || guia;
      setHecho(r?.interno === false
        ? `Despacho Post Venta de la guía ${numeroGuia} registrado por ${r.empresa_despacho}${r.n_seguimiento ? ` (N° de seguimiento ${r.n_seguimiento})` : ""}.`
        : `Despacho Post Venta pedido para la guía ${numeroGuia}. Quedó en «Por despachar» de Despachos y Choferes.`);
      setNota("");
      setSeguimiento("");
      onCreado?.();
      await cargar();
    } catch (e) {
      setError(e?.message || "No se pudo pedir el despacho.");
    } finally {
      setEnviando(false);
    }
  }

  return createPortal(
    <div
      onMouseDown={(e) => { if (e.target === e.currentTarget && !enviando) onCerrar?.(); }}
      style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,.55)", zIndex: 10900, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}
    >
      <div role="dialog" aria-modal="true" aria-label="Despacho Post Venta" style={{ width: 600, maxWidth: "100%", maxHeight: "94vh", display: "flex", flexDirection: "column", background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius-lg)", boxShadow: "var(--shadow-lg)" }}>
        <div style={{ padding: "12px 18px", borderBottom: "1px solid var(--border)", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
          <strong style={{ fontSize: 15, display: "inline-flex", alignItems: "center", gap: 8, minWidth: 0 }}>
            <PackagePlus size={17} style={{ color: "var(--primary)", flexShrink: 0 }} />
            <span style={{ overflowWrap: "anywhere" }}>Despacho Post Venta · solicitud N° {solicitud.id}</span>
          </strong>
          <button type="button" onClick={onCerrar} disabled={enviando} className="btn btn-ghost" style={{ padding: 6 }} aria-label="Cerrar"><X size={18} /></button>
        </div>

        <div style={{ padding: "14px 18px", display: "flex", flexDirection: "column", gap: 12, overflowY: "auto", minHeight: 0 }}>
          <div style={{ fontSize: 12.5, color: "var(--text-soft)" }}>
            Pide un despacho más sobre una guía ya emitida (re-envío, cambio, faltante…). Si es despacho interno, lo ve el equipo de despacho en «Por despachar», marcado «Post Venta», y le asigna chofer; si va por Starken, Blue Express u otro transporte, queda registrado con su N° de seguimiento.
          </div>

          {!datos && !error && <div style={{ fontSize: 12.5, color: "var(--text-muted)" }}>Cargando…</div>}
          {datos && !listo && <div style={{ fontSize: 12.5, color: "#b45309", fontWeight: 600 }}>{datos.mensaje}</div>}
          {datos && listo && !datos.abierta && <div style={{ fontSize: 12.5, color: "#b45309", fontWeight: 600 }}>La solicitud está cerrada: reábrela para pedir un despacho.</div>}
          {datos && listo && guias.length === 0 && (
            <div style={{ fontSize: 12.5, color: "#b45309" }}>
              {solicitud.licitacion_id ? "La cotización de esta solicitud todavía no tiene guías de despacho." : "La solicitud no tiene una cotización asociada: no hay guía sobre la cual despachar."}
            </div>
          )}

          {hecho && (
            <div style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: 13, color: "#14532d", background: "#f0fdf4", border: "1px solid #bbf7d0", borderRadius: 10, padding: "10px 12px" }}>
              <CheckCircle2 size={16} style={{ flexShrink: 0, marginTop: 1 }} /> {hecho}
            </div>
          )}

          {datos && listo && datos.abierta && guias.length > 0 && (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <div>
                <span style={etiqueta}>Guía de despacho</span>
                <DropdownSelect
                  value={guia}
                  onChange={setGuia}
                  disabled={enviando}
                  minWidth={300}
                  style={{ width: "100%" }}
                  placeholder="Elige la guía"
                  options={guias.map((g) => ({
                    value: String(g.documento_id),
                    label: `Guía N° ${g.numero_guia || "s/n"}${g.numero_amso ? ` · ${g.numero_amso}` : ""}`,
                    detalle: [g.fecha ? fechaCorta(g.fecha) : null, g.empresa_despacho || null, g.despachos ? `${g.despachos} despacho${g.despachos === 1 ? "" : "s"} con chofer` : null].filter(Boolean).join(" · ") || undefined,
                  }))}
                />
              </div>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                <div style={{ flex: "1 1 200px", minWidth: 0 }}>
                  <span style={etiqueta}>Tipo de despacho</span>
                  <DropdownSelect value={empresa} onChange={(v) => { setEmpresa(v); if (!llevaSeguimientoPv(v)) setSeguimiento(""); }} disabled={enviando} minWidth={300} style={{ width: "100%" }} options={EMPRESAS_DESPACHO_PV} />
                </div>
                {llevaSeguimientoPv(empresa) && (
                  <label style={{ flex: "1 1 200px", minWidth: 0 }}>
                    <span style={etiqueta}>N° de seguimiento (tracking)</span>
                    <input className="input campo-seguimiento-postventa" value={seguimiento} onChange={(e) => setSeguimiento(e.target.value.slice(0, 80))} disabled={enviando} placeholder="Si aún no lo tienes, se agrega después" style={{ width: "100%" }} />
                  </label>
                )}
              </div>
              <div>
                <span style={etiqueta}>Nota para el despacho</span>
                <textarea className="input" value={nota} onChange={(e) => setNota(e.target.value.slice(0, 1000))} disabled={enviando} rows={3} placeholder={esInternoPv(empresa) ? "Qué se envía y por qué (la ve el chofer y sale en la ruta)" : "Qué se envía y por qué"} style={{ width: "100%", height: "auto", minHeight: 70, padding: "8px 10px", resize: "vertical" }} />
              </div>
              <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 13, color: "var(--text-soft)" }} title="Todo despacho pedido desde Postventa va marcado así">
                <input type="checkbox" checked readOnly disabled /> Post Venta
              </label>
            </div>
          )}

          {datos?.despachos?.length > 0 && (
            <div>
              <span style={etiqueta}>Despachos pedidos desde esta solicitud</span>
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                {datos.despachos.map((d) => (
                  <div key={d.id} style={{ border: "1px solid var(--border)", borderRadius: 8, padding: "7px 10px", fontSize: 12.5, display: "flex", flexDirection: "column", gap: 2 }}>
                    <div style={{ display: "flex", gap: "2px 10px", flexWrap: "wrap", alignItems: "baseline" }}>
                      <strong>Guía N° {d.numero_guia || "s/n"}{d.numero_amso ? ` · ${d.numero_amso}` : ""}</strong>
                      <span style={{ fontWeight: 700, color: COLOR_ESTADO[d.estado] || "#475569" }}>{d.estado}</span>
                      <span style={{ color: "var(--text-soft)" }}>{d.empresa_despacho || "Despacho interno"}{d.n_seguimiento ? ` · N° ${d.n_seguimiento}` : ""}</span>
                      {d.chofer_nombre && <span style={{ color: "var(--text-muted)" }}>Chofer: {d.chofer_nombre}</span>}
                      <span style={{ fontSize: 11.5, color: "var(--text-muted)" }}>{fechaHora(d.created_at)}</span>
                    </div>
                    {d.nota && <div style={{ color: "var(--text-soft)", whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{d.nota}</div>}
                    {/* (2026-12-10) N° de seguimiento que llega después (transporte externo). */}
                    {d.interno === false && llevaSeguimientoPv(d.empresa_despacho) && (
                      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center", marginTop: 2 }}>
                        <input className="input" value={editSeg[d.id] ?? d.n_seguimiento ?? ""} onChange={(e) => setEditSeg((m) => ({ ...m, [d.id]: e.target.value.slice(0, 80) }))} disabled={guardandoSeg === d.id} placeholder="N° de seguimiento" style={{ flex: "1 1 160px", minWidth: 0, height: 30, fontSize: 12.5 }} />
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => guardarSeguimiento(d)} disabled={guardandoSeg === d.id || !String(editSeg[d.id] ?? "").trim() || String(editSeg[d.id] ?? "").trim() === (d.n_seguimiento || "")}>
                          {guardandoSeg === d.id ? "Guardando…" : d.n_seguimiento ? "Cambiar N°" : "Guardar N°"}
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
          {error && <div style={{ fontSize: 12.5, color: "#dc2626", fontWeight: 600 }}>{error}</div>}
        </div>

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, flexWrap: "wrap", padding: "11px 18px", borderTop: "1px solid var(--border)", background: "var(--bg)" }}>
          <button type="button" className="btn btn-secondary" onClick={onCerrar} disabled={enviando}>Cerrar</button>
          {datos && listo && datos.abierta && guias.length > 0 && (
            <button type="button" className="btn btn-primary" onClick={enviar} disabled={!puedeEnviar}>
              {enviando ? "Enviando…" : esInternoPv(empresa) ? "Pedir despacho" : "Registrar despacho"}
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
