import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import {
  AlertTriangle, ArrowLeftRight, Boxes, Building2, CalendarDays, ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown,
  ClipboardList, Download, ExternalLink, Eye, FileDown, MessageSquareWarning, PackageCheck, PackageX, Paperclip, Plus, RefreshCw, Search, ShoppingCart, Trash2, Truck, Wallet, X,
} from "lucide-react";
import { api } from "../lib/api";
import { useStickyState } from "../lib/useStickyState";
import { descargarCSV } from "../lib/reporteStock";
import { armarPdfCotizaciones, armarPdfPorComprar, armarPdfSolicitudCompra, descargarPdfProductos } from "../lib/pdfProductosCompras";
import useAuth from "../hooks/useAuth";
import { esAdminRol } from "../constants/modulos";
import DateFilter from "../components/DateFilter";
import NuevaSolicitudPostventa from "../components/postventa/NuevaSolicitudPostventa";
import DropdownSelect from "../components/ui/DropdownSelect";
import MultiSelect from "../components/ui/MultiSelect";
import BotonLimpiarFiltros from "../components/BotonLimpiarFiltros";
import ConfirmModal from "../components/ConfirmModal";
import Toast from "../components/Toast";
import VistaRapidaCotizacion, { abrirArchivoDocumento } from "../components/VistaRapidaCotizacion";
import CampoFecha from "../components/ui/CampoFecha";

/* ── Gestión de compras (2026-10-16 · rediseño 2026-10-22) ──────────────────
   Pedido de Ariel: las cotizaciones adjudicadas desde ahora en adelante, con
   lo que falta despachar de cada producto contra el stock del inventario y el
   porcentaje (por unidades) que tenemos para despacharlas al 100 %. El stock
   se reparte por orden de adjudicación (la más antigua primero) y lo que no
   alcanza va a «Por comprar». El cálculo vive en el backend
   (gestion-compras.service.ts); esta página solo filtra, ordena y muestra.

   Rediseño 2026-10-22 ("algo bien customizado, con estilos"): KPIs con anillo
   de cobertura y desglose por estado, tabla principal con una fila por
   cotización y detalle por producto con semáforo (verde cubierto, ámbar
   parcial, rojo sin stock), filtros de vendedor, orden y fecha, expandir todo,
   total de la lista de compras y exportación a CSV. Estilos en styles.css
   bajo «Gestión de compras» (clases gc-*).

   2026-10-23 (Ariel): el detalle por producto lleva la columna «Costo neto»
   (el costo del producto en el catálogo, el mismo de «Por comprar»; no el
   que quedó guardado en la cotización) y los enlaces a la cotización abren
   en una pestaña nueva para no perder la gestión. El nombre de un producto
   del catálogo también es un enlace: abre Editar Producto en otra pestaña
   (producto_id lo entrega el backend, que cruza por SKU y, sin SKU, por
   nombre: los transitorios del catálogo también enlazan y traen su costo;
   solo lo que no está en el catálogo queda como texto y «sin costo»).

   2026-11-06 (Ariel):
   · Columna «OC» en las cotizaciones y filtro «Entidad» (pública / particular),
     que vale también para «Por comprar» y el consolidado.
   · «Por comprar» lleva la columna «Proveedores»: por producto se eligen uno o
     más proveedores (se guarda al marcar). La pestaña «Consolidado Compras»
     lleva una fila por pedido (cotización × producto) con sus proveedores.
   · Botón «Declarar quiebre de stock»: se elige el producto, opcionalmente se
     adjunta un respaldo, y el vendedor de cada cotización afectada recibe el
     aviso (campana + ventana flotante). Los quiebres quedan en la pestaña
     «Quiebres de stock» y salen solos cuando el producto se despacha.
     (2026-11-09) El aviso va también por correo (uno por vendedor, con el
     respaldo adjunto) y la campana / ventana flotante permiten bajarlo.

   2026-12-03 (Ariel):
   · «Seleccionar una fila y permitir generar un documento pdf con el detalle
     del producto con su cantidad (excluir precio)»: casilla en cada fila de
     «Cotizaciones» y de «Por comprar» + botón «PDF de productos». El PDF no
     lleva costo ni valores (lib/pdfProductosCompras.js). En el detalle de una
     cotización hay además un botón directo para la suya.
   · «Tener la opción de levantar un ticket a PostVenta»: botón «Ticket de
     postventa» en el detalle de cada cotización; abre la ventana de Postventa
     con el cliente y la cotización ya elegidos. Quien tiene Gestión de compras
     puede crear el ticket y seguirlo en /postventa (el servidor lo permite). */

const POR_PAGINA = 20;
const clp = (n) => `$${Math.round(Number(n) || 0).toLocaleString("es-CL")}`;
const num = (n) => (n == null ? "—" : Number(n).toLocaleString("es-CL"));
const pct = (n) => `${Number(n || 0).toLocaleString("es-CL", { maximumFractionDigits: 1 })} %`;
const fechaCL = (iso) => {
  const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : "—";
};
/* (2026-12-18) El día (AAAA-MM-DD, hora de Chile) de un momento del servidor: para filtrar por rango de fechas. */
const diaChile = (iso) => {
  const s = String(iso || "");
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const d = new Date(s);
  return s && !Number.isNaN(d.getTime()) ? d.toLocaleDateString("en-CA", { timeZone: "America/Santiago" }) : "";
};
const sinTildes = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const diasEntre = (desde, hasta) => {
  const a = String(desde || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  const b = String(hasta || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!a || !b) return null;
  return Math.round((Date.UTC(+b[1], +b[2] - 1, +b[3]) - Date.UTC(+a[1], +a[2] - 1, +a[3])) / 86400000);
};
const haceDias = (d) => (d == null ? "" : d <= 0 ? "hoy" : d === 1 ? "ayer" : `hace ${d} días`);
const quien = (email) => String(email || "").split("@")[0] || "—";
// Semáforo de cobertura: verde con todo el stock, ámbar con la mitad o más, rojo bajo eso.
const tono = (cobertura) => (cobertura >= 100 ? "ok" : cobertura >= 50 ? "medio" : "bajo");

const ESTADOS = {
  lista: { texto: "Stock completo", tono: "ok" },
  parcial: { texto: "Stock parcial", tono: "medio" },
  sin_stock: { texto: "Sin stock", tono: "bajo" },
  despachada: { texto: "Despachada", tono: "neutro" },
  cerrada: { texto: "Cierre forzado", tono: "neutro" },
  sin_items: { texto: "Sin productos", tono: "neutro" },
};
// Por defecto de la adjudicación más antigua a la más nueva (pedido de Ariel 2026-10-22): es el orden en que se reparte el stock.
const ORDENES = [
  { value: "antigua", label: "Adjudicación más antigua" },
  { value: "reciente", label: "Adjudicación más reciente" },
  { value: "cobertura", label: "Menor cobertura primero" },
  { value: "falta", label: "Más unidades faltantes" },
  { value: "neto", label: "Mayor monto neto" },
  { value: "cliente", label: "Cliente (A–Z)" },
];
const PESTANAS = ["cotizaciones", "compras", "consolidado", "quiebres"];
// (2026-12-08) Pedido de Ariel: filtro de las que tienen OC, las que no o ambas.
const FILTRO_OC = [
  { value: "", label: "Con y sin OC" },
  { value: "con", label: "Con OC" },
  { value: "sin", label: "Sin OC" },
];
const tieneOc = (c) => (c.ocs || []).length > 0 || !!String(c.oc || "").trim();

function Anillo({ valor, tamano = 64, grosor = 7 }) {
  const v = Math.max(0, Math.min(100, Number(valor) || 0));
  const r = (tamano - grosor) / 2;
  const largo = 2 * Math.PI * r;
  return (
    <svg className={`gc-anillo gc-tono-${tono(v)}`} width={tamano} height={tamano} viewBox={`0 0 ${tamano} ${tamano}`} role="img" aria-label={`Cobertura ${pct(valor)}`}>
      <circle className="gc-anillo-fondo" cx={tamano / 2} cy={tamano / 2} r={r} strokeWidth={grosor} fill="none" />
      <circle
        className="gc-anillo-valor" cx={tamano / 2} cy={tamano / 2} r={r} strokeWidth={grosor} fill="none" strokeLinecap="round"
        strokeDasharray={`${(largo * v) / 100} ${largo}`} transform={`rotate(-90 ${tamano / 2} ${tamano / 2})`}
      />
      <text x="50%" y="50%" dominantBaseline="central" textAnchor="middle" className="gc-anillo-texto">{Math.round(v)}%</text>
    </svg>
  );
}

function Barra({ valor }) {
  const v = Math.max(0, Math.min(100, Number(valor) || 0));
  return (
    <div className={`gc-barra gc-tono-${tono(v)}`} title={`Cobertura de stock: ${pct(valor)}`}>
      <div className="gc-barra-pista"><div className="gc-barra-relleno" style={{ width: `${v}%` }} /></div>
      <span className="gc-barra-pct">{pct(valor)}</span>
    </div>
  );
}

function Pastilla({ estado }) {
  const e = ESTADOS[estado] || ESTADOS.sin_items;
  return <span className={`gc-pill gc-tono-${e.tono}`}>{e.texto}</span>;
}

// Transitorio = está en el catálogo sin SKU (sin stock que mirar); lo que no calzó ni por SKU ni por nombre no está en el catálogo.
// (2026-11-06) «Quiebre de stock» = el producto tiene un quiebre declarado.
function Etiquetas({ p, quiebre = false }) {
  const catalogo = !p.sin_sku && p.en_catalogo;
  if (catalogo && !quiebre) return null;
  return (
    <span className="gc-etiquetas">
      {quiebre && <span className="gc-etiqueta gc-etiqueta-quiebre" title="Tiene un quiebre de stock declarado (pestaña «Quiebres de stock»)">Quiebre de stock</span>}
      {!catalogo && (p.en_catalogo
        ? <span className="gc-etiqueta gc-etiqueta-aviso" title="Producto del catálogo sin SKU: no tiene stock en Bsale, cuenta como por comprar">Transitorio</span>
        : <span className="gc-etiqueta gc-etiqueta-aviso" title="No calzó con ningún producto del catálogo, ni por SKU ni por nombre">No está en el catálogo</span>)}
    </span>
  );
}

// Nombre del producto: enlace a Editar Producto en otra pestaña cuando está en el catálogo; si no, solo texto.
function NombreProducto({ p }) {
  const nombre = p.producto || "—";
  if (!p.producto_id) return <div className="gc-producto-nombre">{nombre}</div>;
  // El ícono va pegado a la última palabra para que no caiga solo a la línea siguiente.
  const palabras = nombre.split(" ");
  const ultima = palabras.pop();
  return (
    <div className="gc-producto-nombre">
      <Link to={`/productos/editar/${p.producto_id}`} target="_blank" rel="noopener noreferrer" className="gc-producto-link" onClick={(e) => e.stopPropagation()} title="Abrir el producto en una pestaña nueva">
        {palabras.length ? `${palabras.join(" ")} ` : ""}<span className="gc-producto-link-final">{ultima}<ExternalLink size={11} aria-hidden="true" /></span>
      </Link>
    </div>
  );
}

// Costo neto unitario del producto en el catálogo (el mismo de «Por comprar»), no el que quedó en la cotización.
function Costo({ p }) {
  if (p.costo) return <span title="Costo neto unitario del producto en el catálogo">{clp(p.costo)}</span>;
  // (2026-12-10) Enlace con Actualización de precios: el costo que falta se pone allá (pestaña nueva).
  if (p.en_catalogo && p.sku) return <Link to={`/productos/actualizacion-precios?q=${encodeURIComponent(p.sku)}`} target="_blank" rel="noopener noreferrer" className="gc-sin-dato" title="El producto no tiene costo: ponlo en Actualización de precios (se abre en otra pestaña)">sin costo · poner</Link>;
  return <span className="gc-sin-dato" title={p.en_catalogo ? "El producto no tiene costo en el catálogo" : "El producto no está en el catálogo"}>sin costo</span>;
}

function ChipsCotizaciones({ ids }) {
  return (
    <span className="gc-cot-chips">
      {ids.map((id) => <Link key={id} to={`/detalle/${id}`} target="_blank" rel="noopener noreferrer" className="gc-cot-chip" onClick={(e) => e.stopPropagation()} title={`Abrir la cotización #${id} en una pestaña nueva`}>#{id}</Link>)}
    </span>
  );
}

function Paginacion({ pagina, total, onCambiar, nombre }) {
  const paginas = Math.max(1, Math.ceil(total / POR_PAGINA));
  if (total <= POR_PAGINA) return null;
  return (
    <div className="gc-paginacion">
      <span>{((pagina - 1) * POR_PAGINA + 1).toLocaleString("es-CL")}–{Math.min(total, pagina * POR_PAGINA).toLocaleString("es-CL")} de {total.toLocaleString("es-CL")} {nombre}</span>
      <span className="gc-paginacion-botones">
        <button type="button" className="btn btn-secondary btn-sm" disabled={pagina <= 1} onClick={() => onCambiar(pagina - 1)}>Anterior</button>
        <button type="button" className="btn btn-secondary btn-sm" disabled={pagina >= paginas} onClick={() => onCambiar(pagina + 1)}>Siguiente</button>
      </span>
    </div>
  );
}

function Vacio({ icono, titulo, detalle, children }) {
  return (
    <div className="gc-vacio">
      {icono}
      <div className="gc-vacio-titulo">{titulo}</div>
      {detalle && <div className="gc-vacio-detalle">{detalle}</div>}
      {children}
    </div>
  );
}

/* Proveedores de un producto de «Por comprar»: listbox múltiple; abajo, el alta rápida de un proveedor. */
function SelectorProveedores({ entrada, proveedores, deshabilitado, motivo, onCambiar, onCrear }) {
  const [nuevo, setNuevo] = useState("");
  const [creando, setCreando] = useState(false);
  const opciones = useMemo(
    () => proveedores.map((p) => ({ value: p.id, label: p.razon_social || `Proveedor ${p.id}`, detalle: [p.rut, (p.marcas || []).slice(0, 4).join(", ")].filter(Boolean).join(" · ") || undefined })),
    [proveedores],
  );
  async function crear() {
    const razon = nuevo.trim();
    if (razon.length < 2 || creando) return;
    setCreando(true);
    try {
      await onCrear(razon, entrada);
      setNuevo("");
    } finally {
      setCreando(false);
    }
  }
  return (
    <MultiSelect
      value={entrada.proveedores || []}
      onChange={(ids) => onCambiar(entrada, ids)}
      options={opciones}
      placeholder={proveedores.length ? "Elegir proveedores…" : "Agregar proveedor…"}
      // Con más de uno, primero cuántos son: el nombre largo del primero no debe esconder que hay más.
      resumen={(elegidos) => (elegidos.length === 0 ? (proveedores.length ? "Elegir proveedores…" : "Agregar proveedor…") : elegidos.length === 1 ? elegidos[0].label : `${elegidos.length} · ${elegidos.map((o) => o.label).join(", ")}`)}
      minWidth={280}
      disabled={deshabilitado}
      title={deshabilitado ? motivo : undefined}
      className="input gc-selector-proveedores"
      style={{ width: "100%", height: 32, fontSize: 12.5, padding: "0 8px" }}
      vacio="Todavía no hay proveedores: agrega el primero aquí abajo."
      pie={(
        <div className="gc-proveedor-nuevo">
          <input className="input" value={nuevo} onChange={(e) => setNuevo(e.target.value.slice(0, 160))} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); crear(); } }} placeholder="Razón social del proveedor nuevo" style={{ flex: "1 1 auto", minWidth: 0, height: 30, fontSize: 12.5 }} />
          <button type="button" className="btn btn-secondary btn-sm" onClick={crear} disabled={nuevo.trim().length < 2 || creando} title="Crea el proveedor y lo deja elegido para este producto. Sus demás datos se completan en Proveedores.">
            <Plus size={13} /> {creando ? "Agregando…" : "Agregar"}
          </button>
        </div>
      )}
    />
  );
}

