import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import { AlertTriangle, ArrowLeftRight, Building2, Check, CheckCircle2, ChevronDown, ChevronRight, Download, FlaskConical, PackagePlus, Pencil, Plus, RefreshCw, ScanBarcode, Search, Store, Trash2, X } from "lucide-react";
import { api } from "../lib/api";
import useAuth from "../hooks/useAuth";
import PanelOtrasCasas from "../components/PanelOtrasCasas";
import PanelComprasCasas from "../components/PanelComprasCasas";
import { EscanerCodigoBarra, limpiarCodigoBarra } from "../components/CampoCodigoBarra";
import DropdownSelect from "../components/ui/DropdownSelect";
import BotonLimpiarFiltros from "../components/BotonLimpiarFiltros";
import Toast from "../components/Toast";
import DateFilter from "../components/DateFilter";
import CampoFecha from "../components/ui/CampoFecha";
import SkuMarcaCalce from "../components/SkuMarcaCalce";
import { avisoSkuMarcaRepetido, productoPorCodigo } from "../lib/skuProducto";

/* ── Recepción de stock (la de Bsale) — 2026-11-06 ──────────────────────────
   Pedido de Ariel: "módulo recepción de Bsale" («sirve para cargar stock; el
   stock se carga según Guía, Factura, Despacho interno o sin documentos
   asociados»).

   La «Recepción de stock» de Bsale hecha desde la plataforma: sucursal, con
   qué documento llegó la mercadería y las líneas (producto, cantidad y costo
   neto unitario). Al registrar, el servidor crea la recepción en Bsale y suma
   las unidades al inventario de la sucursal (backend/src/bsale/
   bsale-recepciones.service.ts). Como toda escritura en Bsale, va en dos
   pasos: «Simular» (vista previa, no escribe) y «Registrar recepción», que
   solo se habilita con una simulación vigente y sin problemas.

   La bandeja es una tabla paginada con el detalle de cada recepción al
   desplegarla. Entra el admin o quien tenga «Recepción de stock» en su perfil.

   (2026-11-09) Cada línea lleva LOTE y FECHA DE VENCIMIENTO (van juntos).
   (2026-11-26) Dejaron de ser obligatorios: sin ellos la línea entra igual,
   solo no queda como lote elegible en las guías.
   Un producto que llega en varios lotes va en varias líneas:
   «Otro lote» en la fila, o agregarlo de nuevo desde el buscador. Las guías
   de despacho ofrecen después esos lotes en un listbox por producto.

   (2026-12-30) Filtro por rango de fechas («agregar filtro rango de fecha en
   esta sección recepción de stock»): Desde / Hasta sobre el día en que se
   registró la recepción, el mismo de la primera columna. */

