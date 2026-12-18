import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { MessageSquareWarning, PackagePlus, Search, X } from "lucide-react";
import { api } from "../../lib/api";
import DropdownSelect from "../ui/DropdownSelect";
import ProductosAfectados from "./ProductosAfectados";
import ProductosEnQuiebre from "./ProductosEnQuiebre";
import { cargarQuiebresActivos } from "../../lib/quiebresStock";
import { ElegirAdjuntos, cuerpoConAdjuntos } from "./AdjuntosPostventa";
import { EMPRESAS_DESPACHO_PV, NOMBRE_DOCUMENTO, PRODUCTOS_MAX_PV, TIPOS_DOCUMENTO_AFECTABLE, esInternoPv, fechaCorta, llevaSeguimientoPv, quien, unirProductosPv } from "./postventaComun";

/* ── Ventana «Nueva solicitud de postventa» (2026-11-26) ─────────────────────
   Se elige el cliente (por nombre o RUT), opcionalmente la cotización afectada
   y, de ella, la factura o guía; luego la categoría, la descripción y los
   productos afectados. El vendedor responsable se propone solo (el de la
   cotización o, si no hay, el asignado al cliente); quien registra puede
   elegir otro (2026-12-11; antes solo un administrador). El servidor vuelve a
   validar todo (postventa.service.ts).

   (2026-12-03) `inicial` = { cliente: { rut, nombre, rut_formateado }, licitacion_id }
   abre la ventana con el cliente y la cotización ya elegidos: así se levanta
   un ticket desde Gestión de compras. El documento afectado también puede ser
   la orden de compra del cliente.

   (2026-12-10) Si el documento afectado es una guía de despacho, la casilla
   «Requiere despacho Post Venta» pide además un despacho más de esa guía
   (con su nota): se registra la solicitud y enseguida el despacho, igual que
   con el botón «Despacho Post Venta» del detalle (despachos-postventa).

   (2026-12-10) Archivos adjuntos (fotos, PDF, Excel…): hasta 5; con archivos
   el envío va en multipart (AdjuntosPostventa.jsx → cuerpoConAdjuntos).

   (2026-12-18) El campo «Categoría» se llama «Asunto». Con el asunto «Quiebre
   de stock» se abre, bajo el campo, la lista de productos que Compras tiene
   con quiebre declarado en Gestión de compras (ProductosEnQuiebre.jsx,
   selección múltiple): los marcados se guardan como productos afectados,
   junto a los que se marquen de la cotización o se agreguen a mano. */

const PRODUCTOS_MAX = PRODUCTOS_MAX_PV;

const clp = (n) => `$${Math.round(Number(n) || 0).toLocaleString("es-CL")}`;
const etiqueta = { fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".4px", color: "var(--text-muted)", display: "block", marginBottom: 4 };

/* Clientes por nombre o RUT, con un pequeño retardo. */
function useBuscarClientes(q) {
  const t = q.trim();
  const [res, setRes] = useState({ q: "", clientes: [] });
  useEffect(() => {
    if (t.length < 2) return undefined;
    let vivo = true;
    const timer = setTimeout(() => {
      api
        .get(`/postventa/clientes?q=${encodeURIComponent(t)}`)
        .then((r) => vivo && setRes({ q: t, clientes: Array.isArray(r) ? r : [] }))
        .catch(() => vivo && setRes({ q: t, clientes: [] }));
    }, 300);
    return () => { vivo = false; clearTimeout(timer); };
  }, [t]);
  const vigente = t.length >= 2 && res.q === t;
  return { clientes: vigente ? res.clientes : [], buscando: t.length >= 2 && !vigente };
}

