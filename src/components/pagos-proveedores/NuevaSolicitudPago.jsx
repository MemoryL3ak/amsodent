import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Banknote, PencilLine, Search, X } from "lucide-react";
import { api } from "../../lib/api";
import DropdownSelect from "../ui/DropdownSelect";
import AdjuntarVarios from "./AdjuntarVarios";
import { RESPALDOS_MAX, clp, conMiles, fechaCorta, persona, sinTildes, soloDigitos } from "./pagosComun";
import CampoFecha from "../ui/CampoFecha";

/* ── Ventana «Nueva solicitud de pago» (2026-12-03) ──────────────────────────
   Se elige el proveedor del catálogo (con buscador) o se escribe uno que no
   está («Otro»), el concepto, el monto total en pesos, el documento que lo
   respalda, la fecha límite de pago y la prioridad. Si el proveedor es del
   catálogo y tiene órdenes de compra emitidas, se puede enlazar una. Los
   respaldos (PDF, imagen o Excel) son opcionales: hasta 10 (2026-12-22).

   La solicitud nace «Pendiente» y les llega el aviso a quienes gestionan los
   pagos. El servidor vuelve a validar todo (pagos-proveedores.service.ts). */

const etiqueta = { fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".4px", color: "var(--text-muted)", display: "block", marginBottom: 4 };
const MAX_RESULTADOS = 40;

