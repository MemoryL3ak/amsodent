import { useCallback, useEffect, useMemo, useState } from "react";
import Select from "react-select";
import { api } from "../lib/api";
import useAuth from "../hooks/useAuth";
import Toast from "../components/Toast";
import ConfirmModal from "../components/ConfirmModal";
import DateFilter from "../components/DateFilter";
import DropdownSelect from "../components/ui/DropdownSelect";
import MargenProductos from "../components/MargenProductos";
import { useStickyState } from "../lib/useStickyState";
import { costoDeLista } from "../lib/listas";
import {
  campanaAlcanza,
  normSku,
  estadoCampanaMargen,
  hoyEnChile,
  margenDePrecio,
  precioConDescuento,
  precioListaDe,
  opcionesCatalogo,
  CANALES_CAMPANA,
  canalCampana,
  rigeEnPlataforma,
  rigeEnPortal,
  precioPortalDe,
  MODOS_STOCK,
  modoStockDe,
  campanaAplicaConStock,
} from "../lib/campanasMargen";
import SkuMarcaCalce from "../components/SkuMarcaCalce";
import { calzaSkuMarca } from "../lib/skuProducto";
import { AlertTriangle, ChevronLeft, ChevronRight, ListChecks, Megaphone, Pause, Pencil, Play, Plus, Search, Trash2, X } from "lucide-react";

/* ── Campañas de margen por marca y categoría (2026-10-01) ─────────────────
   Las campañas de siempre fijan un precio producto por producto. Acá se define
   una REGLA: "a los productos de estas marcas y/o categorías, en esta lista,
   véndelos con este margen, entre estas fechas". Mientras está vigente, ese
   precio reemplaza al de lista al cotizar; al terminar vuelve solo el de lista.
   No se reescribe el catálogo. El cálculo vive en src/lib/campanasMargen.js.
   (2026-10-07) Pestaña «Productos y margen»: el catálogo filtrado con su
   margen promedio y el descuento masivo (components/MargenProductos.jsx).
   (2026-11-05) Es el ÚNICO módulo de campañas (pedido de Ariel): el módulo
   «Campañas» de precio fijo por SKU y el de «Ofertas del Portal» se
   eliminaron. Cada campaña tiene un CANAL (plataforma, portal del cliente o
   ambos) y puede llevar un CUPO de unidades: al venderse todas (cotizaciones
   adjudicadas) la campaña queda «Agotada» y deja de aplicar antes de su
   fecha de término. */

const LISTAS = [
  { value: "1", label: "Lista 1" },
  { value: "2", label: "Lista 2" },
  { value: "3", label: "Lista 3", detalle: "Licitación 9 a 24 meses" },
];

const ESTADOS = {
  vigente: { texto: "Vigente", color: "#15803d", bg: "#dcfce7", borde: "#bbf7d0" },
  programada: { texto: "Programada", color: "#1d4ed8", bg: "#dbeafe", borde: "#bfdbfe" },
  terminada: { texto: "Terminada", color: "#64748b", bg: "#f1f5f9", borde: "#e2e8f0" },
  pausada: { texto: "Pausada", color: "#92400e", bg: "#fef3c7", borde: "#fde68a" },
  agotada: { texto: "Agotada", color: "#b91c1c", bg: "#fee2e2", borde: "#fecaca" },
};
const CANAL_CHIP = {
  plataforma: { texto: "Plataforma", color: "#0f766e", bg: "#ccfbf1" },
  portal: { texto: "Portal del cliente", color: "#0369a1", bg: "#e0f2fe" },
  ambos: { texto: "Plataforma y portal", color: "#6d28d9", bg: "#ede9fe" },
};

