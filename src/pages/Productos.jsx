import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { supabase } from "../lib/supabase";
import { api } from "../lib/api";
import { soloVeProductos } from "../lib/productosSoloVer";
import { Link, useSearchParams } from "react-router-dom";
import DropdownSelect from "../components/ui/DropdownSelect";
import ConfirmModal from "../components/ConfirmModal";
import Select from "react-select";
import {
  FileDown,
  Upload,
  X,
  Download,
  ChevronDown,
  Ban,
  RotateCcw,
  Trash2,
  AlertCircle,
  History,
  Undo2,
  CloudUpload,
  FileWarning,
} from "lucide-react";
import SeccionesProductos from "../components/SeccionesProductos";
import Toast from "../components/Toast";
import BotonDescargarFichas from "../components/BotonDescargarFichas";
import EnviarPendientesBsale from "../components/EnviarPendientesBsale";
import { descargarFichaTecnica } from "../utils/generarFichaTecnica";
import { fichaTecnicaCompleta, CAMPOS_FICHA_TECNICA } from "../utils/fichaTecnicaCompleta";
import { calcularLista3 } from "../lib/listas";
import { COLUMNAS_PLANTILLA, ESTADOS_PRODUCTO, leerPlanillaProductos } from "../lib/cargaProductos";
import { precioCampanaMargen } from "../lib/campanasMargen";
import { useStickyState } from "../lib/useStickyState";
import BotonLimpiarFiltros from "../components/BotonLimpiarFiltros";
import SkuMarcaCalce from "../components/SkuMarcaCalce";
import { calzaSkuMarca } from "../lib/skuProducto";

/* ============================================================
   HELPERS FILTRO PRODUCTO (TOKENS + NORMALIZACIÓN)
============================================================ */
function normalizarTexto(s = "") {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function contieneTodosLosTokens(texto, query) {
  const t = normalizarTexto(texto);
  const tokens = normalizarTexto(query).split(" ").filter(Boolean);
  if (tokens.length === 0) return true;
  return tokens.every((tok) => t.includes(tok));
}

// (2026-11-03) El criterio de ficha técnica "completa" vive en
// utils/fichaTecnicaCompleta.js (mismo que usan las cotizaciones y el
// backend): el listado liviano (/productos/list) trae el booleano calculado.

/* (2026-11-05) Alerta de actualización de precio: días desde el último cambio
   (Infinity si nunca cambió) y el texto «antes → después» de los cambios
   recientes de un producto. */
function diasDesdePrecio(p) {
  const t = p?.precio_actualizado_at ? new Date(p.precio_actualizado_at).getTime() : NaN;
  return Number.isFinite(t) ? (Date.now() - t) / 86400000 : Infinity;
}
const NOMBRE_CAMPO_PRECIO = { costo: "Costo 1", costo2: "Costo 2", lista1: "Lista 1", lista2: "Lista 2", lista3: "Lista 3" };
const pesosCL = (n) => (n == null ? "—" : `$${Math.round(Number(n) || 0).toLocaleString("es-CL")}`);
function tituloCambioPrecio(p, cambios) {
  const base = "Última actualización de precio (costo o listas)";
  if (!cambios?.length) return base;
  const lineas = cambios.map(
    (c) => `${NOMBRE_CAMPO_PRECIO[c.campo] || c.campo}: ${pesosCL(c.anterior)} → ${pesosCL(c.nuevo)} (${new Date(c.created_at).toLocaleDateString("es-CL")}${c.usuario_email ? `, ${c.usuario_email}` : ""})`,
  );
  return `${base}\n${lineas.join("\n")}`;
}

// Nombre de cada campo de la ficha en el reporte «Sin ficha completa».
const ETIQUETAS_FICHA = {
  presentacion: "Presentación",
  descripcion: "Descripción",
  composicion: "Composición",
  uso_indicaciones: "Uso / indicaciones",
  beneficios: "Beneficios",
  modo_uso: "Modo de uso",
  almacenamiento: "Almacenamiento",
  datos_clave: "Datos clave",
};

// Menú desplegable de acciones (Inactivar / Eliminar) para roles con permiso.
const ANCHO_MENU_ACC = 210;

function MenuAccionesProducto({ producto, onToggleEstado, onEliminar }) {
  const [abierto, setAbierto] = useState(false);
  const [pos, setPos] = useState({ top: 0, left: 0 });
  const btnRef = useRef(null);

  const estadoRow = (producto.estado || (producto.sku ? "Activo" : "Transitorio")).toString();
  const esInactivo = estadoRow === "Inactivo";
  // (2026-11-19) «Temporal» (de otra casa dental) tampoco se alterna Activo/Inactivo.
  const bloqueado = estadoRow === "Transitorio" || estadoRow === "Temporal" || estadoRow === "Pendiente Aprobación";

  function alternar() {
    if (abierto) {
      setAbierto(false);
      return;
    }
    const r = btnRef.current?.getBoundingClientRect();
    if (r) {
      const altoMenu = 104;
      const abreArriba = r.bottom + altoMenu + 12 > window.innerHeight;
      setPos({
        top: abreArriba ? r.top - altoMenu - 6 : r.bottom + 6,
        left: Math.max(8, r.right - ANCHO_MENU_ACC),
      });
    }
    setAbierto(true);
  }

  useEffect(() => {
    if (!abierto) return;
    const cerrar = () => setAbierto(false);
    window.addEventListener("scroll", cerrar, true);
    window.addEventListener("resize", cerrar);
    return () => {
      window.removeEventListener("scroll", cerrar, true);
      window.removeEventListener("resize", cerrar);
    };
  }, [abierto]);

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        onClick={alternar}
        title="Más acciones del producto"
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: 5,
          height: 30,
          padding: "0 10px",
          borderRadius: 7,
          border: "1px solid",
          borderColor: abierto ? "#0e7d83" : "#cbd5e1",
          background: abierto ? "#e8f5f5" : "#fff",
          color: abierto ? "#0e7d83" : "#475569",
          fontSize: 12,
          fontWeight: 600,
          cursor: "pointer",
          transition: "all .14s ease",
        }}
      >
        Acciones
        <ChevronDown
          size={13}
          style={{
            transform: abierto ? "rotate(180deg)" : "none",
            transition: "transform .15s ease",
          }}
        />
      </button>

      {abierto &&
        createPortal(
          <>
            <div
              onClick={() => setAbierto(false)}
              style={{ position: "fixed", inset: 0, zIndex: 9000 }}
            />
            <div
              style={{
                position: "fixed",
                top: pos.top,
                left: pos.left,
                width: ANCHO_MENU_ACC,
                zIndex: 9001,
                background: "#fff",
                borderRadius: 12,
                border: "1px solid #e8edf2",
                boxShadow: "0 14px 36px -10px rgba(16,24,40,.34)",
                padding: 6,
                animation: "prodmenu-in .14s ease",
              }}
            >
              <style>{`
                @keyframes prodmenu-in { from { opacity: 0; transform: translateY(-6px); } to { opacity: 1; transform: none; } }
                .prodmenu-item { transition: background .12s ease; }
                .prodmenu-item:hover:not(:disabled) { background: #f1f5f9; }
                .prodmenu-item-danger:hover:not(:disabled) { background: #fef2f2; }
              `}</style>

              <button
                type="button"
                className="prodmenu-item"
                disabled={bloqueado}
                onClick={() => {
                  setAbierto(false);
                  onToggleEstado(producto);
                }}
                title={
                  bloqueado
                    ? "Los productos transitorios, temporales o pendientes no se pueden marcar manualmente"
                    : undefined
                }
                style={itemMenuAcc(bloqueado)}
              >
                <span
                  style={iconoMenuAcc(
                    esInactivo ? "#15803d" : "#b45309",
                    esInactivo ? "#dcfce7" : "#fef3c7",
                  )}
                >
                  {esInactivo ? <RotateCcw size={15} /> : <Ban size={15} />}
                </span>
                {esInactivo ? "Activar producto" : "Inactivar producto"}
              </button>

              <button
                type="button"
                className="prodmenu-item prodmenu-item-danger"
                onClick={() => {
                  setAbierto(false);
                  onEliminar(producto);
                }}
                style={{ ...itemMenuAcc(false), color: "#dc2626" }}
              >
                <span style={iconoMenuAcc("#dc2626", "#fee2e2")}>
                  <Trash2 size={15} />
                </span>
                Eliminar producto
              </button>
            </div>
          </>,
          document.body,
        )}
    </>
  );
}

function itemMenuAcc(disabled) {
  return {
    display: "flex",
    alignItems: "center",
    gap: 10,
    width: "100%",
    padding: "8px 9px",
    borderRadius: 8,
    border: "none",
    background: "transparent",
    cursor: disabled ? "default" : "pointer",
    fontSize: 13,
    fontWeight: 600,
    color: "#334155",
    opacity: disabled ? 0.45 : 1,
    textAlign: "left",
  };
}

function iconoMenuAcc(color, fondo) {
  return {
    width: 28,
    height: 28,
    borderRadius: 8,
    background: fondo,
    color,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  };
}

