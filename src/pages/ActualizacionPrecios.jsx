import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import { AlertTriangle, ArrowLeft, CheckCircle2, CloudUpload, Copy, Download, ExternalLink, FileSpreadsheet, History, Loader2, PackagePlus, Percent, Plus, RefreshCw, Scale, Search, Tags, Undo2, X } from "lucide-react";
import ConfirmModal from "../components/ConfirmModal";
import { api } from "../lib/api";
import { useStickyState } from "../lib/useStickyState";
import { costoDeLista } from "../lib/listas";
import { useUnsavedChanges } from "../context/UnsavedChangesContext";
import DropdownSelect from "../components/ui/DropdownSelect";
import MultiSelect from "../components/ui/MultiSelect";
import BotonLimpiarFiltros from "../components/BotonLimpiarFiltros";
import Toast from "../components/Toast";
import SkuMarcaCalce from "../components/SkuMarcaCalce";
import { calzaSkuMarca } from "../lib/skuProducto";

/* ── Actualización de precios → Google Sheet (2026-11-12) ────────────────────
   Pedido de Ariel (punto 7 del lote del 2026-11-09): «manejar desde la
   plataforma la actualización de precios; la actualización se envía a un
   Google Sheet […] y desde la plataforma se pueden dar permisos».

   La plataforma manda y el Sheet «Lista de Precios» se lee. Tres pestañas:
   · Precios: grilla para cambiar costo y listas (en NETO, como los guarda la
     plataforma). Dos pasos: «Simular» muestra qué cambia y dónde queda en el
     Sheet sin guardar nada; solo con esa simulación vigente se habilita
     «Guardar y enviar al Sheet». Guardar es lo mismo que editar el producto
     (actualiza Bsale y deja el cambio en el historial) y además lo envía.
   · Google Sheet: conexión, cola de envío y «Nivelar» (dejar el Sheet igual a
     la plataforma), también en dos pasos y con Excel de diferencias.
   · Historial: los últimos cambios de precio y si llegaron al Sheet.
   Entra el admin o quien tenga «actualizar_precios» en su perfil; el costo se
   ve y se cambia solo con «ver_costos» (el servidor lo vuelve a exigir).
   (2026-12-22) Pedido de Ariel: «crear nuevo campo Costo 2 […] se asocia a la
   lista de precios 2; la lista 3 sigue asociada a la lista 2; el costo 1 solo
   tiene asociada la lista 1». Los dos costos se editan aquí; el Sheet tiene una
   sola columna de costo, así que recibe solo el Costo 1. */

const POR_PAGINA = 20;
const MAX_POR_GUARDADO = 80; // productos por llamada al servidor (cada guardado también actualiza Bsale)
const MAX_CAMBIOS = 1500; // productos con cambios que se simulan y guardan de una vez, por tandas
const SIN_MARCA = "__sin_marca";
const IVA = 1.19;
const FACTOR_LISTA_3 = 1.08;
const CAMPOS = ["costo", "costo2", "lista1", "lista2", "lista3"];
const CAMPOS_SHEET = CAMPOS.filter((c) => c !== "costo2"); // el libro tiene una sola columna de costo
const esCosto = (campo) => campo === "costo" || campo === "costo2";
const NOMBRE_CAMPO = { costo: "Costo 1", costo2: "Costo 2", lista1: "Lista 1", lista2: "Lista 2", lista3: "Lista 3" };
const NOMBRE_ORIGEN = { edicion: "Edición", carga_masiva: "Carga masiva", reversion: "Carga deshecha", nivelacion: "Nivelación" };
const ESTADO_SHEET = {
  previo: { texto: "Anterior al envío", clase: "badge-neutral", ayuda: "Cambio hecho antes de activar el envío al Sheet: no se envía. Para dejar el Sheet al día está «Nivelar»." },
  pendiente: { texto: "Por enviar", clase: "badge-warning", ayuda: "En la cola: sale en segundos o, a más tardar, en la próxima pasada (cada 5 minutos)." },
  enviando: { texto: "Enviando", clase: "badge-primary", ayuda: "Un proceso lo está escribiendo en el Sheet." },
  enviado: { texto: "En el Sheet", clase: "badge-success", ayuda: "Quedó escrito en el Sheet." },
  omitido: { texto: "No corresponde", clase: "badge-neutral", ayuda: "No se escribe en el Sheet." },
  error: { texto: "Con error", clase: "badge-danger", ayuda: "Falló al escribir en el Sheet." },
};

const num = (n) => (n == null || n === "" ? "—" : Number(n).toLocaleString("es-CL", { maximumFractionDigits: 2 }));
const clp = (n) => (n == null || n === "" ? "—" : `$${num(n)}`);
const bruto = (neto) => Math.round(Number(neto) * IVA);
const sinTildes = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const quien = (email) => (email ? String(email).split("@")[0] : "Sistema");
const fechaHora = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleString("es-CL", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
};
const fechaCorta = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("es-CL", { day: "2-digit", month: "2-digit", year: "numeric" });
};

/* Lee lo que la persona escribió: «12.500», «12500», «1.234,5» o «1234.5».
   null = vacío (sin cambio); NaN = no es un número válido. */
function leerNumero(texto, conDecimales) {
  let s = String(texto ?? "").replace(/[$\s]/g, "");
  if (!s) return null;
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
  const n = Number(s);
  if (!Number.isFinite(n) || n < 0) return NaN;
  return conDecimales ? Math.round(n * 100) / 100 : Math.round(n);
}

/* Qué cambia de verdad en un producto respecto de lo guardado. */
function cambiosDe(p, ed) {
  const lista = [];
  let invalido = false;
  for (const campo of CAMPOS) {
    const texto = ed?.[campo];
    if (texto === undefined || String(texto).trim() === "") continue;
    const n = leerNumero(texto, esCosto(campo));
    if (Number.isNaN(n)) {
      invalido = true;
      continue;
    }
    if ((Number(p[campo]) || 0) === n) continue;
    lista.push({ campo, antes: p[campo] ?? null, ahora: n });
  }
  return { lista, invalido };
}

const caja = { border: "1px solid var(--border)", borderRadius: "var(--radius-lg)", background: "var(--surface)", padding: "14px 16px", minWidth: 0 };
const tituloCaja = { fontSize: 14, fontWeight: 700, display: "flex", alignItems: "center", gap: 7, marginBottom: 4 };
const textoSuave = { fontSize: 12.5, color: "var(--text-muted)", lineHeight: 1.5 };

function Aviso({ tipo = "alerta", children }) {
  const c = tipo === "error" ? { color: "#991b1b", bg: "#fef2f2", borde: "#fecaca", icono: "#dc2626" } : tipo === "ok" ? { color: "#14532d", bg: "#f0fdf4", borde: "#bbf7d0", icono: "#16a34a" } : { color: "#78350f", bg: "#fffbeb", borde: "#fde68a", icono: "#d97706" };
  const Icono = tipo === "ok" ? CheckCircle2 : AlertTriangle;
  return (
    <div style={{ display: "flex", gap: 10, fontSize: 13, color: c.color, background: c.bg, border: `1px solid ${c.borde}`, borderRadius: 10, padding: "10px 14px", marginBottom: 12, lineHeight: 1.5 }}>
      <Icono size={16} style={{ flexShrink: 0, marginTop: 2, color: c.icono }} />
      <div style={{ minWidth: 0, overflowWrap: "anywhere" }}>{children}</div>
    </div>
  );
}

function Paginador({ pagina, total, onCambiar, etiqueta, porPagina = POR_PAGINA }) {
  const paginas = Math.max(1, Math.ceil(total / porPagina));
  if (total <= porPagina) return null;
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap", padding: "10px 4px", fontSize: 12.5, color: "var(--text-soft)" }}>
      <span>{(pagina - 1) * porPagina + 1}–{Math.min(pagina * porPagina, total)} de {total.toLocaleString("es-CL")} {etiqueta}</span>
      <span style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
        <button type="button" className="btn btn-secondary btn-sm" disabled={pagina <= 1} onClick={() => onCambiar(pagina - 1)}>Anterior</button>
        <span>Página {pagina} de {paginas}</span>
        <button type="button" className="btn btn-secondary btn-sm" disabled={pagina >= paginas} onClick={() => onCambiar(pagina + 1)}>Siguiente</button>
      </span>
    </div>
  );
}

function ChipSheet({ fila }) {
  const e = ESTADO_SHEET[fila.sheet_estado];
  if (!e) return <span style={{ color: "var(--text-muted)" }}>—</span>;
  const detalle = fila.sheet_error ? `${e.ayuda} ${fila.sheet_error}` : e.ayuda;
  return (
    <>
      <span className={`badge ${e.clase}`} title={detalle}>{e.texto}</span>
      {fila.sheet_estado === "error" && <div style={{ fontSize: 11.5, color: "#b91c1c", marginTop: 3, maxWidth: 240, overflowWrap: "anywhere" }}>{fila.sheet_error || "Sin detalle"}{fila.sheet_intentos ? ` · intento ${fila.sheet_intentos} de 8` : ""}</div>}
      {fila.sheet_estado === "omitido" && fila.sheet_error && <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginTop: 3, maxWidth: 240, overflowWrap: "anywhere" }}>{fila.sheet_error}</div>}
    </>
  );
}

/* ── Celda editable de un precio ─────────────────────────────────────────── */
function CeldaPrecio({ original, texto, onCambiar, onSalir, conDecimales, placeholder, pie, etiqueta, deshabilitado, enfocar = false }) {
  const editado = texto !== undefined;
  const n = editado && String(texto).trim() !== "" ? leerNumero(texto, conDecimales) : null;
  const invalido = Number.isNaN(n);
  const cambia = n != null && !invalido && (Number(original) || 0) !== n;
  const mostrado = editado ? texto : original == null || Number(original) === 0 ? "" : num(original);
  return (
    <td style={{ textAlign: "right", verticalAlign: "top", whiteSpace: "nowrap" }}>
      <input
        className="input celda-precio"
        inputMode="decimal"
        aria-label={etiqueta}
        value={mostrado}
        placeholder={placeholder || "—"}
        disabled={deshabilitado}
        autoFocus={enfocar}
        onChange={(e) => onCambiar(e.target.value)}
        onBlur={onSalir}
        onFocus={(e) => e.target.select()}
        style={{ width: 104, height: 32, textAlign: "right", padding: "0 8px", fontVariantNumeric: "tabular-nums", borderColor: invalido ? "#dc2626" : cambia ? "#d97706" : undefined, background: invalido ? "#fef2f2" : cambia ? "#fffbeb" : undefined, fontWeight: cambia ? 700 : 500 }}
      />
      <div style={{ fontSize: 11, color: invalido ? "#b91c1c" : "var(--text-muted)", marginTop: 2, minHeight: 14 }}>
        {/* (2026-11-17) «antes …» va en su propia línea: en una sola, con un ajuste masivo todas las celdas
            se ensanchaban y la tabla dejaba de caber en un notebook de 13". */}
        {invalido ? "No es un número" : cambia ? <><span style={{ color: "#b45309", fontWeight: 600 }}>antes {original == null || Number(original) === 0 ? "vacío" : clp(original)}</span>{pie ? <><br />{pie}</> : null}</> : pie}
      </div>
    </td>
  );
}

/* ── Celda del Costo 2 (2026-12-30) ──────────────────────────────────────────
   Pedido de Ariel: el Costo 2 no va siempre habilitado. Sin él la celda ofrece
   «Agregar» y las listas 2 y 3 usan el Costo 1; «Quitar» lo deja en 0, que es
   lo mismo que no tenerlo (y queda en el historial de precios). */
function CeldaCosto2({ p, texto, costo1, onCambiar, onSalir, deshabilitado }) {
  const guardado = Number(p.costo2) > 0;
  if (!guardado && texto === undefined) {
    return (
      <td style={{ textAlign: "right", verticalAlign: "top", whiteSpace: "nowrap" }}>
        <button type="button" className="btn btn-secondary btn-sm agregar-costo2" aria-label={`Agregar Costo 2 a ${p.sku || p.nombre}`} title="Habilita un costo propio para las listas 2 y 3" onClick={() => onCambiar("")} disabled={deshabilitado} style={{ width: 104, height: 32, justifyContent: "center", borderStyle: "dashed", boxShadow: "none" }}>
          <Plus size={13} /> Agregar
        </button>
        <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 2, minHeight: 14 }}>{costo1 > 0 ? "usa el Costo 1" : null}</div>
      </td>
    );
  }
  const n = texto === undefined ? Number(p.costo2) : leerNumero(texto, true);
  const quitar = () => {
    if (guardado) { onCambiar("0"); return; }
    onCambiar("");
    onSalir();
  };
  return (
    <CeldaPrecio
      etiqueta={`Costo 2 de ${p.sku}`}
      original={p.costo2}
      texto={texto}
      conDecimales
      enfocar={texto === ""}
      onCambiar={onCambiar}
      onSalir={onSalir}
      pie={n > 0
        ? <button type="button" className="quitar-costo2" onClick={quitar} disabled={deshabilitado} title="Las listas 2 y 3 vuelven a usar el Costo 1" style={{ background: "none", border: 0, padding: 0, font: "inherit", color: "var(--text-muted)", textDecoration: "underline", cursor: "pointer" }}>Quitar</button>
        : costo1 > 0 ? "usa el Costo 1" : null}
      deshabilitado={deshabilitado}
    />
  );
}

/* ── Ajuste masivo (2026-11-17) ──────────────────────────────────────────────
   Qué campos, cuánto y cómo redondear. Al aplicar solo se ESCRIBE en la grilla
   (nada se guarda): el cambio se revisa, se simula y se guarda como siempre. */