/* Ventana «Declarar quiebre de stock»: producto (de los que tienen despacho pendiente), motivo, reposición y respaldo opcional. */
function ModalQuiebre({ productos, onCerrar, onDeclarado }) {
  const [q, setQ] = useState("");
  const [clave, setClave] = useState("");
  const [motivo, setMotivo] = useState("");
  const [fecha, setFecha] = useState("");
  const [archivo, setArchivo] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  const texto = sinTildes(q.trim());
  const visibles = useMemo(() => productos.filter((p) => !texto || sinTildes(`${p.sku} ${p.producto}`).includes(texto)).slice(0, 60), [productos, texto]);
  const elegido = productos.find((p) => p.clave === clave) || null;
  const vendedores = useMemo(() => {
    const m = new Map();
    for (const c of elegido?.cotizaciones || []) m.set(c.vendedor || "Sin vendedor", (m.get(c.vendedor || "Sin vendedor") || 0) + 1);
    return [...m.entries()];
  }, [elegido]);
  const ok = !!elegido && !elegido.quiebre && !guardando;

  async function declarar() {
    if (!ok) return;
    setGuardando(true);
    setError("");
    try {
      const fd = new FormData();
      fd.append("clave", elegido.clave);
      if (motivo.trim()) fd.append("motivo", motivo.trim());
      if (fecha) fd.append("fecha_estimada", fecha);
      if (archivo) fd.append("file", archivo);
      onDeclarado(await api.postForm("/gestion-compras/quiebres", fd), elegido);
    } catch (e) {
      setError(e?.message || "No se pudo declarar el quiebre de stock.");
      setGuardando(false);
    }
  }

  return createPortal(
    <div
      onMouseDown={(e) => { if (e.target === e.currentTarget && !guardando) onCerrar(); }}
      style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,.55)", zIndex: 11000, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}
    >
      <div className="ventana-quiebre" role="dialog" aria-modal="true" aria-label="Declarar quiebre de stock" style={{ width: 620, maxWidth: "100%", maxHeight: "92vh", display: "flex", flexDirection: "column", background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius-lg)", boxShadow: "var(--shadow-lg)" }}>
        <div style={{ padding: "12px 18px", borderBottom: "1px solid var(--border)", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
          <strong style={{ fontSize: 15, display: "inline-flex", alignItems: "center", gap: 8 }}><PackageX size={17} style={{ color: "#dc2626" }} /> Declarar quiebre de stock</strong>
          <button type="button" onClick={onCerrar} disabled={guardando} className="btn btn-ghost" style={{ padding: 6 }} aria-label="Cerrar"><X size={18} /></button>
        </div>
        <div style={{ padding: "14px 18px", display: "flex", flexDirection: "column", gap: 12, overflowY: "auto", minHeight: 0 }}>
          <div className="field">
            <label className="field-label">Producto con quiebre <span style={{ color: "var(--danger)" }}>*</span></label>
            <div style={{ position: "relative" }}>
              <Search size={14} style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", color: "var(--text-muted)" }} />
              <input className="input" autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por SKU o nombre entre los productos por despachar…" style={{ width: "100%", paddingLeft: 30 }} />
            </div>
            <div className="lista-productos-quiebre" role="listbox" aria-label="Productos por despachar" style={{ marginTop: 6, border: "1px solid var(--border)", borderRadius: 10, maxHeight: 210, overflowY: "auto", padding: 4 }}>
              {visibles.length === 0 && <div style={{ padding: "14px 10px", fontSize: 12.5, color: "var(--text-muted)" }}>{productos.length ? "Ningún producto calza con la búsqueda." : "No hay productos por despachar en las cotizaciones adjudicadas."}</div>}
              {visibles.map((p) => {
                const sel = p.clave === clave;
                return (
                  <button
                    key={p.clave} type="button" role="option" aria-selected={sel} disabled={p.quiebre} onClick={() => setClave(p.clave)}
                    title={p.quiebre ? "Este producto ya tiene un quiebre de stock declarado" : undefined}
                    style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", textAlign: "left", padding: "7px 10px", border: "none", borderRadius: 6, cursor: p.quiebre ? "not-allowed" : "pointer", background: sel ? "var(--primary-light, #e8f7f7)" : "transparent", opacity: p.quiebre ? 0.55 : 1, fontSize: 13, color: "var(--text)" }}
                  >
                    <span style={{ width: 14, height: 14, borderRadius: "50%", border: `1.5px solid ${sel ? "var(--primary)" : "#cbd5e1"}`, background: sel ? "var(--primary)" : "#fff", boxShadow: sel ? "inset 0 0 0 3px #fff" : "none", flexShrink: 0 }} />
                    <span style={{ flex: 1, minWidth: 0 }}>
                      <span style={{ display: "block", fontWeight: 600, overflowWrap: "anywhere" }}>{p.producto || "—"}</span>
                      <span style={{ display: "block", fontSize: 11.5, color: "var(--text-muted)" }}>
                        {p.sku || "Sin SKU"} · {num(p.pendiente)} por despachar en {p.cotizaciones.length} cotización{p.cotizaciones.length === 1 ? "" : "es"}{p.falta > 0 ? ` · faltan ${num(p.falta)}` : ""}{p.quiebre ? " · ya declarado" : ""}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
          {elegido && (
            <div className="quiebre-afectadas" style={{ fontSize: 12.5, color: "#7f1d1d", background: "#fef2f2", border: "1px solid #fecaca", borderRadius: 10, padding: "9px 12px", lineHeight: 1.5 }}>
              Al declarar se avisa por correo y en la plataforma (campana y ventana flotante), con el respaldo para descargar, al vendedor de cada cotización afectada:{" "}
              <strong>{vendedores.map(([v, n]) => `${v} (${n})`).join(", ")}</strong>.
              <div style={{ marginTop: 4, display: "flex", gap: 5, flexWrap: "wrap" }}>
                {elegido.cotizaciones.map((c) => <span key={c.id} style={{ background: "#fff", border: "1px solid #fecaca", borderRadius: 999, padding: "1px 8px", fontWeight: 600, whiteSpace: "nowrap" }}>#{c.id} · {num(c.pendiente)} u.</span>)}
              </div>
            </div>
          )}
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
            <div className="field" style={{ flex: "2 1 260px", minWidth: 0 }}>
              <label className="field-label">Motivo u observación <span style={{ color: "var(--text-muted)", fontWeight: 400 }}>(opcional)</span></label>
              <input className="input" value={motivo} onChange={(e) => setMotivo(e.target.value.slice(0, 400))} placeholder="Ej: el proveedor informa quiebre hasta nuevo embarque" />
            </div>
            <div className="field" style={{ flex: "1 1 170px", minWidth: 0 }}>
              <label className="field-label">Reposición estimada <span style={{ color: "var(--text-muted)", fontWeight: 400 }}>(opcional)</span></label>
              <CampoFecha type="date" className="input" value={fecha} onChange={(e) => setFecha(e.target.value)} />
            </div>
          </div>
          <div className="field">
            <label className="field-label">Documento de respaldo <span style={{ color: "var(--text-muted)", fontWeight: 400 }}>(opcional · PDF, imagen, Word, Excel o correo, hasta 15 MB)</span></label>
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <label className="btn btn-secondary" style={{ display: "inline-flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
                <Paperclip size={14} /> {archivo ? "Cambiar archivo" : "Adjuntar archivo"}
                <input type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx,.xls,.xlsx,.msg,.eml" onChange={(e) => setArchivo(e.target.files?.[0] || null)} style={{ display: "none" }} />
              </label>
              {archivo && (
                <span style={{ fontSize: 12.5, color: "var(--text-soft)", display: "inline-flex", alignItems: "center", gap: 6, minWidth: 0, overflowWrap: "anywhere" }}>
                  {archivo.name}
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setArchivo(null)} title="Quitar el archivo" style={{ padding: "2px 5px" }}><X size={13} /></button>
                </span>
              )}
            </div>
          </div>
          {error && <div style={{ fontSize: 12.5, color: "#dc2626", fontWeight: 600 }}>{error}</div>}
        </div>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, flexWrap: "wrap", padding: "11px 18px", borderTop: "1px solid var(--border)", background: "var(--bg)" }}>
          <button type="button" className="btn btn-secondary" onClick={onCerrar} disabled={guardando}>Cancelar</button>
          <button type="button" className="btn btn-primary btn-declarar-quiebre" onClick={declarar} disabled={!ok} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <PackageX size={14} /> {guardando ? "Declarando…" : "Declarar quiebre y avisar"}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/* (2026-12-17) Pedido de Ariel: «en la sección por comprar, el stock disponible
   se asigna por lo visto al primer pedido que llega. Esto no debe ser así, el
   stock se debe asignar según lo decidido por el usuario». Ventana «Repartir
   stock» de un producto: cuántas unidades del stock van a cada cotización que
   lo tiene por despachar. Parte con el reparto vigente y muestra, mientras se
   escribe, cómo queda cada cotización (la misma regla del servidor: primero lo
   decidido; lo que quede sin decidir, por orden de adjudicación).
   `lineas` viene en orden de adjudicación (la más antigua primero). */
function ModalReparto({ producto, lineas, onCerrar, onGuardado }) {
  const stock = Number(producto.stock) || 0;
  const [valores, setValores] = useState(() => Object.fromEntries(lineas.map((l) => [l.id, String(l.asignado)])));
  const [guardando, setGuardando] = useState("");
  const [error, setError] = useState("");
  const hayDecision = lineas.some((l) => l.manual);
  const valor = (id) => Math.max(0, Number(String(valores[id] ?? "").replace(",", ".")) || 0);
  const decidido = lineas.reduce((a, l) => a + valor(l.id), 0);
  const sobra = stock - decidido;
  const pasadas = lineas.filter((l) => valor(l.id) > l.pendiente);
  const previa = lineas.reduce((acc, l) => {
    const base = Math.min(valor(l.id), l.pendiente);
    const extra = Math.min(l.pendiente - base, acc.libre);
    return { libre: acc.libre - extra, filas: [...acc.filas, { ...l, base, extra, falta: l.pendiente - base - extra }] };
  }, { libre: Math.max(0, sobra), filas: [] }).filas;
  const ok = !guardando && sobra >= 0 && pasadas.length === 0;
  const completar = (l) => setValores((prev) => ({ ...prev, [l.id]: String(Math.min(l.pendiente, valor(l.id) + Math.max(0, sobra))) }));

  async function guardar(automatico) {
    if (guardando || (!automatico && !ok)) return;
    setGuardando(automatico ? "automatico" : "guardar");
    setError("");
    try {
      await api.put("/gestion-compras/reparto-stock", automatico
        ? { clave: producto.clave, automatico: true }
        : { clave: producto.clave, asignaciones: lineas.map((l) => ({ licitacion_id: l.id, cantidad: valor(l.id) })) });
      onGuardado(automatico);
    } catch (e) {
      setError(e?.message || "No se pudo guardar el reparto.");
      setGuardando("");
    }
  }

  return createPortal(
    <div
      className="gestion-compras"
      onMouseDown={(e) => { if (e.target === e.currentTarget && !guardando) onCerrar(); }}
      style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,.55)", zIndex: 11000, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}
    >
      <div className="ventana-reparto" role="dialog" aria-modal="true" aria-label="Repartir stock" style={{ width: 720, maxWidth: "100%", maxHeight: "92vh", display: "flex", flexDirection: "column", background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 14, boxShadow: "0 24px 60px rgba(15,23,42,.35)", overflow: "hidden" }}>
        <div style={{ padding: "12px 18px", borderBottom: "1px solid var(--border)", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
          <strong style={{ fontSize: 15, display: "inline-flex", alignItems: "center", gap: 8 }}><ArrowLeftRight size={17} style={{ color: "var(--primary)" }} /> Repartir stock</strong>
          <button type="button" onClick={onCerrar} disabled={!!guardando} className="btn btn-ghost" style={{ padding: 6 }} aria-label="Cerrar"><X size={18} /></button>
        </div>
        <div style={{ padding: "14px 18px", display: "flex", flexDirection: "column", gap: 12, overflowY: "auto", minHeight: 0 }}>
          <div>
            <div style={{ fontWeight: 700, overflowWrap: "anywhere" }}>{producto.producto}</div>
            <div style={{ fontSize: 12, color: "var(--text-muted)" }}>{producto.sku || "Sin SKU"} · {hayDecision ? "reparto decidido por un usuario" : "hoy repartido por orden de adjudicación"}</div>
          </div>
          <div className="gc-minis">
            <span className="gc-mini"><b>{num(stock)}</b> en stock</span>
            <span className={`gc-mini ${sobra < 0 ? "gc-tono-bajo" : "gc-tono-ok"}`}><b>{num(decidido)}</b> decididas</span>
            <span className={`gc-mini ${sobra < 0 ? "gc-tono-bajo" : ""}`}><b>{num(Math.abs(sobra))}</b> {sobra < 0 ? "más de las que hay" : "sin decidir"}</span>
          </div>
          <div className="gc-scroll" style={{ border: "1px solid var(--border)", borderRadius: 10 }}>
            <table className="data-table tabla-compacta cabecera-flexible tabla-texto gc-tabla gc-tabla-productos gc-tabla-reparto">
              <thead>
                <tr>
                  <th>Cotización</th>
                  <th className="gc-num">Por despachar</th>
                  <th className="gc-num" title="Unidades del stock que decides para esta cotización">Asignar</th>
                  <th className="gc-num" title="Lo que recibirá con este reparto: lo decidido más lo que le toque de las unidades sin decidir">Recibe</th>
                  <th className="gc-num" title="Lo que habrá que comprar para esta cotización">Le faltará</th>
                </tr>
              </thead>
              <tbody>
                {previa.map((l) => (
                  <tr key={l.id}>
                    <td>
                      <span className="gc-fuerte">#{l.id}</span>{l.particular && <span className="gc-etiqueta" style={{ marginLeft: 6 }}>Particular</span>}
                      <div className="gc-cot-meta">
                        <span>{l.cliente || "Sin cliente"}</span>
                        {l.oc && <span>OC {l.oc}</span>}
                        {l.fecha_adjudicada && <span>Adjudicada {fechaCL(l.fecha_adjudicada)}</span>}
                      </div>
                    </td>
                    <td className="gc-num">{num(l.pendiente)}</td>
                    <td className="gc-num">
                      <div className="gc-reparto-campo">
                        <input
                          className="input gc-reparto-input" type="number" min="0" max={l.pendiente} step="1" inputMode="numeric"
                          value={valores[l.id] ?? ""} disabled={!!guardando} aria-label={`Unidades para la cotización ${l.id}`}
                          onChange={(e) => setValores((prev) => ({ ...prev, [l.id]: e.target.value }))}
                          style={valor(l.id) > l.pendiente ? { borderColor: "#dc2626" } : undefined}
                        />
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => completar(l)} disabled={!!guardando || sobra <= 0 || valor(l.id) >= l.pendiente} title="Darle lo que le falta con las unidades sin decidir">Completar</button>
                      </div>
                    </td>
                    <td className="gc-num gc-fuerte">
                      {num(l.base + l.extra)}
                      {l.extra > 0 && <div className="gc-sub gc-nowrap" title="Unidades sin decidir que le tocan por orden de adjudicación">{num(l.extra)} por adjudicación</div>}
                    </td>
                    <td className="gc-num">{l.falta > 0 ? <span className="gc-falta">{num(l.falta)}</span> : <span className="gc-sin-dato">—</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div style={{ fontSize: 12.5, color: "var(--text-muted)", lineHeight: 1.5 }}>
            Las unidades que dejes sin decidir, y el stock que llegue después, se reparten por orden de adjudicación entre las cotizaciones a las que todavía les falte.
          </div>
          {sobra < 0 && <div style={{ fontSize: 12.5, color: "#dc2626", fontWeight: 600 }}>Asignaste {num(-sobra)} unidad{-sobra === 1 ? "" : "es"} más de las que hay en stock.</div>}
          {pasadas.length > 0 && <div style={{ fontSize: 12.5, color: "#dc2626", fontWeight: 600 }}>La cotización #{pasadas[0].id} no puede recibir más de lo que tiene por despachar ({num(pasadas[0].pendiente)}).</div>}
          {error && <div style={{ fontSize: 12.5, color: "#dc2626", fontWeight: 600 }}>{error}</div>}
        </div>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, flexWrap: "wrap", padding: "11px 18px", borderTop: "1px solid var(--border)", background: "var(--bg)" }}>
          {hayDecision && (
            <button type="button" className="btn btn-ghost" onClick={() => guardar(true)} disabled={!!guardando} title="Borra la decisión: el stock de este producto vuelve a repartirse por orden de adjudicación" style={{ marginRight: "auto" }}>
              {guardando === "automatico" ? "Quitando…" : "Volver al orden de adjudicación"}
            </button>
          )}
          <button type="button" className="btn btn-secondary" onClick={onCerrar} disabled={!!guardando}>Cancelar</button>
          <button type="button" className="btn btn-primary btn-guardar-reparto" onClick={() => guardar(false)} disabled={!ok} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <ArrowLeftRight size={14} /> {guardando === "guardar" ? "Guardando…" : "Guardar reparto"}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

export default function GestionCompras() {
  /* (2026-12-08) Pedido de Ariel: «expandir al rol vendedor, solo la sección
     Cotizaciones y solo las cotizaciones del usuario». Quien no tiene el
     permiso completo entra en modo «propias»: el servidor le manda solo sus
     cotizaciones y ni proveedores, ni compras, ni quiebres. */
  const { puede, rol } = useAuth();
  const soloPropias = !esAdminRol(rol) && !puede("gestion_compras");
  const [datos, setDatos] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState("");
  const [toast, setToast] = useState(null);
  const [pestanaGuardada, setPestana] = useStickyState("gestionCompras.pestana", "cotizaciones");
  const pestana = !soloPropias && PESTANAS.includes(pestanaGuardada) ? pestanaGuardada : "cotizaciones";
  const [q, setQ] = useStickyState("gestionCompras.q", "");
  const [estado, setEstado] = useStickyState("gestionCompras.estado", "pendientes");
  const [vendedor, setVendedor] = useStickyState("gestionCompras.vendedor", "");
  const [filtroOc, setFiltroOc] = useStickyState("gestionCompras.oc", "");
  const [orden, setOrden] = useStickyState("gestionCompras.orden", "antigua");
  const [desde, setDesde] = useStickyState("gestionCompras.desde", "");
  const [abiertas, setAbiertas] = useState([]);
  // (2026-11-09) Ojo de la cotización: vista rápida sin salir de la pantalla.
  const [vistaCot, setVistaCot] = useState(null);
  const [pagina, setPagina] = useState(1);
  const [modalQuiebre, setModalQuiebre] = useState(false);
  const [reparto, setReparto] = useState(null); // producto de «Por comprar» al que se le reparte el stock
  const [quiebreAQuitar, setQuiebreAQuitar] = useState(null);
  // (2026-12-03) Filas marcadas para el PDF de productos: ids de cotización y claves de «Por comprar».
  const [marcadas, setMarcadas] = useState({ cotizaciones: [], compras: [] });
  const [generandoPdf, setGenerandoPdf] = useState(false);
  // (2026-12-03) Ticket de postventa desde una cotización: { cotizacion, contexto }.
  const [ticket, setTicket] = useState(null);
  const [abriendoTicket, setAbriendoTicket] = useState(null);

  const cargar = useCallback(async () => {
    setCargando(true);
    setError("");
    try {
      const r = await api.get(`/gestion-compras${/^\d{4}-\d{2}-\d{2}$/.test(desde) ? `?desde=${desde}` : ""}`);
      setDatos(r);
      // Si pedí una fecha anterior al inicio del módulo el servidor la sube al inicio: el campo refleja lo que se calculó.
      if (desde && r?.desde && r.desde !== desde) setDesde(r.desde === r.inicio ? "" : r.desde);
    } catch (e) {
      setError(e?.message || "No se pudo cargar la gestión de compras.");
    } finally {
      setCargando(false);
    }
  }, [desde, setDesde]);
  useEffect(() => { cargar(); }, [cargar]);
  useEffect(() => { setPagina(1); setAbiertas([]); }, [q, estado, vendedor, filtroOc, orden, pestana]);
  /* (2026-12-18) Pedido de Ariel: en el Consolidado, «agregar un filtro de rango
     de fechas». En los pendientes es el día en que el producto entró al
     Consolidado; en «Ver gestionados», el día en que se marcó «Pedido Gestionado». */
  const [consDesde, setConsDesde] = useState("");
  const [consHasta, setConsHasta] = useState("");
  useEffect(() => { setPagina(1); }, [consDesde, consHasta]);

  const texto = sinTildes(q.trim());
  const proveedores = useMemo(() => datos?.proveedores || [], [datos]);
  const nombreProveedor = useMemo(() => new Map(proveedores.map((p) => [p.id, p.razon_social || `Proveedor ${p.id}`])), [proveedores]);
  const vendedores = useMemo(() => {
    const s = new Set((datos?.cotizaciones || []).filter((c) => !c.particular).map((c) => c.vendedor).filter(Boolean));
    return [...s].sort((a, b) => a.localeCompare(b, "es"));
  }, [datos]);

  /* (2026-12-08) Pedido de Ariel: «eliminar todas las cotizaciones que digan
     "Particular" en Gestión de compras, submódulo Cotizaciones». Se sacan de
     esta pestaña (no se borran: son ventas reales con su boleta o factura). El
     reparto del stock y «Por comprar» no cambian. */
  const cotizacionesPublicas = useMemo(() => (datos?.cotizaciones || []).filter((c) => !c.particular), [datos]);
  const cotizaciones = useMemo(() => {
    const lista = cotizacionesPublicas.filter((c) => {
      if (filtroOc && (filtroOc === "con") !== tieneOc(c)) return false;
      if (estado === "pendientes" && (c.estado === "despachada" || c.estado === "sin_items" || c.estado === "cerrada")) return false;
      if (estado === "faltantes" && c.estado !== "parcial" && c.estado !== "sin_stock") return false;
      if (!["pendientes", "faltantes", "todas"].includes(estado) && c.estado !== estado) return false;
      if (vendedor && c.vendedor !== vendedor) return false;
      if (texto && !sinTildes(`#${c.id} ${c.codigo || ""} ${c.oc || ""} ${c.cliente} ${c.rut} ${c.vendedor} ${c.productos.map((p) => `${p.sku} ${p.producto}`).join(" ")}`).includes(texto)) return false;
      return true;
    });
    const cmp = {
      reciente: (a, b) => b.fecha_adjudicada.localeCompare(a.fecha_adjudicada) || b.id - a.id,
      antigua: (a, b) => a.fecha_adjudicada.localeCompare(b.fecha_adjudicada) || a.id - b.id,
      cobertura: (a, b) => a.cobertura - b.cobertura || b.unidades.faltan - a.unidades.faltan,
      falta: (a, b) => b.unidades.faltan - a.unidades.faltan || a.cobertura - b.cobertura,
      neto: (a, b) => b.neto - a.neto,
      cliente: (a, b) => String(a.cliente).localeCompare(String(b.cliente), "es") || b.id - a.id,
    }[orden] || (() => 0);
    return [...lista].sort(cmp);
  }, [cotizacionesPublicas, estado, vendedor, filtroOc, texto, orden]);

  /* «Por comprar». (2026-12-10) Pedido de Ariel: «todo lo que existe en Por
     comprar de tipo Entidad = Particular se debe eliminar». El backend ya no
     manda nada de las particulares (siguen tomando stock); el filtro «Entidad»
     se retiró porque solo quedan las públicas. */
  const comprasEntidad = useMemo(() => (datos?.compras || []).filter((e) => e.falta > 0), [datos]);
  const compras = useMemo(
    () => comprasEntidad.filter((e) => !texto || sinTildes(`${e.sku} ${e.producto} ${e.cotizaciones.map((id) => `#${id}`).join(" ")} ${(e.proveedores || []).map((id) => nombreProveedor.get(id) || "").join(" ")}`).includes(texto)),
    [comprasEntidad, texto, nombreProveedor],
  );
  /* (2026-12-17) «Repartir stock»: por producto del catálogo, las cotizaciones
     que lo tienen por despachar (también las de particulares: toman stock
     aunque no entren en «Por comprar»), en orden de adjudicación. */
  const demandaPorClave = useMemo(() => {
    const m = new Map();
    // El resumen viene con la más reciente arriba: al revés queda el orden del reparto.
    for (const c of [...(datos?.cotizaciones || [])].reverse()) {
      if (c.cerrada) continue;
      for (const p of c.productos) {
        if (!(p.por_despachar > 0) || !p.clave || !p.en_catalogo) continue;
        const l = m.get(p.clave) || [];
        const previa = l.find((x) => x.id === c.id);
        if (previa) {
          previa.pendiente += p.por_despachar;
          previa.asignado += p.asignado;
          previa.manual = previa.manual || !!p.reparto_manual;
        } else {
          l.push({ id: c.id, cliente: c.cliente, oc: c.oc, fecha_adjudicada: c.fecha_adjudicada, particular: !!c.particular, pendiente: p.por_despachar, asignado: p.asignado, manual: !!p.reparto_manual });
        }
        m.set(p.clave, l);
      }
    }
    return m;
  }, [datos]);
  const totalesCompras = useMemo(() => compras.reduce((a, e) => ({ falta: a.falta + e.falta, valor: a.valor + (e.valor_estimado || 0), sinCosto: a.sinCosto + (e.costo ? 0 : 1) }), { falta: 0, valor: 0, sinCosto: 0 }), [compras]);

  /* Consolidado. (2026-12-17, tarde) Pedido de Ariel: «no separes por pedidos,
     sino sepáralo por proveedor. Pero una vez que se apriete Pedido Gestionado,
     se cierre esa fila y luego se cree otra fila para ese proveedor. La
     agrupación entonces es por proveedor pero se deben detallar los pedidos
     asociados». Reemplaza la fila por pedido del 10-12 y la de esa mañana.
     · Pendientes: UNA fila por proveedor con el detalle de sus pedidos (lo que
       falta comprar de UN producto para UNA cotización). Un pedido con varios
       proveedores elegidos sale en la fila de cada uno («también con …»).
     · «Pedido Gestionado» cierra la fila completa: sus pedidos quedan
       gestionados con ese proveedor y con el mismo momento (eso es el cierre).
       Lo que entre después para ese proveedor forma una fila nueva.
     · «Ver gestionados»: una fila por cierre (proveedor + momento). */
  /* (2026-12-14) Reclamo de Ariel: «el consolidado se está separando
     inmediatamente sin que se dé el cierre por el botón». Antes el pedido vivía
     solo mientras a la cotización le faltara el producto: al llegar stock o
     despacharse, desaparecía solo. Ahora el servidor REGISTRA cada pedido al
     aparecer (`datos.pedidos`, estado pendiente/gestionado) y aquí se muestran
     los registrados aunque hoy ya no falte nada («Ya sin faltante», con la
     última cantidad que faltaba). Salen solo con «Pedido Gestionado». Sin la
     migración 20261214 (`pedidos_registro` false) queda el cálculo en vivo. */
  const [verGestionados, setVerGestionados] = useState(false);
  const [marcandoPedido, setMarcandoPedido] = useState(null);
  /* (2026-12-18) Pedido de Ariel: «por defecto aparecen todas abiertas. Esto no
     debe ser, por defecto deben aparecer todas minimizadas». Se guardan las
     filas con el detalle a la vista; las demás (y las nuevas) parten cerradas. */
  const [desplegadas, setDesplegadas] = useState([]);
  const consolidado = useMemo(() => {
    const registro = datos?.pedidos_registro === true;
    const registrados = registro ? datos?.pedidos || [] : [];
    const gestionados = new Map(
      registro
        ? registrados.filter((g) => g.estado === "gestionado").map((g) => [`${g.licitacion_id}|${g.clave}`, { ...g, created_at: g.gestionado_at || g.created_at }])
        : (datos?.pedidos_gestionados || []).map((g) => [`${g.licitacion_id}|${g.clave}`, g]),
    );
    // (2026-12-18) Día en que cada pedido entró al Consolidado (para el filtro por fechas).
    const ingreso = new Map(registrados.map((r) => [`${r.licitacion_id}|${r.clave}`, diaChile(r.created_at)]));
    const cotPorId = new Map((datos?.cotizaciones || []).map((c) => [c.id, c]));
    const proveedorPorId = new Map(proveedores.map((p) => [p.id, p]));
    const compraPorClave = new Map(comprasEntidad.map((e) => [e.clave, e]));
    const validos = (ids) => (ids || []).filter((id) => nombreProveedor.has(id) && proveedorPorId.has(id));
    // Pedidos: cotización × producto. Primero los vivos; después los registrados que ya no están vivos.
    const pedidos = new Map();
    for (const e of comprasEntidad) {
      const provs = validos(e.proveedores);
      if (!provs.length) continue;
      for (const cid of e.cotizaciones || []) {
        const p = (cotPorId.get(cid)?.productos || []).find((x) => x.clave === e.clave);
        const faltaVivo = Number(p?.falta) || 0;
        if (faltaVivo > 0) pedidos.set(`${cid}|${e.clave}`, { cid, e, faltaVivo, cantidad: faltaVivo, provs });
      }
    }
    for (const r of registrados) {
      const k = `${r.licitacion_id}|${r.clave}`;
      if (pedidos.has(k)) continue;
      const p = (cotPorId.get(r.licitacion_id)?.productos || []).find((x) => x.clave === r.clave);
      const viva = compraPorClave.get(r.clave);
      const e = viva || {
        clave: r.clave, sku: r.sku || p?.sku || "", producto: r.producto || p?.producto || r.clave,
        producto_id: p?.producto_id ?? null, costo: p?.costo ?? null, en_catalogo: p ? p.en_catalogo : true, sin_sku: !(r.sku || p?.sku),
      };
      const provs = validos(viva?.proveedores).length ? validos(viva.proveedores) : validos(r.proveedor_ids).length ? validos(r.proveedor_ids) : validos([r.proveedor_id]);
      if (!provs.length) continue;
      const faltaVivo = Number(p?.falta) || 0;
      pedidos.set(k, { cid: r.licitacion_id, e, faltaVivo, cantidad: faltaVivo > 0 ? faltaVivo : Number(r.cantidad) || 0, provs });
    }
    const items = [...pedidos].map(([k, x]) => {
      const gestionado = gestionados.get(k) || null;
      const conCual = gestionado ? validos([gestionado.proveedor_id]) : [];
      return {
        id: k,
        provs: conCual.length ? conCual : x.provs,
        cot: cotPorId.get(x.cid) || { id: x.cid, cliente: "", oc: "", productos: [] },
        e: x.e,
        falta: x.cantidad,
        faltaVivo: x.faltaVivo,
        sinFaltante: !(x.faltaVivo > 0),
        valor: x.e.costo ? Math.round(x.e.costo * x.cantidad) : null,
        gestionado,
        // Sin registro (migración 20261214 sin aplicar) queda la fecha de adjudicación de la cotización.
        ingreso: ingreso.get(k) || diaChile(cotPorId.get(x.cid)?.fecha_adjudicada),
      };
    });
    // Filas: una abierta por proveedor (`p:`) y una por cada cierre (`g:` proveedor + momento).
    const grupos = new Map();
    const sumar = (clave, base, pedido) => {
      const g = grupos.get(clave) || { id: clave, ...base, pedidos: [] };
      g.pedidos.push(pedido);
      grupos.set(clave, g);
    };
    for (const it of items) {
      if (it.gestionado) {
        const pid = it.provs[0];
        const cuando = String(it.gestionado.created_at || "");
        sumar(`g:${pid}|${cuando}`, { proveedor: proveedorPorId.get(pid), cerrada: true, cuando, usuario_email: it.gestionado.usuario_email || "", numero: it.gestionado.numero_pedido ?? null }, { ...it, otros: [] });
      } else {
        for (const pid of it.provs) {
          sumar(`p:${pid}`, { proveedor: proveedorPorId.get(pid), cerrada: false, cuando: "", usuario_email: "", numero: null }, { ...it, otros: it.provs.filter((x) => x !== pid).map((x) => proveedorPorId.get(x)) });
        }
      }
    }
    const filas = [...grupos.values()].map((g) => {
      g.pedidos.sort((a, b) => a.cot.id - b.cot.id || String(a.e.producto).localeCompare(String(b.e.producto), "es"));
      return {
        ...g,
        unidades: g.pedidos.reduce((a, x) => a + (Number(x.falta) || 0), 0),
        valor: g.pedidos.reduce((a, x) => a + (x.valor || 0), 0),
        sinCosto: g.pedidos.filter((x) => !x.valor).length,
        cotizaciones: [...new Set(g.pedidos.map((x) => x.cot.id))],
        productos: new Set(g.pedidos.map((x) => x.e.clave)).size,
        compartidos: g.pedidos.filter((x) => x.otros.length > 0).length,
        // Fechas de la fila: la del cierre, o las de ingreso de sus pedidos.
        dias: g.cerrada ? [diaChile(g.cuando)].filter(Boolean) : [...new Set(g.pedidos.map((x) => x.ingreso).filter(Boolean))].sort(),
      };
    });
    const enRango = (g) => (!consDesde && !consHasta) || g.dias.some((d) => (!consDesde || d >= consDesde) && (!consHasta || d <= consHasta));
    const nombre = (g) => String(g.proveedor.razon_social || "");
    const calza = (g) => !texto || sinTildes(`${nombre(g)} ${g.proveedor.rut || ""} ${g.numero != null ? `pedido ${g.numero} n°${g.numero}` : ""} ${g.pedidos.map((x) => `${x.e.sku} ${x.e.producto} #${x.cot.id} ${x.cot.cliente} ${x.cot.oc || ""}`).join(" ")}`).includes(texto);
    const lista = filas
      .filter((g) => g.cerrada === verGestionados)
      .filter(calza)
      .filter(enRango)
      // Pendientes por proveedor; gestionados, el cierre más reciente primero.
      .sort((a, b) => (verGestionados ? b.cuando.localeCompare(a.cuando) : 0) || nombre(a).localeCompare(nombre(b), "es"));
    return {
      lista,
      total: items.length,
      abiertas: filas.filter((g) => !g.cerrada).length,
      cerradas: filas.filter((g) => g.cerrada).length,
      sinProveedor: comprasEntidad.filter((e) => !(e.proveedores || []).some((id) => nombreProveedor.has(id))).length,
    };
  }, [comprasEntidad, proveedores, nombreProveedor, texto, datos, verGestionados, consDesde, consHasta]);

  const quiebres = useMemo(
    () => (datos?.quiebres || []).filter((x) => !texto || sinTildes(`${x.sku} ${x.producto} ${x.motivo} ${x.cotizaciones.map((c) => `#${c.id} ${c.cliente} ${c.vendedor}`).join(" ")}`).includes(texto)),
    [datos, texto],
  );

  // Productos con despacho pendiente (los que se pueden declarar con quiebre), los que faltan primero.
  const productosPendientes = useMemo(() => {
    const m = new Map();
    for (const c of datos?.cotizaciones || []) {
      if (c.cerrada) continue;
      for (const p of c.productos) {
        if (!(p.por_despachar > 0) || !p.clave) continue;
        const e = m.get(p.clave) || { clave: p.clave, sku: p.sku, producto: p.producto, pendiente: 0, falta: 0, quiebre: false, cotizaciones: [] };
        e.pendiente += p.por_despachar;
        e.falta += p.falta;
        e.quiebre = e.quiebre || !!p.quiebre;
        const previa = e.cotizaciones.find((x) => x.id === c.id);
        if (previa) previa.pendiente += p.por_despachar;
        else e.cotizaciones.push({ id: c.id, vendedor: c.vendedor, pendiente: p.por_despachar });
        m.set(p.clave, e);
      }
    }
    return [...m.values()].sort((a, b) => b.falta - a.falta || b.pendiente - a.pendiente || String(a.producto).localeCompare(String(b.producto), "es"));
  }, [datos]);

  const lista = pestana === "compras" ? compras : pestana === "consolidado" ? consolidado.lista : pestana === "quiebres" ? quiebres : cotizaciones;
  const visibles = lista.slice((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA);
  const k = datos?.kpis;
  const hayFiltros = !!q.trim() || estado !== "pendientes" || !!vendedor || !!filtroOc || orden !== "antigua" || !!desde || !!consDesde || !!consHasta;
  const limpiar = () => { setQ(""); setEstado("pendientes"); setVendedor(""); setFiltroOc(""); setOrden("antigua"); setDesde(""); setConsDesde(""); setConsHasta(""); };

  // Desglose por estado para el KPI de cotizaciones (sobre lo que está en gestión, no sobre lo filtrado).
  const desglose = useMemo(() => {
    const en = cotizacionesPublicas.filter((c) => c.estado !== "despachada" && c.estado !== "sin_items" && c.estado !== "cerrada");
    return { total: en.length, lista: en.filter((c) => c.estado === "lista").length, parcial: en.filter((c) => c.estado === "parcial").length, sin_stock: en.filter((c) => c.estado === "sin_stock").length };
  }, [cotizacionesPublicas]);

  const todasAbiertas = visibles.length > 0 && visibles.every((c) => abiertas.includes(c.id));
  const alternarTodas = () => setAbiertas(todasAbiertas ? [] : visibles.map((c) => c.id));
  const todasDesplegadas = pestana === "consolidado" && visibles.length > 0 && visibles.every((g) => desplegadas.includes(g.id));
  const alternar = (id) => setAbiertas((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  const verFaltantes = (c) => { setPestana("compras"); setQ(`#${c.id}`); };

  /* (2026-12-03) Marcar filas → PDF de productos y cantidades, sin precios. La
     marca sobrevive a la paginación y a los filtros; el PDF sale en el orden
     de la lista filtrada. */
  const conMarcas = pestana === "cotizaciones" || pestana === "compras";
  const claveFila = (x) => (pestana === "compras" ? x.clave || `${x.sku}|${x.producto}` : x.id);
  const marcadasAca = conMarcas ? marcadas[pestana] : [];
  const alternarMarca = (clave) => setMarcadas((prev) => ({ ...prev, [pestana]: prev[pestana].includes(clave) ? prev[pestana].filter((x) => x !== clave) : [...prev[pestana], clave] }));
  const paginaMarcada = conMarcas && visibles.length > 0 && visibles.every((x) => marcadasAca.includes(claveFila(x)));
  const alternarPagina = () => {
    const claves = visibles.map(claveFila);
    setMarcadas((prev) => ({ ...prev, [pestana]: paginaMarcada ? prev[pestana].filter((x) => !claves.includes(x)) : [...new Set([...prev[pestana], ...claves])] }));
  };
  async function generarPdf(filas) {
    if (generandoPdf) return;
    const elegidas = filas || (pestana === "compras" ? compras : cotizaciones).filter((x) => marcadasAca.includes(claveFila(x)));
    if (!elegidas.length) {
      setToast({ type: "warning", message: "Las filas marcadas no están en la lista con los filtros actuales: limpia los filtros o vuelve a marcarlas." });
      return;
    }
    setGenerandoPdf(true);
    try {
      await descargarPdfProductos(pestana === "compras" ? armarPdfPorComprar(elegidas, datos?.hoy) : armarPdfCotizaciones(elegidas, datos?.hoy));
    } catch (err) {
      setToast({ type: "error", message: err?.message || "No se pudo generar el PDF." });
    } finally {
      setGenerandoPdf(false);
    }
  }

  // (2026-12-08) Solicitud de compra en PDF de una fila del Consolidado.
  // (2026-12-17) La fila es un proveedor: el PDF lleva todos sus pedidos,
  // sumando las cantidades cuando el mismo producto va para varias cotizaciones.
  async function pdfSolicitud(g) {
    if (generandoPdf) return;
    setGenerandoPdf(true);
    try {
      const porProducto = new Map();
      for (const x of g.pedidos) {
        const previo = porProducto.get(x.e.clave);
        if (previo) previo.falta += Number(x.falta) || 0;
        else porProducto.set(x.e.clave, { ...x.e, falta: Number(x.falta) || 0 });
      }
      await descargarPdfProductos(armarPdfSolicitudCompra({ id: g.proveedor.id, proveedor: g.proveedor, numero: g.numero, productos: [...porProducto.values()] }, datos?.hoy));
    } catch (err) {
      setToast({ type: "error", message: err?.message || "No se pudo generar el PDF de la solicitud de compra." });
    } finally {
      setGenerandoPdf(false);
    }
  }

  /* (2026-12-03) Ticket de postventa de una cotización: se pide el contexto de
     Postventa (categorías, vendedores) y se abre su ventana con el cliente y la
     cotización ya elegidos. */
  async function abrirTicket(c, producto = null) {
    if (abriendoTicket) return;
    setAbriendoTicket(c.id);
    try {
      const contexto = await api.get("/postventa/contexto");
      if (contexto?.listo === false) setToast({ type: "warning", message: contexto.mensaje || "El módulo de Postventa todavía no está disponible." });
      else setTicket({ cotizacion: c, contexto, producto });
    } catch (err) {
      setToast({ type: "error", message: err?.message || "No se pudo abrir el ticket de postventa." });
    } finally {
      setAbriendoTicket(null);
    }
  }

  /* (2026-12-10) Pedido de Ariel: en «Por comprar», elegir un producto y
     levantar un ticket de postventa que queda a cargo de quien CREÓ la
     cotización. Si el producto está en varias cotizaciones, primero se elige
     cuál (cada una tiene su cliente y su creador). */
  const [ticketProducto, setTicketProducto] = useState(null); // { producto, opciones: [cotización] }
  function ticketDesdeCompra(e) {
    const porId = new Map((datos?.cotizaciones || []).map((c) => [c.id, c]));
    const opciones = (e.cotizaciones || []).map((id) => porId.get(id)).filter(Boolean);
    if (!opciones.length) { setToast({ type: "warning", message: "No se encontró la cotización de este producto: actualiza la página." }); return; }
    if (opciones.length === 1) abrirTicket(opciones[0], e);
    else setTicketProducto({ producto: e, opciones });
  }

  /* (2026-12-17) «Pedido Gestionado» cierra la fila del proveedor: todos sus
     pedidos quedan gestionados con él en un solo cierre. Si alguno también
     está con otro proveedor, primero se pregunta: al cerrarlo aquí sale de la
     fila del otro. «Deshacer» devuelve a pendientes todos los del cierre. */
  const [confirmarCierre, setConfirmarCierre] = useState(null); // fila con pedidos compartidos, a la espera de la decisión
  function gestionarFila(g, cuales = null) {
    if (!cuales && g.compartidos > 0) { setConfirmarCierre(g); return; }
    setConfirmarCierre(null);
    marcarFila(g, cuales || g.pedidos, true);
  }
  async function marcarFila(g, pedidosFila, gestionado) {
    if (marcandoPedido || !pedidosFila.length) return;
    setMarcandoPedido(g.id);
    try {
      const proveedorId = gestionado ? g.proveedor.id : null;
      const r = await api.put("/gestion-compras/pedidos-gestionados/lote", {
        proveedor_id: proveedorId,
        gestionado,
        // Ya sin faltante: no se manda cantidad y queda la registrada.
        pedidos: pedidosFila.map((x) => ({ licitacion_id: x.cot.id, clave: x.e.clave, sku: x.e.sku, producto: x.e.producto, ...(x.faltaVivo > 0 ? { cantidad: x.falta } : {}) })),
      });
      const cuando = r?.gestionado_at || new Date().toISOString();
      const usuario = r?.usuario_email || null;
      const numero = gestionado ? r?.numero_pedido ?? null : null; // (2026-12-17) N° correlativo del cierre
      const llave = (p) => `${p.licitacion_id}|${p.clave}`;
      const tocados = new Set(pedidosFila.map((x) => `${x.cot.id}|${x.e.clave}`));
      setDatos((prev) => {
        if (!prev) return prev;
        const resto = (prev.pedidos_gestionados || []).filter((p) => !tocados.has(llave(p)));
        const marcas = gestionado ? pedidosFila.map((x) => ({ licitacion_id: x.cot.id, clave: x.e.clave, proveedor_id: proveedorId, usuario_email: usuario, created_at: cuando, numero_pedido: numero })) : [];
        // Con el registro (2026-12-14) el pedido cambia de estado y sigue en la lista de registrados.
        const registrados = new Set((prev.pedidos || []).map(llave));
        const pedidos = (prev.pedidos || []).map((p) => (tocados.has(llave(p)) ? { ...p, estado: gestionado ? "gestionado" : "pendiente", proveedor_id: proveedorId, usuario_email: gestionado ? usuario : null, gestionado_at: gestionado ? cuando : null, numero_pedido: numero } : p));
        if (gestionado) {
          for (const x of pedidosFila) {
            if (registrados.has(`${x.cot.id}|${x.e.clave}`)) continue;
            pedidos.push({ licitacion_id: x.cot.id, clave: x.e.clave, sku: x.e.sku, producto: x.e.producto, cantidad: x.falta, proveedor_id: proveedorId, proveedor_ids: x.provs, estado: "gestionado", usuario_email: usuario, created_at: cuando, gestionado_at: cuando, numero_pedido: numero });
          }
        }
        return { ...prev, pedidos, pedidos_gestionados: [...resto, ...marcas] };
      });
      const n = pedidosFila.length;
      const razon = g.proveedor.razon_social || `Proveedor ${g.proveedor.id}`;
      setToast({
        type: "success",
        message: gestionado
          ? `Pedido${numero != null ? ` N° ${numero}` : ""} a «${razon}» gestionado. Lo que entre después para este proveedor formará una fila nueva.`
          : `Pedido${g.numero != null ? ` N° ${g.numero}` : ""} deshecho: ${n === 1 ? "su producto volvió" : `sus ${n} productos volvieron`} a quedar pendiente${n === 1 ? "" : "s"}.`,
      });
    } catch (err) {
      setToast({ type: "error", message: err?.message || "No se pudo guardar el pedido." });
    } finally {
      setMarcandoPedido(null);
    }
  }
  const alternarDetalle = (id) => setDesplegadas((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  /* Proveedores de un producto: se guarda al marcar; si el servidor rechaza, vuelve a como estaba. */
  const ponerProveedores = (clave, ids) => setDatos((prev) => (prev ? { ...prev, compras: prev.compras.map((x) => (x.clave === clave ? { ...x, proveedores: ids } : x)) } : prev));
  async function cambiarProveedores(e, ids) {
    const antes = e.proveedores || [];
    ponerProveedores(e.clave, ids);
    try {
      await api.put("/gestion-compras/proveedores", { clave: e.clave, sku: e.sku, producto: e.producto, producto_id: e.producto_id, proveedor_ids: ids });
    } catch (err) {
      ponerProveedores(e.clave, antes);
      setToast({ type: "error", message: err?.message || "No se pudieron guardar los proveedores del producto." });
    }
  }
  async function crearProveedor(razon, e) {
    try {
      const p = await api.post("/gestion-compras/proveedores", { razon_social: razon });
      setDatos((prev) => (prev && !prev.proveedores.some((x) => x.id === p.id) ? { ...prev, proveedores: [...prev.proveedores, p].sort((a, b) => String(a.razon_social).localeCompare(String(b.razon_social), "es")) } : prev));
      if (!(e.proveedores || []).includes(p.id)) await cambiarProveedores(e, [...(e.proveedores || []), p.id]);
      setToast({ type: "success", message: p.existia ? `«${p.razon_social}» ya existía: quedó elegido para el producto.` : `Proveedor «${p.razon_social}» creado. Completa sus datos en Proveedores.` });
    } catch (err) {
      setToast({ type: "error", message: err?.message || "No se pudo crear el proveedor." });
    }
  }

  async function bajarRespaldo(x) {
    try {
      const r = await api.get(`/gestion-compras/quiebres/${x.id}/respaldo`);
      if (r?.url) window.open(r.url, "_blank", "noopener");
    } catch (err) {
      setToast({ type: "error", message: err?.message || "No se pudo abrir el respaldo." });
    }
  }
  async function quitarQuiebre() {
    const x = quiebreAQuitar;
    setQuiebreAQuitar(null);
    if (!x) return;
    try {
      await api.post(`/gestion-compras/quiebres/${x.id}/quitar`, {});
      setToast({ type: "success", message: `Se quitó el quiebre de stock de «${x.producto}».` });
      cargar();
    } catch (err) {
      setToast({ type: "error", message: err?.message || "No se pudo quitar el quiebre." });
    }
  }

  const exportar = () => {
    const hoy = (datos?.hoy || new Date().toISOString().slice(0, 10)).replace(/-/g, "");
    const nombres = (ids) => (ids || []).map((id) => nombreProveedor.get(id)).filter(Boolean).join(" / ");
    if (pestana === "compras") {
      descargarCSV(
        `por-comprar-${hoy}.csv`,
        ["SKU", "Producto", "Por despachar", "Stock", "Falta comprar", "Costo neto", "Valor estimado", "Proveedores", "Cotizaciones"],
        compras.map((e) => [e.sku || "Sin SKU", e.producto, e.por_despachar, e.stock ?? "", e.falta, e.costo ?? "", e.valor_estimado ?? "", nombres(e.proveedores), e.cotizaciones.map((id) => `#${id}`).join(" ")]),
      );
      return;
    }
    if (pestana === "consolidado") {
      descargarCSV(
        `consolidado-compras-${hoy}.csv`,
        ["Proveedor", "RUT", "Cotización", "Cliente", "OC", "SKU", "Producto", "Falta comprar", "Costo neto", "Valor estimado", "Gestionado", "N° pedido"],
        consolidado.lista.flatMap((g) => g.pedidos.map((x) => [g.proveedor.razon_social || `Proveedor ${g.proveedor.id}`, g.proveedor.rut || "", `#${x.cot.id}`, x.cot.cliente || "", x.cot.oc || "", x.e.sku || "Sin SKU", x.e.producto, x.falta, x.e.costo ?? "", x.valor ?? "", g.cerrada ? `Sí (${fechaCL(g.cuando)})` : "No", g.numero ?? ""])),
      );
      return;
    }
    descargarCSV(
      `cotizaciones-vs-stock-${hoy}.csv`,
      ["Cotización", "Código", "OC", "Entidad", "Cliente", "RUT", "Vendedor", "Adjudicada", "Estado", "Cobertura %", "SKU", "Producto", "Cotizado", "Despachado", "Por despachar", "Stock", "Asignado", "Falta", "Costo neto"],
      cotizaciones.flatMap((c) => c.productos.map((p) => [c.id, c.codigo || "", c.oc || "", c.particular ? "Particular" : "Pública", c.cliente, c.rut, c.vendedor, fechaCL(c.fecha_adjudicada), (ESTADOS[c.estado] || ESTADOS.sin_items).texto, c.cobertura, p.sku || "Sin SKU", p.producto, p.cotizado, p.despachado, p.por_despachar, p.stock ?? "", p.asignado, p.falta, p.costo ?? ""])),
    );
  };

  const tituloExportar = {
    compras: "Descargar la lista de compras en CSV (Excel)",
    consolidado: "Descargar el consolidado por proveedor, con el detalle de sus pedidos, en CSV (Excel)",
    quiebres: "Descargar los quiebres de stock en CSV (Excel)",
    cotizaciones: "Descargar el detalle por producto de las cotizaciones filtradas en CSV (Excel)",
  }[pestana];
  const sinProveedoresListo = datos?.proveedores_listo === false;

  return (
    <div className="page gestion-compras">
      {toast && <Toast type={toast.type} message={toast.message} onClose={() => setToast(null)} />}
      {vistaCot && <VistaRapidaCotizacion id={vistaCot} onCerrar={() => setVistaCot(null)} />}
      {ticket && (
        <NuevaSolicitudPostventa
          contexto={ticket.contexto}
          inicial={ticket.cotizacion.rut ? {
            cliente: { rut: ticket.cotizacion.rut, nombre: ticket.cotizacion.cliente },
            licitacion_id: ticket.cotizacion.id,
            ...(ticket.producto ? {
              responsable: "creador_cotizacion",
              creador: ticket.cotizacion.creado_por || "",
              productos: [{ sku: ticket.producto.sku || null, nombre: ticket.producto.producto, cantidad: null }],
            } : {}),
          } : null}
          onCerrar={() => setTicket(null)}
          onCreada={(s, despacho) => {
            setTicket(null);
            setToast({ type: despacho && !despacho.ok ? "warning" : "success", message: (s ? `Ticket de postventa N° ${s.id} levantado para la cotización #${ticket.cotizacion.id}${s.vendedor_email ? `: responsable ${quien(s.vendedor_email)}` : ""}. Lo sigues en Postventa.` : "Ticket de postventa levantado.") + (despacho?.texto || "") });
          }}
        />
      )}
      {ticketProducto && (
        <div className="gc-elegir-cot-fondo" onMouseDown={(ev) => { if (ev.target === ev.currentTarget) setTicketProducto(null); }} style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,.55)", zIndex: 10500, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
          <div role="dialog" aria-modal="true" aria-label="Elegir la cotización del ticket" style={{ background: "var(--surface, #fff)", borderRadius: 14, width: "min(520px, 100%)", maxHeight: "80vh", overflowY: "auto", padding: 18, boxShadow: "0 20px 50px rgba(15,23,42,.3)" }}>
            <div style={{ display: "flex", alignItems: "flex-start", gap: 10, marginBottom: 6 }}>
              <MessageSquareWarning size={18} style={{ color: "var(--primary, #0f766e)", flexShrink: 0, marginTop: 2 }} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 700 }}>Ticket de postventa</div>
                <div style={{ fontSize: 12.5, color: "var(--text-muted)", overflowWrap: "anywhere" }}>«{ticketProducto.producto.producto}» está en {ticketProducto.opciones.length} cotizaciones. ¿Para cuál es el ticket? Queda a cargo de quien creó esa cotización.</div>
              </div>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setTicketProducto(null)} aria-label="Cerrar"><X size={14} /></button>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 10 }}>
              {ticketProducto.opciones.map((c) => {
                const p = (c.productos || []).find((x) => x.clave === ticketProducto.producto.clave);
                return (
                  <button key={c.id} type="button" className="btn btn-secondary" disabled={abriendoTicket !== null} onClick={() => { const e = ticketProducto.producto; setTicketProducto(null); abrirTicket(c, e); }} style={{ justifyContent: "flex-start", textAlign: "left", height: "auto", padding: "8px 12px", display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 2 }}>
                    <span style={{ fontWeight: 700 }}>#{c.id} · {c.cliente || "Sin cliente"}</span>
                    <span style={{ fontSize: 12, color: "var(--text-muted)", fontWeight: 400 }}>{[c.oc ? `OC ${c.oc}` : null, p ? `falta ${num(p.falta)} de ${num(p.por_despachar)} por despachar` : null, c.creado_por ? `creada por ${c.creado_por}` : c.vendedor ? `vendedor ${c.vendedor}` : null].filter(Boolean).join(" · ")}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
      {confirmarCierre && (() => {
        const g = confirmarCierre;
        const razon = g.proveedor.razon_social || `Proveedor ${g.proveedor.id}`;
        const compartidos = g.pedidos.filter((x) => x.otros.length > 0);
        const propios = g.pedidos.filter((x) => x.otros.length === 0);
        return (
          <div className="gc-elegir-prov-fondo" onMouseDown={(ev) => { if (ev.target === ev.currentTarget) setConfirmarCierre(null); }} style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,.55)", zIndex: 10500, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
            <div role="dialog" aria-modal="true" aria-label="Productos que también están con otro proveedor" style={{ background: "var(--surface, #fff)", borderRadius: 14, width: "min(520px, 100%)", maxHeight: "80vh", overflowY: "auto", padding: 18, boxShadow: "0 20px 50px rgba(15,23,42,.3)" }}>
              <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
                <Building2 size={18} style={{ color: "var(--primary, #0f766e)", flexShrink: 0, marginTop: 2 }} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 700 }}>{compartidos.length === 1 ? "Un producto también está" : `${num(compartidos.length)} productos también están`} con otro proveedor</div>
                  <div style={{ fontSize: 12.5, color: "var(--text-muted)", overflowWrap: "anywhere" }}>Si {compartidos.length === 1 ? "lo" : "los"} cierras con «{razon}», {compartidos.length === 1 ? "sale" : "salen"} de la fila del otro proveedor.</div>
                </div>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirmarCierre(null)} aria-label="Cerrar"><X size={14} /></button>
              </div>
              <div className="gc-compartidos">
                {compartidos.map((x) => (
                  <div key={x.id} className="gc-compartido">
                    <span className="gc-fuerte">#{x.cot.id}</span> · {x.e.producto}
                    <span className="gc-prov-rut">También con {x.otros.map((p) => p.razon_social || `Proveedor ${p.id}`).join(", ")}</span>
                  </div>
                ))}
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8, justifyContent: "flex-end", marginTop: 14 }}>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirmarCierre(null)}>Cancelar</button>
                {propios.length > 0 && (
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => gestionarFila(g, propios)} title={`Cierra el pedido solo con los productos que no tienen otro proveedor; ${compartidos.length === 1 ? "el otro queda pendiente" : "los otros quedan pendientes"} en una fila nueva`}>
                    Cerrar solo {propios.length === 1 ? "el que es" : `los ${num(propios.length)} que son`} únicamente de este proveedor
                  </button>
                )}
                <button type="button" className="btn btn-primary btn-sm" onClick={() => gestionarFila(g, g.pedidos)}>
                  <PackageCheck size={13} /> Cerrar con {g.pedidos.length === 1 ? "el producto" : `los ${num(g.pedidos.length)} productos`}
                </button>
              </div>
            </div>
          </div>
        );
      })()}
      <ConfirmModal
        open={quiebreAQuitar !== null}
        title="¿Quitar este quiebre de stock?"
        message={`«${quiebreAQuitar?.producto || ""}» saldrá de la pestaña «Quiebres de stock». Los avisos ya enviados a los vendedores no se retiran.`}
        confirmText="Quitar"
        confirmTone="danger"
        onConfirm={quitarQuiebre}
        onCancel={() => setQuiebreAQuitar(null)}
      />
      {reparto && (
        <ModalReparto
          producto={reparto}
          lineas={demandaPorClave.get(reparto.clave) || []}
          onCerrar={() => setReparto(null)}
          onGuardado={(automatico) => {
            setToast({ type: "success", message: automatico ? `«${reparto.producto}» vuelve a repartirse por orden de adjudicación.` : `Reparto de «${reparto.producto}» guardado.` });
            setReparto(null);
            cargar();
          }}
        />
      )}
      {modalQuiebre && (
        <ModalQuiebre
          productos={productosPendientes}
          onCerrar={() => setModalQuiebre(false)}
          onDeclarado={(r, p) => {
            setModalQuiebre(false);
            // (2026-11-09) El aviso va por campana y por correo (con el respaldo adjunto).
            const correos = Number(r?.correos) || 0;
            const fallidos = Number(r?.correos_fallidos) || 0;
            const detalleCorreo = correos || fallidos
              ? ` ${correos ? `Salió${correos === 1 ? "" : "eron"} ${correos} correo${correos === 1 ? "" : "s"}` : "No salió ningún correo"}${fallidos ? ` (${fallidos} con error: revisa Monitoreo del sistema)` : ""}.`
              : "";
            setToast({
              type: fallidos ? "warning" : "success",
              message: `Quiebre de stock declarado para «${p.producto}». ${r?.avisados ? `Se avisó en la campana a ${r.avisados === 1 ? "1 vendedor" : `los vendedores de ${r.avisados} cotizaciones`}.${detalleCorreo}` : "No había vendedores a quienes avisar."}`,
            });
            setQ("");
            setPestana("quiebres");
            cargar();
          }}
        />
      )}

      <div className="page-header gc-cabecera">
        <div className="gc-cabecera-texto">
          <h1 className="page-title">Gestión de compras</h1>
          <p className="page-subtitle">
            {soloPropias
              ? <>Tus cotizaciones adjudicadas desde el {fechaCL(datos?.inicio || "2026-10-16")}: lo que falta despachar de cada producto y cuánto cubre el stock (se reparte por orden de adjudicación, la más antigua primero).</>
              : <>Cotizaciones adjudicadas desde el {fechaCL(datos?.inicio || "2026-10-16")}: lo que falta despachar de cada producto frente al stock del inventario.
            El stock se reparte por orden de adjudicación (la más antigua primero); lo que no alcanza queda en «Por comprar».</>}
          </p>
        </div>
        <div className="page-actions gc-acciones">
          {!soloPropias && <button
            type="button" className="btn btn-secondary btn-quiebre" onClick={() => setModalQuiebre(true)} disabled={!datos || datos.quiebres_listo === false}
            title={datos?.quiebres_listo === false ? "Falta aplicar la migración 20261106_gestion_compras_proveedores_quiebres.sql" : "Declarar que un producto por despachar está en quiebre de stock y avisar a los vendedores"}
          >
            <PackageX size={14} /> Declarar quiebre de stock
          </button>}
          <button type="button" className="btn btn-secondary" onClick={exportar} disabled={!lista.length} title={tituloExportar}>
            <Download size={14} /> Exportar
          </button>
          <button type="button" className="btn btn-secondary" onClick={cargar} disabled={cargando}>
            <RefreshCw size={14} className={cargando ? "spin" : ""} /> Actualizar
          </button>
        </div>
      </div>

      {error && <div className="gc-error">{error}</div>}

      <div className="gc-kpis">
        <button type="button" className="gc-kpi gc-kpi-primario" onClick={() => { setPestana("cotizaciones"); setEstado("pendientes"); }} title="Ver las cotizaciones por despachar">
          <div className="gc-kpi-label"><ClipboardList size={14} /> Por despachar</div>
          <div className="gc-kpi-valor">{num(desglose.total)}</div>
          <div className="gc-kpi-sub">cotizaciones adjudicadas con despacho pendiente</div>
          <div className="gc-kpi-chips">
            <span className="gc-chip gc-tono-ok">{num(desglose.lista)} completas</span>
            <span className="gc-chip gc-tono-medio">{num(desglose.parcial)} parciales</span>
            <span className="gc-chip gc-tono-bajo">{num(desglose.sin_stock)} sin stock</span>
          </div>
        </button>
        <div className="gc-kpi gc-kpi-cobertura">
          <div className="gc-kpi-label"><Boxes size={14} /> Cobertura de stock</div>
          <div className="gc-kpi-fila">
            <Anillo valor={k?.cobertura ?? 100} />
            <div className="gc-kpi-fila-texto">
              <div className={`gc-kpi-valor gc-tono-${tono(k?.cobertura ?? 100)}`}>{k ? pct(k.cobertura) : "—"}</div>
              <div className="gc-kpi-sub">{num((k?.unidades_por_despachar ?? 0) - (k?.unidades_faltan ?? 0))} de {num(k?.unidades_por_despachar ?? 0)} unidades con stock</div>
            </div>
          </div>
        </div>
        {!soloPropias && <>
        <button type="button" className="gc-kpi gc-kpi-rojo" onClick={() => setPestana("compras")} title="Ver lo que hay que comprar">
          <div className="gc-kpi-label"><PackageX size={14} /> Unidades por comprar</div>
          <div className={`gc-kpi-valor ${k?.unidades_faltan ? "gc-tono-bajo" : ""}`}>{num(k?.unidades_faltan ?? 0)}</div>
          <div className="gc-kpi-sub">en {num(k?.skus_por_comprar ?? 0)} producto{k?.skus_por_comprar === 1 ? "" : "s"} distinto{k?.skus_por_comprar === 1 ? "" : "s"}</div>
        </button>
        <div className="gc-kpi gc-kpi-ambar">
          <div className="gc-kpi-label"><Wallet size={14} /> Valor estimado de compra</div>
          <div className="gc-kpi-valor gc-kpi-valor-monto">{clp(k?.valor_por_comprar ?? 0)}</div>
          <div className="gc-kpi-sub">a costo neto del catálogo{k?.sin_costo ? ` · ${num(k.sin_costo)} producto${k.sin_costo === 1 ? "" : "s"} sin costo` : ""}</div>
        </div>
        </>}
      </div>

      {(datos?.avisos || []).length > 0 && (
        <div className="gc-aviso">
          <AlertTriangle size={16} />
          <ul>{datos.avisos.map((a, i) => <li key={i}>{a}</li>)}</ul>
        </div>
      )}

      <div className="pagos-tabs" role="tablist" aria-label="Vista de Gestión de compras">
        {[
          { value: "cotizaciones", label: "Cotizaciones", n: cotizaciones.length, Icono: ClipboardList },
          { value: "compras", label: "Por comprar", n: compras.length, Icono: ShoppingCart },
          { value: "consolidado", label: "Consolidado Compras", n: consolidado.abiertas, Icono: Building2 },
          { value: "quiebres", label: "Quiebres de stock", n: quiebres.length, Icono: PackageX },
        ].filter((p) => !soloPropias || p.value === "cotizaciones").map((p) => (
          <button key={p.value} type="button" role="tab" aria-selected={pestana === p.value} className={pestana === p.value ? "activo" : ""} onClick={() => setPestana(p.value)}>
            <p.Icono size={15} /> {p.label} <span className="pagos-tab-n">{num(p.n)}</span>
          </button>
        ))}
      </div>

      <div className="filter-bar gc-filtros">
        <div className="filter-field gc-filtro-buscar">
          <label className="filter-label">Buscar</label>
          <span className="gc-buscar">
            <Search size={14} />
            <input
              className="input" value={q} onChange={(e) => setQ(e.target.value)}
              placeholder={{ compras: "SKU, producto, proveedor o #cotización…", consolidado: "Proveedor, SKU, producto o #cotización…", quiebres: "SKU, producto, cliente o vendedor…" }[pestana] || "Cotización, OC, cliente, vendedor, SKU…"}
            />
          </span>
        </div>
        {/* (2026-12-18) Rango de fechas del Consolidado. */}
        {pestana === "consolidado" && (
          <>
            <div className="filter-field gc-filtro-fecha" title={verGestionados ? "Pedidos marcados «Pedido Gestionado» desde este día" : "Proveedores con algún producto que entró al Consolidado desde este día"}>
              <label className="filter-label">{verGestionados ? "Gestionados desde" : "Ingresados desde"}</label>
              <span className="gc-fecha">
                <CalendarDays size={14} />
                <DateFilter value={consDesde} onChange={setConsDesde} placeholder="Desde" maxDate={consHasta ? new Date(`${consHasta}T00:00:00`) : datos?.hoy ? new Date(`${datos.hoy}T00:00:00`) : undefined} className="input" />
              </span>
            </div>
            <div className="filter-field gc-filtro-fecha" title={verGestionados ? "Pedidos marcados «Pedido Gestionado» hasta este día" : "Proveedores con algún producto que entró al Consolidado hasta este día"}>
              <label className="filter-label">Hasta</label>
              <span className="gc-fecha">
                <CalendarDays size={14} />
                <DateFilter value={consHasta} onChange={setConsHasta} placeholder="Hasta" minDate={consDesde ? new Date(`${consDesde}T00:00:00`) : undefined} maxDate={datos?.hoy ? new Date(`${datos.hoy}T00:00:00`) : undefined} className="input" />
              </span>
            </div>
          </>
        )}
        {pestana === "cotizaciones" && (
          <>
            <div className="filter-field gc-filtro gc-filtro-oc">
              <label className="filter-label">Orden de compra</label>
              <DropdownSelect value={filtroOc} onChange={setFiltroOc} minWidth={170} style={{ width: "100%" }} options={FILTRO_OC} />
            </div>
            <div className="filter-field gc-filtro">
              <label className="filter-label">Stock</label>
              <DropdownSelect
                value={estado} onChange={setEstado} minWidth={180} style={{ width: "100%" }}
                options={[
                  { value: "pendientes", label: "Por despachar" },
                  { value: "faltantes", label: "Con faltantes", detalle: "Parciales y sin stock" },
                  { value: "lista", label: "Stock completo", color: "#16a34a" },
                  { value: "parcial", label: "Stock parcial", color: "#ca8a04" },
                  { value: "sin_stock", label: "Sin stock", color: "#dc2626" },
                  { value: "despachada", label: "Despachadas" },
                  { value: "cerrada", label: "Cierre forzado", detalle: "No toman stock ni entran en Por comprar" },
                  { value: "todas", label: "Todas" },
                ]}
              />
            </div>
            {vendedores.length > 1 && (
              <div className="filter-field gc-filtro">
                <label className="filter-label">Vendedor</label>
                <DropdownSelect value={vendedor} onChange={setVendedor} minWidth={180} style={{ width: "100%" }} options={[{ value: "", label: "Todos" }, ...vendedores.map((v) => ({ value: v, label: v }))]} />
              </div>
            )}
            <div className="filter-field gc-filtro">
              <label className="filter-label">Ordenar por</label>
              <DropdownSelect value={orden} onChange={setOrden} minWidth={200} style={{ width: "100%" }} options={ORDENES} />
            </div>
            <div className="filter-field gc-filtro-fecha">
              <label className="filter-label">Adjudicadas desde</label>
              <span className="gc-fecha">
                <CalendarDays size={14} />
                <DateFilter value={desde} onChange={setDesde} placeholder="Desde el inicio" minDate={new Date(`${datos?.inicio || "2026-10-16"}T00:00:00`)} maxDate={datos?.hoy ? new Date(`${datos.hoy}T00:00:00`) : undefined} className="input" />
              </span>
            </div>
          </>
        )}
        <div className="gc-filtros-extremo">
          {conMarcas && lista.length > 0 && (
            <>
              <button
                type="button" className="btn btn-secondary btn-sm btn-pdf-productos" onClick={() => generarPdf()} disabled={!marcadasAca.length || generandoPdf}
                title={marcadasAca.length ? "Genera un PDF con los productos y sus cantidades de las filas marcadas, sin precios" : "Marca una o más filas con su casilla para generar el PDF de productos (sin precios)"}
              >
                <FileDown size={14} /> {generandoPdf ? "Generando…" : `PDF de productos${marcadasAca.length ? ` (${num(marcadasAca.length)})` : ""}`}
              </button>
              {marcadasAca.length > 0 && (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setMarcadas((prev) => ({ ...prev, [pestana]: [] }))} title="Quitar todas las marcas">
                  <X size={13} /> Desmarcar
                </button>
              )}
            </>
          )}
          {pestana === "consolidado" && (consolidado.cerradas > 0 || verGestionados) && (
            <button type="button" className={`btn btn-sm ${verGestionados ? "btn-primary" : "btn-secondary"}`} onClick={() => { setVerGestionados(!verGestionados); setPagina(1); }} title={verGestionados ? "Volver a los proveedores con compras pendientes" : "Ver los pedidos ya gestionados: una fila por cada cierre, el más reciente primero"}>
              <PackageCheck size={14} /> {verGestionados ? `Volver a pendientes (${num(consolidado.abiertas)})` : `Ver gestionados (${num(consolidado.cerradas)})`}
            </button>
          )}
          {pestana === "consolidado" && visibles.length > 0 && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setDesplegadas(todasDesplegadas ? desplegadas.filter((id) => !visibles.some((g) => g.id === id)) : [...new Set([...desplegadas, ...visibles.map((g) => g.id)])])} title={todasDesplegadas ? "Contraer el detalle de todas las filas de esta página" : "Desplegar el detalle de todas las filas de esta página"}>
              {todasDesplegadas ? <ChevronsDownUp size={14} /> : <ChevronsUpDown size={14} />} {todasDesplegadas ? "Contraer todo" : "Expandir todo"}
            </button>
          )}
          {pestana === "cotizaciones" && visibles.length > 0 && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={alternarTodas} title={todasAbiertas ? "Contraer el detalle de todas las filas de esta página" : "Desplegar el detalle de todas las filas de esta página"}>
              {todasAbiertas ? <ChevronsDownUp size={14} /> : <ChevronsUpDown size={14} />} {todasAbiertas ? "Contraer todo" : "Expandir todo"}
            </button>
          )}
          <BotonLimpiarFiltros hay={hayFiltros} onLimpiar={limpiar} />
        </div>
      </div>

      {pestana === "cotizaciones" && (
        <div className="gc-leyenda">
          <span className="gc-leyenda-item gc-tono-ok"><i /> Stock completo (100 %)</span>
          <span className="gc-leyenda-item gc-tono-medio"><i /> Stock parcial (50–99 %)</span>
          <span className="gc-leyenda-item gc-tono-bajo"><i /> Sin stock o bajo 50 %</span>
          <span className="gc-leyenda-nota">La cobertura se mide en unidades por despachar.</span>
        </div>
      )}
      {pestana === "compras" && (
        <div className="gc-leyenda">
          <span className="gc-leyenda-nota">
            {sinProveedoresListo
              ? "Para elegir proveedores falta aplicar la migración 20261106_gestion_compras_proveedores_quiebres.sql."
              : "En «Proveedores» elige a quién se le va a comprar cada producto (puede ser más de uno): se guarda al marcar y arma la pestaña «Consolidado Compras». Cuando el stock no alcanza para todas las cotizaciones, «Repartir stock» (columna Cotizaciones) deja decidir a cuál va; sin decisión va a la adjudicada primero."}
          </span>
        </div>
      )}
      {pestana === "consolidado" && (
        <div className="gc-leyenda">
          <span className="gc-leyenda-nota">
            Una fila por proveedor con el detalle de lo que falta comprar de cada producto para cada cotización. «Pedido Gestionado» cierra la fila completa y le da un número correlativo de pedido; lo que entre después para ese proveedor forma una fila nueva. Un producto con varios proveedores aparece en la fila de cada uno hasta que se gestiona con alguno.
            {datos?.pedidos_gestionados_listo === false && " Para marcar pedidos gestionados falta aplicar la migración 20261210_gestion_compras_pedidos_gestionados.sql."}
            {datos?.pedidos_gestionados_listo !== false && datos?.pedidos_registro === false && " Para que los pedidos no salgan solos de la lista falta aplicar la migración 20261214_gestion_compras_pedidos_registro.sql."}
            {consolidado.sinProveedor > 0 && <> <button type="button" className="gc-enlace" onClick={() => setPestana("compras")}>{num(consolidado.sinProveedor)} producto{consolidado.sinProveedor === 1 ? "" : "s"} por comprar todavía no tiene{consolidado.sinProveedor === 1 ? "" : "n"} proveedor</button>.</>}
          </span>
        </div>
      )}
      {pestana === "quiebres" && (
        <div className="gc-leyenda">
          <span className="gc-leyenda-nota">Productos con quiebre de stock declarado. Cada quiebre sale solo de esta lista cuando sus cotizaciones quedan despachadas.</span>
        </div>
      )}

      <div className="surface gc-superficie">
        {cargando && !datos ? (
          <div className="gc-cargando"><RefreshCw size={16} className="spin" /> Cargando cotizaciones, guías y stock…</div>
        ) : !lista.length ? (
          pestana === "compras"
            ? comprasEntidad.length
              ? <Vacio icono={<Search size={30} />} titulo="Ningún producto calza con la búsqueda." detalle="Prueba con otro SKU, nombre, proveedor o #cotización." />
              : <Vacio icono={<PackageCheck size={30} />} titulo="No hay nada que comprar." detalle="El stock del inventario alcanza para todo lo adjudicado a entidades públicas." />
            : pestana === "consolidado"
              ? consolidado.total
                ? <Vacio icono={!texto && !verGestionados ? <PackageCheck size={30} /> : <Search size={30} />} titulo={texto ? "Ningún proveedor, cotización ni producto calza con la búsqueda." : consDesde || consHasta ? (verGestionados ? "Ningún pedido se gestionó en esas fechas." : "Ningún producto entró al Consolidado en esas fechas.") : verGestionados ? "No hay pedidos gestionados." : "No queda nada pendiente: todo está gestionado."} />
                : <Vacio icono={<Building2 size={30} />} titulo="Todavía no hay proveedores elegidos." detalle={sinProveedoresListo ? "Falta aplicar la migración 20261106_gestion_compras_proveedores_quiebres.sql." : "En «Por comprar», elige uno o más proveedores para cada producto y aquí aparecerá el consolidado."}>
                    {!sinProveedoresListo && <button type="button" className="btn btn-secondary btn-sm" onClick={() => setPestana("compras")} style={{ marginTop: 6 }}><ShoppingCart size={13} /> Ir a Por comprar</button>}
                  </Vacio>
              : pestana === "quiebres"
                ? (datos?.quiebres || []).length
                  ? <Vacio icono={<Search size={30} />} titulo="Ningún quiebre calza con la búsqueda." />
                  : <Vacio icono={<PackageCheck size={30} />} titulo="No hay quiebres de stock declarados." detalle={datos?.quiebres_listo === false ? "Falta aplicar la migración 20261106_gestion_compras_proveedores_quiebres.sql." : "Usa «Declarar quiebre de stock» cuando un producto por despachar no esté disponible: se avisa a los vendedores."} />
                : (datos?.cotizaciones || []).length
                  ? <Vacio icono={<Search size={30} />} titulo="Ninguna cotización calza con los filtros." detalle="Cambia el estado, la orden de compra, el vendedor o la fecha, o limpia los filtros." />
                  : <Vacio icono={<ClipboardList size={30} />} titulo={`Todavía no hay cotizaciones adjudicadas desde el ${fechaCL(datos?.desde || datos?.inicio)}.`} />
        ) : pestana === "compras" ? (
          <div className="gc-scroll">
            <table className="data-table tabla-compacta cabecera-flexible tabla-texto gc-tabla gc-tabla-compras">
              <thead>
                <tr>
                  <th>
                    <label className="gc-marca-cab" title={paginaMarcada ? "Desmarcar las filas de esta página" : "Marcar las filas de esta página para el PDF de productos"}>
                      <input type="checkbox" className="gc-marca" checked={paginaMarcada} onChange={alternarPagina} aria-label="Marcar las filas de esta página" /> Producto
                    </label>
                  </th>
                  <th className="gc-num" title="Unidades que falta despachar sumando todas las cotizaciones">Por despachar</th>
                  <th className="gc-num" title="Stock actual del inventario. Si no alcanza para todas las cotizaciones, «Repartir stock» deja decidir a cuál va">Stock</th>
                  <th className="gc-num" title="Unidades que el stock no alcanza a cubrir">Falta comprar</th>
                  <th className="gc-num">Costo neto</th>
                  <th className="gc-num" title="Falta comprar × costo neto">Valor estimado</th>
                  <th className="gc-col-proveedores" title="A quién se le va a comprar: uno o más proveedores por producto">Proveedores</th>
                  <th>Cotizaciones</th>
                </tr>
              </thead>
              <tbody>
                {visibles.map((e) => (
                  <tr key={e.clave || `${e.sku}|${e.producto}`} className="gc-fila-compra">
                    <td className="gc-col-producto">
                      <div className="gc-con-marca">
                        <input type="checkbox" className="gc-marca" checked={marcadasAca.includes(claveFila(e))} onChange={() => alternarMarca(claveFila(e))} aria-label={`Marcar ${e.producto} para el PDF de productos`} title="Marcar para el PDF de productos" />
                        <div className="gc-con-marca-texto">
                          <NombreProducto p={e} />
                          <div className="gc-producto-meta"><span className="gc-sku">{e.sku || "Sin SKU"}</span><Etiquetas p={e} quiebre={!!e.quiebre_id} /></div>
                        </div>
                      </div>
                    </td>
                    <td className="gc-num">{num(e.por_despachar)}</td>
                    <td className="gc-num">{e.stock == null ? <span className="gc-sin-dato">—</span> : num(e.stock)}</td>
                    <td className="gc-num"><span className="gc-falta">{num(e.falta)}</span></td>
                    <td className="gc-num gc-nowrap"><Costo p={e} /></td>
                    <td className="gc-num gc-nowrap gc-fuerte">{e.valor_estimado ? clp(e.valor_estimado) : "—"}</td>
                    <td className="gc-col-proveedores">
                      <SelectorProveedores entrada={e} proveedores={proveedores} deshabilitado={sinProveedoresListo} motivo="Falta aplicar la migración 20261106_gestion_compras_proveedores_quiebres.sql" onCambiar={cambiarProveedores} onCrear={crearProveedor} />
                    </td>
                    <td>
                      <ChipsCotizaciones ids={e.cotizaciones} />
                      {/* (2026-12-17) El usuario decide a qué cotización va el stock cuando no alcanza para todas. */}
                      {e.stock > 0 && (demandaPorClave.get(e.clave)?.length || 0) > 1 && (
                        <button type="button" className={`btn btn-secondary btn-sm gc-btn-ticket-producto gc-btn-repartir ${e.reparto_manual ? "gc-btn-repartir-decidido" : ""}`} onClick={() => setReparto(e)} disabled={datos?.reparto_listo === false} title={datos?.reparto_listo === false ? "Falta aplicar la migración 20261217_gestion_compras_reparto_stock.sql" : e.reparto_manual ? "Un usuario decidió a qué cotizaciones va este stock: ver o cambiar el reparto" : "Nadie lo ha decidido: el stock va a la cotización adjudicada primero. Decidir cuántas unidades van a cada cotización"}>
                          <ArrowLeftRight size={13} /> {e.reparto_manual ? "Stock repartido" : "Repartir stock"}
                        </button>
                      )}
                      {/* (2026-12-10) Ticket de postventa por producto: responsable = quien creó la cotización. */}
                      <button type="button" className="btn btn-secondary btn-sm gc-btn-ticket-producto" onClick={() => ticketDesdeCompra(e)} disabled={abriendoTicket !== null} title="Levantar un ticket de postventa por este producto: queda a cargo de quien creó la cotización">
                        <MessageSquareWarning size={13} /> Ticket postventa
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="gc-totales">
                  <td>Total {compras.length === (datos?.compras || []).length ? "" : "filtrado "}· {num(compras.length)} producto{compras.length === 1 ? "" : "s"}</td>
                  <td className="gc-num">{num(compras.reduce((a, e) => a + e.por_despachar, 0))}</td>
                  <td />
                  <td className="gc-num"><span className="gc-falta">{num(totalesCompras.falta)}</span></td>
                  <td />
                  <td className="gc-num gc-nowrap gc-fuerte">{clp(totalesCompras.valor)}{totalesCompras.sinCosto ? <div className="gc-totales-nota">{num(totalesCompras.sinCosto)} sin costo</div> : null}</td>
                  <td />
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        ) : pestana === "consolidado" ? (
          <div className="gc-scroll">
            <table className="data-table tabla-compacta cabecera-flexible tabla-texto gc-tabla gc-tabla-cotizaciones gc-tabla-consolidado">
              <thead>
                <tr>
                  <th className="gc-col-chevron" />
                  <th>Proveedor</th>
                  <th title="Cotizaciones a las que les falta algún producto de este proveedor; el detalle por producto está al desplegar la fila">Cotizaciones</th>
                  <th className="gc-num" title="Unidades que falta comprar, sumando los productos de la fila">Falta comprar</th>
                  <th className="gc-num" title="Suma de falta comprar × costo neto del catálogo">Valor estimado</th>
                  <th className="gc-col-solicitud" aria-label="Acciones" />
                </tr>
              </thead>
              <tbody>
                {visibles.map((g) => {
                  const abierta = desplegadas.includes(g.id);
                  const razon = g.proveedor.razon_social || `Proveedor ${g.proveedor.id}`;
                  return (
                    <Fragment key={g.id}>
                      <tr className={`gc-fila gc-fila-proveedor ${abierta ? "gc-fila-abierta" : ""} ${g.cerrada ? "gc-fila-gestionada" : ""}`} onClick={() => alternarDetalle(g.id)} aria-expanded={abierta}>
                        <td className="gc-col-chevron"><span className="gc-chevron">{abierta ? <ChevronDown size={15} /> : <ChevronRight size={15} />}</span></td>
                        <td className="gc-col-proveedor">
                          {g.cerrada && g.numero != null && <span className="gc-num-pedido" title="Número correlativo que tomó este pedido al marcar «Pedido Gestionado»">Pedido N° {num(g.numero)}</span>}
                          <span className="gc-cot-id">{razon}</span>
                          {g.proveedor.rut && <span className="gc-prov-rut">RUT {g.proveedor.rut}</span>}
                          {/* (2026-12-17) Retiros de Despachos y choferes asignados a este pedido. */}
                          {g.cerrada && g.numero != null && (datos?.retiros_pedidos?.[g.numero] || []).map((r, i) => (
                            <span key={i} className="gc-retiro-pedido" title="Retiro asignado a este pedido en Despachos y choferes">
                              <Truck size={11} /> Retiro: {r.chofer_nombre || "sin chofer"} · {r.estado}{r.ruta_fecha ? ` · ${String(r.ruta_fecha).split("-").reverse().join("-")}` : ""}
                            </span>
                          ))}
                        </td>
                        {/* (2026-12-17) Pedido de Ariel: «la columna pedido se cambia a Cotización». */}
                        <td className="gc-col-cotizaciones">
                          <ChipsCotizaciones ids={g.cotizaciones.slice(0, 8)} />
                          {g.cotizaciones.length > 8 && <span className="gc-sub-inline" title={g.cotizaciones.slice(8).map((id) => `#${id}`).join(" ")}> +{num(g.cotizaciones.length - 8)} más</span>}
                          <div className="gc-sub">
                            {num(g.cotizaciones.length)} cotizaci{g.cotizaciones.length === 1 ? "ón" : "ones"} · {num(g.productos)} producto{g.productos === 1 ? "" : "s"}
                            {/* (2026-12-18) La fecha por la que filtra el rango: cuándo entraron sus productos. */}
                            {!g.cerrada && g.dias.length > 0 && <span title="Día en que entraron al Consolidado los productos de esta fila (por esta fecha filtra el rango de fechas)"> · {g.dias.length === 1 ? `ingresó el ${fechaCL(g.dias[0])}` : `ingresos del ${fechaCL(g.dias[0])} al ${fechaCL(g.dias[g.dias.length - 1])}`}</span>}
                          </div>
                        </td>
                        <td className="gc-num"><span className="gc-falta">{num(g.unidades)}</span></td>
                        <td className="gc-num gc-nowrap gc-fuerte">
                          {g.valor ? clp(g.valor) : "—"}
                          {g.valor > 0 && g.sinCosto > 0 && <div className="gc-sub" title="Productos sin costo en el catálogo: no suman al valor">{num(g.sinCosto)} sin costo</div>}
                        </td>
                        <td className="gc-col-solicitud" onClick={(ev) => ev.stopPropagation()}>
                          <div className="gc-pedido-acciones">
                            <button type="button" className="btn btn-secondary btn-sm gc-btn-solicitud" onClick={() => pdfSolicitud(g)} disabled={generandoPdf} title={`PDF de la solicitud de compra a ${razon}: sus datos y los productos de esta fila con sus cantidades (sin costos)`}>
                              <FileDown size={13} /> PDF
                            </button>
                            {g.cerrada ? (
                              <button type="button" className="btn btn-ghost btn-sm gc-btn-deshacer-pedido" onClick={() => marcarFila(g, g.pedidos, false)} disabled={marcandoPedido !== null} title="Deshace este pedido: sus productos vuelven a quedar pendientes (el número no se reutiliza)">
                                <X size={13} /> {marcandoPedido === g.id ? "Guardando…" : "Deshacer"}
                              </button>
                            ) : (
                              <button type="button" className="btn btn-primary btn-sm gc-btn-pedido-gestionado" onClick={() => gestionarFila(g)} disabled={marcandoPedido !== null || datos?.pedidos_gestionados_listo === false} title={datos?.pedidos_gestionados_listo === false ? "Falta aplicar la migración 20261210_gestion_compras_pedidos_gestionados.sql" : "Cierra esta fila como un pedido a este proveedor, con su número correlativo. Lo que entre después formará una fila nueva."}>
                                <PackageCheck size={13} /> {marcandoPedido === g.id ? "Guardando…" : "Pedido Gestionado"}
                              </button>
                            )}
                          </div>
                          {g.cerrada && (
                            <div className="gc-gestionado-nota">
                              Gestionado {fechaCL(g.cuando)}{g.usuario_email ? ` · ${g.usuario_email}` : ""}
                            </div>
                          )}
                        </td>
                      </tr>
                      {abierta && (
                        <tr className="gc-detalle">
                          <td colSpan={6}>
                            <div className="gc-detalle-card">
                              <div className="gc-scroll">
                                <table className="data-table tabla-compacta cabecera-flexible tabla-texto gc-tabla gc-tabla-productos gc-tabla-pedidos">
                                  <thead>
                                    <tr>
                                      <th>Cotización</th>
                                      <th>Producto</th>
                                      <th className="gc-num" title="Unidades que falta comprar para esta cotización">Falta comprar</th>
                                      <th className="gc-num">Costo neto</th>
                                      <th className="gc-num" title="Falta comprar × costo neto del catálogo">Valor estimado</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {g.pedidos.map((x) => (
                                      <tr key={x.id} className="gc-fila-pedido">
                                        <td className="gc-col-pedido">
                                          <ChipsCotizaciones ids={[x.cot.id]} />
                                          <div className="gc-cot-meta">
                                            <span>{x.cot.cliente || "Sin cliente"}</span>
                                            {x.cot.oc && <span>OC {x.cot.oc}</span>}
                                          </div>
                                        </td>
                                        <td className="gc-col-producto">
                                          <NombreProducto p={x.e} />
                                          <div className="gc-producto-meta"><span className="gc-sku">{x.e.sku || "Sin SKU"}</span><Etiquetas p={x.e} quiebre={!!x.e.quiebre_id} /></div>
                                          {x.otros.length > 0 && <div className="gc-sub" title="Este producto tiene más de un proveedor elegido en «Por comprar»: aparece en la fila de cada uno hasta que se gestiona con alguno">También con {x.otros.map((p) => p.razon_social || `Proveedor ${p.id}`).join(", ")}</div>}
                                        </td>
                                        <td className="gc-num">
                                          <span className="gc-falta">{num(x.falta)}</span>
                                          {x.sinFaltante && !x.gestionado && (
                                            <div><span className="gc-etiqueta gc-etiqueta-aviso gc-sin-faltante" title="Hoy a esta cotización ya no le falta este producto (llegó stock, se despachó o cambió el reparto). Se muestra la última cantidad que faltaba: sigue aquí hasta marcar «Pedido Gestionado».">Ya sin faltante</span></div>
                                          )}
                                        </td>
                                        <td className="gc-num gc-nowrap"><Costo p={x.e} /></td>
                                        <td className="gc-num gc-nowrap gc-fuerte">{x.valor ? clp(x.valor) : "—"}</td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : pestana === "quiebres" ? (
          <div className="gc-scroll">
            <table className="data-table tabla-compacta cabecera-flexible tabla-texto gc-tabla gc-tabla-quiebres">
              <thead>
                <tr>
                  <th>Producto</th>
                  <th>Declarado</th>
                  <th>Motivo</th>
                  <th title="Cuándo se espera reponer el producto">Reposición</th>
                  <th className="gc-num" title="Unidades de este producto que siguen por despachar en las cotizaciones afectadas">Por despachar</th>
                  <th>Cotizaciones afectadas</th>
                  <th className="gc-col-acciones" aria-label="Acciones" />
                </tr>
              </thead>
              <tbody>
                {visibles.map((x) => {
                  const pendientes = x.cotizaciones.filter((c) => c.pendiente > 0);
                  const atraso = x.fecha_estimada ? diasEntre(x.fecha_estimada, datos?.hoy) : null;
                  return (
                    <tr key={x.id} className="gc-fila-quiebre">
                      <td className="gc-col-producto">
                        <NombreProducto p={x} />
                        <div className="gc-producto-meta"><span className="gc-sku">{x.sku || "Sin SKU"}</span></div>
                      </td>
                      <td className="gc-nowrap">
                        {fechaCL(x.created_at)}
                        <div className="gc-sub">{quien(x.declarado_por)} · {haceDias(diasEntre(x.created_at, datos?.hoy))}</div>
                      </td>
                      <td className="gc-col-motivo">{x.motivo || <span className="gc-sin-dato">—</span>}</td>
                      <td className="gc-nowrap">
                        {x.fecha_estimada ? fechaCL(x.fecha_estimada) : <span className="gc-sin-dato">Sin fecha</span>}
                        {atraso != null && atraso > 0 && <div className="gc-sub" style={{ color: "var(--gc-bajo)" }}>pasó hace {atraso} día{atraso === 1 ? "" : "s"}</div>}
                      </td>
                      <td className="gc-num"><span className="gc-falta">{num(x.pendiente)}</span></td>
                      <td>
                        <span className="gc-cot-chips">
                          {pendientes.map((c) => (
                            <Link key={c.id} to={`/detalle/${c.id}`} target="_blank" rel="noopener noreferrer" className="gc-cot-chip" title={`${c.cliente || "Cotización"} · ${c.vendedor || "sin vendedor"} · ${num(c.pendiente)} por despachar`}>#{c.id} · {num(c.pendiente)} u.</Link>
                          ))}
                        </span>
                        {x.cotizaciones.length > pendientes.length && <div className="gc-sub">{x.cotizaciones.length - pendientes.length} ya despachada{x.cotizaciones.length - pendientes.length === 1 ? "" : "s"}</div>}
                      </td>
                      <td className="gc-col-acciones gc-nowrap">
                        {x.tiene_respaldo && (
                          <button type="button" className="btn btn-ghost btn-sm" onClick={() => bajarRespaldo(x)} title={`Descargar el respaldo${x.file_name ? `: ${x.file_name}` : ""}`} style={{ padding: "2px 6px" }}><Paperclip size={14} /></button>
                        )}
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setQuiebreAQuitar(x)} title="Quitar este quiebre (por ejemplo, si se declaró por error)" style={{ padding: "2px 6px", color: "#dc2626" }}><Trash2 size={14} /></button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="gc-scroll">
            <table className="data-table tabla-compacta cabecera-flexible tabla-texto gc-tabla gc-tabla-cotizaciones">
              <thead>
                <tr>
                  <th className="gc-col-chevron" aria-label="Detalle" />
                  <th>
                    <label className="gc-marca-cab" title={paginaMarcada ? "Desmarcar las cotizaciones de esta página" : "Marcar las cotizaciones de esta página para el PDF de productos"}>
                      <input type="checkbox" className="gc-marca" checked={paginaMarcada} onChange={alternarPagina} aria-label="Marcar las cotizaciones de esta página" /> Cotización
                    </label>
                  </th>
                  <th className="gc-col-oc" title="Orden de compra cargada en la cotización">OC</th>
                  <th className="gc-col-fecha">Adjudicada</th>
                  <th className="gc-num" title="Productos y unidades por despachar que el stock cubre">Con stock</th>
                  <th className="gc-num" title="Unidades que falta comprar para despachar al 100 %">Faltan</th>
                  <th className="gc-col-cobertura">Cobertura</th>
                  <th>Estado</th>
                </tr>
              </thead>
              <tbody>
                {visibles.map((c) => {
                  const abierta = abiertas.includes(c.id);
                  const cerrada = c.estado === "cerrada";
                  const dias = diasEntre(c.fecha_adjudicada, datos?.hoy);
                  const faltantes = c.productos.filter((p) => p.falta > 0).length;
                  return (
                    <Fragment key={c.id}>
                      <tr className={`gc-fila ${abierta ? "gc-fila-abierta" : ""}`} onClick={() => alternar(c.id)} aria-expanded={abierta}>
                        <td className="gc-col-chevron"><span className="gc-chevron">{abierta ? <ChevronDown size={15} /> : <ChevronRight size={15} />}</span></td>
                        <td className="gc-col-cot">
                          <div className="gc-cot-linea">
                            <input type="checkbox" className="gc-marca" checked={marcadasAca.includes(c.id)} onClick={(e) => e.stopPropagation()} onChange={() => alternarMarca(c.id)} aria-label={`Marcar la cotización #${c.id} para el PDF de productos`} title="Marcar para el PDF de productos (sin precios)" />
                            <Link to={`/detalle/${c.id}`} target="_blank" rel="noopener noreferrer" className="gc-cot-id" onClick={(e) => e.stopPropagation()} title="Abrir la cotización en una pestaña nueva">#{c.id}</Link>
                            <button type="button" className="gc-ojo" onClick={(e) => { e.stopPropagation(); setVistaCot(c.id); }} title="Ver la cotización (vista rápida)" aria-label={`Ver la cotización #${c.id}`}><Eye size={14} /></button>
                            {c.codigo && c.codigo !== String(c.id) && <span className="gc-cot-codigo">{c.codigo}</span>}
                            <span className={`gc-etiqueta ${c.particular ? "gc-etiqueta-particular" : "gc-etiqueta-publica"}`}>{c.particular ? "Particular" : "Pública"}</span>
                            {c.productos.some((p) => p.quiebre && p.por_despachar > 0) && <span className="gc-etiqueta gc-etiqueta-quiebre" title="Tiene productos por despachar con quiebre de stock declarado">Quiebre</span>}
                          </div>
                          <div className="gc-cot-cliente">{c.cliente || "—"}</div>
                          <div className="gc-cot-meta">
                            {c.vendedor && <span>{c.vendedor}</span>}
                            {c.neto ? <span>Neto {clp(c.neto)}</span> : null}
                            {cerrada && <span className="gc-meta-cerrada">Cierre forzado{c.monto_forzado ? ` · se cerró con ${clp(c.monto_forzado)} neto` : ""}</span>}
                          </div>
                        </td>
                        <td className="gc-col-oc">
                          {(c.ocs || []).length > 0 ? (
                            <span className="gc-ocs">
                              {c.ocs.map((o) => (
                                <span key={o.id} className="gc-oc-item">
                                  {o.numero || "S/N"}
                                  {o.bucket && o.path ? (
                                    <button
                                      type="button"
                                      className="gc-ojo"
                                      onClick={async (e) => {
                                        e.stopPropagation();
                                        if (!(await abrirArchivoDocumento(o.bucket, o.path))) setToast({ type: "error", message: `No se pudo abrir la orden de compra ${o.numero || ""}.` });
                                      }}
                                      title="Ver la orden de compra"
                                      aria-label={`Ver la orden de compra ${o.numero || ""}`}
                                    >
                                      <Eye size={13} />
                                    </button>
                                  ) : (
                                    <span className="gc-sin-dato" title="La orden de compra no tiene archivo cargado"> · sin archivo</span>
                                  )}
                                </span>
                              ))}
                            </span>
                          ) : c.oc || <span className="gc-sin-dato" title="La cotización no tiene una orden de compra cargada">—</span>}
                        </td>
                        <td className="gc-col-fecha">
                          <div className="gc-nowrap">{fechaCL(c.fecha_adjudicada)}</div>
                          {dias != null && <div className="gc-sub">{haceDias(dias)}</div>}
                        </td>
                        <td className="gc-num">
                          {cerrada ? <span className="gc-sin-dato">—</span> : <>
                            <div className="gc-nowrap"><strong>{num(c.productos_cubiertos)}</strong> de {num(c.productos_pendientes)} <span className="gc-sub-inline">prod.</span></div>
                            <div className="gc-sub gc-nowrap">{num(c.unidades.asignadas)} de {num(c.unidades.por_despachar)} unid.</div>
                          </>}
                        </td>
                        <td className="gc-num">
                          {cerrada ? <span className="gc-sin-dato">—</span> : c.unidades.faltan > 0 ? <><span className="gc-falta">{num(c.unidades.faltan)}</span><div className="gc-sub gc-nowrap">{num(faltantes)} prod.</div></> : <span className="gc-ok-check"><PackageCheck size={16} /></span>}
                        </td>
                        <td className="gc-col-cobertura">{cerrada ? <span className="gc-pill gc-tono-neutro">No se despacha</span> : <Barra valor={c.cobertura} />}</td>
                        <td>
                          <Pastilla estado={c.estado} />
                          {/* (2026-12-08) Pedido de Ariel: el botón de ticket de postventa en cada fila. */}
                          <button type="button" className="btn btn-secondary btn-sm gc-btn-ticket-fila" onClick={(e) => { e.stopPropagation(); abrirTicket(c); }} disabled={abriendoTicket !== null} title="Levantar un ticket de postventa para esta cotización">
                            <MessageSquareWarning size={12} /> {abriendoTicket === c.id ? "Abriendo…" : "Ticket"}
                          </button>
                        </td>
                      </tr>
                      {abierta && (
                        <tr className="gc-detalle">
                          <td colSpan={8}>
                            <div className="gc-detalle-card">
                              <div className="gc-detalle-cab">
                                <div className="gc-detalle-titulo">
                                  <Boxes size={15} />
                                  <span>Productos de la cotización <strong>#{c.id}</strong>{c.codigo && c.codigo !== String(c.id) ? ` · ${c.codigo}` : ""}{c.oc ? ` · OC ${c.oc}` : ""}</span>
                                </div>
                                <div className="gc-minis">
                                  {cerrada ? <>
                                    <span className="gc-mini gc-tono-neutro"><b>{num(c.unidades.sin_despachar)}</b> sin despachar</span>
                                    <span className="gc-mini gc-tono-neutro">Cierre forzado: no toma stock ni entra en Por comprar</span>
                                  </> : <>
                                    <span className="gc-mini"><b>{num(c.unidades.por_despachar)}</b> por despachar</span>
                                    <span className="gc-mini gc-tono-ok"><b>{num(c.unidades.asignadas)}</b> con stock</span>
                                    <span className={`gc-mini ${c.unidades.faltan > 0 ? "gc-tono-bajo" : ""}`}><b>{num(c.unidades.faltan)}</b> faltan</span>
                                    <span className={`gc-mini gc-tono-${tono(c.cobertura)}`}><b>{pct(c.cobertura)}</b> cobertura</span>
                                    {c.unidades.faltan > 0 && (
                                      <button type="button" className="btn btn-secondary btn-sm" onClick={(e) => { e.stopPropagation(); verFaltantes(c); }} title="Ver estos faltantes en la lista de compras">
                                        <ShoppingCart size={13} /> Ver en Por comprar
                                      </button>
                                    )}
                                  </>}
                                  {/* (2026-12-03) PDF de los productos de esta cotización (sin precios) y ticket de postventa. */}
                                  {c.productos.length > 0 && (
                                    <button type="button" className="btn btn-secondary btn-sm btn-pdf-cotizacion" onClick={(e) => { e.stopPropagation(); generarPdf([c]); }} disabled={generandoPdf} title="PDF con los productos de esta cotización y sus cantidades, sin precios">
                                      <FileDown size={13} /> PDF de productos
                                    </button>
                                  )}
                                  <button type="button" className="btn btn-secondary btn-sm btn-ticket-postventa" onClick={(e) => { e.stopPropagation(); abrirTicket(c); }} disabled={abriendoTicket !== null} title="Levantar un ticket de postventa para esta cotización (reclamo del cliente, cambio de producto, faltantes…)">
                                    <MessageSquareWarning size={13} /> {abriendoTicket === c.id ? "Abriendo…" : "Ticket de postventa"}
                                  </button>
                                </div>
                              </div>
                              <div className="gc-scroll">
                                <table className="data-table tabla-compacta cabecera-flexible tabla-texto gc-tabla gc-tabla-productos">
                                  <thead>
                                    <tr>
                                      <th>Producto</th>
                                      <th className="gc-num">Cotizado</th>
                                      <th className="gc-num" title="Unidades ya despachadas en las guías de esta cotización (leídas de Bsale)">Despachado</th>
                                      <th className="gc-num">Por despachar</th>
                                      <th className="gc-num" title="Stock total del inventario">Stock</th>
                                      <th className="gc-num" title="Unidades del stock que le tocan a esta cotización: lo decidido con «Repartir stock» en «Por comprar» y, si nadie lo decidió, por orden de adjudicación">Asignado</th>
                                      <th className="gc-num">Falta</th>
                                      <th className="gc-num" title="Costo neto unitario del producto en el catálogo (el mismo de «Por comprar»)">Costo neto</th>
                                      <th className="gc-col-cobertura">Cobertura</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {c.productos.map((p, i) => {
                                      const clase = cerrada || p.por_despachar <= 0 ? "gc-prod-listo" : p.falta <= 0 ? "gc-prod-ok" : p.asignado > 0 ? "gc-prod-medio" : "gc-prod-bajo";
                                      return (
                                        <tr key={i} className={`gc-prod ${clase}`}>
                                          <td className="gc-col-producto">
                                            <NombreProducto p={p} />
                                            <div className="gc-producto-meta"><span className="gc-sku">{p.sku || "Sin SKU"}</span>{p.formato && <span className="gc-formato">{p.formato}</span>}<Etiquetas p={p} quiebre={!!p.quiebre && p.por_despachar > 0} /></div>
                                          </td>
                                          <td className="gc-num">{num(p.cotizado)}</td>
                                          <td className="gc-num">{num(p.despachado)}</td>
                                          <td className="gc-num gc-fuerte">{num(p.por_despachar)}</td>
                                          <td className="gc-num">{p.stock == null ? <span className="gc-sin-dato">—</span> : num(p.stock)}</td>
                                          <td className="gc-num">{num(p.asignado)}{p.reparto_manual && <div className="gc-sub gc-nowrap" title="Un usuario decidió cuánto stock va a esta cotización («Repartir stock» en «Por comprar»)">decidido</div>}</td>
                                          <td className="gc-num">{p.falta > 0 ? <span className="gc-falta">{num(p.falta)}</span> : <span className="gc-sin-dato">—</span>}</td>
                                          <td className="gc-num gc-nowrap"><Costo p={p} /></td>
                                          <td className="gc-col-cobertura">{p.por_despachar <= 0 ? <span className="gc-pill gc-tono-neutro">Despachado</span> : cerrada ? <span className="gc-pill gc-tono-neutro">No se despacha</span> : <Barra valor={p.cobertura} />}</td>
                                        </tr>
                                      );
                                    })}
                                  </tbody>
                                </table>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <Paginacion pagina={pagina} total={lista.length} onCambiar={setPagina} nombre={{ compras: "productos", consolidado: "filas", quiebres: "quiebres" }[pestana] || "cotizaciones"} />
      {datos?.actualizado_at && (
        <div className="gc-pie">
          Calculado el {new Date(datos.actualizado_at).toLocaleString("es-CL")}. Lo despachado sale de las guías registradas (Bsale) y el stock es el del inventario, sincronizado desde Bsale.
        </div>
      )}
    </div>
  );
}