const norm = (v) =>
  String(v ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();
const pesos = (n) => `$${Math.round(Number(n || 0)).toLocaleString("es-CL")}`;
const fechaCorta = (d) => {
  const m = String(d || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : "—";
};


/* Qué le hace una regla al catálogo: a cuántos productos alcanza y con qué
   margen quedan tras el descuento (2026-10-07: el % es un descuento sobre el
   precio de lista).
   (2026-12-10) Pedido de Ariel: «al crear una nueva campaña de margen, se debe
   desplegar los SKUs correspondientes a la selección». La lista sale aunque
   todavía no se indique el descuento (sin precio de campaña), y cada fila
   trae su stock: con «hasta agotar stock» el producto sin stock no recibe el
   descuento (`aplica` = false) hasta que llegue. */
function simular(productos, regla) {
  const filas = [];
  const d = Number(regla.margen_pct);
  const conDescuento = Number.isFinite(d) && d >= 0 && d < 95;
  for (const p of productos) {
    if (!campanaAlcanza(p, regla)) continue;
    // (2026-11-05) Una campaña solo del portal descuenta sobre el precio del
    // cliente del portal (lista 2 y, si no tiene, lista 1), no sobre una lista elegida.
    const lista = regla.canal === "portal" ? precioPortalDe(p) : precioListaDe(p, regla.lista_precios);
    if (!(lista > 0)) continue; // sin precio de lista no entra (el descuento sale de él)
    const campana = conDescuento ? precioConDescuento(lista, d) : null;
    if (conDescuento && !(campana > 0)) continue;
    // (2026-12-22) El costo es el de esa misma lista: Costo 1 para la lista 1, Costo 2 para la 2 y la 3.
    const costo = costoDeLista(p, regla.canal === "portal" ? (Number(p.lista2) > 0 ? 2 : 1) : regla.lista_precios);
    const margenQueda = campana && costo > 0 ? margenDePrecio(costo, campana) : null;
    const stock = p && "stock" in p ? Number(p.stock) || 0 : null;
    filas.push({ p, costo, lista, campana, dif: campana ? ((campana - lista) / lista) * 100 : null, margenQueda, stock, aplica: campanaAplicaConStock(p, regla) });
  }
  const bajoCosto = filas.filter((f) => f.margenQueda !== null && f.margenQueda < 0).length;
  const bajo20 = filas.filter((f) => f.margenQueda !== null && f.margenQueda >= 0 && f.margenQueda < 20).length;
  return { filas, total: filas.length, aplican: filas.filter((f) => f.aplica).length, bajoCosto, bajo20, sinCosto: filas.filter((f) => f.margenQueda === null).length };
}

// (2026-12-10) Cómo se ve el modo de stock en el listado de campañas.
const STOCK_CHIP = {
  hasta_agotar_stock: "Hasta agotar stock",
  limite_fijo: "Aunque no haya stock, con tope",
  vender_sin_stock: "Aunque no haya stock",
};
const POR_PAGINA = 50;

// Dos vigencias se cruzan si ninguna termina antes de que empiece la otra.
const seCruzan = (a, b) => !(String(a.hasta) < String(b.desde) || String(b.hasta) < String(a.desde));

const estilosSelect = {
  control: (b, st) => ({
    ...b,
    minHeight: 36,
    borderColor: st.isFocused ? "var(--primary)" : "var(--border-strong, #cbd5e1)",
    boxShadow: "none",
    fontSize: 13,
    borderRadius: 8,
  }),
  menuPortal: (b) => ({ ...b, zIndex: 12000 }),
  option: (b) => ({ ...b, fontSize: 13 }),
  multiValue: (b) => ({ ...b, borderRadius: 6 }),
};

export default function CampanasMargen() {
  const { rol, puede } = useAuth();
  const rolNorm = String(rol || "").trim().toLowerCase();
  const esAdmin = rolNorm === "admin" || rolNorm === "administrador";

  const [campanas, setCampanas] = useState(null);
  const [productos, setProductos] = useState([]);
  const [toast, setToast] = useState(null);
  const [form, setForm] = useState(null); // regla en edición (o nueva)
  const [aEliminar, setAEliminar] = useState(null);
  const [pestana, setPestana] = useStickyState("campanasMargen.pestana", "campanas");
  const hoy = hoyEnChile();

  // `recarga` se incrementa para volver a pedir la lista tras guardar.
  const [recarga, setRecarga] = useState(0);
  // (2026-12-03) El catálogo se vuelve a pedir tras editar precios desde «Productos y margen».
  const [recargaProductos, setRecargaProductos] = useState(0);
  const cargar = useCallback(() => setRecarga((n) => n + 1), []);

  useEffect(() => {
    let vivo = true;
    api.get("/campanas-margen")
      .then((r) => { if (vivo) setCampanas(Array.isArray(r) ? r : []); })
      .catch((e) => {
        console.error(e);
        if (!vivo) return;
        setCampanas([]);
        setToast({ type: "error", message: e?.message || "No se pudieron cargar las campañas." });
      });
    return () => { vivo = false; };
  }, [recarga]);

  useEffect(() => {
    let vivo = true;
    // El catálogo alimenta las listas de marcas/categorías y el simulador.
    api.get("/productos/list")
      // (2026-10-16) Solo productos con SKU: sin SKU no entran a las campañas de margen.
      .then((r) => { if (vivo) setProductos((Array.isArray(r) ? r : []).filter((p) => (p?.estado || "") !== "Inactivo" && String(p?.sku || "").trim())); })
      .catch(() => { if (vivo) setProductos([]); });
    return () => { vivo = false; };
  }, [recargaProductos]);

  const lista = useMemo(() => campanas || [], [campanas]);

  // Por campaña: a cuántos productos alcanza hoy.
  const alcance = useMemo(() => {
    const m = {};
    // (2026-12-10) Con «hasta agotar stock» solo cuentan los que tienen stock.
    for (const c of lista) m[c.id] = simular(productos, c).aplican;
    return m;
  }, [lista, productos]);

  const vigentes = useMemo(() => lista.filter((c) => estadoCampanaMargen(c, hoy) === "vigente"), [lista, hoy]);
  const programadas = lista.filter((c) => estadoCampanaMargen(c, hoy) === "programada");
  const productosEnCampana = useMemo(() => {
    if (!vigentes.length) return 0;
    return productos.reduce((acc, p) => acc + (vigentes.some((c) => campanaAlcanza(p, c) && campanaAplicaConStock(p, c)) ? 1 : 0), 0);
  }, [productos, vigentes]);

  function nueva(prellenado = {}) {
    setForm({
      id: null, nombre: "", descripcion: "", lista_precios: "1", margen_pct: "",
      marcas: [], categorias: [], skus: [], skus_excluidos: [], desde: hoy, hasta: "", activa: true,
      canal: "plataforma", limite_unidades: "",
      // (2026-12-10) Una campaña nueva parte «hasta agotar stock»: ofertar sin
      // stock se activa con la casilla «Ofertar aunque no haya stock».
      modo_stock: "hasta_agotar_stock",
      ...prellenado,
    });
  }
  function editar(c) {
    setForm({
      id: c.id,
      nombre: c.nombre || "",
      descripcion: c.descripcion || "",
      lista_precios: String(c.lista_precios || 1),
      margen_pct: String(c.margen_pct ?? ""),
      marcas: Array.isArray(c.marcas) ? c.marcas : [],
      categorias: Array.isArray(c.categorias) ? c.categorias : [],
      skus: Array.isArray(c.skus) ? c.skus : [],
      skus_excluidos: Array.isArray(c.skus_excluidos) ? c.skus_excluidos : [],
      desde: String(c.desde || "").slice(0, 10),
      hasta: String(c.hasta || "").slice(0, 10),
      activa: c.activa !== false,
      canal: canalCampana(c),
      limite_unidades: c.limite_unidades ? String(c.limite_unidades) : "",
      modo_stock: modoStockDe(c),
      // Para mostrar en el formulario cuánto lleva vendido.
      unidades_vendidas: Number(c.unidades_vendidas) || 0,
      skus_agotados: Array.isArray(c.skus_agotados) ? c.skus_agotados : [],
    });
  }

  async function alternar(c) {
    try {
      await api.put(`/campanas-margen/${c.id}/activa`, { activa: c.activa === false });
      cargar();
      setToast({ type: "success", message: c.activa === false ? "Campaña reanudada." : "Campaña pausada: vuelve a regir el precio de lista." });
    } catch (e) {
      setToast({ type: "error", message: e?.message || "No se pudo cambiar la campaña." });
    }
  }

  async function eliminar() {
    const c = aEliminar;
    setAEliminar(null);
    if (!c) return;
    try {
      await api.delete(`/campanas-margen/${c.id}`);
      cargar();
      setToast({ type: "success", message: "Campaña eliminada." });
    } catch (e) {
      setToast({ type: "error", message: e?.message || "No se pudo eliminar la campaña." });
    }
  }

  return (
    <div className="page">
      {toast && <Toast type={toast.type} message={toast.message} onClose={() => setToast(null)} />}

      <ConfirmModal
        open={aEliminar !== null}
        title="¿Eliminar esta campaña?"
        message={`«${aEliminar?.nombre || ""}» dejará de aplicarse y vuelve a regir el precio de lista. Las cotizaciones ya hechas no cambian.`}
        confirmText="Eliminar"
        confirmTone="danger"
        onConfirm={eliminar}
        onCancel={() => setAEliminar(null)}
      />

      <div className="page-header">
        <div>
          <h1 className="page-title">Campañas de margen</h1>
          <p className="page-subtitle">
            Un descuento sobre el precio de lista para marcas o categorías completas, o para una lista de SKUs, por un período y, si quieres, con un cupo de unidades. Aplica al cotizar en la plataforma, en el portal del cliente o en ambos. Al terminar (por fecha o por cupo), vuelve solo el precio de lista.
          </p>
        </div>
        {esAdmin && (
          <div className="page-actions">
            <button type="button" className="btn btn-primary" onClick={() => nueva()}>
              <Plus size={15} /> Nueva campaña
            </button>
          </div>
        )}
      </div>

      <div className="pagos-tabs" role="tablist" aria-label="Vista de Campañas de margen">
        {[
          { value: "campanas", label: "Campañas", Icono: Megaphone },
          { value: "productos", label: "Productos y margen", Icono: ListChecks },
        ].map((p) => (
          <button key={p.value} type="button" role="tab" aria-selected={pestana === p.value} className={pestana === p.value ? "activo" : ""} onClick={() => setPestana(p.value)}>
            <p.Icono size={15} />
            {p.label}
          </button>
        ))}
      </div>

      {pestana === "productos" ? (
        <MargenProductos productos={productos} campanas={lista} esAdmin={esAdmin} puedeEditarPrecios={esAdmin || puede("actualizar_precios")} onPreciosGuardados={() => setRecargaProductos((n) => n + 1)} onCrearCampana={(prellenado) => nueva(prellenado)} />
      ) : (
      <>
      <div className="stats-row stats-3">
        <div className="stat-card">
          <div className="stat-label">Vigentes hoy</div>
          <div className="stat-value">{campanas === null ? "…" : vigentes.length}</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Programadas</div>
          <div className="stat-value">{campanas === null ? "…" : programadas.length}</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Productos con precio de campaña hoy</div>
          <div className="stat-value">{campanas === null ? "…" : productosEnCampana.toLocaleString("es-CL")}</div>
        </div>
      </div>

      <div className="table-wrap">
        <table className="data-table" style={{ minWidth: 860 }}>
          <thead>
            <tr>
              <th>Campaña</th>
              <th>Lista</th>
              <th>Alcance</th>
              <th>Descuento</th>
              <th>Vigencia</th>
              <th>Estado</th>
              <th>Productos</th>
              {esAdmin && <th style={{ textAlign: "right" }}>Acciones</th>}
            </tr>
          </thead>
          <tbody>
            {campanas === null && (
              <tr><td colSpan={esAdmin ? 8 : 7} style={{ textAlign: "center", padding: "50px 0", color: "var(--text-muted)" }}>Cargando…</td></tr>
            )}
            {campanas !== null && lista.length === 0 && (
              <tr>
                <td colSpan={esAdmin ? 8 : 7} style={{ textAlign: "center", padding: "50px 16px", color: "var(--text-muted)" }}>
                  Todavía no hay campañas de margen.{esAdmin ? " Crea la primera con «Nueva campaña»." : ""}
                </td>
              </tr>
            )}
            {lista.map((c) => {
              const est = ESTADOS[estadoCampanaMargen(c, hoy)];
              const marcas = Array.isArray(c.marcas) ? c.marcas : [];
              const cats = Array.isArray(c.categorias) ? c.categorias : [];
              const skus = Array.isArray(c.skus) ? c.skus : [];
              const excluidos = Array.isArray(c.skus_excluidos) ? c.skus_excluidos : [];
              const canal = CANAL_CHIP[canalCampana(c)];
              const cupo = Number(c.limite_unidades) > 0 ? Number(c.limite_unidades) : null;
              const vendidas = Number(c.unidades_vendidas) || 0;
              return (
                <tr key={c.id}>
                  <td style={{ maxWidth: 260 }}>
                    <div style={{ fontWeight: 600 }}>{c.nombre}</div>
                    {c.descripcion && <div style={{ fontSize: 12, color: "var(--text-muted)" }}>{c.descripcion}</div>}
                    <span className="chip-canal" style={{ display: "inline-block", marginTop: 4, fontSize: 10.5, fontWeight: 700, color: canal.color, background: canal.bg, borderRadius: 999, padding: "1px 8px", whiteSpace: "nowrap" }}>
                      {canal.texto}
                    </span>
                  </td>
                  <td style={{ whiteSpace: "nowrap" }}>
                    {rigeEnPlataforma(c) ? `Lista ${c.lista_precios}` : "Precio portal"}
                    {canalCampana(c) === "ambos" && <div style={{ fontSize: 11, color: "var(--text-muted)" }}>y precio portal</div>}
                  </td>
                  <td style={{ maxWidth: 280, fontSize: 12.5 }}>
                    {marcas.length === 0 && cats.length === 0 && skus.length === 0 && <span style={{ color: "#b45309", fontWeight: 600 }}>Todo el catálogo</span>}
                    {skus.length > 0 && (
                      <div title={skus.join(", ")}>
                        <span style={{ color: "var(--text-muted)" }}>SKUs:</span> {skus.slice(0, 3).join(", ")}{skus.length > 3 ? ` +${skus.length - 3}` : ""}
                      </div>
                    )}
                    {excluidos.length > 0 && (
                      <div title={excluidos.join(", ")} style={{ color: "#b45309" }}>
                        <span style={{ color: "var(--text-muted)" }}>Desmarcados:</span> {excluidos.length.toLocaleString("es-CL")} producto{excluidos.length === 1 ? "" : "s"}
                      </div>
                    )}
                    {marcas.length > 0 && (
                      <div title={marcas.join(", ")}>
                        <span style={{ color: "var(--text-muted)" }}>Marcas:</span> {marcas.slice(0, 3).join(", ")}{marcas.length > 3 ? ` +${marcas.length - 3}` : ""}
                      </div>
                    )}
                    {cats.length > 0 && (
                      <div title={cats.join(", ")}>
                        <span style={{ color: "var(--text-muted)" }}>Categorías:</span> {cats.slice(0, 3).join(", ")}{cats.length > 3 ? ` +${cats.length - 3}` : ""}
                      </div>
                    )}
                  </td>
                  <td style={{ whiteSpace: "nowrap", fontWeight: 700 }}>{Number(c.margen_pct).toLocaleString("es-CL")} %</td>
                  <td style={{ whiteSpace: "nowrap" }}>{fechaCorta(c.desde)} → {fechaCorta(c.hasta)}</td>
                  <td style={{ maxWidth: 170, whiteSpace: "normal" }}>
                    <span style={{ fontSize: 11, fontWeight: 700, color: est.color, background: est.bg, border: `1px solid ${est.borde}`, borderRadius: 999, padding: "2px 9px", whiteSpace: "nowrap" }}>
                      {est.texto}
                    </span>
                    {/* (2026-12-10) Qué hace con los productos sin stock. */}
                    <div className="campana-modo-stock" style={{ marginTop: 4, fontSize: 11, color: modoStockDe(c) === "hasta_agotar_stock" ? "#0f766e" : "var(--text-muted)", lineHeight: 1.3 }} title={MODOS_STOCK.find((m) => m.value === modoStockDe(c))?.detalle}>
                      {STOCK_CHIP[modoStockDe(c)]}
                    </div>
                    {/* (2026-11-05) Unidades vendidas. (2026-12-08) El cupo es POR PRODUCTO. */}
                    {(cupo !== null || vendidas > 0) && (
                      <div className="cupo-campana" style={{ marginTop: 5, minWidth: 96 }} title={cupo !== null ? `Cupo de ${cupo.toLocaleString("es-CL")} unidades por producto. ${vendidas.toLocaleString("es-CL")} unidades vendidas en total (cotizaciones adjudicadas con esta campaña).${(c.skus_agotados || []).length ? ` Con el cupo completo: ${c.skus_agotados.join(", ")}.` : ""}` : "Unidades vendidas con esta campaña (cotizaciones adjudicadas). Sin cupo: no se agota."}>
                        <div style={{ fontSize: 11, color: "var(--text-muted)", whiteSpace: "nowrap" }}>
                          {vendidas.toLocaleString("es-CL", { maximumFractionDigits: 1 })} u. vendidas
                        </div>
                        {cupo !== null && (
                          <div style={{ fontSize: 11, color: (c.skus_agotados || []).length ? "#b45309" : "var(--text-muted)", whiteSpace: "nowrap" }}>
                            máx. {cupo.toLocaleString("es-CL")} por producto{(c.skus_agotados || []).length ? ` · ${c.skus_agotados.length} completo${c.skus_agotados.length === 1 ? "" : "s"}` : ""}
                          </div>
                        )}
                      </div>
                    )}
                  </td>
                  <td>{(alcance[c.id] ?? 0).toLocaleString("es-CL")}</td>
                  {esAdmin && (
                    <td style={{ textAlign: "right" }}>
                      <div style={{ display: "flex", gap: 6, justifyContent: "flex-end", flexWrap: "wrap" }}>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => editar(c)} style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                          <Pencil size={12} /> Editar
                        </button>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => alternar(c)} style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                          {c.activa === false ? <><Play size={12} /> Reanudar</> : <><Pause size={12} /> Pausar</>}
                        </button>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAEliminar(c)} style={{ color: "#dc2626", display: "inline-flex", alignItems: "center" }} title="Eliminar">
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <p style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 10, lineHeight: 1.5 }}>
        El precio de campaña se calcula al cotizar: precio de lista menos el descuento de la campaña. Si dos campañas alcanzan al mismo producto en la misma
        lista, en la plataforma manda la más nueva; en el portal del cliente, la de mayor descuento (sobre el precio del cliente del portal). Con «Número fijo
        límite», cada producto deja de tener el descuento cuando las cotizaciones adjudicadas con la campaña completan su tope de unidades. Con «Hasta agotar
        stock», un producto sin stock vuelve a su precio de lista hasta que llegue stock.
      </p>
      </>
      )}

      {form && (
        <ModalCampana
          inicial={form}
          productos={productos}
          otras={lista.filter((c) => c.id !== form.id)}
          onCerrar={() => setForm(null)}
          onGuardada={(mensaje) => {
            setForm(null);
            cargar();
            setToast({ type: "success", message: mensaje });
          }}
        />
      )}
    </div>
  );
}

function ModalCampana({ inicial, productos, otras, onCerrar, onGuardada }) {
  const [f, setF] = useState(inicial);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  const set = (k) => (v) => setF((prev) => ({ ...prev, [k]: v }));

  // Marcas y categorías del catálogo, con cuántos productos tiene cada una.
  // Se agrupan sin tildes ni mayúsculas (la misma marca está escrita de varias
  // formas) y se muestra la escritura más usada.
  const opcionesTodas = useMemo(() => opcionesCatalogo(productos), [productos]);
  /* (2026-12-08) Pedido de Ariel: «al seleccionar una marca, las categorías a
     desplegar deben ser según la marca seleccionada». Con marcas elegidas, las
     categorías (y su conteo) salen solo de los productos de esas marcas; las
     categorías ya elegidas siguen visibles aunque no calcen. */
  const opciones = useMemo(() => {
    const marcasSel = new Set((f.marcas || []).map(norm));
    if (!marcasSel.size) return opcionesTodas;
    const deMarcas = opcionesCatalogo(productos.filter((p) => marcasSel.has(norm(p?.marca)))).categorias;
    const ya = new Set(deMarcas.map((o) => norm(o.value)));
    const elegidasFuera = (f.categorias || []).filter((c) => !ya.has(norm(c))).map((c) => ({ value: c, label: `${c} (0 de estas marcas)`, n: 0 }));
    return { marcas: opcionesTodas.marcas, categorias: [...deMarcas, ...elegidasFuera] };
  }, [opcionesTodas, productos, f.marcas, f.categorias]);

  const seleccion = (lista, valores) =>
    valores.map((v) => lista.find((o) => norm(o.value) === norm(v)) || { value: v, label: v });

  const margen = f.margen_pct === "" ? NaN : Number(String(f.margen_pct).replace(",", "."));
  const margenValido = Number.isFinite(margen) && margen >= 0 && margen < 95;
  // (2026-12-10) Stock de la oferta: hasta agotar stock / número fijo límite / vender aunque no tenga stock.
  const modoStock = modoStockDe(f);
  const ofertaSinStock = modoStock !== "hasta_agotar_stock";
  /* (2026-12-10) La lista de productos de la selección sale siempre, también
     antes de indicar el descuento (entonces sin precio de campaña). */
  const sim = useMemo(
    () => simular(productos, { marcas: f.marcas, categorias: f.categorias, skus: f.skus, lista_precios: f.lista_precios, margen_pct: margenValido ? margen : NaN, canal: f.canal, modo_stock: modoStock }),
    [productos, f.marcas, f.categorias, f.skus, f.lista_precios, margen, margenValido, f.canal, modoStock],
  );
  // (2026-11-05) Canal y cupo.
  const soloPortal = f.canal === "portal";
  const nombreLista = soloPortal ? "precio del portal" : `Lista ${f.lista_precios}`;
  const limiteTexto = String(f.limite_unidades ?? "").trim();
  // (2026-12-10) El cupo por producto es el «Número fijo límite»: en los otros modos no rige.
  const limite = modoStock !== "limite_fijo" || limiteTexto === "" ? null : Number(limiteTexto);
  const limiteValido = modoStock === "limite_fijo" ? limite !== null && Number.isInteger(limite) && limite >= 1 : true;
  // La casilla y las tres opciones van juntas: marcarla elige un modo que ofrece sin stock.
  function cambiarOfertaSinStock(si) {
    if (!si) set("modo_stock")("hasta_agotar_stock");
    else set("modo_stock")(limiteTexto ? "limite_fijo" : "vender_sin_stock");
  }

  /* SKUs: se pegan tal cual vienen de un Excel o un correo (separados por
     coma, punto y coma, espacio o salto de línea). Se avisa cuáles no están en
     el catálogo activo y cuáles no tienen precio en la lista elegida (no
     entran: el descuento sale del precio de lista). */
  const [skusTexto, setSkusTexto] = useState((f.skus || []).join(", "));
  const skusInfo = useMemo(() => {
    const porSku = new Map(productos.map((p) => [normSku(p.sku), p]));
    const lista = Array.isArray(f.skus) ? f.skus : [];
    const noEstan = lista.filter((s) => !porSku.has(normSku(s)));
    const precioBase = (p) => (f.canal === "portal" ? precioPortalDe(p) : precioListaDe(p, f.lista_precios));
    const sinCosto = lista.filter((s) => porSku.has(normSku(s)) && !(precioBase(porSku.get(normSku(s))) > 0));
    return { total: lista.length, noEstan, sinCosto };
  }, [productos, f.skus, f.lista_precios, f.canal]);
  function aplicarSkus(texto) {
    setSkusTexto(texto);
    const lista = [...new Set(texto.split(/[\s,;]+/).map((x) => normSku(x)).filter(Boolean))];
    set("skus")(lista);
  }
  // (2026-10-09) Todos los productos alcanzados, del menor margen al mayor
  // (antes solo 6: "al crear campaña solo figuran algunos").
  const ejemplos = useMemo(
    () => (sim ? [...sim.filas].sort((a, b) => (a.margenQueda ?? 999) - (b.margenQueda ?? 999)) : []),
    [sim],
  );
  /* (2026-10-14) Pedido de Ariel: todos marcados y se pueden desmarcar. Lo
     desmarcado queda en skus_excluidos (solo productos con SKU: sin SKU no hay
     cómo apuntarlos). Las cuentas del resumen son sobre los marcados. */
  const excluidos = useMemo(() => new Set((f.skus_excluidos || []).map((s) => normSku(s))), [f.skus_excluidos]);
  const estaMarcado = (p) => !(p?.sku && excluidos.has(normSku(p.sku)));
  const marcar = (p, si) => {
    if (!p?.sku) return;
    const sku = normSku(p.sku);
    set("skus_excluidos")(si ? (f.skus_excluidos || []).filter((s) => normSku(s) !== sku) : [...new Set([...(f.skus_excluidos || []), sku])]);
  };
  const marcarTodos = (si) => set("skus_excluidos")(si ? [] : ejemplos.map((r) => r.p?.sku).filter(Boolean).map(normSku));
  const marcados = useMemo(() => ejemplos.filter((r) => !(r.p?.sku && excluidos.has(normSku(r.p.sku)))), [ejemplos, excluidos]);
  const resumenMarcados = useMemo(() => ({
    total: marcados.length,
    bajoCosto: marcados.filter((r) => r.margenQueda !== null && r.margenQueda < 0).length,
    bajo20: marcados.filter((r) => r.margenQueda !== null && r.margenQueda >= 0 && r.margenQueda < 20).length,
    // (2026-12-10) Stock de los marcados.
    conStock: marcados.filter((r) => r.stock !== null && r.stock > 0).length,
    sinStock: marcados.filter((r) => r.stock !== null && !(r.stock > 0)).length,
    sinDato: marcados.filter((r) => r.stock === null).length,
  }), [marcados]);

  /* (2026-12-10) La lista de la selección se puede revisar antes de guardar:
     buscador por SKU o nombre, filtro por stock y páginas de 50 (una campaña
     de todo el catálogo son miles de filas). */
  const [buscar, setBuscar] = useState("");
  const [filtroStock, setFiltroStock] = useState("todos");
  const [pagina, setPagina] = useState(0);
  const visibles = useMemo(() => {
    const q = norm(buscar);
    return ejemplos.filter((r) => {
      if (filtroStock === "con" && !(r.stock > 0)) return false;
      if (filtroStock === "sin" && (r.stock === null || r.stock > 0)) return false;
      if (filtroStock === "desmarcados" && estaMarcado(r.p)) return false;
      if (!q) return true;
      return norm(r.p?.sku).includes(q) || calzaSkuMarca(r.p, q) || norm(r.p?.nombre).includes(q) || norm(r.p?.marca).includes(q);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ejemplos, buscar, filtroStock, excluidos]);
  const paginas = Math.max(1, Math.ceil(visibles.length / POR_PAGINA));
  const paginaActual = Math.min(pagina, paginas - 1);
  const filasPagina = visibles.slice(paginaActual * POR_PAGINA, (paginaActual + 1) * POR_PAGINA);
  useEffect(() => { setPagina(0); }, [buscar, filtroStock, f.marcas, f.categorias, f.skus, f.canal, f.lista_precios]);

  // Otras campañas de la misma lista cuya vigencia se cruza y que alcanzan a
  // alguno de los mismos productos.
  const cruces = useMemo(() => {
    if (!sim || !f.desde || !f.hasta) return [];
    return otras
      // Se cruzan si comparten canal: en la plataforma además deben ser de la misma lista.
      .filter((c) => c.activa !== false && seCruzan(c, f) && (
        (rigeEnPortal(c) && rigeEnPortal(f)) ||
        (rigeEnPlataforma(c) && rigeEnPlataforma(f) && String(c.lista_precios) === String(f.lista_precios))
      ))
      .map((c) => ({ c, comunes: sim.filas.filter((x) => campanaAlcanza(x.p, c)).length }))
      .filter((x) => x.comunes > 0);
  }, [otras, sim, f]);

  const todoElCatalogo = f.marcas.length === 0 && f.categorias.length === 0 && (f.skus || []).length === 0;

  async function guardar(e) {
    e.preventDefault();
    if (guardando) return;
    if (!f.nombre.trim()) { setError("Ponle un nombre a la campaña."); return; }
    if (!margenValido) { setError("Indica el descuento, entre 0 y 94,99 %."); return; }
    if (!f.desde || !f.hasta) { setError("Indica las fechas de inicio y término."); return; }
    if (f.hasta < f.desde) { setError("La fecha de término no puede ser anterior al inicio."); return; }
    if (sim && sim.total > 0 && marcados.length === 0) { setError("Desmarcaste todos los productos: la campaña no tendría efecto."); return; }
    if (!limiteValido) { setError("Con «Número fijo límite» indica cuántas unidades de cada producto se pueden vender con la oferta (un número entero de 1 o más)."); return; }
    if (f.canal !== "plataforma" && !(margen > 0)) { setError("Una campaña del portal del cliente necesita un descuento mayor que 0 %."); return; }
    setError("");
    setGuardando(true);
    const payload = {
      nombre: f.nombre.trim(),
      descripcion: f.descripcion.trim(),
      lista_precios: Number(f.lista_precios),
      margen_pct: margen,
      marcas: f.marcas,
      categorias: f.categorias,
      skus: f.skus || [],
      // (2026-10-14) Los productos desmarcados en la vista previa.
      skus_excluidos: f.skus_excluidos || [],
      desde: f.desde,
      hasta: f.hasta,
      activa: f.activa !== false,
      // (2026-11-05) Dónde rige y su cupo de unidades (vacío = sin límite).
      canal: f.canal || "plataforma",
      limite_unidades: limite,
      // (2026-12-10) Qué pasa con los productos sin stock.
      modo_stock: modoStock,
    };
    try {
      if (f.id) await api.put(`/campanas-margen/${f.id}`, payload);
      else await api.post("/campanas-margen", payload);
      onGuardada(f.id ? "Campaña actualizada." : "Campaña creada.");
    } catch (err) {
      setError(err?.message || "No se pudo guardar la campaña.");
      setGuardando(false);
    }
  }

  const aviso = (texto) => (
    <div style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: 12.5, color: "#92400e", background: "#fffbeb", border: "1px solid #fde68a", borderRadius: 8, padding: "8px 10px", lineHeight: 1.45 }}>
      <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 2 }} />
      <span>{texto}</span>
    </div>
  );

  return (
    <div
      onClick={(e) => { if (e.target === e.currentTarget) onCerrar(); }}
      style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,.55)", zIndex: 11000, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}
    >
      <form onSubmit={guardar} style={{ width: 760, maxWidth: "100%", maxHeight: "90vh", overflow: "auto", background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius-lg)", boxShadow: "var(--shadow-lg)" }}>
        <div style={{ padding: "12px 18px", borderBottom: "1px solid var(--border)", display: "flex", justifyContent: "space-between", alignItems: "center", position: "sticky", top: 0, background: "var(--surface)", zIndex: 2 }}>
          <strong style={{ fontSize: 15 }}>{f.id ? "Editar campaña" : "Nueva campaña"}</strong>
          <button type="button" onClick={onCerrar} className="btn btn-ghost" style={{ padding: 6 }}><X size={18} /></button>
        </div>

        <div style={{ padding: "14px 18px", display: "flex", flexDirection: "column", gap: 12 }}>
          <div className="field">
            <label className="field-label">Nombre <span style={{ color: "var(--danger)" }}>*</span></label>
            <input className="input" value={f.nombre} onChange={(e) => set("nombre")(e.target.value)} placeholder="Ej: Octubre Curaprox" maxLength={120} />
          </div>

          {/* (2026-11-05) Dónde rige la campaña. */}
          <div className="field campo-canal">
            <label className="field-label">Dónde aplica <span style={{ color: "var(--danger)" }}>*</span></label>
            <DropdownSelect value={f.canal || "plataforma"} onChange={set("canal")} options={CANALES_CAMPANA} minWidth={280} />
          </div>

          {/* (2026-12-10) Pedido de Ariel: «permitir que se pueda ofertar
              independiente de que tenga stock o no (check activable) … Hasta
              agotar stock, número fijo límite, vender aunque no tenga stock».
              La casilla y las tres opciones van sincronizadas. El «número fijo
              límite» es el cupo por producto de 2026-12-08. */}
          <div className="field campo-stock-oferta">
            <label className="field-label">Stock de la oferta</label>
            <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 13, cursor: "pointer", width: "fit-content" }}>
              <input type="checkbox" checked={ofertaSinStock} onChange={(e) => cambiarOfertaSinStock(e.target.checked)} />
              Ofertar aunque no haya stock
            </label>
            <div role="radiogroup" aria-label="Qué pasa con el stock" style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 8 }}>
              {MODOS_STOCK.map((m) => {
                const elegido = modoStock === m.value;
                return (
                  <button
                    key={m.value}
                    type="button"
                    role="radio"
                    aria-checked={elegido}
                    onClick={() => set("modo_stock")(m.value)}
                    style={{
                      flex: "1 1 180px", minWidth: 0, textAlign: "left", cursor: "pointer", font: "inherit",
                      display: "flex", flexDirection: "column", gap: 2, padding: "8px 10px", borderRadius: 8,
                      border: elegido ? "2px solid var(--primary)" : "1px solid var(--border)",
                      background: elegido ? "var(--primary-light, #eff6ff)" : "var(--surface)",
                      color: "var(--text)",
                    }}
                  >
                    <span style={{ fontWeight: 700, fontSize: 13 }}>{m.label}</span>
                    <span style={{ fontSize: 11.5, color: "var(--text-muted)", lineHeight: 1.35 }}>{m.detalle}</span>
                  </button>
                );
              })}
            </div>
            {modoStock === "limite_fijo" && (
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
                <label className="field-label" style={{ margin: 0 }} htmlFor="campana-limite">Unidades por producto <span style={{ color: "var(--danger)" }}>*</span></label>
                <input
                  id="campana-limite"
                  className="input campo-limite"
                  inputMode="numeric"
                  value={f.limite_unidades ?? ""}
                  onChange={(e) => set("limite_unidades")(e.target.value.replace(/[^\d]/g, ""))}
                  placeholder="Ej: 50"
                  style={{ width: 120 }}
                  title="Tope de unidades de CADA producto. Cada cotización adjudicada con el precio de campaña suma a su producto; el producto que llega al tope deja de tener el descuento y los demás siguen."
                />
              </div>
            )}
            <div className="field-hint">
              {modoStock === "hasta_agotar_stock" && "Cada producto tiene el descuento mientras tenga stock; sin stock vuelve a su precio de lista (y no sale en las Ofertas del portal por esta campaña) hasta que llegue."}
              {modoStock === "vender_sin_stock" && "El descuento vale aunque el producto no tenga stock y sin tope de unidades: la campaña termina solo por fecha."}
              {modoStock === "limite_fijo" && (limite !== null && limiteValido
                ? `Aunque no haya stock, cada producto tiene el descuento hasta venderse ${limite.toLocaleString("es-CL")} unidades de él (cotizaciones adjudicadas); la campaña sigue con los demás hasta el ${f.hasta ? fechaCorta(f.hasta) : "día de término"}.${f.id ? ` Lleva ${Number(f.unidades_vendidas || 0).toLocaleString("es-CL")} vendidas${(f.skus_agotados || []).length ? ` y ${f.skus_agotados.length} producto${f.skus_agotados.length === 1 ? "" : "s"} con el tope completo` : ""}.` : ""}`
                : "Indica el tope de unidades de cada producto.")}
            </div>
          </div>

          <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
            <div className="field" style={{ flex: "1 1 150px", minWidth: 0 }}>
              <label className="field-label">Lista de precios</label>
              {soloPortal ? (
                <div className="input" title="En el portal el descuento se aplica sobre el precio del cliente del portal: lista 2 y, si el producto no tiene, lista 1" style={{ display: "flex", alignItems: "center", color: "var(--text-muted)", background: "var(--bg)" }}>
                  Precio del portal
                </div>
              ) : (
                <DropdownSelect value={f.lista_precios} onChange={set("lista_precios")} options={LISTAS} minWidth={200} />
              )}
            </div>
            <div className="field" style={{ flex: "1 1 110px", minWidth: 0 }}>
              <label className="field-label">Descuento % <span style={{ color: "var(--danger)" }}>*</span></label>
              <input className="input" inputMode="decimal" value={f.margen_pct} onChange={(e) => set("margen_pct")(e.target.value.replace(/[^\d.,]/g, ""))} placeholder="Ej: 10" title="Descuento sobre el precio de lista elegido" />
            </div>
            <div className="field" style={{ flex: "1 1 140px", minWidth: 0 }}>
              <label className="field-label">Desde <span style={{ color: "var(--danger)" }}>*</span></label>
              <DateFilter className="input" value={f.desde} onChange={set("desde")} placeholder="Inicio" />
            </div>
            <div className="field" style={{ flex: "1 1 140px", minWidth: 0 }}>
              <label className="field-label">Hasta <span style={{ color: "var(--danger)" }}>*</span></label>
              <DateFilter className="input" value={f.hasta} minDate={f.desde ? new Date(`${f.desde}T00:00:00`) : undefined} onChange={set("hasta")} placeholder="Término" />
            </div>
          </div>

          <div className="field">
            <label className="field-label">Marcas <span style={{ color: "var(--text-muted)", fontWeight: 400 }}>(vacío = todas)</span></label>
            <Select
              isMulti
              classNamePrefix="rs"
              value={seleccion(opciones.marcas, f.marcas)}
              onChange={(arr) => set("marcas")((arr || []).map((o) => o.value))}
              options={opciones.marcas}
              placeholder="Busca y agrega marcas…"
              noOptionsMessage={() => "Sin coincidencias"}
              menuPortalTarget={typeof document !== "undefined" ? document.body : undefined}
              menuPosition="fixed"
              styles={estilosSelect}
            />
          </div>
          <div className="field">
            <label className="field-label">Categorías <span style={{ color: "var(--text-muted)", fontWeight: 400 }}>(vacío = todas)</span></label>
            <Select
              isMulti
              classNamePrefix="rs"
              value={seleccion(opciones.categorias, f.categorias)}
              onChange={(arr) => set("categorias")((arr || []).map((o) => o.value))}
              options={opciones.categorias}
              placeholder="Busca y agrega categorías…"
              noOptionsMessage={() => "Sin coincidencias"}
              menuPortalTarget={typeof document !== "undefined" ? document.body : undefined}
              menuPosition="fixed"
              styles={estilosSelect}
            />
            <div className="field-hint">{(f.marcas || []).length ? "Se listan solo las categorías de las marcas elegidas. " : ""}Con marcas y categorías a la vez, el producto debe cumplir las dos.</div>
          </div>

          <div className="field">
            <label className="field-label">SKUs <span style={{ color: "var(--text-muted)", fontWeight: 400 }}>(vacío = sin filtro por SKU)</span></label>
            <textarea
              className="input"
              rows={3}
              value={skusTexto}
              onChange={(e) => aplicarSkus(e.target.value)}
              placeholder="Pega los SKUs separados por coma, espacio o salto de línea. Ej: PH00030, INST00532"
              style={{ height: "auto", minHeight: 72, padding: "8px 10px", fontFamily: "inherit", resize: "vertical" }}
            />
            <div className="field-hint">
              {skusInfo.total === 0
                ? "Solo estos productos entran a la campaña; si además pones marcas o categorías, deben cumplirlas."
                : `${skusInfo.total} SKU${skusInfo.total === 1 ? "" : "s"}${skusInfo.noEstan.length ? ` · ${skusInfo.noEstan.length} no está${skusInfo.noEstan.length === 1 ? "" : "n"} en el catálogo activo: ${skusInfo.noEstan.slice(0, 8).join(", ")}${skusInfo.noEstan.length > 8 ? "…" : ""}` : ""}${skusInfo.sinCosto.length ? ` · ${skusInfo.sinCosto.length} sin ${nombreLista} (no entra${skusInfo.sinCosto.length === 1 ? "" : "n"}): ${skusInfo.sinCosto.slice(0, 8).join(", ")}${skusInfo.sinCosto.length > 8 ? "…" : ""}` : ""}`}
            </div>
          </div>

          <div className="field">
            <label className="field-label">Descripción <span style={{ color: "var(--text-muted)", fontWeight: 400 }}>(opcional)</span></label>
            <input className="input" value={f.descripcion} onChange={(e) => set("descripcion")(e.target.value)} maxLength={400} />
          </div>

          {/* Simulación: qué le hace esta regla al catálogo, antes de guardar.
              (2026-12-10) Muestra los SKUs de la selección (SKU, nombre, stock,
              precio de lista y precio con la campaña) aunque aún no se indique
              el descuento, con buscador, filtro por stock y páginas. */}
          <div className="campana-productos-seleccion" style={{ border: "1px solid var(--border)", borderRadius: 10, padding: 12, background: "var(--bg)", display: "flex", flexDirection: "column", gap: 10 }}>
            <strong style={{ fontSize: 13 }}>Productos de la selección</strong>
            {sim && (
              <>
                <div style={{ fontSize: 13, color: "var(--text)", lineHeight: 1.5 }}>
                  Alcanza a <strong>{resumenMarcados.total.toLocaleString("es-CL")} producto{resumenMarcados.total === 1 ? "" : "s"}</strong>{sim.total !== resumenMarcados.total ? ` (${(sim.total - resumenMarcados.total).toLocaleString("es-CL")} desmarcado${sim.total - resumenMarcados.total === 1 ? "" : "s"})` : ""} {soloPortal ? "en el portal del cliente" : `en Lista ${f.lista_precios}`}
                  {margenValido
                    ? `, con ${Number(margen).toLocaleString("es-CL")} % de descuento sobre su ${soloPortal ? "precio del portal" : "precio de lista"}.`
                    : ". Indica el descuento para ver el precio con la campaña y con qué margen quedan."}
                  {(resumenMarcados.conStock > 0 || resumenMarcados.sinStock > 0) && (
                    <span style={{ color: "var(--text-muted)" }}>
                      {" "}{resumenMarcados.conStock.toLocaleString("es-CL")} con stock y {resumenMarcados.sinStock.toLocaleString("es-CL")} sin stock
                      {modoStock === "hasta_agotar_stock" && resumenMarcados.sinStock > 0 ? " (los sin stock no tienen el descuento hasta que llegue)" : ""}.
                    </span>
                  )}
                  {f.canal === "ambos" && <span style={{ color: "var(--text-muted)" }}> En el portal del cliente el mismo descuento se aplica sobre el precio del portal (lista 2).</span>}
                  {resumenMarcados.bajoCosto > 0 && <span style={{ color: "#b91c1c", fontWeight: 600 }}> {resumenMarcados.bajoCosto.toLocaleString("es-CL")} quedarían bajo su costo.</span>}
                  {resumenMarcados.bajo20 > 0 && <span style={{ color: "#b45309", fontWeight: 600 }}> {resumenMarcados.bajo20.toLocaleString("es-CL")} quedan con menos de 20 % de margen.</span>}
                </div>
                {ejemplos.length > 0 && (
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                    <div style={{ position: "relative", flex: "1 1 220px", minWidth: 0 }}>
                      <Search size={14} style={{ position: "absolute", left: 9, top: "50%", transform: "translateY(-50%)", color: "var(--text-muted)", pointerEvents: "none" }} />
                      <input className="input" value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Buscar por SKU, SKU Marca, nombre o marca" style={{ paddingLeft: 30 }} aria-label="Buscar en los productos de la selección" />
                    </div>
                    <div style={{ flex: "0 1 200px", minWidth: 0 }}>
                      <DropdownSelect
                        value={filtroStock}
                        onChange={setFiltroStock}
                        options={[
                          { value: "todos", label: "Todos" },
                          { value: "con", label: "Con stock" },
                          { value: "sin", label: "Sin stock" },
                          { value: "desmarcados", label: "Desmarcados" },
                        ]}
                        minWidth={180}
                      />
                    </div>
                  </div>
                )}
                {ejemplos.length > 0 && (
                  <div className="table-wrap" style={{ margin: 0, maxHeight: 380, overflow: "auto" }}>
                    <table className="data-table tabla-productos-campana" style={{ minWidth: 620, fontSize: 12.5 }}>
                      <thead>
                        <tr>
                          <th style={{ width: 34 }} title="Marcados = reciben el descuento (marca o desmarca todos los de la selección, no solo esta página)">
                            <input type="checkbox" className="marcar-todos" checked={ejemplos.length > 0 && marcados.length === ejemplos.length} onChange={(e) => marcarTodos(e.target.checked)} aria-label="Marcar o desmarcar todos" />
                          </th>
                          <th>SKU · Producto</th>
                          <th style={{ textAlign: "right" }}>Stock</th>
                          <th title={soloPortal || String(f.lista_precios) !== "1" ? "Costo 2: el de las listas 2 y 3 (sin Costo 2, el Costo 1)" : "Costo 1: el de la lista 1"}>Costo</th>
                          <th>{soloPortal ? "Precio portal hoy" : `Lista ${f.lista_precios} hoy`}</th>
                          <th style={{ textAlign: "left" }}>Con la campaña · margen</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filasPagina.length === 0 && (
                          <tr><td colSpan={6} style={{ textAlign: "center", padding: "18px 0", color: "var(--text-muted)" }}>Ningún producto calza con la búsqueda.</td></tr>
                        )}
                        {filasPagina.map(({ p, costo, lista, campana, dif, margenQueda, stock, aplica }) => {
                          const mHoy = costo > 0 ? margenDePrecio(costo, lista) : null;
                          const marcado = estaMarcado(p);
                          return (
                            <tr key={p.id} className={marcado ? "producto-marcado" : "producto-desmarcado"} style={{ opacity: marcado ? 1 : 0.5 }}>
                              <td>
                                <input type="checkbox" checked={marcado} disabled={!p.sku} onChange={(e) => marcar(p, e.target.checked)} title={p.sku ? (marcado ? "Quitar de la campaña" : "Volver a incluir") : "Sin SKU no se puede desmarcar"} aria-label={`Incluir ${p.nombre}`} />
                              </td>
                              <td style={{ maxWidth: 240 }}>
                                <div style={{ fontSize: 11.5, fontWeight: 700, color: "var(--text)" }}>{p.sku || "sin SKU"}<SkuMarcaCalce producto={p} texto={buscar} /></div>
                                <div className="truncar" title={p.nombre}>{p.nombre}</div>
                                <div style={{ fontSize: 11, color: "var(--text-muted)" }}>{p.marca || "—"}</div>
                              </td>
                              <td style={{ whiteSpace: "nowrap", textAlign: "right" }}>
                                {stock === null ? (
                                  <span style={{ color: "var(--text-muted)" }} title="Sin dato de stock">—</span>
                                ) : (
                                  <span style={{ fontWeight: 600, color: stock > 0 ? "var(--text)" : "#b45309" }}>{stock.toLocaleString("es-CL", { maximumFractionDigits: 1 })}</span>
                                )}
                                {!aplica && <div style={{ fontSize: 10.5, color: "#b45309", fontWeight: 600 }} title="Con «Hasta agotar stock» este producto no tiene el descuento hasta que llegue stock">sin descuento hoy</div>}
                              </td>
                              <td style={{ whiteSpace: "nowrap" }}>{pesos(costo)}</td>
                              <td style={{ whiteSpace: "nowrap" }}>
                                {pesos(lista)}
                                {mHoy !== null && <span style={{ color: "var(--text-muted)" }}> · {mHoy.toFixed(1)}%</span>}
                              </td>
                              <td style={{ whiteSpace: "nowrap", textAlign: "left", fontWeight: 700 }}>
                                {campana ? pesos(campana) : <span style={{ color: "var(--text-muted)", fontWeight: 400 }}>—</span>}
                                {dif !== null && (
                                  <span style={{ fontWeight: 600, color: "var(--text-muted)" }}>
                                    {" "}({dif > 0 ? "+" : ""}{dif.toFixed(1)}%)
                                  </span>
                                )}
                                {margenQueda !== null && (
                                  <span style={{ fontWeight: 700, color: margenQueda < 0 ? "#b91c1c" : margenQueda < 20 ? "#b45309" : "#15803d" }}>
                                    {" "}· {margenQueda.toFixed(1)}%
                                  </span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
                {ejemplos.length > 0 && (
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <span style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
                      {visibles.length !== ejemplos.length ? `${visibles.length.toLocaleString("es-CL")} de ` : ""}{ejemplos.length.toLocaleString("es-CL")} producto{ejemplos.length === 1 ? "" : "s"}{margenValido ? ", del menor margen al mayor" : ""}. Todos marcados: desmarca los que no entran en la campaña.
                    </span>
                    {paginas > 1 && (
                      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                        <button type="button" className="btn btn-ghost btn-sm" disabled={paginaActual === 0} onClick={() => setPagina(paginaActual - 1)} aria-label="Página anterior"><ChevronLeft size={14} /></button>
                        <span style={{ fontSize: 12, whiteSpace: "nowrap" }}>Página {paginaActual + 1} de {paginas}</span>
                        <button type="button" className="btn btn-ghost btn-sm" disabled={paginaActual >= paginas - 1} onClick={() => setPagina(paginaActual + 1)} aria-label="Página siguiente"><ChevronRight size={14} /></button>
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
            {sim && modoStock === "hasta_agotar_stock" && resumenMarcados.total > 0 && resumenMarcados.conStock === 0 && resumenMarcados.sinStock > 0 && aviso("Ninguno de los productos marcados tiene stock hoy: con «Hasta agotar stock» la campaña no tendrá efecto hasta que llegue stock. Si quieres ofertarlos igual, marca «Ofertar aunque no haya stock».")}
            {sim && sim.total === 0 && aviso(`Ningún producto con ${nombreLista} cumple esta combinación de marcas, categorías y SKUs: la campaña no tendría efecto.`)}
            {sim && todoElCatalogo && sim.total > 0 && aviso("Sin marcas, categorías ni SKUs, la campaña aplica a TODO el catálogo.")}
            {sim && resumenMarcados.bajo20 + resumenMarcados.bajoCosto > 0 && aviso("Los productos que quedan con menos de 20 % de margen dejan la cotización «Pendiente Aprobación»: alguien tiene que aprobarla.")}
            {cruces.map(({ c, comunes }) => (
              <div key={c.id}>
                {aviso(`Se cruza con «${c.nombre}» (${Number(c.margen_pct).toLocaleString("es-CL")} %, ${fechaCorta(c.desde)} → ${fechaCorta(c.hasta)}) en ${comunes.toLocaleString("es-CL")} producto${comunes === 1 ? "" : "s"}. Mientras coincidan, manda la campaña más nueva.`)}
              </div>
            ))}
          </div>
        </div>

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap", padding: "11px 18px", borderTop: "1px solid var(--border)", background: "var(--bg)", position: "sticky", bottom: 0 }}>
          <span style={{ fontSize: 12.5, color: "#dc2626", fontWeight: 600 }}>{error}</span>
          <div style={{ display: "flex", gap: 10 }}>
            <button type="button" onClick={onCerrar} className="btn btn-secondary">Cancelar</button>
            <button type="submit" disabled={guardando} className="btn btn-primary">
              {guardando ? "Guardando…" : f.id ? "Guardar cambios" : "Crear campaña"}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