export default function NuevaSolicitudPago({ contexto, onCerrar, onCreada }) {
  const [q, setQ] = useState("");
  const [proveedor, setProveedor] = useState(null); // null | { id, razon_social, rut } | { otro: true }
  const [otroNombre, setOtroNombre] = useState("");
  const [otroRut, setOtroRut] = useState("");
  const [concepto, setConcepto] = useState("");
  const [monto, setMonto] = useState(""); // solo dígitos
  const [docTipo, setDocTipo] = useState("");
  const [docNumero, setDocNumero] = useState("");
  const [vencimiento, setVencimiento] = useState("");
  const [prioridad, setPrioridad] = useState("normal");
  const [ocs, setOcs] = useState({ proveedorId: null, lista: [] });
  const [ocId, setOcId] = useState("");
  const [archivos, setArchivos] = useState([]);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState("");

  const catalogo = useMemo(() => contexto?.proveedores || [], [contexto]);
  const texto = sinTildes(q.trim());
  const coincidencias = useMemo(() => {
    if (!texto) return catalogo;
    const rut = texto.replace(/[^0-9k]/g, "");
    return catalogo.filter((p) => sinTildes(p.razon_social).includes(texto) || (rut.length >= 3 && String(p.rut || "").toLowerCase().replace(/[^0-9k]/g, "").includes(rut)));
  }, [catalogo, texto]);

  // Órdenes de compra emitidas al proveedor elegido (solo si es del catálogo).
  const proveedorId = proveedor?.id || null;
  useEffect(() => {
    if (!proveedorId) return undefined;
    let vivo = true;
    api
      .get(`/pagos-proveedores/ordenes-compra?proveedor_id=${proveedorId}`)
      .then((r) => vivo && setOcs({ proveedorId, lista: Array.isArray(r) ? r : [] }))
      .catch(() => vivo && setOcs({ proveedorId, lista: [] }));
    return () => { vivo = false; };
  }, [proveedorId]);
  const ocsDelProveedor = proveedorId && ocs.proveedorId === proveedorId ? ocs.lista : [];

  function elegirProveedor(p) {
    setProveedor(p);
    setQ("");
    setOcId("");
    setError("");
  }
  function elegirOc(id) {
    setOcId(id);
    const oc = ocsDelProveedor.find((o) => String(o.id) === String(id));
    // Si todavía no se escribió el monto, se propone el total de la orden.
    if (oc && !monto && oc.total > 0) setMonto(String(Math.round(oc.total)));
  }

  const esOtro = proveedor?.otro === true;
  const proveedorListo = esOtro ? otroNombre.trim().length >= 2 : !!proveedorId;
  const faltaTipo = !!docNumero.trim() && !docTipo;
  const completo = proveedorListo && concepto.trim().length >= 3 && Number(monto) > 0 && !faltaTipo && !enviando;
  const falta = !proveedorListo ? "Falta el proveedor" : concepto.trim().length < 3 ? "Falta el concepto" : !(Number(monto) > 0) ? "Falta el monto" : faltaTipo ? "Falta el tipo de documento" : "";
  const gestores = (contexto?.gestores || []).map((g) => persona(g.nombre, g.email)).join(" y ");

  async function guardar() {
    if (!completo) return;
    setEnviando(true);
    setError("");
    try {
      const fd = new FormData();
      if (esOtro) {
        fd.append("proveedor_nombre", otroNombre.trim());
        fd.append("proveedor_rut", otroRut.trim());
      } else {
        fd.append("proveedor_id", String(proveedorId));
      }
      fd.append("concepto", concepto.trim());
      fd.append("monto", monto);
      fd.append("documento_tipo", docTipo);
      fd.append("documento_numero", docNumero.trim());
      fd.append("fecha_vencimiento", vencimiento);
      fd.append("prioridad", prioridad);
      if (ocId && !esOtro) fd.append("orden_compra_id", String(ocId));
      archivos.forEach((f) => fd.append("respaldo", f));
      const r = await api.postForm("/pagos-proveedores", fd);
      onCreada?.(r || null);
    } catch (e) {
      setError(e?.message || "No se pudo registrar la solicitud de pago.");
      setEnviando(false);
    }
  }

  return createPortal(
    <div
      onMouseDown={(e) => { if (e.target === e.currentTarget && !enviando) onCerrar?.(); }}
      style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,.55)", zIndex: 11000, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}
    >
      <div className="pp-ventana-nueva" role="dialog" aria-modal="true" aria-label="Nueva solicitud de pago" style={{ width: 720, maxWidth: "100%", maxHeight: "94vh", display: "flex", flexDirection: "column", background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius-lg)", boxShadow: "var(--shadow-lg)" }}>
        <div style={{ padding: "12px 18px", borderBottom: "1px solid var(--border)", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
          <strong style={{ fontSize: 15, display: "inline-flex", alignItems: "center", gap: 8 }}><Banknote size={18} style={{ color: "var(--primary)" }} /> Nueva solicitud de pago</strong>
          <button type="button" onClick={onCerrar} disabled={enviando} className="btn btn-ghost" style={{ padding: 6 }} aria-label="Cerrar"><X size={18} /></button>
        </div>

        <div style={{ padding: "14px 18px", display: "flex", flexDirection: "column", gap: 14, overflowY: "auto", minHeight: 0 }}>
          {/* Proveedor */}
          <div>
            <span style={etiqueta}>Proveedor *</span>
            {proveedorId && (
              <div className="pp-proveedor-elegido" style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", border: "1px solid var(--border)", borderRadius: 10, padding: "8px 12px", background: "var(--bg)" }}>
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ display: "block", fontWeight: 700, overflowWrap: "anywhere" }}>{proveedor.razon_social}</span>
                  {proveedor.rut && <span style={{ display: "block", fontSize: 12, color: "var(--text-muted)" }}>RUT {proveedor.rut}</span>}
                </span>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => elegirProveedor(null)} disabled={enviando}>Cambiar</button>
              </div>
            )}
            {esOtro && (
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end" }}>
                <div style={{ flex: "2 1 220px", minWidth: 0 }}>
                  <input className="input pp-otro-nombre" autoFocus value={otroNombre} onChange={(e) => setOtroNombre(e.target.value.slice(0, 160))} disabled={enviando} placeholder="Nombre o razón social del proveedor" />
                </div>
                <div style={{ flex: "1 1 130px", minWidth: 0 }}>
                  <input className="input" value={otroRut} onChange={(e) => setOtroRut(e.target.value.slice(0, 20))} disabled={enviando} placeholder="RUT (opcional)" />
                </div>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => elegirProveedor(null)} disabled={enviando} style={{ height: 36 }}>Elegir del catálogo</button>
              </div>
            )}
            {!proveedor && (
              <div>
                <div style={{ position: "relative" }}>
                  <Search size={14} style={{ position: "absolute", left: 10, top: 11, color: "var(--text-muted)", pointerEvents: "none" }} />
                  <input className="input pp-buscador-proveedor" autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar en el catálogo por nombre o RUT…" style={{ paddingLeft: 30 }} />
                </div>
                <div className="pp-lista-proveedores" style={{ marginTop: 4, border: "1px solid var(--border)", borderRadius: 10, maxHeight: 190, overflowY: "auto", padding: 4, background: "var(--surface)" }}>
                  {coincidencias.slice(0, MAX_RESULTADOS).map((p) => (
                    <button key={p.id} type="button" onClick={() => elegirProveedor(p)} className="pp-opcion-proveedor" style={{ display: "block", width: "100%", textAlign: "left", padding: "6px 10px", border: "none", borderRadius: 6, background: "transparent", cursor: "pointer", fontSize: 13, color: "var(--text)", fontFamily: "inherit" }}>
                      <span style={{ fontWeight: 600, overflowWrap: "anywhere" }}>{p.razon_social}</span>
                      {p.rut && <span style={{ fontSize: 11.5, color: "var(--text-muted)" }}> · {p.rut}</span>}
                    </button>
                  ))}
                  {coincidencias.length > MAX_RESULTADOS && <div style={{ padding: "6px 10px", fontSize: 12, color: "var(--text-muted)" }}>Hay {coincidencias.length - MAX_RESULTADOS} más: escribe para acotar.</div>}
                  {coincidencias.length === 0 && <div style={{ padding: "8px 10px", fontSize: 12.5, color: "var(--text-muted)" }}>{catalogo.length ? `Ningún proveedor calza con «${q.trim()}».` : "El catálogo de proveedores está vacío."}</div>}
                </div>
                {/* Fuera de la lista: siempre a la vista, aunque el catálogo sea largo. */}
                <button type="button" onClick={() => { setOtroNombre(q.trim().slice(0, 160)); elegirProveedor({ otro: true }); }} className="pp-opcion-otro" style={{ display: "inline-flex", alignItems: "center", gap: 6, marginTop: 6, padding: "4px 2px", border: "none", background: "transparent", cursor: "pointer", fontSize: 13, fontWeight: 600, color: "var(--primary-dark)", fontFamily: "inherit" }}>
                  <PencilLine size={13} /> Otro: escribir el nombre{q.trim() ? ` («${q.trim().slice(0, 40)}»)` : ""}
                </button>
              </div>
            )}
          </div>

          {/* Concepto y monto */}
          <div>
            <span style={etiqueta}>Concepto *</span>
            <textarea className="input pp-campo-concepto" value={concepto} onChange={(e) => setConcepto(e.target.value.slice(0, 500))} disabled={enviando} rows={2} placeholder="Qué se paga: factura, servicio, anticipo…" style={{ width: "100%", height: "auto", minHeight: 58, padding: "8px 10px", resize: "vertical" }} />
          </div>
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
            <div style={{ flex: "1 1 170px", minWidth: 0 }}>
              <span style={etiqueta}>Monto a pagar * <span style={{ textTransform: "none", fontWeight: 500 }}>(total, con impuestos)</span></span>
              <div style={{ position: "relative" }}>
                <span style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", color: "var(--text-muted)", fontWeight: 700, pointerEvents: "none" }}>$</span>
                <input className="input pp-campo-monto" inputMode="numeric" value={conMiles(monto)} onChange={(e) => setMonto(soloDigitos(e.target.value).replace(/^0+/, "").slice(0, 10))} disabled={enviando} placeholder="0" style={{ paddingLeft: 22, fontWeight: 700, fontVariantNumeric: "tabular-nums" }} />
              </div>
            </div>
            <div style={{ flex: "1 1 160px", minWidth: 0 }}>
              <span style={etiqueta}>Fecha de vencimiento</span>
              <CampoFecha type="date" className="input" value={vencimiento} onChange={(e) => setVencimiento(e.target.value)} disabled={enviando} title="Fecha límite de pago" />
            </div>
            <div style={{ flex: "1 1 140px", minWidth: 0 }}>
              <span style={etiqueta}>Prioridad</span>
              <DropdownSelect value={prioridad} onChange={setPrioridad} disabled={enviando} minWidth={160} style={{ width: "100%" }} options={[{ value: "normal", label: "Normal" }, { value: "urgente", label: "Urgente", color: "#dc2626" }]} />
            </div>
          </div>

          {/* Documento y orden de compra */}
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
            <div style={{ flex: "1 1 180px", minWidth: 0 }}>
              <span style={etiqueta}>Tipo de documento</span>
              <DropdownSelect value={docTipo} onChange={setDocTipo} disabled={enviando} minWidth={200} style={{ width: "100%" }} options={[{ value: "", label: "Sin documento" }, ...(contexto?.tipos_documento || []).map((t) => ({ value: t.clave, label: t.nombre }))]} />
            </div>
            <div style={{ flex: "1 1 150px", minWidth: 0 }}>
              <span style={etiqueta}>N° del documento</span>
              <input className="input" value={docNumero} onChange={(e) => setDocNumero(e.target.value.slice(0, 40))} disabled={enviando} placeholder="Ej: 4521" />
            </div>
            {ocsDelProveedor.length > 0 && (
              <div style={{ flex: "1 1 200px", minWidth: 0 }}>
                <span style={etiqueta}>Orden de compra asociada</span>
                <DropdownSelect
                  value={ocId} onChange={elegirOc} disabled={enviando} minWidth={260} style={{ width: "100%" }}
                  options={[{ value: "", label: "Sin orden de compra" }, ...ocsDelProveedor.map((o) => ({ value: String(o.id), label: `OC N° ${o.numero}`, detalle: [fechaCorta(o.fecha_emision), o.total ? clp(o.total) : null].filter(Boolean).join(" · ") || undefined }))]}
                />
              </div>
            )}
          </div>

          {/* Respaldo */}
          <div>
            <span style={etiqueta}>Archivos de respaldo <span style={{ textTransform: "none", fontWeight: 500 }}>(opcional · hasta {RESPALDOS_MAX}: PDF, imagen o Excel, de 10 MB cada uno)</span></span>
            <AdjuntarVarios archivos={archivos} onCambiar={setArchivos} onError={setError} disabled={enviando} />
          </div>

          {error && <div role="alert" style={{ fontSize: 12.5, color: "#dc2626", fontWeight: 600 }}>{error}</div>}
        </div>

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap", padding: "11px 18px", borderTop: "1px solid var(--border)", background: "var(--bg)", borderRadius: "0 0 var(--radius-lg) var(--radius-lg)" }}>
          <span style={{ fontSize: 12, color: "var(--text-muted)", flex: "1 1 240px", minWidth: 0 }}>
            La solicitud queda «Pendiente» y {gestores ? `${gestores} recibe${(contexto?.gestores || []).length > 1 ? "n" : ""}` : "quienes gestionan los pagos reciben"} el aviso en su campana.
          </span>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <button type="button" className="btn btn-secondary" onClick={onCerrar} disabled={enviando}>Cancelar</button>
            <button type="button" className="btn btn-primary pp-btn-solicitar" onClick={guardar} disabled={!completo} title={completo ? "Registra la solicitud de pago" : falta || undefined}>
              {enviando ? "Registrando…" : "Solicitar pago"}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
