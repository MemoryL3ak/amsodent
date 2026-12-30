import { useMemo, useState } from "react";
import Select from "react-select";
import { ArrowDown, ArrowUp, ArrowUpDown, Percent, Search, Sparkles, Tags } from "lucide-react";
import DropdownSelect from "./ui/DropdownSelect";
import BotonLimpiarFiltros from "./BotonLimpiarFiltros";
import ModalEditarPreciosMargen from "./ModalEditarPreciosMargen";
import {
  campanaAlcanza,
  estadoCampanaMargen,
  hoyEnChile,
  margenDePrecio,
  opcionesCatalogo,
  precioCampanaMargen,
  precioConDescuento,
  precioListaDe,
} from "../lib/campanasMargen";
import { costoDeLista } from "../lib/listas";
import SkuMarcaCalce from "./SkuMarcaCalce";
import { calzaSkuMarca } from "../lib/skuProducto";

/* ── Campañas de margen → Productos y margen (2026-10-07) ──────────────────
   Pedido de Ariel: "que nos permita traer el listado completo de los
   productos con los filtros correspondientes para visualizar KPIs con el
   promedio de margen según lo filtrado. Además, una modificación masiva del
   margen (margen a descontar)".
   · El catálogo completo con filtros (texto, marcas, categorías, lista, si
     está en campaña y por margen) y, para lo filtrado: margen promedio al
     precio de lista y con las campañas vigentes, cuántos quedan bajo 20 % y
     cuántos no tienen costo (no entran al promedio).
   · Descuento masivo: un % sobre el precio de lista de los filtrados.
     «Simular» muestra cómo quedaría el margen; «Crear campaña» abre la
     campaña ya armada (por marca/categoría si solo se filtró por eso, si no
     por los SKUs filtrados) para ponerle nombre y fechas y guardarla. El
     margen se mide igual que en la cotización: (precio − costo) / precio.

   (2026-12-03) Dos pedidos de Ariel:
   · «la columna "Margen" permita ordenar de mayor a menor»: los encabezados
     «Margen» y «Margen hoy» (y «Producto») ordenan con un clic; el primero
     deja el mayor margen arriba y el segundo lo invierte.
   · «permitir seleccionar varias filas y se despliegue un botón de editar
     precios»: casilla por fila (y la de la cabecera para la página); con algo
     marcado aparece «Editar precios», que abre la ventana para cambiar la
     lista 1 y la lista 2 (ModalEditarPreciosMargen). Solo para quien tiene
     «Actualización de precios». Lo marcado se conserva al filtrar o paginar.

   (2026-12-22) El costo es el de la lista elegida: Costo 1 para la lista 1,
   Costo 2 para las listas 2 y 3 (src/lib/listas.js). */

const MAX_MARCADOS = 200;
const ORDENES = [
  { value: "margen_asc", label: "Menor margen hoy primero" },
  { value: "margen_desc", label: "Mayor margen hoy primero" },
  { value: "lista_desc", label: "Mayor margen de lista primero" },
  { value: "lista_asc", label: "Menor margen de lista primero" },
  { value: "nombre", label: "Por nombre" },
];