export default function Productos() {
  const [productos, setProductos] = useState([]);

  // Filtros persistentes: se conservan al ir a un detalle y volver atrás.
  const [filtroSKU, setFiltroSKU] = useStickyState("productos.filtroSKU", "");
  const [filtroProducto, setFiltroProducto] = useStickyState("productos.filtroProducto", "");
  const [filtroCategoria, setFiltroCategoria] = useStickyState("productos.filtroCategoria", "");
  const [filtroMarcas, setFiltroMarcas] = useStickyState("productos.filtroMarcas", []);
  const [filtroEstado, setFiltroEstado] = useStickyState("productos.filtroEstado", "");
  // Filtros de completitud (pedido 24-08): con/sin SKU asignado, con/sin peso
  // y con/sin medidas (largo+ancho+alto). Sirven para encontrar lo que falta
  // completar para el cálculo de flete. Valores: "" (todos) | "con" | "sin".
  const [filtroSkuAsignado, setFiltroSkuAsignado] = useStickyState("productos.filtroSkuAsignado", "");
  const [filtroPeso, setFiltroPeso] = useStickyState("productos.filtroPeso", "");
  const [filtroMedidas, setFiltroMedidas] = useStickyState("productos.filtroMedidas", "");
  /* (2026-11-05) Alerta de actualización de precio: filtro «Precio actualizado»
     (últimos 7 o 30 días, según productos.precio_actualizado_at) y, para los
     recién cambiados, el «antes → después» (GET /productos/precios/cambios).
     El aviso de la campana abre esta página con ?precio=7. */
  const [filtroPrecio, setFiltroPrecio] = useStickyState("productos.filtroPrecio", "");
  const [cambiosPrecio, setCambiosPrecio] = useState(new Map()); // producto_id → [{campo, anterior, nuevo, created_at, usuario_email}]
  const [parametros, setParametros] = useSearchParams();
  useEffect(() => {
    const dias = parametros.get("precio");
    if (dias !== "7" && dias !== "30") return;
    setFiltroPrecio(dias);
    const sin = new URLSearchParams(parametros);
    sin.delete("precio");
    setParametros(sin, { replace: true });
  }, [parametros]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    api
      .get("/productos/precios/cambios?dias=30")
      .then((r) => {
        const m = new Map();
        // Vienen del más nuevo al más viejo: queda el último cambio de cada campo.
        for (const c of r?.cambios || []) {
          const lista = m.get(c.producto_id) || [];
          if (!lista.some((x) => x.campo === c.campo)) lista.push(c);
          m.set(c.producto_id, lista);
        }
        setCambiosPrecio(m);
      })
      .catch(() => setCambiosPrecio(new Map()));
  }, []);
  const [ordenTabla, setOrdenTabla] = useStickyState("productos.ordenTabla", { key: null, dir: "asc" });
  // Qué lista de precios muestra la columna "Precio Unitario" (lista1 | lista2 | lista3).
  // Lista 3 NO está en la DB: es un valor calculado = lista2 * FACTOR_LISTA_3.
  const [listaPrecio, setListaPrecio] = useStickyState("productos.listaPrecio", "lista1");

  function getPrecioPorLista(p, lista) {
    if (!p) return 0;
    if (lista === "lista3") {
      // Si el producto tiene Lista 3 explícita usamos ese valor; si no,
      // fallback al factor configurado (ver src/lib/listas.js).
      const explicit = Number(p.lista3 ?? 0);
      if (explicit > 0) return explicit;
      return calcularLista3(p.lista2);
    }
    return Number(p?.[lista] ?? 0);
  }

  const [modalOpen, setModalOpen] = useState(false);
  const [productoAEliminar, setProductoAEliminar] = useState(null);
  // Punto 37: modal de carga masiva
  const [cargaMasivaOpen, setCargaMasivaOpen] = useState(false);
  const [historialOpen, setHistorialOpen] = useState(false);
  const [pendientesBsaleOpen, setPendientesBsaleOpen] = useState(false);

  const [generandoFichaId, setGenerandoFichaId] = useState(null);
  const [toast, setToast] = useState(null);

  // ✅ precios de campaña vigentes por SKU (cache)
  const [campaignPriceBySku, setCampaignPriceBySku] = useState(new Map());
  // (2026-10-01) Campañas de margen vigentes (por marca / categoría).
  const [campanasMargen, setCampanasMargen] = useState([]);

  // ✅ PERFIL / ROL
  const [perfilLoading, setPerfilLoading] = useState(true);
  const [rol, setRol] = useState(null);
  const [puedeActualizarPrecios, setPuedeActualizarPrecios] = useState(false);
  // (2026-11-26) Permiso «productos_ver»: ve el catálogo, sin crear ni editar.
  const [soloVer, setSoloVer] = useState(false);
  const rolNorm = useMemo(() => {
    const r = (rol ?? "").toString().trim().toLowerCase();
    if (!r) return "";
    if (
      r === "jefe_ventas" ||
      r === "jefe ventas" ||
      r === "jefe-ventas" ||
      r === "jefe de ventas" ||
      r === "jefe_ventas_especial" ||
      r === "contabilidad"
    ) {
      return "jefe_ventas";
    }
    if (r === "ventas" || r === "ventas_especial") return "ventas";
    return r;
  }, [rol]);

  useEffect(() => {
    async function cargarPerfil() {
      setPerfilLoading(true);

      try {
        const perfil = await api.get("/auth/profile");
        setRol(perfil?.rol ?? null);
        setSoloVer(soloVeProductos(perfil?.rol, perfil?.permisos));
        // (2026-11-17) Quién ve el acceso a la sección «Actualización de precios».
        setPuedeActualizarPrecios(["admin", "administrador"].includes(String(perfil?.rol || "").trim().toLowerCase()) || (Array.isArray(perfil?.permisos) && perfil.permisos.includes("actualizar_precios")));
      } catch {
        setRol(null);
      }
      setPerfilLoading(false);
    }

    cargarPerfil();
  }, []);

  // Todos los roles pueden abrir el editor.
  // Los permisos finos por sección se controlan dentro de EditarProducto:
  // ventas en productos no-transitorios solo edita "Detalle del Producto".
  const puedeEditarProductoFila = useMemo(() => {
    return () => true;
  }, []);

  const puedeEliminarProductos = useMemo(() => {
    return rolNorm !== "ventas";
  }, [rolNorm]);

  /* ============================================================
     CARGAR PRODUCTOS
  ============================================================ */
  async function cargar() {
    let data;
    try {
      data = await api.get("/productos/list");
    } catch (err) {
      console.error(err);
      return;
    }
    if (!data) return;

    const clean = data.map((p) => {
      const nombre =
        (p.nombre?.trim() || "") || (p.descripcion?.trim() || "");

      return {
        ...p,
        sku: p.sku?.trim() ?? "",
        nombre,
        categoria: p.categoria?.trim() ?? "",
        formato: p.formato?.trim() ?? "",
        marca: p.marca?.trim() ?? "",
      };
    });

    setProductos(clean);
  }

  useEffect(() => {
    cargar();
  }, []);

  /* ============================================================
     CARGAR PRECIOS DE CAMPAÑAS VIGENTES (HOY)
  ============================================================ */
  useEffect(() => {
    async function cargarCampaniasVigentes() {
      try {
        const data = await api.get("/productos/campaign-prices");

        const m = new Map();
        (data || []).forEach((row) => {
          const sku = row?.sku;
          if (!sku) return;
          if (!m.has(sku)) m.set(sku, Number(row.precio_campania || 0));
        });

        setCampaignPriceBySku(m);
      } catch (error) {
        console.error("Error cargando campañas vigentes:", error);
        setCampaignPriceBySku(new Map());
      }
    }

    cargarCampaniasVigentes();
    api
      .get("/campanas-margen/vigentes")
      .then((r) => setCampanasMargen(Array.isArray(r) ? r : []))
      .catch(() => setCampanasMargen([]));
  }, []);

  /* ============================================================
     MARCAS DISPONIBLES (DINÁMICAS SEGÚN FILTRO PRODUCTO)
  ============================================================ */
  const marcasDisponibles = useMemo(() => {
    const marcas = productos
      .filter((p) => contieneTodosLosTokens(p.nombre, filtroProducto))
      .map((p) => p.marca)
      .filter(Boolean);

    return [...new Set(marcas)].map((m) => ({
      value: m,
      label: m,
    }));
  }, [productos, filtroProducto]);

  /* ============================================================
     FILTROS + ORDEN
  ============================================================ */
  const productosFiltrados = productos
    .filter((p) => {
      // (2026-11-09) El filtro de SKU también calza con el código de barras (se puede pistolear) y
      // (2026-12-30) con el SKU Marca.
      const matchSKU = p.sku.toLowerCase().includes(filtroSKU.toLowerCase()) || calzaSkuMarca(p, filtroSKU) || (!!filtroSKU.trim() && String(p.codigo_barra || "").includes(filtroSKU.trim()));
      const matchProducto = contieneTodosLosTokens(p.nombre, filtroProducto);
      const matchCategoria = filtroCategoria ? p.categoria === filtroCategoria : true;

      const matchMarca =
        filtroMarcas.length > 0
          ? filtroMarcas.some((m) => m.value === p.marca)
          : true;

      // Estado: si la fila no trae estado, inferimos Activo/Transitorio según haya SKU.
      const estadoRow = (p.estado || (p.sku ? "Activo" : "Transitorio")).toString().trim();
      const matchEstado = filtroEstado ? estadoRow === filtroEstado : true;

      // Completitud: SKU asignado, peso y medidas (las medidas cuentan como
      // "con" solo si están LAS TRES; si falta una, el flete no se puede
      // calcular y para efectos del filtro sigue incompleta).
      const tieneSku = !!p.sku;
      const tienePeso = Number(p.peso) > 0;
      const tieneMedidas = Number(p.largo) > 0 && Number(p.ancho) > 0 && Number(p.alto) > 0;
      const matchTri = (filtro, tiene) =>
        !filtro || (filtro === "con" ? tiene : !tiene);
      const matchCompletitud =
        matchTri(filtroSkuAsignado, tieneSku) &&
        matchTri(filtroPeso, tienePeso) &&
        matchTri(filtroMedidas, tieneMedidas);
      const matchPrecio = !filtroPrecio || diasDesdePrecio(p) <= Number(filtroPrecio);

      return matchSKU && matchProducto && matchCategoria && matchMarca && matchEstado && matchCompletitud && matchPrecio;
    })
    .sort((a, b) => {
      if (!ordenTabla.key) return 0;

      const key = ordenTabla.key;
      const dir = ordenTabla.dir === "asc" ? 1 : -1;

      const getValue = (p) => {
        if (key === "precio") return getPrecioPorLista(p, listaPrecio);
        return String(p?.[key] ?? "").toLowerCase();
      };

      const va = getValue(a);
      const vb = getValue(b);

      if (typeof va === "number" && typeof vb === "number") return (va - vb) * dir;
      return va.localeCompare(vb, "es", { sensitivity: "base" }) * dir;
    });

  function toggleSort(key) {
    setOrdenTabla((prev) => {
      if (prev.key === key) {
        return { key, dir: prev.dir === "asc" ? "desc" : "asc" };
      }
      return { key, dir: "asc" };
    });
  }

  function sortIndicator(key) {
    if (ordenTabla.key !== key) return "";
    return ordenTabla.dir === "asc" ? " ^" : " v";
  }

  /* ============================================================
     LIMPIAR MARCAS NO VÁLIDAS CUANDO CAMBIA EL FILTRO PRODUCTO
  ============================================================ */
  useEffect(() => {
    // No limpiar si los productos aún no cargan (marcasDisponibles vacío):
    // si no, al volver a la pestaña se perdería el filtro de marca guardado.
    if (productos.length === 0) return;
    setFiltroMarcas((prev) =>
      prev.filter((m) => marcasDisponibles.some((d) => d.value === m.value))
    );
  }, [marcasDisponibles, productos.length]);

  const categoriasUnicas = [
    ...new Set(productos.map((p) => p.categoria).filter(Boolean)),
  ];

  /* ============================================================
     ELIMINACIÓN
  ============================================================ */
  function solicitarEliminacion(producto) {
    if (!puedeEliminarProductos) return;
    setProductoAEliminar(producto);
    setModalOpen(true);
  }

  async function eliminarDefinitivo() {
    if (!productoAEliminar) return;
    if (!puedeEliminarProductos) return;

    try {
      await api.delete(`/productos/${productoAEliminar.id}`);
    } catch (err) {
      console.error(err);
    }
    setModalOpen(false);
    setProductoAEliminar(null);
    cargar();
  }

  // Punto 38: alternar Activo/Inactivo desde la grilla.
  async function toggleEstadoActivo(producto) {
    if (!puedeEditarProductoFila(producto)) return;
    const actual = (producto.estado || "").toString();
    // Solo permitimos togglear entre Activo e Inactivo. "Transitorio" y "Pendiente Aprobación"
    // se manejan por la lógica de SKU/margen y no se tocan acá.
    if (actual === "Transitorio" || actual === "Temporal" || actual === "Pendiente Aprobación") {
      setToast({
        type: "info",
        message: actual === "Temporal"
          ? "Este producto es temporal (de otra casa dental): no se marca Inactivo. Si ya no sirve, se elimina; si entra al catálogo, se le asigna SKU."
          : "Este producto está en flujo de aprobación y no puede marcarse como Inactivo manualmente.",
      });
      return;
    }
    const nuevo = actual === "Inactivo" ? "Activo" : "Inactivo";
    try {
      await api.put(`/productos/${producto.id}`, { estado: nuevo });
      setToast({ type: "success", message: `${producto.sku || producto.nombre} ahora está ${nuevo}.` });
      cargar();
    } catch (err) {
      console.error(err);
      setToast({ type: "error", message: "No se pudo cambiar el estado del producto." });
    }
  }

  async function descargarFicha(producto) {
    if (generandoFichaId != null) return;
    setGenerandoFichaId(producto.id);
    setToast({ type: "info", message: `Generando ficha técnica de ${producto.sku || producto.nombre}…` });
    try {
      // Traemos el producto completo por si la tabla no trae todos los campos de la ficha
      let productoCompleto = producto;
      try {
        const full = await api.get(`/productos/${producto.id}`);
        if (full) productoCompleto = { ...producto, ...full };
      } catch {
        // si falla, usamos lo que ya tenemos
      }
      await descargarFichaTecnica(productoCompleto);
      setToast({ type: "success", message: "Ficha técnica descargada." });
    } catch (e) {
      console.error(e);
      setToast({ type: "error", message: "No se pudo generar la ficha técnica." });
    } finally {
      setGenerandoFichaId(null);
    }
  }

  /* ============================================================
     EXPORTAR LISTADO (respeta los filtros activos)
  ============================================================ */
  async function exportarProductos() {
    if (productosFiltrados.length === 0) {
      setToast({ type: "info", message: "No hay productos para exportar con el filtro actual." });
      return;
    }
    try {
      const XLSX = await import("xlsx");
      // El listado liviano (/productos/list) puede no traer el costo según la
      // versión del backend desplegada. Si falta, lo traemos del endpoint
      // completo /productos (que ya devuelve costo) para que el export no
      // muestre 0. El costo se incluye siempre, para todos los roles.
      const faltaCosto = productosFiltrados.every((p) => p.costo == null);
      const costoPorId = {};
      if (faltaCosto) {
        try {
          const full = await api.get("/productos");
          (full || []).forEach((fp) => {
            costoPorId[fp.id] = { costo: Number(fp.costo ?? 0), ...("costo2" in fp ? { costo2: Number(fp.costo2 ?? 0) } : {}) };
          });
        } catch (e) {
          console.error("No se pudo obtener el costo para el export:", e);
        }
      }
      const filas = productosFiltrados.map((p) => {
        const estadoRow = (p.estado || (p.sku ? "Activo" : "Transitorio")).toString().trim();
        const conCosto = faltaCosto ? costoPorId[p.id] || {} : p;
        const fila = {
          SKU: p.sku || "",
          "SKU Marca": p.sku_marca || "",
          "Código de barras": p.codigo_barra || "",
          Producto: p.nombre || "",
          Marca: p.marca || "",
          Categoría: p.categoria || "",
          Formato: p.formato || "",
          Estado: estadoRow,
          "Costo 1": Number(conCosto.costo ?? 0),
          // (2026-12-22) El de las listas 2 y 3. Vacío = el producto usa el Costo 1.
          ...("costo2" in conCosto ? { "Costo 2": Number(conCosto.costo2) > 0 ? Number(conCosto.costo2) : "" } : {}),
          "Lista 1": Number(p.lista1 ?? 0),
          "Lista 2": Number(p.lista2 ?? 0),
          "Lista 3": getPrecioPorLista(p, "lista3"),
        };
        return fila;
      });
      const ws = XLSX.utils.json_to_sheet(filas);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "Productos");
      const fecha = new Date().toISOString().slice(0, 10);
      XLSX.writeFile(wb, `productos-${fecha}.xlsx`);
      setToast({
        type: "success",
        message: `Exportados ${filas.length} producto${filas.length === 1 ? "" : "s"} (con el filtro actual).`,
      });
    } catch (e) {
      console.error(e);
      setToast({ type: "error", message: "No se pudo exportar el listado." });
    }
  }

  /* ============================================================
     REPORTE: productos con SKU pero sin ficha técnica completa
     (2026-11-05, pedido de Ariel: "emitir reporte con SKU pero sin ficha
     completa"). Respeta los filtros activos y dice qué campo falta en cada
     uno; esos productos son los que retienen el PDF de las cotizaciones.
  ============================================================ */
  const conSkuSinFicha = productosFiltrados.filter(
    (p) => String(p.sku || "").trim() && fichaTecnicaCompleta(p) === false,
  );
  async function exportarSinFicha() {
    if (conSkuSinFicha.length === 0) {
      setToast({ type: "info", message: "Con el filtro actual no hay productos con SKU y ficha técnica incompleta." });
      return;
    }
    try {
      const XLSX = await import("xlsx");
      const faltantesDe = (p) =>
        Array.isArray(p.ficha_faltantes)
          ? p.ficha_faltantes
          : CAMPOS_FICHA_TECNICA.filter((k) => String(p?.[k] ?? "").trim().length === 0);
      const filas = conSkuSinFicha.map((p) => {
        const faltan = new Set(faltantesDe(p));
        const fila = {
          SKU: p.sku || "",
          "SKU Marca": p.sku_marca || "",
          Producto: p.nombre || "",
          Marca: p.marca || "",
          Categoría: p.categoria || "",
          Formato: p.formato || "",
          Estado: (p.estado || "Activo").toString().trim(),
          "Campos que faltan": faltan.size,
        };
        // Una columna por campo de la ficha: «Falta» o «OK», para filtrar en Excel.
        for (const k of CAMPOS_FICHA_TECNICA) fila[ETIQUETAS_FICHA[k] || k] = faltan.has(k) ? "Falta" : "OK";
        return fila;
      });
      filas.sort((a, b) => b["Campos que faltan"] - a["Campos que faltan"] || String(a.SKU).localeCompare(String(b.SKU)));
      const ws = XLSX.utils.json_to_sheet(filas);
      ws["!cols"] = [{ wch: 14 }, { wch: 16 }, { wch: 48 }, { wch: 18 }, { wch: 20 }, { wch: 16 }, { wch: 12 }, { wch: 10 }, ...CAMPOS_FICHA_TECNICA.map(() => ({ wch: 15 }))];
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "SKU sin ficha completa");
      XLSX.writeFile(wb, `productos-sin-ficha-completa-${new Date().toISOString().slice(0, 10)}.xlsx`);
      setToast({
        type: "success",
        message: `Reporte descargado: ${filas.length} producto${filas.length === 1 ? "" : "s"} con SKU y ficha técnica incompleta (con el filtro actual).`,
      });
    } catch (e) {
      console.error(e);
      setToast({ type: "error", message: "No se pudo generar el reporte de fichas incompletas." });
    }
  }

  /* ============================================================
     UI
  ============================================================ */
  if (perfilLoading) {
    return <div className="page"><p style={{color:"var(--text-muted)"}}>Cargando…</p></div>;
  }


  /* (2026-09-24) Volver a ver todo sin ir borrando filtro por filtro. */
  const hayFiltros = filtroSKU !== "" || filtroProducto !== "" || filtroCategoria !== "" || filtroMarcas.length > 0 || filtroEstado !== "" || filtroSkuAsignado !== "" || filtroPeso !== "" || filtroMedidas !== "" || filtroPrecio !== "";
  function limpiarFiltros() {
    setFiltroSKU("");
    setFiltroProducto("");
    setFiltroCategoria("");
    setFiltroMarcas([]);
    setFiltroEstado("");
    setFiltroSkuAsignado("");
    setFiltroPeso("");
    setFiltroMedidas("");
    setFiltroPrecio("");
  }

  return (
    <div className="page">
      {toast && (
        <Toast type={toast.type} message={toast.message} onClose={() => setToast(null)} />
      )}

      {/* HEADER */}
      <div className="page-header">
        <h1 className="page-title">Productos</h1>
        <div className="btn-row">
          {(rolNorm === "admin" || rolNorm === "jefe_ventas") && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={exportarProductos}
              style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
              title="Descargar el listado en Excel (respeta los filtros actuales)"
            >
              <Download size={14} /> Exportar Excel
            </button>
          )}
          {(rolNorm === "admin" || rolNorm === "jefe_ventas") && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setCargaMasivaOpen(true)}
              style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
            >
              <Upload size={14} /> Carga Masiva
            </button>
          )}
          {(rolNorm === "admin" || rolNorm === "jefe_ventas") && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setHistorialOpen(true)}
              title="Ver las cargas masivas anteriores y deshacerlas"
              style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
            >
              <History size={14} /> Historial de cargas
            </button>
          )}
          {/* (2026-10-07) Fichas técnicas de los productos filtrados (solo los
              que tienen la ficha completa) en un ZIP. */}
          <BotonDescargarFichas
            productos={productosFiltrados.filter(fichaTecnicaCompleta)}
            nombreZip={`fichas-tecnicas-${new Date().toISOString().slice(0, 10)}`}
            etiqueta="Descargar fichas"
            className="btn btn-secondary"
            titulo="Descargar en un ZIP las fichas técnicas de los productos filtrados que tienen la ficha completa"
            onAviso={(tipo, mensaje) => setToast({ type: tipo, message: mensaje })}
          />
          {/* (2026-11-05) Reporte Excel de los productos con SKU cuya ficha técnica está incompleta. */}
          <button
            type="button"
            className="btn btn-secondary btn-reporte-sin-ficha"
            onClick={exportarSinFicha}
            disabled={conSkuSinFicha.length === 0}
            style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
            title={
              conSkuSinFicha.length
                ? `Descargar en Excel los ${conSkuSinFicha.length} productos filtrados que tienen SKU pero la ficha técnica incompleta, con los campos que le faltan a cada uno`
                : "Con el filtro actual no hay productos con SKU y ficha técnica incompleta"
            }
          >
            <FileWarning size={14} /> Sin ficha completa{conSkuSinFicha.length ? ` (${conSkuSinFicha.length})` : ""}
          </button>
          {/* (2026-10-07) Transitorios sin SKU y demás productos que aún no están en Bsale. */}
          {rolNorm === "admin" && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setPendientesBsaleOpen(true)}
              title="Enviar a Bsale los productos que aún no están allá (transitorios sin SKU incluidos)"
              style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
            >
              <CloudUpload size={14} /> Pendientes en Bsale
            </button>
          )}
          {!soloVer && (
            <Link to="/productos/nuevo" className="btn btn-primary">
              + Crear Producto
            </Link>
          )}
        </div>
      </div>
      {pendientesBsaleOpen && <EnviarPendientesBsale onCerrar={() => setPendientesBsaleOpen(false)} />}

      {/* (2026-11-17) Secciones de Productos: el catálogo y «Actualización de precios» (el costo y
          los precios ya no se cambian en la ficha del producto). */}
      <SeccionesProductos activa="catalogo" conPrecios={puedeActualizarPrecios} />

      {/* FILTROS */}
      <div className="filter-bar" style={{zIndex: 20, position: "relative"}}>
        <div className="filter-field">
          <label className="filter-label">SKU</label>
          <input
            className="input"
            placeholder="SKU, SKU Marca o código de barras…"
            title="Busca por SKU, por SKU Marca (el código del fabricante) o por código de barras"
            value={filtroSKU}
            onChange={(e) => setFiltroSKU(e.target.value)}
          />
        </div>

        <div className="filter-field" style={{flex: 2, minWidth: 200}}>
          <label className="filter-label">Producto</label>
          <input
            className="input"
            placeholder="Filtrar por Producto…"
            value={filtroProducto}
            onChange={(e) => setFiltroProducto(e.target.value)}
          />
        </div>

        <div className="filter-field">
          <label className="filter-label">Categoría</label>
          <DropdownSelect
            value={filtroCategoria}
            onChange={setFiltroCategoria}
            minWidth={200}
            style={{ width: "100%" }}
            options={[{ value: "", label: "Todas las Categorías" }, ...categoriasUnicas.map((cat) => ({ value: cat, label: cat }))]}
          />
        </div>

        <div className="filter-field" style={{flex: 2, minWidth: 180}}>
          <label className="filter-label">Marca</label>
          <Select
            isMulti
            options={marcasDisponibles}
            value={filtroMarcas}
            onChange={(val) => setFiltroMarcas(val || [])}
            placeholder="Todas las marcas…"
            classNamePrefix="react-select"
            styles={{
              control: (base) => ({
                ...base,
                minHeight: "36px",
                height: "36px",
                borderColor: "var(--border-strong)",
                borderRadius: "var(--radius)",
                fontSize: "13.5px",
                boxShadow: "none",
              }),
              valueContainer: (base) => ({ ...base, padding: "0 10px" }),
              indicatorsContainer: (base) => ({ ...base, height: "36px" }),
              menu: (base) => ({ ...base, zIndex: 50 }),
            }}
          />
        </div>

        <div className="filter-field">
          <label className="filter-label">Estado</label>
          <DropdownSelect
            value={filtroEstado}
            onChange={setFiltroEstado}
            minWidth={190}
            style={{ width: "100%" }}
            options={[
              { value: "", label: "Todos los estados" },
              { value: "Activo", label: "Activo" },
              { value: "Inactivo", label: "Inactivo" },
              { value: "Transitorio", label: "Transitorio" },
              { value: "Temporal", label: "Temporal", detalle: "De otra casa dental (pedido del portal)" },
              { value: "Pendiente Aprobación", label: "Pendiente Aprobación" },
            ]}
          />
        </div>

        <div className="filter-field" title="Productos con o sin SKU asignado">
          <label className="filter-label">SKU asignado</label>
          <DropdownSelect
            value={filtroSkuAsignado}
            onChange={setFiltroSkuAsignado}
            minWidth={140}
            style={{ width: "100%" }}
            options={[{ value: "", label: "Todos" }, { value: "con", label: "Con SKU" }, { value: "sin", label: "Sin SKU" }]}
          />
        </div>

        <div className="filter-field" title="Peso (kg) informado: se usa para el cálculo de flete">
          <label className="filter-label">Peso</label>
          <DropdownSelect
            value={filtroPeso}
            onChange={setFiltroPeso}
            minWidth={140}
            style={{ width: "100%" }}
            options={[{ value: "", label: "Todos" }, { value: "con", label: "Con peso" }, { value: "sin", label: "Sin peso" }]}
          />
        </div>

        <div className="filter-field" title="Medidas completas (largo, ancho y alto): si falta una, cuenta como sin medidas">
          <label className="filter-label">Medidas</label>
          <DropdownSelect
            value={filtroMedidas}
            onChange={setFiltroMedidas}
            minWidth={150}
            style={{ width: "100%" }}
            options={[{ value: "", label: "Todas" }, { value: "con", label: "Con medidas" }, { value: "sin", label: "Sin medidas" }]}
          />
        </div>

        {/* (2026-11-05) Alerta de actualización de precio */}
        <div className="filter-field filtro-precio-actualizado" title="Productos cuyo costo o lista de precios cambió hace poco">
          <label className="filter-label">Precio actualizado</label>
          <DropdownSelect
            value={filtroPrecio}
            onChange={setFiltroPrecio}
            minWidth={170}
            style={{ width: "100%" }}
            options={[{ value: "", label: "Todos" }, { value: "7", label: "Últimos 7 días", color: "#d97706" }, { value: "30", label: "Últimos 30 días" }]}
          />
        </div>
        <BotonLimpiarFiltros hay={hayFiltros} onLimpiar={limpiarFiltros} />
      </div>

      {/* Contador de resultados: cuántos matchean el filtro y sobre qué total. */}
      <div style={{ fontSize: 12, color: "var(--text-muted)", fontWeight: 600, margin: "10px 2px 6px" }}>
        {productosFiltrados.length.toLocaleString("es-CL")} producto{productosFiltrados.length === 1 ? "" : "s"}
        {productosFiltrados.length !== productos.length && ` (de ${productos.length.toLocaleString("es-CL")})`}
      </div>

      {/* TABLA */}
      <div className="table-wrap">
        <div className="table-scroll" style={{maxHeight: 760}}>
          <table className="data-table tabla-compacta productos-table" style={{tableLayout: "fixed", width: "100%", minWidth: 880}}>
            {/* SKU · Producto · Marca · Categoría · Formato · Precio Neto ·
                Precio Bruto · Acciones. Sin comentarios inline dentro del
                colgroup: el espacio antes de {} genera un text node inválido
                como hijo de <colgroup> (warning de hidratación de React).
                (2026-10-07) Sumaban 1340px: en un notebook de 13" había que
                desplazarse de lado. Producto absorbe el sobrante y bajo 1440px
                Formato y Precio Bruto pasan a ir dentro de Producto y Neto
                (anchos en styles.css, .productos-table). */}
            <colgroup>
              <col className="pc-sku" />
              <col />
              <col className="pc-marca" />
              <col className="pc-categoria" />
              <col className="pc-formato col-formato" />
              <col className="pc-precio" />
              <col className="pc-precio col-bruto" />
              <col className="pc-acciones" />
            </colgroup>
            <thead>
              <tr>
                <th style={{cursor:"pointer", userSelect:"none"}} onClick={() => toggleSort("sku")}>
                  SKU{sortIndicator("sku")}
                </th>
                <th style={{cursor:"pointer", userSelect:"none"}} onClick={() => toggleSort("nombre")}>
                  Producto{sortIndicator("nombre")}
                </th>
                <th style={{cursor:"pointer", userSelect:"none"}} onClick={() => toggleSort("marca")}>
                  Marca{sortIndicator("marca")}
                </th>
                <th style={{cursor:"pointer", userSelect:"none"}} onClick={() => toggleSort("categoria")}>
                  Categoría{sortIndicator("categoria")}
                </th>
                <th className="col-formato" style={{cursor:"pointer", userSelect:"none"}} onClick={() => toggleSort("formato")}>
                  Formato{sortIndicator("formato")}
                </th>
                <th style={{ userSelect: "none", padding: 0 }}>
                  <div style={{ display: "flex", flexDirection: "column", gap: 0, lineHeight: 1.15 }}>
                    <span
                      onClick={() => toggleSort("precio")}
                      style={{ cursor: "pointer" }}
                    >
                      Precio Neto{sortIndicator("precio")}
                    </span>
                    <DropdownSelect
                      value={listaPrecio}
                      onChange={setListaPrecio}
                      className="selector-lista-precio"
                      minWidth={120}
                      title="Elegir qué lista de precios mostrar"
                      style={{
                        marginTop: 2,
                        padding: 0,
                        border: "none",
                        background: "transparent",
                        fontSize: 11,
                        fontWeight: 600,
                        textTransform: "none",
                        letterSpacing: 0,
                        width: "fit-content",
                        gap: 3,
                        height: "auto",
                      }}
                      options={[{ value: "lista1", label: "Lista 1" }, { value: "lista2", label: "Lista 2" }, { value: "lista3", label: "Lista 3" }]}
                    />
                  </div>
                </th>
                <th className="col-bruto">Precio Bruto</th>
                <th>Acciones</th>
              </tr>
            </thead>

            <tbody>
              {productosFiltrados.map((p) => {
                const precioNormal = getPrecioPorLista(p, listaPrecio);
                const precioCampania = campaignPriceBySku.get(p.sku);
                // La campaña por producto manda; si no hay, la de margen que
                // alcance a su marca/categoría en la lista que se está mirando.
                const porMargen =
                  precioCampania == null ? precioCampanaMargen(p, listaPrecio, campanasMargen) : null;
                const fichaCompleta = fichaTecnicaCompleta(p);

                return (
                  <tr key={p.id}>
                    <td style={{whiteSpace:"nowrap", overflow:"hidden", textOverflow:"ellipsis"}}>{p.sku}<SkuMarcaCalce producto={p} texto={filtroSKU} /></td>
                    <td style={{whiteSpace:"nowrap", overflow:"hidden", textOverflow:"ellipsis"}} title={p.nombre}>
                      {p.nombre}
                      {p.formato && <div className="productos-inline truncar" style={{fontSize: 11.5, color: "var(--text-muted)"}}>{p.formato}</div>}
                    </td>
                    <td style={{whiteSpace:"nowrap", overflow:"hidden", textOverflow:"ellipsis"}}>{p.marca || "—"}</td>
                    <td style={{whiteSpace:"nowrap", overflow:"hidden", textOverflow:"ellipsis"}}>{p.categoria}</td>
                    <td className="col-formato" style={{whiteSpace:"nowrap", overflow:"hidden", textOverflow:"ellipsis"}}>{p.formato}</td>
                    <td style={{fontWeight: 600}}>
                      <div style={{lineHeight: 1.4}}>
                        <div>${precioNormal.toLocaleString("es-CL")}</div>
                        {precioCampania != null && (
                          <div style={{fontSize: 12, color: "#15803d"}}>
                            ${Number(precioCampania).toLocaleString("es-CL")}{" "}
                            <span style={{fontSize: 11, fontWeight: 500}}>(Campaña)</span>
                          </div>
                        )}
                        {porMargen && (
                          <div style={{fontSize: 12, color: "#15803d"}} title={`Campaña de margen «${porMargen.campana.nombre}»`}>
                            ${porMargen.precio.toLocaleString("es-CL")}{" "}
                            <span style={{fontSize: 11, fontWeight: 500}}>(Margen {Number(porMargen.campana.margen_pct).toLocaleString("es-CL")}%)</span>
                          </div>
                        )}
                        <div className="productos-inline" style={{fontSize: 11.5, fontWeight: 500, color: "var(--text-soft)"}}>
                          ${Math.round(precioNormal * 1.19).toLocaleString("es-CL")} c/IVA
                        </div>
                        {p.precio_actualizado_at && (
                          <div
                            className={diasDesdePrecio(p) <= 7 ? "precio-reciente" : undefined}
                            title={tituloCambioPrecio(p, cambiosPrecio.get(p.id))}
                            style={
                              diasDesdePrecio(p) <= 7
                                ? { fontSize: 11, fontWeight: 700, color: "#b45309", background: "#fef3c7", borderRadius: 6, padding: "1px 6px", width: "fit-content", marginTop: 2 }
                                : { fontSize: 11, fontWeight: 400, color: "var(--text-muted)" }
                            }
                          >
                            Act. {new Date(p.precio_actualizado_at).toLocaleDateString("es-CL", { day: "2-digit", month: "2-digit", year: "numeric" })}
                          </div>
                        )}
                      </div>
                    </td>


                    <td className="col-bruto" style={{fontWeight: 600}}>
                      {/* Punto 34: bruto (neto × 1.19) — IVA incluido */}
                      <div style={{lineHeight: 1.4}}>
                        <div>${Math.round(precioNormal * 1.19).toLocaleString("es-CL")}</div>
                        {precioCampania != null && (
                          <div style={{fontSize: 12, color: "#15803d"}}>
                            ${Math.round(Number(precioCampania) * 1.19).toLocaleString("es-CL")}{" "}
                            <span style={{fontSize: 11, fontWeight: 500}}>(Campaña)</span>
                          </div>
                        )}
                        {porMargen && (
                          <div style={{fontSize: 12, color: "#15803d"}}>
                            ${Math.round(porMargen.precio * 1.19).toLocaleString("es-CL")}{" "}
                            <span style={{fontSize: 11, fontWeight: 500}}>(Margen)</span>
                          </div>
                        )}
                      </div>
                    </td>

                    <td style={{textAlign: "right"}}>
                      <div className="btn-row" style={{justifyContent: "flex-end", flexWrap: "nowrap", gap: 4}}>
                        <button
                          type="button"
                          onClick={() => descargarFicha(p)}
                          className="btn btn-ghost btn-sm"
                          disabled={generandoFichaId === p.id}
                          title={
                            fichaCompleta
                              ? "Ficha técnica completa — descargar PDF"
                              : "Ficha técnica INCOMPLETA (faltan campos): las cotizaciones con este producto no generan su PDF hasta completarla. Descargar la ficha como está (PDF)"
                          }
                          style={
                            fichaCompleta
                              ? {
                                  background: "linear-gradient(135deg, #f59e0b, #f97316)",
                                  color: "#fff",
                                  borderColor: "#f59e0b",
                                  fontWeight: 700,
                                  boxShadow: "0 2px 9px -2px rgba(245,158,11,.7)",
                                }
                              : // (2026-11-03) Incompleta en rojo, para distinguirla a primera vista.
                                { background: "#fef2f2", color: "#b91c1c", borderColor: "#fca5a5" }
                          }
                        >
                          <FileDown size={14} />
                          <span className="productos-ficha-texto">{generandoFichaId === p.id ? "Generando…" : "Ficha"}</span>
                        </button>
                        {!soloVer && (
                          <Link
                            to={`/productos/editar/${p.id}`}
                            className="btn btn-secondary btn-sm"
                          >
                            Editar
                          </Link>
                        )}
                        {rolNorm !== "ventas" && !soloVer && (
                          <MenuAccionesProducto
                            producto={p}
                            onToggleEstado={toggleEstadoActivo}
                            onEliminar={solicitarEliminacion}
                          />
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}

              {productosFiltrados.length === 0 && (
                <tr>
                  <td colSpan="8" style={{textAlign: "center", color: "var(--text-muted)", padding: "32px 16px"}}>
                    No hay productos que coincidan con el filtro.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <ConfirmModal
        open={modalOpen}
        title="Confirmar eliminación"
        message={`¿Seguro que deseas eliminar el producto "${productoAEliminar?.nombre}"?`}
        onCancel={() => setModalOpen(false)}
        onConfirm={eliminarDefinitivo}
      />

      {cargaMasivaOpen && (
        <CargaMasivaProductosModal
          onClose={() => setCargaMasivaOpen(false)}
          onSuccess={() => { setCargaMasivaOpen(false); cargar(); }}
          onToast={setToast}
        />
      )}

      {historialOpen && (
        <HistorialCargasModal
          esAdmin={rolNorm === "admin"}
          onClose={() => setHistorialOpen(false)}
          onRevertido={() => cargar()}
          onToast={setToast}
        />
      )}
    </div>
  );
}

/* ============================================================
   Modal: Carga Masiva de Productos (Punto 37)
   ─ Acepta .xlsx, .xls o .csv
   ─ Match por SKU; si no existe → crea (upsert)
   ─ Campos editables: sku, sku_marca, nombre, categoria, marca, formato,
     costo (Costo 1), costo2 (Costo 2), lista1, lista2, estado, peso (kg), alto/largo/ancho (cm)
============================================================ */
/* (2026-12-02) La lectura y la revisión de la planilla viven en
   src/lib/cargaProductos.js: títulos alternativos («Producto», «Lista 1»,
   «Pesos»…), columnas que no se cargan, estados que no existen (columnas
   corridas) y precios bajo el costo. */
const NOMBRE_COLUMNA_CARGA = { sku: "SKU", sku_marca: "SKU de marca", nombre: "Nombre", categoria: "Categoría", marca: "Marca", formato: "Formato", costo: "Costo 1", costo2: "Costo 2", lista1: "Lista 1", lista2: "Lista 2", estado: "Estado", peso: "Peso", alto: "Alto", largo: "Largo", ancho: "Ancho" };
const REVISION_VACIA = { reconocidas: [], ignoradas: [], faltantes: [], estadosInvalidos: [], bajoCosto: [] };

function CargaMasivaProductosModal({ onClose, onSuccess, onToast }) {
  const [archivo, setArchivo] = useState(null);
  const [filas, setFilas] = useState([]);
  const [duplicados, setDuplicados] = useState([]);
  // Lo que se le muestra a quien carga antes de importar.
  const [revision, setRevision] = useState(REVISION_VACIA);
  // Hay que marcarla para importar con listas de precio menores o iguales al costo.
  const [aceptaBajoCosto, setAceptaBajoCosto] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [resumen, setResumen] = useState(null);
  /* (2026-12-10) Punto 17: «Simular» antes de cargar. El servidor revisa fila
     por fila con las mismas reglas de la carga real, sin escribir nada. Solo
     con la simulación vigente del MISMO archivo se habilita «Cargar». */
  const [sim, setSim] = useState(null); // { clave, datos }
  const [simulando, setSimulando] = useState(false);
  const [numerosFila, setNumerosFila] = useState([]);
  const [valoresIgnorados, setValoresIgnorados] = useState([]);
  const [verSim, setVerSim] = useState("problemas");
  const claveSim = useMemo(
    () => (archivo ? `${archivo.name}|${archivo.size}|${archivo.lastModified}|${JSON.stringify(filas)}` : ""),
    [archivo, filas],
  );
  const simVigente = !!sim && !!claveSim && sim.clave === claveSim;

  async function manejarArchivo(file) {
    if (!file) return;
    setArchivo(file);
    setResumen(null);
    setSim(null);
    setNumerosFila([]);
    setValoresIgnorados([]);
    setDuplicados([]);
    setRevision(REVISION_VACIA);
    setAceptaBajoCosto(false);
    setParsing(true);
    try {
      const XLSX = await import("xlsx");
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: "array" });
      const sheet = wb.Sheets[wb.SheetNames[0]];
      // defval: "" para que columnas vacías vengan como string vacío y se descarten luego.
      const raw = XLSX.utils.sheet_to_json(sheet, { defval: "", raw: false });
      // SKU repetidos, columnas que no se cargan, estados que no existen y
      // precios bajo el costo se avisan ANTES de enviar, para no dejar cargas a medias.
      const leida = leerPlanillaProductos(raw);
      setFilas(leida.filas);
      setDuplicados(leida.duplicados);
      setRevision(leida);
      setNumerosFila(leida.numerosFila || []);
      setValoresIgnorados(leida.valoresIgnorados || []);
    } catch (e) {
      console.error(e);
      onToast?.({ type: "error", message: "No se pudo leer el archivo. ¿Es un .xlsx, .xls o .csv válido?" });
      setFilas([]);
      setDuplicados([]);
      setRevision(REVISION_VACIA);
    } finally {
      setParsing(false);
    }
  }

  // Por qué no se puede importar todavía (null = se puede).
  const bloqueoCarga = revision.estadosInvalidos.length > 0
    ? "La columna Estado trae valores que no son un estado. Revisa el orden de las columnas antes de importar."
    : revision.bajoCosto.length > 0 && !aceptaBajoCosto
      ? "Hay precios menores o iguales al costo. Revísalos o confirma que son correctos."
      : null;

  async function descargarPlantilla() {
    try {
      const XLSX = await import("xlsx");
      const ejemplo = [
        { sku: "EJ-001", sku_marca: "MARCA-123", nombre: "Producto ejemplo", categoria: "Categoría", marca: "Marca", formato: "1 unidad", costo: 1000, costo2: 1100, lista1: 2000, lista2: 2500, estado: "Activo", peso: 0.5, alto: 10, largo: 20, ancho: 15 },
      ];
      const ws = XLSX.utils.json_to_sheet(ejemplo, { header: COLUMNAS_PLANTILLA });
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "Productos");
      XLSX.writeFile(wb, "plantilla_productos.xlsx");
    } catch (e) {
      console.error(e);
      onToast?.({ type: "error", message: "No se pudo generar la plantilla." });
    }
  }

  async function simularCarga() {
    if (filas.length === 0) return;
    setSimulando(true);
    try {
      const datos = await api.post("/productos/bulk-upsert/simular", { rows: filas });
      setSim({ clave: claveSim, datos });
      const r = datos?.resumen || {};
      setVerSim(r.error || r.con_avisos || valoresIgnorados.length ? "problemas" : "todo");
    } catch (e) {
      console.error(e);
      onToast?.({ type: "error", message: e?.message || "No se pudo simular la carga." });
    } finally {
      setSimulando(false);
    }
  }

  async function importar() {
    if (filas.length === 0) return;
    if (!simVigente) {
      onToast?.({ type: "error", message: "Primero simula la carga de este archivo." });
      return;
    }
    if (duplicados.length > 0) {
      onToast?.({ type: "error", message: "Hay SKU duplicados en el archivo. Corrígelos antes de importar." });
      return;
    }
    if (bloqueoCarga) {
      onToast?.({ type: "error", message: bloqueoCarga });
      return;
    }
    setEnviando(true);
    try {
      // El nombre del archivo va al historial: es lo que permite reconocer
      // después cuál fue la carga que hay que deshacer.
      const res = await api.post("/productos/bulk-upsert", { rows: filas, archivo: archivo?.name || "" });
      setResumen(res);
      if (res.errores?.length > 0) {
        onToast?.({ type: "info", message: `Importado con ${res.errores.length} errores. Revisa el detalle.` });
      } else {
        onToast?.({
          type: "success",
          message: `Listo: ${res.creados} creados, ${res.actualizados} actualizados.${res.bsale_en_cola ? ` Los ${res.bsale_en_cola} productos nuevos se están creando en Bsale en segundo plano.` : ""}${res.precios_cambiados ? ` ${res.precios_cambiados} producto${res.precios_cambiados === 1 ? " cambió" : "s cambiaron"} de precio (el equipo recibe el aviso)${res.bsale_precios_en_cola ? ` y ${res.bsale_precios_en_cola === 1 ? "su precio se está enviando" : "sus precios se están enviando"} a Bsale` : ""}.` : ""}`,
        });
      }
    } catch (e) {
      console.error(e);
      onToast?.({ type: "error", message: e?.message || "Error al importar." });
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(15,23,42,0.45)",
        zIndex: 9999,
        display: "flex",
        alignItems: "flex-start",
        justifyContent: "center",
        padding: "5vh 16px",
        overflowY: "auto",
        pointerEvents: "auto",
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !enviando) onClose();
      }}
    >
      <div
        style={{
          background: "var(--surface, #fff)",
          borderRadius: 12,
          padding: "22px 24px",
          width: sim ? "min(900px, 100%)" : "min(640px, 100%)",
          boxShadow: "0 20px 50px rgba(0,0,0,0.25)",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
          <h3 style={{ margin: 0, fontSize: 18, fontWeight: 600 }}>Carga Masiva de Productos</h3>
          <button type="button" onClick={onClose} disabled={enviando} style={{ background: "transparent", border: "none", cursor: "pointer", padding: 4 }}>
            <X size={18} />
          </button>
        </div>
        <p style={{ fontSize: 13, color: "var(--text-muted, #64748b)", marginTop: 2, marginBottom: 16 }}>
          Sube un archivo .xlsx o .csv. El match es por <strong>SKU</strong>: si existe se actualiza, si no se crea.
          Las celdas vacías no sobrescriben los valores actuales. Primero <strong>Simular</strong> (no guarda nada: muestra
          duplicados, errores y qué se crea o actualiza) y después <strong>Cargar</strong>.
        </p>

        <div style={{ display: "flex", gap: 8, marginBottom: 14, flexWrap: "wrap" }}>
          <button type="button" onClick={descargarPlantilla} className="btn btn-ghost btn-sm" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <Download size={14} /> Descargar plantilla
          </button>
        </div>

        <label
          style={{
            display: "block",
            border: "2px dashed var(--border, #cbd5e1)",
            borderRadius: 10,
            padding: "20px 16px",
            textAlign: "center",
            cursor: "pointer",
            background: archivo ? "#f0fdfa" : "var(--bg, #f8fafc)",
            transition: "background 0.15s",
          }}
        >
          <input
            type="file"
            accept=".xlsx,.xls,.csv"
            onChange={(e) => { manejarArchivo(e.target.files?.[0]); e.target.value = ""; }}
            style={{ display: "none" }}
            disabled={enviando || simulando}
          />
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 6 }}>
            <Upload size={22} color="var(--primary, #28aeb1)" />
            <span style={{ fontSize: 14, fontWeight: 500 }}>
              {archivo ? archivo.name : "Haz clic o arrastra el archivo aquí"}
            </span>
            <span style={{ fontSize: 11, color: "var(--text-muted, #64748b)" }}>
              Columnas reconocidas: {COLUMNAS_PLANTILLA.join(", ")}
            </span>
          </div>
        </label>

        {parsing && <p style={{ fontSize: 12, marginTop: 10 }}>Procesando archivo…</p>}

        {archivo && !parsing && (
          <p style={{ fontSize: 13, marginTop: 12 }}>
            <strong>{filas.length}</strong> {filas.length === 1 ? "fila lista" : "filas listas"} para importar
            {filas.length === 0 && " — ¿el archivo tiene la columna SKU?"}
          </p>
        )}

        {!parsing && duplicados.length > 0 && (
          <div style={{ marginTop: 10, padding: "10px 12px", background: "#fef2f2", border: "1px solid #fecaca", borderRadius: 8, fontSize: 13 }}>
            <div style={{ color: "#b91c1c", fontWeight: 600, display: "flex", alignItems: "center", gap: 6 }}>
              <AlertCircle size={15} /> {duplicados.length} SKU{duplicados.length === 1 ? "" : "s"} duplicado{duplicados.length === 1 ? "" : "s"} en el archivo
            </div>
            <p style={{ margin: "6px 0 8px", color: "#7f1d1d" }}>
              La base no permite SKU repetido. Corrige estos códigos en el archivo y vuelve a subirlo:
            </p>
            <ul style={{ margin: "0 0 0 18px", color: "#7f1d1d" }}>
              {duplicados.slice(0, 20).map((d) => (
                <li key={d.sku} style={{ marginBottom: 4 }}>
                  <strong>{d.sku}</strong> ({d.nombres.length}×): {d.nombres.slice(0, 3).join(" · ")}
                  {d.nombres.length > 3 ? " · …" : ""}
                </li>
              ))}
            </ul>
            {duplicados.length > 20 && (
              <p style={{ margin: "6px 0 0", color: "#7f1d1d" }}>…y {duplicados.length - 20} más.</p>
            )}
          </div>
        )}

        {/* (2026-12-02) Qué columnas del archivo se van a cargar y cuáles no. */}
        {archivo && !parsing && !resumen && filas.length > 0 && (
          <div className="carga-columnas" style={{ marginTop: 10, padding: "10px 12px", background: "var(--bg, #f8fafc)", border: "1px solid var(--border, #e2e8f0)", borderRadius: 8, fontSize: 12.5, lineHeight: 1.5 }}>
            <div>
              <strong>Se cargan {revision.reconocidas.length} columnas:</strong>{" "}
              {revision.reconocidas.map((c) => NOMBRE_COLUMNA_CARGA[c.clave] || c.clave).join(", ")}
            </div>
            {revision.faltantes.length > 0 && (
              <div style={{ color: "var(--text-muted, #64748b)" }}>
                No vienen en el archivo (no se tocan): {revision.faltantes.map((c) => NOMBRE_COLUMNA_CARGA[c] || c).join(", ")}
              </div>
            )}
            {revision.ignoradas.length > 0 && (
              <div className="carga-ignoradas" style={{ marginTop: 6, color: "#92400e", fontWeight: 600, display: "flex", alignItems: "flex-start", gap: 6 }}>
                <AlertCircle size={15} style={{ flexShrink: 0, marginTop: 2 }} />
                <span>
                  {revision.ignoradas.length === 1 ? "Esta columna del archivo NO se va a cargar" : "Estas columnas del archivo NO se van a cargar"} (no se reconoce el título): {revision.ignoradas.map((t) => `«${t}»`).join(", ")}.
                  <span style={{ fontWeight: 400 }}> Usa los títulos de la plantilla.</span>
                </span>
              </div>
            )}
          </div>
        )}

        {!parsing && !resumen && revision.estadosInvalidos.length > 0 && (
          <div className="carga-estados" style={{ marginTop: 10, padding: "10px 12px", background: "#fef2f2", border: "1px solid #fecaca", borderRadius: 8, fontSize: 13 }}>
            <div style={{ color: "#b91c1c", fontWeight: 600, display: "flex", alignItems: "center", gap: 6 }}>
              <AlertCircle size={15} /> La columna Estado trae {revision.estadosInvalidos.length === 1 ? "un valor que no es un estado" : `${revision.estadosInvalidos.length} valores que no son un estado`}
            </div>
            <p style={{ margin: "6px 0 0", color: "#7f1d1d" }}>
              Por ejemplo {revision.estadosInvalidos.slice(0, 3).map((e) => `${e.sku}: «${e.valor}»`).join(" · ")}. Los estados son {ESTADOS_PRODUCTO.join(", ")}.
              Lo más probable es que las columnas estén en otro orden que sus títulos (un precio quedó bajo «estado»): corrige el archivo y vuelve a subirlo.
            </p>
          </div>
        )}

        {!parsing && !resumen && revision.bajoCosto.length > 0 && (
          <div className="carga-bajo-costo" style={{ marginTop: 10, padding: "10px 12px", background: "#fffbeb", border: "1px solid #fde68a", borderRadius: 8, fontSize: 13 }}>
            <div style={{ color: "#92400e", fontWeight: 600, display: "flex", alignItems: "center", gap: 6 }}>
              <AlertCircle size={15} /> {revision.bajoCosto.length} {revision.bajoCosto.length === 1 ? "producto con un precio menor o igual al costo" : "productos con un precio menor o igual al costo"}
            </div>
            <p style={{ margin: "6px 0 8px", color: "#78350f" }}>
              {revision.bajoCosto.slice(0, 3).map((b) => `${b.sku}: ${b.costo == null ? "" : `Costo 1 ${Number(b.costo).toLocaleString("es-CL")}, `}${b.costo2 == null ? "" : `Costo 2 ${Number(b.costo2).toLocaleString("es-CL")}, `}Lista 1 ${b.lista1 == null ? "—" : Number(b.lista1).toLocaleString("es-CL")}, Lista 2 ${b.lista2 == null ? "—" : Number(b.lista2).toLocaleString("es-CL")}`).join(" · ")}
              {revision.bajoCosto.length > 3 ? ` · y ${revision.bajoCosto.length - 3} más` : ""}. Suele pasar cuando una columna quedó corrida.
            </p>
            <label style={{ display: "inline-flex", alignItems: "center", gap: 8, color: "#78350f", cursor: "pointer" }}>
              <input type="checkbox" checked={aceptaBajoCosto} onChange={(e) => setAceptaBajoCosto(e.target.checked)} disabled={enviando} />
              Los revisé: esos precios son correctos
            </label>
          </div>
        )}

        {sim && simVigente && !resumen && (
          <SimulacionCargaProductos
            datos={sim.datos}
            numerosFila={numerosFila}
            valoresIgnorados={valoresIgnorados}
            ver={verSim}
            setVer={setVerSim}
            archivo={archivo?.name || ""}
            onToast={onToast}
          />
        )}

        {resumen && (
          <div style={{ marginTop: 14, padding: "10px 12px", background: "#f1f5f9", borderRadius: 8, fontSize: 13 }}>
            <div>✅ Creados: <strong>{resumen.creados}</strong></div>
            <div>🔄 Actualizados: <strong>{resumen.actualizados}</strong></div>
            <div>⚠️ Ignorados (sin SKU): <strong>{resumen.ignorados}</strong></div>
            {resumen.errores?.length > 0 && (
              <details style={{ marginTop: 8 }}>
                <summary style={{ cursor: "pointer", color: "#b91c1c" }}>
                  {resumen.errores.length} {resumen.errores.length === 1 ? "error" : "errores"}
                </summary>
                <ul style={{ margin: "6px 0 0 18px", fontSize: 12 }}>
                  {resumen.errores.slice(0, 20).map((e, i) => <li key={i}>{e}</li>)}
                </ul>
              </details>
            )}
          </div>
        )}

        <div style={{ display: "flex", justifyContent: "flex-end", alignItems: "center", gap: 8, marginTop: 18, flexWrap: "wrap" }}>
          {!resumen && archivo && filas.length > 0 && !simVigente && (
            <span style={{ fontSize: 12, color: "var(--text-muted, #64748b)", marginRight: "auto" }}>
              Simula primero: la carga se habilita con la simulación de este archivo.
            </span>
          )}
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} disabled={enviando || simulando}>
            {resumen ? "Cerrar" : "Cancelar"}
          </button>
          {!resumen && (
            <button
              type="button"
              className={simVigente ? "btn btn-secondary btn-sm" : "btn btn-primary btn-sm"}
              onClick={simularCarga}
              disabled={filas.length === 0 || enviando || simulando || parsing}
              title="Revisa el archivo contra el catálogo sin guardar nada: duplicados, errores y qué se crea o actualiza"
            >
              {simulando ? "Simulando…" : simVigente ? "Volver a simular" : "Simular"}
            </button>
          )}
          {!resumen && (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={importar}
              disabled={filas.length === 0 || enviando || simulando || !simVigente || duplicados.length > 0 || !!bloqueoCarga}
              title={!simVigente ? "Primero simula la carga de este archivo" : duplicados.length > 0 ? "Corrige los SKU duplicados antes de importar" : bloqueoCarga || undefined}
            >
              {enviando ? "Cargando…" : `Cargar ${filas.length || ""}`}
            </button>
          )}
          {resumen && (
            <button type="button" className="btn btn-primary btn-sm" onClick={onSuccess}>
              Refrescar lista
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/* (2026-12-10) Resultado de «Simular» en la carga masiva (punto 17 del lote
   del 2026-12-10): resumen y tabla fila por fila. Nada de esto está guardado. */
const ACCION_SIM = {
  crear: { texto: "Se crea", fondo: "#ecfdf5", color: "#047857" },
  actualizar: { texto: "Se actualiza", fondo: "#eff6ff", color: "#1d4ed8" },
  sin_cambios: { texto: "Queda igual", fondo: "#f1f5f9", color: "#475569" },
  error: { texto: "No se carga", fondo: "#fef2f2", color: "#b91c1c" },
  ignorada: { texto: "Se ignora", fondo: "#f1f5f9", color: "#64748b" },
};
const MAX_FILAS_SIM = 200;
const valorSim = (campo, v) => (v == null || v === "" ? "vacío" : ["costo", "costo2", "lista1", "lista2"].includes(campo) && Number.isFinite(Number(v)) ? `$${Number(v).toLocaleString("es-CL")}` : String(v));

function SimulacionCargaProductos({ datos, numerosFila, valoresIgnorados, ver, setVer, archivo, onToast }) {
  const r = datos?.resumen || {};
  const filas = useMemo(() => {
    // Las celdas que el navegador no pudo leer como número (no viajan al servidor) se suman como aviso de su fila.
    const ignoradosPorSku = new Map();
    for (const v of valoresIgnorados || []) {
      const k = String(v.sku).trim().toUpperCase();
      ignoradosPorSku.set(k, [...(ignoradosPorSku.get(k) || []), `${NOMBRE_COLUMNA_CARGA[v.columna] || v.columna} «${v.valor}» no es un número: no se carga`]);
    }
    return (datos?.filas || []).map((f) => {
      const extra = ignoradosPorSku.get(String(f.sku).trim().toUpperCase()) || [];
      return { ...f, fila: numerosFila?.[f.posicion] ?? f.posicion + 2, avisos: [...(f.avisos || []), ...extra] };
    });
  }, [datos, numerosFila, valoresIgnorados]);
  const conProblema = (f) => f.accion === "error" || f.avisos.length > 0;
  const visibles = filas.filter((f) => (ver === "problemas" ? conProblema(f) : ver === "todo" ? true : f.accion === ver));
  const problemas = filas.filter(conProblema).length;

  const detalleDe = (f) => {
    const partes = [];
    if (f.motivo) partes.push(f.motivo);
    if (f.accion === "actualizar") partes.push(f.cambios.map((c) => `${NOMBRE_COLUMNA_CARGA[c.campo] || c.campo}: ${valorSim(c.campo, c.antes)} → ${valorSim(c.campo, c.despues)}`).join(" · "));
    return partes;
  };

  async function descargarExcel() {
    try {
      const XLSX = await import("xlsx");
      const filasExcel = filas.map((f) => ({
        Fila: f.fila,
        SKU: f.sku,
        Producto: f.nombre,
        Resultado: ACCION_SIM[f.accion]?.texto || f.accion,
        Detalle: detalleDe(f).join(" · "),
        Avisos: f.avisos.join(" · "),
      }));
      const ws = XLSX.utils.json_to_sheet(filasExcel);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "Simulación");
      XLSX.writeFile(wb, `simulacion_carga_${String(archivo || "productos").replace(/\.[^.]+$/, "")}.xlsx`);
    } catch (e) {
      console.error(e);
      onToast?.({ type: "error", message: "No se pudo generar el Excel de la simulación." });
    }
  }

  const chip = (texto, n, estilo) => (
    <span className="cmp-sim-chip" style={{ background: estilo.fondo, color: estilo.color }}>
      <b>{Number(n || 0).toLocaleString("es-CL")}</b> {texto}
    </span>
  );

  return (
    <div className="cmp-sim">
      <div className="cmp-sim-cabeza">
        <strong>Simulación (no se ha guardado nada)</strong>
        <button type="button" className="btn btn-ghost btn-sm" onClick={descargarExcel} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <Download size={14} /> Excel del detalle
        </button>
      </div>
      <div className="cmp-sim-chips">
        {chip("se crean", r.crear, ACCION_SIM.crear)}
        {chip("se actualizan", r.actualizar, ACCION_SIM.actualizar)}
        {chip("quedan igual", r.sin_cambios, ACCION_SIM.sin_cambios)}
        {chip("no se cargan", r.error, ACCION_SIM.error)}
        {r.con_avisos > 0 || valoresIgnorados?.length ? chip("con avisos", filas.filter((f) => f.avisos.length > 0).length, { fondo: "#fffbeb", color: "#92400e" }) : null}
        {r.duplicados > 0 ? chip(r.duplicados === 1 ? "SKU repetido" : "SKU repetidos", r.duplicados, ACCION_SIM.error) : null}
      </div>
      {r.error > 0 && (
        <p className="cmp-sim-nota">
          Las filas que «no se cargan» se saltan al cargar (las demás sí se cargan). Si prefieres, corrige el archivo, vuelve a subirlo y simula de nuevo.
        </p>
      )}
      <div className="cmp-sim-filtro">
        <DropdownSelect
          value={ver}
          onChange={setVer}
          minWidth={240}
          style={{ width: 260, maxWidth: "100%" }}
          options={[
            { value: "problemas", label: `Errores y avisos (${problemas})` },
            { value: "todo", label: `Todas las filas (${filas.length})` },
            { value: "crear", label: `Se crean (${r.crear || 0})` },
            { value: "actualizar", label: `Se actualizan (${r.actualizar || 0})` },
            { value: "sin_cambios", label: `Quedan igual (${r.sin_cambios || 0})` },
            { value: "error", label: `No se cargan (${r.error || 0})` },
          ]}
        />
      </div>
      {visibles.length === 0 ? (
        <p className="cmp-sim-nota">{ver === "problemas" ? "Sin errores ni avisos: el archivo se ve bien." : "No hay filas en este grupo."}</p>
      ) : (
        <div className="cmp-sim-tabla">
          <table>
            <thead>
              <tr>
                <th>Fila</th>
                <th>SKU</th>
                <th>Producto</th>
                <th>Resultado</th>
                <th>Detalle</th>
              </tr>
            </thead>
            <tbody>
              {visibles.slice(0, MAX_FILAS_SIM).map((f) => {
                const a = ACCION_SIM[f.accion] || ACCION_SIM.ignorada;
                return (
                  <tr key={f.posicion}>
                    <td className="cmp-sim-num">{f.fila}</td>
                    <td className="cmp-sim-sku">{f.sku || "—"}</td>
                    <td>{f.nombre || "—"}</td>
                    <td><span className="cmp-sim-chip" style={{ background: a.fondo, color: a.color }}>{a.texto}</span></td>
                    <td>
                      {detalleDe(f).map((t, i) => <div key={i}>{t}</div>)}
                      {f.avisos.map((t, i) => <div key={`a${i}`} className="cmp-sim-aviso">{t}</div>)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {visibles.length > MAX_FILAS_SIM && (
            <p className="cmp-sim-nota">Se muestran {MAX_FILAS_SIM} de {visibles.length.toLocaleString("es-CL")} filas: el detalle completo está en el Excel.</p>
          )}
        </div>
      )}
    </div>
  );
}

/* ============================================================
   Modal: Historial de cargas masivas + rollback
   ─ Lista las importaciones anteriores con su resultado.
   ─ "Volver a este punto" deshace la carga elegida Y todas las
     posteriores, de la más nueva a la más antigua (si dos cargas
     tocaron el mismo producto, ese orden deja el valor original).
   ─ Revertir es exclusivo de admin: borra y sobrescribe catálogo.
============================================================ */
function fmtFechaHoraCarga(v) {
  if (!v) return "—";
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("es-CL", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

function HistorialCargasModal({ esAdmin, onClose, onRevertido, onToast }) {
  const [cargas, setCargas] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState("");
  const [confirmando, setConfirmando] = useState(null); // carga a revertir
  const [revirtiendo, setRevirtiendo] = useState(false);

  async function cargarHistorial() {
    setCargando(true);
    setError("");
    try {
      setCargas(await api.get("/productos/cargas/historial"));
    } catch (e) {
      setError(e?.message || "No se pudo cargar el historial.");
    } finally {
      setCargando(false);
    }
  }

  useEffect(() => { cargarHistorial(); }, []);

  // Cuántas cargas se van a deshacer si se vuelve a este punto: la elegida más
  // todas las aplicadas posteriores. Se muestra en la confirmación para que no
  // sea una sorpresa.
  const afectadasPor = (carga) => cargas.filter((c) => c.id >= carga.id && c.estado === "aplicada").length;

  async function revertir() {
    if (!confirmando) return;
    setRevirtiendo(true);
    try {
      const r = await api.post(`/productos/cargas/${confirmando.id}/revertir`, {});
      const partes = [
        `${r.revertidas} carga${r.revertidas === 1 ? "" : "s"} deshecha${r.revertidas === 1 ? "" : "s"}`,
        r.productos_restaurados ? `${r.productos_restaurados} producto${r.productos_restaurados === 1 ? "" : "s"} restaurado${r.productos_restaurados === 1 ? "" : "s"}` : "",
        r.productos_borrados ? `${r.productos_borrados} producto${r.productos_borrados === 1 ? "" : "s"} borrado${r.productos_borrados === 1 ? "" : "s"}` : "",
      ].filter(Boolean);
      onToast?.({
        type: r.errores?.length ? "info" : "success",
        message: `${partes.join(" · ")}${r.errores?.length ? ` — con ${r.errores.length} error(es), revisa el detalle.` : ""}`,
      });
      if (r.errores?.length) console.warn("Errores al revertir:", r.errores);
      setConfirmando(null);
      await cargarHistorial();
      onRevertido?.();
    } catch (e) {
      onToast?.({ type: "error", message: e?.message || "No se pudo revertir la carga." });
    } finally {
      setRevirtiendo(false);
    }
  }

  return createPortal(
    <div
      style={{
        position: "fixed", inset: 0, background: "rgba(15,23,42,0.45)", zIndex: 9999,
        display: "flex", alignItems: "flex-start", justifyContent: "center", padding: "5vh 16px", overflowY: "auto",
      }}
      onClick={(e) => { if (e.target === e.currentTarget && !revirtiendo) onClose(); }}
    >
      <div style={{ background: "#fff", borderRadius: 12, width: "min(920px, 100%)", padding: 20, boxShadow: "0 20px 60px rgba(0,0,0,.25)" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 6 }}>
          <h3 style={{ margin: 0, display: "inline-flex", alignItems: "center", gap: 8 }}>
            <History size={18} /> Historial de cargas masivas
          </h3>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} disabled={revirtiendo}>
            <X size={16} />
          </button>
        </div>
        <p style={{ fontSize: 12.5, color: "#64748b", marginTop: 0 }}>
          Volver a un punto deshace esa carga <strong>y todas las posteriores</strong>: los productos que la carga creó se borran y
          los que modificó recuperan sus valores anteriores.
        </p>

        {cargando && <p style={{ fontSize: 13 }}>Cargando…</p>}
        {error && (
          <div style={{ background: "#fef2f2", border: "1px solid #fecaca", color: "#b91c1c", borderRadius: 8, padding: 12, fontSize: 13 }}>
            {error}
          </div>
        )}

        {!cargando && !error && cargas.length === 0 && (
          <p style={{ fontSize: 13, color: "#64748b" }}>
            Todavía no hay cargas registradas. El historial empieza a llenarse con la próxima importación.
          </p>
        )}

        {!cargando && !error && cargas.length > 0 && (
          <div style={{ maxHeight: "60vh", overflow: "auto", border: "1px solid #e2e8f0", borderRadius: 8 }}>
            <table className="table" style={{ width: "100%", fontSize: 13 }}>
              <thead style={{ position: "sticky", top: 0, background: "#f8fafc", zIndex: 1 }}>
                <tr>
                  <th style={{ textAlign: "left" }}>Fecha</th>
                  <th style={{ textAlign: "left" }}>Archivo</th>
                  <th style={{ textAlign: "left" }}>Por</th>
                  <th style={{ textAlign: "right" }}>Creados</th>
                  <th style={{ textAlign: "right" }}>Actualizados</th>
                  <th style={{ textAlign: "left" }}>Estado</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {cargas.map((c) => (
                  <tr key={c.id}>
                    <td style={{ whiteSpace: "nowrap" }}>{fmtFechaHoraCarga(c.created_at)}</td>
                    <td style={{ maxWidth: 200, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={c.archivo || ""}>
                      {c.archivo || "—"}
                    </td>
                    <td style={{ maxWidth: 150, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={c.realizada_por || ""}>
                      {c.realizada_por || "—"}
                    </td>
                    <td style={{ textAlign: "right" }}>{c.creados}</td>
                    <td style={{ textAlign: "right" }}>{c.actualizados}</td>
                    <td>
                      {c.estado === "revertida" ? (
                        <span
                          title={`Revertida${c.revertida_por ? ` por ${c.revertida_por}` : ""}${c.revertida_at ? ` · ${fmtFechaHoraCarga(c.revertida_at)}` : ""}`}
                          style={{ fontSize: 11, fontWeight: 700, padding: "2px 8px", borderRadius: 999, background: "#e5e7eb", color: "#4b5563" }}
                        >
                          Revertida
                        </span>
                      ) : (
                        <span style={{ fontSize: 11, fontWeight: 700, padding: "2px 8px", borderRadius: 999, background: "#dcfce7", color: "#15803d" }}>
                          Aplicada
                        </span>
                      )}
                    </td>
                    <td style={{ textAlign: "right" }}>
                      {c.estado === "aplicada" && esAdmin && (
                        <button
                          type="button"
                          className="btn btn-sm btn-ghost"
                          onClick={() => setConfirmando(c)}
                          title="Devolver el catálogo al estado anterior a esta carga"
                          style={{ display: "inline-flex", alignItems: "center", gap: 5, color: "#b45309", whiteSpace: "nowrap" }}
                        >
                          <Undo2 size={14} /> Volver a este punto
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {!esAdmin && cargas.length > 0 && (
          <p style={{ fontSize: 12, color: "#64748b", marginBottom: 0 }}>
            Solo un administrador puede deshacer una carga.
          </p>
        )}

        {confirmando && (
          <div style={{ marginTop: 14, background: "#fffbeb", border: "1px solid #fde68a", borderRadius: 8, padding: 14 }}>
            <div style={{ fontWeight: 700, color: "#92400e", marginBottom: 6, display: "flex", alignItems: "center", gap: 6 }}>
              <AlertCircle size={16} /> Confirmar vuelta atrás
            </div>
            <p style={{ fontSize: 13, margin: "0 0 10px" }}>
              Se deshará la carga del <strong>{fmtFechaHoraCarga(confirmando.created_at)}</strong>
              {afectadasPor(confirmando) > 1 ? <> y las <strong>{afectadasPor(confirmando) - 1}</strong> cargas posteriores</> : null}.
              Los <strong>{confirmando.creados}</strong> productos creados se borran y los <strong>{confirmando.actualizados}</strong> modificados
              recuperan sus valores previos. Esta acción no se puede deshacer.
            </p>
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setConfirmando(null)} disabled={revirtiendo}>
                Cancelar
              </button>
              <button type="button" className="btn btn-danger btn-sm" onClick={revertir} disabled={revirtiendo}>
                {revirtiendo ? "Revirtiendo…" : "Sí, volver a este punto"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