const CAMPOS_MASIVO = [
  { value: "costo", label: "Costo 1", detalle: "El de la lista 1" },
  { value: "costo2", label: "Costo 2", detalle: "El de las listas 2 y 3" },
  { value: "lista1", label: "Lista 1" },
  { value: "lista2", label: "Lista 2" },
  { value: "lista3", label: "Lista 3", detalle: "Solo las que tienen precio fijo" },
];
function ModalAjusteMasivo({ total, filtro, verCostos, conCosto2, onCerrar, onAplicar }) {
  const [campos, setCampos] = useState(["lista1"]);
  const [modo, setModo] = useState("porcentaje"); // 'porcentaje' | 'margen'
  const [sentido, setSentido] = useState("subir");
  const [valor, setValor] = useState("");
  const [redondeo, setRedondeo] = useState("1");
  const opciones = CAMPOS_MASIVO.filter((c) => (esCosto(c.value) ? verCostos && modo === "porcentaje" && (c.value === "costo" || conCosto2) : true));
  const elegidos = campos.filter((c) => opciones.some((o) => o.value === c));
  const n = Number(String(valor).replace(",", "."));
  const valido = Number.isFinite(n) && n > 0 && (modo === "margen" ? n < 95 : sentido === "bajar" ? n < 100 : n <= 500);
  const demasiados = total > MAX_CAMBIOS;
  const puede = valido && elegidos.length > 0 && !demasiados && total > 0;
  const alternar = (c) => setCampos((prev) => (prev.includes(c) ? prev.filter((x) => x !== c) : [...prev, c]));
  const etiqueta = { fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".4px", color: "var(--text-muted)", display: "block", marginBottom: 5 };
  const nombres = elegidos.map((c) => NOMBRE_CAMPO[c]).join(", ");

  return createPortal(
    <div onClick={onCerrar} style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,.5)", zIndex: 11050, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div className="modal-ajuste-masivo" role="dialog" aria-modal="true" aria-label="Ajuste masivo de precios" onClick={(e) => e.stopPropagation()} style={{ width: 560, maxWidth: "100%", maxHeight: "92vh", overflow: "auto", background: "var(--surface)", borderRadius: "var(--radius-lg)", border: "1px solid var(--border)", boxShadow: "var(--shadow-lg)" }}>
        <div style={{ padding: "14px 18px", borderBottom: "1px solid var(--border)", display: "flex", justifyContent: "space-between", gap: 10, alignItems: "flex-start" }}>
          <div style={{ minWidth: 0 }}>
            <strong style={{ fontSize: 15, display: "inline-flex", alignItems: "center", gap: 7 }}><Percent size={16} style={{ color: "var(--primary)" }} /> Ajuste masivo</strong>
            <div style={textoSuave}>
              Se aplica a <b>{total.toLocaleString("es-CL")} producto{total === 1 ? "" : "s"}</b>: {filtro ? `los del filtro actual (${filtro})` : "todo el catálogo, porque no hay filtros puestos"}.
            </div>
          </div>
          <button type="button" className="btn btn-ghost" onClick={onCerrar} style={{ padding: 6, flexShrink: 0 }} title="Cerrar"><X size={16} /></button>
        </div>
        <div style={{ padding: "14px 18px", display: "flex", flexDirection: "column", gap: 14, fontSize: 13 }}>
          {demasiados && <Aviso>Son más de {MAX_CAMBIOS.toLocaleString("es-CL")} productos: acota el filtro (por marca o categoría) y aplica el ajuste por partes.</Aviso>}
          <div>
            <span style={etiqueta}>Qué se ajusta</span>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {[{ value: "porcentaje", label: "Subir o bajar un porcentaje" }, ...(verCostos ? [{ value: "margen", label: "Fijar el margen sobre el costo" }] : [])].map((o) => (
                <label key={o.value} style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "6px 10px", borderRadius: 8, border: `1px solid ${modo === o.value ? "var(--primary)" : "var(--border)"}`, background: modo === o.value ? "var(--primary-light)" : "transparent", cursor: "pointer" }}>
                  <input type="radio" name="modo-masivo" checked={modo === o.value} onChange={() => setModo(o.value)} /> {o.label}
                </label>
              ))}
            </div>
          </div>
          <div>
            <span style={etiqueta}>{modo === "margen" ? "En qué listas" : "En qué costos y listas"}</span>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {opciones.map((c) => (
                <label key={c.value} title={c.detalle || ""} style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "6px 10px", borderRadius: 8, border: `1px solid ${elegidos.includes(c.value) ? "var(--primary)" : "var(--border)"}`, background: elegidos.includes(c.value) ? "var(--primary-light)" : "transparent", cursor: "pointer" }}>
                  <input type="checkbox" checked={elegidos.includes(c.value)} onChange={() => alternar(c.value)} /> {c.label}
                </label>
              ))}
            </div>
            {modo === "porcentaje" && <div style={{ ...textoSuave, marginTop: 5 }}>La lista 3 solo se ajusta en los productos que la tienen con precio fijo; en el resto sigue calculándose sola desde la lista 2.</div>}
          </div>
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "flex-end" }}>
            {modo === "porcentaje" && (
              <div style={{ flex: "1 1 150px", minWidth: 0 }}>
                <span style={etiqueta}>Sentido</span>
                <DropdownSelect value={sentido} onChange={setSentido} minWidth={160} style={{ width: "100%" }} options={[{ value: "subir", label: "Subir" }, { value: "bajar", label: "Bajar" }]} />
              </div>
            )}
            <label style={{ flex: "1 1 130px", minWidth: 0 }}>
              <span style={etiqueta}>{modo === "margen" ? "Margen (%)" : "Porcentaje (%)"}</span>
              <input className="input campo-porcentaje-masivo" inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value.replace(/[^\d.,]/g, ""))} placeholder={modo === "margen" ? "35" : "5"} style={{ width: "100%" }} autoFocus />
            </label>
            <div style={{ flex: "1 1 170px", minWidth: 0 }}>
              <span style={etiqueta}>Redondear los precios a</span>
              <DropdownSelect value={redondeo} onChange={setRedondeo} minWidth={180} style={{ width: "100%" }} options={[{ value: "1", label: "$1 (sin redondear)" }, { value: "10", label: "$10" }, { value: "50", label: "$50" }, { value: "100", label: "$100" }]} />
            </div>
          </div>
          <div style={{ ...textoSuave, border: "1px solid var(--border)", borderRadius: 10, padding: "9px 12px", background: "var(--bg)" }}>
            {puede
              ? modo === "margen"
                ? <>Cada precio de <b>{nombres}</b> quedará en <b>costo ÷ (1 − {String(n).replace(".", ",")} %)</b>: un margen de {String(n).replace(".", ",")} % sobre el precio.{conCosto2 ? " La lista 1 se calcula con el Costo 1; las listas 2 y 3, con el Costo 2." : ""} Los productos sin costo se saltan.</>
                : <><b>{nombres}</b> {sentido === "subir" ? "sube" : "baja"} un <b>{String(n).replace(".", ",")} %</b> en los productos que ya tienen ese valor.</>
              : "Elige al menos una opción y escribe el porcentaje."}
            {" "}El resultado queda <b>escrito en la grilla, sin guardar</b>: después se revisa, se simula y se guarda.
          </div>
        </div>
        <div style={{ padding: "12px 18px", borderTop: "1px solid var(--border)", display: "flex", justifyContent: "flex-end", gap: 8, flexWrap: "wrap" }}>
          <button type="button" className="btn btn-ghost" onClick={onCerrar}>Cancelar</button>
          <button type="button" className="btn btn-primary" disabled={!puede} onClick={() => onAplicar({ campos: elegidos, modo, valor: modo === "porcentaje" && sentido === "bajar" ? -n : n, redondeo: Number(redondeo) || 1 })}>
            Escribir el ajuste en la grilla
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/* ── Pestaña «Precios» ───────────────────────────────────────────────────── */
function PestanaPrecios({ productos, cargando, verCostos, estado, ediciones, setEdiciones, onGuardado, onParaCotizaciones, setToast }) {
  const [q, setQ] = useStickyState("actualizacionPrecios.q", "");
  const [categoria, setCategoria] = useStickyState("actualizacionPrecios.categoria", "");
  // (2026-11-17) Filtro por marca (pedido de Ariel): junto con el ajuste masivo permite subir o bajar una marca entera.
  // (2026-12-08) Pedido de Ariel: el filtro de marca es de selección múltiple y con buscador.
  const [marcasGuardadas, setMarcas] = useStickyState("actualizacionPrecios.marcas", []);
  const marcasSel = useMemo(() => (Array.isArray(marcasGuardadas) ? marcasGuardadas : []), [marcasGuardadas]);
  const [mostrar, setMostrar] = useState("");
  const [pagina, setPagina] = useState(1);
  const [sim, setSim] = useState(null); // { clave, datos }
  const [verSim, setVerSim] = useState(false);
  const [ocupado, setOcupado] = useState("");
  const [avance, setAvance] = useState(null); // { hechos, total } mientras se simula o guarda por tandas
  const [resultado, setResultado] = useState(null);
  const [masivoAbierto, setMasivoAbierto] = useState(false);

  // La ficha de un producto enlaza aquí con ?q=<SKU>: llega con ese producto buscado.
  useEffect(() => {
    const qUrl = new URLSearchParams(window.location.search).get("q");
    if (qUrl) { setQ(qUrl); setCategoria(""); setMarcas([]); }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const porId = useMemo(() => new Map((productos || []).map((p) => [String(p.id), p])), [productos]);
  const categorias = useMemo(() => [...new Set((productos || []).map((p) => String(p.categoria || "").trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, "es")), [productos]);
  const marcas = useMemo(() => {
    const cuenta = new Map();
    for (const p of productos || []) {
      const m = String(p.marca || "").trim();
      if (m) cuenta.set(m, (cuenta.get(m) || 0) + 1);
    }
    return [...cuenta.entries()].sort((a, b) => a[0].localeCompare(b[0], "es", { sensitivity: "base" }));
  }, [productos]);

  // Productos con algo escrito que de verdad cambia (o que no se entiende).
  const pendientes = useMemo(() => {
    const lista = [];
    for (const [id, ed] of Object.entries(ediciones)) {
      const p = porId.get(id);
      if (!p) continue;
      const c = cambiosDe(p, ed);
      if (c.lista.length || c.invalido) lista.push({ p, ...c });
    }
    return lista;
  }, [ediciones, porId]);
  const conCambios = pendientes.filter((x) => x.lista.length);
  const invalidos = pendientes.filter((x) => x.invalido).length;
  const cuerpo = useMemo(() => conCambios.map((x) => ({ id: x.p.id, ...Object.fromEntries(x.lista.map((c) => [c.campo, c.ahora])) })), [conCambios]);
  const clave = JSON.stringify(cuerpo);
  const simVigente = !!sim && sim.clave === clave;
  // (2026-12-17) Aviso previo: las cotizaciones cuyo margen cambiaría se muestran ANTES de guardar.
  const cambiosPrevios = useMemo(() => cuerpo.map(({ id, ...ahora }) => ({ producto_id: id, ahora })), [cuerpo]);
  const [previa, setPrevia] = useState(null); // { clave, cargando, total }
  const previaLista = !!previa && previa.clave === JSON.stringify(cambiosPrevios) && !previa.cargando;
  // (2026-11-17) Ya no hay tope de 80 por guardado: con más, se simula y se guarda por tandas, con el avance a la vista.
  const demasiados = conCambios.length > MAX_CAMBIOS;

  // La barra se fija abajo mientras hay cambios sin guardar. Con position:sticky no
  // sirve: `.content` recorta en horizontal y eso la deja como caja de desplazamiento
  // que nunca se desplaza. Se mide el hueco que deja en la página y se fija sobre él.
  const huecoBarra = useRef(null);
  const barraRef = useRef(null);
  const [caja, setCaja] = useState(null); // { left, width, alto }
  const fijar = pendientes.length > 0;
  useEffect(() => {
    const hueco = huecoBarra.current;
    if (!fijar || !hueco) { setCaja(null); return undefined; }
    const medir = () => {
      const r = hueco.getBoundingClientRect();
      const alto = barraRef.current ? barraRef.current.offsetHeight : 0;
      setCaja((c) => (c && c.left === r.left && c.width === r.width && c.alto === alto ? c : { left: r.left, width: r.width, alto }));
    };
    medir();
    const observador = new ResizeObserver(medir);
    observador.observe(hueco);
    if (barraRef.current) observador.observe(barraRef.current);
    window.addEventListener("resize", medir);
    return () => { observador.disconnect(); window.removeEventListener("resize", medir); };
  }, [fijar]);
  const barraFija = fijar && caja ? { position: "fixed", left: caja.left, width: caja.width, bottom: 12, zIndex: 40, paddingRight: 84, boxShadow: "0 8px 28px -8px rgba(15,23,42,.35)" } : null;
  const idsPendientes = useMemo(() => new Set(pendientes.map((x) => String(x.p.id))), [pendientes]);

  const texto = sinTildes(q.trim());
  const filtrados = useMemo(() => (productos || []).filter((p) => {
    if (categoria && String(p.categoria || "").trim() !== categoria) return false;
    if (marcasSel.length) {
      const m = String(p.marca || "").trim();
      if (!(m ? marcasSel.includes(m) : marcasSel.includes(SIN_MARCA))) return false;
    }
    if (mostrar === "cambios" && !idsPendientes.has(String(p.id))) return false;
    if (mostrar === "sin_lista1" && Number(p.lista1) > 0) return false;
    if (mostrar === "sin_costo" && Number(p.costo) > 0) return false;
    if (mostrar === "inactivos" && String(p.estado || "").toLowerCase() !== "inactivo") return false;
    if (mostrar === "sin_sku" && p.con_sku !== false) return false;
    return !texto || sinTildes(`${p.sku || ""} ${p.nombre} ${p.marca || ""}`).includes(texto) || calzaSkuMarca(p, texto);
  }), [productos, categoria, marcasSel, mostrar, texto, idsPendientes]);
  useEffect(() => { setPagina(1); }, [q, categoria, marcasSel, mostrar]);
  const paginaActual = Math.min(pagina, Math.max(1, Math.ceil(filtrados.length / POR_PAGINA)));
  const visibles = filtrados.slice((paginaActual - 1) * POR_PAGINA, paginaActual * POR_PAGINA);

  const escribir = (id, campo, valor) => setEdiciones((prev) => ({ ...prev, [id]: { ...(prev[id] || {}), [campo]: valor } }));
  // Al salir de la celda: si quedó vacía o igual a lo guardado, se suelta la edición.
  const soltar = (p, campo) => setEdiciones((prev) => {
    const ed = prev[p.id];
    if (!ed || ed[campo] === undefined) return prev;
    const n = String(ed[campo]).trim() === "" ? null : leerNumero(ed[campo], esCosto(campo));
    if (n !== null && (Number.isNaN(n) || (Number(p[campo]) || 0) !== n)) return prev;
    const { [campo]: _fuera, ...resto } = ed;
    const siguiente = { ...prev };
    if (Object.keys(resto).length) siguiente[p.id] = resto;
    else delete siguiente[p.id];
    return siguiente;
  });

  /* El servidor recibe hasta 80 productos por llamada (cada guardado también
     actualiza Bsale): con más cambios se va por tandas y se junta el resultado. */
  const tandas = () => {
    const out = [];
    for (let i = 0; i < cuerpo.length; i += MAX_POR_GUARDADO) out.push(cuerpo.slice(i, i + MAX_POR_GUARDADO));
    return out;
  };

  async function simular() {
    setOcupado("simular");
    setResultado(null);
    const partes = tandas();
    setAvance(partes.length > 1 ? { hechos: 0, total: cuerpo.length } : null);
    try {
      const datos = { simulacion: true, recibidos: 0, con_cambios: 0, sheet: null, productos: [] };
      let hechos = 0;
      for (const parte of partes) {
        const r = await api.post("/precios-sheet/precios/simular", { cambios: parte });
        datos.recibidos += r?.recibidos || 0;
        datos.con_cambios += r?.con_cambios || 0;
        datos.productos.push(...(r?.productos || []));
        // Si alguna tanda no pudo revisar el Sheet, se dice (con el motivo de esa tanda).
        if (!datos.sheet || r?.sheet?.disponible === false) datos.sheet = r?.sheet || datos.sheet;
        hechos += parte.length;
        if (partes.length > 1) setAvance({ hechos, total: cuerpo.length });
      }
      setSim({ clave, datos });
      setVerSim(true);
    } catch (e) {
      setToast({ type: "error", message: e?.message || "No se pudo simular." });
    } finally {
      setOcupado("");
      setAvance(null);
    }
  }

  async function guardar() {
    if (!simVigente) return;
    setOcupado("guardar");
    const partes = tandas();
    setAvance(partes.length > 1 ? { hechos: 0, total: cuerpo.length } : null);
    const total = { guardados: 0, errores: [], sheet: null, mensaje: "" };
    let fallo = null;
    let hechos = 0;
    try {
      for (const parte of partes) {
        const r = await api.post("/precios-sheet/precios/guardar", { cambios: parte });
        total.guardados += r?.guardados || 0;
        total.errores.push(...(r?.errores || []));
        if (r?.sheet) total.sheet = r.sheet;
        // (2026-12-10) Lo guardado queda para ofrecer llevarlo a las cotizaciones abiertas.
        // (2026-12-17) Si el aviso previo nombró cotizaciones, la lista para elegirlas se abre sola.
        if (r?.cotizaciones_cambios?.length) onParaCotizaciones?.(r.cotizaciones_cambios, previaLista && previa.total > 0);
        hechos += parte.length;
        if (partes.length > 1) setAvance({ hechos, total: cuerpo.length });
      }
    } catch (e) {
      fallo = e?.message || "No se pudieron guardar los precios.";
    }
    // Lo que alcanzó a guardarse sale de la grilla; queda marcado lo que falló o no se alcanzó a enviar.
    const enviados = new Set(cuerpo.slice(0, hechos).map((c) => String(c.id)));
    const conError = new Set(total.errores.map((e) => String(e.id)));
    setEdiciones((prev) => Object.fromEntries(Object.entries(prev).filter(([id]) => !enviados.has(id) || conError.has(id))));
    setSim(null);
    setVerSim(false);
    setOcupado("");
    setAvance(null);
    if (hechos > 0) {
      total.mensaje = `${total.guardados} producto(s) actualizados${total.errores.length ? `, ${total.errores.length} con error` : ""}${fallo ? `; quedaron ${cuerpo.length - hechos} sin guardar` : ""}.`;
      setResultado(total);
      await onGuardado();
    }
    setToast(fallo
      ? { type: "error", message: hechos > 0 ? `Se guardó una parte y luego falló: ${fallo} Lo que falta sigue marcado en la grilla.` : fallo }
      : { type: total.errores.length ? "warning" : "success", message: total.mensaje || "Precios guardados." });
  }

  /* (2026-11-17) Ajuste masivo: «en esta sección se actualizan masivamente los
     costos y precios de distintos listados». Aplica un porcentaje (o fija el
     margen sobre el costo) a TODOS los productos del filtro actual —una marca,
     una categoría, una búsqueda— y lo deja escrito en la grilla, sin guardar:
     después se revisa, se simula y se guarda como cualquier otro cambio. */
  function aplicarMasivo({ campos, modo, valor, redondeo }) {
    const redondear = (n) => Math.max(0, Math.round(n / redondeo) * redondeo);
    let tocados = 0;
    let sinBase = 0;
    const siguiente = { ...ediciones };
    for (const p of filtrados) {
      const ed = { ...(siguiente[p.id] || {}) };
      let cambio = false;
      // El costo que rige para calcular el margen: el escrito en la grilla o el guardado.
      const vigente = (c) => {
        const escrito = ed[c] !== undefined && String(ed[c]).trim() !== "" ? leerNumero(ed[c], true) : null;
        return escrito != null && !Number.isNaN(escrito) ? escrito : Number(p[c]) || 0;
      };
      const costos = { costo: vigente("costo"), costo2: vigente("costo2") };
      for (const campo of campos) {
        let nuevo = null;
        if (modo === "margen") {
          // Precio para que el margen (sobre el precio) sea el pedido: costo / (1 − margen).
          const costoLista = costoDeLista(costos, campo);
          if (!(costoLista > 0)) { sinBase++; continue; }
          nuevo = redondear(costoLista / (1 - valor / 100));
        } else {
          const base = Number(p[campo]) || 0;
          // Una lista 3 vacía se calcula sola desde la lista 2, y un Costo 2 vacío sigue al Costo 1: no se tocan.
          if (!(base > 0)) { if (campo !== "lista3" && campo !== "costo2") sinBase++; continue; }
          nuevo = esCosto(campo) ? Math.max(0, Math.round(base * (1 + valor / 100) * 100) / 100) : redondear(base * (1 + valor / 100));
        }
        if (nuevo === (Number(p[campo]) || 0)) continue;
        ed[campo] = String(nuevo).replace(".", ",");
        cambio = true;
      }
      if (cambio) { siguiente[p.id] = ed; tocados++; }
    }
    setEdiciones(siguiente);
    setSim(null);
    setMasivoAbierto(false);
    setMostrar("cambios");
    setToast({
      type: tocados ? "info" : "warning",
      message: tocados
        ? `Ajuste escrito en ${tocados} producto${tocados === 1 ? "" : "s"}: revísalo, simula y guarda. Nada se ha guardado todavía.${sinBase ? ` ${sinBase} valor(es) se saltaron por no tener precio o costo de base.` : ""}`
        : "El ajuste no cambia ningún producto del filtro (sin precio o costo de base, o ya estaban así).",
    });
  }

  // La columna «Costo 2» aparece cuando la base ya la tiene (la fila trae la clave).
  const conCosto2 = verCostos && (productos || []).some((p) => "costo2" in p);
  const columnas = 4 + (verCostos ? 1 : 0) + (conCosto2 ? 1 : 0);
  const sheetListo = estado?.configurado && estado?.acceso?.ok && estado?.migracion;

  return (
    <>
      {resultado && (
        <Aviso tipo={resultado.errores?.length || ["error", "sin_configurar", "sin_migracion"].includes(resultado.sheet?.estado) ? "alerta" : "ok"}>
          <b>{resultado.mensaje}</b> {resultado.sheet?.mensaje ? <>Google Sheet: {resultado.sheet.mensaje}</> : null}
          {resultado.errores?.length > 0 && <div style={{ marginTop: 4 }}>No se guardaron (siguen marcados en la grilla): {resultado.errores.map((e) => `${e.sku || `#${e.id}`}: ${e.mensaje}`).join(" · ")}</div>}
          <div><button type="button" onClick={() => setResultado(null)} style={{ background: "none", border: "none", padding: 0, marginTop: 4, color: "inherit", textDecoration: "underline", cursor: "pointer", fontSize: 12.5, fontFamily: "inherit" }}>Ocultar</button></div>
        </Aviso>
      )}

      <div className="filter-bar" style={{ alignItems: "flex-end", gap: 12, flexWrap: "wrap" }}>
        <div className="filter-field" style={{ flex: "2 1 240px", minWidth: 0 }}>
          <label className="filter-label">Buscar</label>
          <span style={{ position: "relative", display: "block" }}>
            <Search size={14} style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", color: "var(--text-muted)", pointerEvents: "none" }} />
            <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="SKU, SKU Marca, producto o marca…" style={{ width: "100%", paddingLeft: 30 }} />
          </span>
        </div>
        <div className="filter-field" style={{ flex: "1 1 190px", minWidth: 0, maxWidth: 280 }}>
          <label className="filter-label">Categoría</label>
          <DropdownSelect value={categoria} onChange={setCategoria} minWidth={220} style={{ width: "100%" }} options={[{ value: "", label: "Todas" }, ...categorias.map((c) => ({ value: c, label: c }))]} />
        </div>
        <div className="filter-field" style={{ flex: "1 1 180px", minWidth: 0, maxWidth: 260 }}>
          {/* (2026-12-10) Pedido de Ariel: el filtro de marca se limpia solo, sin tocar los demás filtros
              (enlace «Limpiar» junto al título y botón al pie del menú). */}
          <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 6 }}>
            <label className="filter-label">Marca</label>
            {marcasSel.length > 0 && (
              <button
                type="button"
                onClick={() => setMarcas([])}
                title="Quitar el filtro de marca (vuelve a mostrar todas)"
                style={{ display: "inline-flex", alignItems: "center", gap: 3, background: "none", border: "none", padding: 0, color: "var(--primary, #28aeb1)", fontSize: 11.5, fontWeight: 700, cursor: "pointer", fontFamily: "inherit", whiteSpace: "nowrap" }}
              >
                <X size={12} /> Limpiar
              </button>
            )}
          </div>
          <MultiSelect
            value={marcasSel}
            onChange={(v) => setMarcas(Array.isArray(v) ? v : [])}
            minWidth={260}
            style={{ width: "100%" }}
            placeholder="Todas"
            title="Elige una o varias marcas; escribe en el buscador para encontrarlas"
            pie={({ cerrar }) => (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={!marcasSel.length}
                onClick={() => { setMarcas([]); cerrar(); }}
                style={{ width: "100%", display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 6 }}
              >
                <X size={13} /> Limpiar filtro de marca
              </button>
            )}
            options={[
              ...marcas.map(([m, n]) => ({ value: m, label: m, detalle: `${n.toLocaleString("es-CL")} producto${n === 1 ? "" : "s"}` })),
              { value: SIN_MARCA, label: "Sin marca" },
            ]}
          />
        </div>
        <div className="filter-field" style={{ flex: "1 1 180px", minWidth: 0, maxWidth: 260 }}>
          <label className="filter-label">Mostrar</label>
          <DropdownSelect
            value={mostrar}
            onChange={setMostrar}
            minWidth={230}
            style={{ width: "100%" }}
            options={[
              { value: "", label: "Todos los productos" },
              { value: "cambios", label: "Con cambios sin guardar" },
              { value: "sin_lista1", label: "Sin precio en lista 1" },
              ...(verCostos ? [{ value: "sin_costo", label: "Sin costo" }] : []),
              { value: "sin_sku", label: "Sin SKU", detalle: "Transitorios: no van al Sheet" },
              { value: "inactivos", label: "Inactivos" },
            ]}
          />
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginLeft: "auto" }}>
          <BotonLimpiarFiltros hay={!!q.trim() || !!categoria || marcasSel.length > 0 || !!mostrar} onLimpiar={() => { setQ(""); setCategoria(""); setMarcas([]); setMostrar(""); }} />
          <button
            type="button"
            className="btn btn-secondary btn-ajuste-masivo"
            onClick={() => setMasivoAbierto(true)}
            disabled={!filtrados.length || !!ocupado}
            title="Subir o bajar en un porcentaje (o fijar un margen) el costo o las listas de todos los productos del filtro"
            style={{ display: "inline-flex", alignItems: "center", gap: 6, whiteSpace: "nowrap" }}
          >
            <Percent size={14} /> Ajuste masivo
          </button>
        </div>
      </div>
      <div style={{ ...textoSuave, margin: "8px 2px 10px" }}>
        Los precios se escriben en <b>neto</b>, como los guarda la plataforma; al Sheet llegan con IVA (neto × 1,19). La lista 3 vacía se calcula sola (lista 2 × 1,08); escribir 0 la devuelve a ese cálculo. {conCosto2 ? "El Costo 1 es el de la lista 1 y el Costo 2, el de las listas 2 y 3; un Costo 2 vacío (o en 0) usa el Costo 1, y no va al Sheet. " : ""}Los productos sin SKU (transitorios) también se cambian aquí, pero no van al Sheet.
      </div>
      {masivoAbierto && (
        <ModalAjusteMasivo
          total={filtrados.length}
          filtro={[marcasSel.length ? `${marcasSel.length === 1 ? "marca" : "marcas"} ${marcasSel.map((m) => (m === SIN_MARCA ? "sin marca" : m)).join(", ")}` : "", categoria ? `categoría ${categoria}` : "", q.trim() ? `búsqueda «${q.trim()}»` : "", mostrar ? "filtro «Mostrar»" : ""].filter(Boolean).join(" · ")}
          verCostos={verCostos}
          conCosto2={conCosto2}
          onCerrar={() => setMasivoAbierto(false)}
          onAplicar={aplicarMasivo}
        />
      )}

      <div className="table-wrap">
        <table className="data-table tabla-compacta tabla-texto tabla-actualizacion-precios" style={{ minWidth: conCosto2 ? 880 : verCostos ? 800 : 680 }}>
          <thead>
            <tr>
              <th>Producto</th>
              {verCostos && <th style={{ textAlign: "right", width: 126 }} title={conCosto2 ? "Costo neto de la lista 1" : "Costo neto"}>{conCosto2 ? "Costo 1" : "Costo"}</th>}
              {conCosto2 && <th style={{ textAlign: "right", width: 126 }} title="Costo neto de las listas 2 y 3">Costo 2</th>}
              <th style={{ textAlign: "right", width: 126 }} title="Web y cliente particular">Lista 1 (neto)</th>
              <th style={{ textAlign: "right", width: 126 }} title="Compra Ágil">Lista 2 (neto)</th>
              <th style={{ textAlign: "right", width: 126 }} title="Licitación 24 meses">Lista 3 (neto)</th>
            </tr>
          </thead>
          <tbody>
            {cargando && !productos && <tr><td colSpan={columnas} style={{ textAlign: "center", padding: "40px 0", color: "var(--text-muted)" }}>Cargando los productos…</td></tr>}
            {productos && filtrados.length === 0 && <tr><td colSpan={columnas} style={{ textAlign: "center", padding: "40px 16px", color: "var(--text-muted)" }}>{productos.length ? "Ningún producto calza con los filtros." : "No hay productos con SKU."}</td></tr>}
            {visibles.map((p) => {
              const ed = ediciones[p.id] || {};
              const vigente = (campo) => {
                const n = ed[campo] !== undefined && String(ed[campo]).trim() !== "" ? leerNumero(ed[campo], esCosto(campo)) : null;
                return n != null && !Number.isNaN(n) ? n : Number(p[campo]) || 0;
              };
              const costos = { costo: verCostos ? vigente("costo") : 0, costo2: conCosto2 ? vigente("costo2") : 0 };
              // El margen de cada lista sale con su costo: la 1 con el Costo 1; la 2, con el Costo 2.
              const pieLista = (neto, lista) => {
                const costo = costoDeLista(costos, lista);
                if (!(neto > 0)) return null;
                const margen = costo > 0 ? `margen ${num(Math.round((1 - costo / neto) * 1000) / 10)}%` : "";
                // Con las dos columnas de costo el margen va en su propia línea: así la tabla cabe en un notebook de 13".
                return <>con IVA {clp(bruto(neto))}{margen ? (conCosto2 ? <><br />{margen}</> : ` · ${margen}`) : ""}</>;
              };
              const l1 = vigente("lista1");
              const l2 = vigente("lista2");
              const l3 = vigente("lista3");
              const l3Auto = l2 > 0 ? Math.round(l2 * FACTOR_LISTA_3) : 0;
              const inactivo = String(p.estado || "").toLowerCase() === "inactivo";
              return (
                <tr key={p.id} style={{ opacity: inactivo ? 0.65 : 1 }}>
                  <td style={{ minWidth: 220, verticalAlign: "top" }}>
                    <div style={{ fontWeight: 600, overflowWrap: "anywhere" }}>
                      <Link to={`/productos/editar/${p.id}`} target="_blank" rel="noopener noreferrer" className="table-link" title="Abrir el producto en una pestaña nueva">{p.nombre || "(sin nombre)"}</Link>
                    </div>
                    <div style={{ fontSize: 11.5, color: "var(--text-muted)", overflowWrap: "anywhere" }}>
                      {p.sku ? <span style={{ fontFamily: 'Consolas, "SFMono-Regular", monospace' }}>{p.sku}</span> : <span title="Los productos sin SKU no van al Google Sheet">sin SKU{p.estado ? ` (${String(p.estado).toLowerCase()})` : ""}</span>}<SkuMarcaCalce producto={p} texto={q} enLinea />
                      {p.marca ? ` · ${p.marca}` : ""}{p.categoria ? ` · ${p.categoria}` : ""}{inactivo ? " · inactivo" : ""}
                      {p.precio_actualizado_at ? ` · precio del ${fechaCorta(p.precio_actualizado_at)}` : ""}
                    </div>
                  </td>
                  {verCostos && <CeldaPrecio etiqueta={`${conCosto2 ? "Costo 1" : "Costo"} de ${p.sku}`} original={p.costo} texto={ed.costo} conDecimales onCambiar={(v) => escribir(p.id, "costo", v)} onSalir={() => soltar(p, "costo")} deshabilitado={!!ocupado} />}
                  {conCosto2 && (
                    <CeldaCosto2 p={p} texto={ed.costo2} costo1={costos.costo} onCambiar={(v) => escribir(p.id, "costo2", v)} onSalir={() => soltar(p, "costo2")} deshabilitado={!!ocupado} />
                  )}
                  <CeldaPrecio etiqueta={`Lista 1 de ${p.sku}`} original={p.lista1} texto={ed.lista1} onCambiar={(v) => escribir(p.id, "lista1", v)} onSalir={() => soltar(p, "lista1")} pie={pieLista(l1, 1)} deshabilitado={!!ocupado} />
                  <CeldaPrecio etiqueta={`Lista 2 de ${p.sku}`} original={p.lista2} texto={ed.lista2} onCambiar={(v) => escribir(p.id, "lista2", v)} onSalir={() => soltar(p, "lista2")} pie={pieLista(l2, 2)} deshabilitado={!!ocupado} />
                  <CeldaPrecio
                    etiqueta={`Lista 3 de ${p.sku}`}
                    original={p.lista3}
                    texto={ed.lista3}
                    onCambiar={(v) => escribir(p.id, "lista3", v)}
                    onSalir={() => soltar(p, "lista3")}
                    placeholder={l3Auto ? num(l3Auto) : "—"}
                    pie={l3 > 0 ? <>fija · con IVA {clp(bruto(l3))}</> : l3Auto ? "lista 2 × 1,08" : null}
                    deshabilitado={!!ocupado}
                  />
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <Paginador pagina={paginaActual} total={filtrados.length} onCambiar={setPagina} etiqueta="productos" />

      {/* Barra de acciones: queda fija abajo mientras hay cambios sin guardar (el hueco guarda su sitio). */}
      <div ref={huecoBarra} style={{ marginTop: 10, minHeight: barraFija ? caja.alto : undefined }}>
      <div ref={barraRef} className="barra-guardar-precios" style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius-lg)", padding: "10px 14px", boxSizing: "border-box", ...(barraFija || {}) }}>
        <div style={{ flex: "1 1 260px", minWidth: 0, fontSize: 13 }}>
          {pendientes.length === 0
            ? <span style={{ color: "var(--text-muted)" }}>Escribe un precio en la grilla para cambiarlo. Nada se guarda hasta pulsar «Guardar y enviar al Sheet».</span>
            : <>
                <b>{conCambios.length} producto{conCambios.length === 1 ? "" : "s"} con cambios sin guardar</b>
                {invalidos > 0 && <span style={{ color: "#b91c1c" }}> · {invalidos} con un valor que no es un número</span>}
                {demasiados && <span style={{ color: "#b91c1c" }}> · son demasiados para una sola vez: guarda hasta {MAX_CAMBIOS.toLocaleString("es-CL")} y sigue con el resto</span>}
                {avance && <span style={{ color: "var(--primary-dark)" }}> · {ocupado === "guardar" ? "guardando" : "simulando"} {avance.hechos.toLocaleString("es-CL")} de {avance.total.toLocaleString("es-CL")}…</span>}
                {!avance && !demasiados && !invalidos && <span style={{ color: "var(--text-muted)" }}> · {simVigente ? "simulación vigente: ya se puede guardar" : conCambios.length > MAX_POR_GUARDADO ? `simula para ver qué cambia (se hace en tandas de ${MAX_POR_GUARDADO})` : "simula para ver qué cambia y dónde queda en el Sheet"}</span>}
              </>}
          {avance && (
            <div style={{ height: 5, borderRadius: 999, background: "var(--border)", overflow: "hidden", marginTop: 6, maxWidth: 420 }} role="progressbar" aria-valuemin={0} aria-valuemax={avance.total} aria-valuenow={avance.hechos}>
              <div style={{ height: "100%", width: `${avance.total ? (avance.hechos / avance.total) * 100 : 0}%`, background: "var(--primary)", transition: "width .3s" }} />
            </div>
          )}
        </div>
        <div className="btn-row" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button type="button" className="btn btn-ghost" onClick={() => { setEdiciones({}); setSim(null); }} disabled={!pendientes.length || !!ocupado} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><Undo2 size={14} /> Descartar</button>
          <button type="button" className="btn btn-secondary btn-simular-precios" onClick={simVigente ? () => setVerSim(true) : simular} disabled={!conCambios.length || invalidos > 0 || demasiados || !!ocupado} title="Muestra qué cambia y dónde queda en el Sheet. No guarda nada.">
            {ocupado === "simular" ? <Loader2 size={14} className="spin" /> : null} {simVigente ? "Ver simulación" : "Simular"}
          </button>
          <button type="button" className="btn btn-primary btn-guardar-precios" onClick={() => (previaLista ? guardar() : setVerSim(true))} disabled={!simVigente || !!ocupado} title={simVigente ? "Guarda los precios (también en Bsale) y los envía al Google Sheet" : "Simula primero: se habilita con la simulación de estos mismos cambios"} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            {ocupado === "guardar" ? <Loader2 size={14} className="spin" /> : <CloudUpload size={14} />} Guardar y enviar al Sheet
          </button>
        </div>
      </div>
      </div>

      {verSim && simVigente && createPortal(
        <div onClick={() => !ocupado && setVerSim(false)} style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,.5)", zIndex: 11050, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
          <div className="modal-simulacion-precios" role="dialog" aria-modal="true" aria-label="Simulación del cambio de precios" onClick={(e) => e.stopPropagation()} style={{ width: 760, maxWidth: "100%", maxHeight: "92vh", display: "flex", flexDirection: "column", background: "var(--surface)", borderRadius: "var(--radius-lg)", border: "1px solid var(--border)", boxShadow: "var(--shadow-lg)" }}>
            <div style={{ padding: "14px 18px", borderBottom: "1px solid var(--border)", display: "flex", justifyContent: "space-between", gap: 10, alignItems: "flex-start" }}>
              <div>
                <strong style={{ fontSize: 15 }}>Simulación del cambio de precios</strong>
                <div style={textoSuave}>Así quedarían {sim.datos.con_cambios} producto{sim.datos.con_cambios === 1 ? "" : "s"}. Todavía no se guardó ni se envió nada. Abajo están las cotizaciones abiertas cuyo margen cambiaría; después de guardar eliges cuáles actualizar.</div>
              </div>
              <button type="button" className="btn btn-ghost" onClick={() => setVerSim(false)} disabled={!!ocupado} style={{ padding: 6, flexShrink: 0 }} title="Cerrar"><X size={16} /></button>
            </div>
            <div style={{ padding: "12px 18px", overflow: "auto", fontSize: 13 }}>
              {sim.datos.sheet?.disponible === false && <Aviso>No se pudo revisar el Google Sheet: {sim.datos.sheet.error} Los precios se pueden guardar igual: quedan en la cola y se envían cuando el Sheet responda.</Aviso>}
              {!sheetListo && sim.datos.sheet?.disponible !== false && estado?.error_migracion && <Aviso>{estado.error_migracion}</Aviso>}
              {sim.datos.con_cambios === 0
                ? <div style={{ color: "var(--text-muted)", padding: "16px 0" }}>Los precios ya están así en la plataforma: no hay nada que guardar.</div>
                : (
                  <div className="table-wrap" style={{ margin: 0 }}>
                    <table className="data-table tabla-compacta tabla-texto" style={{ minWidth: 520 }}>
                      <thead>
                        <tr>
                          <th>Producto</th>
                          <th>Cambia</th>
                          <th>En el Google Sheet</th>
                        </tr>
                      </thead>
                      <tbody>
                        {sim.datos.productos.map((p) => (
                          <tr key={p.id}>
                            <td style={{ minWidth: 160 }}>
                              <div style={{ fontWeight: 600, overflowWrap: "anywhere" }}>{p.nombre}</div>
                              <div style={{ fontSize: 11.5, color: "var(--text-muted)", fontFamily: 'Consolas, "SFMono-Regular", monospace' }}>{p.sku}</div>
                            </td>
                            <td style={{ minWidth: 190 }}>
                              {p.cambios.map((c) => (
                                <div key={c.campo}>
                                  <span style={{ color: "var(--text-muted)" }}>{NOMBRE_CAMPO[c.campo]}:</span> {c.antes == null || Number(c.antes) === 0 ? "vacío" : clp(c.antes)} → <b>{c.ahora === 0 ? (c.campo === "lista3" ? "se calcula sola" : c.campo === "costo2" ? "usa el Costo 1" : "queda vacío") : clp(c.ahora)}</b>
                                  {!esCosto(c.campo) && c.ahora > 0 ? <span style={{ color: "var(--text-muted)" }}> (con IVA {clp(bruto(c.ahora))})</span> : null}
                                </div>
                              ))}
                            </td>
                            <td style={{ maxWidth: 240, color: p.sheet && !p.sheet.escribe ? "#b45309" : undefined }}>{p.sheet ? p.sheet.texto : "Se enviará cuando el Sheet esté disponible"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              {sim.datos.con_cambios > 0 && <CotizacionesAfectadas cambios={cambiosPrevios} onEstado={setPrevia} />}
              <div style={{ ...textoSuave, marginTop: 10 }}>Al guardar, cada producto queda igual que al editarlo en Productos: el precio de lista 1 y 2 se actualiza también en Bsale, el cambio queda en el historial y se envía al Sheet, que además anota una línea en su pestaña «Cambios de precio».</div>
            </div>
            <div style={{ padding: "12px 18px", borderTop: "1px solid var(--border)", display: "flex", justifyContent: "flex-end", gap: 8, flexWrap: "wrap" }}>
              <button type="button" className="btn btn-ghost" onClick={() => setVerSim(false)} disabled={!!ocupado}>Seguir editando</button>
              <button type="button" className="btn btn-primary" onClick={guardar} disabled={!!ocupado || sim.datos.con_cambios === 0 || !previaLista} title={previaLista ? undefined : "Espera: se están buscando las cotizaciones que se verían afectadas"} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                {ocupado === "guardar" ? <Loader2 size={14} className="spin" /> : <CloudUpload size={14} />} Guardar y enviar al Sheet
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}

/* ── Pestaña «Google Sheet»: conexión, cola y nivelación ─────────────────── */
function PestanaSheet({ estado, verCostos, envios, onProbar, onCambio, setToast }) {
  const [campos, setCampos] = useState({ costo: true, lista1: true, lista2: true, lista3: false });
  const [agregar, setAgregar] = useState(true);
  const [sim, setSim] = useState(null);
  const [ocupado, setOcupado] = useState("");
  const [error, setError] = useState("");
  const [hecho, setHecho] = useState(null);
  const [filtroCampo, setFiltroCampo] = useState("");
  const [pagina, setPagina] = useState(1);

  const elegidos = CAMPOS_SHEET.filter((c) => campos[c] && (c !== "costo" || verCostos));
  const acceso = estado?.acceso;
  const conectado = !!estado?.configurado && !!acceso?.ok;
  const enCola = (estado?.pendientes || 0) + (estado?.errores || 0);

  const cambiarOpcion = (fn) => { fn(); setSim(null); setError(""); setHecho(null); };

  async function probar() {
    setOcupado("probar");
    await onProbar();
    setOcupado("");
  }

  async function reintentar() {
    setOcupado("reintentar");
    setError("");
    try {
      const r = await api.post("/precios-sheet/reintentar", {});
      setToast({ type: r?.estado === "ok" || r?.estado === "vacio" ? "success" : "warning", message: r?.mensaje || "Listo." });
      await onCambio();
    } catch (e) {
      setToast({ type: "error", message: e?.message || "No se pudo reintentar." });
    } finally {
      setOcupado("");
    }
  }

  async function nivelar(simular) {
    setOcupado(simular ? "simular" : "enviar");
    setError("");
    setHecho(null);
    try {
      if (simular) {
        const r = await api.post("/precios-sheet/nivelar/simular", { campos: elegidos, agregar });
        setSim(r);
        setPagina(1);
        setFiltroCampo("");
      } else {
        const r = await api.post("/precios-sheet/nivelar", { campos: elegidos, agregar, huella: sim.huella });
        setHecho(r);
        setSim(null);
        setToast({ type: r?.aviso ? "warning" : "success", message: r?.aviso || `El Sheet quedó nivelado: ${num(r?.resumen?.celdas)} celdas escritas.` });
        await onCambio();
      }
    } catch (e) {
      if (e?.status === 409) setSim(null);
      setError(e?.message || "No se pudo completar.");
    } finally {
      setOcupado("");
    }
  }

  async function excel() {
    try {
      const XLSX = await import("xlsx");
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet((sim.detalle || []).map((d) => ({
        SKU: d.sku, Producto: d.nombre, Pestaña: d.pestana, Fila: d.fila, Precio: NOMBRE_CAMPO[d.campo] || d.campo,
        "Sheet hoy (neto)": d.antes_neto ?? "", "Plataforma (neto)": d.ahora_neto ?? "",
        "Diferencia (neto)": d.antes_neto != null && d.ahora_neto != null ? Math.round((d.ahora_neto - d.antes_neto) * 100) / 100 : "",
        "Se escribiría en la celda": d.valor,
      }))), "Diferencias");
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet((sim.nuevas || []).map((n) => ({ SKU: n.sku, Producto: n.nombre, "Se agrega en la pestaña": n.pestana, Fila: n.fila }))), "Se agregan al Sheet");
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet((sim.omitidos || []).map((o) => ({ SKU: o.sku || "", Producto: o.nombre || "", Motivo: o.motivo }))), "No se escriben");
      XLSX.writeFile(wb, `diferencias-sheet-precios-${new Date().toISOString().slice(0, 10)}.xlsx`);
    } catch (e) {
      setToast({ type: "error", message: e?.message || "No se pudo armar el Excel." });
    }
  }

  async function copiarCuenta() {
    try {
      await navigator.clipboard.writeText(estado.cuenta);
      setToast({ type: "success", message: "Cuenta copiada." });
    } catch {
      setToast({ type: "warning", message: `Copia a mano: ${estado.cuenta}` });
    }
  }

  const detalle = useMemo(() => (sim?.detalle || []).filter((d) => !filtroCampo || d.campo === filtroCampo), [sim, filtroCampo]);
  const POR = 12;
  const paginaActual = Math.min(pagina, Math.max(1, Math.ceil(detalle.length / POR)));
  const r = sim?.resumen;
  const nadaQueEnviar = !!r && r.celdas === 0 && r.agregados === 0;
  const motivos = useMemo(() => {
    const m = new Map();
    for (const o of sim?.omitidos || []) m.set(o.motivo, (m.get(o.motivo) || 0) + 1);
    return [...m].sort((a, b) => b[1] - a[1]);
  }, [sim]);

  return (
    <>
      <div style={{ display: "flex", gap: 14, flexWrap: "wrap", alignItems: "stretch", marginBottom: 14 }}>
        <div style={{ ...caja, flex: "1 1 360px" }}>
          <div style={tituloCaja}><FileSpreadsheet size={16} /> Conexión con el Sheet</div>
          {!estado
            ? <div style={textoSuave}>Revisando…</div>
            : conectado
              ? <div style={{ fontSize: 13, lineHeight: 1.55 }}><span className="badge badge-success">Conectado</span> «{acceso.titulo}» · {acceso.pestanas} pestañas de categoría{acceso.consolidado ? " + Consolidado_auto" : ""}{acceso.bitacora ? " · con bitácora «Cambios de precio»" : " · la bitácora «Cambios de precio» se crea con el primer envío"}</div>
              : <div style={{ fontSize: 13, lineHeight: 1.55 }}><span className="badge badge-danger">Sin conexión</span> <span style={{ color: "#991b1b", overflowWrap: "anywhere" }}>{acceso?.error || "No se pudo leer el Sheet."}</span></div>}
          {estado?.cuenta && (
            <div style={{ ...textoSuave, marginTop: 8 }}>
              La plataforma escribe con la cuenta{" "}
              <button type="button" onClick={copiarCuenta} title="Copiar la cuenta" style={{ display: "inline-flex", alignItems: "center", gap: 4, background: "var(--bg)", border: "1px solid var(--border)", borderRadius: 6, padding: "1px 6px", fontFamily: 'Consolas, "SFMono-Regular", monospace', fontSize: 11.5, cursor: "pointer", color: "var(--text)", maxWidth: "100%", overflowWrap: "anywhere", textAlign: "left" }}>{estado.cuenta} <Copy size={11} style={{ flexShrink: 0 }} /></button>
              {" "}El Sheet debe estar compartido con ella como <b>Editor</b>. El resto de las personas conviene dejarlas como lectoras (eso se maneja en «Compartir» del propio Sheet).
            </div>
          )}
          {(acceso?.pestanas_con_problema || []).length > 0 && (
            <div style={{ fontSize: 12.5, color: "#92400e", marginTop: 8 }}>
              Pestañas que no se tocan porque su encabezado cambió: {acceso.pestanas_con_problema.map((p) => `«${p.pestana}» (${p.motivo})`).join(" · ")}
            </div>
          )}
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10 }}>
            <button type="button" className="btn btn-secondary btn-sm" onClick={probar} disabled={!!ocupado} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><RefreshCw size={13} className={ocupado === "probar" ? "spin" : ""} /> Probar conexión</button>
            {estado?.sheet_url && <a className="btn btn-secondary btn-sm" href={estado.sheet_url} target="_blank" rel="noreferrer" style={{ display: "inline-flex", alignItems: "center", gap: 6, textDecoration: "none" }}><ExternalLink size={13} /> Abrir el Sheet</a>}
          </div>
        </div>

        <div style={{ ...caja, flex: "1 1 360px" }}>
          <div style={tituloCaja}><CloudUpload size={16} /> Envío automático</div>
          <div style={textoSuave}>Cada cambio de precio (al editar un producto, en una carga masiva, al deshacer una carga o desde esta pantalla) se envía al Sheet a los pocos segundos. Si Google falla se reintenta solo cada 5 minutos, hasta 8 veces.</div>
          <div style={{ fontSize: 13, marginTop: 8, lineHeight: 1.6 }}>
            <b>{estado?.pendientes > 1000 ? "más de 1.000" : num(estado?.pendientes ?? 0)}</b> por enviar · <b style={{ color: estado?.errores ? "#b91c1c" : undefined }}>{estado?.errores > 1000 ? "más de 1.000" : num(estado?.errores ?? 0)}</b> con error
            {estado?.ultimo_error && estado?.errores > 0 && <div style={{ fontSize: 12, color: "#b91c1c", overflowWrap: "anywhere" }}>Último error: {estado.ultimo_error}</div>}
            {estado?.ultimo_envio && <div style={{ fontSize: 12, color: "var(--text-muted)" }}>Último envío: {fechaHora(estado.ultimo_envio.created_at)} · {estado.ultimo_envio.estado === "ok" ? `${num(estado.ultimo_envio.celdas)} celdas` : "con error"}</div>}
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10 }}>
            <button type="button" className="btn btn-secondary btn-sm" onClick={reintentar} disabled={!!ocupado || !enCola || !estado?.migracion} title={enCola ? "Envía ahora lo que está en la cola, incluidos los que agotaron sus intentos" : "No hay cambios en la cola"} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              {ocupado === "reintentar" ? <Loader2 size={13} className="spin" /> : <RefreshCw size={13} />} Enviar la cola ahora
            </button>
          </div>
        </div>
      </div>

      <div className="caja-nivelar" style={{ ...caja, marginBottom: 14 }}>
        <div style={tituloCaja}><Scale size={16} /> Nivelar: dejar el Sheet igual a la plataforma</div>
        <div style={textoSuave}>
          Compara todos los productos con SKU contra el Sheet y escribe en el Sheet los precios que estén distintos. No cambia nada en la plataforma, no borra precios del Sheet y no toca fórmulas, stock ni medidas. Sirve la primera vez (el Sheet y la plataforma hoy no dicen lo mismo) y cada vez que alguien haya escrito a mano en el Sheet.
        </div>
        <div style={{ display: "flex", gap: "8px 18px", flexWrap: "wrap", alignItems: "center", margin: "10px 0 4px", fontSize: 13 }}>
          <span style={{ fontWeight: 600 }}>Precios a nivelar:</span>
          {CAMPOS_SHEET.filter((c) => c !== "costo" || verCostos).map((c) => (
            <label key={c} style={{ display: "inline-flex", gap: 6, alignItems: "center", cursor: "pointer" }}>
              <input type="checkbox" checked={!!campos[c]} disabled={!!ocupado} onChange={(e) => cambiarOpcion(() => setCampos((prev) => ({ ...prev, [c]: e.target.checked })))} /> {NOMBRE_CAMPO[c]}
            </label>
          ))}
        </div>
        <label style={{ display: "flex", gap: 6, alignItems: "flex-start", cursor: "pointer", fontSize: 13, marginBottom: 4 }}>
          <input type="checkbox" checked={agregar} disabled={!!ocupado} onChange={(e) => cambiarOpcion(() => setAgregar(e.target.checked))} style={{ marginTop: 3 }} />
          <span>Agregar al Sheet los productos activos que no están <span style={{ color: "var(--text-muted)" }}>(al final de la pestaña de su categoría, con el formato y las fórmulas de la fila anterior)</span></span>
        </label>
        <div style={{ ...textoSuave, marginBottom: 10 }}>La lista 3 viene desmarcada: en la plataforma casi siempre se calcula (lista 2 × 1,08) y marcarla reemplaza las listas 3 escritas a mano en el Sheet por ese cálculo.</div>

        {error && <Aviso tipo="error">{error}</Aviso>}
        {hecho && <Aviso tipo="ok"><b>Sheet nivelado.</b> {num(hecho.resumen?.celdas)} celdas escritas en {num(hecho.resumen?.productos)} productos{hecho.resumen?.agregados ? ` y ${num(hecho.resumen.agregados)} productos agregados` : ""}. {hecho.aviso || "Cada celda quedó anotada en la pestaña «Cambios de precio» del Sheet."}</Aviso>}

        {sim && (
          <div className="simulacion-nivelar" style={{ border: "1px solid var(--border)", background: "var(--bg)", borderRadius: 10, padding: "12px 14px", marginBottom: 12 }}>
            <div style={{ fontSize: 13, lineHeight: 1.6 }}>
              {nadaQueEnviar
                ? <><b>El Sheet ya está igual a la plataforma</b> en los precios elegidos ({num(sim.revisados)} productos revisados). No hay nada que enviar.</>
                : <>Se escribirían <b>{num(r.celdas)} celdas en {num(r.productos)} productos</b>{Object.keys(r.por_campo || {}).length ? <> ({CAMPOS_SHEET.filter((c) => r.por_campo[c]).map((c) => `${NOMBRE_CAMPO[c]}: ${num(r.por_campo[c])}`).join(" · ")})</> : null}{r.agregados ? <> y se agregarían <b>{num(r.agregados)} productos</b> que no están en el Sheet</> : null}. {num(r.sin_cambios)} productos ya están iguales. <b>No se escribió nada.</b></>}
              {motivos.length > 0 && <div style={{ fontSize: 12.5, color: "var(--text-muted)" }}>No se escriben {num(r.omitidos)}: {motivos.slice(0, 4).map(([m, n]) => `${num(n)} — ${m}`).join(" · ")}</div>}
              {(r.pestanas_con_problema || []).length > 0 && <div style={{ fontSize: 12.5, color: "#92400e" }}>Pestañas que no se tocan: {r.pestanas_con_problema.map((p) => `«${p.pestana}» (${p.motivo})`).join(" · ")}</div>}
            </div>
            {(sim.detalle || []).length > 0 && (
              <>
                <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", margin: "10px 0 8px" }}>
                  <DropdownSelect value={filtroCampo} onChange={(v) => { setFiltroCampo(v); setPagina(1); }} minWidth={170} style={{ width: 190, height: 32 }} options={[{ value: "", label: "Todos los precios" }, ...CAMPOS_SHEET.filter((c) => r.por_campo?.[c]).map((c) => ({ value: c, label: `${NOMBRE_CAMPO[c]} (${num(r.por_campo[c])})` }))]} />
                  <span style={{ fontSize: 12, color: "var(--text-muted)" }}>Valores en neto; a la celda de una lista va el precio con IVA.</span>
                </div>
                <div className="table-wrap" style={{ margin: 0, background: "var(--surface)" }}>
                  <table className="data-table tabla-compacta tabla-texto tabla-nivelar" style={{ minWidth: 640 }}>
                    <thead>
                      <tr>
                        <th>Producto</th>
                        <th>Dónde</th>
                        <th>Precio</th>
                        <th style={{ textAlign: "right" }}>Sheet hoy</th>
                        <th style={{ textAlign: "right" }}>Plataforma</th>
                        <th style={{ textAlign: "right" }}>Se escribe</th>
                      </tr>
                    </thead>
                    <tbody>
                      {detalle.slice((paginaActual - 1) * POR, paginaActual * POR).map((d) => (
                        <tr key={`${d.pestana}-${d.fila}-${d.campo}`}>
                          <td style={{ minWidth: 180 }}>
                            <div style={{ fontWeight: 600, overflowWrap: "anywhere" }}>{d.nombre || "—"}</div>
                            <div style={{ fontSize: 11.5, color: "var(--text-muted)", fontFamily: 'Consolas, "SFMono-Regular", monospace' }}>{d.sku}</div>
                          </td>
                          <td style={{ maxWidth: 150, fontSize: 12.5 }}>{d.pestana} · fila {d.fila}</td>
                          <td style={{ whiteSpace: "nowrap" }}>{NOMBRE_CAMPO[d.campo]}</td>
                          <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>{d.antes_neto == null ? "vacío" : clp(d.antes_neto)}</td>
                          <td style={{ textAlign: "right", whiteSpace: "nowrap", fontWeight: 700 }}>{clp(d.ahora_neto)}</td>
                          <td style={{ textAlign: "right", whiteSpace: "nowrap", color: "var(--text-soft)" }}>{clp(d.valor)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <Paginador pagina={paginaActual} total={detalle.length} onCambiar={setPagina} etiqueta="celdas" porPagina={POR} />
              </>
            )}
            {(sim.nuevas || []).length > 0 && (
              <div style={{ fontSize: 12.5, color: "var(--text-soft)", marginTop: 8, overflowWrap: "anywhere" }}>
                <b>Se agregan:</b> {sim.nuevas.slice(0, 8).map((n) => `${n.sku} → ${n.pestana}`).join(" · ")}{sim.nuevas.length > 8 ? ` · y ${sim.nuevas.length - 8} más (están en el Excel)` : ""}
              </div>
            )}
          </div>
        )}

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "flex-end" }}>
          <button type="button" className="btn btn-secondary" onClick={excel} disabled={!sim || !!ocupado} title={sim ? "Las diferencias, lo que se agrega y lo que no se escribe, en Excel" : "Simula primero"} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><Download size={14} /> Descargar diferencias (Excel)</button>
          <button type="button" className="btn btn-secondary btn-simular-nivelar" onClick={() => nivelar(true)} disabled={!!ocupado || !elegidos.length} title="Compara y muestra qué se escribiría. No escribe nada.">
            {ocupado === "simular" ? <Loader2 size={14} className="spin" /> : null} Simular
          </button>
          <button type="button" className="btn btn-primary btn-enviar-nivelar" onClick={() => nivelar(false)} disabled={!!ocupado || !sim || nadaQueEnviar} title={!sim ? "Simula primero: se habilita con la simulación a la vista" : "Escribe en el Sheet exactamente lo que muestra la simulación"} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            {ocupado === "enviar" ? <Loader2 size={14} className="spin" /> : <CloudUpload size={14} />} Enviar al Sheet
          </button>
        </div>
      </div>

      <div style={{ fontSize: 13.5, fontWeight: 700, margin: "0 2px 8px" }}>Últimos envíos al Sheet</div>
      <div className="table-wrap">
        <table className="data-table tabla-compacta tabla-texto tabla-envios-sheet" style={{ minWidth: 620 }}>
          <thead>
            <tr>
              <th>Fecha</th>
              <th>Tipo</th>
              <th>Quién</th>
              <th style={{ textAlign: "right" }}>Productos</th>
              <th style={{ textAlign: "right" }}>Celdas</th>
              <th style={{ textAlign: "right" }}>Agregados</th>
              <th>Resultado</th>
            </tr>
          </thead>
          <tbody>
            {!envios && <tr><td colSpan={7} style={{ textAlign: "center", padding: "28px 0", color: "var(--text-muted)" }}>Cargando…</td></tr>}
            {envios && envios.envios.length === 0 && <tr><td colSpan={7} style={{ textAlign: "center", padding: "28px 16px", color: "var(--text-muted)" }}>{envios.listo ? "Todavía no se ha enviado nada al Sheet." : "El registro de envíos aparece cuando se aplique la migración 20261112_precios_sheet.sql."}</td></tr>}
            {(envios?.envios || []).slice(0, 15).map((e) => (
              <tr key={e.id}>
                <td style={{ whiteSpace: "nowrap" }}>{fechaHora(e.created_at)}</td>
                <td>{e.tipo === "nivelacion" ? "Nivelación" : "Cambios de precio"}</td>
                <td>{e.usuario_email ? quien(e.usuario_email) : "Automático"}</td>
                <td style={{ textAlign: "right" }}>{num(e.productos)}</td>
                <td style={{ textAlign: "right", fontWeight: 700 }}>{num(e.celdas)}</td>
                <td style={{ textAlign: "right" }}>{num(e.agregados)}</td>
                <td style={{ maxWidth: 260 }}>
                  {e.estado === "ok" ? <span className="badge badge-success">Escrito</span> : <span className="badge badge-danger">Error</span>}
                  {e.omitidos > 0 && <span style={{ fontSize: 11.5, color: "var(--text-muted)" }}> · {num(e.omitidos)} sin escribir</span>}
                  {e.error && <div style={{ fontSize: 11.5, color: "#b91c1c", overflowWrap: "anywhere" }}>{e.error}</div>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

/* ── Pestaña «Historial»: últimos cambios de precio y su paso al Sheet ───── */
function PestanaHistorial({ cambios }) {
  const [q, setQ] = useState("");
  const [fEstado, setFEstado] = useState("");
  const [pagina, setPagina] = useState(1);
  const texto = sinTildes(q.trim());
  const lista = useMemo(() => (cambios?.cambios || []).filter((c) => (!fEstado || c.sheet_estado === fEstado) && (!texto || sinTildes(`${c.sku} ${c.nombre} ${c.usuario_email}`).includes(texto))), [cambios, fEstado, texto]);
  useEffect(() => { setPagina(1); }, [q, fEstado]);
  const POR = 15;
  const paginaActual = Math.min(pagina, Math.max(1, Math.ceil(lista.length / POR)));

  return (
    <>
      {cambios && !cambios.listo && <Aviso>Para ver si cada cambio llegó al Sheet falta aplicar la migración 20261112_precios_sheet.sql.</Aviso>}
      <div className="filter-bar" style={{ alignItems: "flex-end", gap: 12, flexWrap: "wrap" }}>
        <div className="filter-field" style={{ flex: "2 1 240px", minWidth: 0 }}>
          <label className="filter-label">Buscar</label>
          <span style={{ position: "relative", display: "block" }}>
            <Search size={14} style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", color: "var(--text-muted)", pointerEvents: "none" }} />
            <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="SKU, producto o quién lo cambió…" style={{ width: "100%", paddingLeft: 30 }} />
          </span>
        </div>
        <div className="filter-field" style={{ flex: "1 1 190px", minWidth: 0, maxWidth: 260 }}>
          <label className="filter-label">En el Sheet</label>
          <DropdownSelect value={fEstado} onChange={setFEstado} minWidth={210} style={{ width: "100%" }} options={[{ value: "", label: "Todos" }, ...Object.entries(ESTADO_SHEET).map(([value, e]) => ({ value, label: e.texto, detalle: e.ayuda }))]} />
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center", marginLeft: "auto" }}>
          <BotonLimpiarFiltros hay={!!q.trim() || !!fEstado} onLimpiar={() => { setQ(""); setFEstado(""); }} />
        </div>
      </div>
      <div style={{ ...textoSuave, margin: "8px 2px 10px" }}>Los últimos 300 cambios de precio, vengan de donde vengan (edición del producto, carga masiva, esta pantalla). Valores en neto.</div>
      <div className="table-wrap">
        <table className="data-table tabla-compacta tabla-texto tabla-cambios-precio" style={{ minWidth: 700 }}>
          <thead>
            <tr>
              <th>Fecha</th>
              <th>Producto</th>
              <th>Precio</th>
              <th style={{ textAlign: "right" }}>Antes</th>
              <th style={{ textAlign: "right" }}>Ahora</th>
              <th>Quién</th>
              <th>En el Sheet</th>
            </tr>
          </thead>
          <tbody>
            {!cambios && <tr><td colSpan={7} style={{ textAlign: "center", padding: "40px 0", color: "var(--text-muted)" }}>Cargando…</td></tr>}
            {cambios && lista.length === 0 && <tr><td colSpan={7} style={{ textAlign: "center", padding: "40px 16px", color: "var(--text-muted)" }}>{(cambios.cambios || []).length ? "Ningún cambio calza con los filtros." : "Todavía no hay cambios de precio registrados."}</td></tr>}
            {lista.slice((paginaActual - 1) * POR, paginaActual * POR).map((c) => (
              <tr key={c.id}>
                <td style={{ whiteSpace: "nowrap" }}>{fechaHora(c.created_at)}</td>
                <td style={{ minWidth: 180 }}>
                  <div style={{ fontWeight: 600, overflowWrap: "anywhere" }}>{c.nombre || "—"}</div>
                  <div style={{ fontSize: 11.5, color: "var(--text-muted)", fontFamily: 'Consolas, "SFMono-Regular", monospace' }}>{c.sku || "Sin SKU"}</div>
                </td>
                <td style={{ whiteSpace: "nowrap" }}>{NOMBRE_CAMPO[c.campo] || c.campo}</td>
                <td style={{ textAlign: "right", whiteSpace: "nowrap", color: "var(--text-soft)" }}>{clp(c.anterior)}</td>
                <td style={{ textAlign: "right", whiteSpace: "nowrap", fontWeight: 700 }}>{clp(c.nuevo)}</td>
                <td style={{ maxWidth: 140 }}>
                  {quien(c.usuario_email)}
                  <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>{NOMBRE_ORIGEN[c.origen] || c.origen || ""}</div>
                </td>
                <td><ChipSheet fila={c} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Paginador pagina={paginaActual} total={lista.length} onCambiar={setPagina} etiqueta="cambios" porPagina={POR} />
    </>
  );
}

/* ── Pestaña «Costos por confirmar» (2026-11-17) ─────────────────────────────
   Pedido de Ariel: «si se reconoce que en recepción de stock el último costo
   es superior, levantar alerta para confirmar si es modificación de costo
   definitiva o momentánea».
   Una fila por producto cuya ÚLTIMA recepción de stock llegó con un costo
   mayor al que tiene. Dos salidas, cada una con su confirmación:
     · Definitiva → el costo del producto pasa a ser el de la recepción (queda
       en el historial y sigue a Bsale y al Sheet como cualquier cambio).
     · Momentánea → el costo se mantiene y la alerta se cierra.
   La ventana de confirmación muestra antes cómo queda el margen de cada lista.
   (2026-11-26) Con el alza DEFINITIVA la misma ventana deja cambiar además los
   precios de las listas 1 y 2 (pedido de Ariel): vienen con el precio vigente,
   «Mantener el margen» propone el que conserva el margen de antes, y se ve el
   margen que resulta mientras se escribe. Si no se tocan, las listas no cambian.
   (2026-12-22) Con Costo 1 y Costo 2 la alerta dice a cuál supera la recepción
   y, en la definitiva, se elige cuál cambia (vienen marcados los superados).
   Cada lista muestra el margen con su propio costo. */
const soloDigitos = (v) => String(v ?? "").replace(/[^\d]/g, "").slice(0, 9);
const margenDe = (precio, costo) => (Number(precio) > 0 ? Math.round(((Number(precio) - Number(costo)) / Number(precio)) * 1000) / 10 : null);
const NOMBRE_LISTA = { lista1: "Lista 1", lista2: "Lista 2", lista3: "Lista 3" };
const LISTAS_DE_COSTO = { costo: "lista 1", costo2: "listas 2 y 3" };
// Costos del producto que la recepción supera (sin el dato, el único que había).
const superados = (alerta) => (alerta?.supera?.length ? alerta.supera : ["costo"]);
const pct = (m) => (m == null ? "—" : `${Number(m).toLocaleString("es-CL", { maximumFractionDigits: 1 })} %`);
function PestanaCostos({ costos, onResuelto, onParaCotizaciones, setToast }) {
  const [pagina, setPagina] = useState(1);
  const [decidir, setDecidir] = useState(null); // { alerta, decision }
  const [precios, setPrecios] = useState({ lista1: "", lista2: "" }); // listas 1 y 2 del alza definitiva
  const [cuales, setCuales] = useState([]); // costos que cambia el alza definitiva: "costo" y/o "costo2"
  const [ocupado, setOcupado] = useState(null); // linea_id
  // (2026-12-17) Aviso previo: cotizaciones cuyo margen cambiaría con el alza (definitiva o momentánea).
  const [previa, setPrevia] = useState(null); // { clave, cargando, total }
  const abrirDecision = (alerta, decision) => {
    setPrecios({ lista1: alerta.lista1 > 0 ? String(Math.round(alerta.lista1)) : "", lista2: alerta.lista2 > 0 ? String(Math.round(alerta.lista2)) : "" });
    setCuales(superados(alerta));
    setPrevia(null);
    setDecidir({ alerta, decision });
  };
  // Lo que quedaría: el costo de la recepción y, en la definitiva, las listas que se escribieron.
  const cambiosPrevios = useMemo(() => {
    const al = decidir?.alerta;
    if (!al) return [];
    const recibido = Number(al.costo_recepcion) || 0;
    const ahora = Object.fromEntries((decidir.decision === "definitiva" ? cuales : superados(al)).map((c) => [c, recibido]));
    if (decidir.decision === "definitiva") for (const l of ["lista1", "lista2"]) if (precios[l] !== "") ahora[l] = Number(precios[l]);
    return [{ producto_id: al.producto_id, ahora }];
  }, [decidir, precios, cuales]);
  const previaLista = !!previa && previa.clave === JSON.stringify(cambiosPrevios) && !previa.cargando;
  const POR = 12;
  const alertas = costos?.alertas || [];
  const paginaActual = Math.min(pagina, Math.max(1, Math.ceil(alertas.length / POR)));
  const visibles = alertas.slice((paginaActual - 1) * POR, paginaActual * POR);

  async function resolver() {
    const { alerta, decision } = decidir || {};
    setDecidir(null);
    if (!alerta) return;
    setOcupado(alerta.linea_id);
    try {
      // Las listas viajan solo con el alza definitiva y solo si se escribió un precio.
      const listas = decision === "definitiva"
        ? Object.fromEntries(["lista1", "lista2"].filter((l) => precios[l] !== "").map((l) => [l, Number(precios[l])]))
        : {};
      const r = await api.post("/precios-sheet/costos-recepcion/resolver", { linea_id: alerta.linea_id, decision, ...(decision === "definitiva" ? { costos: cuales } : {}), ...listas });
      setToast({ type: r?.aviso ? "warning" : "success", message: [r?.mensaje, r?.aviso].filter(Boolean).join(" ") || "Listo." });
      // (2026-12-10) Definitiva o momentánea: el cambio se puede llevar a las cotizaciones abiertas.
      // (2026-12-18) La ventana de cotizaciones se abre SIEMPRE tras resolver el alza: aunque no haya
      // adjudicadas recientes, ahí se asocia a mano la que falte (pedido de Ariel).
      if (r?.cotizaciones_cambio) onParaCotizaciones?.([r.cotizaciones_cambio], decision, true);
      await onResuelto(decision);
    } catch (e) {
      setToast({ type: "error", message: e?.message || "No se pudo resolver la alerta." });
      await onResuelto(null);
    } finally {
      setOcupado(null);
    }
  }

  if (!costos) return <div style={{ padding: "40px 0", textAlign: "center", color: "var(--text-muted)" }}>Cargando…</div>;
  if (costos.sin_permiso) return <Aviso>Para ver y resolver los costos por confirmar tu perfil necesita «Ver el costo de los productos».</Aviso>;

  const a = decidir?.alerta;
  const definitiva = decidir?.decision === "definitiva";
  // Con los dos costos la ventana los nombra; sin la columna en la base, es «el costo» a secas.
  const conDos = a?.costo2_actual != null;
  const nombresDe = (lista) => (conDos ? lista.map((c) => NOMBRE_CAMPO[c]).join(" y ") : "costo");
  const costosHoy = { costo: a?.costo_actual, costo2: a?.costo2_actual };
  const costosNuevos = { ...costosHoy, ...Object.fromEntries(cuales.map((c) => [c, a?.costo_recepcion])) };
  const conMargen = (lista) => {
    const precio = Number(a?.[lista]) || 0;
    const antes = costoDeLista(costosHoy, lista);
    return precio > 0 ? String(Math.round(antes > 0 ? (precio * costoDeLista(costosNuevos, lista)) / antes : precio)) : "";
  };
  const alternarCosto = (c) => setCuales((prev) => (prev.includes(c) ? prev.filter((x) => x !== c) : ["costo", "costo2"].filter((x) => x === c || prev.includes(x))));
  return (
    <>
      {costos.mensaje && <Aviso>{costos.mensaje} «Definitiva» funciona igual.</Aviso>}
      <div style={{ ...textoSuave, margin: "2px 2px 10px" }}>
        Productos cuya <b>última recepción de stock</b> llegó con un costo mayor al que tienen. La recepción no cambia el costo sola: aquí se decide si el alza es
        <b> definitiva</b> (el costo del producto pasa a ser el de la recepción) o <b>momentánea</b> (el costo se mantiene).
        {alertas.some((x) => x.costo2_actual != null) ? " El Costo 1 es el de la lista 1 y el Costo 2, el de las listas 2 y 3: en la definitiva eliges cuál cambia." : ""}
      </div>
      <div className="table-wrap">
        <table className="data-table tabla-compacta tabla-texto tabla-costos-confirmar" style={{ minWidth: 820 }}>
          <thead>
            <tr>
              <th>Producto</th>
              <th style={{ textAlign: "right", width: 128 }}>Costo actual</th>
              <th style={{ textAlign: "right", width: 126 }}>Costo recibido</th>
              <th style={{ width: "24%" }}>Recepción</th>
              <th style={{ width: 236, textAlign: "left" }}>¿El alza es…?</th>
            </tr>
          </thead>
          <tbody>
            {alertas.length === 0 && (
              <tr><td colSpan={5} style={{ textAlign: "center", padding: "40px 16px", color: "var(--text-muted)" }}>
                {costos.listo === false ? "Todavía no hay recepciones de stock registradas." : "No hay costos por confirmar: ninguna recepción llegó con un costo mayor al del producto."}
              </td></tr>
            )}
            {visibles.map((x) => (
              <tr key={x.linea_id}>
                <td style={{ minWidth: 200, verticalAlign: "top" }}>
                  <div style={{ fontWeight: 600, overflowWrap: "anywhere" }}>
                    <Link to={`/productos/editar/${x.producto_id}`} target="_blank" rel="noopener noreferrer" className="table-link" title="Abrir el producto en una pestaña nueva">{x.nombre || "(sin nombre)"}</Link>
                  </div>
                  <div style={{ fontSize: 11.5, color: "var(--text-muted)", overflowWrap: "anywhere" }}>
                    <span style={{ fontFamily: 'Consolas, "SFMono-Regular", monospace' }}>{x.sku || "sin SKU"}</span>{x.marca ? ` · ${x.marca}` : ""}
                  </div>
                </td>
                <td style={{ textAlign: "right", verticalAlign: "top", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>
                  {x.costo2_actual == null
                    ? (x.costo_actual > 0 ? clp(x.costo_actual) : <span style={{ color: "var(--text-muted)" }}>sin costo</span>)
                    : [["costo", x.costo_actual], ["costo2", x.costo2_actual]].map(([c, v]) => (
                      <div key={c} title={superados(x).includes(c) ? "La recepción llegó más cara que este costo" : undefined}>
                        <span style={{ fontSize: 11.5, color: "var(--text-muted)" }}>{NOMBRE_CAMPO[c]}: </span>
                        {v > 0 ? <span style={{ fontWeight: superados(x).includes(c) ? 700 : 400 }}>{clp(v)}</span> : <span style={{ color: "var(--text-muted)" }}>{c === "costo2" && x.costo_actual > 0 ? "usa el 1" : "sin costo"}</span>}
                      </div>
                    ))}
                </td>
                <td style={{ textAlign: "right", verticalAlign: "top", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>
                  <b>{clp(x.costo_recepcion)}</b>
                  <div style={{ fontSize: 11.5, color: "#b45309", fontWeight: 700 }}>{x.alza_pct != null ? `+${num(x.alza_pct)} %` : "primer costo"} · +{clp(x.diferencia)}</div>
                </td>
                <td style={{ verticalAlign: "top", fontSize: 12.5 }}>
                  <div>{x.documento || `Recepción #${x.recepcion_id}`}</div>
                  <div style={{ color: "var(--text-muted)", overflowWrap: "anywhere" }}>
                    {[fechaCorta(x.fecha), x.proveedor, `${num(x.cantidad)} unid.`, x.usuario ? quien(x.usuario) : ""].filter(Boolean).join(" · ")}
                  </div>
                </td>
                <td style={{ verticalAlign: "top" }}>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    <button type="button" className="btn btn-primary btn-sm" disabled={ocupado != null} onClick={() => abrirDecision(x, "definitiva")} title="El costo del producto pasa a ser el de la recepción; en la confirmación puedes ajustar además las listas 1 y 2">
                      {ocupado === x.linea_id ? <Loader2 size={13} className="spin" /> : null} Definitiva
                    </button>
                    <button type="button" className="btn btn-secondary btn-sm" disabled={ocupado != null || costos.con_decision === false} onClick={() => abrirDecision(x, "momentanea")} title={costos.con_decision === false ? "Falta aplicar la migración para poder anotar que es momentánea" : "El costo del producto se mantiene y la alerta se cierra"}>
                      Momentánea
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Paginador pagina={paginaActual} total={alertas.length} onCambiar={setPagina} etiqueta="productos" porPagina={POR} />

      <ConfirmModal
        open={!!decidir}
        title={definitiva ? "Alza definitiva: actualizar el costo" : "Alza momentánea: mantener el costo"}
        confirmTone={definitiva ? "primary" : "warning"}
        confirmText={definitiva ? (a && ["lista1", "lista2"].some((l) => precios[l] !== "" && Number(precios[l]) !== Math.round(Number(a[l]) || 0)) ? "Actualizar costo y precios" : "Actualizar el costo") : "Mantener el costo"}
        onConfirm={resolver}
        onCancel={() => setDecidir(null)}
        width={580}
        confirmDisabled={!previaLista || (definitiva && !cuales.length)}
        message={a ? (
          <span style={{ display: "block" }}>
            <b>{a.sku || a.nombre}</b>{a.sku ? ` · ${a.nombre}` : ""}<br />
            {definitiva
              ? conDos
                ? <>La recepción llegó a <b>{clp(a.costo_recepcion)}</b>. {superados(a).length > 1 ? "Elige qué costo cambia:" : <>Cambia el <b>{NOMBRE_CAMPO[superados(a)[0]]}</b> ({LISTAS_DE_COSTO[superados(a)[0]]}; hoy {costosHoy[superados(a)[0]] > 0 ? clp(costosHoy[superados(a)[0]]) : "sin costo"}).{" "}{superados(a)[0] === "costo2" ? "El Costo 1 ya es igual o mayor y se mantiene." : a.costo2_actual > 0 ? "El Costo 2 ya es igual o mayor y se mantiene." : "El producto no tiene Costo 2 propio, así que las listas 2 y 3 también pasan a calcularse con este."}</>}</>
                : <>El costo pasa de <b>{a.costo_actual > 0 ? clp(a.costo_actual) : "sin costo"}</b> a <b>{clp(a.costo_recepcion)}</b>.</>
              : <>El {nombresDe(superados(a))} se mantiene{superados(a).length > 1 && conDos ? "n" : ""} en <b>{superados(a).map((c) => (costosHoy[c] > 0 ? clp(costosHoy[c]) : "sin costo")).filter((v, i, l) => l.indexOf(v) === i).join(" y ")}</b> aunque la recepción llegó a {clp(a.costo_recepcion)}. La alerta se cierra; si otra recepción vuelve a llegar más cara, aparecerá de nuevo.</>}
            {definitiva && conDos && superados(a).length > 1 && (
              <span className="costos-alza" style={{ display: "flex", gap: 8, flexWrap: "wrap", margin: "8px 0" }}>
                {superados(a).map((c) => (
                  <label key={c} style={{ flex: "1 1 200px", minWidth: 0, display: "inline-flex", alignItems: "flex-start", gap: 7, padding: "7px 10px", borderRadius: 8, border: `1px solid ${cuales.includes(c) ? "var(--primary)" : "var(--border)"}`, background: cuales.includes(c) ? "var(--primary-light)" : "transparent", cursor: "pointer", fontSize: 13 }}>
                    <input type="checkbox" className={`elegir-${c}-alza`} checked={cuales.includes(c)} onChange={() => alternarCosto(c)} style={{ marginTop: 3 }} />
                    <span style={{ minWidth: 0 }}>
                      <b>{NOMBRE_CAMPO[c]}</b> <span style={{ color: "var(--text-muted)" }}>({LISTAS_DE_COSTO[c]})</span><br />
                      {costosHoy[c] > 0 ? clp(costosHoy[c]) : "sin costo"} → {cuales.includes(c) ? <b>{clp(a.costo_recepcion)}</b> : "se mantiene"}
                    </span>
                  </label>
                ))}
              </span>
            )}
            {definitiva && (
              <span style={{ display: "block" }}>
                {!cuales.length ? <b style={{ color: "#b91c1c" }}>Elige al menos un costo. </b> : null}
                Queda en el historial de precios{conDos ? " (al Sheet va solo el Costo 1)" : " y se envía al Sheet"}. Si quieres, ajusta aquí mismo las listas 1 y 2.
              </span>
            )}
            {definitiva && (
              <span className="listas-alza-costo" style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end", marginTop: 10 }}>
                {["lista1", "lista2"].map((l) => {
                  const antes = Number(a[l]) || 0;
                  const valor = precios[l];
                  const cambia = valor !== "" && Number(valor) !== Math.round(antes);
                  const m = margenDe(valor === "" ? antes : valor, costoDeLista(costosNuevos, l));
                  return (
                    <label key={l} style={{ flex: "1 1 130px", minWidth: 0, display: "block" }}>
                      <span style={{ display: "block", fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".4px", color: "var(--text-muted)", marginBottom: 3 }}>{NOMBRE_LISTA[l]} (neto)</span>
                      <input
                        className={`input campo-${l}-alza`}
                        inputMode="numeric"
                        value={valor}
                        onChange={(e) => setPrecios((p) => ({ ...p, [l]: soloDigitos(e.target.value) }))}
                        placeholder={antes > 0 ? String(Math.round(antes)) : "Sin precio"}
                        style={{ width: "100%", height: 34, textAlign: "right", borderColor: cambia ? "var(--primary)" : undefined }}
                      />
                      {/* (2026-12-03) Pedido de Ariel: el precio bruto debajo del neto, para ver lo que paga el cliente. */}
                      <span className={`bruto-${l}-alza`} style={{ display: "block", fontSize: 12, marginTop: 3, textAlign: "right", color: "var(--text-soft, #475569)" }}>
                        Bruto (con IVA): <b style={{ color: "var(--text)" }}>{(valor === "" ? antes : Number(valor)) > 0 ? clp(bruto(valor === "" ? antes : Number(valor))) : "—"}</b>
                      </span>
                      <span style={{ display: "block", fontSize: 11.5, marginTop: 2, color: m != null && m < 0 ? "#b91c1c" : "var(--text-muted)" }}>
                        {cambia ? `Antes ${antes > 0 ? clp(antes) : "sin precio"} · ` : "Sin cambio · "}margen {pct(m)}
                      </span>
                    </label>
                  );
                })}
                <button
                  type="button"
                  className="btn btn-secondary btn-sm btn-mantener-margen"
                  disabled={!(costoDeLista(costosHoy, 2) > 0) || !(a.lista1 > 0 || a.lista2 > 0) || !cuales.length}
                  onClick={() => setPrecios({ lista1: conMargen("lista1"), lista2: conMargen("lista2") })}
                  title={costoDeLista(costosHoy, 2) > 0 ? "Sube cada lista en la misma proporción que su costo, para conservar el margen que tenía" : "El producto no tenía costo: no hay margen anterior que conservar"}
                  style={{ height: 34, marginBottom: 38, whiteSpace: "nowrap" }}
                >
                  Mantener el margen
                </button>
              </span>
            )}
            {!definitiva && (a.margenes || []).length > 0 && (
              <span style={{ display: "block", marginTop: 8, fontSize: 12.5 }}>
                {"Margen real de lo recibido: "}
                {a.margenes.map((m) => `${NOMBRE_LISTA[m.lista]} ${pct(m.actual)} → ${pct(m.nuevo)}`).join(" · ")}
              </span>
            )}
            <CotizacionesAfectadas cambios={cambiosPrevios} onEstado={setPrevia} alza />
          </span>
        ) : null}
      />
    </>
  );
}

/* ── Cambios de precio → cotizaciones abiertas (2026-12-10) ──────────────────
   Pedido de Ariel (punto 16 del lote del 2026-12-10): «cuando se modifique un
   precio momentáneo o definitivo, debe actualizar el precio de las
   cotizaciones asociadas». Cada guardado de precios (y cada alza de costo
   resuelta) deja aquí los productos con sus valores de ANTES; un aviso ofrece
   revisarlos. «Simular» lista qué cotizaciones abiertas cambiarían y cuáles
   quedan fuera (y por qué) sin guardar nada; «Actualizar» aplica solo las
   marcadas. La regla está en backend/src/productos/precios-cotizaciones.ts.
   La lista se guarda en el navegador (localStorage) por 7 días. */
const CLAVE_POR_COTIZAR = "actualizacionPrecios.porCotizaciones";
const VIGENCIA_POR_COTIZAR = 7 * 24 * 3600 * 1000;
function usePorCotizar() {
  const [lista, setLista] = useState(() => {
    try {
      const v = JSON.parse(localStorage.getItem(CLAVE_POR_COTIZAR) || "[]");
      return Array.isArray(v) ? v.filter((x) => x && Date.now() - Number(x.at || 0) < VIGENCIA_POR_COTIZAR) : [];
    } catch {
      return [];
    }
  });
  useEffect(() => {
    try {
      if (lista.length) localStorage.setItem(CLAVE_POR_COTIZAR, JSON.stringify(lista));
      else localStorage.removeItem(CLAVE_POR_COTIZAR);
    } catch {
      /* navegador sin almacenamiento: queda solo en memoria */
    }
  }, [lista]);
  // Un producto que vuelve a cambiar conserva sus valores del PRIMER cambio (lo que tienen las cotizaciones).
  const agregar = useCallback((nuevos, origen) => {
    const validos = (nuevos || []).filter((c) => c && Number(c.producto_id) > 0);
    if (!validos.length) return;
    setLista((prev) => {
      const porId = new Map(prev.map((x) => [Number(x.producto_id), x]));
      for (const c of validos) {
        const previo = porId.get(Number(c.producto_id));
        porId.set(Number(c.producto_id), {
          producto_id: Number(c.producto_id),
          sku: c.sku || previo?.sku || null,
          nombre: c.nombre || previo?.nombre || null,
          antes: previo ? { ...c.antes, ...previo.antes } : c.antes || {},
          // La línea de la recepción solo vale para el alza momentánea del último cambio.
          ...(c.linea_id ? { linea_id: c.linea_id } : {}),
          origen,
          at: Date.now(),
        });
      }
      return [...porId.values()];
    });
  }, []);
  return [lista, setLista, agregar];
}

const DIAS_COTIZACIONES = [
  { value: "30", label: "Últimos 30 días" },
  { value: "60", label: "Últimos 60 días" },
  { value: "90", label: "Últimos 90 días" },
  { value: "180", label: "Últimos 6 meses" },
  { value: "365", label: "Último año" },
  { value: "0", label: "Todas las abiertas" },
];

/* ── Aviso previo: cotizaciones cuyo margen cambiaría (2026-12-17) ──────────
   Pedido de Ariel: «antes de realizar la modificación, el warning nos debe
   primero indicar: "Esta modificación afectará el margen de las siguientes
   cotizaciones…"». Va dentro de la confirmación (guardar precios, alza
   definitiva o momentánea), ANTES de que el cambio exista: pregunta al
   servidor con lo que se está por guardar y nombra las mismas cotizaciones
   que después se ofrecen para actualizar (no son todas: solo las abiertas, sin
   documentos y con el precio o costo de lista). Solo usa <span> porque vive
   dentro del párrafo de ConfirmModal. `onEstado` avisa si sigue cargando. */
/* (2026-12-18) `alza`: el aviso es de un alza de costo (momentánea o definitiva). Ahí solo cuentan las
   adjudicadas de los últimos 30 días —nada de «En espera» ni «Pendiente Aprobación»— y solo cambia el costo. */
const esAlza = (x) => x?.origen === "definitiva" || x?.origen === "momentanea" || !!x?.linea_id;
function CotizacionesAfectadas({ cambios, onEstado, alza = false }) {
  const [dias] = useStickyState("actualizacionPrecios.cotizacionesDias", "90");
  const clave = JSON.stringify(cambios || []);
  // Mientras lo respondido no sea de estos mismos cambios, sigue «buscando».
  const llave = `${dias}|${clave}`;
  const [estado, setEstado] = useState({ llave: "", datos: null, error: "" });
  const cargando = estado.llave !== llave;
  const avisar = useRef(onEstado);
  useEffect(() => { avisar.current = onEstado; }, [onEstado]);
  useEffect(() => {
    let vivo = true;
    const lista = JSON.parse(clave);
    avisar.current?.({ clave, cargando: true, total: 0 });
    // Espera corta: en el alza definitiva los precios se van escribiendo.
    const t = setTimeout(async () => {
      try {
        const r = lista.length ? await api.post("/precios-sheet/cotizaciones/afectadas", { cambios: lista, dias: Number(dias), alza }) : { cotizaciones: [], excluidas: 0 };
        if (!vivo) return;
        setEstado({ llave, datos: r, error: "" });
        avisar.current?.({ clave, cargando: false, total: (r?.cotizaciones || []).length });
      } catch (e) {
        if (!vivo) return;
        setEstado({ llave, datos: null, error: e?.message || "sin respuesta del servidor" });
        avisar.current?.({ clave, cargando: false, total: 0 });
      }
    }, 450);
    return () => { vivo = false; clearTimeout(t); };
  }, [clave, dias, llave, alza]);

  if (cargando) {
    return (
      <span className="pcot-previa pcot-previa-neutra">
        <span className="pcot-previa-titulo"><Loader2 size={14} className="spin" style={{ flexShrink: 0, marginTop: 2 }} /> Buscando las cotizaciones {alza ? "adjudicadas" : "abiertas"} que se verían afectadas…</span>
      </span>
    );
  }
  if (estado.error) {
    return (
      <span className="pcot-previa pcot-previa-neutra">
        <span className="pcot-previa-titulo"><AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 2 }} /> No se pudo revisar qué cotizaciones se verían afectadas ({estado.error}).</span>
        <span className="pcot-previa-nota">Puedes seguir igual: las cotizaciones no cambian solas y después se pueden simular.</span>
      </span>
    );
  }
  const d = estado.datos || {};
  const cots = d.cotizaciones || [];
  const conMargen = d.ver_costos !== false;
  const periodo = String(d.dias ?? dias) === "0" ? "todas" : (DIAS_COTIZACIONES.find((x) => x.value === String(d.dias ?? dias))?.label || "").toLowerCase();
  const otras = Number(d.excluidas) || 0;
  const diasAdj = d.adjudicadas_dias || 30;
  const soloAdj = alza || d.con_abiertas === false;
  const notaOtras = otras > 0 && soloAdj
    ? `${otras === 1 ? "Otra adjudicada tiene" : `Otras ${otras} adjudicadas tienen`} el producto y no cambia${otras === 1 ? "" : "n"}: ya ${otras === 1 ? "tiene" : "tienen"} ese costo.`
    : otras > 0
    ? `${otras === 1 ? "Otra cotización tiene" : `Otras ${otras} cotizaciones tienen`} ${cambios.length === 1 ? "el producto" : "estos productos"} y no cambia${otras === 1 ? "" : "n"}: ya ${otras === 1 ? "tiene" : "tienen"} documentos, ${otras === 1 ? "cerró" : "cerraron"} en Mercado Público, su precio o costo se puso a mano o ya ${otras === 1 ? "tiene" : "tienen"} ese costo.`
    : "";
  const notaSku = d.sin_sku ? ` ${d.sin_sku} producto${d.sin_sku === 1 ? "" : "s"} sin SKU no se ${d.sin_sku === 1 ? "busca" : "buscan"} en las cotizaciones.` : "";
  const alcance = soloAdj
    ? `Se revisan solo las adjudicadas en los últimos ${diasAdj} días: se les cambia el costo de la línea, no el precio.`
    : `Se revisan las abiertas (En espera y Pendiente Aprobación)${periodo === "todas" ? "" : `, creadas en ${periodo === "último año" ? "el" : "los"} ${periodo}`}${conMargen ? ` y, si cambia el costo, las adjudicadas en los últimos ${diasAdj} días (a esas solo se les cambia el costo)` : ""}.`;

  if (!cots.length) {
    return (
      <span className="pcot-previa pcot-previa-ok">
        <span className="pcot-previa-titulo"><CheckCircle2 size={14} style={{ flexShrink: 0, marginTop: 2 }} /> Esta modificación no cambia {conMargen ? "el margen de" : ""} ninguna cotización {soloAdj ? `adjudicada en los últimos ${diasAdj} días` : `abierta${conMargen ? " ni adjudicada reciente" : ""}`}.</span>
        <span className="pcot-previa-nota">{soloAdj ? "Al confirmar se abre la ventana para asociar a mano la cotización que falte. " : ""}{notaOtras} {alcance}{notaSku}</span>
      </span>
    );
  }
  return (
    <span className="pcot-previa">
      <span className="pcot-previa-titulo">
        <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 2 }} />
        <span>Esta modificación afectará {conMargen ? "el margen" : "el precio"} de {cots.length === 1 ? "la siguiente cotización" : `las siguientes ${num(cots.length)} cotizaciones`}:</span>
      </span>
      <span className="pcot-previa-lista">
        {cots.map((c) => {
          const baja = c.margen_despues != null && c.margen_antes != null && c.margen_despues < c.margen_antes;
          return (
            <span key={c.id} className="pcot-previa-fila">
              <span className="pcot-previa-quien">
                <Link to={`/detalle/${c.id}`} target="_blank" rel="noreferrer" className="table-link" style={{ fontWeight: 700 }}>#{c.codigo}</Link>
                {" "}{c.cliente || "Sin cliente"}
                {c.grupo === "adjudicada" && <span className="pcot-chip">Adjudicada</span>}
                <span style={{ color: "#64748b" }}> · {c.grupo === "adjudicada" ? "solo costo" : c.estado}{c.vendedor ? ` · ${quien(c.vendedor)}` : ""}</span>
              </span>
              <span className="pcot-previa-margen" style={{ color: c.alerta ? "#b91c1c" : baja ? "#b45309" : "#166534" }} title={c.alerta || undefined}>
                {conMargen && c.margen_antes != null
                  ? <>Margen {pct(c.margen_antes)} → <b>{pct(c.margen_despues)}</b></>
                  : c.cambia_total ? <>Neto {clp(c.neto_antes)} → <b>{clp(c.neto_despues)}</b></> : "cambia el costo"}
              </span>
            </span>
          );
        })}
      </span>
      <span className="pcot-previa-nota">
        Las cotizaciones no cambian solas: al confirmar se abre la lista para elegir cuáles actualizar (todas o algunas) y asociar otra a mano. {notaOtras} {alcance}{notaSku}
      </span>
    </span>
  );
}

function AvisoCotizaciones({ lista, onRevisar, onDescartar }) {
  const momentaneas = lista.filter((x) => x.linea_id).length;
  return (
    <div className="pcot-aviso">
      <Tags size={16} style={{ flexShrink: 0 }} />
      <div className="pcot-aviso-texto">
        Cambiaste el precio o el costo de <b>{lista.length} producto{lista.length === 1 ? "" : "s"}</b>
        {momentaneas ? ` (${momentaneas === 1 ? "uno" : momentaneas} con alza de costo momentánea)` : ""}. Las cotizaciones que {lista.length === 1 ? "lo" : "los"} tienen ({lista.every(esAlza) ? "" : "abiertas y "}adjudicadas en los últimos 30 días)
        no cambian solas: simula para ver cuáles se actualizarían.
      </div>
      <div className="pcot-aviso-botones">
        <button type="button" className="btn btn-primary btn-sm" onClick={onRevisar}>Simular en cotizaciones</button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onDescartar} title="Olvidar estos cambios: las cotizaciones quedan como están">Descartar</button>
      </div>
    </div>
  );
}

/* (2026-12-18) Pedido de Ariel para el alza momentánea y la definitiva: además de
   las abiertas, «mostrar las cotizaciones adjudicadas con un máximo de 30 días
   retroactivo y dar la opción de seleccionarlas todas o algunas», y «permitir
   asociar manualmente otra cotización que no se haya encontrado». A esas solo
   se les cambia el costo de la línea (y con él el margen de la cotización). */
const fechaDia = (v) => { const m = String(v || "").match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]}-${m[2]}-${m[1]}` : ""; };

function TarjetaCotizacion({ c, marcada, onAlternar, verCostos, aplicando, onQuitar }) {
  return (
    <div className={`pcot-cot${marcada ? "" : " pcot-apagada"}`}>
      <div className="pcot-cot-cabeza">
        <input type="checkbox" checked={marcada} onChange={onAlternar} disabled={aplicando} aria-label={`Actualizar la cotización ${c.codigo}`} style={{ marginTop: 3 }} />
        <div className="pcot-cot-titulo">
          <Link to={`/detalle/${c.id}`} target="_blank" rel="noreferrer" className="table-link" style={{ fontWeight: 700 }}>#{c.codigo}</Link>
          {" "}{c.cliente || c.nombre || "Sin cliente"}
          {c.solo_costo && <span className="pcot-chip" title="El precio ya está comprometido: solo cambia el costo de la línea y, con él, el margen de la cotización">Solo costo</span>}
          <div style={textoSuave}>
            {c.estado}{c.grupo !== "abierta" && c.adjudicada ? ` el ${fechaDia(c.adjudicada)}` : ""} · {c.tipo === "particular" ? "Particular" : "Mercado Público"} · {c.lista ? `Lista ${c.lista}` : "sin lista"}
            {c.vendedor ? ` · ${quien(c.vendedor)}` : ""}{c.creada ? ` · creada ${fechaCorta(c.creada)}` : ""}
          </div>
        </div>
        <div className="pcot-cot-montos">
          <span>Neto {clp(c.neto_antes)}{c.cambia_total ? <> → <b>{clp(c.neto_despues)}</b></> : " (igual)"}</span>
          {verCostos && c.margen_antes != null && <span>Margen {pct(c.margen_antes)} → <b>{pct(c.margen_despues)}</b></span>}
        </div>
        {onQuitar && <button type="button" className="btn btn-ghost btn-sm" onClick={onQuitar} disabled={aplicando} title="Quitarla de la lista" style={{ display: "inline-flex", alignItems: "center", gap: 4 }}><X size={13} /> Quitar</button>}
      </div>
      {c.alerta && <div className="pcot-alerta" style={{ marginTop: 6, fontSize: 12.5 }}><AlertTriangle size={13} style={{ verticalAlign: "-2px" }} /> {c.alerta}</div>}
      <div style={{ overflowX: "auto" }}>
        <table className="pcot-lineas">
          <thead>
            <tr>
              <th>Producto</th>
              <th style={{ textAlign: "right" }}>Cant.</th>
              <th style={{ textAlign: "right" }}>Precio neto</th>
              {verCostos && <th style={{ textAlign: "right" }}>Costo</th>}
            </tr>
          </thead>
          <tbody>
            {c.lineas.map((l) => (
              <tr key={l.item_id}>
                <td>
                  <span style={{ fontFamily: 'Consolas, "SFMono-Regular", monospace' }}>{l.sku}</span> {l.producto}
                  {l.nota && <div className="pcot-omitida">{l.nota}</div>}
                </td>
                <td style={{ textAlign: "right" }}>{num(l.cantidad)}</td>
                <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>{l.precio_despues != null ? <>{clp(l.precio_antes)} → <b>{clp(l.precio_despues)}</b></> : <span className="pcot-omitida">{clp(l.precio_antes)} (igual)</span>}</td>
                {verCostos && <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>{l.costo_despues != null ? <>{clp(l.costo_antes)} → <b>{clp(l.costo_despues)}</b></> : <span className="pcot-omitida">igual</span>}</td>}
              </tr>
            ))}
            {c.omitidas.map((o, i) => (
              <tr key={`o${i}`} className="pcot-omitida">
                <td colSpan={verCostos ? 4 : 3}><span style={{ fontFamily: 'Consolas, "SFMono-Regular", monospace' }}>{o.sku}</span> {o.producto}: {o.motivo}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* Buscador para agregar a mano una cotización que la búsqueda no trajo. */
function AgregarCotizacion({ enLista, onAgregar, deshabilitado }) {
  const [q, setQ] = useState("");
  const [res, setRes] = useState({ q: "", lista: [], error: "" });
  const texto = q.trim();
  useEffect(() => {
    if (texto.length < 2) return undefined;
    let vivo = true;
    const t = setTimeout(async () => {
      try {
        const r = await api.get(`/precios-sheet/cotizaciones/buscar?q=${encodeURIComponent(texto)}`);
        if (vivo) setRes({ q: texto, lista: r?.cotizaciones || [], error: "" });
      } catch (e) {
        if (vivo) setRes({ q: texto, lista: [], error: e?.message || "No se pudo buscar." });
      }
    }, 350);
    return () => { vivo = false; clearTimeout(t); };
  }, [texto]);
  const activo = texto.length >= 2;
  const buscando = activo && res.q !== texto;
  const lista = activo && !buscando ? res.lista : [];
  return (
    <div className="pcot-agregar">
      <span style={{ position: "relative", display: "block" }}>
        <Search size={14} style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", color: "var(--text-muted)", pointerEvents: "none" }} />
        <input className="input" value={q} onChange={(e) => setQ(e.target.value)} disabled={deshabilitado} placeholder="N° de cotización, código de Mercado Público o cliente…" aria-label="Buscar una cotización para agregarla" style={{ width: "100%", paddingLeft: 30 }} />
      </span>
      {buscando && <div style={{ ...textoSuave, marginTop: 6 }}><Loader2 size={13} className="spin" style={{ verticalAlign: "-2px" }} /> Buscando…</div>}
      {activo && !buscando && res.error && <div className="pcot-alerta" style={{ marginTop: 6, fontSize: 12.5 }}>{res.error}</div>}
      {activo && !buscando && !res.error && lista.length === 0 && <div style={{ ...textoSuave, marginTop: 6 }}>Ninguna cotización calza con «{texto}».</div>}
      {lista.length > 0 && (
        <div className="pcot-resultados" role="listbox" aria-label="Cotizaciones encontradas">
          {lista.map((c) => {
            const ya = enLista.has(c.id);
            return (
              <button key={c.id} type="button" role="option" aria-selected={false} className="pcot-resultado" disabled={ya || deshabilitado} onClick={() => { onAgregar(c); setQ(""); }}>
                <span className="pcot-resultado-quien"><b>#{c.codigo}</b> {c.cliente || "Sin cliente"}</span>
                <span className="pcot-omitida">{c.estado}{c.adjudicada ? ` el ${fechaDia(c.adjudicada)}` : ""}{ya ? " · ya está en la lista" : ""}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function ModalCotizaciones({ lista, verCostos, onCerrar, onAplicado, setToast }) {
  const [dias, setDias] = useStickyState("actualizacionPrecios.cotizacionesDias", "90");
  const [sim, setSim] = useState(null);
  const [cargando, setCargando] = useState(false);
  const [aplicando, setAplicando] = useState(false);
  const [elegidas, setElegidas] = useState(() => new Set());
  const [confirmar, setConfirmar] = useState(false);
  const [resultado, setResultado] = useState(null);
  // (2026-12-18) Cotizaciones agregadas a mano: { id, codigo, cliente, estado }.
  const [manuales, setManuales] = useState([]);
  const vistas = useRef(new Set()); // las de la simulación anterior: conservan lo que la persona marcó
  // `origen` le dice al servidor si el cambio es un alza de costo (solo adjudicadas) o viene de la grilla de precios.
  const cambios = useMemo(() => lista.map((x) => ({ producto_id: x.producto_id, antes: x.antes, ...(x.linea_id ? { linea_id: x.linea_id } : {}), ...(x.origen ? { origen: x.origen } : {}) })), [lista]);
  const idsManuales = useMemo(() => manuales.map((m) => m.id), [manuales]);

  const simular = useCallback(async () => {
    setCargando(true);
    setResultado(null);
    try {
      const r = await api.post("/precios-sheet/cotizaciones/simular", { cambios, dias: Number(dias), manuales: idsManuales });
      setSim(r);
      // Las que ya estaban conservan su marca; las nuevas llegan con la sugerida (las adjudicadas, sin marcar).
      const antes = vistas.current;
      vistas.current = new Set((r?.cotizaciones || []).map((c) => c.id));
      setElegidas((prev) => new Set((r?.cotizaciones || []).filter((c) => (antes.has(c.id) ? prev.has(c.id) : c.sugerida)).map((c) => c.id)));
    } catch (e) {
      setSim(null);
      setToast({ type: "error", message: e?.message || "No se pudo simular la actualización de cotizaciones." });
    } finally {
      setCargando(false);
    }
  }, [cambios, dias, idsManuales, setToast]);
  useEffect(() => { simular(); }, [simular]);

  async function aplicar() {
    setConfirmar(false);
    setAplicando(true);
    try {
      const seleccion = (sim?.cotizaciones || []).filter((c) => elegidas.has(c.id)).map((c) => ({ id: c.id, huella: c.huella }));
      const r = await api.post("/precios-sheet/cotizaciones/aplicar", { cambios, dias: Number(dias), seleccion, manuales: idsManuales });
      setResultado(r);
      setToast({ type: r?.errores?.length ? "warning" : "success", message: r?.mensaje || "Cotizaciones actualizadas." });
      if (!r?.errores?.length) onAplicado();
      else await simular();
    } catch (e) {
      setToast({ type: "error", message: e?.message || "No se pudieron actualizar las cotizaciones." });
    } finally {
      setAplicando(false);
    }
  }

  const cots = sim?.cotizaciones || [];
  const porId = new Map(cots.map((c) => [c.id, c]));
  const idsAMano = new Set(idsManuales);
  const excluidas = (sim?.excluidas || []).filter((x) => !idsAMano.has(x.id));
  const motivoDe = new Map((sim?.excluidas || []).map((x) => [x.id, x.motivo]));
  const enLista = new Set([...cots.map((c) => c.id), ...idsManuales]);
  const diasAdj = sim?.adjudicadas_dias || 30;
  // (2026-12-18) Con solo alzas de costo no hay abiertas: solo adjudicadas de 30 días y las asociadas a mano.
  const conAbiertas = sim ? sim.con_abiertas !== false : lista.some((x) => !esAlza(x));
  const alternar = (id) => setElegidas((prev) => { const s = new Set(prev); if (s.has(id)) s.delete(id); else s.add(id); return s; });
  const marcarGrupo = (grupo, marcar) => setElegidas((prev) => { const s = new Set(prev); for (const c of grupo) { if (marcar) s.add(c.id); else s.delete(c.id); } return s; });
  const soloCostoElegidas = cots.filter((c) => elegidas.has(c.id) && c.solo_costo).length;
  const etiqueta = { fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".4px", color: "var(--text-muted)", display: "block", marginBottom: 5 };
  const GRUPOS = [
    { clave: "abierta", titulo: "Abiertas", ayuda: "En espera o pendientes de aprobación. Las que quedarían con margen bajo el 20 % vienen sin marcar: revísalas antes." },
    { clave: "adjudicada", titulo: `Adjudicadas en los últimos ${diasAdj} días`, ayuda: "Solo cambia el costo de la línea y, con él, el margen de la cotización: el precio vendido no se toca. Vienen sin marcar: elige todas o algunas." },
  ];

  return createPortal(
    <>
    <div onClick={() => !aplicando && onCerrar()} style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,.5)", zIndex: 11050, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div role="dialog" aria-modal="true" aria-label="Llevar los cambios a las cotizaciones" onClick={(e) => e.stopPropagation()} style={{ width: 920, maxWidth: "100%", maxHeight: "92vh", display: "flex", flexDirection: "column", background: "var(--surface)", borderRadius: "var(--radius-lg)", border: "1px solid var(--border)", boxShadow: "var(--shadow-lg)" }}>
        <div style={{ padding: "14px 18px", borderBottom: "1px solid var(--border)", display: "flex", justifyContent: "space-between", gap: 10, alignItems: "flex-start" }}>
          <div style={{ minWidth: 0 }}>
            <strong style={{ fontSize: 15 }}>Llevar los cambios a las cotizaciones</strong>
            <div style={textoSuave}>
              Simulación: <b>todavía no se ha cambiado ninguna cotización</b>.{" "}
              {conAbiertas
                ? <>Se revisan las abiertas («En espera», «Pendiente Aprobación» y «Pendiente Aprobación Peso»){verCostos ? ` y las adjudicadas en los últimos ${diasAdj} días` : ""} que tienen {lista.length === 1 ? "el producto" : `alguno de los ${lista.length} productos`}. En una abierta, la línea cambia de precio solo si tenía el precio de lista anterior{verCostos ? ", y de costo solo si tenía el costo anterior; en una adjudicada solo cambia el costo" : ""}.</>
                : <>Se revisan las cotizaciones <b>adjudicadas en los últimos {diasAdj} días</b> que tienen {lista.length === 1 ? "el producto" : `alguno de los ${lista.length} productos`}: se les cambia el costo de la línea y, con él, el margen de la cotización; el precio vendido no se toca. Elige todas o algunas, y asocia a mano la que falte.</>}
            </div>
          </div>
          <button type="button" className="btn btn-ghost" onClick={onCerrar} disabled={aplicando} style={{ padding: 6, flexShrink: 0 }} title="Cerrar"><X size={16} /></button>
        </div>
        <div style={{ padding: "12px 18px", overflow: "auto", flex: "1 1 auto", fontSize: 13 }}>
          <div className="pcot-controles">
            {conAbiertas && (
              <div style={{ flex: "0 1 220px", minWidth: 0 }}>
                <span style={etiqueta}>Abiertas creadas</span>
                <DropdownSelect value={String(dias)} onChange={(v) => setDias(String(v))} minWidth={200} style={{ width: "100%" }} options={DIAS_COTIZACIONES} disabled={cargando || aplicando} />
              </div>
            )}
            <button type="button" className="btn btn-secondary" onClick={simular} disabled={cargando || aplicando} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <RefreshCw size={14} className={cargando ? "spin" : ""} /> Volver a simular
            </button>
            {sim && (
              <span style={{ ...textoSuave, flex: "1 1 240px" }}>
                {conAbiertas
                  ? `${num(sim.revisadas)} abiertas${sim.adjudicadas_revisadas ? ` y ${num(sim.adjudicadas_revisadas)} adjudicadas` : ""} revisadas`
                  : `${num(sim.adjudicadas_revisadas || 0)} adjudicadas en los últimos ${diasAdj} días revisadas`} · {num(cots.length)} se pueden actualizar · {num(excluidas.length)} quedan fuera
                {sim.sin_sku ? ` · ${sim.sin_sku} producto(s) sin SKU no se buscan` : ""}
              </span>
            )}
          </div>

          {resultado?.errores?.length > 0 && (
            <Aviso tipo="alerta">
              <b>{resultado.mensaje}</b> {resultado.errores.map((e) => `#${e.codigo}: ${e.mensaje}`).join(" · ")}
            </Aviso>
          )}

          {cargando && !sim && <div style={{ padding: "30px 0", textAlign: "center", color: "var(--text-muted)" }}><Loader2 size={16} className="spin" /> Simulando…</div>}
          {sim && cots.length === 0 && (
            <Aviso tipo="ok">Ninguna cotización {conAbiertas ? "" : `adjudicada en los últimos ${diasAdj} días `}se actualizaría con estos cambios{excluidas.length ? " (las que tienen estos productos quedan fuera; el motivo está abajo)" : ""}. Si falta alguna, asóciala abajo.</Aviso>
          )}

          {sim && GRUPOS.map((g) => {
            const del = cots.filter((c) => c.grupo === g.clave);
            if (!del.length) {
              // Sin adjudicadas que cambiar se dice igual, para que se sepa que se buscaron.
              return g.clave === "adjudicada" && verCostos && cots.length > 0
                ? <div key={g.clave} className="pcot-grupo-vacio">{g.titulo}: {sim.adjudicadas_revisadas ? `ninguna de las ${num(sim.adjudicadas_revisadas)} revisadas cambiaría de costo` : "no se revisan porque este cambio no trae un costo nuevo"}.</div>
                : null;
            }
            const todas = del.every((c) => elegidas.has(c.id));
            return (
              <section key={g.clave} className="pcot-grupo" data-grupo={g.clave}>
                <div className="pcot-grupo-cabeza">
                  <strong>{g.titulo}</strong>
                  <span className="pcot-grupo-n">{num(del.filter((c) => elegidas.has(c.id)).length)} de {num(del.length)}</span>
                  <label className="pcot-grupo-todas">
                    <input type="checkbox" checked={todas} onChange={(e) => marcarGrupo(del, e.target.checked)} disabled={aplicando} />
                    Marcar todas
                  </label>
                  <span className="pcot-grupo-ayuda">{g.ayuda}</span>
                </div>
                <div className="pcot-lista">
                  {del.map((c) => <TarjetaCotizacion key={c.id} c={c} marcada={elegidas.has(c.id)} onAlternar={() => alternar(c.id)} verCostos={verCostos} aplicando={aplicando} />)}
                </div>
              </section>
            );
          })}

          {sim && (
            <section className="pcot-grupo" data-grupo="manual">
              <div className="pcot-grupo-cabeza">
                <strong>Asociar otra cotización</strong>
                <span className="pcot-grupo-ayuda">Si falta alguna —adjudicada hace más de {diasAdj} días, en otro estado…—, búscala y asóciala: se le cambia el costo de {lista.length === 1 ? "este producto" : "estos productos"}.</span>
              </div>
              <AgregarCotizacion enLista={enLista} deshabilitado={cargando || aplicando} onAgregar={(c) => setManuales((prev) => (prev.some((m) => m.id === c.id) ? prev : [...prev, { id: c.id, codigo: c.codigo, cliente: c.cliente, estado: c.estado }]))} />
              {manuales.length > 0 && (
                <div className="pcot-lista" style={{ marginTop: 8 }}>
                  {manuales.map((m) => {
                    const quitar = () => setManuales((prev) => prev.filter((x) => x.id !== m.id));
                    const c = porId.get(m.id);
                    if (c) return <TarjetaCotizacion key={m.id} c={c} marcada={elegidas.has(c.id)} onAlternar={() => alternar(c.id)} verCostos={verCostos} aplicando={aplicando} onQuitar={quitar} />;
                    return (
                      <div key={m.id} className="pcot-cot pcot-apagada pcot-manual-fuera">
                        <div style={{ flex: "1 1 260px", minWidth: 0 }}>
                          <Link to={`/detalle/${m.id}`} target="_blank" rel="noreferrer" className="table-link" style={{ fontWeight: 700 }}>#{m.codigo}</Link> {m.cliente || "Sin cliente"} <span className="pcot-omitida">({m.estado})</span>
                          <div className="pcot-alerta" style={{ fontSize: 12.5, marginTop: 2 }}>{cargando ? "Revisando…" : motivoDe.get(m.id) || "No cambia con esta modificación."}</div>
                        </div>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={quitar} disabled={aplicando} style={{ display: "inline-flex", alignItems: "center", gap: 4 }}><X size={13} /> Quitar</button>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          {excluidas.length > 0 && (
            <details className="pcot-excluidas" open={cots.length === 0}>
              <summary style={{ cursor: "pointer", fontWeight: 600 }}>{excluidas.length} cotización{excluidas.length === 1 ? "" : "es"} con estos productos que NO se toca{excluidas.length === 1 ? "" : "n"}</summary>
              <ul style={{ margin: "6px 0 0 18px", padding: 0 }}>
                {excluidas.slice(0, 200).map((x) => (
                  <li key={x.id}>
                    <Link to={`/detalle/${x.id}`} target="_blank" rel="noreferrer" className="table-link">#{x.codigo}</Link> {x.cliente} ({x.estado}): {x.motivo}
                  </li>
                ))}
              </ul>
              {excluidas.length > 200 && <div style={textoSuave}>…y {excluidas.length - 200} más.</div>}
            </details>
          )}
          <div style={{ ...textoSuave, marginTop: 10 }}>
            {conAbiertas ? "Perdidas, desiertas y demás cerradas no se buscan; a una adjudicada nunca se le cambia el precio." : "Solo cambia el costo de la línea: el precio y los totales de la cotización no se tocan."} Si alguien tiene abierta una de estas cotizaciones en el detalle, que la recargue antes de guardar.
          </div>
        </div>
        <div style={{ padding: "12px 18px", borderTop: "1px solid var(--border)", display: "flex", justifyContent: "flex-end", gap: 8, flexWrap: "wrap" }}>
          <button type="button" className="btn btn-ghost" onClick={onCerrar} disabled={aplicando}>Cerrar</button>
          <button type="button" className="btn btn-primary" disabled={!elegidas.size || cargando || aplicando} onClick={() => setConfirmar(true)} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            {aplicando ? <Loader2 size={14} className="spin" /> : <CheckCircle2 size={14} />} Actualizar {elegidas.size || ""} cotizaci{elegidas.size === 1 ? "ón" : "ones"}
          </button>
        </div>
      </div>
    </div>
      <ConfirmModal
        open={confirmar}
        title="Actualizar cotizaciones"
        message={`${soloCostoElegidas === elegidas.size
          ? `Se cambiará el costo de las líneas en ${elegidas.size} cotización(es), tal como se ve en la simulación, y con él su margen. El precio y los totales no se tocan.`
          : `Se cambiarán ${elegidas.size} cotización(es) tal como se ve en la simulación: precio y costo de las líneas marcadas y sus totales.${soloCostoElegidas ? ` En ${soloCostoElegidas === 1 ? "una" : soloCostoElegidas} de ellas (adjudicada o ya en curso) solo cambia el costo, y con él su margen.` : ""}`} Queda anotado en el historial de acciones de cada una. ¿Seguir?`}
        confirmText="Actualizar"
        onCancel={() => setConfirmar(false)}
        onConfirm={aplicar}
        confirmTone="primary"
      />
    </>,
    document.body,
  );
}

export default function ActualizacionPrecios() {
  const [vista, setVista] = useStickyState("actualizacionPrecios.vista", "precios");
  const [estado, setEstado] = useState(null);
  const [productos, setProductos] = useState(null);
  const [cambios, setCambios] = useState(null);
  const [envios, setEnvios] = useState(null);
  const [ediciones, setEdiciones] = useState({});
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState("");
  const [toast, setToast] = useState(null);
  // (2026-12-10) Productos cambiados que aún no se revisan en las cotizaciones abiertas.
  const [porCotizar, setPorCotizar, agregarPorCotizar] = usePorCotizar();
  const [verCotizaciones, setVerCotizaciones] = useState(false);
  const { setIsDirty, registerDiscardHandler, clearDiscardHandler, registerSaveHandler, clearSaveHandler, requestNavigation } = useUnsavedChanges();

  const cargarEstado = useCallback(async (forzar = false) => {
    try {
      setEstado(await api.get(`/precios-sheet/estado${forzar ? "?forzar=1" : ""}`));
    } catch (e) {
      setError(e?.message || "No se pudo consultar el estado del Sheet.");
    }
  }, []);
  const cargarProductos = useCallback(async () => {
    try {
      setProductos(await api.get("/precios-sheet/productos"));
    } catch (e) {
      setError(e?.message || "No se pudieron cargar los productos.");
    }
  }, []);
  const cargarHistorial = useCallback(async () => {
    const [c, e] = await Promise.all([
      api.get("/precios-sheet/cambios?limite=300").catch(() => ({ listo: false, cambios: [] })),
      api.get("/precios-sheet/envios").catch(() => ({ listo: false, envios: [] })),
    ]);
    setCambios(c);
    setEnvios(e);
  }, []);
  // (2026-11-17) Costos por confirmar: recepciones de stock que llegaron con un costo mayor.
  const [costos, setCostos] = useState(null);
  const cargarCostos = useCallback(async () => {
    setCostos(await api.get("/precios-sheet/costos-recepcion").catch((e) => ({ listo: true, con_decision: true, mensaje: e?.message || "No se pudieron leer los costos por confirmar.", alertas: [] })));
  }, []);
  const cargarTodo = useCallback(async () => {
    setCargando(true);
    setError("");
    await Promise.all([cargarEstado(), cargarProductos(), cargarHistorial(), cargarCostos()]);
    setCargando(false);
  }, [cargarEstado, cargarProductos, cargarHistorial, cargarCostos]);
  useEffect(() => { cargarTodo(); }, [cargarTodo]);
  // El aviso de la campana abre ?vista=costos; la ficha de un producto, ?q=<SKU> (pestaña Precios).
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("vista") === "costos") setVista("costos");
    else if (params.get("q")) setVista("precios");
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Cambios escritos sin guardar: el menú pregunta antes de salir de la pantalla.
  const hayEdiciones = Object.keys(ediciones).length > 0;
  useEffect(() => {
    setIsDirty(hayEdiciones);
    if (!hayEdiciones) return undefined;
    registerDiscardHandler(() => setEdiciones({}));
    registerSaveHandler(() => {
      setToast({ type: "warning", message: "Para guardar los precios: «Simular» y luego «Guardar y enviar al Sheet»." });
      return false;
    });
    return () => {
      clearDiscardHandler();
      clearSaveHandler();
    };
  }, [hayEdiciones, setIsDirty, registerDiscardHandler, clearDiscardHandler, registerSaveHandler, clearSaveHandler]);
  useEffect(() => () => setIsDirty(false), [setIsDirty]);

  const verCostos = !!estado?.ver_costos;
  const costosPendientes = verCostos ? (costos?.alertas || []).length : 0;
  // La pestaña de costos es solo para quien puede ver costos.
  useEffect(() => { if (estado && !estado.ver_costos && vista === "costos") setVista("precios"); }, [estado, vista, setVista]);
  const conectado = !!estado?.configurado && !!estado?.acceso?.ok;
  const ultimo = estado?.ultimo_envio;
  const cerrarToast = useCallback(() => setToast(null), []);

  return (
    <div className="page pagina-actualizacion-precios">
      {toast && <Toast type={toast.type} message={toast.message} onClose={cerrarToast} />}
      <div className="page-header">
        <div style={{ minWidth: 0 }}>
          {/* (2026-11-17) Es una sección de Productos: se vuelve al catálogo desde aquí
              (por el menú o por este enlace, que avisa si hay cambios sin guardar). */}
          <button type="button" onClick={() => requestNavigation("/productos")} className="table-link" style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 12.5, marginBottom: 4, background: "none", border: "none", padding: 0, cursor: "pointer", fontFamily: "inherit" }}>
            <ArrowLeft size={13} /> Productos
          </button>
          <h1 className="page-title">Actualización de precios</h1>
          <p className="page-subtitle">El costo y los precios de los productos se cambian aquí —uno a uno o en masa— y la plataforma los envía a Bsale y al Google Sheet «Lista de Precios».</p>
        </div>
        <div className="page-actions" style={{ flexWrap: "wrap" }}>
          {estado?.sheet_url && (
            <a className="btn btn-secondary" href={estado.sheet_url} target="_blank" rel="noreferrer" style={{ display: "inline-flex", alignItems: "center", gap: 6, textDecoration: "none" }}>
              <FileSpreadsheet size={14} /> Abrir el Sheet
            </a>
          )}
          <button type="button" className="btn btn-secondary" onClick={cargarTodo} disabled={cargando} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <RefreshCw size={14} className={cargando ? "spin" : ""} /> Actualizar
          </button>
        </div>
      </div>

      {error && <Aviso tipo="error">{error}</Aviso>}
      {estado?.error_migracion && <Aviso>{estado.error_migracion} Mientras tanto los precios se guardan en la plataforma (y en Bsale), pero no llegan al Sheet.</Aviso>}
      {estado && estado.migracion && !conectado && (
        <Aviso>
          La plataforma no puede escribir en el Sheet: {estado.acceso?.error || "sin conexión."} Los cambios de precio se guardan igual y quedan en la cola hasta que se resuelva.{" "}
          <button type="button" onClick={() => setVista("sheet")} style={{ background: "none", border: "none", padding: 0, color: "inherit", textDecoration: "underline", cursor: "pointer", fontSize: 13, fontFamily: "inherit" }}>Ver la conexión</button>
        </Aviso>
      )}

      {costosPendientes > 0 && vista !== "costos" && (
        <Aviso>
          <b>{costosPendientes} producto{costosPendientes === 1 ? "" : "s"}</b> {costosPendientes === 1 ? "llegó" : "llegaron"} en recepción de stock con un costo mayor al que {costosPendientes === 1 ? "tiene" : "tienen"}: falta confirmar si el alza es definitiva o momentánea.{" "}
          <button type="button" onClick={() => setVista("costos")} style={{ background: "none", border: "none", padding: 0, color: "inherit", textDecoration: "underline", cursor: "pointer", fontSize: 13, fontFamily: "inherit", fontWeight: 700 }}>Revisar</button>
        </Aviso>
      )}

      {porCotizar.length > 0 && (
        <AvisoCotizaciones lista={porCotizar} onRevisar={() => setVerCotizaciones(true)} onDescartar={() => setPorCotizar([])} />
      )}
      {verCotizaciones && porCotizar.length > 0 && (
        <ModalCotizaciones
          lista={porCotizar}
          verCostos={verCostos}
          setToast={setToast}
          onCerrar={() => setVerCotizaciones(false)}
          onAplicado={() => { setVerCotizaciones(false); setPorCotizar([]); }}
        />
      )}

      <div className="stats-row">
        <div className="stat-card">
          <div className="stat-label" style={{ display: "flex", alignItems: "center", gap: 6 }}><Tags size={14} /> Productos</div>
          <div className="stat-value">{num(productos?.length ?? 0)}</div>
          <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginTop: 2 }}>{num((productos || []).filter((p) => p.con_sku !== false).length)} con SKU van al Sheet</div>
        </div>
        <div className="stat-card">
          <div className="stat-label" style={{ display: "flex", alignItems: "center", gap: 6 }}><FileSpreadsheet size={14} /> Google Sheet</div>
          <div className="stat-value" style={{ fontSize: 20 }}>{!estado ? "—" : conectado ? "Conectado" : "Sin conexión"}</div>
          <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginTop: 2 }}>{conectado ? `${estado.acceso.pestanas} pestañas de categoría` : "los cambios quedan en la cola"}</div>
        </div>
        <div className="stat-card">
          <div className="stat-label" style={{ display: "flex", alignItems: "center", gap: 6 }}><CloudUpload size={14} /> Por enviar al Sheet</div>
          <div className="stat-value">{estado?.pendientes > 1000 ? "1.000+" : num(estado?.pendientes ?? 0)}</div>
          <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginTop: 2 }}>{ultimo ? `último envío ${fechaHora(ultimo.created_at)}` : "todavía sin envíos"}</div>
        </div>
        <div className="stat-card">
          <div className="stat-label" style={{ display: "flex", alignItems: "center", gap: 6 }}><AlertTriangle size={14} /> Con error</div>
          <div className="stat-value">{estado?.errores > 1000 ? "1.000+" : num(estado?.errores ?? 0)}</div>
          <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginTop: 2 }}>{estado?.errores ? "se reintentan solos; ver pestaña Google Sheet" : "nada pendiente de corregir"}</div>
        </div>
      </div>

      <div className="pagos-tabs" role="tablist" aria-label="Secciones de la actualización de precios">
        {[
          { value: "precios", label: "Precios", Icono: Tags, n: Object.keys(ediciones).length || null },
          ...(verCostos ? [{ value: "costos", label: "Costos por confirmar", Icono: PackagePlus, n: costosPendientes || null }] : []),
          { value: "sheet", label: "Google Sheet", Icono: FileSpreadsheet, n: (estado?.pendientes || 0) + (estado?.errores || 0) || null },
          { value: "historial", label: "Historial", Icono: History, n: null },
        ].map((p) => (
          <button key={p.value} type="button" role="tab" aria-selected={vista === p.value} className={vista === p.value ? "activo" : ""} onClick={() => setVista(p.value)}>
            <p.Icono size={15} /> {p.label} {p.n ? <span className="pagos-tab-n">{num(p.n)}</span> : null}
          </button>
        ))}
      </div>

      {vista === "costos" && verCostos
        ? <PestanaCostos costos={costos} setToast={setToast} onParaCotizaciones={(l, decision, abrir) => { agregarPorCotizar(l, decision); if (abrir) setVerCotizaciones(true); }} onResuelto={(decision) => Promise.all([cargarCostos(), ...(decision === "definitiva" ? [cargarProductos(), cargarEstado(), cargarHistorial()] : [])])} />
        : vista === "sheet"
        ? <PestanaSheet estado={estado} verCostos={verCostos} envios={envios} onProbar={() => cargarEstado(true)} onCambio={() => Promise.all([cargarEstado(), cargarHistorial()])} setToast={setToast} />
        : vista === "historial"
          ? <PestanaHistorial cambios={cambios} />
          : <PestanaPrecios productos={productos} cargando={cargando} verCostos={verCostos} estado={estado} ediciones={ediciones} setEdiciones={setEdiciones} onGuardado={() => Promise.all([cargarProductos(), cargarEstado(), cargarHistorial()])} onParaCotizaciones={(l, abrir) => { agregarPorCotizar(l, "precios"); if (abrir) setVerCotizaciones(true); }} setToast={setToast} />}
    </div>
  );
}