const POR_PAGINA = 12;
const clp = (n) => `$${Math.round(Number(n) || 0).toLocaleString("es-CL")}`;
const num = (n) => (n == null || n === "" ? "—" : Number(n).toLocaleString("es-CL", { maximumFractionDigits: 2 }));
const sinTildes = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const fechaHora = (iso) => (iso ? new Date(iso).toLocaleString("es-CL", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—");
const diaCorto = (ymd) => {
  const m = String(ymd || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : "";
};
const quien = (email) => String(email || "").split("@")[0] || "—";
const soloNumero = (v) => String(v ?? "").replace(/[^\d.,]/g, "");
const aNumero = (v) => Number(String(v ?? "").replace(/\./g, "").replace(",", ".")) || 0;
const mesDe = (iso) => String(iso || "").slice(0, 7);
/* Día local (AAAA-MM-DD) de una fecha con hora: el filtro compara los días que se ven en la tabla. */
const diaLocal = (iso) => {
  const d = new Date(iso || "");
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
let ultimoUid = 0;
const nuevoUid = () => `l${Date.now().toString(36)}${(ultimoUid += 1)}`;
const hoyIso = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);

/* Busca productos del catálogo con SKU (SKU, SKU Marca o nombre), con un pequeño retardo. */
function useBuscarProductos(q) {
  const t = q.trim();
  const [res, setRes] = useState({ q: "", productos: [] });
  useEffect(() => {
    if (t.length < 2) return undefined;
    let vivo = true;
    const timer = setTimeout(() => {
      api
        .get(`/recepciones-stock/productos?q=${encodeURIComponent(t)}`)
        .then((r) => vivo && setRes({ q: t, productos: Array.isArray(r) ? r : [] }))
        .catch(() => vivo && setRes({ q: t, productos: [] }));
    }, 300);
    return () => { vivo = false; clearTimeout(timer); };
  }, [t]);
  const vigente = t.length >= 2 && res.q === t;
  return { productos: vigente ? res.productos : [], buscando: t.length >= 2 && !vigente };
}

function Paginador({ pagina, total, onCambiar }) {
  const paginas = Math.max(1, Math.ceil(total / POR_PAGINA));
  if (total <= POR_PAGINA) return null;
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap", padding: "10px 4px", fontSize: 12.5, color: "var(--text-soft)" }}>
      <span>{(pagina - 1) * POR_PAGINA + 1}–{Math.min(pagina * POR_PAGINA, total)} de {total.toLocaleString("es-CL")} recepciones</span>
      <span style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
        <button type="button" className="btn btn-secondary btn-sm" disabled={pagina <= 1} onClick={() => onCambiar(pagina - 1)}>Anterior</button>
        <span>Página {pagina} de {paginas}</span>
        <button type="button" className="btn btn-secondary btn-sm" disabled={pagina >= paginas} onClick={() => onCambiar(pagina + 1)}>Siguiente</button>
      </span>
    </div>
  );
}

/* (2026-12-03) «Cambiar producto» de una fila de la recepción que se está
   armando: un buscador dentro de la celda. Al elegir, la fila pasa a ser de
   ese producto y conserva lo ya escrito (lote, vencimiento, cantidad y costo). */
function CambiarProductoFila({ actualId, onElegir, onCancelar }) {
  const [q, setQ] = useState("");
  const { productos, buscando } = useBuscarProductos(q);
  return (
    <div className="cambiar-producto-fila">
      <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
        <span style={{ position: "relative", flex: "1 1 auto", minWidth: 0 }}>
          <Search size={13} style={{ position: "absolute", left: 8, top: "50%", transform: "translateY(-50%)", color: "var(--text-muted)", pointerEvents: "none" }} />
          <input autoFocus className="input buscador-cambiar-producto" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); onCancelar(); } }} placeholder="SKU, SKU Marca, nombre o código de barras…" style={{ width: "100%", height: 32, paddingLeft: 26 }} />
        </span>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onCancelar} title="Dejar el producto que estaba" style={{ padding: "2px 6px" }} aria-label="Cancelar el cambio de producto"><X size={14} /></button>
      </div>
      {q.trim().length >= 2 && (
        <div style={{ marginTop: 4, border: "1px solid var(--border)", borderRadius: 8, maxHeight: 170, overflowY: "auto", padding: 3, background: "var(--surface)" }}>
          {buscando && <div style={{ padding: 8, fontSize: 12, color: "var(--text-muted)" }}>Buscando…</div>}
          {!buscando && productos.length === 0 && <div style={{ padding: 8, fontSize: 12, color: "var(--text-muted)" }}>Ningún producto con SKU calza con «{q.trim()}».</div>}
          {productos.map((p) => (
            <button key={p.id} type="button" disabled={p.id === actualId} onClick={() => onElegir(p)} style={{ display: "block", width: "100%", textAlign: "left", padding: "5px 8px", border: "none", borderRadius: 6, background: "transparent", cursor: p.id === actualId ? "default" : "pointer", fontSize: 12.5, color: "var(--text)", opacity: p.id === actualId ? 0.5 : 1 }}>
              <span style={{ display: "block", fontWeight: 600, overflowWrap: "anywhere" }}>{p.nombre}</span>
              <span style={{ display: "block", fontSize: 11, color: "var(--text-muted)" }}>{p.sku}<SkuMarcaCalce producto={p} texto={q} enLinea /> · stock {num(p.stock)}{p.id === actualId ? " · es el de esta fila" : ""}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/* Ventana «Nueva recepción»: cabecera, líneas, simulación y registro. */
function ModalRecepcion({ contexto, onCerrar, onRegistrada }) {
  const principal = contexto.sucursales.find((s) => s.es_principal) || contexto.sucursales[0] || null;
  const [sucursalId, setSucursalId] = useState(principal ? String(principal.id) : "");
  const [tipo, setTipo] = useState("guia");
  const [numero, setNumero] = useState("");
  const [fecha, setFecha] = useState("");
  const [proveedorId, setProveedorId] = useState("");
  const [nota, setNota] = useState("");
  const [lineas, setLineas] = useState([]); // { uid, producto_id, sku, nombre, stock, lote, vencimiento, cantidad, costo }
  const [q, setQ] = useState("");
  const { productos, buscando } = useBuscarProductos(q);
  const [enviando, setEnviando] = useState(""); // "" | "simular" | "registrar"
  const [simulacion, setSimulacion] = useState(null);
  const [simuladoCon, setSimuladoCon] = useState(null);
  const [error, setError] = useState("");

  const tipoSel = contexto.tipos.find((t) => t.clave === tipo);
  const conNumero = tipoSel?.con_numero !== false;
  const cuerpo = useMemo(() => ({
    sucursal_id: sucursalId ? Number(sucursalId) : null,
    tipo_documento: tipo,
    documento_numero: conNumero ? numero.trim() : "",
    documento_fecha: fecha || null,
    proveedor_id: proveedorId ? Number(proveedorId) : null,
    nota: nota.trim(),
    lineas: lineas.map((l) => ({ producto_id: l.producto_id, lote: l.lote.trim(), vencimiento: l.vencimiento || null, cantidad: aNumero(l.cantidad), costo_unitario: l.costo === "" ? null : aNumero(l.costo) })),
  }), [sucursalId, tipo, conNumero, numero, fecha, proveedorId, nota, lineas]);
  // La simulación vale para ESTOS datos: si cambia algo, caduca y hay que simular de nuevo.
  const firma = JSON.stringify(cuerpo);
  const simulacionVigente = !!simulacion && simuladoCon === firma;
  // (2026-11-26) Lote y vencimiento son opcionales (antes obligatorios): la
  // línea solo necesita cantidad. Sin los dos, entra al stock pero no queda
  // como lote para elegir en las guías; se avisa, no se frena.
  const lineasValidas = lineas.length > 0 && lineas.every((l) => aNumero(l.cantidad) > 0);
  const faltanLotes = lineas.some((l) => !l.lote.trim() || !l.vencimiento);
  const completo = !!sucursalId && lineasValidas && (!conNumero || numero.trim().length > 0) && !enviando;
  const puedeRegistrar = completo && simulacionVigente && simulacion.problemas.length === 0 && contexto.emision_activa !== false;
  const totalCosto = lineas.reduce((a, l) => a + aNumero(l.cantidad) * aNumero(l.costo), 0);
  const totalUnidades = lineas.reduce((a, l) => a + aNumero(l.cantidad), 0);

  /* Agregar un producto que ya está suma OTRO lote de él (otra línea, con el mismo costo). */
  function agregar(p) {
    setLineas((prev) => {
      const previa = prev.find((l) => l.producto_id === p.id);
      return [...prev, { uid: nuevoUid(), producto_id: p.id, sku: p.sku, nombre: p.nombre, stock: p.stock, lote: "", vencimiento: "", cantidad: "1", costo: previa ? previa.costo : p.costo ? String(Math.round(p.costo)) : "" }];
    });
    setQ("");
  }
  /* (2026-11-26) Lectura con pistola: el lector escribe el código y manda
     Enter. Sirve en el buscador (Enter) y en la ventanita «Pistolear», que
     queda abierta para leer varios seguidos. Busca por código de barras, por
     SKU exacto o (2026-12-30) por SKU Marca exacto; si el producto ya está en la recepción suma una unidad a su
     última línea (pistolear 10 cajas = cantidad 10), si no, agrega la línea. */
  const [escaner, setEscaner] = useState(false);
  const [leyendo, setLeyendo] = useState(false);
  const [ultimoLeido, setUltimoLeido] = useState(null);
  const cerrarEscaner = useCallback(() => setEscaner(false), []);
  const lineasRef = useRef(lineas);
  lineasRef.current = lineas;
  const leerCodigo = useCallback(async (crudo, { silencioso = false } = {}) => {
    const codigo = limpiarCodigoBarra(crudo);
    if (!codigo) return;
    setLeyendo(true);
    try {
      const r = await api.get(`/recepciones-stock/productos?q=${encodeURIComponent(codigo)}`);
      const lista = Array.isArray(r) ? r : [];
      const { producto: p, repetidos } = productoPorCodigo(lista, codigo);
      if (!p) {
        // Enter en el buscador con un texto que no es un código: se deja la lista de resultados tal cual.
        if (silencioso) return;
        setUltimoLeido({ error: true, texto: repetidos ? avisoSkuMarcaRepetido(codigo, repetidos) : `Ningún producto con SKU tiene el código «${codigo}». Revisa que el producto tenga su código de barras guardado (Productos → Editar).` });
        return;
      }
      const ya = lineasRef.current.some((l) => l.producto_id === p.id);
      setLineas((prev) => {
        const i = prev.map((l) => l.producto_id).lastIndexOf(p.id);
        if (i >= 0) return prev.map((l, n) => (n === i ? { ...l, cantidad: String(aNumero(l.cantidad) + 1) } : l));
        return [...prev, { uid: nuevoUid(), producto_id: p.id, sku: p.sku, nombre: p.nombre, stock: p.stock, lote: "", vencimiento: "", cantidad: "1", costo: p.costo ? String(Math.round(p.costo)) : "" }];
      });
      setQ("");
      setUltimoLeido({ texto: `${p.sku} · ${p.nombre}: ${ya ? "ya estaba, se sumó 1 unidad" : "agregado con 1 unidad"}.` });
    } catch (e) {
      setUltimoLeido({ error: true, texto: e?.message || "No se pudo buscar el código." });
    } finally {
      setLeyendo(false);
    }
  }, []);
  const cambiar = (uid, campo, valor) => setLineas((prev) => prev.map((l) => (l.uid === uid ? { ...l, [campo]: valor } : l)));
  const quitar = (uid) => setLineas((prev) => prev.filter((l) => l.uid !== uid));
  // (2026-12-03) «Cambiar producto»: la fila pasa a otro producto sin perder lo
  // escrito. El costo se conserva si ya tenía uno; si no, toma el del producto nuevo.
  const [cambiandoUid, setCambiandoUid] = useState(null);
  const cambiarProducto = (uid, p) => {
    setLineas((prev) => prev.map((l) => (l.uid === uid ? { ...l, producto_id: p.id, sku: p.sku, nombre: p.nombre, stock: p.stock, costo: l.costo !== "" ? l.costo : p.costo ? String(Math.round(p.costo)) : "" } : l)));
    setCambiandoUid(null);
  };
  // «Otro lote»: una línea más del mismo producto, justo debajo.
  const otroLote = (uid) => setLineas((prev) => {
    const i = prev.findIndex((l) => l.uid === uid);
    if (i < 0) return prev;
    const copia = { ...prev[i], uid: nuevoUid(), lote: "", vencimiento: "", cantidad: "1" };
    return [...prev.slice(0, i + 1), copia, ...prev.slice(i + 1)];
  });
  const lotesDelProducto = (id) => lineas.filter((l) => l.producto_id === id).length;

  async function simular() {
    if (!completo) return;
    setEnviando("simular");
    setError("");
    try {
      const r = await api.post("/recepciones-stock/simular", cuerpo);
      setSimulacion(r);
      setSimuladoCon(firma);
    } catch (e) {
      setSimulacion(null);
      setError(e?.message || "No se pudo simular la recepción.");
    } finally {
      setEnviando("");
    }
  }
  async function registrar() {
    if (!puedeRegistrar) return;
    setEnviando("registrar");
    setError("");
    try {
      onRegistrada(await api.post("/recepciones-stock", { ...cuerpo, huella: simulacion.huella }));
    } catch (e) {
      setError(e?.message || "No se pudo registrar la recepción.");
      setSimulacion(null);
      setEnviando("");
    }
  }

  const etiqueta = { fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".4px", color: "var(--text-muted)", display: "block", marginBottom: 4 };
  return createPortal(
    <div
      onMouseDown={(e) => { if (e.target === e.currentTarget && !enviando) onCerrar(); }}
      style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,.55)", zIndex: 11000, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}
    >
      <div className="ventana-recepcion" role="dialog" aria-modal="true" aria-label="Nueva recepción de stock" style={{ width: 920, maxWidth: "100%", maxHeight: "94vh", display: "flex", flexDirection: "column", background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius-lg)", boxShadow: "var(--shadow-lg)" }}>
        <div style={{ padding: "12px 18px", borderBottom: "1px solid var(--border)", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
          <strong style={{ fontSize: 15, display: "inline-flex", alignItems: "center", gap: 8 }}><PackagePlus size={17} style={{ color: "var(--primary)" }} /> Nueva recepción de stock</strong>
          <button type="button" onClick={onCerrar} disabled={!!enviando} className="btn btn-ghost" style={{ padding: 6 }} aria-label="Cerrar"><X size={18} /></button>
        </div>

        <div style={{ padding: "14px 18px", display: "flex", flexDirection: "column", gap: 14, overflowY: "auto", minHeight: 0 }}>
          {/* Cabecera */}
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
            <div style={{ flex: "1 1 200px", minWidth: 0 }}>
              <span style={etiqueta}>Sucursal que recibe *</span>
              <DropdownSelect
                value={sucursalId} onChange={setSucursalId} disabled={!!enviando} minWidth={240} style={{ width: "100%" }} placeholder="Elige la sucursal"
                options={contexto.sucursales.map((s) => ({ value: String(s.id), label: s.nombre, detalle: s.bsale_office_id ? `Sucursal ${s.bsale_office_id} de Bsale` : "Sin asociar a Bsale", color: s.bsale_office_id ? "#16a34a" : "#dc2626" }))}
              />
            </div>
            <div style={{ flex: "1 1 190px", minWidth: 0 }}>
              <span style={etiqueta}>Documento *</span>
              <DropdownSelect value={tipo} onChange={setTipo} disabled={!!enviando} minWidth={220} style={{ width: "100%" }} options={contexto.tipos.map((t) => ({ value: t.clave, label: t.nombre }))} />
            </div>
            <div style={{ flex: "1 1 150px", minWidth: 0 }}>
              <span style={etiqueta}>N° del documento {conNumero ? "*" : ""}</span>
              <input className="input campo-numero-documento" value={conNumero ? numero : ""} onChange={(e) => setNumero(e.target.value.slice(0, 40))} disabled={!conNumero || !!enviando} placeholder={conNumero ? "Ej: 12345" : "No aplica"} style={{ width: "100%" }} />
            </div>
            <div style={{ flex: "1 1 150px", minWidth: 0 }}>
              <span style={etiqueta}>Fecha del documento</span>
              <CampoFecha type="date" className="input" value={fecha} onChange={(e) => setFecha(e.target.value)} disabled={!!enviando} style={{ width: "100%" }} />
            </div>
          </div>
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
            <div style={{ flex: "1 1 240px", minWidth: 0 }}>
              <span style={etiqueta}>Proveedor (opcional)</span>
              <DropdownSelect
                value={proveedorId} onChange={setProveedorId} disabled={!!enviando} minWidth={260} style={{ width: "100%" }}
                options={[{ value: "", label: contexto.proveedores.length ? "Sin proveedor" : "No hay proveedores cargados" }, ...contexto.proveedores.map((p) => ({ value: String(p.id), label: p.razon_social, detalle: p.rut || undefined }))]}
              />
            </div>
            <div style={{ flex: "2 1 300px", minWidth: 0 }}>
              <span style={etiqueta}>Nota (opcional)</span>
              <input className="input" value={nota} onChange={(e) => setNota(e.target.value.slice(0, 300))} disabled={!!enviando} placeholder="Ej: llegó en dos bultos, falta una caja" style={{ width: "100%" }} />
            </div>
          </div>

          {/* Líneas */}
          <div>
            <span style={etiqueta}>Productos recibidos *</span>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "flex-start" }}>
            <div style={{ position: "relative", flex: "1 1 280px", minWidth: 0 }}>
              <Search size={14} style={{ position: "absolute", left: 10, top: 12, color: "var(--text-muted)" }} />
              <input className="input buscador-producto-recepcion" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); leerCodigo(q, { silencioso: true }); } }} disabled={!!enviando} placeholder="Buscar por SKU, SKU Marca, nombre o código de barras para agregar un producto…" style={{ width: "100%", paddingLeft: 30 }} />
              {q.trim().length >= 2 && (
                <div className="resultados-producto-recepcion" style={{ marginTop: 4, border: "1px solid var(--border)", borderRadius: 10, maxHeight: 200, overflowY: "auto", padding: 4, background: "var(--surface)" }}>
                  {buscando && <div style={{ padding: "10px", fontSize: 12.5, color: "var(--text-muted)" }}>Buscando…</div>}
                  {!buscando && productos.length === 0 && <div style={{ padding: "10px", fontSize: 12.5, color: "var(--text-muted)" }}>Ningún producto con SKU calza con «{q.trim()}».</div>}
                  {productos.map((p) => {
                    const ya = lineas.some((l) => l.producto_id === p.id);
                    return (
                      <button key={p.id} type="button" onClick={() => agregar(p)} style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", textAlign: "left", padding: "7px 10px", border: "none", borderRadius: 6, background: "transparent", cursor: "pointer", fontSize: 13, color: "var(--text)" }}>
                        <Plus size={14} style={{ color: "var(--primary)", flexShrink: 0 }} />
                        <span style={{ flex: 1, minWidth: 0 }}>
                          <span style={{ display: "block", fontWeight: 600, overflowWrap: "anywhere" }}>{p.nombre}</span>
                          <span style={{ display: "block", fontSize: 11.5, color: "var(--text-muted)" }}>{p.sku}<SkuMarcaCalce producto={p} texto={q} enLinea />{p.marca ? ` · ${p.marca}` : ""} · stock {num(p.stock)}{p.costo ? ` · costo ${clp(p.costo)}` : " · sin costo"}{p.en_bsale ? "" : " · se busca en Bsale por SKU"}{ya ? " · ya está en la recepción: se agrega otro lote" : ""}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
            <button type="button" className={`btn btn-sm ${escaner ? "btn-primary" : "btn-secondary"} btn-pistolear-recepcion`} onClick={() => { setUltimoLeido(null); setEscaner((v) => !v); }} disabled={!!enviando} title="Lee códigos de barras con la pistola: cada lectura agrega el producto o le suma una unidad" style={{ display: "inline-flex", alignItems: "center", gap: 6, height: 38, whiteSpace: "nowrap" }}>
              <ScanBarcode size={15} /> Pistolear
            </button>
            </div>
            {escaner && (
              <EscanerCodigoBarra
                onLeer={leerCodigo}
                onCerrar={cerrarEscaner}
                ultimo={ultimoLeido}
                ocupado={leyendo}
                titulo="Pistolear productos recibidos"
                ayuda="Cada lectura agrega el producto a la recepción (si ya está, le suma una unidad). Cierra con Esc para escribir lotes, cantidades o costos."
                zIndex={11500}
              />
            )}
            <div className="table-wrap" style={{ margin: "8px 0 0" }}>
              <table className="data-table tabla-compacta tabla-texto tabla-lineas-recepcion" style={{ minWidth: 760 }}>
                <thead>
                  <tr>
                    <th>Producto</th>
                    <th style={{ width: 130 }} title="Opcional. Para que el lote se pueda elegir en las guías necesita también su fecha de vencimiento">Lote</th>
                    <th style={{ width: 146 }} title="Opcional. Va junto con el lote">Vencimiento</th>
                    <th style={{ textAlign: "right", width: 96 }}>Cantidad</th>
                    <th style={{ textAlign: "right", width: 124 }}>Costo neto unit.</th>
                    <th style={{ textAlign: "right" }}>Subtotal</th>
                    <th style={{ width: 92 }} aria-label="Acciones" />
                  </tr>
                </thead>
                <tbody>
                  {lineas.length === 0 && <tr><td colSpan={7} style={{ textAlign: "center", padding: "22px 12px", color: "var(--text-muted)" }}>Busca arriba los productos que llegaron y agrégalos.</td></tr>}
                  {lineas.map((l) => {
                    const varios = lotesDelProducto(l.producto_id) > 1;
                    const vencido = l.vencimiento && l.vencimiento < hoyIso();
                    return (
                      <tr key={l.uid}>
                        <td style={{ minWidth: 180 }}>
                          {cambiandoUid === l.uid ? (
                            <>
                              <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginBottom: 4, overflowWrap: "anywhere" }}>Cambiar «{l.nombre}» ({l.sku}) por:</div>
                              <CambiarProductoFila actualId={l.producto_id} onElegir={(p) => cambiarProducto(l.uid, p)} onCancelar={() => setCambiandoUid(null)} />
                            </>
                          ) : (
                            <>
                              <div style={{ fontWeight: 600, overflowWrap: "anywhere" }}>{l.nombre}</div>
                              <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>{l.sku} · stock hoy {num(l.stock)}{varios ? " · otro lote" : ""}</div>
                            </>
                          )}
                        </td>
                        <td>
                          <input className="input campo-lote-recepcion" value={l.lote} onChange={(e) => cambiar(l.uid, "lote", e.target.value.toUpperCase().slice(0, 40))} disabled={!!enviando} placeholder="Opcional" style={{ width: "100%", minWidth: 96, height: 32 }} />
                        </td>
                        <td>
                          <CampoFecha type="date" className="input campo-vencimiento-recepcion" value={l.vencimiento} onChange={(e) => cambiar(l.uid, "vencimiento", e.target.value)} disabled={!!enviando} title={vencido ? "Esta fecha ya pasó" : "Fecha de vencimiento del lote"} style={{ width: "100%", minWidth: 128, height: 32, borderColor: vencido ? "#d97706" : undefined }} />
                        </td>
                        <td style={{ textAlign: "right" }}>
                          <input className="input campo-cantidad-recepcion" inputMode="decimal" value={l.cantidad} onChange={(e) => cambiar(l.uid, "cantidad", soloNumero(e.target.value))} disabled={!!enviando} style={{ width: 84, textAlign: "right", height: 32, borderColor: aNumero(l.cantidad) > 0 ? undefined : "#dc2626" }} />
                        </td>
                        <td style={{ textAlign: "right" }}>
                          <input className="input" inputMode="numeric" value={l.costo} onChange={(e) => cambiar(l.uid, "costo", soloNumero(e.target.value))} disabled={!!enviando} placeholder="$0" style={{ width: 108, textAlign: "right", height: 32 }} />
                        </td>
                        <td style={{ textAlign: "right", fontWeight: 700, whiteSpace: "nowrap" }}>{clp(aNumero(l.cantidad) * aNumero(l.costo))}</td>
                        <td style={{ textAlign: "right" }}>
                          <span style={{ display: "inline-flex", gap: 2 }}>
                            <button type="button" className="btn btn-ghost btn-sm btn-cambiar-producto" onClick={() => setCambiandoUid(cambiandoUid === l.uid ? null : l.uid)} disabled={!!enviando} title="Cambiar el producto de esta fila (conserva lote, vencimiento, cantidad y costo)" aria-label={`Cambiar el producto de la fila de ${l.sku}`} style={{ padding: "2px 6px", color: cambiandoUid === l.uid ? "var(--primary)" : undefined }}><ArrowLeftRight size={13} /></button>
                            <button type="button" className="btn btn-ghost btn-sm" onClick={() => otroLote(l.uid)} disabled={!!enviando} title="Otro lote de este producto (agrega una línea debajo)" style={{ padding: "2px 6px" }}><Plus size={13} /></button>
                            <button type="button" className="btn btn-ghost btn-sm" onClick={() => quitar(l.uid)} disabled={!!enviando} title="Quitar de la recepción" style={{ color: "#dc2626", padding: "2px 6px" }}><Trash2 size={13} /></button>
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                {lineas.length > 0 && (
                  <tfoot>
                    <tr>
                      <td style={{ fontWeight: 700 }}>Total · {lineas.length} línea{lineas.length === 1 ? "" : "s"}</td>
                      <td />
                      <td />
                      <td style={{ textAlign: "right", fontWeight: 700 }}>{num(totalUnidades)}</td>
                      <td />
                      <td style={{ textAlign: "right", fontWeight: 700, whiteSpace: "nowrap" }}>{clp(totalCosto)}</td>
                      <td />
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </div>

          {/* Resultado de la simulación */}
          {simulacionVigente && (
            <div className="simulacion-recepcion" style={{ border: `1px solid ${simulacion.problemas.length ? "#fecaca" : "#bbf7d0"}`, background: simulacion.problemas.length ? "#fef2f2" : "#f0fdf4", borderRadius: 10, padding: "10px 12px", fontSize: 12.5, lineHeight: 1.5 }}>
              <div style={{ fontWeight: 700, color: simulacion.problemas.length ? "#991b1b" : "#14532d", display: "flex", alignItems: "center", gap: 6, marginBottom: 4 }}>
                {simulacion.problemas.length ? <AlertTriangle size={15} /> : <CheckCircle2 size={15} />}
                {simulacion.problemas.length ? "La simulación encontró problemas: no se puede registrar todavía" : `Simulación correcta: entrarían ${num(simulacion.totales.unidades)} unidades por ${clp(simulacion.totales.costo)} a ${simulacion.sucursal?.nombre || "la sucursal"}`}
              </div>
              {simulacion.problemas.length > 0 && <ul style={{ margin: "0 0 4px", paddingLeft: 18, color: "#991b1b" }}>{simulacion.problemas.map((p, i) => <li key={i}>{p}</li>)}</ul>}
              {simulacion.avisos.length > 0 && <ul style={{ margin: "0 0 4px", paddingLeft: 18, color: "#92400e" }}>{simulacion.avisos.map((a, i) => <li key={i}>{a}</li>)}</ul>}
              {!simulacion.problemas.length && (
                <div style={{ color: "#166534" }}>
                  Bsale recibiría una recepción «{simulacion.solicitud.document}»{simulacion.documento.numero ? ` N° ${simulacion.documento.numero}` : ""} en la sucursal {simulacion.solicitud.officeId} con {simulacion.solicitud.details.length} línea{simulacion.solicitud.details.length === 1 ? "" : "s"}.
                  Stock en la sucursal: {simulacion.lineas.slice(0, 4).map((l) => `${l.sku} ${num(l.stock_antes)} → ${num(l.stock_despues)}`).join(" · ")}{simulacion.lineas.length > 4 ? ` · y ${simulacion.lineas.length - 4} más` : ""}.
                </div>
              )}
            </div>
          )}
          {faltanLotes && <div style={{ fontSize: 12.5, color: "var(--text-muted)" }}>Lote y vencimiento son opcionales: las líneas que van sin los dos se reciben igual, pero no aparecerán como lote al emitir guías. Si un producto llegó en varios lotes, usa «+» en la fila; si la fila quedó con el producto equivocado, cámbialo con «⇄» sin perder lo escrito.</div>}
          {error && <div style={{ fontSize: 12.5, color: "#dc2626", fontWeight: 600 }}>{error}</div>}
        </div>

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap", padding: "11px 18px", borderTop: "1px solid var(--border)", background: "var(--bg)" }}>
          <span style={{ fontSize: 12, color: "var(--text-muted)", flex: "1 1 240px", minWidth: 0 }}>
            {simulacionVigente ? "Si cambias algo hay que simular de nuevo." : "Primero simula: verás lo que se enviará a Bsale y cómo queda el stock, sin escribir nada."}
          </span>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <button type="button" className="btn btn-secondary" onClick={onCerrar} disabled={!!enviando}>Cancelar</button>
            <button type="button" className="btn btn-secondary btn-simular-recepcion" onClick={simular} disabled={!completo} style={{ display: "inline-flex", alignItems: "center", gap: 6 }} title="Vista previa: no escribe en Bsale ni en el inventario">
              <FlaskConical size={14} /> {enviando === "simular" ? "Simulando…" : "Simular"}
            </button>
            <button type="button" className="btn btn-primary btn-registrar-recepcion" onClick={registrar} disabled={!puedeRegistrar} style={{ display: "inline-flex", alignItems: "center", gap: 6 }} title={puedeRegistrar ? "Crea la recepción en Bsale y suma el stock al inventario" : contexto.emision_activa === false ? "Las escrituras en Bsale están apagadas en este servidor" : "Simula primero (y resuelve los problemas, si los hay)"}>
              <PackagePlus size={14} /> {enviando === "registrar" ? "Registrando…" : "Registrar recepción"}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/* Las líneas de una recepción, en su detalle. (2026-12-03) En una recepción
   registrada cada línea se puede CORREGIR: lote, vencimiento y costo neto
   unitario. La cantidad y el producto no (esas unidades ya entraron a Bsale y
   al inventario: eso se arregla con un ajuste de stock). Cada corrección queda
   anotada en la línea con quién la hizo y qué había antes. */
/* (2026-12-08) Pedido de Ariel: «permitir editar la columna Documento en la
   sección Recepción de stock». Ventana chica con tipo, número y fecha; el
   servidor guarda el rastro de cada corrección (Bsale no se toca). */
function EditarDocumentoRecepcion({ r, tipos, onCerrar, onGuardada }) {
  const [tipo, setTipo] = useState(r.tipo_documento || "");
  const [numero, setNumero] = useState(r.documento_numero || "");
  const [fecha, setFecha] = useState(r.documento_fecha || "");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  const conNumero = (tipos || []).find((t) => t.clave === tipo)?.con_numero !== false;

  async function guardar() {
    setGuardando(true);
    setError("");
    try {
      const res = await api.put(`/recepciones-stock/${r.id}/documento`, { tipo_documento: tipo, documento_numero: conNumero ? numero : "", documento_fecha: fecha || null });
      onGuardada?.(res?.recepcion, res?.avisos || []);
    } catch (e) {
      setError(e?.message || "No se pudo corregir el documento.");
    } finally {
      setGuardando(false);
    }
  }

  return createPortal(
    <div onClick={onCerrar} style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,.45)", zIndex: 11050, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div className="modal-documento-recepcion" onClick={(e) => e.stopPropagation()} style={{ width: 420, maxWidth: "100%", background: "var(--surface)", borderRadius: "var(--radius-lg)", border: "1px solid var(--border)", boxShadow: "var(--shadow-lg)" }}>
        <div style={{ padding: "12px 16px", borderBottom: "1px solid var(--border)", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
          <strong style={{ fontSize: 14.5, display: "inline-flex", alignItems: "center", gap: 6 }}><Pencil size={15} /> Documento de la recepción #{r.id}</strong>
          <button type="button" className="btn btn-ghost" onClick={onCerrar} style={{ padding: 6 }} title="Cerrar"><X size={16} /></button>
        </div>
        <div style={{ padding: "14px 16px", display: "flex", flexDirection: "column", gap: 12 }}>
          <label style={{ display: "block" }}>
            <span className="filter-label">Tipo de documento</span>
            <DropdownSelect value={tipo} onChange={setTipo} minWidth={200} style={{ width: "100%" }} options={(tipos || []).map((t) => ({ value: t.clave, label: t.nombre }))} />
          </label>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            {conNumero && (
              <label style={{ flex: "1 1 150px", minWidth: 0 }}>
                <span className="filter-label">N° de documento</span>
                <input className="input" value={numero} maxLength={40} onChange={(e) => setNumero(e.target.value)} style={{ width: "100%" }} />
              </label>
            )}
            <label style={{ flex: "1 1 150px", minWidth: 0 }}>
              <span className="filter-label">Fecha del documento</span>
              <DateFilter value={fecha} onChange={setFecha} placeholder="Sin fecha" className="input" />
            </label>
          </div>
          <div style={{ fontSize: 12, color: "var(--text-muted)" }}>Se corrige en la plataforma y queda registrado quién lo cambió. La recepción en Bsale no cambia.</div>
          {error && <div style={{ fontSize: 12.5, color: "#991b1b", background: "#fef2f2", border: "1px solid #fecaca", borderRadius: 8, padding: "7px 10px" }}>{error}</div>}
        </div>
        <div style={{ padding: "10px 16px", borderTop: "1px solid var(--border)", display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <button type="button" className="btn btn-secondary" onClick={onCerrar} disabled={guardando}>Cancelar</button>
          <button type="button" className="btn btn-primary" onClick={guardar} disabled={guardando || !tipo || (conNumero && !numero.trim())}>{guardando ? "Guardando…" : "Guardar"}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function LineasRecepcion({ r, onCorregida }) {
  const [editando, setEditando] = useState(null); // { id, lote, vencimiento, costo }
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  const corregible = r.estado === "registrada";

  const abrir = (l) => { setError(""); setEditando({ id: l.id, lote: l.lote || "", vencimiento: l.vencimiento || "", costo: String(Math.round(l.costo_unitario * 100) / 100).replace(".", ",") }); };
  const original = editando ? r.lineas.find((l) => l.id === editando.id) : null;
  const hayCambios = !!original && (editando.lote.trim().toUpperCase() !== (original.lote || "") || (editando.vencimiento || "") !== (original.vencimiento || "") || aNumero(editando.costo) !== original.costo_unitario);
  // Lote y vencimiento van juntos: con uno solo, la línea no queda como lote para las guías.
  const incompleto = !!editando && (!!editando.lote.trim() !== !!editando.vencimiento);

  async function guardar() {
    if (!editando || !hayCambios || guardando) return;
    setGuardando(true);
    setError("");
    try {
      const resp = await api.put(`/recepciones-stock/${r.id}/lineas/${editando.id}`, { lote: editando.lote.trim(), vencimiento: editando.vencimiento || "", costo_unitario: editando.costo === "" ? null : aNumero(editando.costo) });
      setEditando(null);
      onCorregida(resp.recepcion, resp.avisos || []);
    } catch (e) {
      setError(e?.message || "No se pudo corregir la línea.");
    } finally {
      setGuardando(false);
    }
  }

  return (
    <>
      <div className="table-wrap" style={{ margin: 0 }}>
        <table className="data-table tabla-compacta tabla-texto tabla-detalle-recepcion" style={{ minWidth: 660 }}>
          <thead>
            <tr>
              <th>Producto</th>
              <th>Lote</th>
              <th>Vencimiento</th>
              <th style={{ textAlign: "right" }}>Cantidad</th>
              <th style={{ textAlign: "right" }}>Costo neto unit.</th>
              <th style={{ textAlign: "right" }}>Subtotal</th>
              {corregible && <th style={{ width: 70 }} aria-label="Corregir" />}
            </tr>
          </thead>
          <tbody>
            {r.lineas.map((l, i) => {
              const enEdicion = editando && editando.id === l.id && l.id != null;
              const ultima = l.ediciones?.length ? l.ediciones[l.ediciones.length - 1] : null;
              return (
                <tr key={l.id ?? `${l.producto_id}-${i}`} className={enEdicion ? "linea-en-correccion" : undefined}>
                  <td style={{ minWidth: 200 }}>
                    <div style={{ fontWeight: 600, overflowWrap: "anywhere" }}>
                      <Link to={`/productos/editar/${l.producto_id}`} target="_blank" rel="noopener noreferrer" className="table-link" title="Abrir el producto en una pestaña nueva">{l.nombre}</Link>
                    </div>
                    <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
                      {l.sku}
                      {ultima && (
                        <span className="marca-linea-corregida" title={l.ediciones.map((e) => `${fechaHora(e.at)} · ${quien(e.por)}: lote ${e.antes.lote || "—"} → ${e.despues.lote || "—"}, venc. ${diaCorto(e.antes.vencimiento) || "—"} → ${diaCorto(e.despues.vencimiento) || "—"}, costo ${clp(e.antes.costo_unitario)} → ${clp(e.despues.costo_unitario)}`).join("\n")} style={{ marginLeft: 6, color: "#b45309", fontWeight: 600, cursor: "help" }}>
                          · corregida por {quien(ultima.por)} el {fechaHora(ultima.at)}
                        </span>
                      )}
                    </div>
                  </td>
                  {enEdicion ? (
                    <>
                      <td><input autoFocus className="input campo-corregir-lote" value={editando.lote} onChange={(e) => setEditando({ ...editando, lote: e.target.value.toUpperCase().slice(0, 40) })} disabled={guardando} placeholder="Sin lote" style={{ width: "100%", minWidth: 96, height: 32 }} /></td>
                      <td><CampoFecha type="date" className="input campo-corregir-vencimiento" value={editando.vencimiento} onChange={(e) => setEditando({ ...editando, vencimiento: e.target.value })} disabled={guardando} style={{ width: "100%", minWidth: 128, height: 32 }} /></td>
                      <td style={{ textAlign: "right", fontWeight: 700, whiteSpace: "nowrap" }} title="La cantidad ya entró a Bsale y al inventario: se corrige con un ajuste de stock">{num(l.cantidad)}</td>
                      <td style={{ textAlign: "right" }}><input className="input campo-corregir-costo" inputMode="decimal" value={editando.costo} onChange={(e) => setEditando({ ...editando, costo: soloNumero(e.target.value) })} onKeyDown={(e) => { if (e.key === "Enter") guardar(); }} disabled={guardando} placeholder="$0" style={{ width: 108, textAlign: "right", height: 32 }} /></td>
                      <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>{clp(l.cantidad * aNumero(editando.costo))}</td>
                      <td style={{ textAlign: "right" }}>
                        <span style={{ display: "inline-flex", gap: 2 }}>
                          <button type="button" className="btn btn-ghost btn-sm btn-guardar-correccion" onClick={guardar} disabled={!hayCambios || guardando} title={hayCambios ? "Guardar la corrección" : "No hay cambios"} aria-label="Guardar la corrección" style={{ padding: "2px 6px", color: hayCambios ? "#15803d" : undefined }}><Check size={15} /></button>
                          <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setEditando(null); setError(""); }} disabled={guardando} title="Cancelar" aria-label="Cancelar la corrección" style={{ padding: "2px 6px" }}><X size={15} /></button>
                        </span>
                      </td>
                    </>
                  ) : (
                    <>
                      <td style={{ whiteSpace: "nowrap", fontWeight: 600 }}>{l.lote || "—"}</td>
                      <td style={{ whiteSpace: "nowrap" }}>{l.vencimiento ? diaCorto(l.vencimiento) : "—"}</td>
                      <td style={{ textAlign: "right", fontWeight: 700, whiteSpace: "nowrap" }}>{num(l.cantidad)}</td>
                      <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>{clp(l.costo_unitario)}</td>
                      <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>{clp(l.subtotal)}</td>
                      {corregible && (
                        <td style={{ textAlign: "right" }}>
                          {l.id != null && (
                            <button type="button" className="btn btn-ghost btn-sm btn-corregir-linea" onClick={() => abrir(l)} disabled={guardando} title="Corregir lote, vencimiento o costo de esta línea" aria-label={`Corregir la línea de ${l.sku}`} style={{ padding: "2px 6px" }}><Pencil size={13} /></button>
                          )}
                        </td>
                      )}
                    </>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {editando && (
        <div className="ayuda-correccion-linea" style={{ fontSize: 12, color: error ? "#dc2626" : "var(--text-muted)", fontWeight: error ? 600 : 400, marginTop: 6, lineHeight: 1.45 }}>
          {error || (incompleto
            ? "Lote y vencimiento van juntos: con uno solo, la línea no queda como lote para elegir en las guías."
            : "Se corrige el lote, el vencimiento y el costo neto. La cantidad no (ya entró a Bsale y al inventario). El costo del producto no cambia y la recepción de Bsale conserva el costo con que se registró.")}
        </div>
      )}
    </>
  );
}

export default function RecepcionStock() {
  const [contexto, setContexto] = useState(null);
  const [recepciones, setRecepciones] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [toast, setToast] = useState(null);
  const [nueva, setNueva] = useState(false);
  const [q, setQ] = useState("");
  const [tipo, setTipo] = useState("");
  const [desde, setDesde] = useState("");
  const [hasta, setHasta] = useState("");
  const [pagina, setPagina] = useState(1);
  const [abierta, setAbierta] = useState(null);
  const [editandoDoc, setEditandoDoc] = useState(null); // (2026-12-08) recepción cuyo documento se corrige
  // (2026-11-26) Pestaña «Otras casas dentales»: los pedidos del portal se
  // piden recién al abrirla (ruta propia, con el permiso de Recepción de stock).
  const { puede } = useAuth();
  const [vista, setVista] = useState("recepciones");
  const [pedidosPortal, setPedidosPortal] = useState(null);
  const [errorPedidos, setErrorPedidos] = useState("");
  useEffect(() => {
    if (vista !== "otras_casas" || pedidosPortal !== null) return undefined;
    let vivo = true;
    setErrorPedidos("");
    api.get("/stock-clientes/solicitudes-otras-casas")
      .then((r) => { if (vivo) setPedidosPortal(Array.isArray(r) ? r : []); })
      .catch((e) => { if (vivo) setErrorPedidos(e?.message || "No se pudieron cargar los pedidos del portal."); });
    return () => { vivo = false; };
  }, [vista, pedidosPortal]);

  const cargar = useCallback(async () => {
    setCargando(true);
    try {
      const [c, r] = await Promise.all([api.get("/recepciones-stock/contexto"), api.get("/recepciones-stock")]);
      setContexto(c);
      setRecepciones(Array.isArray(r?.recepciones) ? r.recepciones : []);
    } catch (e) {
      setToast({ type: "error", message: e?.message || "No se pudieron cargar las recepciones." });
      setRecepciones((prev) => prev || []);
    } finally {
      setCargando(false);
    }
  }, []);
  useEffect(() => { cargar(); }, [cargar]);
  useEffect(() => { setPagina(1); setAbierta(null); }, [q, tipo, desde, hasta]);

  const texto = sinTildes(q.trim());
  const filtradas = useMemo(
    () => (recepciones || []).filter((r) => (!tipo || r.tipo_documento === tipo) && (!desde || diaLocal(r.created_at) >= desde) && (!hasta || diaLocal(r.created_at) <= hasta) && (!texto || sinTildes(`#${r.id} ${r.tipo_nombre} ${r.documento_numero || ""} ${r.proveedor} ${r.sucursal} ${r.usuario_email} ${r.nota} ${r.lineas.map((l) => `${l.sku} ${l.nombre} ${l.lote || ""}`).join(" ")}`).includes(texto))),
    [recepciones, tipo, desde, hasta, texto],
  );
  const paginaActual = Math.min(pagina, Math.max(1, Math.ceil(filtradas.length / POR_PAGINA)));
  const visibles = filtradas.slice((paginaActual - 1) * POR_PAGINA, paginaActual * POR_PAGINA);

  const kpis = useMemo(() => {
    const registradas = (recepciones || []).filter((r) => r.estado === "registrada");
    const mes = new Date().toISOString().slice(0, 7);
    const delMes = registradas.filter((r) => mesDe(r.created_at) === mes);
    return {
      mes: delMes.length,
      unidades: delMes.reduce((a, r) => a + r.total_unidades, 0),
      costo: delMes.reduce((a, r) => a + r.total_costo, 0),
      total: registradas.length,
      ultima: registradas[0] || null,
    };
  }, [recepciones]);

  async function exportar() {
    try {
      const XLSX = await import("xlsx");
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(filtradas.map((r) => ({
        "N°": r.id, Fecha: fechaHora(r.created_at), Documento: r.tipo_nombre, "N° documento": r.documento_numero || "", "Fecha documento": diaCorto(r.documento_fecha), Sucursal: r.sucursal,
        Proveedor: r.proveedor, Líneas: r.total_lineas, Unidades: r.total_unidades, "Costo total": r.total_costo, "Recepción Bsale": r.bsale_reception_id ?? "", Estado: r.estado === "registrada" ? "Registrada" : "Fallida", Usuario: r.usuario_email, Nota: r.nota,
      }))), "Recepciones");
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(filtradas.flatMap((r) => r.lineas.map((l) => ({
        "Recepción N°": r.id, Fecha: fechaHora(r.created_at), Documento: `${r.tipo_nombre}${r.documento_numero ? ` ${r.documento_numero}` : ""}`, SKU: l.sku, Producto: l.nombre, Lote: l.lote || "", Vencimiento: diaCorto(l.vencimiento), Cantidad: l.cantidad, "Costo neto unitario": l.costo_unitario, Subtotal: l.subtotal,
      })))), "Productos");
      XLSX.writeFile(wb, "recepciones-de-stock.xlsx");
    } catch (err) {
      setToast({ type: "error", message: err?.message || "No se pudo exportar." });
    }
  }

  const bloqueo = contexto?.listo === false
    ? contexto.mensaje
    : contexto && !contexto.bsale_configurado
      ? "La integración con Bsale no está configurada en este servidor: se puede simular, pero no registrar."
      : contexto && contexto.sucursales.length === 0
        ? "El Inventario no tiene sucursales activas: créalas o tráelas de Bsale en Inventario → Sucursales."
        : null;

  return (
    <div className="page pagina-recepcion-stock">
      {toast && <Toast type={toast.type} message={toast.message} onClose={() => setToast(null)} />}
      {editandoDoc && (
        <EditarDocumentoRecepcion
          r={editandoDoc}
          tipos={contexto?.tipos || []}
          onCerrar={() => setEditandoDoc(null)}
          onGuardada={(nueva, avisos) => {
            setEditandoDoc(null);
            if (nueva) setRecepciones((prev) => (prev || []).map((x) => (x.id === nueva.id ? nueva : x)));
            setToast({ type: avisos?.length ? "warning" : "success", message: avisos?.length ? `Documento corregido. ${avisos.join(" ")}` : `Documento de la recepción #${nueva?.id ?? ""} corregido.` });
          }}
        />
      )}
      {nueva && contexto && (
        <ModalRecepcion
          contexto={contexto}
          onCerrar={() => setNueva(false)}
          onRegistrada={(r) => {
            setNueva(false);
            // (2026-11-17) Costo recibido mayor que el del producto: no cambia solo, queda por confirmar.
            const porConfirmar = Number(r?.costos_por_confirmar) || 0;
            const costo = porConfirmar
              ? ` ${porConfirmar} producto${porConfirmar === 1 ? " llegó" : "s llegaron"} con un costo mayor al del catálogo: el costo no cambió y quedó por confirmar en Productos → Actualización de precios (definitivo o momentáneo).`
              : "";
            setToast({
              type: r?.avisos?.length ? "warning" : porConfirmar ? "info" : "success",
              message: `${r?.avisos?.length ? `Recepción #${r.recepcion?.id} registrada en Bsale, con avisos: ${r.avisos[0]}` : `Recepción #${r.recepcion?.id} registrada: el stock ya está en el inventario${r.bsale_reception_id ? ` (recepción ${r.bsale_reception_id} de Bsale)` : ""}.`}${costo}`,
            });
            cargar();
          }}
        />
      )}

      <div className="page-header">
        <div style={{ minWidth: 0 }}>
          <h1 className="page-title">Recepción de stock</h1>
          <p className="page-subtitle">Carga el stock que llega con guía, factura, despacho interno o sin documento, con el lote y el vencimiento de cada producto. La recepción se crea en Bsale y suma las unidades al inventario de la sucursal.</p>
        </div>
        <div className="page-actions" style={{ flexWrap: "wrap" }}>
          <button type="button" className="btn btn-secondary" onClick={exportar} disabled={!filtradas.length} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><Download size={14} /> Excel</button>
          <button type="button" className="btn btn-secondary" onClick={cargar} disabled={cargando} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><RefreshCw size={14} className={cargando ? "spin" : ""} /> Actualizar</button>
          <button type="button" className="btn btn-primary btn-nueva-recepcion" onClick={() => setNueva(true)} disabled={!contexto || contexto.listo === false || contexto.sucursales.length === 0} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <PackagePlus size={15} /> Nueva recepción
          </button>
        </div>
      </div>

      {/* (2026-11-26) Vistas: las recepciones de siempre y el panel de productos de otras casas dentales pedidos por el portal.
          (2026-12-03) Ese panel pasa a llamarse «Portal Clientes» y se suma «Casas dentales»: dónde se compra más, según las recepciones. */}
      <div className="pagos-tabs tabs-recepcion-stock" role="tablist" aria-label="Vistas de Recepción de stock" style={{ marginBottom: 12, flexWrap: "wrap" }}>
        {[
          { value: "recepciones", label: "Recepciones", Icono: PackagePlus },
          { value: "casas", label: "Casas dentales", Icono: Building2, ayuda: "Resumen de las casas dentales (proveedores) donde más se compra, según las recepciones de stock registradas" },
          { value: "otras_casas", label: "Portal Clientes", Icono: Store, ayuda: "Productos de otras casas dentales que los clientes piden por el portal: lo que puede llegar a bodega sin estar en nuestro catálogo" },
        ].map((p) => (
          <button key={p.value} type="button" role="tab" aria-selected={vista === p.value} className={vista === p.value ? "activo" : ""} onClick={() => setVista(p.value)} title={p.ayuda} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <p.Icono size={15} /> {p.label}
          </button>
        ))}
      </div>

      {vista === "casas" && (
        recepciones === null
          ? <div className="surface"><div className="surface-body" style={{ color: "var(--text-muted)", fontSize: 13 }}>Cargando las recepciones…</div></div>
          : <PanelComprasCasas recepciones={recepciones} />
      )}

      {vista === "otras_casas" && (
        pedidosPortal === null
          ? <div className="surface"><div className="surface-body" style={{ color: errorPedidos ? "var(--danger)" : "var(--text-muted)", fontSize: 13 }}>{errorPedidos || "Cargando los pedidos del portal…"}</div></div>
          : <PanelOtrasCasas pedidos={pedidosPortal} onAbrirPedido={puede("monitoreo_stock") || puede("mis_clientes") ? (id) => window.open(`/pedidos-portal?pedido=${id}`, "_blank", "noopener") : undefined} />
      )}

      {vista === "recepciones" && (<>
      {bloqueo && (
        <div style={{ display: "flex", gap: 10, fontSize: 13, color: "#78350f", background: "#fffbeb", border: "1px solid #fde68a", borderRadius: 10, padding: "10px 14px", marginBottom: 14 }}>
          <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 1, color: "#d97706" }} /> {bloqueo}
        </div>
      )}

      <div className="stats-row">
        <div className="stat-card">
          <div className="stat-label">Recepciones de este mes</div>
          <div className="stat-value">{num(kpis.mes)}</div>
          <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginTop: 2 }}>{num(kpis.total)} en total</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Unidades recibidas (mes)</div>
          <div className="stat-value">{num(kpis.unidades)}</div>
          <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginTop: 2 }}>sumadas al inventario</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Costo recibido (mes)</div>
          <div className="stat-value">{clp(kpis.costo)}</div>
          <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginTop: 2 }}>a costo neto de cada recepción</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Última recepción</div>
          <div className="stat-value" style={{ fontSize: 20 }}>{kpis.ultima ? `#${kpis.ultima.id}` : "—"}</div>
          <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginTop: 2 }}>{kpis.ultima ? `${fechaHora(kpis.ultima.created_at)} · ${quien(kpis.ultima.usuario_email)}` : "Todavía no hay recepciones"}</div>
        </div>
      </div>

      <div className="filter-bar" style={{ alignItems: "flex-end", gap: 12, flexWrap: "wrap" }}>
        <div className="filter-field" style={{ flex: "2 1 240px", minWidth: 0 }}>
          <label className="filter-label">Buscar</label>
          <span style={{ position: "relative", display: "block" }}>
            <Search size={14} style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", color: "var(--text-muted)", pointerEvents: "none" }} />
            <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="N° de documento, proveedor, SKU, producto…" style={{ width: "100%", paddingLeft: 30 }} />
          </span>
        </div>
        <div className="filter-field" style={{ flex: "1 1 180px", minWidth: 0, maxWidth: 260 }}>
          <label className="filter-label">Documento</label>
          <DropdownSelect value={tipo} onChange={setTipo} minWidth={200} style={{ width: "100%" }} options={[{ value: "", label: "Todos" }, ...(contexto?.tipos || []).map((t) => ({ value: t.clave, label: t.nombre }))]} />
        </div>
        <div className="filter-field" style={{ flex: "0 1 auto", minWidth: 0 }}>
          <label className="filter-label">Recibidas entre</label>
          <span style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
            <span style={{ width: 142 }}><DateFilter value={desde} onChange={setDesde} placeholder="Desde" maxDate={hasta ? new Date(`${hasta}T00:00:00`) : undefined} className="input campo-desde-recepcion" /></span>
            <span style={{ fontSize: 12, color: "var(--text-muted)" }}>y</span>
            <span style={{ width: 142 }}><DateFilter value={hasta} onChange={setHasta} placeholder="Hasta" minDate={desde ? new Date(`${desde}T00:00:00`) : undefined} className="input campo-hasta-recepcion" /></span>
          </span>
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center", marginLeft: "auto" }}>
          <BotonLimpiarFiltros hay={!!q.trim() || !!tipo || !!desde || !!hasta} onLimpiar={() => { setQ(""); setTipo(""); setDesde(""); setHasta(""); }} />
        </div>
      </div>

      <div className="table-wrap" style={{ marginTop: 12 }}>
        <table className="data-table tabla-compacta tabla-texto tabla-recepciones" style={{ minWidth: 760 }}>
          <thead>
            <tr>
              <th style={{ width: 28 }} aria-label="Detalle" />
              <th>Recepción</th>
              <th>Documento</th>
              <th>Sucursal · proveedor</th>
              <th style={{ textAlign: "right" }}>Unidades</th>
              <th style={{ textAlign: "right" }}>Costo total</th>
              <th>Bsale</th>
            </tr>
          </thead>
          <tbody>
            {recepciones === null && <tr><td colSpan={7} style={{ textAlign: "center", padding: "40px 0", color: "var(--text-muted)" }}>Cargando…</td></tr>}
            {recepciones !== null && filtradas.length === 0 && (
              <tr><td colSpan={7} style={{ textAlign: "center", padding: "40px 16px", color: "var(--text-muted)" }}>
                {recepciones.length ? (desde && hasta && desde > hasta ? "El rango de fechas está al revés: «desde» es posterior a «hasta»." : "Ninguna recepción calza con los filtros.") : "Todavía no hay recepciones. Registra la primera con «Nueva recepción»."}
              </td></tr>
            )}
            {visibles.map((r) => {
              const ab = abierta === r.id;
              const fallida = r.estado !== "registrada";
              return (
                <Fragment key={r.id}>
                  <tr className="fila-recepcion" onClick={() => setAbierta(ab ? null : r.id)} style={{ cursor: "pointer", background: ab ? "var(--bg)" : undefined }} title={ab ? "Ocultar el detalle" : "Ver los productos de la recepción"}>
                    <td style={{ color: "var(--text-muted)" }}>{ab ? <ChevronDown size={15} /> : <ChevronRight size={15} />}</td>
                    <td>
                      <div style={{ fontWeight: 700 }}>#{r.id}</div>
                      <div style={{ fontSize: 11.5, color: "var(--text-muted)", whiteSpace: "nowrap" }}>{fechaHora(r.created_at)} · {quien(r.usuario_email)}</div>
                    </td>
                    <td>
                      <div style={{ display: "flex", alignItems: "flex-start", gap: 4 }}>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 600 }}>{r.tipo_nombre}{r.documento_numero ? ` N° ${r.documento_numero}` : ""}</div>
                          {r.documento_fecha && <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>del {diaCorto(r.documento_fecha)}</div>}
                          {(r.documento_ediciones || []).length > 0 && (
                            <div style={{ fontSize: 11, color: "#b45309" }} title={(r.documento_ediciones || []).map((e) => `${fechaHora(e.at)} · ${quien(e.por)}: ${[e.antes?.documento_numero ? `N° ${e.antes.documento_numero}` : "sin N°", e.antes?.documento_fecha || ""].filter(Boolean).join(" ")}`).join("\n")}>
                              Corregido
                            </div>
                          )}
                        </div>
                        <button type="button" className="btn btn-ghost btn-editar-documento" onClick={(e) => { e.stopPropagation(); setEditandoDoc(r); }} title="Corregir el documento (tipo, número y fecha)" aria-label={`Corregir el documento de la recepción #${r.id}`} style={{ padding: 3, lineHeight: 0, minWidth: 0, color: "var(--text-muted)" }}>
                          <Pencil size={13} />
                        </button>
                      </div>
                    </td>
                    <td style={{ maxWidth: 240, overflowWrap: "anywhere" }}>
                      {r.sucursal || "—"}
                      {r.proveedor && <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>{r.proveedor}</div>}
                    </td>
                    <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                      <div style={{ fontWeight: 700 }}>{num(r.total_unidades)}</div>
                      <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>{r.total_lineas} producto{r.total_lineas === 1 ? "" : "s"}</div>
                    </td>
                    <td style={{ textAlign: "right", fontWeight: 700, whiteSpace: "nowrap" }}>{clp(r.total_costo)}</td>
                    <td>
                      {fallida
                        ? <span style={{ fontSize: 11.5, fontWeight: 700, color: "#b91c1c", background: "#fee2e2", borderRadius: 999, padding: "2px 9px", whiteSpace: "nowrap" }} title={r.error || "Bsale no la registró: el inventario no se tocó"}>No registrada</span>
                        : <span style={{ fontSize: 11.5, fontWeight: 700, color: r.error ? "#b45309" : "#15803d", background: r.error ? "#fef3c7" : "#dcfce7", borderRadius: 999, padding: "2px 9px", whiteSpace: "nowrap" }} title={r.error || "Recepción creada en Bsale"}>{r.bsale_reception_id ? `Recepción ${r.bsale_reception_id}` : "Registrada"}{r.error ? " · con avisos" : ""}</span>}
                    </td>
                  </tr>
                  {ab && (
                    <tr className="detalle-recepcion">
                      <td colSpan={7} style={{ background: "var(--bg)", padding: "12px 14px" }}>
                        {r.nota && <div style={{ fontSize: 12.5, color: "var(--text-soft)", marginBottom: 8 }}><strong>Nota:</strong> {r.nota}</div>}
                        {r.error && <div style={{ fontSize: 12.5, color: fallida ? "#991b1b" : "#92400e", background: fallida ? "#fef2f2" : "#fffbeb", border: `1px solid ${fallida ? "#fecaca" : "#fde68a"}`, borderRadius: 8, padding: "7px 10px", marginBottom: 8 }}>{r.error}</div>}
                        <LineasRecepcion
                          r={r}
                          onCorregida={(nueva, avisos) => {
                            setRecepciones((prev) => (prev || []).map((x) => (x.id === nueva.id ? nueva : x)));
                            setToast({ type: avisos?.length ? "warning" : "success", message: avisos?.length ? `Línea corregida, con avisos: ${avisos.join(" ")}` : `Línea de la recepción #${nueva.id} corregida.` });
                          }}
                        />
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      <Paginador pagina={paginaActual} total={filtradas.length} onCambiar={(p) => { setPagina(p); setAbierta(null); }} />
      </>)}
    </div>
  );
}