const POR_PAGINA = 25;
const pesos = (n) => (Number(n) > 0 ? `$${Math.round(Number(n)).toLocaleString("es-CL")}` : "—");
const pct = (n) => (n == null || !Number.isFinite(n) ? "—" : `${n.toLocaleString("es-CL", { maximumFractionDigits: 1, minimumFractionDigits: 1 })} %`);
const sinTildes = (v) => String(v ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();
const colorMargen = (m) => (m == null ? "var(--text-muted)" : m < 0 ? "#b91c1c" : m < 20 ? "#b45309" : "#15803d");
const promedio = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

const estilosSelect = {
  control: (b, st) => ({ ...b, minHeight: 36, borderColor: st.isFocused ? "var(--primary)" : "var(--border-strong, #cbd5e1)", boxShadow: "none", fontSize: 13, borderRadius: 8 }),
  menuPortal: (b) => ({ ...b, zIndex: 12000 }),
  option: (b) => ({ ...b, fontSize: 13 }),
  multiValue: (b) => ({ ...b, borderRadius: 6 }),
};

/* Encabezado que ordena: el primer clic deja el mayor arriba, el segundo lo invierte. */
function ThOrden({ children, orden, desc, asc, onOrden, alinear = "right", titulo }) {
  const activo = orden === desc || orden === asc;
  const Icono = orden === desc ? ArrowDown : orden === asc ? ArrowUp : ArrowUpDown;
  return (
    <th style={{ textAlign: alinear }} aria-sort={orden === desc ? "descending" : orden === asc ? "ascending" : "none"}>
      <button
        type="button"
        className="th-orden"
        onClick={() => onOrden(orden === desc ? asc : desc)}
        title={titulo || (orden === desc ? "Ordenado de mayor a menor: clic para invertir" : "Ordenar de mayor a menor")}
        style={{ display: "inline-flex", alignItems: "center", gap: 4, background: "none", border: "none", padding: 0, margin: 0, cursor: "pointer", font: "inherit", fontWeight: "inherit", letterSpacing: "inherit", textTransform: "inherit", color: activo ? "var(--primary-dark, #1e9295)" : "inherit" }}
      >
        {children} <Icono size={12} style={{ opacity: activo ? 1 : 0.55, flexShrink: 0 }} />
      </button>
    </th>
  );
}

export default function MargenProductos({ productos = [], campanas = [], esAdmin = false, puedeEditarPrecios = false, onCrearCampana, onPreciosGuardados }) {
  const [q, setQ] = useState("");
  const [marcas, setMarcas] = useState([]);
  const [categorias, setCategorias] = useState([]);
  const [lista, setLista] = useState("1");
  const [enCampana, setEnCampana] = useState("todos");
  const [margenFiltro, setMargenFiltro] = useState("todos");
  // (2026-10-09) Rango de margen (%) con las campañas vigentes: desde / hasta.
  const [margenMin, setMargenMin] = useState("");
  const [margenMax, setMargenMax] = useState("");
  const [orden, setOrden] = useState("margen_asc");
  const [paginaDe, setPaginaDe] = useState({ clave: "", n: 1 });
  const [descuento, setDescuento] = useState("");
  const [simuladoDe, setSimuladoDe] = useState(null);

  const hoy = hoyEnChile();
  const conCosto2 = useMemo(() => productos.some((p) => "costo2" in p), [productos]);
  const opciones = useMemo(() => opcionesCatalogo(productos), [productos]);
  // Vigentes de la más nueva a la más antigua: manda la más nueva (igual que al cotizar).
  const vigentes = useMemo(
    () => (campanas || []).filter((c) => estadoCampanaMargen(c, hoy) === "vigente").sort((a, b) => String(b.created_at || "").localeCompare(String(a.created_at || ""))),
    [campanas, hoy],
  );

  const filas = useMemo(() => productos.map((p) => {
    const costo = costoDeLista(p, lista);
    const precioLista = precioListaDe(p, lista);
    const camp = precioCampanaMargen(p, lista, vigentes);
    const precioFinal = camp?.precio ?? precioLista;
    return {
      p,
      costo,
      precioLista,
      margenLista: costo > 0 && precioLista > 0 ? margenDePrecio(costo, precioLista) : null,
      campana: camp?.campana || null,
      precioFinal,
      margenFinal: costo > 0 && precioFinal > 0 ? margenDePrecio(costo, precioFinal) : null,
    };
  }), [productos, lista, vigentes]);

  const texto = sinTildes(q);
  const filtradas = useMemo(() => {
    const regla = { marcas, categorias, skus: [] };
    const out = filas.filter((f) => {
      if ((marcas.length || categorias.length) && !campanaAlcanza(f.p, regla)) return false;
      if (texto && !sinTildes(`${f.p.sku || ""} ${f.p.nombre || ""} ${f.p.marca || ""}`).includes(texto) && !calzaSkuMarca(f.p, texto)) return false;
      if (enCampana === "con" && !f.campana) return false;
      if (enCampana === "sin" && f.campana) return false;
      if (margenFiltro === "bajo20" && !(f.margenFinal != null && f.margenFinal < 20)) return false;
      if (margenFiltro === "bajo_costo" && !(f.margenFinal != null && f.margenFinal < 0)) return false;
      if (margenMin !== "" && !(f.margenFinal != null && f.margenFinal >= Number(margenMin))) return false;
      if (margenMax !== "" && !(f.margenFinal != null && f.margenFinal <= Number(margenMax))) return false;
      return true;
    });
    // Los que no tienen margen (sin costo o sin precio) van siempre al final.
    const sube = (campo) => (a, b) => (a[campo] ?? Infinity) - (b[campo] ?? Infinity);
    const baja = (campo) => (a, b) => (b[campo] ?? -Infinity) - (a[campo] ?? -Infinity);
    if (orden === "margen_asc") out.sort(sube("margenFinal"));
    else if (orden === "margen_desc") out.sort(baja("margenFinal"));
    else if (orden === "lista_asc") out.sort(sube("margenLista"));
    else if (orden === "lista_desc") out.sort(baja("margenLista"));
    else out.sort((a, b) => String(a.p.nombre || "").localeCompare(String(b.p.nombre || ""), "es") * (orden === "nombre_desc" ? -1 : 1));
    return out;
  }, [filas, marcas, categorias, texto, enCampana, margenFiltro, margenMin, margenMax, orden]);

  const kpis = useMemo(() => {
    const conMargen = filtradas.filter((f) => f.margenLista != null);
    const conFinal = filtradas.filter((f) => f.margenFinal != null);
    // (2026-10-09) Margen promedio al precio de Lista 2, sea cual sea la lista elegida.
    const margenesL2 = filtradas.map((f) => { const p2 = precioListaDe(f.p, "2"); const c2 = costoDeLista(f.p, "2"); return c2 > 0 && p2 > 0 ? margenDePrecio(c2, p2) : null; }).filter((m) => m != null);
    return {
      total: filtradas.length,
      conCosto: conMargen.length,
      margenLista: promedio(conMargen.map((f) => f.margenLista)),
      margenLista2: promedio(margenesL2),
      conLista2: margenesL2.length,
      margenFinal: promedio(conFinal.map((f) => f.margenFinal)),
      enCampana: filtradas.filter((f) => f.campana).length,
      bajo20: conFinal.filter((f) => f.margenFinal < 20).length,
      bajoCosto: conFinal.filter((f) => f.margenFinal < 0).length,
      sinCosto: filtradas.filter((f) => !(f.costo > 0)).length,
    };
  }, [filtradas]);

  // Al cambiar un filtro vuelve a la página 1 y se descarta la simulación anterior.
  const clave = JSON.stringify([texto, marcas, categorias, lista, enCampana, margenFiltro, margenMin, margenMax]);
  const pagina = paginaDe.clave === clave ? paginaDe.n : 1;
  const setPagina = (n) => setPaginaDe({ clave, n });
  const simulado = simuladoDe && simuladoDe.clave === clave ? simuladoDe.r : null;
  const setSimulado = (r) => setSimuladoDe(r ? { clave, r } : null);
  const paginas = Math.max(1, Math.ceil(filtradas.length / POR_PAGINA));
  const pag = Math.min(pagina, paginas);
  const visibles = filtradas.slice((pag - 1) * POR_PAGINA, pag * POR_PAGINA);
  const hayFiltros = q !== "" || marcas.length > 0 || categorias.length > 0 || enCampana !== "todos" || margenFiltro !== "todos" || margenMin !== "" || margenMax !== "";
  const limpiar = () => { setQ(""); setMarcas([]); setCategorias([]); setEnCampana("todos"); setMargenFiltro("todos"); setMargenMin(""); setMargenMax(""); };

  // ── Filas marcadas para editar precios (2026-12-03) ──
  const [marcados, setMarcados] = useState([]); // ids de producto, en el orden en que se marcaron
  const [editandoPrecios, setEditandoPrecios] = useState(false);
  const [avisoPrecios, setAvisoPrecios] = useState(null);
  const marcadosSet = useMemo(() => new Set(marcados), [marcados]);
  // Solo cuentan los que siguen en el catálogo cargado.
  const productosMarcados = useMemo(() => {
    const porId = new Map(productos.map((p) => [p.id, p]));
    return marcados.map((id) => porId.get(id)).filter(Boolean);
  }, [productos, marcados]);
  const alternarMarca = (id) => setMarcados((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : prev.length >= MAX_MARCADOS ? prev : [...prev, id]));
  const idsPagina = visibles.map((f) => f.p.id);
  const paginaMarcada = idsPagina.length > 0 && idsPagina.every((id) => marcadosSet.has(id));
  const alternarPagina = () => setMarcados((prev) => (paginaMarcada ? prev.filter((id) => !idsPagina.includes(id)) : [...prev, ...idsPagina.filter((id) => !prev.includes(id))].slice(0, MAX_MARCADOS)));
  const columnas = puedeEditarPrecios ? 8 : 7;

  // ── Descuento masivo ──
  const d = descuento === "" ? NaN : Number(String(descuento).replace(",", "."));
  const dValido = Number.isFinite(d) && d >= 0 && d < 95;
  // Solo marcas/categorías filtradas → la campaña se arma por marca/categoría (alcanza también a los productos nuevos).
  const porRegla = !texto && enCampana === "todos" && margenFiltro === "todos" && (marcas.length > 0 || categorias.length > 0);
  const conSku = filtradas.filter((f) => String(f.p.sku || "").trim());
  const alcanzables = porRegla ? filtradas : conSku;

  function simular() {
    if (!dValido) { setSimulado({ error: "Indica un descuento entre 0 y 94,99 %." }); return; }
    const res = alcanzables.filter((f) => f.precioLista > 0).map((f) => {
      const precio = precioConDescuento(f.precioLista, d);
      return { ...f, precioNuevo: precio, margenNuevo: f.costo > 0 && precio > 0 ? margenDePrecio(f.costo, precio) : null };
    });
    const conM = res.filter((x) => x.margenNuevo != null);
    setSimulado({
      d,
      n: res.length,
      sinPrecio: alcanzables.length - res.length,
      sinSku: porRegla ? 0 : filtradas.length - conSku.length,
      margenAntes: promedio(conM.map((x) => x.margenFinal ?? x.margenLista).filter((m) => m != null)),
      margenNuevo: promedio(conM.map((x) => x.margenNuevo)),
      bajo20: conM.filter((x) => x.margenNuevo >= 0 && x.margenNuevo < 20).length,
      bajoCosto: conM.filter((x) => x.margenNuevo < 0).length,
      demasiados: !porRegla && conSku.length > 2000,
    });
  }

  function crearCampana() {
    if (!dValido) { setSimulado({ error: "Indica un descuento entre 0 y 94,99 %." }); return; }
    const etiqueta = porRegla ? [...marcas, ...categorias].slice(0, 3).join(", ") : `${conSku.length} productos`;
    onCrearCampana?.({
      nombre: `Descuento ${String(d).replace(".", ",")} % · ${etiqueta}`.slice(0, 120),
      lista_precios: lista,
      margen_pct: String(d).replace(".", ","),
      marcas: porRegla ? marcas : [],
      categorias: porRegla ? categorias : [],
      skus: porRegla ? [] : conSku.map((f) => String(f.p.sku).trim().toUpperCase()).slice(0, 2000),
    });
  }

  const valores = (lista_, sel) => sel.map((v) => lista_.find((o) => sinTildes(o.value) === sinTildes(v)) || { value: v, label: v });

  return (
    <div className="margen-productos" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div className="stats-row stats-6" style={{ marginBottom: 0 }}>
        <div className="stat-card">
          <div className="stat-label">Productos</div>
          <div className="stat-value">{kpis.total.toLocaleString("es-CL")}</div>
          <div className="stat-sub">{kpis.conCosto.toLocaleString("es-CL")} con costo y precio en Lista {lista}</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Margen promedio · lista</div>
          <div className="stat-value" style={{ color: colorMargen(kpis.margenLista) }}>{pct(kpis.margenLista)}</div>
          <div className="stat-sub">al precio de Lista {lista}, sin campañas</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Margen promedio · Lista 2</div>
          <div className="stat-value" style={{ color: colorMargen(kpis.margenLista2) }}>{pct(kpis.margenLista2)}</div>
          <div className="stat-sub">{kpis.conLista2.toLocaleString("es-CL")} con costo y precio en Lista 2</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Margen promedio · hoy</div>
          <div className="stat-value" style={{ color: colorMargen(kpis.margenFinal) }}>{pct(kpis.margenFinal)}</div>
          <div className="stat-sub">con las campañas vigentes · {kpis.enCampana.toLocaleString("es-CL")} en campaña</div>
        </div>
        <div className="stat-card" style={{ cursor: "pointer" }} onClick={() => setMargenFiltro("bajo20")} title="Ver los que quedan bajo 20 %">
          <div className="stat-label">Bajo 20 %</div>
          <div className="stat-value" style={{ color: kpis.bajo20 ? "#b45309" : undefined }}>{kpis.bajo20.toLocaleString("es-CL")}</div>
          <div className="stat-sub">{kpis.bajoCosto ? `${kpis.bajoCosto.toLocaleString("es-CL")} bajo su costo · ` : ""}la cotización pide aprobación</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Sin costo</div>
          <div className="stat-value">{kpis.sinCosto.toLocaleString("es-CL")}</div>
          <div className="stat-sub">no entran al promedio</div>
        </div>
      </div>

      <div className="filter-bar" style={{ alignItems: "flex-end", marginBottom: 0 }}>
        <div className="filter-field" style={{ flex: "2 1 220px", minWidth: 0 }}>
          <label className="filter-label">Buscar</label>
          <span style={{ position: "relative", display: "block" }}>
            <Search size={14} style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", color: "var(--text-muted)" }} />
            <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="SKU, SKU Marca, nombre o marca…" style={{ width: "100%", paddingLeft: 30 }} />
          </span>
        </div>
        <div className="filter-field" style={{ flex: "2 1 220px", minWidth: 0 }}>
          <label className="filter-label">Marcas</label>
          <Select isMulti classNamePrefix="rs" value={valores(opciones.marcas, marcas)} onChange={(arr) => setMarcas((arr || []).map((o) => o.value))} options={opciones.marcas} placeholder="Todas" noOptionsMessage={() => "Sin coincidencias"} menuPortalTarget={typeof document !== "undefined" ? document.body : undefined} menuPosition="fixed" styles={estilosSelect} />
        </div>
        <div className="filter-field" style={{ flex: "2 1 220px", minWidth: 0 }}>
          <label className="filter-label">Categorías</label>
          <Select isMulti classNamePrefix="rs" value={valores(opciones.categorias, categorias)} onChange={(arr) => setCategorias((arr || []).map((o) => o.value))} options={opciones.categorias} placeholder="Todas" noOptionsMessage={() => "Sin coincidencias"} menuPortalTarget={typeof document !== "undefined" ? document.body : undefined} menuPosition="fixed" styles={estilosSelect} />
        </div>
        <div className="filter-field" style={{ flex: "1 1 120px", minWidth: 0 }}>
          <label className="filter-label">Lista</label>
          <DropdownSelect value={lista} onChange={setLista} minWidth={150} options={[{ value: "1", label: "Lista 1" }, { value: "2", label: "Lista 2" }, { value: "3", label: "Lista 3", detalle: "Licitación 9 a 24 meses" }]} />
        </div>
        <div className="filter-field" style={{ flex: "1 1 150px", minWidth: 0 }}>
          <label className="filter-label">Campaña</label>
          <DropdownSelect value={enCampana} onChange={setEnCampana} minWidth={190} options={[{ value: "todos", label: "Todos" }, { value: "con", label: "En campaña vigente" }, { value: "sin", label: "Sin campaña" }]} />
        </div>
        <div className="filter-field" style={{ flex: "1 1 150px", minWidth: 0 }}>
          <label className="filter-label">Margen</label>
          <DropdownSelect
            value={margenFiltro}
            onChange={setMargenFiltro}
            minWidth={200}
            options={[
              { value: "todos", label: "Todos" },
              { value: "bajo20", label: "Bajo 20 %", color: "#b45309" },
              { value: "bajo_costo", label: "Bajo su costo", color: "#b91c1c" },
              // (2026-10-16) Pedido de Ariel: sin «Sin costo» ni «Sin precio en Lista N» en este filtro.
            ]}
          />
        </div>
        <div className="filter-field" style={{ flex: "0 1 170px", minWidth: 0 }}>
          <label className="filter-label">Margen % desde / hasta</label>
          <div style={{ display: "flex", gap: 4 }}>
            <input className="input margen-desde" inputMode="decimal" value={margenMin} onChange={(e) => setMargenMin(e.target.value.replace(/[^\d.,-]/g, "").replace(",", "."))} placeholder="mín" style={{ width: "50%", minWidth: 0 }} title="Margen mínimo (%), con las campañas vigentes" />
            <input className="input margen-hasta" inputMode="decimal" value={margenMax} onChange={(e) => setMargenMax(e.target.value.replace(/[^\d.,-]/g, "").replace(",", "."))} placeholder="máx" style={{ width: "50%", minWidth: 0 }} title="Margen máximo (%)" />
          </div>
        </div>
        <BotonLimpiarFiltros hay={hayFiltros} onLimpiar={limpiar} />
      </div>

      {esAdmin && (
        <div className="surface descuento-masivo" style={{ padding: "12px 14px", display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={{ display: "flex", gap: 10, alignItems: "flex-end", flexWrap: "wrap" }}>
            <div className="filter-field" style={{ flex: "0 1 160px", minWidth: 120 }}>
              <label className="filter-label">Descuento masivo %</label>
              <input className="input" inputMode="decimal" value={descuento} onChange={(e) => { setDescuento(e.target.value.replace(/[^\d.,]/g, "")); setSimulado(null); }} placeholder="Ej: 10" title={`Descuento sobre el precio de Lista ${lista}`} />
            </div>
            <div style={{ fontSize: 12.5, color: "var(--text-muted)", flex: "1 1 260px", minWidth: 0, paddingBottom: 6 }}>
              {porRegla
                ? <>Se aplica a <b>{[...marcas, ...categorias].join(", ")}</b> en Lista {lista} ({filtradas.length.toLocaleString("es-CL")} productos hoy, y los que se agreguen).</>
                : <>Se aplica a los <b>{conSku.length.toLocaleString("es-CL")} productos filtrados con SKU</b> en Lista {lista}{filtradas.length - conSku.length > 0 ? ` (${(filtradas.length - conSku.length).toLocaleString("es-CL")} sin SKU quedan fuera)` : ""}.</>}
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button type="button" className="btn btn-secondary btn-sm" onClick={simular} disabled={!alcanzables.length}>
                <Sparkles size={13} /> Simular
              </button>
              <button type="button" className="btn btn-primary btn-sm" onClick={crearCampana} disabled={!alcanzables.length || !dValido || (!porRegla && conSku.length > 2000)} title="Abre la campaña ya armada para ponerle nombre y fechas">
                <Percent size={13} /> Crear campaña
              </button>
            </div>
          </div>
          {simulado?.error && <div style={{ fontSize: 12.5, color: "#b91c1c" }}>{simulado.error}</div>}
          {simulado && !simulado.error && (
            <div className="simulacion-masiva" style={{ fontSize: 12.5, lineHeight: 1.5, border: "1px solid var(--border)", borderRadius: 8, padding: "8px 10px", background: "var(--bg)" }}>
              Con {simulado.d.toLocaleString("es-CL")} % de descuento, <b>{simulado.n.toLocaleString("es-CL")} productos</b> pasan de un margen promedio de{" "}
              <b style={{ color: colorMargen(simulado.margenAntes) }}>{pct(simulado.margenAntes)}</b> a <b style={{ color: colorMargen(simulado.margenNuevo) }}>{pct(simulado.margenNuevo)}</b>.
              {simulado.bajoCosto > 0 && <span style={{ color: "#b91c1c", fontWeight: 600 }}> {simulado.bajoCosto.toLocaleString("es-CL")} quedarían bajo su costo.</span>}
              {simulado.bajo20 > 0 && <span style={{ color: "#b45309", fontWeight: 600 }}> {simulado.bajo20.toLocaleString("es-CL")} con menos de 20 % (la cotización pide aprobación).</span>}
              {simulado.sinPrecio > 0 && <span> {simulado.sinPrecio.toLocaleString("es-CL")} sin precio en Lista {lista} no cambian.</span>}
              {simulado.demasiados && <span style={{ color: "#b91c1c" }}> Son más de 2.000 SKUs: filtra solo por marca o categoría para armarla por regla.</span>}
              {" "}No se cambió nada: «Crear campaña» la deja lista para revisar y guardar.
            </div>
          )}
        </div>
      )}

      {editandoPrecios && productosMarcados.length > 0 && (
        <ModalEditarPreciosMargen
          productos={productosMarcados}
          onCerrar={() => setEditandoPrecios(false)}
          onGuardado={(r) => {
            setEditandoPrecios(false);
            setMarcados([]);
            setAvisoPrecios({
              tono: r.fallo || r.errores.length ? "aviso" : "ok",
              texto: `${r.guardados} producto${r.guardados === 1 ? "" : "s"} con precio nuevo${r.errores.length ? `; ${r.errores.length} con error (${r.errores.slice(0, 3).map((e) => `${e.sku || e.id}: ${e.mensaje}`).join(" · ")})` : ""}${r.fallo ? `. Luego falló: ${r.fallo}` : ""}. Se actualizaron en Bsale y quedaron en camino al Google Sheet.`,
            });
            onPreciosGuardados?.();
          }}
        />
      )}

      {puedeEditarPrecios && (marcados.length > 0 || avisoPrecios) && (
        <div className="barra-marcados-margen" role="status" style={{ display: "flex", gap: "8px 12px", alignItems: "center", flexWrap: "wrap", border: `1px solid ${marcados.length ? "var(--primary)" : avisoPrecios?.tono === "ok" ? "#bbf7d0" : "#fde68a"}`, background: marcados.length ? "var(--surface)" : avisoPrecios?.tono === "ok" ? "#f0fdf4" : "#fffbeb", borderRadius: 10, padding: "8px 12px", fontSize: 12.5 }}>
          {marcados.length > 0 ? (
            <>
              <span style={{ flex: "1 1 220px", minWidth: 0 }}>
                <b>{productosMarcados.length} producto{productosMarcados.length === 1 ? "" : "s"} seleccionado{productosMarcados.length === 1 ? "" : "s"}</b>
                <span style={{ color: "var(--text-muted)" }}> · la selección se mantiene al filtrar o cambiar de página{marcados.length >= MAX_MARCADOS ? ` · tope de ${MAX_MARCADOS} por vez` : ""}</span>
              </span>
              <button type="button" className="btn btn-primary btn-sm btn-editar-precios-marcados" onClick={() => { setAvisoPrecios(null); setEditandoPrecios(true); }} style={{ display: "inline-flex", alignItems: "center", gap: 6 }} title="Cambiar el precio de lista 1 y de lista 2 de los productos seleccionados">
                <Tags size={13} /> Editar precios
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setMarcados([])}>Desmarcar</button>
            </>
          ) : (
            <>
              <span style={{ flex: "1 1 260px", minWidth: 0, color: avisoPrecios.tono === "ok" ? "#14532d" : "#78350f", overflowWrap: "anywhere" }}>{avisoPrecios.texto}</span>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAvisoPrecios(null)}>Cerrar</button>
            </>
          )}
        </div>
      )}

      <div className="surface">
        <div className="table-scroll">
          <table className="data-table tabla-compacta tabla-texto tabla-margen-productos" style={{ width: "100%", minWidth: 860 }}>
            <thead>
              <tr>
                {puedeEditarPrecios && (
                  <th style={{ width: 30 }}>
                    <input type="checkbox" className="marca-margen-pagina" checked={paginaMarcada} onChange={alternarPagina} disabled={!idsPagina.length} title={paginaMarcada ? "Desmarcar los de esta página" : "Marcar los de esta página para editar sus precios"} aria-label="Marcar los productos de esta página" style={{ width: 15, height: 15, margin: 0, accentColor: "var(--primary)", cursor: "pointer", verticalAlign: "middle" }} />
                  </th>
                )}
                <th>SKU</th>
                <ThOrden orden={orden} desc="nombre" asc="nombre_desc" onOrden={setOrden} alinear="left" titulo={orden === "nombre" ? "Ordenado de la A a la Z: clic para invertir" : "Ordenar por nombre"}>Producto</ThOrden>
                <th style={{ textAlign: "right", whiteSpace: "nowrap" }} title={lista === "1" ? "Costo de la lista 1" : "Costo de las listas 2 y 3 (si el producto no tiene Costo 2, el Costo 1)"}>{conCosto2 ? (lista === "1" ? "Costo 1" : "Costo 2") : "Costo"}</th>
                <th style={{ textAlign: "right" }}>Lista {lista}</th>
                <ThOrden orden={orden} desc="lista_desc" asc="lista_asc" onOrden={setOrden}>Margen</ThOrden>
                <th>Campaña vigente</th>
                <ThOrden orden={orden} desc="margen_desc" asc="margen_asc" onOrden={setOrden}>Margen hoy</ThOrden>
              </tr>
            </thead>
            <tbody>
              {visibles.length === 0 ? (
                <tr><td colSpan={columnas} style={{ textAlign: "center", padding: 28, color: "var(--text-muted)" }}>{productos.length ? "Ningún producto calza con los filtros." : "Cargando el catálogo…"}</td></tr>
              ) : visibles.map((f) => (
                <tr key={f.p.id} style={{ background: marcadosSet.has(f.p.id) ? "var(--bg)" : undefined }}>
                  {puedeEditarPrecios && (
                    <td>
                      <input type="checkbox" className="marca-margen-fila" checked={marcadosSet.has(f.p.id)} onChange={() => alternarMarca(f.p.id)} disabled={!marcadosSet.has(f.p.id) && marcados.length >= MAX_MARCADOS} aria-label={`Seleccionar ${f.p.sku || f.p.nombre}`} style={{ width: 15, height: 15, margin: 0, accentColor: "var(--primary)", cursor: "pointer", verticalAlign: "middle" }} />
                    </td>
                  )}
                  <td style={{ whiteSpace: "nowrap", fontFamily: "ui-monospace, monospace", fontSize: 12 }}>{f.p.sku || <span style={{ color: "var(--text-muted)" }}>sin SKU</span>}<SkuMarcaCalce producto={f.p} texto={q} /></td>
                  <td>
                    <div style={{ fontWeight: 600 }}>{f.p.nombre}</div>
                    <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>{[f.p.marca, f.p.categoria].filter(Boolean).join(" · ") || "—"}</div>
                  </td>
                  <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>{pesos(f.costo)}</td>
                  <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>{pesos(f.precioLista)}</td>
                  <td style={{ textAlign: "right", whiteSpace: "nowrap", fontWeight: 600, color: colorMargen(f.margenLista) }}>{pct(f.margenLista)}</td>
                  <td style={{ fontSize: 12 }}>
                    {f.campana
                      ? <><b>{pesos(f.precioFinal)}</b> <span style={{ color: "var(--text-muted)" }}>· −{Number(f.campana.margen_pct).toLocaleString("es-CL")} % · {f.campana.nombre}</span></>
                      : <span style={{ color: "var(--text-muted)" }}>—</span>}
                  </td>
                  <td style={{ textAlign: "right", whiteSpace: "nowrap", fontWeight: 700, color: colorMargen(f.margenFinal) }}>{pct(f.margenFinal)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "8px 12px", flexWrap: "wrap", gap: 8 }}>
          <span style={{ fontSize: 12, color: "var(--text-muted)" }}>
            {filtradas.length ? `Mostrando ${(pag - 1) * POR_PAGINA + 1}–${Math.min(pag * POR_PAGINA, filtradas.length)} de ${filtradas.length.toLocaleString("es-CL")} productos` : ""}
          </span>
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <DropdownSelect value={orden === "nombre_desc" ? "nombre" : orden} onChange={setOrden} minWidth={230} style={{ width: 230 }} options={ORDENES} />
            {paginas > 1 && (
              <>
                <button type="button" className="btn btn-secondary btn-sm" disabled={pag <= 1} onClick={() => setPagina(pag - 1)}>← Anterior</button>
                <span style={{ fontSize: 12.5, fontWeight: 700 }}>{pag} / {paginas}</span>
                <button type="button" className="btn btn-secondary btn-sm" disabled={pag >= paginas} onClick={() => setPagina(pag + 1)}>Siguiente →</button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
