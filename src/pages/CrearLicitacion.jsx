// CrearLicitacion.jsx
import React, { useEffect, useMemo, useState, useCallback, useRef } from "react";
import { useLocation } from "react-router-dom";
import { supabase } from "../lib/supabase";
import { api } from "../lib/api";
import { reportarError } from "../lib/monitor";
import Toast from "../components/Toast";
import Select, { components } from "react-select";
import { generarPDFcotizacion } from "../utils/generarPDFcotizacion";
import { calcularLista3, costoDeLista } from "../lib/listas";
import { precioCampanaMargen, campanaDeLinea } from "../lib/campanasMargen";
import ProductoPickerModal from "../components/ProductoPickerModal";
import { EscanerCodigoBarra, limpiarCodigoBarra } from "../components/CampoCodigoBarra";
import ModalValidarTransitorio from "../components/ModalValidarTransitorio";
import CalculadoraFlete from "../components/CalculadoraFlete";
import BotonFichaTecnica from "../components/BotonFichaTecnica";
import BotonEditarProducto from "../components/BotonEditarProducto";
import BotonPreciosAdjudicados from "../components/PreciosAdjudicadosMP";
import BotonDescargarFichas from "../components/BotonDescargarFichas";
import ChipSinFicha from "../components/ChipSinFicha";
import ConfirmModal from "../components/ConfirmModal";
import { CAMPOS_FICHA_TECNICA, fichaTecnicaCompleta, productoDeItem, productosSinFichaDeItems, resumenSinFicha } from "../utils/fichaTecnicaCompleta";

import {
  DndContext,
  closestCenter,
  PointerSensor,
  KeyboardSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  SortableContext,
  verticalListSortingStrategy,
  sortableKeyboardCoordinates,
  arrayMove,
  useSortable,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical, Plus, Minus, Trash2, ChevronUp, ChevronDown, MessageSquare, AlertTriangle, ScanBarcode } from "lucide-react";
import { condicionParaCotizacion } from "../lib/condicionesVenta";
import { leerGiros, tieneGiro } from "../lib/giros";
import { GirosRapidos } from "../components/GirosEditor";
import { escucharProductosActualizados, itemEsDelProducto } from "../lib/productosCanal";
import { REGIONES_CHILE, filtrarOpcionComuna, fleteGratisSanBernardo } from "../constants/regiones";
import CampoFecha from "../components/ui/CampoFecha";
import { calzaSkuMarca, productoPorCodigo, skuMarcaDe } from "../lib/skuProducto";
import { etiquetaOpcionSku } from "../lib/opcionSku";
import { cargarQuiebresActivos, detalleQuiebre, indiceQuiebres, quiebreDeLinea } from "../lib/quiebresStock";

/* ============================================================
   TOOLTIP SOLO PARA PRODUCTO (NO TOCA EL INPUT DEL SELECT)
============================================================ */
const ProductoSingleValue = (props) => {
  return (
    <components.SingleValue
      {...props}
      onMouseEnter={(e) => {
        const rect = e.target.getBoundingClientRect();
        props.selectProps.setTooltip({
          visible: true,
          texto: props.data.label,
          x: rect.left,
          y: rect.bottom,
        });
      }}
      onMouseLeave={() =>
        props.selectProps.setTooltip((t) => ({ ...t, visible: false }))
      }
      style={{ fontSize: "13px", cursor: "default" }}
    >
      {props.children}
    </components.SingleValue>
  );
};

/* ============================================================
   MENULIST LIMITADA
   react-select NO virtualiza: al abrir el menú renderiza TODAS las
   opciones en el DOM. Con catálogos grandes (miles de productos) eso
   agota la memoria del navegador (pantalla "Out of Memory"). Esta
   MenuList renderiza solo las primeras N coincidencias; el resto se
   alcanza escribiendo para filtrar.
============================================================ */
const CAP_OPCIONES_SELECT = 60;

const MenuListLimitada = (props) => {
  const { children } = props;
  if (Array.isArray(children) && children.length > CAP_OPCIONES_SELECT) {
    return (
      <components.MenuList {...props}>
        {children.slice(0, CAP_OPCIONES_SELECT)}
        <div
          style={{
            padding: "8px 12px",
            fontSize: 12,
            color: "#64748b",
            textAlign: "center",
            borderTop: "1px solid #eef1f4",
          }}
        >
          {children.length.toLocaleString("es-CL")} resultados — escribe para
          refinar la búsqueda
        </div>
      </components.MenuList>
    );
  }
  return <components.MenuList {...props}>{children}</components.MenuList>;
};

/* ============================================================
   FORMATEO DE VALORES
============================================================ */
function redondear(valor) {
  const entero = Math.floor(valor);
  const decimal = valor - entero;
  return decimal >= 0.5 ? entero + 1 : entero;
}

function formatear(valor) {
  return Number(valor).toLocaleString("es-CL");
}

/* ============================================================
   ✅ MONTO: separador miles en input (es-CL)
============================================================ */
function soloDigitos(str) {
  return (str ?? "").toString().replace(/[^\d]/g, "");
}

function formatearCLDesdeString(str) {
  const digits = soloDigitos(str);
  if (!digits) return "";
  return Number(digits).toLocaleString("es-CL");
}

function parseMontoCL(str) {
  const digits = soloDigitos(str);
  return Number(digits || 0);
}

function formatPorcentajePresupuesto(pct) {
  const n = Number(pct || 0);
  if (!Number.isFinite(n) || n <= 0) return "0%";
  if (n < 100) {
    const truncado = Math.floor(n * 100) / 100;
    return `${truncado.toFixed(2)}%`;
  }
  return `${n.toFixed(2)}%`;
}

function normalizarVolumenCm3(valor) {
  const n = Number(valor || 0);
  if (!Number.isFinite(n) || n <= 0) return 0;
  /* metro_cubico se guarda SIEMPRE en cm³. Existió aquí una heurística
     «n < 1 → dato antiguo en m³ → ×1.000.000» que quedó obsoleta y dañina:
     verificado contra la base el 2026-08-27, no queda NINGÚN producto en m³
     y sí hay 110 productos chicos (fresas, agujas…) con volumen real menor a
     1 cm³, a los que ese ×1.000.000 les inventaba ~1 m³ por unidad y disparaba
     el peso volumétrico del flete (20.000 agujas → 19.060 m³). */
  return n;
}

/**
 * ✅ FIX: si el producto NO tiene SKU, igual debe devolver precio de lista.
 * - SKU solo se usa para campañas (si existe).
 */
function getPrecioBaseParaSKU(prod, listado, campaignPrices, campanasMargen) {
  if (!prod) return 0;

  const sku = String(prod?.sku ?? "").trim();

  // campaña solo si existe SKU
  const camp = sku ? campaignPrices?.[sku] : null;
  if (camp && camp.precio != null) return Number(camp.precio || 0);

  // (2026-10-01) Campaña de margen por marca/categoría sobre ESTA lista: el
  // precio sale del costo del producto y del margen de la campaña. Va después
  // de la campaña por producto, que es más específica y manda.
  const porMargen = precioCampanaMargen(prod, listado, campanasMargen);
  if (porMargen) return porMargen.precio;

  // Lista 3 se usa para tipo de compra "Licitación 9 a 24 meses".
  // Si el producto tiene Lista 3 explícita usamos ese valor; si no,
  // fallback al factor configurado (ver src/lib/listas.js).
  if (String(listado) === "3") {
    const explicit = Number(prod.lista3 ?? 0);
    if (explicit > 0) return explicit;
    return calcularLista3(prod.lista2);
  }

  // si no hay sku o no hay campaña: usa lista
  return Number(prod[`lista${listado}`] ?? 0);
}

/* ============================================================
   BUSCADOR MEJORADO PARA REACT-SELECT
============================================================ */
function normalizarTexto(str) {
  return (str ?? "")
    .toString()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function filtrarPorTerminos(option, inputValue) {
  const q = normalizarTexto(inputValue);
  if (!q) return true;

  const label = normalizarTexto(option.label);
  const terms = q.split(" ").filter(Boolean);
  if (terms.every((t) => label.includes(t))) return true;
  // (2026-12-30) El selector de SKU encuentra también por SKU Marca.
  if (option.data?.sku_marca && calzaSkuMarca(option.data, inputValue)) return true;

  // (2026-11-12) Pistolear dentro de la línea: los selectores de SKU y de
  // Producto también encuentran por código de barras (la pistola escribe el
  // código y manda Enter, que elige la opción encontrada).
  const barra = option.data?.barra;
  if (!barra) return false;
  const leido = limpiarCodigoBarra(inputValue).toLowerCase();
  return leido.length >= 4 && barra.includes(leido);
}

/* ============================================================
   ESTILOS DEL SELECT
============================================================ */
const customStyles = {
  control: (base) => ({
    ...base,
    minHeight: "40px",
    fontSize: "13px",
    fontFamily: "inherit",
  }),
  valueContainer: (base) => ({
    ...base,
    fontSize: "13px",
    fontFamily: "inherit",
  }),
  input: (base) => ({
    ...base,
    fontSize: "13px",
    fontFamily: "inherit",
    color: "#333",
  }),
  singleValue: (base) => ({
    ...base,
    fontSize: "13px",
    fontFamily: "inherit",
  }),
  option: (base, state) => ({
    ...base,
    fontSize: "13px",
    fontFamily: "inherit",
    background: state.isFocused ? "#1A73E8" : "white",
    color: state.isFocused ? "white" : "#333",
    cursor: "pointer",
  }),
  placeholder: (base) => ({
    ...base,
    fontSize: "13px",
    fontFamily: "inherit",
  }),
  menuPortal: (base) => ({ ...base, zIndex: 99999 }),
};

// (2026-10-16) La lista vive en src/constants/regiones.js (antes había una copia aquí).

// ✅ Opciones React-Select para Región/Comuna
const opcionesRegion = Object.keys(REGIONES_CHILE).map((reg) => ({
  value: reg,
  label: reg,
}));

const opcionesComuna = (regionSeleccionada) =>
  (REGIONES_CHILE[regionSeleccionada] || []).map((c) => ({
    value: c,
    label: c,
  }));

const STORAGE_KEY = "crear_licitacion_draft";
// Estados de producto que se pueden cotizar. (2026-11-19) «Temporal»: de otra casa dental, creado desde un pedido del portal.
const ESTADOS_COTIZABLES = ["Activo", "Transitorio", "Temporal"];

function generarId() {
  if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function crearItemVacio() {
  return {
    id: generarId(),
    sku: "",
    producto: "",
    categoria: "",
    formato: "",
    cantidad: "", // vacío por defecto (no "0")
    precio: 0, // precio base (sin flete)
    costo: 0,
    total: 0,
    observacion: "",
    mostrarObs: false,

    // ✅ NUEVO (Precio Unitario editable)
    precioManual: false,
    precioUnitarioStr: "", // string formateado para input

    // ✅ NUEVO (Costo editable)
    costoManual: false,
    costoStr: "",
  };
}

function SortableItem({ itemId, children, onInsertAfter, canInsertAfter }) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: itemId });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition: isDragging ? undefined : transition,
    willChange: "transform",
  };

  return (
    <div ref={setNodeRef} style={style}>
      {children({
        dragHandleProps: { ...attributes, ...listeners, ref: setActivatorNodeRef },
        onInsertAfter,
        canInsertAfter,
        isDragging,
      })}
    </div>
  );
}