export default function NuevaSolicitudPostventa({ contexto, onCerrar, onCreada, inicial = null }) {
  const [q, setQ] = useState("");
  const { clientes, buscando } = useBuscarClientes(q);
  const [cliente, setCliente] = useState(() => (inicial?.cliente?.rut ? { rut: inicial.cliente.rut, nombre: inicial.cliente.nombre || inicial.cliente.rut_formateado || inicial.cliente.rut, rut_formateado: inicial.cliente.rut_formateado || inicial.cliente.rut, vendedor_asignado: null } : null));
  const [cotizaciones, setCotizaciones] = useState(null); // null = cargando / sin cliente
  const [cartera, setCartera] = useState(null);
  const [licId, setLicId] = useState(() => (inicial?.cliente?.rut && inicial?.licitacion_id ? String(inicial.licitacion_id) : ""));
  const [cot, setCot] = useState(null); // { cotizacion, documentos, productos } de la cotización elegida
  const [doc, setDoc] = useState(""); // "" | id del documento | "manual"
  const [docTipo, setDocTipo] = useState("factura");
  const [docNumero, setDocNumero] = useState("");
  const [categoria, setCategoria] = useState("");
  const [descripcion, setDescripcion] = useState("");
  const [productos, setProductos] = useState([]);
  const [quiebres, setQuiebres] = useState(null); // null = aún no se piden / cargando
  const [enQuiebre, setEnQuiebre] = useState({}); // id del quiebre → cantidad (texto)
  const bloqueQuiebre = useRef(null);
  const [vendedor, setVendedor] = useState("");
  const [conDespacho, setConDespacho] = useState(false);
  const [notaDespacho, setNotaDespacho] = useState("");
  const [empresaDespacho, setEmpresaDespacho] = useState("Despacho interno");
  const [seguimiento, setSeguimiento] = useState("");
  const [archivos, setArchivos] = useState([]);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState("");

  // Cotizaciones del cliente elegido.
  useEffect(() => {
    if (!cliente) return undefined;
    let vivo = true;
    api
      .get(`/postventa/cotizaciones?rut=${encodeURIComponent(cliente.rut)}`)
      .then((r) => { if (vivo) { setCotizaciones(Array.isArray(r?.cotizaciones) ? r.cotizaciones : []); setCartera(r?.vendedor_cartera || null); } })
      .catch((e) => { if (vivo) { setCotizaciones([]); setError(e?.message || "No se pudieron cargar las cotizaciones del cliente."); } });
    return () => { vivo = false; };
  }, [cliente]);

  // Documentos y productos de la cotización elegida.
  useEffect(() => {
    if (!licId) return undefined;
    let vivo = true;
    api
      .get(`/postventa/cotizaciones/${licId}`)
      .then((r) => vivo && setCot(r))
      .catch((e) => { if (vivo) { setCot({ cotizacion: null, documentos: [], productos: [] }); setError(e?.message || "No se pudo cargar la cotización."); } });
    return () => { vivo = false; };
  }, [licId]);

  // (2026-12-18) Asunto «Quiebre de stock»: se piden los productos con quiebre
  // vigente y el bloque queda a la vista.
  const esQuiebre = categoria === "quiebre_stock";
  useEffect(() => {
    if (!esQuiebre) return undefined;
    let vivo = true;
    cargarQuiebresActivos({ fresco: true }).then((lista) => { if (vivo) setQuiebres(lista); });
    bloqueQuiebre.current?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
    return () => { vivo = false; };
  }, [esQuiebre]);
  const delQuiebre = useMemo(
    () =>
      esQuiebre
        ? (quiebres || []).filter((p) => p.id in enQuiebre).map((p) => ({ sku: p.sku || null, nombre: p.producto || p.sku, cantidad: Number(String(enQuiebre[p.id] ?? "").replace(",", ".")) || null }))
        : [],
    [esQuiebre, quiebres, enQuiebre],
  );

  function elegirCliente(c) {
    setCliente(c);
    setQ("");
    setCotizaciones(null);
    setCartera(null);
    elegirCotizacion("");
    setError("");
  }
  function elegirCotizacion(id) {
    setLicId(id);
    setCot(null);
    setDoc("");
    setProductos([]);
  }

  const cotSel = useMemo(() => (cotizaciones || []).find((c) => String(c.id) === String(licId)) || null, [cotizaciones, licId]);
  const docsAfectables = useMemo(() => (cot?.documentos || []).filter((d) => TIPOS_DOCUMENTO_AFECTABLE.includes(d.tipo)), [cot]);
  // (2026-12-10) Desde «Por comprar» el responsable es quien creó la cotización.
  const porCreador = inicial?.responsable === "creador_cotizacion" && String(licId) === String(inicial?.licitacion_id || "");
  const creadorCot = porCreador ? cotSel?.creador || inicial?.creador || "" : "";
  const propuesto = creadorCot || cotSel?.vendedor || cartera || contexto?.usuario_email || "";
  const origenPropuesto = creadorCot ? "Quien creó la cotización" : cotSel?.vendedor ? "Vendedor de la cotización" : cartera ? "Vendedor asignado del cliente" : "Quien registra la solicitud";
  const manual = doc === "manual";
  // (2026-12-10) Despacho Post Venta: solo con una guía de despacho de la cotización.
  const guiaSel = useMemo(() => docsAfectables.find((d) => String(d.id) === String(doc) && d.tipo === "guia_despacho") || null, [docsAfectables, doc]);
  const pideDespacho = !!guiaSel && conDespacho;
  const completo = !!cliente && !!categoria && descripcion.trim().length >= 5 && (!manual || docNumero.trim().length > 0) && (!pideDespacho || notaDespacho.trim().length >= 3) && !enviando;

  async function guardar() {
    if (!completo) return;
    setEnviando(true);
    setError("");
    try {
      const datos = {
        cliente_rut: cliente.rut,
        cliente_nombre: cliente.nombre,
        licitacion_id: licId ? Number(licId) : null,
        ...(manual ? { documento_tipo: docTipo, documento_numero: docNumero.trim() } : doc ? { documento_id: Number(doc) } : {}),
        categoria,
        descripcion: descripcion.trim(),
        productos: unirProductosPv(productos, delQuiebre),
        ...(vendedor ? { vendedor_email: vendedor } : {}),
        ...(porCreador ? { responsable: "creador_cotizacion" } : {}),
      };
      const fd = cuerpoConAdjuntos(datos, archivos);
      const r = fd ? await api.postForm("/postventa", fd) : await api.post("/postventa", datos);
      const sol = r?.solicitud || null;
      // La solicitud ya quedó; si el despacho falla se avisa y se puede pedir desde su detalle.
      let despacho = null;
      if (pideDespacho && sol?.id) {
        const numero = guiaSel.numero || guiaSel.id;
        try {
          const d = await api.post(`/despachos-postventa/${sol.id}`, { documento_id: Number(guiaSel.id), nota: notaDespacho.trim(), empresa_despacho: empresaDespacho, n_seguimiento: llevaSeguimientoPv(empresaDespacho) ? seguimiento.trim() : "" });
          despacho = {
            ok: true,
            texto: d?.interno === false
              ? ` Despacho Post Venta de la guía ${numero} registrado por ${d.empresa_despacho}${d.n_seguimiento ? ` (N° de seguimiento ${d.n_seguimiento})` : ""}.`
              : ` Despacho Post Venta de la guía ${numero} pedido: quedó en «Por despachar» de Despachos y Choferes.`,
          };
        } catch (e) {
          despacho = { ok: false, texto: ` Pero el despacho Post Venta no se pudo pedir (${e?.message || "error"}): pídelo desde el detalle de la solicitud con «Despacho Post Venta».` };
        }
      }
      // Los archivos que no alcanzaron a quedar se avisan junto al resultado.
      if (r?.adjuntos_error) despacho = { ok: false, texto: `${despacho?.texto || ""} Los archivos adjuntos no quedaron: ${r.adjuntos_error}` };
      onCreada?.(sol, despacho);
    } catch (e) {
      setError(e?.message || "No se pudo registrar la solicitud.");
      setEnviando(false);
    }
  }

  return createPortal(
    <div
      onMouseDown={(e) => { if (e.target === e.currentTarget && !enviando) onCerrar?.(); }}
      style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,.55)", zIndex: 11000, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}
    >
      <div className="ventana-nueva-postventa" role="dialog" aria-modal="true" aria-label="Nueva solicitud de postventa" style={{ width: 780, maxWidth: "100%", maxHeight: "94vh", display: "flex", flexDirection: "column", background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius-lg)", boxShadow: "var(--shadow-lg)" }}>
        <div style={{ padding: "12px 18px", borderBottom: "1px solid var(--border)", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
          <strong style={{ fontSize: 15, display: "inline-flex", alignItems: "center", gap: 8 }}><MessageSquareWarning size={17} style={{ color: "var(--primary)" }} /> Nueva solicitud de postventa</strong>
          <button type="button" onClick={onCerrar} disabled={enviando} className="btn btn-ghost" style={{ padding: 6 }} aria-label="Cerrar"><X size={18} /></button>
        </div>

        <div style={{ padding: "14px 18px", display: "flex", flexDirection: "column", gap: 14, overflowY: "auto", minHeight: 0 }}>
          {/* Cliente */}
          <div>
            <span style={etiqueta}>Cliente *</span>
            {cliente ? (
              <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", border: "1px solid var(--border)", borderRadius: 10, padding: "8px 12px", background: "var(--bg)" }}>
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ display: "block", fontWeight: 700, overflowWrap: "anywhere" }}>{cliente.nombre}</span>
                  <span style={{ display: "block", fontSize: 12, color: "var(--text-muted)" }}>{cliente.rut_formateado}{cliente.vendedor_asignado ? ` · vendedor asignado: ${quien(cliente.vendedor_asignado)}` : ""}</span>
                </span>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setCliente(null); setCotizaciones(null); elegirCotizacion(""); }} disabled={enviando}>Cambiar</button>
              </div>
            ) : (
              <div style={{ position: "relative" }}>
                <Search size={14} style={{ position: "absolute", left: 10, top: 12, color: "var(--text-muted)" }} />
                <input className="input buscador-cliente-postventa" autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por nombre o RUT…" style={{ width: "100%", paddingLeft: 30 }} />
                {q.trim().length >= 2 && (
                  <div style={{ marginTop: 4, border: "1px solid var(--border)", borderRadius: 10, maxHeight: 220, overflowY: "auto", padding: 4, background: "var(--surface)" }}>
                    {buscando && <div style={{ padding: 10, fontSize: 12.5, color: "var(--text-muted)" }}>Buscando…</div>}
                    {!buscando && clientes.length === 0 && <div style={{ padding: 10, fontSize: 12.5, color: "var(--text-muted)" }}>Ningún cliente calza con «{q.trim()}».</div>}
                    {clientes.map((c) => (
                      <button key={c.rut} type="button" onClick={() => elegirCliente(c)} style={{ display: "block", width: "100%", textAlign: "left", padding: "7px 10px", border: "none", borderRadius: 6, background: "transparent", cursor: "pointer", fontSize: 13, color: "var(--text)", fontFamily: "inherit" }}>
                        <span style={{ display: "block", fontWeight: 600, overflowWrap: "anywhere" }}>{c.nombre}</span>
                        <span style={{ display: "block", fontSize: 11.5, color: "var(--text-muted)" }}>{c.rut_formateado}{c.vendedor_asignado ? ` · ${quien(c.vendedor_asignado)}` : ""}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Cotización y documento afectado */}
          {cliente && (
            <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
              <div style={{ flex: "1 1 260px", minWidth: 0 }}>
                <span style={etiqueta}>Cotización o venta afectada</span>
                <DropdownSelect
                  value={licId} onChange={elegirCotizacion} disabled={enviando || cotizaciones === null} minWidth={300} style={{ width: "100%" }}
                  placeholder={cotizaciones === null ? "Cargando cotizaciones…" : "Sin cotización asociada"}
                  options={[
                    { value: "", label: cotizaciones === null ? "Cargando cotizaciones…" : cotizaciones.length ? "Sin cotización asociada" : "El cliente no tiene cotizaciones" },
                    ...(cotizaciones || []).map((c) => ({ value: String(c.id), label: `${c.id_licitacion || `#${c.id}`}${c.nombre ? ` · ${String(c.nombre).slice(0, 40)}` : ""}`, detalle: [c.estado, fechaCorta(c.created_at), c.total_con_iva ? clp(c.total_con_iva) : null, c.vendedor ? quien(c.vendedor) : null].filter(Boolean).join(" · ") })),
                  ]}
                />
              </div>
              <div style={{ flex: "1 1 220px", minWidth: 0 }}>
                <span style={etiqueta}>Documento afectado</span>
                <DropdownSelect
                  value={doc} onChange={setDoc} disabled={enviando || (!!licId && !cot)} minWidth={260} style={{ width: "100%" }}
                  options={[
                    { value: "", label: licId && !cot ? "Cargando documentos…" : "Sin documento específico" },
                    ...docsAfectables.map((d) => ({ value: String(d.id), label: `${NOMBRE_DOCUMENTO[d.tipo] || d.tipo} N° ${d.numero || "s/n"}`, detalle: d.fecha ? fechaCorta(d.fecha) : undefined })),
                    { value: "manual", label: "Otro: escribir el número" },
                  ]}
                />
              </div>
              {manual && (
                <>
                  <div style={{ flex: "1 1 160px", minWidth: 0 }}>
                    <span style={etiqueta}>Tipo</span>
                    <DropdownSelect value={docTipo} onChange={setDocTipo} disabled={enviando} minWidth={180} style={{ width: "100%" }} options={[{ value: "factura", label: "Factura o boleta" }, { value: "guia_despacho", label: "Guía de despacho" }, { value: "orden_compra", label: "Orden de compra" }]} />
                  </div>
                  <div style={{ flex: "1 1 140px", minWidth: 0 }}>
                    <span style={etiqueta}>N° del documento *</span>
                    <input className="input" value={docNumero} onChange={(e) => setDocNumero(e.target.value.slice(0, 40))} disabled={enviando} placeholder="Ej: 12345" style={{ width: "100%" }} />
                  </div>
                </>
              )}
            </div>
          )}

          {/* (2026-12-10) Despacho Post Venta de la guía elegida. */}
          {guiaSel && (
            <div className="bloque-despacho-postventa" style={{ border: "1px solid var(--border)", borderRadius: 10, padding: "10px 12px", background: conDespacho ? "#fdf2f8" : "var(--bg)", display: "flex", flexDirection: "column", gap: 8 }}>
              <label style={{ display: "flex", alignItems: "flex-start", gap: 8, cursor: enviando ? "default" : "pointer", fontSize: 13 }}>
                <input type="checkbox" checked={conDespacho} disabled={enviando} onChange={(e) => setConDespacho(e.target.checked)} style={{ marginTop: 2 }} />
                <span style={{ minWidth: 0 }}>
                  <span style={{ fontWeight: 700, display: "inline-flex", alignItems: "center", gap: 6 }}><PackagePlus size={14} style={{ color: "#9d174d" }} /> Requiere despacho Post Venta</span>
                  <span style={{ display: "block", fontSize: 12, color: "var(--text-muted)" }}>
                    Un despacho más de la guía N° {guiaSel.numero || "s/n"} (re-envío, cambio, faltante…), marcado «Post Venta». Si es despacho interno queda en «Por despachar» de Despachos y Choferes hasta que se le asigne chofer; si va por otro transporte, queda registrado con su N° de seguimiento.
                  </span>
                </span>
              </label>
              {conDespacho && (
                <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                  <div style={{ flex: "1 1 200px", minWidth: 0 }}>
                    <span style={etiqueta}>Tipo de despacho *</span>
                    <DropdownSelect value={empresaDespacho} onChange={(v) => { setEmpresaDespacho(v); if (!llevaSeguimientoPv(v)) setSeguimiento(""); }} disabled={enviando} minWidth={300} style={{ width: "100%" }} options={EMPRESAS_DESPACHO_PV} />
                  </div>
                  {llevaSeguimientoPv(empresaDespacho) && (
                    <label style={{ flex: "1 1 200px", minWidth: 0 }}>
                      <span style={etiqueta}>N° de seguimiento (tracking)</span>
                      <input className="input campo-seguimiento-postventa" value={seguimiento} onChange={(e) => setSeguimiento(e.target.value.slice(0, 80))} disabled={enviando} placeholder="Si aún no lo tienes, se agrega después" style={{ width: "100%" }} />
                    </label>
                  )}
                </div>
              )}
              {conDespacho && (
                <div>
                  <span style={etiqueta}>Nota del despacho *{esInternoPv(empresaDespacho) ? " (la ve el chofer)" : ""}</span>
                  <textarea className="input campo-nota-despacho-postventa" value={notaDespacho} onChange={(e) => setNotaDespacho(e.target.value.slice(0, 1000))} disabled={enviando} rows={2} placeholder="Qué se envía o por qué" style={{ width: "100%", height: "auto", minHeight: 56, padding: "8px 10px", resize: "vertical" }} />
                </div>
              )}
            </div>
          )}

          {/* Asunto (la categoría de la solicitud) y descripción.
              (2026-12-18) Pedido de Ariel: «en nueva solicitud de postventa, cambiar el campo categoría por Asunto». */}
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
            <div style={{ flex: "1 1 240px", minWidth: 0 }}>
              <span style={etiqueta}>Asunto *</span>
              <DropdownSelect value={categoria} onChange={setCategoria} disabled={enviando} minWidth={280} style={{ width: "100%" }} placeholder="Elige el asunto" options={(contexto?.categorias || []).map((c, i) => ({ value: c.clave, label: `${i + 1}. ${c.nombre}` }))} />
            </div>
            <div style={{ flex: "1 1 240px", minWidth: 0 }}>
              <span style={etiqueta}>Vendedor responsable</span>
              <DropdownSelect
                value={vendedor} onChange={setVendedor} disabled={enviando} minWidth={280} style={{ width: "100%" }}
                options={[{ value: "", label: `Propuesto: ${quien(propuesto)}`, detalle: origenPropuesto }, ...(contexto?.vendedores || []).filter((v) => v.email !== propuesto).map((v) => ({ value: v.email, label: v.nombre, detalle: v.email }))]}
              />
            </div>
          </div>
          {/* (2026-12-18) Asunto «Quiebre de stock»: productos con quiebre declarado en Gestión de compras. */}
          {esQuiebre && (
            <div ref={bloqueQuiebre}>
              <ProductosEnQuiebre quiebres={quiebres} marcados={enQuiebre} onCambiar={setEnQuiebre} disabled={enviando} tope={Math.max(0, PRODUCTOS_MAX - productos.length)} />
            </div>
          )}
          <div>
            <span style={etiqueta}>Descripción del reclamo *</span>
            <textarea className="input campo-descripcion-postventa" value={descripcion} onChange={(e) => setDescripcion(e.target.value.slice(0, 2000))} disabled={enviando} rows={3} placeholder="Qué pasó, cuándo y qué pide el cliente" style={{ width: "100%", height: "auto", minHeight: 76, padding: "8px 10px", resize: "vertical" }} />
          </div>

          {/* (2026-12-10) Archivos adjuntos */}
          <div>
            <span style={etiqueta}>Archivos adjuntos (opcional)</span>
            <ElegirAdjuntos archivos={archivos} onCambiar={setArchivos} onError={setError} disabled={enviando} compacto />
          </div>

          {/* Productos afectados */}
          <div>
            <span style={etiqueta}>{esQuiebre ? "Otros productos afectados (opcional)" : "Productos afectados (opcional)"}</span>
            <ProductosAfectados key={licId || "sin-cotizacion"} sugeridos={cot?.productos || []} onCambiar={setProductos} disabled={enviando} preMarcados={String(licId) === String(inicial?.licitacion_id || "") ? inicial?.productos || null : null} />
          </div>

          {error && <div style={{ fontSize: 12.5, color: "#dc2626", fontWeight: 600 }}>{error}</div>}
        </div>

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap", padding: "11px 18px", borderTop: "1px solid var(--border)", background: "var(--bg)" }}>
          <span style={{ fontSize: 12, color: "var(--text-muted)", flex: "1 1 240px", minWidth: 0 }}>
            La solicitud queda «Ingresada» y el vendedor responsable recibe el aviso en su campana.{pideDespacho ? (esInternoPv(empresaDespacho) ? " El despacho Post Venta queda en «Por despachar»." : ` El despacho Post Venta queda registrado por ${empresaDespacho}.`) : ""}
          </span>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <button type="button" className="btn btn-secondary" onClick={onCerrar} disabled={enviando}>Cancelar</button>
            <button type="button" className="btn btn-primary btn-registrar-postventa" onClick={guardar} disabled={!completo} title={completo ? (pideDespacho ? "Registra la solicitud y pide el despacho Post Venta" : "Registra la solicitud") : pideDespacho && notaDespacho.trim().length < 3 ? "Falta la nota del despacho Post Venta" : "Falta el cliente, el asunto o la descripción"}>
              {enviando ? "Registrando…" : "Registrar solicitud"}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