/* ============================================================
   COMPONENTE PRINCIPAL
============================================================ */
export default function CrearLicitacion() {
  const location = useLocation();
  const [tooltip, setTooltip] = useState({
    visible: false,
    texto: "",
    x: 0,
    y: 0,
  });

  /* PERFIL / ROL */
  const [perfilLoading, setPerfilLoading] = useState(true);
  const [rol, setRol] = useState(null);
  // (2026-10-20) Permiso «ver_costos»: ve el costo (solo lectura) sin ser admin.
  const [verCostos, setVerCostos] = useState(false);

  // ✅ vendedor (perfil)
  const [perfilNombre, setPerfilNombre] = useState("");
  const [perfilEmail, setPerfilEmail] = useState("");
  const [perfilCelular, setPerfilCelular] = useState("");

  // ✅ estados para mostrar generación PDF / evitar doble click
  const [guardando, setGuardando] = useState(false);
  // Guard SINCRÓNICO contra doble clic al guardar: `guardando` es estado de
  // React y no cambia hasta el próximo render, así que dos clics seguidos
  // (antes de que el botón se deshabilite) ejecutaban el guardado dos veces
  // y la cotización quedaba duplicada.
  const guardandoRef = useRef(false);
  const [generandoPDF, setGenerandoPDF] = useState(false);

  useEffect(() => {
    async function cargarPerfil() {
      setPerfilLoading(true);

      try {
        const perfil = await api.get("/auth/profile");
        setPerfilEmail(perfil?.email || "");
        setRol(perfil?.rol || null);
        setVerCostos(Array.isArray(perfil?.permisos) && perfil.permisos.includes("ver_costos"));
        setPerfilNombre(perfil?.nombre || "");
        setPerfilCelular(perfil?.celular || "");
      } catch {
        setRol(null);
        setPerfilNombre("");
        setPerfilEmail("");
        setPerfilCelular("");
      }
      setPerfilLoading(false);
    }

    cargarPerfil();
  }, []);

  const puedeCrearLicitacion = useMemo(() => {
    return ["admin", "jefe_ventas", "jefe_ventas_especial", "ventas", "ventas_especial", "contabilidad"].includes(rol);
  }, [rol]);

  const esAdmin = useMemo(() => {
    const r = (rol ?? "").toString().trim().toLowerCase();
    return r === "admin" || r === "administrador";
  }, [rol]);

  // La opción "30 días" para un Cliente Particular solo la puede habilitar el
  // admin. El resto de los roles queda fijo en "Contado".
  const puedeEditarCondVenta = useMemo(() => {
    const r = (rol ?? "").toString().trim().toLowerCase();
    return r === "admin" || r === "administrador";
  }, [rol]);

  const [mostrarEntidad, setMostrarEntidad] = useState(true);

  const [idLicitacionInput, setIdLicitacionInput] = useState("");
  const [nombre, setNombre] = useState("");
  const [fechaHoraCierre, setFechaHoraCierre] = useState("");
  /* (2026-09-24) Fecha y hora de la cotizacion, fijadas a mano. Antes quedaba
     siempre la del momento de guardar, lo que obligaba a corregir a mano las
     cotizaciones que se cargaban con dias de atraso. Vacio = la del guardado. */
  const [fechaHoraCotizacion, setFechaHoraCotizacion] = useState("");
  const [fechaPublicacionResultados, setFechaPublicacionResultados] = useState("");
  const [monto, setMonto] = useState(""); // string formateado "1.234.567"
  const [listado, setListado] = useState("2"); // derivado de tipoCompra: "Compra ágil" → lista 2

  const [rutEntidad, setRutEntidad] = useState("");
  const [nombreEntidad, setNombreEntidad] = useState("");
  // Lista de clientes para autocompletar la entidad por RUT o por nombre.
  const [clientesLista, setClientesLista] = useState([]);
  const [giro, setGiro] = useState("");
  // (2026-10-23) Giros de la ficha del cliente elegido: pastillas bajo el campo Giro.
  const [girosCliente, setGirosCliente] = useState([]);
  const [tipoCliente, setTipoCliente] = useState(""); // "Entidad Pública" | "Cliente Particular" | ""
  // Preview del próximo correlativo para cliente particular (max(id)+1 al momento de la consulta).
  const [idPreview, setIdPreview] = useState(null);
  const [idPreviewLoading, setIdPreviewLoading] = useState(false);
  const [departamento, setDepartamento] = useState("");
  const [municipalidad, setMunicipalidad] = useState("");
  const [direccion, setDireccion] = useState("");
  // Sucursales del cliente (por RUT) + la seleccionada para esta cotización.
  const [sucursales, setSucursales] = useState([]);
  const [sucursal, setSucursal] = useState(""); // nombre de la sucursal elegida
  // Datos generales del cliente: respaldo cuando una sucursal no trae ese dato
  // (ej. Casa Matriz sin dirección propia usa la dirección general del cliente).
  const [clienteBase, setClienteBase] = useState({});
  const [contacto, setContacto] = useState("");
  const [email, setEmail] = useState("");
  const [telefono, setTelefono] = useState("");
  // (Punto 2 — 2026-09-10) Segundo contacto, solo cotizaciones tipo licitación
  // (entidad pública). Requiere la migración 20260910_licitaciones_contacto2.
  const [contacto2, setContacto2] = useState("");
  const [email2, setEmail2] = useState("");
  const [telefono2, setTelefono2] = useState("");
  const [condVenta, setCondVenta] = useState("30 días");

  const esParticular = tipoCliente.toLowerCase() === "cliente particular";

  // Sugerencias de cliente para el autocompletado de la entidad, acotadas por el
  // tipo de cotización elegido (Cliente Particular / Entidad Pública). Sin tipo
  // elegido, se ofrecen todos.
  const clientesSugeridos = useMemo(
    () => (tipoCliente ? clientesLista.filter((c) => (c.tipo_cliente || "") === tipoCliente) : clientesLista),
    [clientesLista, tipoCliente],
  );

  // Cliente Particular ⇒ "Contado" obligatorio para roles no autorizados.
  // Admin / jefe_ventas_especial quedan libres de editarlo.
  useEffect(() => {
    if (esParticular && !puedeEditarCondVenta && condVenta !== "Contado") {
      setCondVenta("Contado");
    }
  }, [esParticular, puedeEditarCondVenta, condVenta]);

  const [fleteEstimado, setFleteEstimado] = useState(0);
  // (Punto 9 — 2026-09-10) true cuando el flete se fijó con la calculadora
  // (o a mano por un admin). Sin esto no se deja generar la cotización/PDF:
  // un flete $0 legítimo (regla gratis) también marca el flag.
  const [fleteCalculado, setFleteCalculado] = useState(false);
  // (2026-09-14) Cliente particular: "flete por pagar" — el cliente paga el
  // despacho directo al courier; la cotización no cobra flete y el PDF lo
  // indica como ítem "Despacho / Flete — POR PAGAR".
  const [fletePorPagar, setFletePorPagar] = useState(false);
  // (2026-10-14) Cliente particular: "entrega en local" — el cliente retira en
  // nuestro local; flete $0 y el PDF lo declara como ítem "Despacho / Flete —
  // ENTREGA EN LOCAL". Excluyente con "flete por pagar".
  const [retiroEnLocal, setRetiroEnLocal] = useState(false);
  const [tipoCompra, setTipoCompra] = useState("Compra ágil");
  // Si la cotización deja de ser particular, el flete por pagar se apaga solo
  // (el checkbox se oculta y no debe quedar activo por debajo).
  useEffect(() => {
    const esPart =
      (tipoCliente || "").toLowerCase() === "cliente particular" ||
      tipoCompra === "Cliente particular";
    if (!esPart) {
      setFletePorPagar(false);
      setRetiroEnLocal(false);
    }
  }, [tipoCliente, tipoCompra]);
  const [region, setRegion] = useState("");
  const [comuna, setComuna] = useState("");
  /* (2026-11-09) Destino San Bernardo (RM): flete $0 fijo, sin calcularlo y
     para cualquier origen de la cotización. Mientras la comuna sea San
     Bernardo el flete se fuerza a 0 y cuenta como calculado; si el destino
     cambia a otra comuna, el $0 deja de valer y hay que volver a calcular. */
  const fleteSanBernardo = fleteGratisSanBernardo(comuna, region);
  const fleteSanBernardoPrev = useRef(false);
  useEffect(() => {
    if (fleteSanBernardo) {
      if (Number(fleteEstimado) !== 0) setFleteEstimado(0);
      if (!fleteCalculado) setFleteCalculado(true);
    } else if (fleteSanBernardoPrev.current) {
      setFleteCalculado(false);
    }
    fleteSanBernardoPrev.current = fleteSanBernardo;
  }, [fleteSanBernardo, fleteEstimado, fleteCalculado]);

  const [productos, setProductos] = useState([]);
  // (2026-11-09) Pistola de código de barras: ventana flotante y último resultado.
  const [escanerAbierto, setEscanerAbierto] = useState(false);
  const [escanerUltimo, setEscanerUltimo] = useState(null); // { texto, error }
  const [escanerOcupado, setEscanerOcupado] = useState(false);
  const [toast, setToast] = useState(null);
  const [campaignPrices, setCampaignPrices] = useState({});
  // Campañas de margen vigentes hoy (marca/categoría → margen sobre una lista).
  const [campanasMargen, setCampanasMargen] = useState([]);
  const [campanasListas, setCampanasListas] = useState(false);
  // Productos que llegan en el borrador solo por SKU + cantidad (pedido del
  // portal): se resuelven contra el catálogo cuando este ya cargó.
  const [itemsPendientesPorSku, setItemsPendientesPorSku] = useState(null);
  const [items, setItems] = useState([crearItemVacio()]);

  /* (2026-12-18) Pedido de Ariel: «cuando se crea una cotización y se
     selecciona un producto con quiebre de stock, se debe marcar con un color
     distinto y con una advertencia». Son los quiebres que Compras declara en
     Gestión de compras; se releen al volver a la pestaña (la lista vive un
     minuto en lib/quiebresStock.js). No bloquea: solo avisa. */
  const [quiebresActivos, setQuiebresActivos] = useState([]);
  useEffect(() => {
    let vivo = true;
    const leer = () =>
      cargarQuiebresActivos().then((lista) => {
        if (vivo) setQuiebresActivos((prev) => (prev.length === lista.length && prev.every((q, i) => q.id === lista[i].id) ? prev : lista));
      });
    leer();
    window.addEventListener("focus", leer);
    return () => { vivo = false; window.removeEventListener("focus", leer); };
  }, []);
  const idxQuiebres = useMemo(() => indiceQuiebres(quiebresActivos), [quiebresActivos]);
  const itemsEnQuiebre = useMemo(() => items.filter((it) => quiebreDeLinea(idxQuiebres, it)).length, [items, idxQuiebres]);
  // Índice del ítem para el que está abierto el buscador de productos (popup).
  const [pickerIndex, setPickerIndex] = useState(null);
  // Producto transitorio con >30 días de creado elegido para un ítem: se pide
  // validar el costo antes de aplicarlo (pedido 2026-09-04).
  const [validarCosto, setValidarCosto] = useState(null); // { prod, idx } | null
  const [hydrated, setHydrated] = useState(false);

  // ✅ Observaciones generales
  const [observaciones, setObservaciones] = useState("");
  // (2026-11-05) Tiempo de entrega: obligatorio en cotizaciones de Mercado
  // Público (junto con las observaciones); sale en el PDF bajo los datos de
  // transferencia. Columna licitaciones.tiempo_entrega.
  const [tiempoEntrega, setTiempoEntrega] = useState("");
  // Misma regla que al guardar: es pública todo lo que no sea cliente particular.
  const esPublicaForm = !(tipoCliente.toLowerCase() === "cliente particular" || tipoCompra === "Cliente particular");

  // ── Cotizaciones madre/hija por productos equivalentes ──────────────────
  // madreId: si está seteado, este formulario está creando una cotización HIJA
  // (alternativa con equivalencias) de esa cotización madre. Las hijas no
  // vuelven a analizar equivalencias al guardar.
  const [madreId, setMadreId] = useState(null);
  // Sugerencia post-guardado: {madreId, codigoMadre, form, items, conEquiv}.
  const [sugerenciaEquiv, setSugerenciaEquiv] = useState(null);
  // (2026-11-03) Productos sin ficha técnica completa al guardar: se pide
  // confirmar que la cotización quede guardada SIN su PDF.
  const [confirmFichas, setConfirmFichas] = useState(null);

  /* ============================================================
     ✅ Persistir items inmediatamente (para no perder orden si se cae)
============================================================ */
  function persistirDraftItems(nextItems) {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const draft = raw ? JSON.parse(raw) : {};
      draft.items = nextItems;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(draft));
    } catch {}
  }

  // Rellena el formulario con los datos de un cliente (sea encontrado por RUT
  // o por nombre).
  function aplicarCliente(data) {
    if (!data) return;
    if (data.rut) setRutEntidad(data.rut);
    setNombreEntidad(data.nombre || "");
    setDepartamento(data.departamento || "");
    setMunicipalidad(data.municipalidad || "");
    setRegion(data.region || "");
    setComuna(data.comuna || "");
    setDireccion(data.direccion || "");
    setContacto(data.contacto || "");
    setEmail(data.email || "");
    setTelefono(data.telefono || "");
    setClienteBase({
      direccion: data.direccion || "",
      comuna: data.comuna || "",
      contacto: data.contacto || "",
      telefono: data.telefono || "",
      email: data.email || "",
    });
    // (2026-10-23) Giros de la ficha: se propone el principal (salvo que el
    // escrito ya sea uno de ellos) y los demás quedan como pastillas.
    const girosFicha = leerGiros(data);
    setGirosCliente(girosFicha);
    if (girosFicha.length) setGiro((g) => (tieneGiro(girosFicha, g) ? g : girosFicha[0]));
    setCondVenta(condicionParaCotizacion(data.condiciones_venta));
    const tc = (data.tipo_cliente || "").toString().trim();
    if (tc) {
      setTipoCliente(tc);
      // Si el cliente es Particular, el único tipo de compra válido es "Cliente particular".
      if (tc.toLowerCase() === "cliente particular") {
        setTipoCompra("Cliente particular");
        setListado("1");
      } else if (tipoCompra === "Cliente particular") {
        // Si el cliente es Entidad Pública y veníamos con "Cliente particular", resetear.
        setTipoCompra("Compra ágil");
        setListado("2");
      }
    }
  }

  // Carga la lista de clientes (RUT + nombre) para las sugerencias de la
  // entidad. Vía backend (service_role): la consulta directa a Supabase
  // dependía de las políticas RLS del rol del usuario.
  useEffect(() => {
    (async () => {
      try {
        const data = await api.get("/clientes");
        if (Array.isArray(data)) {
          setClientesLista(
            data
              .map((c) => ({ rut: c.rut, nombre: c.nombre, tipo_cliente: c.tipo_cliente }))
              .sort((a, b) => String(a.nombre || "").localeCompare(String(b.nombre || ""), "es"))
          );
        }
      } catch (e) {
        console.error("Error cargando lista de clientes:", e);
      }
    })();
  }, []);

  // Puebla los datos de despacho con los de una sucursal. Determinista: setea
  // TODOS los campos, usando el dato de la sucursal o, si no lo tiene, el dato
  // general del cliente. Así al alternar entre sucursales los campos siempre
  // reflejan la sucursal elegida (Casa Matriz sin dirección → dirección del cliente).
  function aplicarDatosSucursal(s) {
    setDireccion((s?.direccion) || clienteBase.direccion || "");
    setComuna((s?.comuna) || clienteBase.comuna || "");
    setContacto((s?.contacto) || clienteBase.contacto || "");
    setTelefono((s?.telefono) || clienteBase.telefono || "");
    setEmail((s?.email) || clienteBase.email || "");
  }

  // Carga las sucursales del cliente (por RUT). Al elegir/cambiar de cliente, por
  // defecto queda seleccionada "Casa Matriz" (o la primera) y se traen sus datos.
  // Si no hay RUT, se limpia todo.
  useEffect(() => {
    const rut = (rutEntidad || "").trim();
    if (!rut) { setSucursales([]); setSucursal(""); return; }
    let activo = true;
    (async () => {
      try {
        const data = await api.get(`/stock-clientes/sucursales-por-rut?rut=${encodeURIComponent(rut)}`);
        const lista = Array.isArray(data) ? data.filter((s) => s.activo !== false) : [];
        if (!activo) return;
        setSucursales(lista);
        // Por defecto Casa Matriz (o la primera). Si la sucursal ya elegida sigue
        // siendo válida para este cliente, se respeta.
        const vigente = sucursal && lista.some((s) => s.nombre === sucursal);
        if (!vigente && lista.length) {
          const cm = lista.find((s) => (s.nombre || "").trim().toLowerCase() === "casa matriz") || lista[0];
          setSucursal(cm.nombre);
          aplicarDatosSucursal(cm);
        }
      } catch {
        if (activo) { setSucursales([]); setSucursal(""); }
      }
    })();
    return () => { activo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rutEntidad]);

  /* (2026-10-23) Bloqueo por cobranza del cliente, consultado apenas el RUT
     queda completo (escrito, elegido del autocompletar o prellenado desde un
     borrador). Antes el vendedor recién se enteraba al apretar Guardar, con
     toda la cotización armada. Ahora el aviso aparece bajo el RUT y el botón
     Guardar queda deshabilitado mientras el cliente siga bloqueado; el
     backend sigue validando al guardar como respaldo. Depende también del
     tipo de cliente porque el umbral cambia (60 días particular / 120 público). */
  const [estadoMora, setEstadoMora] = useState(null);
  useEffect(() => {
    const rut = (rutEntidad || "").trim();
    const compacto = rut.replace(/[^0-9kK]/g, "");
    if (!/^\d{7,8}[0-9kK]$/.test(compacto)) { setEstadoMora(null); return; }
    let activo = true;
    const timer = setTimeout(async () => {
      try {
        const data = await api.get(
          `/licitaciones/cliente-mora?rut=${encodeURIComponent(rut)}&tipo=${encodeURIComponent(tipoCliente || "")}`
        );
        if (activo) setEstadoMora(data && typeof data === "object" ? data : null);
      } catch {
        if (activo) setEstadoMora(null);
      }
    }, 350);
    return () => { activo = false; clearTimeout(timer); };
  }, [rutEntidad, tipoCliente]);
  const clienteBloqueado = !!estadoMora?.bloqueado;

  // Elige una sucursal manualmente: guarda su nombre y trae sus datos de despacho.
  function elegirSucursal(nombre) {
    setSucursal(nombre || "");
    aplicarDatosSucursal(sucursales.find((x) => x.nombre === nombre));
  }

  // Búsquedas vía backend: la consulta directa a Supabase fallaba en silencio
  // con RUT duplicados (maybeSingle) o según las políticas RLS del rol, y por
  // eso "a veces" el cliente elegido no traía sus demás datos.
  async function buscarClientePorRut(rut) {
    if (!rut) return;
    try {
      const data = await api.get(`/clientes?rut=${encodeURIComponent(rut)}`);
      if (data) aplicarCliente(data);
    } catch (e) {
      console.error("Error buscando cliente por RUT:", e);
    }
  }

  async function buscarClientePorNombre(nombre) {
    const n = (nombre || "").trim();
    if (!n) return;
    try {
      const data = await api.get(`/clientes?nombre=${encodeURIComponent(n)}`);
      if (data) aplicarCliente(data);
    } catch (e) {
      console.error("Error buscando cliente por nombre:", e);
    }
  }

  // Si esta cotización se crea a partir de una solicitud del portal del cliente,
  // guardamos el id para vincularlas al guardar.
  const [solicitudStockId, setSolicitudStockId] = useState(null);
  /* (2026-11-12) De quién es ese pedido. El vínculo era invisible: viajaba en
     el borrador y nada en la pantalla lo decía, así que una cotización de otro
     cliente hecha sobre ese borrador quedó asociada al pedido (#6790 → pedido
     N° 30). Ahora se muestra arriba, se puede quitar, y no se asocia si el
     cliente de la cotización no es el del pedido. */
  const [solicitudStockCliente, setSolicitudStockCliente] = useState({ rut: "", nombre: "" });
  const soloRut = (r) => String(r || "").toLowerCase().replace(/[^0-9k]/g, "");
  // Borradores anteriores al cambio no traen el RUT del pedido: ahí decide el servidor.
  const pedidoEsDeOtroCliente =
    !!solicitudStockId &&
    !!soloRut(solicitudStockCliente.rut) &&
    soloRut(rutEntidad) !== soloRut(solicitudStockCliente.rut);
  function desvincularPedido() {
    setSolicitudStockId(null);
    setSolicitudStockCliente({ rut: "", nombre: "" });
  }
  // Id de la fila del listado "Licitaciones disponibles" (si la cotización se
  // originó desde ahí): al guardar, esa fila se marca como "cargada".
  const [disponibleId, setDisponibleId] = useState(null);

  useEffect(() => {
    const draftDuplicado = location.state?.duplicarLicitacion;
    if (!draftDuplicado) return;

    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(draftDuplicado));
    } catch (e) {
      console.error("Error preparando duplicado de licitación", e);
    }
  }, [location.state]);

  // Prellenado desde el listado de "Licitaciones disponibles": arranca una
  // cotización nueva con el ID de licitación y el nombre ya cargados.
  useEffect(() => {
    const prefill = location.state?.prefillLicitacion;
    if (!prefill) return;
    try {
      // Columnas adicionales del xlsx (organismo, región, monto, cierre, etc.)
      // para prellenar la mayor cantidad de campos de la cotización.
      const d = prefill.datos || {};
      const soloDigitos = (s) => String(s || "").replace(/[^\d]/g, "");
      const montoNum = soloDigitos(d.monto);
      /* Cierre → "YYYY-MM-DDTHH:mm" para el campo fecha/hora. El dato llega en
         formatos distintos según el origen: "DD-MM-YYYY[ HH:mm]" (xlsx del
         portal), "DD-MM-YY HH:mm" (año de 2 dígitos, formato actual del
         portal) e ISO "YYYY-MM-DD[THH:mm…]" (buscador y exploración de
         Mercado Público). Antes solo se entendía el primero: los otros dos se
         descartaban en silencio y el campo quedaba vacío. La hora también se
         conserva — en Compra Ágil el cierre a las 15:00 es real, no medianoche. */
      let fechaCierre = "";
      const sCierre = String(d.cierre || "").trim();
      let mc = sCierre.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{1,2}):(\d{2}))?/); // ISO
      if (mc) {
        fechaCierre = `${mc[1]}-${mc[2]}-${mc[3]}T${String(mc[4] ?? "0").padStart(2, "0")}:${mc[5] ?? "00"}`;
      } else {
        mc = sCierre.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4}|\d{2})(?:[ T](\d{1,2}):(\d{2}))?/); // DD-MM-YY(YY)
        if (mc) {
          const anio = mc[3].length === 2 ? `20${mc[3]}` : mc[3];
          fechaCierre = `${anio}-${mc[2].padStart(2, "0")}-${mc[1].padStart(2, "0")}T${String(mc[4] ?? "0").padStart(2, "0")}:${mc[5] ?? "00"}`;
        }
      }
      // Región: quita el prefijo "Región de/del/de la ".
      const region = String(d.region || "").replace(/^regi[oó]n\s+(de\s+la\s+|del\s+|de\s+)?/i, "").trim();
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        idLicitacionInput: prefill.idLicitacionInput || "",
        nombre: prefill.nombre || "",
        disponible_id: prefill.disponibleId ?? null,
        // Las postulaciones disponibles son de mercado público → por defecto
        // arranca como Entidad Pública (tipo de compra público).
        tipoCliente: "Entidad Pública",
        tipoCompra: "Compra ágil",
        nombreEntidad: d.organismo || "",
        region,
        monto: montoNum ? Number(montoNum) : "",
        fechaHoraCierre: fechaCierre,
        // Observaciones parte VACÍO a propósito: antes se prellenaba con la
        // descripción del proceso + link de la ficha, y ese texto terminaba
        // impreso en la cotización si nadie lo borraba (pedido 2026-08-13).
      }));
    } catch (e) {
      console.error("Error preparando prellenado de licitación", e);
    }
  }, [location.state]);

  /* CARGAR BORRADOR */
  useEffect(() => {
    const guardado = localStorage.getItem(STORAGE_KEY);
    if (!guardado) {
      setHydrated(true);
      return;
    }

    try {
      const data = JSON.parse(guardado);

      if (data.solicitud_stock_id != null) {
        setSolicitudStockId(data.solicitud_stock_id);
        setSolicitudStockCliente({
          rut: data.solicitud_stock_rut || "",
          nombre: data.solicitud_stock_cliente || "",
        });
      }
      if (data.disponible_id != null) setDisponibleId(data.disponible_id);
      if (data.madre_id != null) setMadreId(data.madre_id);
      setIdLicitacionInput(data.idLicitacionInput || "");
      setNombre(data.nombre || "");
      setFechaHoraCierre(data.fechaHoraCierre || "");

      const montoGuardado = data.monto ?? "";
      if (typeof montoGuardado === "number") {
        setMonto(Number(montoGuardado).toLocaleString("es-CL"));
      } else {
        setMonto(formatearCLDesdeString(montoGuardado));
      }

      setListado(data.listado || "2");

      setRutEntidad(data.rutEntidad || "");
      setNombreEntidad(data.nombreEntidad || "");
      setGiro(data.giro || "");
      setTipoCliente(data.tipoCliente || "");
      setDepartamento(data.departamento || "");
      setMunicipalidad(data.municipalidad || "");
      setDireccion(data.direccion || "");
      setSucursal(data.sucursal || "");
      setContacto(data.contacto || "");
      setEmail(data.email || "");
      setTelefono(data.telefono || "");
      setContacto2(data.contacto2 || "");
      setEmail2(data.email2 || "");
      setTelefono2(data.telefono2 || "");
      setCondVenta(data.condVenta || "");

      setFleteEstimado(data.fleteEstimado || 0);
      setFleteCalculado(Boolean(data.fleteCalculado) || Number(data.fleteEstimado) > 0);
      setFletePorPagar(Boolean(data.fletePorPagar));
      setRetiroEnLocal(Boolean(data.retiroEnLocal));
      setTipoCompra(data.tipoCompra || "Compra ágil");
      setRegion(data.region || "");
      setComuna(data.comuna || "");

      setObservaciones(data.observaciones || "");
      setTiempoEntrega(data.tiempoEntrega || "");

      const cargados = Array.isArray(data.items) ? data.items : [];
      if (cargados.length > 0) {
        setItems(
          cargados.map((it) => ({
            ...crearItemVacio(),
            ...it,
            id: it?.id || generarId(),
          }))
        );
      }
      // Pedido del portal: productos por SKU, a resolver cuando cargue el catálogo.
      const pendientes = Array.isArray(data.itemsPorSku) && data.itemsPorSku.length > 0
        ? { lista: data.itemsPorSku, sinSku: Number(data.itemsSinSku || 0) }
        : null;
      /* (2026-11-09) Cotización desde un pedido del portal: los datos del
         cliente salen de su ficha, como al escribir el RUT a mano. Antes el
         borrador traía «Entidad Pública» fijo y un cliente particular quedaba
         cotizado como público. La ficha se aplica ANTES de armar las líneas
         porque el precio depende de la lista (1 particular, 2 pública). El
         contacto del pedido (quien lo hizo) manda sobre el de la ficha.
         `aplicarFicha` no se vuelve a guardar en el borrador, así que recargar
         la página no pisa lo que el vendedor haya cambiado. */
      if (data.aplicarFicha && data.rutEntidad) {
        (async () => {
          try {
            const ficha = await api.get(`/clientes?rut=${encodeURIComponent(data.rutEntidad)}`);
            if (ficha) {
              aplicarCliente(ficha);
              if (data.contacto) setContacto(data.contacto);
              if (data.email) setEmail(data.email);
              if (data.telefono) setTelefono(data.telefono);
            }
          } catch (e) {
            console.error("No se pudo leer la ficha del cliente del pedido:", e);
          } finally {
            if (pendientes) setItemsPendientesPorSku(pendientes);
          }
        })();
      } else if (pendientes) {
        setItemsPendientesPorSku(pendientes);
      }
    } catch (e) {
      console.error("Error cargando borrador de licitación", e);
    } finally {
      setHydrated(true);
    }
  }, []);

  /* (2026-09-25) Productos del pedido del portal → líneas de la cotización.
     Llegan como { sku?, nombre, cantidad, observacion, precio_referencia,
     tienda }. Se calzan con el catálogo (ya cargado) por SKU y, si no traen
     SKU, por nombre normalizado (igual y luego contención, como hace el
     Explorador); el que calza se arma igual que al elegir un producto en el
     picker: precio según lista y campañas vigentes, costo, formato y
     categoría. El que NO calza entra como línea libre: nombre y cantidad
     del pedido y, si venía de la tienda web, el precio web pasado a neto
     como precio manual, con una observación que lo dice. Así el vendedor
     parte con todo el pedido a la vista y solo completa lo que falte. */
  useEffect(() => {
    if (!hydrated || !itemsPendientesPorSku || productos.length === 0 || !campanasListas) return;
    const { lista, sinSku } = itemsPendientesPorSku;
    setItemsPendientesPorSku(null);
    const normNombre = (s) => String(s || "")
      .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
    const porSku = new Map(productos.map((p) => [String(p.sku || "").trim().toUpperCase(), p]));
    const porNombre = new Map();
    const listaNombres = [];
    for (const p of productos) {
      const n = normNombre(p.nombre);
      if (!n) continue;
      if (!porNombre.has(n)) porNombre.set(n, p);
      listaNombres.push({ n, p });
    }
    const porId = new Map(productos.map((p) => [Number(p.id), p]));
    const buscarProducto = (it) => {
      // (2026-11-19) La bandeja ya revisó el catálogo: si dijo qué producto es, manda ese
      // (así entra el «Temporal» de otra casa dental aunque se le haya corregido el nombre).
      if (Number(it.producto_id) > 0 && porId.has(Number(it.producto_id))) return porId.get(Number(it.producto_id));
      const sku = String(it.sku || "").trim().toUpperCase();
      if (sku && porSku.has(sku)) return porSku.get(sku);
      const n = normNombre(it.nombre);
      if (!n) return null;
      if (porNombre.has(n)) return porNombre.get(n);
      const cand = listaNombres.find((c) => c.n.length >= 8 && n.length >= 8 && (n.includes(c.n) || c.n.includes(n)));
      return cand?.p || null;
    };
    const nuevos = [];
    const libres = [];
    let conPrecioDeOferta = 0;
    let conPrecioDeReferencia = 0;
    for (const it of lista) {
      const cantidad = Math.max(1, Number(it.cantidad || 1));
      const prod = buscarProducto(it);
      if (prod) {
        const precioLista = getPrecioBaseParaSKU(prod, listado, campaignPrices, campanasMargen);
        /* (2026-10-02) Línea de una oferta especial del portal: se respeta el
           precio de oferta que vio el cliente (lo validó el servidor al
           recibir el pedido). Entra como precio manual para que ni las
           campañas ni un cambio de lista lo pisen, y con una observación que
           dice de dónde sale. */
        const precioOferta = Number(it.precio_oferta || 0);
        const conOferta = precioOferta > 0;
        /* (2026-11-19) Producto creado solo con lo que trae su página (transitorio
           o «Temporal» de otra casa dental): puede no tener precio en la lista del
           cliente. Se usa entonces el precio que el cliente vio (pasado a neto),
           como precio manual y con la nota para revisarlo. */
        const refBruto = Number(it.precio_referencia || 0);
        const conReferencia = !conOferta && !(Number(precioLista) > 0) && refBruto > 0;
        if (conReferencia) conPrecioDeReferencia += 1;
        const precio = conOferta ? precioOferta : conReferencia ? Math.round(refBruto / 1.19) : precioLista;
        const notaOferta = conOferta
          ? `Oferta especial${it.oferta_nombre ? ` «${it.oferta_nombre}»` : ""}${it.oferta_pct ? ` (−${Number(it.oferta_pct).toLocaleString("es-CL")}%)` : ""}`
          : "";
        const notaReferencia = conReferencia
          ? `Sin precio de lista: se usó el de referencia, ${refBruto.toLocaleString("es-CL")} con IVA${it.tienda ? ` (${it.tienda})` : ""}. Revisar precio y costo.`
          : "";
        if (conOferta) conPrecioDeOferta += 1;
        const observacion = [it.observacion || "", notaOferta, notaReferencia].filter(Boolean).join(" · ");
        nuevos.push({
          ...crearItemVacio(),
          producto_id: prod.id,
          sku: String(prod.sku || "").trim(),
          producto: prod.nombre || "",
          categoria: prod.categoria || "",
          formato: prod.formato || "",
          cantidad,
          precio,
          ...(conOferta || conReferencia ? { precioManual: true, precioUnitarioStr: formatearCLDesdeString(String(precio)) } : {}),
          // (2026-11-05) La oferta del portal es una campaña de margen: la línea
          // queda ligada a ella y, al adjudicarse, sus unidades suman al cupo.
          ...(conOferta && Number(it.oferta_id) > 0 ? { campanaMargenId: Number(it.oferta_id), campanaMargenPrecio: precio } : {}),
          costo: costoDeLista(prod, listado),
          total: redondear(cantidad * (Number(precio || 0) + Number(fletePorUnidad || 0))),
          observacion,
          mostrarObs: Boolean(observacion),
        });
        continue;
      }
      // Línea libre: no está en el catálogo interno.
      const webBruto = Number(it.precio_referencia || 0);
      const precioNeto = webBruto > 0 ? Math.round(webBruto / 1.19) : 0;
      /* (2026-10-02) El producto no está en el catálogo interno, pero si viene
         de la web de Amsodent trae el SKU con que se vende ahí: la línea lo
         conserva en vez de nacer sin código. (No se hace con los códigos que
         el cliente pone a su propio inventario: esos no son SKU nuestros.) */
      const skuWeb = /amsodent/i.test(String(it.tienda || "")) ? String(it.sku || "").trim() : "";
      const nota = [
        it.observacion || "",
        webBruto > 0
          ? `Precio web referencial: ${webBruto.toLocaleString("es-CL")} bruto (${it.tienda || "tienda Amsodent"}). No está en el catálogo interno: ${skuWeb ? "el SKU es el de la web; revisar precio y costo" : "revisar SKU y precio"}.`
          : `No está en el catálogo interno: ${skuWeb ? "el SKU es el de la web; revisar precio y costo" : "revisar SKU y precio"}.`,
      ].filter(Boolean).join(" · ");
      libres.push(it.nombre);
      nuevos.push({
        ...crearItemVacio(),
        sku: skuWeb,
        producto: it.nombre || "",
        cantidad,
        precio: precioNeto,
        precioManual: precioNeto > 0,
        precioUnitarioStr: precioNeto > 0 ? formatearCLDesdeString(String(precioNeto)) : "",
        total: redondear(cantidad * (precioNeto + Number(fletePorUnidad || 0))),
        observacion: nota,
        mostrarObs: true,
      });
    }
    if (nuevos.length > 0) {
      setItems((prev) => {
        const utiles = prev.filter((p) => String(p?.sku || "").trim() || String(p?.producto || "").trim());
        const siguiente = [...utiles, ...nuevos];
        persistirDraftItems(siguiente);
        return siguiente;
      });
    }
    // El borrador guardado ya no debe traer la lista por SKU (si no, se
    // volvería a agregar en cada recarga de la pestaña).
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const d = JSON.parse(raw);
        delete d.itemsPorSku; delete d.itemsSinSku;
        localStorage.setItem(STORAGE_KEY, JSON.stringify(d));
      }
    } catch { /* */ }
    const partes = [];
    const conCatalogo = nuevos.length - libres.length;
    const conLista = conCatalogo - conPrecioDeOferta - conPrecioDeReferencia;
    if (conLista > 0) partes.push(`${conLista} producto(s) del pedido cargados con precio de lista.`);
    if (conPrecioDeOferta > 0) partes.push(`${conPrecioDeOferta} con el precio de la oferta especial del portal.`);
    if (conPrecioDeReferencia > 0) partes.push(`${conPrecioDeReferencia} sin precio de lista: quedaron con el precio de referencia del pedido (revisar precio y costo).`);
    if (libres.length > 0) partes.push(`${libres.length} no están en el catálogo interno y quedaron como línea libre con el precio web (revisar SKU y precio): ${libres.slice(0, 3).join(", ")}${libres.length > 3 ? "…" : ""}.`);
    if (sinSku > 0) partes.push(`${sinSku} ítem(s) de otras casas dentales sin crear quedaron fuera.`);
    if (partes.length) setToast({ type: libres.length || sinSku || conPrecioDeReferencia ? "warning" : "success", message: partes.join(" ") });
  }, [hydrated, itemsPendientesPorSku, productos, campanasListas]); // eslint-disable-line react-hooks/exhaustive-deps

  /* GUARDAR BORRADOR (debounced — evita JSON.stringify enorme en cada tecla) */
  useEffect(() => {
    if (!hydrated) return;

    const data = {
      idLicitacionInput,
      nombre,
      fechaHoraCierre,
      monto,
      listado,
      rutEntidad,
      nombreEntidad,
      giro,
      tipoCliente,
      departamento,
      municipalidad,
      direccion,
      sucursal,
      contacto,
      email,
      telefono,
      contacto2,
      email2,
      telefono2,
      condVenta,
      fleteEstimado,
      fleteCalculado,
      fletePorPagar,
      retiroEnLocal,
      tipoCompra,
      region,
      comuna,
      items,
      observaciones,
      tiempoEntrega,
      madre_id: madreId,
      // Vínculos con el origen de la cotización. Van SÍ o SÍ en el borrador:
      // este autoguardado reescribe la clave completa, así que lo que no esté
      // acá se pierde al primer cambio y ya no se recupera si la página se
      // recarga o se vuelve a entrar. Sin `disponible_id` la postulación nunca
      // se marca como cargada al guardar y queda eternamente "Tomada".
      disponible_id: disponibleId,
      solicitud_stock_id: solicitudStockId,
      solicitud_stock_rut: solicitudStockId ? solicitudStockCliente.rut : "",
      solicitud_stock_cliente: solicitudStockId ? solicitudStockCliente.nombre : "",
    };

    const t = setTimeout(() => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
      } catch {}
    }, 400);

    return () => clearTimeout(t);
  }, [
    hydrated,
    idLicitacionInput,
    nombre,
    fechaHoraCierre,
    monto,
    listado,
    rutEntidad,
    nombreEntidad,
    giro,
    tipoCliente,
    departamento,
    municipalidad,
    direccion,
    sucursal,
    contacto,
    email,
    telefono,
    contacto2,
    email2,
    telefono2,
    condVenta,
    fleteEstimado,
    fleteCalculado,
    fletePorPagar,
    retiroEnLocal,
    tipoCompra,
    region,
    comuna,
    items,
    observaciones,
    tiempoEntrega,
    madreId,
    disponibleId,
    solicitudStockId,
    solicitudStockCliente,
  ]);

  /* CARGA DE PRODUCTOS */
  useEffect(() => {
    async function cargar() {
      // Solo las columnas que usa el picker / cálculo de precios: evita traer
      // las fichas técnicas (textos largos) que disparan el tamaño del payload.
      // (2026-11-03) Se lee el listado liviano del backend (antes se leía la
      // tabla directo), que además trae `ficha_completa` calculado en el
      // servidor: el botón «Ficha» de cada línea se pinta según eso y la
      // cotización se guarda sin PDF mientras falte alguna ficha.
      try {
        const data = await api.get("/productos/list");
        // (2026-11-19) «Temporal»: productos de otra casa dental creados desde un pedido del portal; se cotizan igual.
        setProductos((data || []).filter((p) => ESTADOS_COTIZABLES.includes(String(p?.estado || ""))));
      } catch (e) {
        console.error("Error cargando productos:", e);
        setProductos([]);
      }
    }
    cargar();
  }, []);

  // (Punto 11 — 2026-09-10) Si se valida/edita el costo de un producto (p.ej.
  // un transitorio abierto en otra pestaña desde el popup de validación), al
  // volver a esta pestaña se refresca SU ficha desde el catálogo: costo
  // (margen), peso y datos del producto se actualizan SOLO en la cotización
  // en curso — las cotizaciones ya guardadas no se tocan.
  const itemsRefrescoRef = useRef(items);
  useEffect(() => {
    itemsRefrescoRef.current = items;
  }, [items]);
  useEffect(() => {
    async function refrescarProductosUsados() {
      const usados = itemsRefrescoRef.current || [];
      const skus = Array.from(
        new Set(usados.map((it) => String(it?.sku || "").trim()).filter(Boolean)),
      );
      // Los transitorios NO tienen SKU: buscarlos también por nombre, que es
      // justo el caso del popup de validación (se le acaba de poner SKU/costo
      // al producto en la otra pestaña).
      const nombres = Array.from(
        new Set(
          usados
            .filter((it) => !String(it?.sku || "").trim())
            .map((it) => String(it?.producto || "").trim())
            .filter(Boolean),
        ),
      );
      if (!skus.length && !nombres.length) return;
      try {
        // (2026-11-03) Con los textos de la ficha técnica (solo son los
        // productos de esta cotización): así el color del botón «Ficha»
        // también se refresca al volver a la pestaña.
        const campos =
          `id, sku, nombre, marca, categoria, formato, costo, ${productosRef.current.some((p) => "costo2" in p) ? "costo2, " : ""}` + // costo2: solo si el catálogo ya lo trae (pedir una columna que falta anula la consulta)
          "lista1, lista2, lista3, equivalente_1, equivalente_2, equivalente_3, peso, metro_cubico, estado, created_at, link_referencia, " +
          CAMPOS_FICHA_TECNICA.join(", ");
        const [porSku, porNombre] = await Promise.all([
          skus.length
            ? supabase.from("productos").select(campos).in("sku", skus)
            : Promise.resolve({ data: [] }),
          nombres.length
            ? supabase.from("productos").select(campos).in("nombre", nombres)
            : Promise.resolve({ data: [] }),
        ]);
        const frescos = [...(porSku?.data || []), ...(porNombre?.data || [])];
        if (!frescos.length) return;
        const porId = new Map(frescos.map((p) => [p.id, p]));
        setProductos((prev) => prev.map((p) => (porId.has(p.id) ? { ...p, ...porId.get(p.id) } : p)));

        // Si el producto acaba de recibir SKU, el ítem de ESTA cotización lo
        // adopta (el costo y el margen ya se resuelven contra el catálogo).
        const skuPorNombre = new Map(
          frescos
            .filter((p) => String(p?.sku || "").trim() && String(p?.nombre || "").trim())
            .map((p) => [String(p.nombre).trim(), String(p.sku).trim()]),
        );
        if (skuPorNombre.size) {
          setItems((prev) =>
            prev.map((it) => {
              if (String(it?.sku || "").trim()) return it;
              const skuNuevo = skuPorNombre.get(String(it?.producto || "").trim());
              return skuNuevo ? { ...it, sku: skuNuevo } : it;
            }),
          );
        }
      } catch {
        // best effort: si falla, el catálogo en memoria queda como estaba
      }
    }
    window.addEventListener("focus", refrescarProductosUsados);
    return () => window.removeEventListener("focus", refrescarProductosUsados);
  }, []);

  /* (2026-10-16) Pedido de Ariel: si el producto transitorio se actualiza
     desde el aviso de validación (Productos → Editar en otra pestaña), la
     información nueva llega sola a esta cotización: el aviso muestra los datos
     nuevos y los ítems de ese producto toman nombre, SKU, categoría, formato,
     costo y precio (salvo el costo o el precio editados a mano en el ítem). */
  const productosRef = useRef(productos);
  useEffect(() => { productosRef.current = productos; }, [productos]);
  // Ítem de la cotización con los datos vigentes del producto: nombre, SKU,
  // categoría, formato y, salvo que se hayan editado a mano en el ítem, costo
  // y precio (según lista y campañas). Lo usan el aviso en vivo desde otra
  // pestaña y la sincronización al restaurar el borrador.
  function itemConProductoFresco(it, fresco) {
    const n = { ...it, producto_id: fresco.id, sku: fresco.sku ? String(fresco.sku).trim() : "", producto: fresco.nombre || it.producto, categoria: fresco.categoria || "", formato: fresco.formato || "" };
    if (!it.costoManual) n.costo = costoDeLista(fresco, listado);
    if (!it.precioManual) n.precio = getPrecioBaseParaSKU(fresco, listado, campaignPrices, campanasMargen);
    const cantidad = Math.max(1, Number(n.cantidad || 1));
    n.total = redondear(cantidad * (Number(n.precio || 0) + Number(fletePorUnidad || 0)));
    return n;
  }
  const aplicarFrescoRef = useRef(null);
  aplicarFrescoRef.current = (fresco) => {
    const anterior = productosRef.current.find((p) => p.id === fresco.id) || null;
    // El catálogo en memoria toma el producto nuevo (y lo incorpora si no lo
    // tenía, p. ej. recién aprobado: así el picker ya lo ofrece).
    setProductos((prev) =>
      prev.some((p) => p.id === fresco.id)
        ? prev.map((p) => (p.id === fresco.id ? { ...p, ...fresco } : p))
        : ESTADOS_COTIZABLES.includes(String(fresco.estado || "")) ? [...prev, fresco] : prev,
    );
    setValidarCosto((v) => (v && Number(v.prod?.id) === Number(fresco.id) ? { ...v, prod: { ...v.prod, ...fresco }, actualizado: true } : v));
    const tocados = itemsRefrescoRef.current.filter((it) => itemEsDelProducto(it, fresco, anterior)).length;
    if (!tocados) return;
    setItems((prev) => prev.map((it) => (itemEsDelProducto(it, fresco, anterior) ? itemConProductoFresco(it, fresco) : it)));
    setToast({ type: "success", message: `«${fresco.nombre || "Producto"}» se actualizó: ${tocados === 1 ? "el ítem de esta cotización tomó" : `${tocados} ítems de esta cotización tomaron`} los datos nuevos.` });
  };
  useEffect(
    () =>
      escucharProductosActualizados(async (id) => {
        try {
          const fresco = await api.get(`/productos/${id}`);
          if (fresco?.id) aplicarFrescoRef.current?.(fresco);
        } catch {
          // si no se puede leer, queda el refresco al volver a la pestaña
        }
      }),
    [],
  );

  /* (2026-10-22) Pedido de Ariel: el producto editado también debe llegar a la
     cotización en curso cuando se editó EN ESTA MISMA PESTAÑA (ir a Productos
     → Editar y volver a Crear cotización). En ese caso la cotización estaba
     desmontada: el aviso del BroadcastChannel no la encontró y el borrador
     volvía con los datos viejos, así que había que borrar la línea o partir
     otra cotización. Al restaurar el borrador, cada ítem que viene del
     catálogo (por id de producto, por SKU o por nombre exacto) se compara con
     el catálogo recién cargado y toma los datos vigentes; el costo o el precio
     editados a mano en el ítem se respetan. Corre una sola vez, cuando ya están
     el catálogo y las campañas (antes, el precio de campaña se leería como un
     cambio). También deja el id del producto en los ítems que no lo traían
     (borradores viejos, duplicados), para que reciban los avisos en vivo. */
  const sincronizadoAlRestaurarRef = useRef(false);
  useEffect(() => {
    if (sincronizadoAlRestaurarRef.current || !hydrated || !productos.length || !campanasListas) return;
    sincronizadoAlRestaurarRef.current = true;
    const porId = new Map(productos.map((p) => [Number(p.id), p]));
    const porSku = new Map();
    const porNombre = new Map();
    for (const p of productos) {
      const sku = String(p.sku || "").trim();
      if (sku && !porSku.has(sku)) porSku.set(sku, p);
      const nombre = String(p.nombre || "").trim();
      if (nombre && !porNombre.has(nombre)) porNombre.set(nombre, p);
    }
    const productoDe = (it) => {
      const sku = String(it?.sku || "").trim();
      const nombre = String(it?.producto || "").trim();
      return (
        (it?.producto_id != null ? porId.get(Number(it.producto_id)) : null) ||
        (sku ? porSku.get(sku) : null) ||
        (!sku && nombre ? porNombre.get(nombre) : null) ||
        null
      );
    };
    const sincronizar = (lista) => {
      let cambiados = 0;
      const nombres = [];
      const items = lista.map((it) => {
        const prod = productoDe(it);
        if (!prod) return it;
        const n = itemConProductoFresco(it, prod);
        const distinto =
          ["sku", "producto", "categoria", "formato"].some((k) => String(n[k] ?? "") !== String(it[k] ?? "")) ||
          (!it.costoManual && Number(n.costo || 0) !== Number(it.costo || 0)) ||
          (!it.precioManual && Number(n.precio || 0) !== Number(it.precio || 0));
        if (!distinto) return it.producto_id != null ? it : { ...it, producto_id: prod.id };
        cambiados += 1;
        if (nombres.length < 3) nombres.push(prod.nombre || n.producto);
        return n;
      });
      return { items, cambiados, nombres };
    };
    const actuales = itemsRefrescoRef.current || [];
    const vista = sincronizar(actuales);
    if (!vista.items.some((it, i) => it !== actuales[i])) return;
    setItems((prev) => sincronizar(prev).items);
    if (vista.cambiados > 0) {
      setToast({
        type: "info",
        message: `${vista.cambiados === 1 ? "1 ítem tomó" : `${vista.cambiados} ítems tomaron`} los datos vigentes del catálogo (${vista.nombres.join(", ")}${vista.cambiados > vista.nombres.length ? "…" : ""}): el producto cambió desde que se guardó el borrador.`,
      });
    }
  }, [hydrated, productos, campanasListas]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let alive = true;

    async function cargarCampanasVigentes() {
      try {
        /* (2026-11-05) El módulo «Campañas» (precio fijo por SKU) se eliminó:
           ya no se leen product_campaigns y ningún precio fijo de campaña se
           aplica. Quedan las campañas de margen (abajo). */
        if (alive) setCampaignPrices({});
      } finally {
        // Campañas de margen: si fallan, se cotiza con el precio de lista.
        try {
          const margen = await api.get("/campanas-margen/vigentes");
          if (alive) setCampanasMargen(Array.isArray(margen) ? margen : []);
        } catch {
          if (alive) setCampanasMargen([]);
        }
        if (alive) setCampanasListas(true);
      }
    }

    cargarCampanasVigentes();
    return () => {
      alive = false;
    };
  }, []);

  /* ============================================================
     RESUMEN (para flete)
  ============================================================ */
  const cantidadProductos = items.reduce(
    (acc, it) => acc + Number(it.cantidad || 0),
    0
  );

  const fletePorUnidad =
    cantidadProductos > 0
      ? redondear(Number(fleteEstimado) / cantidadProductos)
      : 0;

  const margenGeneral = useMemo(() => {
    let totalVenta = 0;
    let totalCosto = 0;
    items.forEach((it) => {
      const cantidad = Math.max(1, Number(it.cantidad || 1));
      const precioBase = Number(it.precio || 0);
      const costo = getCostoParaItem(it);
      totalVenta += precioBase * cantidad;
      totalCosto += costo * cantidad;
    });
    if (totalVenta <= 0) return 0;
    return ((totalVenta - totalCosto) / totalVenta) * 100;
  }, [items, productos]);

  /* ============================================================
     Precio Unitario editable
  ============================================================ */
  function actualizarPrecioUnitario(index, valorStr) {
    const copia = [...items];
    const item = { ...copia[index] };

    item.precioUnitarioStr = formatearCLDesdeString(valorStr);
    const baseSinFlete = parseMontoCL(item.precioUnitarioStr);

    item.precio = Math.max(0, baseSinFlete);
    item.precioManual = true;

    const cantidad = Math.max(1, Number(item.cantidad || 1));
    const precioConFlete =
      Number(item.precio || 0) + Number(fletePorUnidad || 0);
    item.total = redondear(cantidad * precioConFlete);

    copia[index] = item;
    setItems(copia);
  }

  function finalizarEdicionPrecioUnitario(index) {
    setItems((prev) => {
      const copia = [...prev];
      const item = { ...copia[index] };
      item.precioUnitarioStr = "";
      copia[index] = item;
      return copia;
    });
  }

  /* ============================================================
     Costo editable (solo admin)
  ============================================================ */
  function actualizarCostoItem(index, valorStr) {
    const copia = [...items];
    const item = { ...copia[index] };

    item.costoStr = formatearCLDesdeString(valorStr);
    const costo = parseMontoCL(item.costoStr);

    item.costo = Math.max(0, costo);
    item.costoManual = true;

    copia[index] = item;
    setItems(copia);
  }

  function finalizarEdicionCosto(index) {
    setItems((prev) => {
      const copia = [...prev];
      const item = { ...copia[index] };
      item.costoStr = "";
      copia[index] = item;
      return copia;
    });
  }

  /* ============================================================
     ACTUALIZAR ÍTEM
  ============================================================ */
  // Transitorio (o pendiente de aprobación) con más de 30 días desde su
  // creación: el costo puede estar obsoleto, así que antes de usarlo en la
  // cotización se pide validarlo (pedido 2026-09-04).
  function transitorioViejo(prod) {
    const estado = String(prod?.estado || "").trim().toLowerCase();
    const esTransitorio = estado ? estado !== "activo" : !String(prod?.sku || "").trim();
    if (!esTransitorio) return false;
    const t = Date.parse(prod?.created_at || "");
    return Number.isFinite(t) && Date.now() - t > 30 * 86400000;
  }

  // Aplica un producto del catálogo sobre el ítem idx (precio, costo, totales).
  function aplicarProductoEnItem(idx, prod) {
    setItems((prev) => {
      const copia = [...prev];
      const item = { ...(copia[idx] || crearItemVacio()) };
      item.producto_id = prod.id ?? null; // para recibir los cambios del producto (no se guarda)
      item.sku = prod.sku ? String(prod.sku).trim() : "";
      item.producto = prod.nombre || "";
      item.categoria = prod.categoria || "";
      item.formato = prod.formato || "";
      item.precio = getPrecioBaseParaSKU(prod, listado, campaignPrices, campanasMargen);
      item.costo = costoDeLista(prod, listado);
      item.precioManual = false;
      item.precioUnitarioStr = "";
      item.costoManual = false;
      item.costoStr = "";
      const cantidad = Math.max(1, Number(item.cantidad || 1));
      item.total = redondear(cantidad * (Number(item.precio || 0) + Number(fletePorUnidad || 0)));
      copia[idx] = item;
      return copia;
    });
  }

  /* (2026-11-09) Pedido de Ariel: «al crear una cotización, agregar productos
     leyendo el código de barra». El producto se busca en el catálogo cargado
     por su código de barras (o por SKU o SKU Marca, si la etiqueta los trae) y, si no
     está, se le pregunta al servidor (el catálogo local puede estar viejo).
     Si ya está en la cotización se le suma una unidad; si no, ocupa la
     primera línea vacía o se agrega al final con cantidad 1. */
  async function agregarPorCodigoBarra(codigoCrudo) {
    const codigo = limpiarCodigoBarra(codigoCrudo);
    if (!codigo || escanerOcupado) return;
    setEscanerOcupado(true);
    try {
      let { producto: prod, repetidos } = productoPorCodigo(productos, codigo);
      if (!prod && !repetidos) {
        const r = await api.get(`/productos/codigo-barra/${encodeURIComponent(codigo)}`).catch(() => null);
        if (r?.producto) {
          prod = r.producto;
          setProductos((prev) => (prev.some((p) => p.id === prod.id) ? prev : [...prev, prod]));
        }
        repetidos = Number(r?.coincidencias) || 0;
      }
      if (!prod && repetidos) {
        setEscanerUltimo({ error: true, texto: `${repetidos} productos tienen el SKU Marca ${codigo}. Escríbelo en el campo SKU de la línea y elige cuál es.` });
        return;
      }
      if (!prod) {
        setEscanerUltimo({ error: true, texto: `Ningún producto tiene el código ${codigo}. Asígnaselo en Productos → Editar (campo «Código de barras»).` });
        return;
      }
      const estado = String(prod.estado || "").trim().toLowerCase();
      if (estado === "pendiente aprobación" || estado === "pendiente aprobacion") {
        setEscanerUltimo({ error: true, texto: `«${prod.nombre}» está Pendiente de Aprobación: no se puede cotizar todavía.` });
        return;
      }
      const skuProd = String(prod.sku || "").trim();
      const yaIdx = items.findIndex((it) => (prod.id != null && it.producto_id === prod.id) || (skuProd && String(it.sku || "").trim() === skuProd) || (!skuProd && it.producto && it.producto === prod.nombre));
      if (yaIdx >= 0) {
        const nueva = Math.max(1, Number(items[yaIdx].cantidad || 0)) + 1;
        actualizarItem(yaIdx, "cantidad", String(nueva));
        setEscanerUltimo({ texto: `${prod.nombre}${skuProd ? ` (${skuProd})` : ""}: ahora ${nueva} unidades.` });
        return;
      }
      const vacioIdx = items.findIndex((it) => !String(it.sku || "").trim() && !String(it.producto || "").trim());
      const idx = vacioIdx >= 0 ? vacioIdx : items.length;
      if (vacioIdx < 0) setItems((prev) => [...prev, crearItemVacio()]);
      if (transitorioViejo(prod)) {
        setValidarCosto({ prod, idx });
        setEscanerUltimo({ texto: `«${prod.nombre}» es un transitorio con más de 30 días: valida su costo en la ventana.` });
        return;
      }
      aplicarProductoEnItem(idx, prod);
      setItems((prev) => prev.map((it, i) => (i === idx && !(Number(it.cantidad) > 0) ? { ...it, cantidad: "1", total: redondear(1 * (Number(it.precio || 0) + Number(fletePorUnidad || 0))) } : it)));
      setEscanerUltimo({ texto: `Agregado: ${prod.nombre}${skuProd ? ` (${skuProd})` : ""} × 1.` });
    } finally {
      setEscanerOcupado(false);
    }
  }

  function actualizarItem(index, campo, valor) {
    if (campo === "sku" || campo === "producto") {
      const prod = campo === "sku"
        ? productos.find((p) => String(p.sku || "").trim() === String(valor || "").trim())
        : productos.find((p) => p.nombre === valor);
      if (prod) {
        if (transitorioViejo(prod)) { setValidarCosto({ prod, idx: index }); return; }
        aplicarProductoEnItem(index, prod);
        return;
      }
    }

    const copia = [...items];
    let item = { ...copia[index] };

    item[campo] = valor;

    const cantidad = Math.max(1, Number(item.cantidad || 1));
    const precioBase = Number(item.precio || 0);
    const precioConFlete = precioBase + fletePorUnidad;

    item.total = redondear(cantidad * precioConFlete);

    copia[index] = item;
    setItems(copia);
  }

  // Selección de un producto desde el popup buscador. Usa el objeto producto
  // directamente — no depende de productos.find() porque cuando el producto
  // recién se creó, productos puede estar stale (race con setProductos).
  function seleccionarProductoDesdePicker(prod) {
    const idx = pickerIndex;
    setPickerIndex(null);
    if (idx == null || !prod) return;

    // Mantener el catálogo local actualizado para próximas selecciones.
    setProductos((prev) => {
      const existeId = prev.some((p) => p.id != null && p.id === prod.id);
      const existeSku = prod.sku
        ? prev.some((p) => String(p.sku || "").trim() === String(prod.sku).trim())
        : false;
      if (existeId || existeSku) return prev;
      return [...prev, prod];
    });

    // Rellenar el ítem con los datos del prod recibido — NO usar
    // actualizarItem(sku) ni (producto) porque hacen lookup que puede fallar
    // si productos aún no se actualizó. Transitorio con >30 días: primero
    // se pide validar el costo.
    if (transitorioViejo(prod)) {
      setValidarCosto({ prod, idx });
      return;
    }
    aplicarProductoEnItem(idx, prod);
  }

  // Callback cuando se crea un producto desde el modal del picker.
  // Se refresca la lista local agregando el nuevo producto y se muestra
  // un toast informativo (especialmente útil cuando queda Pendiente Aprobación).
  function handleProductoCreado(productoCreado, estadoFinal) {
    if (!productoCreado) return;
    setProductos((prev) => {
      const existe = prev.some((p) => p.id != null && p.id === productoCreado.id);
      return existe ? prev : [...prev, productoCreado];
    });
    if (estadoFinal === "Pendiente Aprobación") {
      setToast({
        type: "warning",
        message:
          'Producto creado en estado "Pendiente Aprobación" (margen < 15%). No se agregó al ítem — esperar aprobación de admin.',
      });
    } else {
      setToast({
        type: "success",
        message: `Producto "${productoCreado.nombre}" creado y agregado a la cotización.`,
      });
    }
  }

  function getCostoParaItem(item) {
    if (item?.costo != null && item.costo !== "") return Number(item.costo || 0);
    const sku = String(item?.sku || "").trim();
    const prod =
      (sku
        ? productos.find((p) => String(p.sku || "").trim() === sku)
        : null) || (item?.producto ? productos.find((p) => p.nombre === item.producto) : null);
    return costoDeLista(prod, listado);
  }

  function getMetroCubicoParaItem(item) {
    const sku = String(item?.sku || "").trim();
    const prod =
      (sku
        ? productos.find((p) => String(p.sku || "").trim() === sku)
        : null) || (item?.producto ? productos.find((p) => p.nombre === item.producto) : null);
    return normalizarVolumenCm3(prod?.metro_cubico ?? 0);
  }

  function getPesoParaItem(item) {
    const sku = String(item?.sku || "").trim();
    const prod =
      (sku
        ? productos.find((p) => String(p.sku || "").trim() === sku)
        : null) || (item?.producto ? productos.find((p) => p.nombre === item.producto) : null);
    const n = Number(prod?.peso ?? 0);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }

  function calcularMargenItem(item) {
    const costo = getCostoParaItem(item);
    const precioBase = Number(item?.precio || 0);
    if (precioBase <= 0) return 0;
    return ((precioBase - costo) / precioBase) * 100;
  }

  /* OBS / CRUD */
  function toggleObservacion(index) {
    const copia = [...items];
    copia[index].mostrarObs = !copia[index].mostrarObs;
    setItems(copia);
  }

  function agregarItem() {
    setItems((prev) => [...prev, crearItemVacio()]);
  }

  function insertarItemDespues(index) {
    setItems((prev) => {
      const copia = [...prev];
      copia.splice(index + 1, 0, crearItemVacio());
      return copia;
    });
  }

  function eliminarItem(index) {
    setItems((prev) => {
      if (prev.length === 1) return prev;
      const copia = [...prev];
      copia.splice(index, 1);
      return copia;
    });
  }

  /* ============================================================
     ✅ recalcular totales con flete
  ============================================================ */
  useEffect(() => {
    if (!hydrated) return;

    setItems((prev) => prev.map((it) => {
      const cantidad = Math.max(1, Number(it.cantidad || 1));

      if (it.precioManual && (it.precioUnitarioStr ?? "") !== "") {
        const baseSinFlete = parseMontoCL(it.precioUnitarioStr);
        const precioConFlete = baseSinFlete + Number(fletePorUnidad || 0);

        return {
          ...it,
          precio: Math.max(0, baseSinFlete),
          total: redondear(cantidad * precioConFlete),
        };
      }

      const precioBase = Number(it.precio || 0);
      const precioConFlete = precioBase + fletePorUnidad;

      return {
        ...it,
        total: redondear(cantidad * precioConFlete),
      };
    }));
  }, [fletePorUnidad, hydrated]);

  /* (2026-12-22) Costo 1 y Costo 2: al cambiar la lista de la cotización (por el
     tipo de compra) cada línea toma el costo de ESA lista: el 1 para la lista 1,
     el 2 para la 2 y la 3. Un costo escrito a mano no se toca. */
  useEffect(() => {
    if (!hydrated) return;
    setItems((prev) => {
      let cambia = false;
      const nuevos = prev.map((it) => {
        if (it.costoManual) return it;
        const prod = productoDeItem(it, productos);
        if (!prod) return it;
        const costo = costoDeLista(prod, listado);
        if (Number(it.costo || 0) === costo) return it;
        cambia = true;
        return { ...it, costo };
      });
      return cambia ? nuevos : prev;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listado, hydrated]);

  /* ============================================================
     ✅ campañas: NO pisa manual
  ============================================================ */
  useEffect(() => {
    if (!hydrated) return;
    if (!productos?.length) return;

    const tieneCamp =
      (campaignPrices && Object.keys(campaignPrices).length > 0) || campanasMargen.length > 0;
    if (!tieneCamp) return;

    // (2026-10-22) Funcional: no pisa lo que otros efectos del mismo ciclo
    // (sincronización al restaurar el borrador) ya aplicaron sobre los ítems.
    setItems((prev) => prev.map((it) => {
      if (it.precioManual) return it;

      const sku = String(it.sku || "").trim();
      const prod =
        (sku
          ? productos.find((p) => String(p.sku || "").trim() === sku)
          : null) ||
        (it.producto ? productos.find((p) => p.nombre === it.producto) : null);

      if (!prod) return it;

      const precioBase = getPrecioBaseParaSKU(prod, listado, campaignPrices, campanasMargen);
      const cantidad = Math.max(1, Number(it.cantidad || 1));
      const precioConFlete = precioBase + fletePorUnidad;

      return {
        ...it,
        precio: precioBase,
        precioUnitarioStr: "",
        total: redondear(cantidad * precioConFlete),
      };
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [campaignPrices, campanasMargen, productos]);

  const totalNeto = items.reduce((acc, it) => acc + Number(it.total || 0), 0);
  const totalIVA = Math.round(totalNeto * 0.19);
  const totalConIVA = totalNeto + totalIVA;
  const metroCubicoGeneral = useMemo(
    () =>
      items.reduce((acc, it) => {
        const cantidad = Math.max(1, Number(it.cantidad || 1));
        return acc + getMetroCubicoParaItem(it) * cantidad;
      }, 0),
    [items, productos]
  );

  // Peso total del envío (kg): peso del producto × cantidad, para el cálculo de flete.
  const pesoTotalGeneral = useMemo(
    () =>
      items.reduce((acc, it) => {
        const cantidad = Math.max(1, Number(it.cantidad || 1));
        return acc + getPesoParaItem(it) * cantidad;
      }, 0),
    [items, productos]
  );

  const montoNum = parseMontoCL(monto);

  let porcentajePresupuesto = 0;
  if (montoNum > 0) porcentajePresupuesto = (totalConIVA / montoNum) * 100;

  let colorPresupuesto = "";
  if (porcentajePresupuesto <= 0)        colorPresupuesto = "";
  else if (porcentajePresupuesto <= 80)  colorPresupuesto = "presupuesto-ok";
  else if (porcentajePresupuesto <= 100) colorPresupuesto = "presupuesto-warn";
  else                                   colorPresupuesto = "presupuesto-over";

  async function crearClienteSiNoExiste() {
    if (!rutEntidad) return;

    // Verificación vía backend (service_role): la consulta directa a Supabase
    // fallaba por RLS según el rol del usuario y abortaba el guardado.
    let existe = null;
    try {
      existe = await api.get(`/clientes?rut=${encodeURIComponent(rutEntidad)}`);
    } catch (errExiste) {
      console.error("Error verificando cliente:", errExiste);
      throw new Error("No se pudo verificar el cliente");
    }

    if (existe) {
      // Cliente existente: si el tipo_cliente cambió en la cotización lo
      // sincronizamos en la ficha del cliente (antes se ignoraba y por eso
      // nunca se persistía).
      const tcActual = (existe.tipo_cliente || "").toString().trim();
      const tcNuevo = (tipoCliente || "").toString().trim();
      const cambios = {};
      if (tcNuevo && tcNuevo !== tcActual) cambios.tipo_cliente = tcNuevo;
      // (2026-10-23) Un giro escrito en la cotización que la ficha no tiene se
      // suma a sus giros (el backend lo manda a Bsale si el RUT ya está allá).
      const giroCot = (giro || "").trim();
      if (giroCot && !tieneGiro(leerGiros(existe), giroCot)) cambios.giros = [...leerGiros(existe), giroCot];
      if (Object.keys(cambios).length) {
        try {
          await api.put(`/clientes/${existe.id}`, cambios);
        } catch (errUpd) {
          console.warn("No se pudo actualizar la ficha del cliente existente:", errUpd);
          // No bloqueamos la creación de la cotización por esto.
        }
      }
      return;
    }

    // Cliente particular: queda anexado al vendedor que lo crea (su email).
    const esParticular = (tipoCliente || "").toString().trim().toLowerCase() === "cliente particular";
    try {
      await api.post("/clientes", {
        rut: rutEntidad,
        nombre: nombreEntidad,
        departamento,
        municipalidad,
        region,
        comuna,
        direccion,
        contacto,
        email,
        telefono,
        condiciones_venta: condVenta,
        tipo_cliente: tipoCliente || null,
        // (2026-10-23) El giro de la cotización queda como primer giro de la ficha.
        giro: giro || null,
        vendedor_asignado: esParticular ? ((perfilEmail || "").trim() || null) : null,
      });
    } catch (error) {
      console.error("Error creando cliente:", error);
      throw new Error("No se pudo crear el cliente");
    }
  }

  function limpiarDatos(showToast = true) {
    setIdLicitacionInput("");
    setNombre("");
    setFechaHoraCierre("");
    setMonto("");
    setListado("1");

    setRutEntidad("");
    setNombreEntidad("");
    setGiro("");
    setGirosCliente([]);
    setTipoCliente("");
    setDepartamento("");
    setMunicipalidad("");
    setRegion("");
    setComuna("");
    setDireccion("");
    setSucursal("");
    setSucursales([]);
    setContacto("");
    setEmail("");
    setTelefono("");
    setContacto2("");
    setEmail2("");
    setTelefono2("");
    setCondVenta("");

    setFleteEstimado(0);
    setFleteCalculado(false);
    setFletePorPagar(false);
    setItems([crearItemVacio()]);

    setObservaciones("");
    setTiempoEntrega("");
    setMadreId(null);
    /* (2026-11-12) Limpiar también suelta el origen. Antes el pedido del portal
       y la postulación seguían prendidos, sin verse, después de «Limpiar
       Datos»: lo que se cotizara a continuación —para cualquier cliente—
       quedaba asociado a ese pedido o marcaba esa postulación como cargada. */
    setSolicitudStockId(null);
    setSolicitudStockCliente({ rut: "", nombre: "" });
    setDisponibleId(null);

    if (showToast) {
      setToast({
        type: "success",
        message: "Los datos fueron limpiados correctamente.",
      });
    }
  }

  /* ============================================================
     PRODUCTOS EQUIVALENTES → COTIZACIÓN HIJA
============================================================ */
  // (2026-10-15) Sin SKU no hay producto: antes un SKU vacío calzaba con el
  // primer producto del catálogo que tampoco tiene SKU y la ficha (y las
  // equivalencias) salían de otro producto.
  const buscarProductoPorSku = (sku) => {
    const buscado = String(sku || "").trim();
    if (!buscado) return null;
    return productos.find((p) => String(p.sku || "").trim() === buscado) || null;
  };

  // Equivalencias válidas de un SKU: las declaradas en el producto que además
  // existan en el catálogo activo.
  function equivalenciasDeSku(sku) {
    const p = buscarProductoPorSku(sku);
    if (!p) return [];
    return [p.equivalente_1, p.equivalente_2, p.equivalente_3]
      .map((s) => String(s || "").trim())
      .filter(Boolean)
      .filter((s) => s !== String(sku || "").trim())
      .filter((s) => buscarProductoPorSku(s));
  }

  // Tras guardar una cotización MADRE: si algún ítem tiene equivalencias,
  // arma la sugerencia para crear la cotización alternativa (hija).
  // Las equivalencias aplican solamente a cotizaciones de ENTIDAD PÚBLICA.
  function construirSugerenciaHija(licId, itemsGuardados) {
    const esParticular =
      (tipoCliente || "").toLowerCase() === "cliente particular" || tipoCompra === "Cliente particular";
    if (esParticular) return null;
    const conEquiv = [];
    const itemsHija = itemsGuardados.map((it) => {
      const eqs = equivalenciasDeSku(it.sku);
      if (!eqs.length) return { ...it };
      conEquiv.push({ sku: it.sku, producto: it.producto, equivalencias: eqs });
      // equivOpciones: SKU original + equivalencias — el selector del ítem
      // permite alternar entre ellas en la hija.
      return { ...it, equivOpciones: [String(it.sku || "").trim(), ...eqs] };
    });
    if (!conEquiv.length) return null;
    return {
      madreId: licId,
      codigoMadre: idLicitacionInput || String(licId),
      conEquiv,
      items: itemsHija,
      form: {
        nombre, fechaHoraCierre, monto, listado, rutEntidad, nombreEntidad, giro,
        tipoCliente, departamento, municipalidad, direccion, sucursal, contacto,
        email, telefono, condVenta, fleteEstimado, tipoCompra, region, comuna,
        observaciones, tiempoEntrega, fechaPublicacionResultados,
      },
    };
  }

  // (2026-12-03) Pedido de Ariel: «Limitar a una postulación adicional a una
  // misma cotización». (2026-12-08) Corrigió: «el máximo de SubIDs (cotizaciones
  // hijas) por cotización es 2 (no 1)». Con las dos ya creadas la sugerencia no
  // se ofrece. El servidor también lo rechaza al guardar (licitaciones.service).
  const MAX_HIJAS = 2;
  async function hijasDe(idMadre) {
    try {
      const hijas = await api.get(`/licitaciones/${idMadre}/hijas`);
      return Array.isArray(hijas) ? hijas : [];
    } catch {
      return []; // sin datos de hijas: decide el servidor al guardar
    }
  }
  async function ofrecerHija(sugerencia) {
    if (!sugerencia) return;
    if ((await hijasDe(sugerencia.madreId)).length >= MAX_HIJAS) return;
    setSugerenciaEquiv(sugerencia);
  }

  // Confirmación del usuario: repuebla el formulario como cotización HIJA de la
  // madre recién guardada, destacando los ítems con equivalencias.
  async function crearCotizacionHija() {
    const s = sugerenciaEquiv;
    setSugerenciaEquiv(null);
    if (!s) return;
    const f = s.form;
    // Pudo crearse desde otra pestaña mientras la sugerencia estaba abierta.
    const hijas = await hijasDe(s.madreId);
    if (hijas.length >= MAX_HIJAS) {
      const cuales = hijas.map((h) => h.id_licitacion || `#${h.id}`).join(" y ");
      setToast({ type: "warning", message: `La cotización ${s.codigoMadre} ya tiene sus ${MAX_HIJAS} cotizaciones alternativas (${cuales}): es el máximo por cotización.` });
      return;
    }
    setMadreId(s.madreId);
    // ID de la hija: <código madre>-1 o -2, el primer sufijo libre. Editable.
    const usados = new Set(hijas.map((h) => String(h.id_licitacion || "")));
    let sufijo = 1;
    while (usados.has(`${s.codigoMadre}-${sufijo}`)) sufijo += 1;
    setIdLicitacionInput(`${s.codigoMadre}-${sufijo}`);
    setNombre(f.nombre || "");
    setFechaHoraCierre(f.fechaHoraCierre || "");
    setMonto(typeof f.monto === "number" ? Number(f.monto).toLocaleString("es-CL") : f.monto || "");
    setListado(String(f.listado || "1"));
    setRutEntidad(f.rutEntidad || "");
    setNombreEntidad(f.nombreEntidad || "");
    setGiro(f.giro || "");
    setTipoCliente(f.tipoCliente || "");
    setDepartamento(f.departamento || "");
    setMunicipalidad(f.municipalidad || "");
    setDireccion(f.direccion || "");
    setSucursal(f.sucursal || "");
    setContacto(f.contacto || "");
    setEmail(f.email || "");
    setTelefono(f.telefono || "");
    setCondVenta(f.condVenta || "");
    setFleteEstimado(f.fleteEstimado || 0);
    setFleteCalculado(Number(f.fleteEstimado) > 0);
    setTipoCompra(f.tipoCompra || "");
    setRegion(f.region || "");
    setComuna(f.comuna || "");
    setObservaciones(f.observaciones || "");
    setTiempoEntrega(f.tiempoEntrega || "");
    setFechaPublicacionResultados(f.fechaPublicacionResultados || "");
    setItems(s.items.map((it) => ({ ...it })));
    setToast({
      type: "info",
      message: "Cotización alternativa: los ítems destacados tienen equivalencias — elige en cada uno el producto equivalente que quieras usar y guarda.",
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  // Cambia el ítem al SKU elegido (equivalente u original) manteniendo el
  // selector disponible.
  function aplicarEquivalencia(index, sku) {
    if (!sku) return;
    actualizarItem(index, "sku", sku);
  }

  /* ============================================================
     GUARDAR LICITACIÓN
     ✅ FIX: filtra ítems vacíos + valida mínimos
     ✅ FIX: inserta items en batch + agrega `orden`
============================================================ */
  async function guardarLicitacion(opts = {}) {
    setToast(null);

    if (guardando || generandoPDF || guardandoRef.current) return;
    guardandoRef.current = true;
    setGuardando(true);

    if (!puedeCrearLicitacion) {
      guardandoRef.current = false;
      setGuardando(false);
      setToast({
        type: "error",
        message: "No tienes permisos para crear cotizaciones.",
      });
      return;
    }

    const esClienteParticular = tipoCliente.toLowerCase() === "cliente particular" || tipoCompra === "Cliente particular";
    // (2026-11-06) Cliente particular no pide «Nombre Cotización»: queda el del cliente.
    const nombreFinal = esClienteParticular
      ? (String(nombreEntidad || "").trim() || String(nombre || "").trim() || "Cliente particular")
      : nombre;
    // El checkbox se oculta al cambiar de tipo, pero su estado sobrevivía y se
    // guardaba igual: el flag solo vale si la cotización ES particular.
    const fletePorPagarEfectivo = fletePorPagar && esClienteParticular;
    // (2026-10-14) Entrega en local: mismo criterio, solo vale en particular.
    const retiroEnLocalEfectivo = retiroEnLocal && esClienteParticular;

    const errores = [];
    // Para cliente particular el ID se genera automáticamente (igual al id interno) — no validamos.
    if (!esClienteParticular && !idLicitacionInput) errores.push("ID Licitación");
    // (2026-11-06) En cliente particular el nombre no se pide: es el del cliente.
    if (!esClienteParticular && !nombre) errores.push("Nombre Licitación");
    // Cliente particular no lleva fecha/hora de cierre.
    if (!esClienteParticular && !fechaHoraCierre) errores.push("Fecha y Hora de Cierre");
    // Licitaciones exigen fecha de publicación de resultados.
    const esLicitacionTipo = tipoCompra === "Licitación 0 a 8 meses" || tipoCompra === "Licitación 9 a 24 meses";
    if (esLicitacionTipo && !fechaPublicacionResultados) errores.push("Fecha de publicación de resultados");
    if (!esClienteParticular && !monto) errores.push("Monto");
    if (!tipoCliente) errores.push("Tipo de Cotización");
    if (!rutEntidad) errores.push("RUT Entidad");
    if (!nombreEntidad) errores.push("Nombre Entidad");
    // Punto 29: Departamento no es obligatorio cuando el tipo de compra es "Cliente particular".
    if (tipoCompra !== "Cliente particular" && !departamento) errores.push("Departamento");
    if (!tipoCompra) errores.push("Tipo de Compra");
    if (!region) errores.push("Región");
    if (!comuna) errores.push("Comuna");
    // (2026-11-05) Mercado Público: tiempo de entrega y observaciones obligatorios.
    if (!esClienteParticular && !tiempoEntrega.trim()) errores.push("Tiempo de Entrega");
    if (!esClienteParticular && !String(observaciones || "").trim()) errores.push("Observaciones");

    if (errores.length > 0) {
      guardandoRef.current = false;
      setGuardando(false);
      setToast({
        type: "error",
        message: "Faltan campos obligatorios:\n\n• " + errores.join("\n• "),
      });
      return;
    }

    const fechaHoy = new Date().toISOString().slice(0, 10);

    const vendedorNombreFinal = (perfilNombre || "").toString().trim();
    const vendedorCorreoFinal = (perfilEmail || "").toString().trim();
    const vendedorCelularFinal = (perfilCelular || "").toString().trim();

    if (!vendedorCorreoFinal) {
      guardandoRef.current = false;
      setGuardando(false);
      setToast({ type: "error", message: "Sesión no válida. Vuelve a iniciar." });
      return;
    }

    // Respaldo del bloqueo por cobranza: el aviso principal vive bajo el RUT
    // (efecto `estadoMora`) y con él el botón Guardar queda deshabilitado, así
    // que normalmente no se llega aquí. Se repite la consulta por si aquella
    // falló (red) o el cliente quedó bloqueado mientras se armaba la cotización;
    // el backend lo valida igual al insertar.
    try {
      const chequeo = await api.get(
        `/licitaciones/cliente-mora?rut=${encodeURIComponent(rutEntidad)}&tipo=${encodeURIComponent(tipoCliente || "")}`
      );
      if (chequeo?.bloqueado) {
        setEstadoMora(chequeo);
        guardandoRef.current = false;
        setGuardando(false);
        setToast({
          type: "error",
          message: `Cliente bloqueado por deuda: ${chequeo.diasAtrasoMax} días de atraso (máximo ${chequeo.umbral}). Regulariza en Cobranza o solicita desbloqueo a un administrador.`,
        });
        return;
      }
    } catch { /* si el check falla, no bloqueamos aquí; el backend decide al guardar */ }

    setToast({ type: "info", message: "Guardando cotización…" });

    try {
      // ✅ validar duplicado por ID Licitación (solo si NO es cliente particular —
      // los particulares reciben el correlativo automáticamente al guardar).
      const idLicitacionNorm = (idLicitacionInput || "").toString().trim();
      if (!esClienteParticular) {
        let dup;
        try {
          const allLics = await api.get(`/licitaciones?id_licitacion=${encodeURIComponent(idLicitacionNorm)}`);
          dup = allLics;
        } catch (errDup) {
          console.error(errDup);
          setToast({
            type: "error",
            message: "No se pudo validar el ID de licitación.",
          });
          return;
        }

        if (dup && dup.length > 0) {
          setToast({
            type: "error",
            message:
              `Ya existe una cotización con el ID "${idLicitacionNorm}".\n` +
              "No se puede guardar otra cotización con el mismo ID.",
          });
          return;
        }
      }

      try {
        await crearClienteSiNoExiste();
      } catch (e) {
        setToast({
          type: "error",
          message: "Error al guardar el cliente asociado.",
        });
        return;
      }

      // ✅ Filtrar filas vacías (manteniendo índice original)
      const itemsParaGuardarConIndex = (items || [])
        .map((it, idx) => ({ it, idx }))
        .filter(({ it }) => {
          const sku = (it?.sku ?? "").trim();
          const producto = (it?.producto ?? "").trim();
          const formato = (it?.formato ?? "").trim();
          const categoria = (it?.categoria ?? "").trim();
          const obs = (it?.observacion ?? "").trim();
          const cantidad = Number(it?.cantidad ?? 0);
          const precio = Number(it?.precio ?? 0);

          const tieneAlgo =
            sku || producto || formato || categoria || obs || cantidad > 0 || precio > 0;

          return tieneAlgo;
        });

      const itemsParaGuardar = itemsParaGuardarConIndex.map(({ it }) => it);

      if (itemsParaGuardar.length === 0) {
        setToast({
          type: "error",
          message: "Debes agregar al menos 1 ítem válido antes de guardar.",
        });
        return;
      }

      // ✅ Validar mínimos por ítem
      for (let i = 0; i < itemsParaGuardar.length; i++) {
        const it = itemsParaGuardar[i];
        const producto = (it?.producto ?? "").trim();
        const cantidad = Number(it?.cantidad ?? 0);

        const faltan = [];
        if (!producto) faltan.push("Producto");
        if (!(cantidad > 0)) faltan.push("Cantidad");

        if (faltan.length > 0) {
          setToast({
            type: "error",
            message: `Ítem #${i + 1} incompleto.\n\nFaltan:\n• ` + faltan.join("\n• "),
          });
          return;
        }
      }

      const lineasBajoMargen = itemsParaGuardarConIndex
        .map(({ it, idx }) => {
          const margen = calcularMargenItem(it);
          return margen > 0 && margen < 20 ? idx + 1 : null;
        })
        .filter(Boolean);

      const requiereAprobacion = margenGeneral < 20;

      // Aprobación por PESO (2026-09-01): si algún producto del catálogo viene
      // sin peso registrado, la cotización nace "Pendiente Aprobación Peso"
      // (prima sobre la aprobación por margen: sin peso no hay flete real).
      // Un admin completa el peso en Productos, recalcula el flete y aprueba.
      const productosSinPeso = (() => {
        const vistos = new Set();
        const lista = [];
        for (const { it } of itemsParaGuardarConIndex) {
          const sku = String(it?.sku || "").trim();
          const prod =
            (sku ? productos.find((p) => String(p.sku || "").trim() === sku) : null) ||
            (it?.producto ? productos.find((p) => p.nombre === it.producto) : null);
          if (prod && !(Number(prod.peso) > 0)) {
            const clave = prod.sku || prod.nombre;
            if (!vistos.has(clave)) {
              vistos.add(clave);
              lista.push(prod);
            }
          }
        }
        return lista;
      })();
      const requiereAprobacionPeso = productosSinPeso.length > 0;

      // (Punto 9 — 2026-09-10) Sin flete calculado no se genera la cotización
      // ni su PDF. Se exceptúan las que van a Aprobación por Peso: sin pesos
      // no hay flete posible y el flujo de aprobación ya obliga a recalcularlo.
      // (2026-11-09) Y las con destino San Bernardo: flete $0 sin cálculo.
      if (!requiereAprobacionPeso && !fletePorPagarEfectivo && !retiroEnLocalEfectivo && !fleteSanBernardo && !fleteCalculado && !(Number(fleteEstimado) > 0)) {
        setToast({
          type: "warning",
          message:
            "Falta calcular el flete: usa la Calculadora de Flete y aplica el resultado (aunque sea $0) antes de generar la cotización y su PDF.",
        });
        return;
      }

      // (2026-11-03) Pedido de Ariel: el PDF de la cotización no se emite
      // mientras algún producto del catálogo tenga la ficha técnica
      // incompleta. La cotización se guarda igual (los transitorios nacen sin
      // ficha y el flujo de aprobación no la necesita), pero sin PDF: se
      // genera desde el detalle («PDF Carta») cuando todas estén completas.
      // Antes de avisar se relee cada producto marcado: la ficha pudo
      // completarse en otra pestaña o por otro usuario.
      let sinFicha = productosSinFichaDeItems(itemsParaGuardar, productos);
      if (sinFicha.length) {
        const frescos = (
          await Promise.all(sinFicha.map((p) => api.get(`/productos/${p.id}`).catch(() => null)))
        ).filter((p) => p?.id);
        if (frescos.length) {
          const porId = new Map(frescos.map((p) => [p.id, p]));
          const catalogoFresco = productos.map((p) => (porId.has(p.id) ? { ...p, ...porId.get(p.id) } : p));
          setProductos(catalogoFresco);
          sinFicha = productosSinFichaDeItems(itemsParaGuardar, catalogoFresco);
        }
      }
      // Las que van a aprobación (margen o peso) no generan PDF ahora de todos
      // modos: el aviso se da al guardar las que sí lo generarían.
      // (2026-11-04) El administrador no queda bloqueado: guarda y genera el
      // PDF igual; el aviso final le recuerda qué fichas siguen pendientes.
      if (sinFicha.length && !esAdmin && !requiereAprobacionPeso && !requiereAprobacion && !opts.sinFichaConfirmado) {
        setConfirmFichas(sinFicha);
        return;
      }

      // Para cliente particular el id_licitacion final = String(id interno). Como necesitamos
      // el id antes del INSERT, mandamos un placeholder único y lo reemplazamos con un UPDATE
      // posterior. El placeholder evita colisiones por UNIQUE constraint.
      const idLicitacionParaInsert = esClienteParticular
        ? `__pending_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
        : idLicitacionInput;

      let lic;
      try {
        lic = await api.post("/licitaciones", {
            id_licitacion: idLicitacionParaInsert,
            nombre: nombreFinal,
            fecha_hora_cierre: esClienteParticular ? null : (fechaHoraCierre || null),
            ...(fechaHoraCotizacion
              ? { fecha_hora: new Date(fechaHoraCotizacion).toISOString(), fecha: fechaHoraCotizacion.slice(0, 10) }
              : {}),
            fecha_publicacion_resultados: fechaPublicacionResultados || null,
            monto: parseMontoCL(monto),
            lista_precios: Number(listado),

            rut_entidad: rutEntidad,
            nombre_entidad: nombreEntidad,
            giro: giro || null,
            tipo_cliente: tipoCliente || null,
            departamento,
            municipalidad,
            direccion,
            sucursal: sucursal || null,
            tipo_compra: tipoCompra,
            region,
            comuna,
            contacto,
            email,
            telefono,
            // Segundo contacto (solo con datos, para no romper si la migración
            // 20260910_licitaciones_contacto2 aún no está aplicada).
            ...(contacto2 || email2 || telefono2
              ? { contacto_2: contacto2 || null, email_2: email2 || null, telefono_2: telefono2 || null }
              : {}),
            condicion_venta: condVenta,

            fecha: fechaHoy,
            creado_por: vendedorCorreoFinal,
            estado: requiereAprobacionPeso
              ? "Pendiente Aprobación Peso"
              : requiereAprobacion
              ? "Pendiente Aprobación"
              : "En espera",
            // Jerarquía por equivalencias: la hija referencia a su madre y no
            // vuelve a analizar sus propias equivalencias al guardarse.
            madre_id: madreId || null,
            jerarquia: madreId ? "hija" : "madre",
            // "Flete por pagar" es EXCLUSIVO de cliente particular: si la
            // cotización dejó de serlo (se cambió el tipo después de marcarlo),
            // el flag no viaja y el flete vuelve a ser el calculado. Sin esto
            // una pública podía guardarse en $0 sin mostrarlo en el PDF.
            // (2026-11-09) Destino San Bernardo: siempre $0.
            flete_estimado: fletePorPagarEfectivo || retiroEnLocalEfectivo || fleteSanBernardo ? 0 : Number(fleteEstimado),
            // Solo con valor true (tolera que la migración
            // 20260914_licitaciones_flete_por_pagar esté pendiente).
            ...(fletePorPagarEfectivo ? { flete_por_pagar: true } : {}),
            // (2026-10-14) Entrega en local: el cliente retira, flete $0. Solo
            // viaja en true (tolera la migración 20261014 pendiente).
            ...(retiroEnLocalEfectivo ? { retiro_en_local: true } : {}),
            total_con_iva: totalConIVA,
            total_sin_iva: totalNeto,
            total_iva: totalIVA,

            observaciones: observaciones || null,
            // Solo con dato, para no romper si la migración 20261105 aún no está aplicada.
            // (2026-11-06) Cliente particular no lleva tiempo de entrega.
            ...(!esClienteParticular && tiempoEntrega.trim() ? { tiempo_entrega: tiempoEntrega.trim() } : {}),

            vendedor_nombre: vendedorNombreFinal || null,
            vendedor_celular: vendedorCelularFinal || null,
            vendedor_correo: vendedorCorreoFinal || null,
        });
      } catch (error) {
        console.error(error);
        // Surface el motivo real (ej. bloqueo por mora del cliente).
        setToast({ type: "error", message: error?.message || "Error al guardar la cotización" });
        return;
      }

      const idLicitacion = lic.id;

      // Cliente particular: reemplazar el placeholder con el id interno como id_licitacion final.
      if (esClienteParticular) {
        try {
          await api.put(`/licitaciones/${idLicitacion}`, {
            id_licitacion: String(idLicitacion),
          });
          setIdLicitacionInput(String(idLicitacion));
        } catch (errCorr) {
          console.error("No se pudo asignar el correlativo automático:", errCorr);
        }
      }

      // ✅ INSERT EN BATCH + ✅ ORDEN
      const payloadItems = itemsParaGuardar.map((it, idx) => {
        const skuLimpio = String(it.sku || "").trim();
        const cantidad = Math.max(1, Number(it.cantidad || 1));

        return {
          licitacion_id: idLicitacion,
          orden: idx + 1, // ✅ orden persistido
          producto: it.producto || "",
          formato: it.formato || "",
          cantidad,
          valor_unitario: Number(it.precio || 0) + fletePorUnidad,
          sku: skuLimpio ? skuLimpio : null,
          total: Number(it.total || 0),
          categoria: it.categoria || "",
          observacion: it.observacion || "",
          // El costo con el que se calculó el margen EN ESTA cotización
          // (editado a mano o el de catálogo al guardar): es lo que leen los
          // KPIs de margen de los paneles, para que digan lo mismo que acá.
          costo: getCostoParaItem(it),
          // (2026-11-05) Campaña de margen con la que se vende la línea (suma
          // a su cupo al adjudicarse). Solo viaja cuando la hay.
          ...((() => {
            const campanaId = campanaDeLinea(it, productoDeItem(it, productos), listado, campanasMargen);
            return campanaId ? { campana_margen_id: campanaId } : {};
          })()),
        };
      });

      try {
        await api.post(`/licitaciones/${idLicitacion}/items`, { items: payloadItems });
      } catch (errItems) {
        console.error(errItems);
        setToast({
          type: "error",
          message: "La licitación se creó, pero hubo un error guardando los ítems.",
        });
        return;
      }

      // Vincular con la solicitud del portal del cliente (si aplica).
      // (2026-11-12) Solo si la cotización es del cliente del pedido (el
      // servidor lo vuelve a comprobar), y el resultado se dice en el aviso
      // final: antes pasaba —o fallaba— sin que nadie lo viera.
      let notaPedido = "";
      let pedidoSinAsociar = false;
      if (solicitudStockId) {
        if (pedidoEsDeOtroCliente) {
          pedidoSinAsociar = true;
          notaPedido = ` OJO: NO quedó asociada al pedido del portal N° ${solicitudStockId}, porque el cliente de la cotización no es el del pedido.`;
        } else {
          try {
            await api.put(`/stock-clientes/solicitudes/${solicitudStockId}/vincular`, {
              licitacion_id: idLicitacion,
            });
            notaPedido = ` Quedó asociada al pedido del portal N° ${solicitudStockId}.`;
          } catch (errVinc) {
            console.warn("No se pudo vincular la solicitud del cliente:", errVinc?.message);
            pedidoSinAsociar = true;
            notaPedido = ` OJO: NO quedó asociada al pedido del portal N° ${solicitudStockId}: ${errVinc?.message || "no se pudo vincular"}.`;
          }
        }
        setSolicitudStockId(null);
        setSolicitudStockCliente({ rut: "", nombre: "" });
      }

      // Marcar la fila del listado "Licitaciones disponibles" como cargada
      // (solo ahora que la cotización quedó guardada).
      if (disponibleId) {
        try {
          await api.put(`/licitaciones/disponibles/${disponibleId}/cargar`, {});
        } catch (errDisp) {
          // No interrumpe el guardado (la cotización ya existe), pero tampoco
          // se pierde: si vuelve a fallar, queda registrado en el Monitoreo en
          // vez de morir en la consola del navegador como pasaba antes.
          console.warn("No se pudo marcar la licitación del listado como cargada:", errDisp?.message);
          reportarError(errDisp, { contexto: "marcar_disponible_cargada", disponible_id: disponibleId, licitacion_id: idLicitacion });
        }
        setDisponibleId(null);
      }

      if (requiereAprobacionPeso) {
        // Aviso a los admin en segundo plano (el guardado ya está hecho).
        api.post(`/licitaciones/${idLicitacion}/notificar-peso`).catch((e) =>
          console.warn("No se pudo notificar la aprobación por peso:", e?.message),
        );
        const detalleProds = productosSinPeso
          .slice(0, 4)
          .map((p) => (p.sku ? `${p.sku} — ${p.nombre}` : p.nombre))
          .join(" · ");
        setToast({
          type: "warning",
          message:
            `Cotización enviada a APROBACIÓN POR PESO: ${productosSinPeso.length} producto(s) sin peso registrado` +
            (detalleProds ? ` (${detalleProds}${productosSinPeso.length > 4 ? "…" : ""})` : "") +
            `. Un administrador debe completar el peso, recalcular el flete y aprobarla.` +
            notaPedido,
        });
        localStorage.removeItem(STORAGE_KEY);
        const sugerenciaPeso = !madreId ? construirSugerenciaHija(idLicitacion, itemsParaGuardar) : null;
        limpiarDatos(false);
        if (sugerenciaPeso) ofrecerHija(sugerenciaPeso);
        return;
      }

      if (requiereAprobacion) {
        const detalleLineas = lineasBajoMargen.length
          ? ` Las líneas ${lineasBajoMargen.join(", ")} tienen un % de margen menor al 20%.`
          : "";
        setToast({
          type: pedidoSinAsociar ? "warning" : "success",
          message: `Licitación pendiente de aprobación porque el margen general es inferior al 20%.${detalleLineas}${notaPedido}`,
        });
        localStorage.removeItem(STORAGE_KEY);
        // Solo las cotizaciones MADRE analizan equivalencias (las hijas no).
        const sugerenciaAprob = !madreId ? construirSugerenciaHija(idLicitacion, itemsParaGuardar) : null;
        limpiarDatos(false);
        if (sugerenciaAprob) ofrecerHija(sugerenciaAprob);
        return;
      }

      // (2026-11-03) Fichas técnicas incompletas: queda guardada, sin PDF
      // (salvo el administrador, que sigue y genera el PDF igual).
      if (sinFicha.length && !esAdmin) {
        setToast({
          type: "warning",
          message:
            `La cotización "${nombreFinal}" (N° ${idLicitacion}) quedó guardada SIN PDF: ${resumenSinFicha(sinFicha)}. ` +
            "Completa las fichas en Productos → Editar y genera el PDF desde el detalle de la cotización («PDF Carta»)." +
            notaPedido,
        });
        localStorage.removeItem(STORAGE_KEY);
        const sugerenciaFicha = !madreId ? construirSugerenciaHija(idLicitacion, itemsParaGuardar) : null;
        limpiarDatos(false);
        if (sugerenciaFicha) ofrecerHija(sugerenciaFicha);
        return;
      }

      // ✅ generar PDF (con el orden del array filtrado)
      setGenerandoPDF(true);
      setToast({ type: "info", message: "Generando PDF…" });

      await generarPDFcotizacion({
        numero_licitacion: idLicitacion,
        id_licitacion: idLicitacionInput,
        fecha_emision: fechaHoy,

        vendedor_nombre: vendedorNombreFinal,
        vendedor_correo: vendedorCorreoFinal,
        vendedor_celular: vendedorCelularFinal,

        nombre_entidad: nombreEntidad,
        rut_entidad: rutEntidad,
        direccion,
        sucursal,
        comuna,
        contacto,
        email,
        telefono,
        condicion_venta: condVenta,

        observaciones: (observaciones ?? "").toString(),
        tiempo_entrega: esClienteParticular ? "" : tiempoEntrega.trim(),

        items: (() => {
          // (Punto 10 — 2026-09-10) Cliente particular: el flete va como ítem
          // aparte en el PDF (los precios se muestran SIN el flete diluido).
          // Entidad pública mantiene el flete prorrateado en cada precio.
          const fleteTotalPdf = redondear(fletePorUnidad * cantidadProductos);
          const separarFlete = esClienteParticular && fleteTotalPdf > 0;
          const filas = itemsParaGuardar.map((it, idx) => {
            const cantidad = Math.max(1, Number(it.cantidad || 1));
            const precioPdf = separarFlete
              ? Number(it.precio || 0)
              : Number(it.precio || 0) + fletePorUnidad;
            return {
              n: idx + 1,
              sku: String(it.sku || "").trim(),
              producto: it.producto || "",
              formato: it.formato || "",
              cantidad: it.cantidad,
              precio_unitario: formatear(precioPdf),
              total: formatear(separarFlete ? redondear(cantidad * precioPdf) : it.total),
              observacion: it.observacion || "",
            };
          });
          if (separarFlete) {
            filas.push({
              n: filas.length + 1,
              sku: "",
              producto: "Despacho / Flete",
              formato: "",
              cantidad: 1,
              precio_unitario: formatear(fleteTotalPdf),
              total: formatear(fleteTotalPdf),
              observacion: "",
            });
          }
          // (2026-09-14) Flete por pagar: el PDF lo declara como ítem sin
          // costo — el cliente lo paga directo al courier al recibir.
          if (esClienteParticular && fletePorPagar) {
            filas.push({
              n: filas.length + 1,
              sku: "",
              producto: "Despacho / Flete — POR PAGAR (lo paga el cliente al courier)",
              formato: "",
              cantidad: 1,
              precio_unitario: "Por pagar",
              total: "Por pagar",
              observacion: "",
            });
          }
          // (2026-10-14) Entrega en local: el cliente retira en nuestro local,
          // el PDF lo declara como ítem sin costo.
          if (esClienteParticular && retiroEnLocal) {
            filas.push({
              n: filas.length + 1,
              sku: "",
              producto: "Despacho / Flete — ENTREGA EN LOCAL (el cliente retira en nuestro local)",
              formato: "",
              cantidad: 1,
              precio_unitario: "$0",
              total: "$0",
              observacion: "",
            });
          }
          // (2026-11-09) Destino San Bernardo: el PDF del cliente particular
          // declara el despacho gratis como ítem sin costo (en entidad pública
          // el flete va diluido y, siendo $0, no cambia nada).
          if (esClienteParticular && fleteSanBernardo && !fletePorPagar && !retiroEnLocal) {
            filas.push({
              n: filas.length + 1,
              sku: "",
              producto: "Despacho / Flete — GRATIS (destino San Bernardo)",
              formato: "",
              cantidad: 1,
              precio_unitario: "$0",
              total: "$0",
              observacion: "",
            });
          }
          return filas;
        })(),

        afecto: formatear(totalNeto),
        iva: formatear(totalIVA),
        total_con_iva: formatear(totalConIVA),
      });

      if (sinFicha.length) {
        // Solo llega aquí el administrador: PDF generado pese a las fichas pendientes.
        setToast({
          type: "warning",
          message: `La cotización "${nombreFinal}" fue creada y su PDF se generó como administrador con ${resumenSinFicha(sinFicha)}. El resto del equipo no puede generarlo hasta completarlas en Productos → Editar.${notaPedido}`,
        });
      } else {
        setToast({
          type: pedidoSinAsociar ? "warning" : "success",
          message: `La cotización "${nombreFinal}" fue creada correctamente.${notaPedido}`,
        });
      }

      localStorage.removeItem(STORAGE_KEY);
      // Solo las cotizaciones MADRE analizan equivalencias (las hijas no).
      const sugerencia = !madreId ? construirSugerenciaHija(idLicitacion, itemsParaGuardar) : null;
      limpiarDatos();
      if (sugerencia) ofrecerHija(sugerencia);
    } finally {
      guardandoRef.current = false;
      setGenerandoPDF(false);
      setGuardando(false);
    }
  }

  // (2026-11-03) Productos del catálogo de esta cotización con la ficha
  // técnica incompleta (chip arriba de los ítems; se guarda sin PDF).
  const productosSinFicha = useMemo(() => productosSinFichaDeItems(items, productos), [items, productos]);

  /* ============================================================
     OPCIONES SELECT (SKU: solo productos con SKU)
  ============================================================ */
  const opcionesSKU = useMemo(
    () =>
      productos
        .filter((p) => String(p.sku || "").trim() !== "")
        .map((p) => ({
          value: String(p.sku).trim(),
          label: String(p.sku).trim(),
          sku: String(p.sku).trim(),
          sku_marca: skuMarcaDe(p),
          barra: limpiarCodigoBarra(p.codigo_barra).toLowerCase(),
        })),
    [productos]
  );

  const opcionesProducto = useMemo(
    () =>
      productos.map((p) => ({
        value: p.nombre,
        label: p.nombre,
        barra: limpiarCodigoBarra(p.codigo_barra).toLowerCase(),
      })),
    [productos]
  );

  /* DRAG & DROP */
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  // ✅ FIX: NO depender de "items" aquí (evita stale state)
  // ✅ FIX: persistencia inmediata del orden
  const handleDragEnd = useCallback((event) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;

    setItems((prev) => {
      const oldIndex = prev.findIndex((it) => it.id === active.id);
      const newIndex = prev.findIndex((it) => it.id === over.id);
      if (oldIndex === -1 || newIndex === -1) return prev;

      const next = arrayMove(prev, oldIndex, newIndex);

      // ✅ guardar al tiro en localStorage (evita perder orden si se cae)
      persistirDraftItems(next);

      return next;
    });
  }, []);

  /* UI */
  if (perfilLoading) {
    return <div className="p-8 text-gray-600">Cargando perfil…</div>;
  }

  if (!puedeCrearLicitacion) {
    return (
      <div className="p-8">
        <div className="bg-white border border-gray-200 rounded-xl p-6 shadow-sm">
          <h1 className="text-xl font-semibold text-gray-900 mb-2">
            Acceso restringido
          </h1>
          <p className="text-sm text-gray-700">
            Tu usuario no tiene permisos para crear licitaciones.
          </p>
          <p className="text-xs text-gray-500 mt-2">
            Rol detectado: <b>{rol ?? "sin rol"}</b>{" "}
            {perfilNombre ? `(${perfilNombre})` : ""}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="page">

      {tooltip.visible && (
        <div
          style={{
            position: "fixed",
            top: tooltip.y + 10,
            left: tooltip.x,
            padding: "8px 12px",
            background: "linear-gradient(135deg, #1e3a8a, #2563eb)",
            color: "white",
            fontSize: "12px",
            borderRadius: "6px",
            boxShadow: "0 4px 12px rgba(0,0,0,0.25)",
            zIndex: 99999,
            whiteSpace: "nowrap",
            pointerEvents: "none",
            opacity: tooltip.visible ? 1 : 0,
            transform: tooltip.visible ? "translateY(0px)" : "translateY(-6px)",
            transition: "opacity 0.15s ease, transform 0.15s ease",
          }}
        >
          {tooltip.texto}
        </div>
      )}

      {toast && (
        <Toast
          type={toast.type}
          message={toast.message}
          onClose={() => setToast(null)}
        />
      )}

      {/* (2026-11-03) Fichas técnicas incompletas: se guarda, pero sin PDF. */}
      <ConfirmModal
        open={Boolean(confirmFichas?.length)}
        title="Fichas técnicas incompletas"
        message={`${resumenSinFicha(confirmFichas || [], 6)}. La cotización se puede guardar, pero su PDF no se generará hasta que todas las fichas técnicas estén completas (Productos → Editar); después se genera desde el detalle de la cotización con «PDF Carta». ¿Guardar la cotización sin PDF?`}
        confirmText="Guardar sin PDF"
        cancelText="Volver"
        confirmTone="warning"
        onCancel={() => setConfirmFichas(null)}
        onConfirm={() => {
          setConfirmFichas(null);
          guardarLicitacion({ sinFichaConfirmado: true });
        }}
      />

      {/* Sugerencia post-guardado: crear cotización alternativa con equivalencias */}
      {sugerenciaEquiv && (
        <div
          onClick={(e) => { if (e.target === e.currentTarget) setSugerenciaEquiv(null); }}
          style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,.55)", zIndex: 12000, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}
        >
          <div style={{ width: 560, maxWidth: "100%", background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius-lg)", boxShadow: "var(--shadow-lg)", padding: 22 }}>
            <h3 style={{ margin: 0, fontSize: 17, fontWeight: 700, display: "flex", alignItems: "center", gap: 8 }}>
              ⇄ Se detectaron productos con equivalencias
            </h3>
            <p style={{ fontSize: 13, color: "var(--text-muted)", marginTop: 8, marginBottom: 12 }}>
              La cotización <strong>{sugerenciaEquiv.codigoMadre}</strong> quedó guardada. {sugerenciaEquiv.conEquiv.length === 1 ? "1 ítem tiene" : `${sugerenciaEquiv.conEquiv.length} ítems tienen`} productos equivalentes registrados.
              ¿Quieres crear una <strong>cotización alternativa (hija)</strong> usando esas equivalencias?
            </p>
            <div style={{ maxHeight: 260, overflowY: "auto", border: "1px solid var(--border)", borderRadius: 8, marginBottom: 16 }}>
              {sugerenciaEquiv.conEquiv.map((c) => {
                // Precios según la lista de la cotización recién guardada (el
                // formulario ya se limpió, así que se usa la capturada).
                const listaPrecio = sugerenciaEquiv.form?.listado || listado;
                const prodOrig = buscarProductoPorSku(c.sku);
                const precioOrig = prodOrig ? getPrecioBaseParaSKU(prodOrig, listaPrecio, campaignPrices, campanasMargen) : 0;
                const fmtP = (v) => `$${Math.round(Number(v || 0)).toLocaleString("es-CL")}`;
                return (
                  <div key={c.sku} style={{ padding: "10px 12px", borderBottom: "1px solid var(--border)", fontSize: 12.5 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
                      <span style={{ fontWeight: 600 }}>{c.sku} — {c.producto}</span>
                      <span style={{ fontWeight: 700, whiteSpace: "nowrap" }}>{fmtP(precioOrig)}</span>
                    </div>
                    <div style={{ fontSize: 11.5, color: "var(--text-muted)", margin: "4px 0 2px" }}>
                      Equivalencias (precios lista {listaPrecio}):
                    </div>
                    <ul style={{ listStyle: "disc", margin: 0, paddingLeft: 20, display: "flex", flexDirection: "column", gap: 3 }}>
                      {c.equivalencias.map((sku) => {
                        const p = buscarProductoPorSku(sku);
                        const precio = p ? getPrecioBaseParaSKU(p, listaPrecio, campaignPrices, campanasMargen) : 0;
                        return (
                          <li key={sku} style={{ color: "var(--text-muted)" }}>
                            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
                              <span>
                                <strong style={{ color: "var(--text)" }}>{sku}</strong>
                                {p ? ` — ${p.nombre}` : ""}
                              </span>
                              <span style={{ fontWeight: 700, color: precio > 0 && precioOrig > 0 && precio < precioOrig ? "#15803d" : "var(--text)", whiteSpace: "nowrap" }}>
                                {fmtP(precio)}
                              </span>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                );
              })}
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <button className="btn btn-secondary" onClick={() => setSugerenciaEquiv(null)}>No, gracias</button>
              <button className="btn btn-primary" onClick={crearCotizacionHija}>Crear cotización con equivalencias</button>
            </div>
          </div>
        </div>
      )}

      {/* (2026-11-09) Pistola: cada lectura agrega el producto por su código de barras. */}
      {escanerAbierto && (
        <EscanerCodigoBarra
          onLeer={agregarPorCodigoBarra}
          onCerrar={() => setEscanerAbierto(false)}
          ultimo={escanerUltimo}
          ocupado={escanerOcupado}
        />
      )}

      {pickerIndex !== null && (
        <ProductoPickerModal
          productos={productos}
          onSelect={seleccionarProductoDesdePicker}
          onClose={() => setPickerIndex(null)}
          listadoInicial={listado}
          tipoCompra={tipoCompra}
          onProductoCreado={handleProductoCreado}
        />
      )}

      {/* Producto transitorio con >30 días: validar costo antes de cotizarlo. */}
      <ModalValidarTransitorio
        open={validarCosto !== null}
        prod={validarCosto?.prod}
        enBorrador
        actualizado={!!validarCosto?.actualizado}
        onValidado={() => { if (validarCosto) aplicarProductoEnItem(validarCosto.idx, validarCosto.prod); setValidarCosto(null); }}
        onCancelar={() => setValidarCosto(null)}
      />

      <div className="page-header">
        <div>
          <h1 className="page-title">Crear Cotización</h1>
          {madreId && (
            <p className="page-subtitle" style={{ display: "inline-flex", alignItems: "center", gap: 6, marginTop: 4 }}>
              <span style={{ fontSize: 12, fontWeight: 700, padding: "3px 10px", borderRadius: 999, background: "#fef3c7", color: "#a16207", border: "1px solid #fde68a" }}>
                Cotización Alternativa · Hija de la Cotización #{madreId}
              </span>
              <button
                type="button"
                onClick={() => setMadreId(null)}
                title="Desvincular de la cotización madre"
                style={{ fontSize: 11, color: "var(--text-muted)", background: "none", border: "none", cursor: "pointer", textDecoration: "underline" }}
              >
                Desvincular
              </button>
            </p>
          )}
          {/* (2026-11-12) Cotización que nace de un pedido del portal: se dice
              a la vista, porque al guardar el cliente la recibe en su portal. */}
          {solicitudStockId && (
            <p className="page-subtitle" style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 6, marginTop: 4 }}>
              <span
                style={{
                  fontSize: 12, fontWeight: 700, padding: "3px 10px", borderRadius: 999,
                  background: pedidoEsDeOtroCliente ? "#fee2e2" : "#ccfbf1",
                  color: pedidoEsDeOtroCliente ? "#b91c1c" : "#0f766e",
                  border: `1px solid ${pedidoEsDeOtroCliente ? "#fecaca" : "#99f6e4"}`,
                }}
              >
                Pedido del portal N° {solicitudStockId}
                {solicitudStockCliente.nombre ? ` · ${solicitudStockCliente.nombre}` : ""}
              </span>
              <span style={{ fontSize: 12, color: pedidoEsDeOtroCliente ? "#b91c1c" : "var(--text-muted)" }}>
                {pedidoEsDeOtroCliente
                  ? "El cliente de esta cotización no es el del pedido: al guardar NO quedará asociada."
                  : "Al guardar, esta cotización queda asociada a ese pedido y el cliente la ve en su portal."}
              </span>
              <button
                type="button"
                onClick={desvincularPedido}
                title="Esta cotización no es para ese pedido: guardarla sin asociarla"
                style={{ fontSize: 11, color: "var(--text-muted)", background: "none", border: "none", cursor: "pointer", textDecoration: "underline" }}
              >
                Desvincular
              </button>
            </p>
          )}
        </div>
      </div>

      {/* DATOS LICITACIÓN */}
      <div className="surface">
        <div className="surface-header">
          <h3 className="surface-title">Datos de la Cotización</h3>
        </div>
        <div className="surface-body">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Tipo de Cotización *
            </label>
            <select
              className="w-full rounded-md border border-gray-300 px-3 py-2"
              value={tipoCliente}
              onChange={async (e) => {
                const nuevo = e.target.value;
                setTipoCliente(nuevo);
                if (nuevo.toLowerCase() === "cliente particular") {
                  setTipoCompra("Cliente particular");
                  setListado("1");
                  // Cliente particular se asocia automáticamente a "Contado".
                  setCondVenta("Contado");
                  // Para cliente particular el ID se asigna automáticamente: pedimos el preview.
                  setIdLicitacionInput("");
                  setIdPreviewLoading(true);
                  try {
                    const res = await api.get("/licitaciones/next-id");
                    setIdPreview(res?.next ?? null);
                  } catch (err) {
                    console.error("No se pudo obtener el correlativo:", err);
                    setIdPreview(null);
                  } finally {
                    setIdPreviewLoading(false);
                  }
                } else {
                  setIdPreview(null);
                  if (nuevo.toLowerCase() === "entidad pública" && tipoCompra === "Cliente particular") {
                    setTipoCompra("Compra ágil");
                    setListado("2");
                  }
                }
              }}
            >
              <option value="">(Seleccionar)</option>
              <option value="Entidad Pública">Entidad Pública</option>
              <option value="Cliente Particular">Cliente Particular</option>
            </select>
            <p className="text-[11px] text-gray-500 mt-1">
              Define las opciones de tipo de compra disponibles.
            </p>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              ID Cotización{tipoCliente.toLowerCase() === "cliente particular" ? " (auto)" : " *"}
            </label>
            <input
              className="w-full rounded-md border border-gray-300 px-3 py-2 disabled:bg-gray-100 disabled:text-gray-500 disabled:font-semibold"
              value={
                tipoCliente.toLowerCase() === "cliente particular"
                  ? (idPreviewLoading ? "Cargando…" : (idPreview != null ? String(idPreview) : ""))
                  : idLicitacionInput
              }
              onChange={(e) => setIdLicitacionInput(e.target.value)}
              disabled={tipoCliente.toLowerCase() === "cliente particular"}
              placeholder={tipoCliente.toLowerCase() === "cliente particular" ? "Se asigna al guardar" : ""}
            />
            {tipoCliente.toLowerCase() === "cliente particular" && (
              <p className="text-[11px] text-gray-500 mt-1">
                Correlativo automático. El número definitivo se confirma al guardar.
              </p>
            )}
          </div>

          {/* (2026-11-06) Cliente particular: sin «Nombre Cotización» (pedido de
              Ariel). La cotización queda con el nombre del cliente. */}
          {esPublicaForm && (
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Nombre Cotización *
            </label>
            <input
              className="w-full rounded-md border border-gray-300 px-3 py-2 campo-nombre-cotizacion"
              value={nombre}
              onChange={(e) => setNombre(e.target.value)}
            />
          </div>
          )}

          {/* (2026-09-24) Fecha y hora de la COTIZACION, editable. Antes quedaba
              siempre la del momento de guardar, y una cotizacion cargada con
              dias de atraso nacia con la fecha equivocada. En blanco se
              comporta como antes. */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Fecha y Hora de la Cotizacion
            </label>
            <CampoFecha
              type="datetime-local"
              className="w-full rounded-md border border-gray-300 px-3 py-2"
              value={fechaHoraCotizacion}
              onChange={(e) => setFechaHoraCotizacion(e.target.value)}
            />
            <p className="text-xs text-gray-500 mt-1">
              Dejala en blanco para usar la fecha y hora en que se guarde.
            </p>
          </div>

          {!(tipoCliente.toLowerCase() === "cliente particular" || tipoCompra === "Cliente particular") && (
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Fecha y Hora de Cierre *
              </label>
              <CampoFecha
                type="datetime-local"
                className="w-full rounded-md border border-gray-300 px-3 py-2"
                value={fechaHoraCierre}
                onChange={(e) => setFechaHoraCierre(e.target.value)}
              />
            </div>
          )}

          {!esParticular && (
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Monto Presupuesto *
              </label>
              <input
                type="text"
                inputMode="numeric"
                className="w-full rounded-md border border-gray-300 px-3 py-2"
                value={monto}
                onChange={(e) => setMonto(formatearCLDesdeString(e.target.value))}
                placeholder=""
              />
            </div>
          )}

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Tipo de Compra *
            </label>
            <select
              className="w-full rounded-md border border-gray-300 px-3 py-2"
              value={tipoCompra}
              onChange={(e) => {
                const next = e.target.value;
                setTipoCompra(next);
                if (next === "Cliente particular") setListado("1");
                else if (next === "Licitación 9 a 24 meses") setListado("3");
                else setListado("2");
              }}
            >
              {/* Filtrado por tipoCliente: Particular → solo "Cliente particular"; Pública → resto. */}
              {tipoCliente.toLowerCase() === "cliente particular" ? (
                <option value="Cliente particular">Cliente particular</option>
              ) : (
                <>
                  <option value="Compra ágil">Compra ágil</option>
                  <option value="Compra directa">Compra directa</option>
                  <option value="Licitación 0 a 8 meses">Licitación 0 a 8 meses</option>
                  <option value="Licitación 9 a 24 meses">Licitación 9 a 24 meses</option>
                  {/* Si aún no eligen tipo de cliente, mostrar todas las opciones. */}
                  {!tipoCliente && <option value="Cliente particular">Cliente particular</option>}
                </>
              )}
            </select>
            <p className="text-[11px] text-gray-500 mt-1">
              Cliente particular usa Lista 1, Licitación 9 a 24 meses usa Lista 3 (Lista 2 × 1.08); el resto usa Lista 2.
            </p>
          </div>

          {(tipoCompra === "Licitación 0 a 8 meses" || tipoCompra === "Licitación 9 a 24 meses") && (
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Fecha de publicación de resultados *
              </label>
              <CampoFecha
                type="date"
                className="w-full rounded-md border border-gray-300 px-3 py-2"
                value={fechaPublicacionResultados}
                onChange={(e) => setFechaPublicacionResultados(e.target.value)}
              />
            </div>
          )}
        </div>
        </div>
      </div>

      {/* DATOS ENTIDAD */}
      <div className="surface">
        <div className="surface-header">
          <h3 className="surface-title">Datos de la Entidad</h3>
          <button
            className="btn btn-ghost btn-sm"
            onClick={() => setMostrarEntidad(!mostrarEntidad)}
            type="button"
          >
            {mostrarEntidad ? <><ChevronUp size={14} /> Ocultar</> : <><ChevronDown size={14} /> Mostrar</>}
          </button>
        </div>

      <div
        className={`transition-all duration-300 overflow-hidden ${
          mostrarEntidad ? "max-h-[2000px] opacity-100" : "max-h-0 opacity-0"
        }`}
      >
        <div className="surface-body">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div>
            <label className="flex flex-wrap items-center gap-2 text-sm font-medium text-gray-700 mb-1">
              RUT *
              {clienteBloqueado && (
                <span
                  className="inline-flex items-center gap-1 rounded-full border border-red-200 bg-red-100 px-2 py-0.5 text-[11px] font-bold text-red-700"
                  title={estadoMora.override === "bloqueado"
                    ? "Bloqueado manualmente por un administrador"
                    : `Mora de ${estadoMora.diasAtrasoMax} días (máximo ${estadoMora.umbral})`}
                >
                  <AlertTriangle size={11} /> Bloqueado
                </span>
              )}
            </label>
            <ClienteAutocomplete
              modo="rut"
              value={rutEntidad}
              onChange={setRutEntidad}
              onPick={(c) => buscarClientePorRut(c.rut)}
              onBlur={() => buscarClientePorRut(rutEntidad)}
              clientes={clientesSugeridos}
              className={`w-full rounded-md border px-3 py-2 ${clienteBloqueado ? "border-red-400 bg-red-50" : "border-gray-300"}`}
              placeholder="Busca o escribe el RUT…"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Nombre Entidad *
            </label>
            <ClienteAutocomplete
              modo="nombre"
              value={nombreEntidad}
              onChange={setNombreEntidad}
              onPick={(c) => buscarClientePorRut(c.rut)}
              onBlur={() => buscarClientePorNombre(nombreEntidad)}
              clientes={clientesSugeridos}
              className="w-full rounded-md border border-gray-300 px-3 py-2"
              placeholder="Busca o escribe el nombre…"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Giro
            </label>
            <input
              className="w-full rounded-md border border-gray-300 px-3 py-2"
              value={giro}
              onChange={(e) => setGiro(e.target.value)}
              placeholder="Ej: Servicios dentales"
            />
            {/* (2026-10-23) Los giros de la ficha del cliente, para elegir uno con un clic. */}
            <GirosRapidos giros={girosCliente} value={giro} onChange={setGiro} />
          </div>

          {/* Bloqueo por cobranza: se muestra apenas se ingresa el RUT, no al guardar. */}
          {clienteBloqueado && (
            <div
              role="alert"
              className="md:col-span-3 flex flex-wrap items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900"
            >
              <AlertTriangle size={16} className="mt-0.5 shrink-0" />
              <div className="min-w-0 flex-1">
                <b>
                  Cliente bloqueado {estadoMora.override === "bloqueado" ? "por un administrador" : "por deuda"}.
                </b>{" "}
                {estadoMora.override === "bloqueado"
                  ? `El bloqueo es manual${Number(estadoMora.diasAtrasoMax) > 0 ? ` (mora de ${estadoMora.diasAtrasoMax} días)` : ""}: solo un administrador puede levantarlo desde la ficha del cliente.`
                  : `${estadoMora.diasAtrasoMax} días de atraso (máximo permitido ${estadoMora.umbral})${
                      Number(estadoMora.montoVencido) > 0
                        ? `, $${Math.round(Number(estadoMora.montoVencido)).toLocaleString("es-CL")} vencidos`
                        : ""
                    }. Regulariza en Cobranza o solicita el desbloqueo a un administrador.`}{" "}
                No se puede guardar la cotización mientras siga bloqueado.
              </div>
            </div>
          )}
          {!clienteBloqueado && estadoMora?.override === "desbloqueado" && estadoMora?.autoBloqueado && (
            <div className="md:col-span-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-900">
              Cliente desbloqueado manualmente por un administrador (mora de {estadoMora.diasAtrasoMax} días).
            </div>
          )}

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Departamento{tipoCompra !== "Cliente particular" ? " *" : ""}
            </label>
            <input
              className="w-full rounded-md border border-gray-300 px-3 py-2"
              value={departamento}
              onChange={(e) => setDepartamento(e.target.value)}
              disabled={tipoCompra === "Cliente particular"}
              placeholder={tipoCompra === "Cliente particular" ? "No aplica para cliente particular" : ""}
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Municipalidad
            </label>
            <input
              className="w-full rounded-md border border-gray-300 px-3 py-2"
              value={municipalidad}
              onChange={(e) => setMunicipalidad(e.target.value)}
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Región *
            </label>

            <Select
              options={opcionesRegion}
              styles={customStyles}
              placeholder="Seleccione región…"
              menuPortalTarget={document.body}
              isSearchable={true}
              filterOption={filtrarPorTerminos}
              value={opcionesRegion.find((o) => o.value === region) || null}
              onChange={(op) => {
                const nuevaRegion = op ? op.value : "";
                setRegion(nuevaRegion);
                setComuna("");
              }}
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Comuna *
            </label>

            <Select
              options={opcionesComuna(region)}
              styles={customStyles}
              placeholder={region ? "Seleccione comuna…" : "Seleccione región primero"}
              menuPortalTarget={document.body}
              isSearchable={true}
              filterOption={filtrarOpcionComuna}
              isDisabled={!region}
              value={opcionesComuna(region).find((o) => o.value === comuna) || null}
              onChange={(op) => setComuna(op ? op.value : "")}
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Sucursal
            </label>
            <Select
              options={sucursales.map((s) => ({
                value: s.nombre,
                label: s.comuna ? `${s.nombre} — ${s.comuna}` : s.nombre,
              }))}
              styles={customStyles}
              placeholder={
                !rutEntidad ? "Seleccione el cliente primero"
                  : sucursales.length ? "Seleccione sucursal…"
                  : "Sin sucursales registradas"
              }
              menuPortalTarget={document.body}
              isSearchable
              isClearable
              filterOption={filtrarPorTerminos}
              isDisabled={!rutEntidad || sucursales.length === 0}
              value={sucursal ? { value: sucursal, label: sucursal } : null}
              onChange={(op) => elegirSucursal(op ? op.value : "")}
            />
            <p className="text-xs text-gray-500 mt-1">
              Al elegir una sucursal se completa la dirección de despacho.
            </p>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Dirección *
            </label>
            <input
              className="w-full rounded-md border border-gray-300 px-3 py-2"
              value={direccion}
              onChange={(e) => setDireccion(e.target.value)}
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Contacto
            </label>
            <input
              className="w-full rounded-md border border-gray-300 px-3 py-2"
              value={contacto}
              onChange={(e) => setContacto(e.target.value)}
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Email
            </label>
            <input
              type="email"
              className="w-full rounded-md border border-gray-300 px-3 py-2"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Teléfono
            </label>
            <input
              className="w-full rounded-md border border-gray-300 px-3 py-2"
              value={telefono}
              onChange={(e) => setTelefono(e.target.value)}
            />
          </div>

          {/* (Punto 2) Segundo contacto — solo licitaciones (entidad pública) */}
          {!esParticular && (
            <>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Nombre (contacto 2)
                </label>
                <input
                  className="w-full rounded-md border border-gray-300 px-3 py-2"
                  value={contacto2}
                  onChange={(e) => setContacto2(e.target.value)}
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Correo (contacto 2)
                </label>
                <input
                  type="email"
                  className="w-full rounded-md border border-gray-300 px-3 py-2"
                  value={email2}
                  onChange={(e) => setEmail2(e.target.value)}
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Teléfono (contacto 2)
                </label>
                <input
                  className="w-full rounded-md border border-gray-300 px-3 py-2"
                  value={telefono2}
                  onChange={(e) => setTelefono2(e.target.value)}
                />
              </div>
            </>
          )}

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Condiciones de Venta *
            </label>
            <select
              className="w-full rounded-md border border-gray-300 px-3 py-2 disabled:bg-gray-100 disabled:text-gray-500"
              value={condVenta}
              onChange={(e) => setCondVenta(e.target.value)}
              disabled={esParticular && !puedeEditarCondVenta}
            >
              <option value="">Seleccione…</option>
              <option value="30 días">30 días</option>
              <option value="Contado">Contado</option>
            </select>
            {esParticular && !puedeEditarCondVenta && (
              <p className="text-[11px] text-gray-500 mt-1">
                Cliente particular: condición fija en "Contado".
              </p>
            )}
          </div>
        </div>
        </div>
      </div>
      </div>

      {/* ÍTEMS */}
      <div className="surface">
        <div className="surface-header" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
          <h3 className="surface-title">Ítems</h3>
          <div style={{ display: "inline-flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          {/* (2026-11-12) Pedido de Ariel: el pistoleo va en la sección Ítems
              (antes estaba abajo, junto a «+ Agregar Ítem», y no se veía). */}
          <button
            type="button"
            onClick={() => { setEscanerUltimo(null); setEscanerAbierto(true); }}
            className={`btn btn-sm btn-pistolear-codigo ${escanerAbierto ? "btn-primary" : "btn-secondary"}`}
            title="Agregar productos leyendo su código de barras con la pistola: busca el código en los productos registrados y trae sus datos"
            style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
          >
            <ScanBarcode size={14} /> Pistolear código
          </button>
          {/* (2026-11-03) Productos con la ficha técnica incompleta: mientras
              haya alguno, la cotización se guarda sin PDF. */}
          <ChipSinFicha productos={productosSinFicha} admin={esAdmin} />
          {/* (2026-12-18) Cuántas líneas llevan un producto con quiebre de stock. */}
          {itemsEnQuiebre > 0 && (
            <span
              className="chip-quiebre-items"
              title="Productos que Compras declaró con quiebre de stock en Gestión de compras. Puedes cotizarlos, pero confirma el plazo de entrega antes de comprometerlo."
              style={{ display: "inline-flex", alignItems: "center", gap: 5, padding: "3px 10px", borderRadius: 999, border: "1px solid #fdba74", background: "#fff7ed", color: "#c2410c", fontSize: 11.5, fontWeight: 700, whiteSpace: "nowrap" }}
            >
              <AlertTriangle size={13} /> {itemsEnQuiebre} con quiebre de stock
            </span>
          )}
          {/* (2026-10-07) Todas las fichas técnicas de los productos de la
              cotización en un ZIP (los que están en el catálogo). */}
          <BotonDescargarFichas
            productos={(() => {
              const vistos = new Set();
              const lista = [];
              for (const it of items) {
                const sku = String(it.sku || "").trim();
                const nombre = String(it.producto || "").trim();
                const p = (sku && productos.find((x) => String(x.sku || "").trim() === sku)) || (nombre && productos.find((x) => String(x.nombre || "").trim() === nombre)) || null;
                if (p?.id && !vistos.has(p.id)) { vistos.add(p.id); lista.push(p); }
              }
              return lista;
            })()}
            nombreZip={`fichas-tecnicas-${(idLicitacionInput || "nueva-cotizacion").toString().trim()}`}
            onAviso={(tipo, mensaje) => setToast({ type: tipo, message: mensaje })}
          />
          </div>
        </div>
        <div className="surface-body">

      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={handleDragEnd}
      >
        <SortableContext
          items={items.map((it) => it.id)}
          strategy={verticalListSortingStrategy}
        >
          <div className="space-y-3 max-h-[900px] overflow-y-auto pr-2">
            {items.map((it, index) => {
              const margenItem = calcularMargenItem(it);
              const isLowMargin = margenItem > 0 && margenItem < 20;
              // Cotización hija: ítems con equivalencias disponibles se destacan
              // y ofrecen el selector para cambiar al producto equivalente.
              const equivOpciones = Array.isArray(it.equivOpciones)
                ? it.equivOpciones.map((sku) => buscarProductoPorSku(sku)).filter(Boolean)
                : [];
              const tieneEquiv = equivOpciones.length > 1;
              // Producto sin peso registrado: destaque propio (violeta) — la
              // cotización caerá a "Pendiente Aprobación Peso" al guardarse.
              const tieneProductoSel = Boolean(String(it.sku || "").trim() || String(it.producto || "").trim());
              const sinPeso = tieneProductoSel && getPesoParaItem(it) === 0;
              // Producto del catálogo detrás de la línea (ficha técnica y botón Editar).
              const prodLinea = buscarProductoPorSku(it.sku) || productos.find((p) => String(p.nombre || "").trim() === String(it.producto || "").trim() && String(it.producto || "").trim()) || null;
              // (2026-12-18) Producto con quiebre de stock vigente: franja naranja + advertencia.
              const quiebre = tieneProductoSel ? quiebreDeLinea(idxQuiebres, it) : null;

              return (
                <SortableItem
                  key={it.id}
                  itemId={it.id}
                  onInsertAfter={() => insertarItemDespues(index)}
                  canInsertAfter={true}
                >
                  {({ dragHandleProps, onInsertAfter }) => (
                    <div
                      className={`bg-white border rounded-lg p-4 shadow-sm space-y-3 ${
                        isLowMargin ? "border-red-400 bg-red-50" : sinPeso ? "border-violet-500 bg-violet-50" : tieneEquiv ? "border-amber-400 bg-amber-50" : quiebre ? "border-orange-400 bg-orange-50" : "border-gray-200"
                      }${quiebre ? " item-con-quiebre" : ""}`}
                      style={{
                        ...(sinPeso ? { boxShadow: "0 0 0 1px #8b5cf6, 0 1px 2px rgba(139,92,246,.25)" } : null),
                        // La franja izquierda se suma a los otros destaques (bajo margen, sin peso, equivalencias).
                        // El fondo va en línea: la clase bg-white de la tarjeta le gana a las bg-*-50.
                        ...(quiebre ? { borderLeft: "6px solid #ea580c", background: "#fff7ed" } : null),
                      }}
                    >
                    {quiebre && (
                      <div className="aviso-quiebre-linea" role="alert" style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", padding: "6px 10px", borderRadius: 8, background: "repeating-linear-gradient(135deg, #fff7ed 0 14px, #ffedd5 14px 28px)", border: "1px solid #fdba74" }}>
                        <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 11.5, fontWeight: 700, color: "#c2410c", whiteSpace: "nowrap" }}>
                          <AlertTriangle size={14} /> Producto con quiebre de stock
                        </span>
                        <span style={{ fontSize: 11, color: "#9a3412", minWidth: 0, overflowWrap: "anywhere" }}>
                          — {detalleQuiebre(quiebre)}. Confirma el plazo de entrega con Compras antes de comprometerlo.
                        </span>
                      </div>
                    )}
                    {sinPeso && (
                      <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 10px", borderRadius: 8, background: "linear-gradient(90deg,#f5f3ff,#ede9fe)", border: "1px solid #c4b5fd" }}>
                        <span style={{ fontSize: 11.5, fontWeight: 700, color: "#6d28d9" }}>
                          ⚖ Producto sin peso registrado
                        </span>
                        <span style={{ fontSize: 11, color: "#7c3aed" }}>
                          — la cotización quedará en "Pendiente Aprobación Peso" y el flete no lo considera
                        </span>
                      </div>
                    )}
                    {tieneEquiv && (
                      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", padding: "6px 10px", borderRadius: 8, background: "#fffbeb", border: "1px solid #fde68a" }}>
                        <span style={{ fontSize: 11.5, fontWeight: 700, color: "#a16207" }}>
                          ⇄ Producto con equivalencias
                        </span>
                        <select
                          className="input"
                          value={String(it.sku || "").trim()}
                          onChange={(e) => aplicarEquivalencia(index, e.target.value)}
                          style={{ fontSize: 12, maxWidth: 460, padding: "4px 8px" }}
                          title="Elegir el producto equivalente para esta cotización alternativa"
                        >
                          {equivOpciones.map((p, i) => {
                            const skuOp = String(p.sku || "").trim();
                            const precioOp = getPrecioBaseParaSKU(p, listado, campaignPrices, campanasMargen);
                            return (
                              <option key={skuOp} value={skuOp}>
                                {i === 0 ? "(Original) " : `(Equiv. ${i}) `}{skuOp} — {p.nombre} — ${Number(precioOp || 0).toLocaleString("es-CL")}
                              </option>
                            );
                          })}
                        </select>
                      </div>
                    )}
                    <div className="grid grid-cols-1 md:grid-cols-[repeat(24,minmax(0,1fr))] gap-4 items-end fila-item-cot">
                      <div className="md:col-span-1">
                        <label className="block text-xs text-gray-600 mb-1">
                          Items
                        </label>
                        <div className="w-full h-10 rounded-md border border-gray-300 px-3 flex items-center justify-center font-semibold bg-gray-50">
                          {index + 1}
                        </div>
                      </div>

                      <div className={esAdmin ? "md:col-span-3" : "md:col-span-3"}>
                        {/* (2026-10-22) «Editar» abre Editar Producto en otra pestaña; al guardar,
                            esta cotización toma los cambios en vivo. Va junto al SKU porque la
                            cabecera de Producto (vista admin, 135 px a 1280) no tiene espacio. */}
                        <div className="flex items-center mb-1 cab-sku-editar" style={{ gap: 6, flexWrap: "nowrap", height: 20, overflow: "hidden" }}>
                          <label className="block text-xs text-gray-600" style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", minWidth: 0 }}>
                            SKU
                          </label>
                          <BotonEditarProducto producto={prodLinea} />
                        </div>
                        <Select
                          options={opcionesSKU}
                          styles={customStyles}
                          placeholder="Seleccione SKU…"
                          menuPortalTarget={document.body}
                          isSearchable={true}
                          filterOption={filtrarPorTerminos}
                          formatOptionLabel={etiquetaOpcionSku}
                          components={{ MenuList: MenuListLimitada }}
                          value={opcionesSKU.find((o) => o.value === it.sku) || null}
                          onChange={(op) =>
                            actualizarItem(index, "sku", op ? op.value : "")
                          }
                        />
                      </div>

                      <div className={esAdmin ? "md:col-span-4" : "md:col-span-9"}>
                        <div className="flex items-center justify-between mb-1 cab-producto-ficha" style={{ gap: 6, flexWrap: "nowrap", height: 20, overflow: "hidden" }}>
                          <div style={{ display: "inline-flex", alignItems: "center", gap: 6, flexWrap: "nowrap", minWidth: 0, flex: "1 1 auto" }}>
                          <label className="block text-xs text-gray-600" style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", minWidth: 0 }} title="Producto">
                            Producto *
                          </label>
                          {/* Ficha técnica del producto de la línea (2026-10-03).
                              (2026-11-03) Verde = ficha completa, rojo = incompleta. */}
                          <BotonFichaTecnica
                            producto={prodLinea}
                            completa={fichaTecnicaCompleta(prodLinea)}
                            admin={esAdmin}
                            onError={(m) => setToast({ type: "error", message: m })}
                          />
                          </div>
                          <button
                            type="button"
                            onClick={() => setPickerIndex(index)}
                            title="Buscar producto en el catálogo"
                            style={{
                              marginLeft: "auto",
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 5,
                              padding: "0 8px",
                              height: 20,
                              whiteSpace: "nowrap",
                              flexShrink: 0,
                              borderRadius: 999,
                              border: "1px solid #25b7bd",
                              background: "#fff",
                              color: "#178a8f",
                              fontSize: 11,
                              fontWeight: 700,
                              cursor: "pointer",
                              letterSpacing: ".02em",
                              boxShadow: "0 1px 3px -1px rgba(37,183,189,.25)",
                              transition: "all .15s cubic-bezier(.4, 0, .2, 1)",
                            }}
                            onMouseEnter={(e) => {
                              e.currentTarget.style.background = "linear-gradient(135deg, #25b7bd 0%, #178a8f 100%)";
                              e.currentTarget.style.color = "#fff";
                              e.currentTarget.style.boxShadow = "0 3px 10px -2px rgba(37,183,189,.55)";
                              e.currentTarget.style.transform = "translateY(-1px)";
                            }}
                            onMouseLeave={(e) => {
                              e.currentTarget.style.background = "#fff";
                              e.currentTarget.style.color = "#178a8f";
                              e.currentTarget.style.boxShadow = "0 1px 3px -1px rgba(37,183,189,.25)";
                              e.currentTarget.style.transform = "translateY(0)";
                            }}
                          >
                            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
                              <circle cx="11" cy="11" r="8"/>
                              <line x1="21" y1="21" x2="16.65" y2="16.65"/>
                            </svg>
                            <span className="txt-buscar-catalogo">Buscar catálogo</span>
                          </button>
                        </div>
                        <Select
                          options={opcionesProducto}
                          styles={customStyles}
                          placeholder="Seleccione producto…"
                          menuPortalTarget={document.body}
                          isSearchable={true}
                          filterOption={filtrarPorTerminos}
                          value={
                            opcionesProducto.find((o) => o.value === it.producto) ||
                            null
                          }
                          onChange={(op) =>
                            actualizarItem(index, "producto", op ? op.value : "")
                          }
                          components={{
                            SingleValue: ProductoSingleValue,
                            MenuList: MenuListLimitada,
                          }}
                          setTooltip={setTooltip}
                        />
                      </div>

                      <div className="md:col-span-2">
                        <label className="block text-xs text-gray-600 mb-1">
                          Formato
                        </label>
                        <input
                          className="w-full h-10 rounded-md border border-gray-300 px-3 text-sm"
                          value={it.formato}
                          onChange={(e) =>
                            actualizarItem(index, "formato", e.target.value)
                          }
                        />
                      </div>

                      <div className="md:col-span-2">
                        <label className="block text-xs text-gray-600 mb-1">
                          Cantidad *
                        </label>
                        <input
                          type="number"
                          min="1"
                          className="w-full h-10 rounded-md border border-gray-300 px-3 text-sm no-spinner"
                          value={it.cantidad}
                          onInput={(e) => {
                            e.target.value = e.target.value.replace(/[^0-9]/g, "");
                            if (e.target.value === "" || Number(e.target.value) <= 0) {
                              e.target.value = "1";
                            }
                          }}
                          onChange={(e) =>
                            actualizarItem(index, "cantidad", e.target.value)
                          }
                        />
                      </div>

                      <div className="md:col-span-2">
                        <label className="block text-xs text-gray-600 mb-1">
                          Precio Unitario
                        </label>

                        <input
                          type="text"
                          inputMode="numeric"
                          className="w-full h-10 rounded-md border border-gray-300 px-3 text-sm font-semibold bg-white"
                          value={
                            (it.precioUnitarioStr ?? "").toString() !== ""
                              ? it.precioUnitarioStr
                              : formatearCLDesdeString(
                                  String(
                                    Number(it.precio || 0) +
                                      Number(fletePorUnidad || 0)
                                  )
                                )
                          }
                          onChange={(e) =>
                            actualizarPrecioUnitario(index, e.target.value)
                          }
                          onBlur={() => finalizarEdicionPrecioUnitario(index)}
                        />
                      </div>

                      {(esAdmin || verCostos) && (
                        <div className="md:col-span-2">
                          <label className="block text-xs text-gray-600 mb-1">
                            Costo
                          </label>
                          <input
                            type="text"
                            inputMode="numeric"
                            className={`w-full h-10 rounded-md border border-gray-300 px-3 text-sm font-semibold ${esAdmin ? "bg-white" : "bg-gray-50"}`}
                            value={
                              (it.costoStr ?? "").toString() !== ""
                                ? it.costoStr
                                : formatearCLDesdeString(
                                    String(Math.round(Number(getCostoParaItem(it) || 0)))
                                  )
                            }
                            readOnly={!esAdmin}
                            title={`${String(listado) === "1" ? "Costo 1 del producto, el de la lista 1" : `Costo 2 del producto, el de la lista ${listado} (si no tiene, el Costo 1)`}${esAdmin ? "" : " · solo lectura"}`}
                            onChange={(e) => { if (esAdmin) actualizarCostoItem(index, e.target.value); }}
                            onBlur={() => { if (esAdmin) finalizarEdicionCosto(index); }}
                          />
                        </div>
                      )}

                      {/* Margen por línea visible para TODOS (pedido 2026-08-27);
                          el campo Costo editable sigue siendo solo de admin. */}
                      <div className="md:col-span-2">
                        <label className="block text-xs text-gray-600 mb-1">
                          Margen
                        </label>
                        <input
                          className="w-full h-10 rounded-md border border-gray-300 px-3 text-sm bg-gray-50"
                          readOnly
                          value={(() => {
                            const costo = getCostoParaItem(it);
                            const precioBase = Number(it.precio || 0);
                            if (precioBase <= 0) return "0.00%";
                            const margen = ((precioBase - costo) / precioBase) * 100;
                            return `${margen.toFixed(2)}%`;
                          })()}
                        />
                      </div>

                      <div className="md:col-span-2">
                        <label className="block text-xs text-gray-600 mb-1">
                          Total
                        </label>
                        <div className="h-10 flex items-center font-semibold whitespace-nowrap">
                          ${Number(it.total).toLocaleString("es-CL")}
                        </div>
                      </div>

                      <div
                        className={`flex justify-end ${
                          esAdmin ? "md:col-span-3" : "md:col-span-3"
                        }`}
                      >
                        <div className="flex items-center gap-2 whitespace-nowrap">
                          <button
                            onClick={() => toggleObservacion(index)}
                            className="item-action-btn"
                            title="Nota de ítem"
                            type="button"
                          >
                            {it.mostrarObs ? <Minus size={14} /> : <MessageSquare size={14} />}
                          </button>

                          {items.length > 1 && (
                            <button
                              onClick={() => eliminarItem(index)}
                              className="item-action-btn item-action-danger"
                              type="button"
                              title="Eliminar ítem"
                            >
                              <Trash2 size={14} />
                            </button>
                          )}
                        </div>
                      </div>

                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        ref={dragHandleProps.ref}
                        {...dragHandleProps}
                        className="item-action-btn item-drag-handle"
                        style={{ touchAction: "none" }}
                        title="Arrastrar para reordenar"
                        type="button"
                      >
                        <GripVertical size={14} />
                      </button>

                      <button
                        type="button"
                        onClick={onInsertAfter}
                        className="item-action-btn item-action-primary"
                        title="Agregar ítem debajo"
                      >
                        <Plus size={14} />
                      </button>

                      {/* (2026-11-12) Con qué precios se ha adjudicado este producto en
                          Mercado Público, para validar el precio antes de ofertarlo. */}
                      <BotonPreciosAdjudicados
                        sku={it.sku}
                        producto={it.producto}
                        precioActual={Number(it.precio || 0) + Number(fletePorUnidad || 0)}
                      />

                    </div>

                    {it.mostrarObs && (
                      <div className="grid grid-cols-1 md:grid-cols-[repeat(24,minmax(0,1fr))] transition-all">
                        <div className="md:col-span-12">
                          <label className="block text-xs text-gray-600 mb-1">
                            Observación
                          </label>
                          <input
                            className="w-full h-10 rounded-md border border-gray-300 px-3 text-sm"
                            value={it.observacion}
                            onChange={(e) =>
                              actualizarItem(index, "observacion", e.target.value)
                            }
                          />
                        </div>
                      </div>
                    )}
                  </div>
                  )}
                </SortableItem>
              );
            })}
          </div>
        </SortableContext>
      </DndContext>

        </div>
      </div>

      {/* RESUMEN */}
      <div className="surface">
        <div className="surface-header">
          <h3 className="surface-title">Resumen</h3>
        </div>
        <div className="surface-body">

        <div className="mb-6">
          <p className="form-section-title">Logística</p>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Cantidad de Productos
              </label>
              <div className="form-display form-display-value">
                {cantidadProductos}
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Flete Estimado
              </label>
              {/* (2026-09-14) Cliente particular: flete POR PAGAR — sin cobro
                  de flete en la cotización; el cliente lo paga al courier. */}
              {(esParticular || tipoCompra === "Cliente particular") && (
                <>
                  <label style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 12.5, color: "#0f172a", marginBottom: 6, cursor: "pointer" }}>
                    <input
                      type="checkbox"
                      checked={fletePorPagar}
                      onChange={(e) => {
                        const v = e.target.checked;
                        setFletePorPagar(v);
                        if (v) {
                          setRetiroEnLocal(false);
                          setFleteEstimado(0);
                          setFleteCalculado(true);
                        } else {
                          setFleteCalculado(Number(fleteEstimado) > 0);
                        }
                      }}
                      style={{ width: 15, height: 15 }}
                    />
                    <span>
                      <strong>Flete por pagar</strong>
                      <span style={{ color: "var(--text-muted)" }}> — lo paga el cliente al courier</span>
                    </span>
                  </label>
                  {/* (2026-10-14) Entrega en local: el cliente retira en nuestro
                      local, flete $0. Excluyente con "flete por pagar". */}
                  <label style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 12.5, color: "#0f172a", marginBottom: 6, cursor: "pointer" }}>
                    <input
                      type="checkbox"
                      checked={retiroEnLocal}
                      onChange={(e) => {
                        const v = e.target.checked;
                        setRetiroEnLocal(v);
                        if (v) {
                          setFletePorPagar(false);
                          setFleteEstimado(0);
                          setFleteCalculado(true);
                        } else {
                          setFleteCalculado(Number(fleteEstimado) > 0);
                        }
                      }}
                      style={{ width: 15, height: 15 }}
                    />
                    <span>
                      <strong>Entrega en local</strong>
                      <span style={{ color: "var(--text-muted)" }}> — el cliente retira en nuestro local, flete $0</span>
                    </span>
                  </label>
                </>
              )}
              {/* Edición manual SOLO admin (pedido 2026-09-01): el resto lo
                  fija únicamente con el botón de cálculo de la calculadora. */}
              {fletePorPagar ? (
                <div className="form-display form-display-value" style={{ color: "#b45309", fontWeight: 700 }}>
                  POR PAGAR
                </div>
              ) : retiroEnLocal ? (
                <div className="form-display form-display-value" style={{ color: "#0f766e", fontWeight: 700 }}>
                  ENTREGA EN LOCAL · $0
                </div>
              ) : fleteSanBernardo ? (
                /* (2026-11-09) Destino San Bernardo: $0 fijo, sin calculadora
                   ni edición manual. */
                <>
                  <div className="form-display form-display-value" style={{ color: "#15803d", fontWeight: 700 }}>
                    GRATIS · $0
                  </div>
                  <div className="field-hint">Destino San Bernardo: despacho sin costo, no requiere cálculo.</div>
                </>
              ) : esAdmin ? (
                <input
                  type="number"
                  className="w-full h-10 rounded-md border border-gray-300 px-3"
                  value={fleteEstimado}
                  onChange={(e) => {
                    setFleteEstimado(e.target.value);
                    if (String(e.target.value).trim() !== "") setFleteCalculado(true);
                  }}
                />
              ) : (
                <>
                  <div className="form-display form-display-value">
                    ${Number(fleteEstimado || 0).toLocaleString("es-CL")}
                  </div>
                  <div className="field-hint">Se fija con la calculadora de flete.</div>
                </>
              )}
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Flete por Unidad
              </label>
              <div className="form-display">
                ${fletePorUnidad.toLocaleString("es-CL")}
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Centímetro cúbico general (cm³)
              </label>
              <div className="form-display form-display-value">
                {metroCubicoGeneral.toFixed(2)}
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Peso total (kg)
              </label>
              <div className="form-display form-display-value">
                {pesoTotalGeneral.toFixed(2)}
              </div>
            </div>
          </div>

          {/* `origen="portal"` cuando la cotización nace de un pedido del
              portal. El id del pedido va aparte: con el, el backend revisa si
              trae productos de otra casa dental y en ese caso el mínimo de
              despacho gratis en la RM sube de $70.000 a $150.000. */}
          <CalculadoraFlete
            pesoTotal={pesoTotalGeneral}
            volumenTotal={metroCubicoGeneral}
            regionCliente={region}
            comunaCliente={comuna}
            direccionCliente={direccion}
            tipoCotizacion={esParticular || tipoCompra === "Cliente particular" ? "particular" : "publico"}
            totalCompra={totalConIVA}
            origen={solicitudStockId ? "portal" : ""}
            solicitudStockId={solicitudStockId || null}
            deshabilitado={fletePorPagar || retiroEnLocal || fleteSanBernardo}
            onAplicar={(neto) => {
              setFleteEstimado(neto);
              setFleteCalculado(true);
            }}
          />
        </div>

        <div>
          <p className="form-section-title">Financiero</p>
          <div className="grid grid-cols-1 md:grid-cols-5 gap-6">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Margen General
              </label>
              <div className="form-display">
                {margenGeneral.toFixed(2)}%
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Neto
              </label>
              <div className="form-display form-display-value">
                ${totalNeto.toLocaleString("es-CL")}
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                IVA 19%
              </label>
              <div className="form-display">
                ${totalIVA.toLocaleString("es-CL")}
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Total
              </label>
              <div className="form-display form-display-value">
                ${totalConIVA.toLocaleString("es-CL")}
              </div>
            </div>

            {!esParticular && (
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  % Presupuesto
                </label>
                <div
                  className={`form-display form-display-value ${colorPresupuesto}`}
                >
                  {porcentajePresupuesto > 0
                    ? formatPorcentajePresupuesto(porcentajePresupuesto)
                    : "0%"}
                </div>
              </div>
            )}
          </div>
        </div>
        </div>
      </div>

      {/* OBSERVACIONES */}
      <div className="surface">
        <div className="surface-header">
          <h3 className="surface-title">Observaciones</h3>
        </div>
        <div className="surface-body">
          {/* (2026-11-05) En Mercado Público ambos campos son obligatorios.
              (2026-11-06) En cliente particular el tiempo de entrega no va. */}
          {esPublicaForm && (
          <>
          <label>
            Tiempo de Entrega<span style={{ color: "#dc2626" }}> *</span>
          </label>
          <input
            className="w-full rounded-md border border-gray-300 px-3 py-2 campo-tiempo-entrega"
            style={{ marginBottom: 12 }}
            value={tiempoEntrega}
            maxLength={200}
            onChange={(e) => setTiempoEntrega(e.target.value)}
            placeholder="Ej: 5 días hábiles desde la orden de compra"
          />
          </>
          )}
          <label>
            Observaciones generales{esPublicaForm && <span style={{ color: "#dc2626" }}> *</span>}
          </label>
          <textarea
            style={{ minHeight: "110px" }}
            value={observaciones}
            onChange={(e) => setObservaciones(e.target.value)}
            placeholder="Escribe observaciones generales para la licitación…"
          />
        </div>
      </div>

      {/* BOTONES */}
      <div className="btn-row" style={{ marginTop: "8px", paddingBottom: "32px" }}>
        <button
          onClick={agregarItem}
          className="btn btn-primary"
          type="button"
        >
          + Agregar Ítem
        </button>

        <button
          type="button"
          onClick={limpiarDatos}
          className="btn btn-secondary"
        >
          Limpiar Datos
        </button>

        <button
          onClick={() => guardarLicitacion()}
          disabled={guardando || generandoPDF || clienteBloqueado}
          title={clienteBloqueado ? "Cliente bloqueado por cobranza: no se puede guardar la cotización" : undefined}
          className={`btn btn-primary ${guardando || generandoPDF || clienteBloqueado ? "opacity-60 cursor-not-allowed" : ""}`}
          type="button"
        >
          Guardar Cotización
        </button>
      </div>
    </div>
  );
}

/* ── Autocompletado de entidad (busca cliente por RUT o nombre, con estilo
   propio en vez del <datalist> nativo). Permite también texto libre. ──────── */
function ClienteAutocomplete({ modo, value, onChange, onPick, onBlur, clientes, className, placeholder }) {
  const [open, setOpen] = useState(false);
  const [activo, setActivo] = useState(-1);
  const boxRef = useRef(null);

  const norm = (s) => (s || "").toString().toLowerCase().replace(/[.\-\s]/g, "");
  const q = (value || "").toString().toLowerCase().trim();
  const qn = norm(value);

  const sugerencias = useMemo(() => {
    if (!q) return [];
    const res = [];
    for (const c of clientes || []) {
      const nombre = (c.nombre || "").toLowerCase();
      const rut = (c.rut || "").toLowerCase();
      const match =
        modo === "rut"
          ? rut.includes(q) || (qn && norm(c.rut).includes(qn))
          : nombre.includes(q) || (qn && norm(c.rut).includes(qn));
      if (match) res.push(c);
      if (res.length >= 8) break;
    }
    return res;
  }, [clientes, q, qn, modo]);

  useEffect(() => {
    function onDoc(e) {
      if (boxRef.current && !boxRef.current.contains(e.target)) setOpen(false);
    }
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);

  const elegir = (c) => {
    onPick(c);
    setOpen(false);
    setActivo(-1);
  };

  return (
    <div ref={boxRef} style={{ position: "relative" }}>
      <input
        className={className}
        value={value}
        placeholder={placeholder}
        autoComplete="off"
        onChange={(e) => { onChange(e.target.value); setOpen(true); setActivo(-1); }}
        onFocus={() => { if (value) setOpen(true); }}
        onBlur={onBlur}
        onKeyDown={(e) => {
          if (!open || !sugerencias.length) return;
          if (e.key === "ArrowDown") { e.preventDefault(); setActivo((a) => Math.min(a + 1, sugerencias.length - 1)); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setActivo((a) => Math.max(a - 1, 0)); }
          else if (e.key === "Enter" && activo >= 0) { e.preventDefault(); elegir(sugerencias[activo]); }
          else if (e.key === "Escape") setOpen(false);
        }}
      />
      {open && sugerencias.length > 0 && (
        <div
          style={{
            position: "absolute", zIndex: 1000, top: "calc(100% + 2px)", left: 0, right: 0,
            background: "#fff", border: "1px solid #d1d5db", borderRadius: 8,
            boxShadow: "0 8px 24px rgba(0,0,0,.12)", maxHeight: 260, overflowY: "auto",
          }}
        >
          {sugerencias.map((c, i) => (
            <button
              type="button"
              key={i}
              onMouseDown={(e) => { e.preventDefault(); elegir(c); }}
              onMouseEnter={() => setActivo(i)}
              style={{
                display: "block", width: "100%", textAlign: "left", padding: "8px 12px",
                border: "none", borderBottom: "1px solid #f1f5f9", cursor: "pointer",
                background: i === activo ? "#eff6ff" : "#fff",
              }}
            >
              <div style={{ fontSize: 13, fontWeight: 600, color: "#111827" }}>
                {modo === "rut" ? (c.rut || "—") : (c.nombre || "—")}
              </div>
              <div style={{ fontSize: 12, color: "#6b7280" }}>
                {modo === "rut" ? (c.nombre || "") : (c.rut || "")}
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
