// DetalleLicitacion.jsx
// ✅ Regla: TODOS los campos se editan SOLO cuando estado === "En espera"
// ✅ Estado editable, excepto "Pendiente Aprobación" para no-admin
// ✅ Además: cuando está bloqueado, los campos se ven GRIS (disabled styles)
// ✅ Drag & drop / ítems / flete / observaciones / entidad / licitación: bloqueados si no está "En espera"

// ✅ FIX ORDEN:
// - items_licitacion YA tiene columna `orden` (según tu screenshot)
// - CARGA desde BD: .order("orden").order("id")
// - GUARDAR: escribe `orden` (idx+1) en cada ítem
// - DRAG: persiste el reorder al tiro en localStorage (no esperar al useEffect)

import React, { useEffect, useMemo, useRef, useState, useCallback } from "react";
import { api } from "../lib/api";
import { CampoObservacionInterna } from "../components/ComentarioDocumento";

// (2026-11-26) Documentos que llevan observación interna al cargarlos.
const TIPOS_CON_OBSERVACION = ["orden_compra", "guia_despacho", "factura", "factura_boleta"];
import { useParams, useNavigate, useLocation, Link } from "react-router-dom";
import Toast from "../components/Toast";
import DropdownSelect from "../components/ui/DropdownSelect";
import ConfirmModal from "../components/ConfirmModal";
import ModalValidarTransitorio from "../components/ModalValidarTransitorio";
import DateFilter from "../components/DateFilter";
import Select, { components } from "react-select";
import ProductoPickerModal from "../components/ProductoPickerModal";
import CalculadoraFlete from "../components/CalculadoraFlete";
import BotonFichaTecnica from "../components/BotonFichaTecnica";
import BotonEditarProducto from "../components/BotonEditarProducto";
import BotonPreciosAdjudicados from "../components/PreciosAdjudicadosMP";
import BotonDescargarFichas from "../components/BotonDescargarFichas";
import ChipSinFicha from "../components/ChipSinFicha";
import { fichaTecnicaCompleta, productoDeItem, productosSinFichaDeItems, resumenSinFicha } from "../utils/fichaTecnicaCompleta";
import EstadoBsaleBadge from "../components/EstadoBsale";
import BotonImprimirCarta from "../components/BotonImprimirCarta";
import AnularGuiaBsale from "../components/AnularGuiaBsale";
import BotonImprimirTermica from "../components/BotonImprimirTermica";
import { useEstadosBsale } from "../lib/estadosBsale";
import EmitirDespachoBsale from "../components/EmitirDespachoBsale";
import DocumentoLibreBsale from "../components/DocumentoLibreBsale";
import AvisarClienteModal from "../components/AvisarClienteModal";
import { generarPDFcotizacion } from "../utils/generarPDFcotizacion";
import { calcularLista3, costoDeLista } from "../lib/listas";
import { precioCampanaMargen, campanaDeLinea } from "../lib/campanasMargen";
import { useUnsavedChanges } from "../context/UnsavedChangesContext";
import { GripVertical, Plus, Trash2, MessageSquare, Minus, ChevronUp, ChevronDown, Ban, History, Mail } from "lucide-react";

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
import { condicionParaCotizacion } from "../lib/condicionesVenta";
import { leerGiros, tieneGiro } from "../lib/giros";
import { fmtFechaHoraChile as fmtFechaHoraCL } from "../lib/fechaChile";
import { GirosRapidos } from "../components/GirosEditor";
import { escucharProductosActualizados, itemEsDelProducto } from "../lib/productosCanal";
import { avisoEliminarFacturaConNotas, notasDeFactura, textoNotas } from "../lib/notasSinFactura";
import { REGIONES_CHILE, filtrarOpcionComuna, fleteGratisSanBernardo } from "../constants/regiones";
import useAuth from "../hooks/useAuth";
import HistoriaPostventaCotizacion, { useHistoriaPostventa } from "../components/postventa/HistoriaPostventaCotizacion";
import CampoFecha from "../components/ui/CampoFecha";
import { calzaSkuMarca, skuMarcaDe } from "../lib/skuProducto";
import { etiquetaOpcionSku } from "../lib/opcionSku";

// Correos autorizados a aprobar cotizaciones (además del administrador).
const APROBADORES_AUTORIZADOS = [
  "benja.alarcon.z@gmail.com",
  "diego.cruz@bvan.cl",
  "ventas@amsodentmedical.cl",
];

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
   HELPERS
============================================================ */
function redondear(valor) {
  const entero = Math.floor(valor);
  const decimal = valor - entero;
  return decimal >= 0.5 ? entero + 1 : entero;
}

function formatear(valor) {
  return Number(valor).toLocaleString("es-CL");
}

function generarUid() {
  if (typeof crypto !== "undefined" && crypto.randomUUID)
    return crypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

/* ============================================================
   ✅ CL $ helpers (para Precio Unitario editable)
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

function parseMontoFlexible(value) {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (typeof value === "string") return parseMontoCL(value);
  return 0;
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

function calcularBrutoDesdeNeto(neto) {
  return redondear(Number(neto || 0) * 1.19);
}

function fechaHoyISO() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

// Formatea una fecha guardada en DB (date o timestamptz) como dd-mm-yyyy
// SIN pasar por `new Date()` — el constructor de Date introduce shifts de
// timezone que pueden cambiar el día (e incluso "intercambiar" día y mes
// si el formato no es ISO estricto). Toma los primeros 10 chars y los
// reordena por string directamente.
function formatearFechaCorta(fecha) {
  if (!fecha) return "—";
  const s = String(fecha).slice(0, 10);
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  return s;
}

// Toma una fecha posiblemente timestamptz (ej "2026-05-15T03:00:00+00:00")
// y la convierte a YYYY-MM-DD para usar con DateFilter.
function aIsoFechaCorta(fecha) {
  if (!fecha) return "";
  const s = String(fecha).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : "";
}

// Precio base según la lista activa. Lista 3 se usa para tipo de compra
// "Licitación 9 a 24 meses". Si el producto tiene Lista 3 explícita la usamos;
// si no, fallback al factor configurado (ver src/lib/listas.js).
function getPrecioPorListado(prod, listado) {
  if (!prod) return 0;
  if (String(listado) === "3") {
    const explicit = Number(prod.lista3 ?? 0);
    if (explicit > 0) return explicit;
    return calcularLista3(prod.lista2);
  }
  return Number(prod[`lista${listado}`] ?? 0);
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


/* ============================================================
   BUSCADOR MEJORADO (igual que Crear)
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
  return !!option.data?.sku_marca && calzaSkuMarca(option.data, inputValue);
}

/* ============================================================
   ESTILOS SELECT (✅ GRIS cuando isDisabled)
============================================================ */
const customStyles = {
  control: (base, state) => ({
    ...base,
    minHeight: "40px",
    fontSize: "13px",
    fontFamily: "inherit",
    backgroundColor: state.isDisabled ? "#f3f4f6" : "white",
    borderColor: state.isDisabled ? "#e5e7eb" : base.borderColor,
    boxShadow: "none",
    cursor: state.isDisabled ? "not-allowed" : "default",
    opacity: state.isDisabled ? 0.95 : 1,
  }),
  valueContainer: (base) => ({
    ...base,
    fontSize: "13px",
    fontFamily: "inherit",
  }),
  input: (base, state) => ({
    ...base,
    fontSize: "13px",
    fontFamily: "inherit",
    color: state.isDisabled ? "#6b7280" : "#333",
  }),
  singleValue: (base, state) => ({
    ...base,
    fontSize: "13px",
    fontFamily: "inherit",
    color: state.isDisabled ? "#6b7280" : base.color,
  }),
  option: (base, state) => ({
    ...base,
    fontSize: "13px",
    fontFamily: "inherit",
    background: state.isFocused ? "#1A73E8" : "white",
    color: state.isFocused ? "white" : "#333",
    cursor: "pointer",
  }),
  placeholder: (base, state) => ({
    ...base,
    fontSize: "13px",
    fontFamily: "inherit",
    color: state.isDisabled ? "#9ca3af" : base.color,
  }),
  menuPortal: (base) => ({ ...base, zIndex: 99999 }),
};

/* ============================================================
   ESTILOS DE ESTADO (SOLO EDICIÓN)
============================================================ */
const estadoStyles = {
  "En espera": "bg-yellow-50 text-yellow-800 border-yellow-300",
  Adjudicada: "bg-green-50 text-green-800 border-green-300",
  Perdida: "bg-red-50 text-red-800 border-red-300",
  Desierta: "bg-gray-100 text-gray-700 border-gray-300",
  Descartada: "bg-purple-50 text-purple-800 border-purple-300",
  Cancelada: "bg-slate-100 text-slate-700 border-slate-300",
  "Pendiente Aprobación": "bg-orange-50 text-orange-800 border-orange-300",
  "Pendiente Aprobación Peso": "bg-violet-50 text-violet-800 border-violet-300",
};

/* ============================================================
   REGIONES / COMUNAS
============================================================ */
// (2026-10-16) La lista vive en src/constants/regiones.js (antes había una copia aquí).

const opcionesRegion = Object.keys(REGIONES_CHILE).map((reg) => ({
  value: reg,
  label: reg,
}));

const opcionesComuna = (regionSeleccionada) =>
  (REGIONES_CHILE[regionSeleccionada] || []).map((c) => ({
    value: c,
    label: c,
  }));

const OPCIONES_COND_VENTA = ["30 días", "Contado"];
const STORAGE_KEY_PREFIX = "editar_licitacion_draft_";
/* (2026-10-09) Empresas de transporte de una guía. «Despacho interno» recibe el
   correlativo AMSO; «Entrega inmediata» es la entrega en el momento, sin N° de
   seguimiento (pedido de Ariel). Mismo listado en Trazabilidad, en las
   ventanas de emisión (CamposSeguimientoGuia) y en el recordatorio. */
const EMPRESAS_DESPACHO_OPCIONES = [
  { value: "Starken", label: "Starken" },
  { value: "Blue Express", label: "Blue Express" },
  { value: "Despacho interno", label: "Despacho interno", detalle: "Reparto propio: correlativo AMSO automático" },
  { value: "Entrega inmediata", label: "Entrega inmediata", detalle: "Sin N° de seguimiento" },
  { value: "Otro", label: "Otro transporte" },
];
const SIN_NUMERO_SEGUIMIENTO = ["Despacho interno", "Entrega inmediata"];
const sinNumeroSeguimiento = (empresa) => SIN_NUMERO_SEGUIMIENTO.some((e) => e.toLowerCase() === String(empresa || "").trim().toLowerCase());
// Etiqueta del documento: una factura_boleta dice Boleta o Factura según lo registrado.
const etiquetaDocumento = (doc) => {
  if (doc?.tipo === "factura_boleta") {
    const d = String(doc.descripcion || "");
    if (/boleta/i.test(d)) return "Boleta";
    if (/factura/i.test(d)) return "Factura";
  }
  return DOC_TIPOS[doc?.tipo] || doc?.tipo;
};
const DOC_TIPOS = {
  orden_compra: "Orden de Compra",
  guia_despacho: "Guía de Despacho",
  factura: "Factura",
  factura_boleta: "Factura o Boleta",
  comprobante_pago: "Comprobante de Transferencia",
  webpay: "Webpay",
  efectivo: "Efectivo",
  info_despacho: "Información de Despacho",
  nota_credito: "Nota de Crédito",
  nota_debito: "Nota de Débito",
  cierre_forzado: "Respaldo Cierre Forzado",
  recepcion_conforme: "Recepción Conforme",
};
/* (2026-09-16) Estados del envío para cliente particular. Van del armado del
   pedido a la entrega, más las dos salidas que no son entrega a domicilio
   (retiro en tienda y devolución). */
const ESTADOS_ENVIO = [
  { value: "preparando", label: "Preparando pedido" },
  { value: "listo", label: "Listo para despacho" },
  { value: "en_transito", label: "En tránsito" },
  { value: "en_reparto", label: "En reparto" },
  { value: "entregado", label: "Entregado" },
  { value: "retirado", label: "Retirado en tienda" },
  { value: "devuelto", label: "Devuelto" },
];

const DOC_BUCKET_BY_TIPO = {
  orden_compra: "orden-compra",
  guia_despacho: "guia-despacho",
  factura: "factura",
  factura_boleta: "factura",
  comprobante_pago: "factura",
  webpay: "factura",
  efectivo: "factura",
  // info_despacho: sin archivo (no lleva bucket).
};

/* ============================================================
   Sortable Item wrapper
============================================================ */
function SortableItem({ itemId, children, disabled }) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: itemId, disabled });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition: isDragging ? undefined : transition,
    willChange: "transform",
  };

  return (
    <div ref={setNodeRef} style={style}>
      {children({
        dragHandleProps: {
          ...attributes,
          ...listeners,
          ref: setActivatorNodeRef,
        },
        isDragging,
      })}
    </div>
  );
}

export default function EditarLicitacion() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();

  const {
    isDirty,
    setIsDirty,
    requestNavigation,
    registerDiscardHandler,
    clearDiscardHandler,
    registerSaveHandler,
    clearSaveHandler,
  } = useUnsavedChanges();

  const baselineRef = useRef(null);
  const saveHandlerRef = useRef(null);
  const discardHandlerRef = useRef(null);
  const fileInputRef = useRef(null);

  const baseLicitaciones = location.pathname.startsWith("/app/")
    ? "/app/licitaciones"
    : location.pathname.startsWith("/dashboard/")
    ? "/dashboard/licitaciones"
    : "/licitaciones";
  const rutaCrearLicitacion = location.pathname.startsWith("/app/")
    ? "/app/crear"
    : location.pathname.startsWith("/dashboard/")
    ? "/dashboard/crear"
    : "/crear";

  function volver() {
    if (window.history.length > 1) requestNavigation(-1);
    else requestNavigation(baseLicitaciones, { replace: true });
  }

  function duplicarLicitacion() {
    const draftDuplicado = {
      idLicitacionInput: "",
      nombre: nombre || "",
      fechaHoraCierre: fechaHoraCierre || "",
      monto: monto || "",
      listado: listado || "1",
      rutEntidad: rutEntidad || "",
      nombreEntidad: nombreEntidad || "",
      departamento: departamento || "",
      municipalidad: municipalidad || "",
      direccion: direccion || "",
      sucursal: sucursal || "",
      contacto: contacto || "",
      email: email || "",
      telefono: telefono || "",
      contacto2: contacto2 || "",
      email2: email2 || "",
      telefono2: telefono2 || "",
      condVenta: condVenta || "",
      fleteEstimado: fleteEstimado || 0,
      fletePorPagar: Boolean(fletePorPagar),
      retiroEnLocal: Boolean(retiroEnLocal),
      tipoCompra: tipoCompra || "Compra ágil",
      region: region || "",
      comuna: comuna || "",
      observaciones: observaciones || "",
      tiempoEntrega: tiempoEntrega || "",
      items: (items || []).map((it) => ({
        sku: it?.sku || "",
        producto: it?.producto || "",
        categoria: it?.categoria || "",
        formato: it?.formato || "",
        cantidad: Number(it?.cantidad || 0),
        precio: Number(it?.precio || 0),
        costo: Number(it?.costo || 0),
        total: Number(it?.total || 0),
        observacion: it?.observacion || "",
        mostrarObs: Boolean(it?.mostrarObs),
        precioManual: Boolean(it?.precioManual),
        precioUnitarioStr: it?.precioUnitarioStr || "",
        costoManual: Boolean(it?.costoManual),
        costoStr: it?.costoStr || "",
      })),
    };

    navigate(rutaCrearLicitacion, {
      state: { duplicarLicitacion: draftDuplicado },
    });
  }

  const [tooltip, setTooltip] = useState({
    visible: false,
    texto: "",
    x: 0,
    y: 0,
  });

  const [toast, setToast] = useState(null);
  const [loading, setLoading] = useState(true);
  const [mostrarEntidad, setMostrarEntidad] = useState(true);
  const [mostrarPortalModal, setMostrarPortalModal] = useState(false);
  /* (2026-12-30) Pedido de Ariel: modificar la cotización ya no le avisa solo al
     cliente del portal; se le avisa con el botón «Avisar al cliente».
     `avisoCliente` = a quién le llegaría, o null si no nació de un pedido. */
  const [avisoCliente, setAvisoCliente] = useState(null);
  const [avisarAbierto, setAvisarAbierto] = useState(false);
  useEffect(() => {
    let vigente = true;
    setAvisoCliente(null);
    api.get(`/licitaciones/${id}/aviso-cliente`).then((r) => { if (vigente && r?.pedido) setAvisoCliente(r); }).catch(() => { /* sin el botón */ });
    return () => { vigente = false; };
  }, [id]);

  const [guardando, setGuardando] = useState(false);
  const [generandoPDF, setGenerandoPDF] = useState(false);
  const [eliminando, setEliminando] = useState(false);
  const [confirmEliminarOpen, setConfirmEliminarOpen] = useState(false);
  const [confirmEliminarDocOpen, setConfirmEliminarDocOpen] = useState(false);
  const [confirmDuplicarOpen, setConfirmDuplicarOpen] = useState(false);
  // (Punto 1 — 2026-09-10) Timeline de la cotización.
  const [historialOpen, setHistorialOpen] = useState(false);
  const [historialData, setHistorialData] = useState(null);
  const [cargandoHistorial, setCargandoHistorial] = useState(false);
  const [adjudicarPrompt, setAdjudicarPrompt] = useState(null); // { stage:"check"|"modificar", total, resolve }
  const [docAEliminar, setDocAEliminar] = useState(null);
  const [docEditando, setDocEditando] = useState(null);
  const [docEditNumero, setDocEditNumero] = useState("");
  const [docEditMonto, setDocEditMonto] = useState("");
  const [docEditFechaOC, setDocEditFechaOC] = useState("");
  const [docEditFileName, setDocEditFileName] = useState("");
  const [docEditTracking, setDocEditTracking] = useState("");
  const [guardandoDocEdit, setGuardandoDocEdit] = useState(false);
  const [aprobando, setAprobando] = useState(false);
  const [documentos, setDocumentos] = useState([]);
  // Tipo de documento por defecto. Si la cotización es Cliente Particular, el
  // selector arranca en "factura_boleta" (los tipos de doc cambian); si es
  // pública, arranca en "orden_compra".
  const [docTipo, setDocTipo] = useState("orden_compra");
  const [docNumero, setDocNumero] = useState("");
  const [docMonto, setDocMonto] = useState("");
  const [docFechaOC, setDocFechaOC] = useState(fechaHoyISO());
  const [docDerivaDeId, setDocDerivaDeId] = useState("");
  const [docEmpresa, setDocEmpresa] = useState("Starken");
  const [docNumSeguimiento, setDocNumSeguimiento] = useState("");
  const [docUrl, setDocUrl] = useState(""); // Webpay: link al comprobante
  const [docObservacion, setDocObservacion] = useState(""); // (2026-11-26) observación interna del documento
  // (2026-10-01) Procesador del pago con tarjeta: Transbank o Getnet. Los dos
  // depositan en la misma cuenta, así que hay que anotarlo al registrar.
  const [docProcesador, setDocProcesador] = useState("transbank");
  const [docFile, setDocFile] = useState(null);
  const [subiendoDoc, setSubiendoDoc] = useState(false);

  const STORAGE_KEY = `${STORAGE_KEY_PREFIX}${id}`;

  /* ===============================
     DATOS LICITACIÓN
  ================================ */
  const [idLicitacionInput, setIdLicitacionInput] = useState("");
  const [nombre, setNombre] = useState("");
  const [fechaHoraCierre, setFechaHoraCierre] = useState("");
  const [monto, setMonto] = useState("");
  const [listado, setListado] = useState("1");
  const [estado, setEstado] = useState("En espera");
  const [estadoActualDB, setEstadoActualDB] = useState("En espera");
  const [fechaAdjudicada, setFechaAdjudicada] = useState(null);
  const [fechaCreacionLic, setFechaCreacionLic] = useState(null);
  const [margenAprobado, setMargenAprobado] = useState(false);
  // Ciclo cerrado de forma forzada (Trazabilidad): fuerza el saldo por consumir a $0.
  const [cicloCerrado, setCicloCerrado] = useState(false);
  const [tipoCompra, setTipoCompra] = useState("Compra ágil");
  const [montoAdicionalOC, setMontoAdicionalOC] = useState("");

  const [observaciones, setObservaciones] = useState("");
  // (2026-11-05) Tiempo de entrega: obligatorio en Mercado Público mientras la
  // cotización está abierta; sale en el PDF bajo los datos de transferencia.
  const [tiempoEntrega, setTiempoEntrega] = useState("");

  const [vendedorNombre, setVendedorNombre] = useState("");
  const [vendedorCelular, setVendedorCelular] = useState("");
  const [vendedorCorreo, setVendedorCorreo] = useState("");

  const [rol, setRol] = useState(null);
  // (2026-10-20) Permiso «ver_costos»: ve el costo (solo lectura) sin ser admin.
  const [verCostos, setVerCostos] = useState(false);
  /* (2026-12-14) Permiso «pago_sin_factura» (pedido de Ariel para Lisbeth):
     cargar un comprobante de transferencia o un pago con tarjeta sin boleta ni
     factura todavía. Los administradores lo tienen siempre. */
  const [pagoSinFacturaPerfil, setPagoSinFacturaPerfil] = useState(false);
  const [miCorreo, setMiCorreo] = useState("");
  const esAdmin = useMemo(() => {
    const r = (rol ?? "").toString().trim().toLowerCase();
    return r === "admin" || r === "administrador";
  }, [rol]);
  // Aprobación de cotizaciones: además del administrador, ciertos correos están
  // autorizados a aprobar (sin darles el resto de permisos de admin).
  const puedeAprobar = useMemo(() => {
    if (esAdmin) return true;
    const e = (miCorreo || "").trim().toLowerCase();
    return APROBADORES_AUTORIZADOS.includes(e);
  }, [esAdmin, miCorreo]);
  const puedePagoSinFactura = esAdmin || pagoSinFacturaPerfil;
  /* (2026-10-07) Guía de despacho desde la cotización. Al quedar adjudicada se
     habilita "Emitir guía de despacho" (desde 2026-10-15, para cualquier
     usuario: `puede_guia`; antes solo quien emite facturas). Con orden de
     compra la guía sale de ella; sin OC (particular), de los productos de la
     cotización. El N° de seguimiento puede ir después. */
  const [puedeBsale, setPuedeBsale] = useState(false);
  // (2026-10-16) Anular guías en Bsale: solo quien puede facturar (rol o perfil con Facturación / Venta directa).
  const [puedeAnularGuia, setPuedeAnularGuia] = useState(false);
  const [anularGuia, setAnularGuia] = useState(null); // { bsaleId, documentoId } | null
  // Estado en Bsale de las facturas, boletas y guías de la cotización.
  const estadosBsale = useEstadosBsale();
  const [guiaOc, setGuiaOc] = useState(null); // { ocId } | null
  const [guiaLibre, setGuiaLibre] = useState(false);
  const [elegirOc, setElegirOc] = useState(false);
  const [seguimientoEdit, setSeguimientoEdit] = useState(null); // { id, numero, empresa } | null
  const [guardandoSeguimiento, setGuardandoSeguimiento] = useState(false);
  useEffect(() => {
    let vivo = true;
    // `puede_guia` (todos) con respaldo en `puede` mientras el backend viejo siga desplegado.
    api.get("/bsale/facturas/estado").then((e) => { if (vivo) { setPuedeBsale(!!(e?.puede_guia ?? e?.puede)); setPuedeAnularGuia(!!e?.puede); } }).catch(() => {});
    return () => { vivo = false; };
  }, []);

  // Admin y jefe_ventas_especial pueden editar el nombre del documento y el N° de tracking.
  const puedeEditarDocAvanzado = useMemo(() => {
    const r = (rol ?? "").toString().trim().toLowerCase();
    return r === "admin" || r === "administrador" || r === "jefe_ventas_especial";
  }, [rol]);
  // Margen: cada ejecutivo ve solo el de SUS cotizaciones (2026-08-13).
  // Jefes de ventas, contabilidad y administración lo ven en todas.
  const puedeVerMargen = useMemo(() => {
    const r = (rol ?? "").toString().trim().toLowerCase();
    if (["admin", "administrador", "jefe_ventas", "jefe_ventas_especial", "contabilidad"].includes(r)) return true;
    const dueno = (vendedorCorreo || "").trim().toLowerCase();
    const yo = (miCorreo || "").trim().toLowerCase();
    return !!yo && dueno === yo;
  }, [rol, vendedorCorreo, miCorreo]);

  /* ===============================
     DATOS ENTIDAD
  ================================ */
  const [rutEntidad, setRutEntidad] = useState("");
  const [nombreEntidad, setNombreEntidad] = useState("");
  const [giro, setGiro] = useState("");
  // (2026-10-23) Giros de la ficha del cliente: pastillas bajo el campo Giro.
  const [girosCliente, setGirosCliente] = useState([]);
  const [tipoCliente, setTipoCliente] = useState("");
  // Valor de tipo_cliente que ya está guardado en BD. Lo usamos para mostrar el
  // botón "Guardar" inline cuando la licitación está bloqueada (Adjudicada,
  // Perdida, Cancelada): el campo Tipo de Cliente sigue editable y persistible
  // aunque el resto del formulario esté bloqueado.
  const [tipoClienteGuardado, setTipoClienteGuardado] = useState("");
  const [guardandoTipoCliente, setGuardandoTipoCliente] = useState(false);
  const [departamento, setDepartamento] = useState("");
  const [motivoPerdida, setMotivoPerdida] = useState("");
  const [motivoPerdidaOtro, setMotivoPerdidaOtro] = useState("");
  const [modalMotivoPerdidaOpen, setModalMotivoPerdidaOpen] = useState(false);
  // Descarte: motivo (Presupuesto / Quiebre stock) + comentario obligatorio.
  const [motivoDescarte, setMotivoDescarte] = useState("");
  const [comentarioDescarte, setComentarioDescarte] = useState("");
  const [modalMotivoDescarteOpen, setModalMotivoDescarteOpen] = useState(false);
  // Estado "candidato": al cambiar el select a Perdida, retenemos el cambio hasta que el modal
  // confirme. Si el usuario cancela el modal, restauramos el estado anterior.
  const estadoPrevioRef = useRef("En espera");
  // (2026-10-27) ¿La persona eligió el estado en el select en esta visita? Un
  // estado que viene de la carga o del borrador local puede estar viejo.
  const estadoElegidoRef = useRef(false);

  // Una cotización es Cliente Particular si lo dice el Tipo de Cotización
  // (tipo_cliente) O el tipo de compra. No basta tipo_compra: en cotizaciones
  // convertidas a particular estando bloqueadas ("Guardar Tipo de Cotización"
  // solo persistía tipo_cliente), tipo_compra quedó con un valor de licitación
  // y la sección Documentos ofrecía OC/Guía en vez de Factura o Boleta.
  const esCotizacionParticular =
    tipoCompra === "Cliente particular" ||
    tipoCliente.trim().toLowerCase() === "cliente particular";

  // Sincroniza el tipo de documento default con el tipo de compra: si la cotización
  // es Cliente Particular, los tipos son factura_boleta / comprobante_pago.
  // Si el usuario tenía un tipo no aplicable (ej. orden_compra) lo reajustamos.
  // IMPORTANTE: este efecto debe declararse DESPUÉS de useState(tipoCompra) para
  // evitar "Cannot access 'tipoCompra' before initialization" en producción.
  useEffect(() => {
    const tiposParticular = ["factura_boleta", "comprobante_pago", "webpay", "efectivo", "info_despacho"];
    if (esCotizacionParticular) {
      if (!tiposParticular.includes(docTipo)) {
        setDocTipo("factura_boleta");
      }
    } else {
      if (docTipo !== "orden_compra" && docTipo !== "guia_despacho") {
        setDocTipo("orden_compra");
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [esCotizacionParticular]);
  const [municipalidad, setMunicipalidad] = useState("");
  const [region, setRegion] = useState("");
  const [comuna, setComuna] = useState("");
  const [direccion, setDireccion] = useState("");
  const [sucursales, setSucursales] = useState([]);
  const [sucursal, setSucursal] = useState("");
  // Datos generales del cliente: respaldo cuando una sucursal no trae ese dato.
  const [clienteBase, setClienteBase] = useState({});
  const [contacto, setContacto] = useState("");
  const [email, setEmail] = useState("");
  const [telefono, setTelefono] = useState("");
  // (Punto 2 — 2026-09-10) Segundo contacto, solo cotizaciones tipo licitación.
  const [contacto2, setContacto2] = useState("");
  const [email2, setEmail2] = useState("");
  const [telefono2, setTelefono2] = useState("");
  const [condVenta, setCondVenta] = useState("");

  // Puebla los datos de despacho con los de una sucursal. Determinista: setea
  // TODOS los campos, usando el dato de la sucursal o, si no lo tiene, el dato
  // general del cliente. Así al alternar entre sucursales los campos siempre
  // reflejan la sucursal elegida.
  function aplicarDatosSucursal(s) {
    setDireccion((s?.direccion) || clienteBase.direccion || "");
    setComuna((s?.comuna) || clienteBase.comuna || "");
    setContacto((s?.contacto) || clienteBase.contacto || "");
    setTelefono((s?.telefono) || clienteBase.telefono || "");
    setEmail((s?.email) || clienteBase.email || "");
  }

  // Sucursales del cliente (por RUT). Se respeta la sucursal ya guardada en la
  // cotización; si no hay ninguna, queda "Casa Matriz" por defecto (solo la
  // etiqueta, sin pisar la dirección ya guardada de la cotización).
  useEffect(() => {
    const rut = (rutEntidad || "").trim();
    if (!rut) { setSucursales([]); return; }
    let activo = true;
    (async () => {
      try {
        const [sucs, cli] = await Promise.all([
          api.get(`/stock-clientes/sucursales-por-rut?rut=${encodeURIComponent(rut)}`).catch(() => []),
          api.get(`/clientes?rut=${encodeURIComponent(rut)}`).catch(() => null),
        ]);
        if (!activo) return;
        const lista = Array.isArray(sucs) ? sucs.filter((x) => x.activo !== false) : [];
        setSucursales(lista);
        if (cli) setClienteBase({
          direccion: cli.direccion || "", comuna: cli.comuna || "",
          contacto: cli.contacto || "", telefono: cli.telefono || "", email: cli.email || "",
        });
        setGirosCliente(cli ? leerGiros(cli) : []);
        if (!sucursal && lista.length) {
          const cm = lista.find((s) => (s.nombre || "").trim().toLowerCase() === "casa matriz") || lista[0];
          setSucursal(cm.nombre);
        }
      } catch {
        if (activo) setSucursales([]);
      }
    })();
    return () => { activo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rutEntidad]);

  // Elige una sucursal manualmente: guarda su nombre y trae sus datos de despacho.
  function elegirSucursal(nombre) {
    setSucursal(nombre || "");
    aplicarDatosSucursal(sucursales.find((x) => x.nombre === nombre));
  }

  /* ===============================
     FLETE
  ================================ */
  const [fleteEstimado, setFleteEstimado] = useState(0);
  // (2026-09-14) Cliente particular: flete POR PAGAR (el cliente lo paga al
  // courier; la cotización no cobra flete). fletePorPagarDB recuerda el valor
  // guardado para saber si hay que enviarlo al actualizar (tolerancia a la
  // migración 20260914 pendiente).
  const [fletePorPagar, setFletePorPagar] = useState(false);
  const [fletePorPagarDB, setFletePorPagarDB] = useState(false);
  // (2026-10-14) Cliente particular: "entrega en local" (el cliente retira en
  // nuestro local; flete $0). retiroEnLocalDB recuerda lo guardado, igual que
  // con flete por pagar (tolera la migración 20261014 pendiente).
  const [retiroEnLocal, setRetiroEnLocal] = useState(false);
  const [retiroEnLocalDB, setRetiroEnLocalDB] = useState(false);
  // "Flete por pagar" solo existe en cliente particular: si la cotización deja
  // de serlo, el flag no aplica aunque haya quedado marcado antes (el checkbox
  // se oculta, pero su estado sobrevivía y se guardaba igual).
  const fletePorPagarEfectivo = fletePorPagar && esCotizacionParticular;
  const retiroEnLocalEfectivo = retiroEnLocal && esCotizacionParticular;
  // (2026-09-16) Estado del envío (solo cliente particular). estadoEnvioDB
  // recuerda lo guardado, para tolerar que la migración 20260916 aún no esté
  // aplicada (igual que con flete_por_pagar).
  /* (2026-09-16) ¿La cotización nació de un pedido del portal? Cambia dos
     cosas: el mínimo de despacho gratis en la RM ($150.000) y que el flete
     vaya como ítem aparte en el PDF. */
  const [vieneDelPortal, setVieneDelPortal] = useState(false);
  /* Id del pedido del portal que origino la cotizacion. Lo necesita la
     calculadora de flete: con el, el backend revisa si el pedido trae
     productos de otra casa dental y sube el minimo de despacho gratis en la
     RM de $70.000 a $150.000. */
  const [solicitudStockId, setSolicitudStockId] = useState(null);
  const [estadoEnvio, setEstadoEnvio] = useState("");
  const [estadoEnvioDB, setEstadoEnvioDB] = useState("");
  const [estadoEnvioActualizado, setEstadoEnvioActualizado] = useState("");
  const estadoEnvioEfectivo = esCotizacionParticular ? estadoEnvio : "";

  /* ===============================
     PRODUCTOS / ÍTEMS
  ================================ */
  const [productos, setProductos] = useState([]);
  // Índice del ítem para el que está abierto el buscador de catálogo (popup).
  const [pickerIndex, setPickerIndex] = useState(null);
  // Producto transitorio con >30 días de creado: validar costo antes de usarlo.
  const [validarCosto, setValidarCosto] = useState(null); // { prod, idx, campo?, valor?, aplicarDirecto? }
  const [items, setItems] = useState([
    {
      uid: generarUid(),
      id_item: null,
      orden: null,
      sku: "",
      producto: "",
      categoria: "",
      formato: "",
      cantidad: 0,
      precio: 0,
      total: 0,
      observacion: "",
      mostrarObs: false,
      precioManual: false,
      precioUnitarioStr: "",
    },
  ]);

  const [campaignPriceBySku, setCampaignPriceBySku] = useState(new Map());
  // (2026-10-01) Campañas de margen vigentes (marca/categoría → margen sobre
  // una lista). Aplican al elegir un producto, después de la campaña por SKU.
  const [campanasMargen, setCampanasMargen] = useState([]);
  const [hydrated, setHydrated] = useState(false);

  /* ============================================================
     ✅ REGLA DE EDICIÓN + ESTILOS GRIS (disabled)
============================================================ */
  const ESTADOS_EDITABLES = ["En espera", "Pendiente Aprobación", "Pendiente Aprobación Peso"];
  const esEditable = ESTADOS_EDITABLES.includes(estado);
  /* (2026-11-09) Destino San Bernardo (RM): flete $0 fijo, sin calcularlo y
     para cualquier origen. `destinoSanBernardo` libera el PDF siempre; el
     forzado a $0 (`fleteSanBernardo`) solo actúa mientras la cotización se
     puede editar, para no tocar los totales de una ya cerrada. */
  const destinoSanBernardo = fleteGratisSanBernardo(comuna, region);
  const fleteSanBernardo = destinoSanBernardo && esEditable;
  useEffect(() => {
    if (fleteSanBernardo && Number(fleteEstimado) !== 0) setFleteEstimado(0);
  }, [fleteSanBernardo, fleteEstimado]);
  // (2026-11-05) Mercado Público con la cotización abierta: tiempo de entrega y
  // observaciones obligatorios (al guardar y al generar el PDF).
  const exigeEntregaYObs = !esCotizacionParticular && esEditable;
  // La cotización ERA editable según lo guardado en la base: cubre el caso de
  // editar ítems y adjudicar en el MISMO guardado (el select ya dice
  // "Adjudicada", esEditable pasa a false, pero los cambios pendientes de los
  // ítems sí deben persistirse o los KPIs de margen quedan con datos viejos).
  const eraEditable = ESTADOS_EDITABLES.includes(estadoActualDB);
  // Bypass con OC cargada (pedido 2026-09-04): si el cliente ya emitió una
  // orden de compra, el negocio está cerrado — no tiene sentido retener la
  // cotización en aprobación (margen o peso) ni impedir avanzar su estado.
  const tieneOcCargada = documentos.some((d) => d?.tipo === "orden_compra");
  const estadoBloqueadoPendiente =
    !esAdmin &&
    !tieneOcCargada &&
    (estadoActualDB === "Pendiente Aprobación" ||
      estadoActualDB === "Pendiente Aprobación Peso");
  const puedeEditarEstado = !estadoBloqueadoPendiente;

  useEffect(() => {
    setDocDerivaDeId("");
    if (docTipo !== "orden_compra") {
      setDocMonto("");
      setDocFechaOC(fechaHoyISO());
    }
  }, [docTipo]);

  const opcionesDeriva = useMemo(() => {
    if (docTipo === "guia_despacho") {
      return documentos.filter((d) => d.tipo === "orden_compra");
    }
    // El comprobante de transferencia se asocia a la boleta/factura que paga.
    // (2026-10-01) El pago con tarjeta también: "webpay" no estaba en esta
    // lista, así que el selector de boleta/factura salía vacío y —como
    // asociar es obligatorio— el pago con tarjeta no se podía guardar.
    if (docTipo === "comprobante_pago" || docTipo === "webpay") {
      return documentos.filter((d) => d.tipo === "factura_boleta" || d.tipo === "factura");
    }
    // El pago en efectivo puede asociarse a la factura o boleta que paga.
    if (docTipo === "efectivo") {
      return documentos.filter((d) => d.tipo === "factura_boleta");
    }
    // La información de despacho (particular) puede asociarse a la
    // factura/boleta que se despacha.
    if (docTipo === "info_despacho") {
      return documentos.filter((d) => d.tipo === "factura_boleta");
    }
    return [];
  }, [docTipo, documentos]);

  const opcionesDerivaSelect = useMemo(
    () =>
      opcionesDeriva.map((d) => ({
        value: String(d.id),
        label: `${etiquetaDocumento(d)}${d.numero ? ` - ${d.numero}` : ""}`,
      })),
    [opcionesDeriva]
  );

  const inputClass =
    "w-full rounded-md border border-gray-300 px-3 py-2 " +
    "disabled:bg-gray-100 disabled:text-gray-500 disabled:cursor-not-allowed disabled:border-gray-200";

  const inputClassH10 =
    "w-full h-10 rounded-md border border-gray-300 px-3 " +
    "disabled:bg-gray-100 disabled:text-gray-500 disabled:cursor-not-allowed disabled:border-gray-200";

  const textareaClass =
    "w-full min-h-[110px] rounded-md border border-gray-300 px-3 py-2 text-sm " +
    "disabled:bg-gray-100 disabled:text-gray-500 disabled:cursor-not-allowed disabled:border-gray-200";

  const btnDisabled = "opacity-50 cursor-not-allowed pointer-events-none";

  /* ============================================================
     ✅ Persistir items inmediatamente (para evitar perder orden si cae la página)
============================================================ */
  function persistirDraftItems(nextItems) {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const draft = raw ? JSON.parse(raw) : {};
      draft.items = nextItems;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(draft));
    } catch {}
  }

  /* ============================================================
     Cliente helpers
============================================================ */
  async function buscarClientePorRut(rut) {
    if (!rut) return;

    try {
      const data = await api.get(`/clientes?rut=${encodeURIComponent(rut)}`);
      if (!data) return;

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
      if (tc) setTipoCliente(tc);
    } catch (e) {
      // Client not found or error - ignore
    }
  }

  async function crearClienteSiNoExiste() {
    if (!rutEntidad) return;

    let existe = null;
    try {
      existe = await api.get(`/clientes?rut=${encodeURIComponent(rutEntidad)}`);
    } catch (e) {
      // Client not found - proceed to create
    }

    if (existe) {
      // Sincronizar tipo_cliente en la ficha del cliente si cambió en la cotización.
      const tcActual = (existe.tipo_cliente || "").toString().trim();
      const tcNuevo = (tipoCliente || "").toString().trim();
      const cambios = {};
      if (tcNuevo && tcNuevo !== tcActual) cambios.tipo_cliente = tcNuevo;
      // (2026-10-23) Un giro escrito en la cotización que la ficha no tiene se
      // suma a sus giros (el backend lo manda a Bsale si el RUT ya está allá).
      const giroCot = (giro || "").trim();
      if (giroCot && !tieneGiro(leerGiros(existe), giroCot)) cambios.giros = [...leerGiros(existe), giroCot];
      if (Object.keys(cambios).length && existe.id) {
        try {
          await api.put(`/clientes/${existe.id}`, cambios);
        } catch (errUpd) {
          console.warn("No se pudo actualizar la ficha del cliente:", errUpd);
        }
      }
      return;
    }

    // Cliente particular: queda anexado al vendedor de la cotización.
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
        vendedor_asignado: esParticular ? ((vendedorCorreo || "").trim() || null) : null,
      });
    } catch (error) {
      console.error("Error creando cliente:", error);
      throw new Error("No se pudo crear el cliente");
    }
  }

  // Guarda solo el Tipo de Cliente cuando la cotización está bloqueada por
  // estado (Adjudicada, Perdida, Cancelada). Persiste el cambio en la
  // cotización y, si existe, también lo sincroniza en la ficha del cliente.
  async function guardarSoloTipoCliente() {
    if (!tipoCliente || tipoCliente === tipoClienteGuardado) return;
    setGuardandoTipoCliente(true);
    try {
      const payload = { tipo_cliente: tipoCliente };
      // Alinear tipo_compra con el nuevo tipo de cotización: si queda solo
      // tipo_cliente, Documentos (y otros gates por tipo_compra) siguen
      // tratando la cotización como licitación pública y no dejan cargar
      // Factura o Boleta.
      if (tipoCliente.toLowerCase() === "cliente particular" && tipoCompra !== "Cliente particular") {
        payload.tipo_compra = "Cliente particular";
      } else if (tipoCliente.toLowerCase() === "entidad pública" && tipoCompra === "Cliente particular") {
        payload.tipo_compra = "Compra ágil";
      }
      await api.put(`/licitaciones/${id}`, payload);
      if (payload.tipo_compra) setTipoCompra(payload.tipo_compra);
      if (rutEntidad) {
        try {
          const existe = await api.get(`/clientes?rut=${encodeURIComponent(rutEntidad)}`);
          if (existe?.id) {
            const tcActual = (existe.tipo_cliente || "").toString().trim();
            if (tipoCliente !== tcActual) {
              await api.put(`/clientes/${existe.id}`, { tipo_cliente: tipoCliente });
            }
          }
        } catch (errCli) {
          console.warn("No se pudo sincronizar tipo_cliente en la ficha del cliente:", errCli);
        }
      }
      setTipoClienteGuardado(tipoCliente);
      setToast({ type: "success", message: "Tipo de cliente actualizado." });
    } catch (e) {
      console.error("Error guardando tipo de cliente:", e);
      setToast({ type: "error", message: "No se pudo guardar el tipo de cliente." });
    } finally {
      setGuardandoTipoCliente(false);
    }
  }

  /* ============================================================
     ✅ Cargar vendedor desde sesión
============================================================ */
  useEffect(() => {
    (async () => {
      try {
        const profile = await api.get("/auth/profile");
        if (!profile) return;

        setRol(profile.rol ?? null);
        setVerCostos(Array.isArray(profile.permisos) && profile.permisos.includes("ver_costos"));
        setPagoSinFacturaPerfil(Array.isArray(profile.permisos) && profile.permisos.includes("pago_sin_factura"));
        setMiCorreo(profile.email || "");

        setVendedorCorreo((prev) => prev || profile.email || "");
        setVendedorNombre(
          (prev) =>
            prev ||
            profile.nombre ||
            ""
        );
        setVendedorCelular(
          (prev) => prev || profile.celular || profile.telefono || ""
        );
      } catch (e) {}
    })();
  }, []);

  async function eliminarLicitacion() {
    if (!esAdmin) return;
    if (guardando || generandoPDF || eliminando) return;
    setEliminando(true);
    setToast(null);

    try {
      const docsLic = await api.get(`/licitaciones/${id}/documentos`);

      for (const doc of docsLic || []) {
        if (!doc?.bucket || !doc?.storage_path) continue;
        try {
          await api.delete(`/licitaciones/storage/file?bucket=${encodeURIComponent(doc.bucket)}&path=${encodeURIComponent(doc.storage_path)}`);
        } catch (errStorage) {
          console.error("Error borrando archivo de storage:", errStorage);
        }
      }

      // Delete all docs for this licitacion
      for (const doc of docsLic || []) {
        if (!doc?.id) continue;
        try {
          await api.delete(`/licitaciones/documentos/${doc.id}`);
        } catch (e) {
          console.error("Error eliminando documento:", e);
        }
      }

      // Delete items - the backend handles this via the licitacion delete
      await api.delete(`/licitaciones/${id}`);

      localStorage.removeItem(STORAGE_KEY);
      setConfirmEliminarOpen(false);
      setToast({ type: "success", message: "Cotización eliminada." });
      requestNavigation(baseLicitaciones, { replace: true });
    } catch (e) {
      console.error("Error eliminando licitación:", e);
      setToast({ type: "error", message: "No se pudo eliminar la licitación." });
      setConfirmEliminarOpen(false);
    } finally {
      setEliminando(false);
    }
  }

  async function aprobarLicitacion() {
    if (!puedeAprobar) return;
    if (aprobando || guardando || generandoPDF || eliminando) return;
    if (estado !== "Pendiente Aprobación") return;

    setAprobando(true);
    setToast(null);

    try {
      await api.put(`/licitaciones/${id}`, { estado: "En espera", margen_aprobado: true });

      setEstado("En espera");
      setEstadoActualDB("En espera");
      setMargenAprobado(true);
      setToast({ type: "success", message: "Licitación aprobada." });
    } catch (e) {
      console.error("Error aprobando licitación:", e);
      setToast({ type: "error", message: "No se pudo aprobar la licitación." });
    } finally {
      setAprobando(false);
    }
  }

  // ── Aprobación por PESO (2026-09-01) ──────────────────────────────────
  // Productos del catálogo usados en los ítems que NO tienen peso registrado.
  // Acepta una lista fresca para re-verificar tras corregir el catálogo.
  // (2026-11-03) Productos del catálogo de esta cotización con la ficha
  // técnica incompleta (chip arriba de los ítems; «PDF Carta» se retiene).
  const productosSinFicha = useMemo(() => productosSinFichaDeItems(items, productos), [items, productos]);

  function productosSinPesoDeItems(listaProductos = productos) {
    const vistos = new Set();
    const lista = [];
    for (const it of items) {
      const sku = String(it?.sku || "").trim();
      const prod =
        (sku ? listaProductos.find((p) => String(p.sku || "").trim() === sku) : null) ||
        (it?.producto ? listaProductos.find((p) => p.nombre === it.producto) : null);
      if (prod && !(Number(prod.peso) > 0)) {
        const clave = prod.sku || prod.nombre;
        if (!vistos.has(clave)) {
          vistos.add(clave);
          lista.push(prod);
        }
      }
    }
    return lista;
  }

  const [aprobandoPeso, setAprobandoPeso] = useState(false);
  async function aprobarPeso() {
    if (!puedeAprobar) return;
    if (aprobandoPeso || aprobando || guardando || generandoPDF || eliminando) return;
    if (estado !== "Pendiente Aprobación Peso") return;
    setAprobandoPeso(true);
    setToast(null);
    try {
      // Re-verifica con el catálogo FRESCO: el peso se corrige en Productos
      // (otra pestaña) y esta página puede tener el dato viejo en memoria.
      const data = await api.get("/productos");
      const visibles = (data || []).filter((p) => (p?.estado || "") !== "Inactivo");
      setProductos(visibles);
      const pendientes = productosSinPesoDeItems(visibles);
      if (pendientes.length > 0) {
        setToast({
          type: "error",
          message:
            `Aún hay ${pendientes.length} producto(s) sin peso: ` +
            `${pendientes.slice(0, 4).map((p) => p.sku || p.nombre).join(", ")}` +
            `${pendientes.length > 4 ? "…" : ""}. Complétalo en Productos y reintenta.`,
        });
        return;
      }
      // Con los pesos listos: si el margen sigue bajo 20% y no está aprobado,
      // pasa a la aprobación por margen; si no, vuelve a En espera.
      const siguiente =
        margenGeneral < 20 && !margenAprobado ? "Pendiente Aprobación" : "En espera";
      await api.put(`/licitaciones/${id}`, { estado: siguiente });
      setEstado(siguiente);
      setEstadoActualDB(siguiente);
      setToast({
        type: "warning",
        message:
          siguiente === "En espera"
            ? "Peso aprobado: la cotización volvió a En espera. RECALCULA EL FLETE con la calculadora (los pesos de los productos cambiaron)."
            : "Peso aprobado, pero el margen sigue bajo 20%: quedó Pendiente Aprobación (margen). Recuerda recalcular el flete.",
      });
      // Lleva al aprobador directo a la calculadora de flete.
      setTimeout(() => {
        document
          .getElementById("seccion-flete")
          ?.scrollIntoView({ behavior: "smooth", block: "center" });
      }, 250);
    } catch (e) {
      console.error("Error aprobando peso:", e);
      setToast({ type: "error", message: "No se pudo aprobar el peso." });
    } finally {
      setAprobandoPeso(false);
    }
  }

  function getCostoParaItem(item) {
    // Costo editado en la cotización (no modifica el producto). Si no se editó,
    // se toma el costo del producto del catálogo.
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

  function crearItemVacio() {
    return {
      uid: generarUid(),
      id_item: null,
      orden: null,
      sku: "",
      producto: "",
      categoria: "",
      formato: "",
      cantidad: 0,
      precio: 0,
      total: 0,
      observacion: "",
      mostrarObs: false,
      precioManual: false,
      precioUnitarioStr: "",
      costoManual: false,
      costoStr: "",
    };
  }

  function normalizarNombreArchivo(value) {
    return (value ?? "")
      .toString()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-zA-Z0-9_.-]+/g, "_");
  }

  async function cargarDocumentosLicitacion() {
    try {
      const data = await api.get(`/licitaciones/${id}/documentos`);
      setDocumentos(data || []);
    } catch (error) {
      console.error("Error cargando documentos:", error);
      setDocumentos([]);
    }
  }

  async function abrirDocumento(doc) {
    if (!doc?.bucket || !doc?.storage_path) return;
    try {
      const data = await api.get(`/licitaciones/storage/signed-url?bucket=${encodeURIComponent(doc.bucket)}&path=${encodeURIComponent(doc.storage_path)}`);

      if (!data?.signedUrl) {
        setToast({ type: "error", message: "No se pudo abrir el documento." });
        return;
      }

      window.open(data.signedUrl, "_blank", "noopener,noreferrer");
    } catch (error) {
      console.error("Error creando URL firmada:", error);
      setToast({ type: "error", message: "No se pudo abrir el documento." });
    }
  }

  async function eliminarDocumento(doc) {
    if (!doc?.id) return;

    setToast(null);

    // Una factura se lleva sus notas de crédito/débito (las borra el backend; ver lib/notasSinFactura.js).
    let notas = [];
    try {
      const r = await api.delete(`/licitaciones/documentos/${doc.id}`);
      notas = Array.isArray(r?.notas) ? r.notas : [];
    } catch (errDb) {
      console.error("Error eliminando documento:", errDb);
      setToast({ type: "error", message: "No se pudo eliminar el documento." });
      return;
    }

    if (doc.bucket && doc.storage_path) {
      try {
        await api.delete(`/licitaciones/storage/file?bucket=${encodeURIComponent(doc.bucket)}&path=${encodeURIComponent(doc.storage_path)}`);
      } catch (errStorage) {
        console.error("Error borrando archivo de storage:", errStorage);
      }
    }

    setToast({ type: "success", message: notas.length ? `Documento eliminado junto con ${textoNotas(notas)}.` : "Documento eliminado." });
    await cargarDocumentosLicitacion();
  }

  function solicitarEliminarDocumento(doc) {
    if (!doc?.id) return;
    setDocAEliminar(doc);
    setConfirmEliminarDocOpen(true);
  }

  function iniciarEdicionDocumento(doc) {
    if (!doc?.id) return;
    setDocEditando(doc);
    setDocEditNumero(doc.numero || "");
    setDocEditMonto(doc.monto != null ? String(doc.monto) : "");
    // Si la DB retorna timestamptz ("2026-05-15T03:00:00+00:00"), DateFilter
    // no puede parsearlo. Lo recortamos a YYYY-MM-DD.
    setDocEditFechaOC(aIsoFechaCorta(doc.fecha_oc));
    setDocEditFileName(doc.file_name || "");
    setDocEditTracking(doc.n_seguimiento || "");
  }

  function cancelarEdicionDocumento() {
    setDocEditando(null);
    setDocEditNumero("");
    setDocEditMonto("");
    setDocEditFechaOC("");
    setDocEditFileName("");
    setDocEditTracking("");
  }

  async function guardarEdicionDocumento() {
    if (!docEditando?.id) return;
    setGuardandoDocEdit(true);
    try {
      // Tipos cuya fecha se persiste en fecha_oc (no en fecha_factura):
      // OC, Factura/Boleta y Comprobante de Transferencia. La Guía también
      // usa fecha_oc pero su edición está restringida más arriba en el flujo.
      const tiposConFechaOc = ["orden_compra", "factura_boleta", "comprobante_pago", "efectivo"];
      const payload = {
        numero: docEditNumero.trim() || null,
        monto: docEditMonto ? Number(docEditMonto) : null,
      };
      if (tiposConFechaOc.includes(docEditando.tipo) && docEditFechaOC) {
        payload.fecha_oc = docEditFechaOC;
      }
      // Admin y jefe_ventas_especial: pueden editar el nombre del documento y,
      // en las guías de despacho, el N° de tracking.
      if (puedeEditarDocAvanzado) {
        payload.file_name = docEditFileName.trim() || null;
        if (docEditando.tipo === "guia_despacho") {
          payload.n_seguimiento = docEditTracking.trim() || null;
        }
      }
      await api.put(`/licitaciones/documentos/${docEditando.id}`, payload);
      setToast({ type: "success", message: "Documento actualizado." });
      cancelarEdicionDocumento();
      await cargarDocumentosLicitacion();
    } catch (e) {
      console.error(e);
      setToast({ type: "error", message: "Error actualizando documento." });
    } finally {
      setGuardandoDocEdit(false);
    }
  }

  async function confirmarEliminarDocumento() {
    const doc = docAEliminar;
    setConfirmEliminarDocOpen(false);
    setDocAEliminar(null);
    await eliminarDocumento(doc);
  }

  async function subirDocumento() {
    if (subiendoDoc) return;
    setToast(null);

    const tipo = String(docTipo || "").trim();

    // Información de despacho (Cliente Particular): no lleva archivo; solo
    // empresa + N° de seguimiento (interno → correlativo automático AMSO).
    if (tipo === "info_despacho") {
      const empresa = (docEmpresa || "").trim();
      if (!empresa) {
        setToast({ type: "error", message: "Debes seleccionar la empresa de despacho." });
        return;
      }
      const esInterno = sinNumeroSeguimiento(empresa);
      setSubiendoDoc(true);
      try {
        // Documento adjunto OPCIONAL.
        let bucket = null, storagePath = null, fileName = null, mimeType = null, sizeBytes = null;
        const file = docFile;
        if (file) {
          bucket = "factura";
          const ext = (file.name.split(".").pop() || "pdf").toLowerCase();
          const safeName = normalizarNombreArchivo(file.name.replace(/\.[^.]+$/, ""));
          const fn = `${Date.now()}-${Math.random().toString(36).slice(2)}-${safeName}.${ext}`;
          storagePath = `${id}/${fn}`;
          const formData = new FormData();
          formData.append("file", file);
          await api.postForm(`/licitaciones/storage/upload?bucket=${encodeURIComponent(bucket)}&path=${encodeURIComponent(storagePath)}`, formData);
          fileName = file.name;
          mimeType = file.type || "application/octet-stream";
          sizeBytes = Number(file.size || 0);
        }
        await api.post("/licitaciones/documentos", {
          licitacion_id: Number(id),
          tipo: "info_despacho",
          empresa_despacho: empresa,
          n_seguimiento: esInterno ? null : ((docNumSeguimiento || "").trim() || null),
          // Factura/boleta asociada al despacho (opcional).
          deriva_de_id: docDerivaDeId ? Number(docDerivaDeId) : null,
          bucket,
          storage_path: storagePath,
          file_name: fileName,
          mime_type: mimeType,
          size_bytes: sizeBytes,
        });
        setDocEmpresa("Starken");
        setDocNumSeguimiento("");
        setDocDerivaDeId("");
        setDocFile(null);
        if (fileInputRef.current) fileInputRef.current.value = "";
        setToast({ type: "success", message: "Información de despacho registrada." });
        await cargarDocumentosLicitacion();
        // Avisar al detector de correos para levantar el popup de agradecimiento.
        window.dispatchEvent(new Event("correos:check"));
      } catch (e) {
        console.error("Error registrando info de despacho:", e);
        setToast({ type: "error", message: "No se pudo registrar la información de despacho." });
      } finally {
        setSubiendoDoc(false);
      }
      return;
    }

    const file = docFile;
    if (!file) {
      setToast({ type: "error", message: "Debes seleccionar un PDF." });
      return;
    }

    const bucket = DOC_BUCKET_BY_TIPO[tipo];
    if (!bucket) {
      setToast({ type: "error", message: "Tipo de documento inválido." });
      return;
    }
    const montoNetoOrdenCompra = parseMontoCL(docMonto);
    if (tipo === "orden_compra" && montoNetoOrdenCompra <= 0) {
      setToast({
        type: "error",
        message: "Debes ingresar el monto neto de la orden de compra.",
      });
      return;
    }
    // Cliente Particular: Factura/Boleta exige monto neto + fecha (igual que OC).
    if (tipo === "factura_boleta" && montoNetoOrdenCompra <= 0) {
      setToast({ type: "error", message: "Debes ingresar el monto neto de la factura o boleta." });
      return;
    }
    if (tipo === "efectivo" && montoNetoOrdenCompra <= 0) {
      setToast({ type: "error", message: "Debes ingresar el monto neto del pago en efectivo." });
      return;
    }
    if ((tipo === "comprobante_pago" || tipo === "webpay") && montoNetoOrdenCompra <= 0) {
      setToast({ type: "error", message: "Debes ingresar el monto neto del comprobante." });
      return;
    }
    const fechaOc = (docFechaOC || "").toString().trim();
    if (tipo === "orden_compra" && !fechaOc) {
      setToast({
        type: "error",
        message: "Debes ingresar la fecha de la orden de compra.",
      });
      return;
    }
    if (tipo === "factura_boleta" && !fechaOc) {
      setToast({ type: "error", message: "Debes ingresar la fecha de la factura o boleta." });
      return;
    }
    if ((tipo === "comprobante_pago" || tipo === "webpay") && !fechaOc) {
      setToast({ type: "error", message: "Debes ingresar la fecha del comprobante." });
      return;
    }
    if (tipo === "efectivo" && !fechaOc) {
      setToast({ type: "error", message: "Debes ingresar la fecha del pago en efectivo." });
      return;
    }

    if (tipo === "guia_despacho" && !fechaOc) {
      setToast({ type: "error", message: "Debes ingresar la fecha de la guía." });
      return;
    }
    if (tipo === "guia_despacho" && !(docEmpresa || "").trim()) {
      setToast({ type: "error", message: "Debes seleccionar la empresa de despacho." });
      return;
    }
    const montoGuia = parseMontoCL(docMonto);
    if (tipo === "guia_despacho" && montoGuia <= 0) {
      setToast({ type: "error", message: "Debes ingresar el monto neto de la guía." });
      return;
    }

    const esPdf =
      file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
    if (!esPdf) {
      setToast({ type: "error", message: "Solo se permite subir archivos PDF." });
      return;
    }

    if (tipo === "guia_despacho" && !docDerivaDeId) {
      setToast({
        type: "error",
        message: "La guía de despacho debe derivar de una orden de compra.",
      });
      return;
    }

    if (tipo === "guia_despacho") {
      const docOrigen = documentos.find(
        (d) => String(d.id) === String(docDerivaDeId)
      );
      if (!docOrigen || docOrigen.tipo !== "orden_compra") {
        setToast({
          type: "error",
          message: "La guía de despacho debe vincularse a una orden de compra válida.",
        });
        return;
      }
    }

    // (2026-12-14) Con el permiso «pago_sin_factura» el pago puede ir sin
    // boleta ni factura (pago anticipado); si se elige una, debe ser válida.
    if ((tipo === "comprobante_pago" || tipo === "webpay") && !docDerivaDeId && !puedePagoSinFactura) {
      setToast({
        type: "error",
        message: "Debes asociar el comprobante a la boleta o factura del pago.",
      });
      return;
    }

    if ((tipo === "comprobante_pago" || tipo === "webpay") && docDerivaDeId) {
      const docOrigen = documentos.find(
        (d) => String(d.id) === String(docDerivaDeId)
      );
      // Los mismos tipos que ofrece la lista de "Boleta / Factura asociada".
      if (!docOrigen || !["factura_boleta", "factura"].includes(docOrigen.tipo)) {
        setToast({
          type: "error",
          message: "El comprobante debe vincularse a una boleta o factura válida.",
        });
        return;
      }
    }

    // Efectivo: la factura/boleta asociada es opcional, pero si se elige debe
    // ser válida.
    if (tipo === "efectivo" && docDerivaDeId) {
      const docOrigen = documentos.find(
        (d) => String(d.id) === String(docDerivaDeId)
      );
      if (!docOrigen || docOrigen.tipo !== "factura_boleta") {
        setToast({
          type: "error",
          message: "El pago en efectivo debe vincularse a una boleta o factura válida.",
        });
        return;
      }
    }

    setSubiendoDoc(true);

    try {
      const ext = (file.name.split(".").pop() || "pdf").toLowerCase();
      const safeName = normalizarNombreArchivo(file.name.replace(/\.[^.]+$/, ""));
      const fileName = `${Date.now()}-${Math.random()
        .toString(36)
        .slice(2)}-${safeName}.${ext}`;
      const storagePath = `${id}/${fileName}`;

      const formData = new FormData();
      formData.append("file", file);

      await api.postForm(`/licitaciones/storage/upload?bucket=${encodeURIComponent(bucket)}&path=${encodeURIComponent(storagePath)}`, formData);

      const esGuia = tipo === "guia_despacho";
      const empresaGuia = esGuia ? (docEmpresa || "").trim() : null;
      const esDespachoInterno = sinNumeroSeguimiento(empresaGuia);
      const esFacturaBoleta = tipo === "factura_boleta";
      const esComprobantePago = tipo === "comprobante_pago";
      const esWebpay = tipo === "webpay";
      const esEfectivo = tipo === "efectivo";
      const tieneMonto = tipo === "orden_compra" || esFacturaBoleta || esEfectivo || esComprobantePago || esWebpay;
      const tieneFecha = tipo === "orden_compra" || esGuia || esFacturaBoleta || esComprobantePago || esWebpay || esEfectivo;

      const payload = {
        licitacion_id: Number(id),
        tipo,
        numero: (docNumero || "").trim() || null,
        monto: tieneMonto ? montoNetoOrdenCompra : (esGuia && montoGuia > 0 ? montoGuia : null),
        fecha_oc: tieneFecha ? fechaOc : null,
        deriva_de_id: docDerivaDeId ? Number(docDerivaDeId) : null,
        empresa_despacho: esGuia ? empresaGuia : null,
        n_seguimiento: esGuia && !esDespachoInterno ? ((docNumSeguimiento || "").trim() || null) : null,
        url: esWebpay ? ((docUrl || "").trim() || null) : null,
        // El tipo sigue siendo "webpay" (pago con tarjeta); el procesador va en
        // forma_pago, que es donde Seguimiento de Pagos lee el medio.
        ...(esWebpay ? { forma_pago: docProcesador } : {}),
        // (2026-11-26) Observación interna (columna «Observación» de Trazabilidad): el servidor la guarda como comentario del documento.
        ...(TIPOS_CON_OBSERVACION.includes(tipo) && docObservacion.trim() ? { comentario: docObservacion.trim() } : {}),
        bucket,
        storage_path: storagePath,
        file_name: file.name,
        mime_type: file.type || "application/pdf",
        size_bytes: Number(file.size || 0),
      };

      let creado = null;
      try {
        creado = await api.post("/licitaciones/documentos", payload);
      } catch (insErr) {
        // Clean up uploaded file on failure
        try {
          await api.delete(`/licitaciones/storage/file?bucket=${encodeURIComponent(bucket)}&path=${encodeURIComponent(storagePath)}`);
        } catch (_) {}
        throw insErr;
      }
      // (2026-11-19) La guía que reemplaza a una ya avisada no vuelve a abrir la ventana de correo.
      const guiaReemplazo = esGuia && creado?.aviso_correo === "reemplazo";

      setDocNumero("");
      setDocMonto("");
      setDocFechaOC(fechaHoyISO());
      setDocDerivaDeId("");
      setDocEmpresa("Starken");
      setDocNumSeguimiento("");
      setDocUrl("");
      setDocObservacion("");
      setDocFile(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      setToast({
        type: "success",
        message: guiaReemplazo
          ? "Guía de despacho cargada. Reemplaza a una guía que ya tuvo su aviso de envío: no se vuelve a pedir enviarla al cliente."
          : "Documento cargado correctamente.",
      });
      await cargarDocumentosLicitacion();
      // Fase 1 correos: avisar al detector global para que revise si hay un
      // correo pendiente (agradecimiento OC / envío de guía) recién generado.
      if (tipo === "orden_compra" || tipo === "guia_despacho" || tipo === "factura" || tipo === "factura_boleta") {
        window.dispatchEvent(new Event("correos:check"));
      }
    } catch (e) {
      console.error("Error subiendo documento:", {
        code: e?.code,
        message: e?.message,
        details: e?.details,
        hint: e?.hint,
        raw: e,
      });
      const detalle = [e?.code, e?.message].filter(Boolean).join(" - ");
      setToast({
        type: "error",
        message: detalle
          ? `No se pudo cargar el documento. ${detalle}`
          : "No se pudo cargar el documento.",
      });
    } finally {
      setSubiendoDoc(false);
    }
  }

  /* ============================================================
     BORRADOR
============================================================ */
  useEffect(() => {
    const guardado = localStorage.getItem(STORAGE_KEY);
    if (!guardado) return;

    try {
      const data = JSON.parse(guardado);

      setIdLicitacionInput(data.idLicitacionInput || "");
      setNombre(data.nombre || "");
      setFechaHoraCierre(data.fechaHoraCierre || "");
      setMonto(data.monto || "");
      setListado(data.listado || "1");
      setEstado(data.estado || "En espera");
      setTipoCompra(data.tipoCompra || "Compra ágil");
      setMargenAprobado(Boolean(data.margenAprobado || data.margen_aprobado));
      setMontoAdicionalOC(data.montoAdicionalOC || "");

      setRutEntidad(data.rutEntidad || "");
      setNombreEntidad(data.nombreEntidad || "");
      setGiro(data.giro || "");
      setTipoCliente(data.tipoCliente || "");
      setDepartamento(data.departamento || "");
      setMunicipalidad(data.municipalidad || "");
      setRegion(data.region || "");
      setComuna(data.comuna || "");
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
      setFletePorPagar(Boolean(data.fletePorPagar));
      setRetiroEnLocal(Boolean(data.retiroEnLocal));
      setObservaciones(data.observaciones || "");
      setTiempoEntrega(data.tiempoEntrega || "");
      setMotivoPerdida(data.motivoPerdida || "");
      setMotivoPerdidaOtro(data.motivoPerdidaOtro || "");
      setMotivoDescarte(data.motivoDescarte || "");
      setComentarioDescarte(data.comentarioDescarte || "");

      setVendedorNombre(data.vendedorNombre || "");
      setVendedorCelular(data.vendedorCelular || "");
      setVendedorCorreo(data.vendedorCorreo || "");

      const cargados = Array.isArray(data.items) ? data.items : [];
      setItems(
        cargados.length
          ? cargados.map((it) => ({
              uid: it.uid || generarUid(),
              id_item: it.id_item ?? null,
              orden: it.orden ?? null,
              sku: it.sku || "",
              producto: it.producto || "",
              categoria: it.categoria || "",
              formato: it.formato || "",
              cantidad: Number(it.cantidad || 0),
              precio: Number(it.precio || 0),
              total: Number(it.total || 0),
              observacion: it.observacion || "",
              mostrarObs: Boolean(it.mostrarObs),
              precioManual: Boolean(it.precioManual),
              precioUnitarioStr: it.precioUnitarioStr || "",
            }))
          : [crearItemVacio()]
      );
    } catch (e) {
      console.error("Error cargando borrador edición", e);
    } finally {
      setHydrated(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [STORAGE_KEY]);

  useEffect(() => {
    if (!hydrated) return;

    const data = {
      idLicitacionInput,
      nombre,
      fechaHoraCierre,
      monto,
      listado,
      estado,
      margenAprobado,
      tipoCompra,
      rutEntidad,
      nombreEntidad,
      departamento,
      municipalidad,
      region,
      comuna,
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
      fletePorPagar,
      retiroEnLocal,
      items,
      observaciones,
      tiempoEntrega,
      vendedorNombre,
      vendedorCelular,
      vendedorCorreo,
      montoAdicionalOC,
    };

    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  }, [
    hydrated,
    STORAGE_KEY,
    idLicitacionInput,
    nombre,
    fechaHoraCierre,
    monto,
    montoAdicionalOC,
    listado,
    estado,
    margenAprobado,
    tipoCompra,
    rutEntidad,
    nombreEntidad,
    departamento,
    municipalidad,
    region,
    comuna,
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
    fletePorPagar,
    retiroEnLocal,
    items,
    observaciones,
    tiempoEntrega,
    vendedorNombre,
    vendedorCelular,
    vendedorCorreo,
  ]);

  /* ============================================================
     DETECCIÓN DE CAMBIOS
============================================================ */
  function buildSnapshot() {
    const montoPresupuestoNeto = parseMontoCL(monto);
    return JSON.stringify({
      idLicitacionInput: idLicitacionInput || "",
      nombre: nombre || "",
      fechaHoraCierre: fechaHoraCierre || "",
      monto: montoPresupuestoNeto,
      listado: String(listado || "1"),
      estado: estado || "En espera",
      margenAprobado: Boolean(margenAprobado),
      tipoCompra: tipoCompra || "Compra ágil",

      rutEntidad: rutEntidad || "",
      nombreEntidad: nombreEntidad || "",
      departamento: departamento || "",
      municipalidad: municipalidad || "",
      region: region || "",
      comuna: comuna || "",
      direccion: direccion || "",
      contacto: contacto || "",
      email: email || "",
      telefono: telefono || "",
      contacto2: contacto2 || "",
      email2: email2 || "",
      telefono2: telefono2 || "",
      condVenta: condVenta || "",

      fleteEstimado: Number(fleteEstimado || 0),
      fletePorPagar: Boolean(fletePorPagar),
      retiroEnLocal: Boolean(retiroEnLocal),
      observaciones: observaciones || "",
      tiempoEntrega: tiempoEntrega || "",

      vendedorNombre: vendedorNombre || "",
      vendedorCelular: vendedorCelular || "",
      vendedorCorreo: vendedorCorreo || "",

      // el orden queda implícito por el orden del arreglo
      // NOTA: id_item y orden son metadatos del backend (asignados tras guardar),
      // no campos editables por el usuario → se excluyen del snapshot para no
      // marcar dirty cuando el backend devuelve los IDs recién insertados.
      items: (items || []).map((it) => ({
        uid: it.uid,
        sku: it.sku || "",
        producto: it.producto || "",
        categoria: it.categoria || "",
        formato: it.formato || "",
        cantidad: Number(it.cantidad || 0),
        precio: Number(it.precio || 0),
        observacion: it.observacion || "",
        mostrarObs: Boolean(it.mostrarObs),
        precioManual: Boolean(it.precioManual),
        precioUnitarioStr: it.precioUnitarioStr || "",
        // El costo editado cuenta como cambio: sin esto, corregir solo el
        // costo no marcaba dirty y el guardado (y los KPIs de margen) se
        // quedaban con el valor viejo.
        costo: it.costo == null || it.costo === "" ? null : Number(it.costo),
        costoManual: Boolean(it.costoManual),
      })),
    });
  }

  useEffect(() => {
    baselineRef.current = null;
    setIsDirty(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  useEffect(() => {
    if (!hydrated) return;
    if (loading) return;

    if (!baselineRef.current) {
      baselineRef.current = buildSnapshot();
      setIsDirty(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated, loading]);

  useEffect(() => {
    if (!baselineRef.current) return;
    const now = buildSnapshot();
    setIsDirty(now !== baselineRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    hydrated,
    loading,
    idLicitacionInput,
    nombre,
    fechaHoraCierre,
    monto,
    listado,
    estado,
    tipoCompra,
    rutEntidad,
    nombreEntidad,
    departamento,
    municipalidad,
    region,
    comuna,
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
    fletePorPagar,
    retiroEnLocal,
    items,
    observaciones,
    tiempoEntrega,
    vendedorNombre,
    vendedorCelular,
    vendedorCorreo,
  ]);

  async function descartarCambios() {
    localStorage.removeItem(STORAGE_KEY);
    setLoading(true);

    let lic, itemsDB;
    try {
      lic = await api.get(`/licitaciones/${id}`);
    } catch (errLic) {
      setToast({ type: "error", message: "Error recargando la licitación" });
      setLoading(false);
      return;
    }

    if (!lic) {
      setToast({ type: "error", message: "Error recargando la licitación" });
      setLoading(false);
      return;
    }

    // ✅ ORDER FIX
    try {
      itemsDB = await api.get(`/licitaciones/${id}/items`);
    } catch (e) {
      itemsDB = [];
    }

    setIdLicitacionInput(lic.id_licitacion || "");
    setNombre(lic.nombre || "");
    setFechaHoraCierre(lic.fecha_hora_cierre || "");
    setMonto(lic.monto || "");
    setListado(String(lic.lista_precios || "1"));
    setEstado(lic.estado || "En espera");
    setEstadoActualDB(lic.estado || "En espera");
    setFechaAdjudicada(lic.fecha_adjudicada || null);
    setFechaCreacionLic(lic.fecha || lic.created_at || null);
    setMargenAprobado(Boolean(lic.margen_aprobado));
    setCicloCerrado(Boolean(lic.ciclo_cerrado));
    setTipoCompra(lic.tipo_compra || "Compra ágil");

    setRutEntidad(lic.rut_entidad || "");
    setNombreEntidad(lic.nombre_entidad || "");
    setGiro(lic.giro || "");
    if (lic.tipo_cliente) setTipoCliente(lic.tipo_cliente);
    setTipoClienteGuardado(lic.tipo_cliente || "");
    setDepartamento(lic.departamento || "");
    setMunicipalidad(lic.municipalidad || "");
    setRegion(lic.region || "");
    setComuna(lic.comuna || "");
    setDireccion(lic.direccion || "");
    setSucursal(lic.sucursal || "");
    setContacto(lic.contacto || "");
    setEmail(lic.email || "");
    setTelefono(lic.telefono || "");
    setContacto2(lic.contacto_2 || "");
    setEmail2(lic.email_2 || "");
    setTelefono2(lic.telefono_2 || "");
    setCondVenta(lic.condicion_venta || "");
    setFleteEstimado(lic.flete_estimado || 0);
    setFletePorPagar(Boolean(lic.flete_por_pagar));
    setFletePorPagarDB(Boolean(lic.flete_por_pagar));
    setRetiroEnLocal(Boolean(lic.retiro_en_local));
    setRetiroEnLocalDB(Boolean(lic.retiro_en_local));
    setVieneDelPortal(lic.solicitud_stock_id != null);
    setSolicitudStockId(lic.solicitud_stock_id ?? null);
    setEstadoEnvio(lic.estado_envio || "");
    setEstadoEnvioDB(lic.estado_envio || "");
    setEstadoEnvioActualizado(lic.estado_envio_actualizado_at || "");

    setObservaciones(lic.observaciones || "");
    setTiempoEntrega(lic.tiempo_entrega || "");
    setMotivoPerdida(lic.motivo_perdida || "");
    setMotivoPerdidaOtro(lic.motivo_perdida_otro || "");
    setMotivoDescarte(lic.motivo_descarte || "");
    setComentarioDescarte(lic.comentario_descarte || "");

    setVendedorNombre(lic.vendedor_nombre || "");
    setVendedorCelular(lic.vendedor_celular || "");
    setVendedorCorreo(lic.vendedor_correo || "");
    await cargarDocumentosLicitacion();

    const cantidadProductosDB = (itemsDB || []).reduce(
      (acc, it) => acc + Number(it.cantidad || 0),
      0
    );

    const fletePorUnidadDB =
      cantidadProductosDB > 0
        ? redondear(Number(lic.flete_estimado || 0) / cantidadProductosDB)
        : 0;

    const itemsNormalizados =
      (itemsDB || []).map((i) => {
        const cantidad = Math.max(1, Number(i.cantidad || 1));
        const valorUnit = Number(i.valor_unitario || 0);
        const precioBase = Math.max(0, valorUnit - fletePorUnidadDB);

        return {
          uid: generarUid(),
          id_item: i.id,
          orden: i.orden ?? null,
          sku: i.sku || "",
          producto: i.producto || "",
          categoria: i.categoria || "",
          formato: i.formato || "",
          cantidad,
          precio: precioBase,
          total: redondear(cantidad * (precioBase + fletePorUnidadDB)),
          observacion: i.observacion || "",
          mostrarObs: Boolean(i.observacion),
          precioManual: false,
          precioUnitarioStr: "",
          campanaMargenId: i.campana_margen_id ?? null,
          campanaMargenPrecio: i.campana_margen_id ? precioBase : null,
        };
      }) || [];

    setItems(itemsNormalizados.length > 0 ? itemsNormalizados : [crearItemVacio()]);

    setHydrated(true);
    setLoading(false);

    baselineRef.current = null;
    setIsDirty(false);

    setToast({ type: "success", message: "Cambios descartados correctamente." });
  }

  useEffect(() => {
    saveHandlerRef.current = guardarCambios;
  });

  useEffect(() => {
    discardHandlerRef.current = descartarCambios;
  });

  useEffect(() => {
    registerDiscardHandler(() => discardHandlerRef.current?.());
    registerSaveHandler(() => saveHandlerRef.current?.());

    return () => {
      clearDiscardHandler();
      clearSaveHandler();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  useEffect(() => {
    return () => {
      setIsDirty(false);
      baselineRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ============================================================
     Cargar productos
============================================================ */
  useEffect(() => {
    async function cargarProductos() {
      try {
        const data = await api.get("/productos");
        // Punto 38: ocultar productos Inactivos del selector de la cotización.
        const visibles = (data || []).filter((p) => (p?.estado || "") !== "Inactivo");
        setProductos(visibles);
      } catch (e) {
        console.error("Error cargando productos:", e);
        setProductos([]);
      }
    }
    cargarProductos();
  }, []);

  /* ============================================================
     Campañas vigentes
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
    // Campañas de margen: si fallan, queda el precio de lista.
    api
      .get("/campanas-margen/vigentes")
      .then((r) => setCampanasMargen(Array.isArray(r) ? r : []))
      .catch(() => setCampanasMargen([]));
  }, []);

  /* ============================================================
     Cargar licitación + items desde BD (si no hay borrador)
============================================================ */
  useEffect(() => {
    async function cargarTodoDB() {
      if (hydrated && localStorage.getItem(STORAGE_KEY)) {
        await cargarDocumentosLicitacion();
        setLoading(false);
        return;
      }

      setLoading(true);

      let lic, itemsDB;
      try {
        lic = await api.get(`/licitaciones/${id}`);
      } catch (errLic) {
        setToast({ type: "error", message: "Error cargando la licitación" });
        setLoading(false);
        return;
      }

      if (!lic) {
        setToast({ type: "error", message: "Error cargando la licitación" });
        setLoading(false);
        return;
      }

      // ✅ ORDER FIX
      try {
        itemsDB = await api.get(`/licitaciones/${id}/items`);
      } catch (e) {
        itemsDB = [];
      }

      setIdLicitacionInput(lic.id_licitacion || "");
      setNombre(lic.nombre || "");
      setFechaHoraCierre(lic.fecha_hora_cierre || "");
      setMonto(lic.monto || "");
      setListado(String(lic.lista_precios || "1"));
      setEstado(lic.estado || "En espera");
      setEstadoActualDB(lic.estado || "En espera");
      setFechaAdjudicada(lic.fecha_adjudicada || null);
    setFechaCreacionLic(lic.fecha || lic.created_at || null);
      setMargenAprobado(Boolean(lic.margen_aprobado));
      setCicloCerrado(Boolean(lic.ciclo_cerrado));
      setTipoCompra(lic.tipo_compra || "Compra ágil");

      setRutEntidad(lic.rut_entidad || "");
      setNombreEntidad(lic.nombre_entidad || "");
      setGiro(lic.giro || "");
      if (lic.tipo_cliente) setTipoCliente(lic.tipo_cliente);
      setTipoClienteGuardado(lic.tipo_cliente || "");
      setDepartamento(lic.departamento || "");
      setMunicipalidad(lic.municipalidad || "");
      setRegion(lic.region || "");
      setComuna(lic.comuna || "");
      setDireccion(lic.direccion || "");
      setSucursal(lic.sucursal || "");
      setContacto(lic.contacto || "");
      setEmail(lic.email || "");
      setTelefono(lic.telefono || "");
      setContacto2(lic.contacto_2 || "");
      setEmail2(lic.email_2 || "");
      setTelefono2(lic.telefono_2 || "");
      setCondVenta(lic.condicion_venta || "");
      setFleteEstimado(lic.flete_estimado || 0);
      setFletePorPagar(Boolean(lic.flete_por_pagar));
      setFletePorPagarDB(Boolean(lic.flete_por_pagar));
      setRetiroEnLocal(Boolean(lic.retiro_en_local));
      setRetiroEnLocalDB(Boolean(lic.retiro_en_local));

      setObservaciones(lic.observaciones || "");
      setTiempoEntrega(lic.tiempo_entrega || "");
      setMotivoPerdida(lic.motivo_perdida || "");
      setMotivoPerdidaOtro(lic.motivo_perdida_otro || "");
      setMotivoDescarte(lic.motivo_descarte || "");
      setComentarioDescarte(lic.comentario_descarte || "");

      setVendedorNombre(lic.vendedor_nombre || "");
      setVendedorCelular(lic.vendedor_celular || "");
      setVendedorCorreo(lic.vendedor_correo || "");
      await cargarDocumentosLicitacion();

      const cantidadProductosDB = (itemsDB || []).reduce(
        (acc, it) => acc + Number(it.cantidad || 0),
        0
      );

      const fletePorUnidadDB =
        cantidadProductosDB > 0
          ? redondear(Number(lic.flete_estimado || 0) / cantidadProductosDB)
          : 0;

      const itemsNormalizados =
        (itemsDB || []).map((i) => {
          const cantidad = Math.max(1, Number(i.cantidad || 1));
          const valorUnit = Number(i.valor_unitario || 0);
          const precioBase = Math.max(0, valorUnit - fletePorUnidadDB);

          return {
            uid: generarUid(),
            id_item: i.id,
            orden: i.orden ?? null,
            sku: i.sku || "",
            producto: i.producto || "",
            categoria: i.categoria || "",
            formato: i.formato || "",
            cantidad,
            precio: precioBase,
            total: redondear(cantidad * (precioBase + fletePorUnidadDB)),
            observacion: i.observacion || "",
            mostrarObs: Boolean(i.observacion),
            precioManual: false,
            precioUnitarioStr: "",
            // (2026-11-05) Campaña de margen con la que se vendió la línea.
            campanaMargenId: i.campana_margen_id ?? null,
            campanaMargenPrecio: i.campana_margen_id ? precioBase : null,
          };
        }) || [];

      setItems(itemsNormalizados.length > 0 ? itemsNormalizados : [crearItemVacio()]);

      setHydrated(true);
      setLoading(false);
    }

    cargarTodoDB();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, hydrated, STORAGE_KEY]);

  /* ============================================================
     OPCIONES SELECT
============================================================ */
  const opcionesSKU = productos
    .filter((p) => String(p.sku || "").trim() !== "")
    .map((p) => ({
      value: String(p.sku).trim(),
      label: String(p.sku).trim(),
      sku: String(p.sku).trim(),
      sku_marca: skuMarcaDe(p),
    }));

  const opcionesProducto = productos.map((p) => ({
    value: p.nombre,
    label: p.nombre,
  }));

  /* ============================================================
     RESUMEN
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
     ✅ Precio Unitario editable
============================================================ */
  function actualizarPrecioUnitario(index, valorStr) {
    if (!esEditable) return;

    const copia = [...items];
    const item = { ...copia[index] };

    item.precioUnitarioStr = formatearCLDesdeString(valorStr);
    const baseSinFlete = parseMontoCL(item.precioUnitarioStr);
    item.precio = Math.max(0, baseSinFlete);
    item.precioManual = true;

    const cantidad = Math.max(1, Number(item.cantidad || 1));
    const precioConFlete = Number(item.precio || 0) + Number(fletePorUnidad || 0);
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

  // Costo editable por el admin — solo afecta a esta cotización (el margen),
  // nunca modifica el costo del producto en el catálogo. El admin puede
  // corregirlo en CUALQUIER estado (también Adjudicada): es el dato que leen
  // los KPIs de margen y debe poder sanearse sin reabrir la cotización.
  function actualizarCostoItem(index, valorStr) {
    if (!esEditable && !esAdmin) return;
    const copia = [...items];
    const item = { ...copia[index] };
    item.costoStr = formatearCLDesdeString(valorStr);
    item.costo = Math.max(0, parseMontoCL(item.costoStr));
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

  useEffect(() => {
    if (!hydrated) return;

    const copia = items.map((it) => {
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
      return {
        ...it,
        total: redondear(cantidad * (precioBase + fletePorUnidad)),
      };
    });

    setItems(copia);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fletePorUnidad, hydrated]);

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
  // Peso total del envío (kg) para el cálculo de flete por courier.
  const pesoTotalGeneral = useMemo(
    () =>
      items.reduce((acc, it) => {
        const cantidad = Math.max(1, Number(it.cantidad || 1));
        return acc + getPesoParaItem(it) * cantidad;
      }, 0),
    [items, productos]
  );
  // Consumido = guías de despacho + facturas/boletas + efectivo (no la OC).
  const montoConsumidoNeto = useMemo(
    () =>
      (documentos || [])
        .filter((d) => {
          const t = (d?.tipo || "").toString();
          return t === "guia_despacho" || t === "factura_boleta" || t === "efectivo";
        })
        .reduce((acc, d) => acc + parseMontoFlexible(d?.monto), 0),
    [documentos]
  );
  const montoConsumido = calcularBrutoDesdeNeto(montoConsumidoNeto);
  const montoPresupuesto = parseMontoCL(monto);
  const saldoPresupuesto = montoPresupuesto - totalConIVA;
  // Ciclo cerrado de forma forzada: el saldo por consumir queda en $0.
  const saldoPorConsumirResumen = cicloCerrado ? 0 : Math.max(0, totalConIVA - montoConsumido);
  const montoNetoOCFormulario = parseMontoCL(docMonto);
  const montoBrutoOCFormulario = calcularBrutoDesdeNeto(montoNetoOCFormulario);

  let porcentajePresupuesto = 0;
  if (montoPresupuesto > 0) porcentajePresupuesto = (totalConIVA / montoPresupuesto) * 100;

  let colorPresupuesto = "";
  if (porcentajePresupuesto <= 0)        colorPresupuesto = "";
  else if (porcentajePresupuesto <= 80)  colorPresupuesto = "presupuesto-ok";
  else if (porcentajePresupuesto <= 100) colorPresupuesto = "presupuesto-warn";
  else                                   colorPresupuesto = "presupuesto-over";

  // Transitorio (o pendiente de aprobación) con más de 30 días desde su
  // creación: el costo puede estar obsoleto — se pide validarlo antes de
  // usarlo en la cotización (pedido 2026-09-04).
  /* (2026-10-16) Pedido de Ariel: si el producto transitorio se actualiza
     desde el aviso de validación (Productos → Editar en otra pestaña), la
     información nueva llega sola a la cotización en edición: el aviso muestra
     los datos nuevos y los ítems de ese producto toman nombre, SKU, categoría,
     formato, costo y precio (salvo lo editado a mano en el ítem). */
  const productosRef = useRef(productos);
  useEffect(() => { productosRef.current = productos; }, [productos]);
  const itemsRef = useRef(items);
  useEffect(() => { itemsRef.current = items; }, [items]);
  const aplicarFrescoRef = useRef(null);
  aplicarFrescoRef.current = (fresco) => {
    const anterior = productosRef.current.find((p) => p.id === fresco.id) || null;
    setProductos((prev) => (prev.some((p) => p.id === fresco.id) ? prev.map((p) => (p.id === fresco.id ? { ...p, ...fresco } : p)) : prev));
    // El aviso queda con el producto nuevo y, al validar, lo aplica tal cual (no lo busca por el nombre viejo).
    setValidarCosto((v) => (v && Number(v.prod?.id) === Number(fresco.id) ? { ...v, prod: { ...v.prod, ...fresco }, aplicarDirecto: true, actualizado: true } : v));
    if (!esEditable) return;
    const tocados = itemsRef.current.filter((it) => itemEsDelProducto(it, fresco, anterior)).length;
    if (!tocados) return;
    setItems((prev) =>
      prev.map((it) => {
        if (!itemEsDelProducto(it, fresco, anterior)) return it;
        const n = { ...it, producto_id: fresco.id, sku: fresco.sku ? String(fresco.sku).trim() : "", producto: fresco.nombre || it.producto, categoria: fresco.categoria || "", formato: fresco.formato || "" };
        if (!it.costoManual) n.costo = costoDeLista(fresco, listado);
        if (!it.precioManual) {
          const precioCampania = n.sku ? campaignPriceBySku.get(n.sku) : null;
          n.precio = precioCampania != null ? Number(precioCampania) : (precioCampanaMargen(fresco, listado, campanasMargen)?.precio ?? getPrecioPorListado(fresco, listado));
        }
        const cantidad = Math.max(1, Number(n.cantidad || 1));
        n.total = redondear(cantidad * (Number(n.precio || 0) + Number(fletePorUnidad || 0)));
        return n;
      }),
    );
    setToast({ type: "success", message: `«${fresco.nombre || "Producto"}» se actualizó: ${tocados === 1 ? "el ítem de esta cotización tomó" : `${tocados} ítems de esta cotización tomaron`} los datos nuevos. Guarda la cotización para conservarlos.` });
  };
  useEffect(
    () =>
      escucharProductosActualizados(async (id) => {
        try {
          const fresco = await api.get(`/productos/${id}`);
          if (fresco?.id) aplicarFrescoRef.current?.(fresco);
        } catch {
          // si no se puede leer, el ítem queda como estaba
        }
      }),
    [],
  );

  /* (2026-12-22) Costo 1 y Costo 2: al cambiar la lista de la cotización (por el
     tipo de compra) cada línea toma el costo de ESA lista: el 1 para la lista 1,
     el 2 para la 2 y la 3. Un costo escrito a mano no se toca, y
     la línea sin costo propio ya lo toma sola del catálogo. */
  useEffect(() => {
    if (!hydrated || !esEditable) return;
    setItems((prev) => {
      let cambia = false;
      const nuevos = prev.map((it) => {
        if (it.costoManual || it.costo == null) return it;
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

  function transitorioViejo(prod) {
    const estado = String(prod?.estado || "").trim().toLowerCase();
    const esTransitorio = estado ? estado !== "activo" : !String(prod?.sku || "").trim();
    if (!esTransitorio) return false;
    const t = Date.parse(prod?.created_at || "");
    return Number.isFinite(t) && Date.now() - t > 30 * 86400000;
  }

  function actualizarItem(index, campo, valor, opts = {}) {
    if (!esEditable) return;

    const copia = [...items];
    let item = { ...copia[index] };

    item[campo] = valor;

    let prod = null;
    if (campo === "sku") {
      const sku = String(valor || "").trim();
      prod = productos.find((p) => String(p.sku || "").trim() === sku);
    }
    if (campo === "producto") {
      prod = productos.find((p) => p.nombre === valor);
    }

    if (prod && !opts.costoValidado && transitorioViejo(prod)) {
      setValidarCosto({ prod, idx: index, campo, valor });
      return;
    }

    if (prod) {
      item.producto_id = prod.id ?? null; // para recibir los cambios del producto (no se guarda)
      item.sku = prod.sku ? String(prod.sku).trim() : "";
      item.producto = prod.nombre || "";
      item.categoria = prod.categoria || "";
      item.formato = prod.formato || "";

      const sku = String(item.sku || "").trim();
      const precioCampania = sku ? campaignPriceBySku.get(sku) : null;

      item.precio =
        precioCampania != null
          ? Number(precioCampania)
          : (precioCampanaMargen(prod, listado, campanasMargen)?.precio ?? getPrecioPorListado(prod, listado));

      item.precioManual = false;
      item.precioUnitarioStr = "";

      // Costo inicial desde el producto (el de la lista de esta cotización); el admin puede editarlo.
      item.costo = costoDeLista(prod, listado);
      item.costoManual = false;
      item.costoStr = "";
    }

    const cantidad = Math.max(1, Number(item.cantidad || 1));
    item.total = redondear(
      cantidad * (Number(item.precio || 0) + fletePorUnidad)
    );

    copia[index] = item;
    setItems(copia);
  }

  // Selección desde el buscador de catálogo (popup). Rellena el ítem con el
  // objeto producto recibido (no usa productos.find, que puede estar stale si
  // el producto recién se creó). Replica la lógica de precios de actualizarItem.
  function seleccionarProductoDesdePicker(prod) {
    const idx = pickerIndex;
    setPickerIndex(null);
    if (idx == null || !prod || !esEditable) return;

    setProductos((prev) => {
      const existeId = prod.id != null && prev.some((p) => p.id === prod.id);
      const existeSku = prod.sku
        ? prev.some((p) => String(p.sku || "").trim() === String(prod.sku).trim())
        : false;
      if (existeId || existeSku) return prev;
      return [...prev, prod];
    });

    if (transitorioViejo(prod)) {
      setValidarCosto({ prod, idx, aplicarDirecto: true });
      return;
    }
    aplicarProductoDePicker(idx, prod);
  }

  // Cuerpo original de la selección del picker, separado para poder
  // ejecutarlo también tras la validación de costo.
  function aplicarProductoDePicker(idx, prod) {
    setItems((prev) => {
      const copia = [...prev];
      const item = { ...(copia[idx] || crearItemVacio()) };
      item.producto_id = prod.id ?? null; // para recibir los cambios del producto (no se guarda)
      item.sku = prod.sku ? String(prod.sku).trim() : "";
      item.producto = prod.nombre || "";
      item.categoria = prod.categoria || "";
      item.formato = prod.formato || "";

      const sku = String(item.sku || "").trim();
      const precioCampania = sku ? campaignPriceBySku.get(sku) : null;
      item.precio =
        precioCampania != null
          ? Number(precioCampania)
          : (precioCampanaMargen(prod, listado, campanasMargen)?.precio ?? getPrecioPorListado(prod, listado));

      item.precioManual = false;
      item.precioUnitarioStr = "";
      item.costo = costoDeLista(prod, listado);
      item.costoManual = false;
      item.costoStr = "";

      const cantidad = Math.max(1, Number(item.cantidad || 1));
      item.total = redondear(cantidad * (Number(item.precio || 0) + Number(fletePorUnidad || 0)));
      copia[idx] = item;
      return copia;
    });
  }

  // Producto creado desde el modal del picker: refresca el catálogo local.
  function handleProductoCreado(productoCreado, estadoFinal) {
    if (!productoCreado) return;
    setProductos((prev) => {
      const existe = productoCreado.id != null && prev.some((p) => p.id === productoCreado.id);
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

  function toggleObservacion(index) {
    if (!esEditable) return;
    const copia = [...items];
    copia[index].mostrarObs = !copia[index].mostrarObs;
    setItems(copia);
  }

  function agregarItem() {
    if (!esEditable) return;
    setItems((prev) => [...prev, crearItemVacio()]);
  }

  function insertarItemDespues(index) {
    if (!esEditable) return;
    setItems((prev) => {
      const copia = [...prev];
      copia.splice(index + 1, 0, crearItemVacio());
      return copia;
    });
  }

  async function eliminarItem(index) {
    if (!esEditable) return;
    if (items.length === 1) return;

    const target = items[index];
    if (target.id_item) {
      try {
        await api.delete(`/licitaciones/items/${target.id_item}`);
      } catch (e) {
        console.error("Error eliminando ítem:", e);
      }
    }

    const copia = [...items];
    copia.splice(index, 1);
    setItems(copia);
  }

  /* ============================================================
     DRAG & DROP (bloqueado si no editable)
     ✅ FIX: usar prev dentro del setItems (evita stale items)
     ✅ FIX: persistir reorder al tiro en localStorage
============================================================ */
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const handleDragEnd = useCallback(
    (event) => {
      if (!esEditable) return;

      const { active, over } = event;
      if (!over || active.id === over.id) return;

      setItems((prev) => {
        const oldIndex = prev.findIndex((it) => it.uid === active.id);
        const newIndex = prev.findIndex((it) => it.uid === over.id);
        if (oldIndex === -1 || newIndex === -1) return prev;

        const next = arrayMove(prev, oldIndex, newIndex);

        // ✅ persistencia inmediata del orden en draft
        persistirDraftItems(next);

        return next;
      });
    },
    [esEditable] // STORAGE_KEY ya lo usa persistirDraftItems (closure del componente)
  );

  /* ============================================================
     EXPORTAR PDF
============================================================ */
  // (2026-10-09) modo "carta" = el PDF de siempre; "termica" = ticket de 80 mm para impresora térmica.
  async function exportarPDF(modo = "carta") {
    if (guardando || generandoPDF) return;
    if (estado === "Pendiente Aprobación" || estado === "Pendiente Aprobación Peso") {
      setToast({
        type: "error",
        message: `No se puede generar PDF mientras la licitación esté en "${estado}".`,
      });
      return;
    }

    // (Punto 9 — 2026-09-10) Sin flete calculado no se genera el PDF. Un flete
    // $0 solo pasa cuando calza con la regla de despacho gratis (compra ≥
    // $70.000 con destino en la Región Metropolitana, o destino San Bernardo
    // desde 2026-11-09); en cualquier otro caso se recuerda pasar por la
    // Calculadora de Flete.
    const regionNormPdf = String(region || "").trim().toLowerCase();
    const esRMPdf =
      regionNormPdf === "rm" ||
      regionNormPdf === "santiago" ||
      regionNormPdf.includes("metropolitana");
    const fleteGratisEvidente = (Number(totalConIVA) >= 70000 && esRMPdf) || destinoSanBernardo;
    if (!(Number(fleteEstimado) > 0) && !fleteGratisEvidente && !fletePorPagarEfectivo && !retiroEnLocalEfectivo) {
      setToast({
        type: "warning",
        message:
          "Falta calcular el flete: usa la Calculadora de Flete y aplica el resultado antes de generar el PDF.",
      });
      return;
    }

    // (2026-11-05) Mercado Público: el PDF lleva el tiempo de entrega (bajo los
    // datos de transferencia) y las observaciones; sin ellos no se emite
    // mientras la cotización siga abierta y se puedan completar.
    if (exigeEntregaYObs && (!tiempoEntrega.trim() || !String(observaciones || "").trim())) {
      const faltan = [!tiempoEntrega.trim() && "el Tiempo de Entrega", !String(observaciones || "").trim() && "las Observaciones"].filter(Boolean).join(" y ");
      setToast({
        type: "error",
        message: `Falta completar ${faltan} (obligatorio en cotizaciones de Mercado Público): complétalo en la sección Observaciones y guarda antes de generar el PDF.`,
      });
      return;
    }

    // (2026-11-03) Pedido de Ariel: el PDF no se emite mientras algún producto
    // del catálogo tenga la ficha técnica incompleta. Antes de bloquear se
    // relee cada producto marcado (la ficha pudo completarse en otra pestaña
    // o por otro usuario). La vista para impresora térmica no es el PDF: pasa.
    // (2026-11-04) El administrador no queda bloqueado: genera el PDF igual y
    // el aviso final le recuerda qué fichas siguen pendientes.
    let avisoFichasAdmin = "";
    if (modo !== "termica") {
      let sinFicha = productosSinFichaDeItems(items, productos);
      if (sinFicha.length) {
        setGenerandoPDF(true);
        try {
          const frescos = (
            await Promise.all(sinFicha.map((p) => api.get(`/productos/${p.id}`).catch(() => null)))
          ).filter((p) => p?.id);
          if (frescos.length) {
            const porId = new Map(frescos.map((p) => [p.id, p]));
            const catalogoFresco = productos.map((p) => (porId.has(p.id) ? { ...p, ...porId.get(p.id) } : p));
            setProductos(catalogoFresco);
            sinFicha = productosSinFichaDeItems(items, catalogoFresco);
          }
        } finally {
          setGenerandoPDF(false);
        }
      }
      if (sinFicha.length && esAdmin) {
        avisoFichasAdmin = resumenSinFicha(sinFicha);
      } else if (sinFicha.length) {
        setToast({
          type: "error",
          message: `No se puede generar el PDF: ${resumenSinFicha(sinFicha)}. Completa las fichas en Productos → Editar y vuelve a intentar.`,
        });
        return;
      }
    }

    setGenerandoPDF(true);
    setToast({ type: "info", message: "Generando PDF…" });

    try {
      // Fecha de emisión = fecha ingresada en el comprobante de pago (si existe).
      // Si no hay comprobante todavía, caemos a hoy.
      const comprobantes = (documentos || []).filter(
        (d) => d.tipo === "comprobante_pago" && d.fecha_oc,
      );
      const comprobanteMasReciente = comprobantes
        .slice()
        .sort((a, b) => String(b.fecha_oc).localeCompare(String(a.fecha_oc)))[0];
      const fechaEmision = comprobanteMasReciente?.fecha_oc
        ? formatearFechaCorta(comprobanteMasReciente.fecha_oc)
        : formatearFechaCorta(new Date().toISOString().slice(0, 10));

      // Fecha de adjudicación = fecha de la primera OC subida (la más antigua).
      // Si no hay OC todavía, queda vacío y el PDF omite la línea.
      const ocsConFecha = (documentos || []).filter(
        (d) => d.tipo === "orden_compra" && d.fecha_oc,
      );
      const primeraOC = ocsConFecha
        .slice()
        .sort((a, b) => String(a.fecha_oc).localeCompare(String(b.fecha_oc)))[0];
      // Fecha de creación de la cotización (cuando se ingresó al sistema).
      const fechaCreacion = fechaCreacionLic
        ? formatearFechaCorta(String(fechaCreacionLic).slice(0, 10))
        : "";

      // Cliente particular no tiene OC: su fecha de adjudicación = fecha de
      // creación de la cotización.
      const esParticularPdf = (tipoCliente || tipoClienteGuardado || "")
        .toLowerCase()
        .includes("particular");
      const fechaAdjudicacion = esParticularPdf
        ? fechaCreacion
        : primeraOC?.fecha_oc
        ? formatearFechaCorta(primeraOC.fecha_oc)
        : "";

      const datosPdf = {
        numero_licitacion: id,
        id_licitacion: idLicitacionInput,
        fecha_emision: fechaEmision,
        fecha_creacion: fechaCreacion,
        fecha_adjudicacion: fechaAdjudicacion,

        nombre_entidad: nombreEntidad,
        rut_entidad: rutEntidad,
        direccion,
        sucursal,
        comuna,
        contacto,
        email,
        telefono,
        condicion_venta: condVenta,

        vendedor_nombre: (vendedorNombre || "").toString(),
        vendedor_celular: (vendedorCelular || "").toString(),
        vendedor_correo: (vendedorCorreo || "").toString(),

        observaciones: (observaciones ?? "").toString(),
        tiempo_entrega: (tiempoEntrega ?? "").toString().trim(),

        items: (() => {
          // (Punto 10 — 2026-09-10) Cliente particular: el flete va como ítem
          // aparte en el PDF (precios SIN el flete diluido). Entidad pública
          // mantiene el prorrateo en cada precio.
          // (2026-09-16, punto 19) La cotización nacida de un pedido del
          // portal también lleva el flete como ítem aparte, aunque quede
          // registrada como entidad pública: en el portal el flete se cotiza
          // y se muestra por separado, no diluido en cada precio.
          const fleteTotalPdf = redondear(fletePorUnidad * cantidadProductos);
          const separarFlete = (esParticularPdf || vieneDelPortal) && fleteTotalPdf > 0;
          const filas = items.map((it, idx) => {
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
          if (esParticularPdf && fletePorPagar) {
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
          if (esParticularPdf && retiroEnLocal) {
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
          // (2026-11-09) Destino San Bernardo con flete $0: el PDF que separa
          // el flete (particular o nacida del portal) lo declara como ítem sin
          // costo. Con flete diluido no hay nada que mostrar.
          if ((esParticularPdf || vieneDelPortal) && destinoSanBernardo && !(Number(fleteEstimado) > 0) && !fletePorPagar && !retiroEnLocal) {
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
      };
      if (modo === "termica") {
        const m = await import("../lib/imprimirCotizacionTermica");
        await m.imprimirCotizacionTermica(datosPdf);
      } else {
        await generarPDFcotizacion(datosPdf);
      }

      if (avisoFichasAdmin) {
        setToast({
          type: "warning",
          message: `PDF generado como administrador con ${avisoFichasAdmin}. El resto del equipo no puede generarlo hasta completarlas en Productos → Editar.`,
        });
      } else {
        setToast({ type: "success", message: modo === "termica" ? "Vista para impresora térmica abierta." : "PDF generado correctamente." });
      }
    } finally {
      setGenerandoPDF(false);
    }
  }

  /* ============================================================
     GUARDAR CAMBIOS
     - Guardar siempre permitido (para cambiar estado)
     - Si NO es editable: NO upsertea items (seguridad extra)
     ✅ FIX: escribir `orden` (idx+1) en items_licitacion
============================================================ */
  async function guardarCambios() {
    if (guardando || generandoPDF) return false;

    setToast(null);

    const esParticularVal = (tipoCliente || "").toString().trim().toLowerCase() === "cliente particular";
    const errores = [];
    if (!idLicitacionInput) errores.push("ID Licitación");
    if (!nombre) errores.push("Nombre Licitación");
    if (!esParticularVal && !fechaHoraCierre) errores.push("Fecha y Hora de Cierre");
    if (!esParticularVal && !monto) errores.push("Monto");
    if (!tipoCliente) errores.push("Tipo de Cotización");
    if (!rutEntidad) errores.push("RUT Entidad");
    if (!nombreEntidad) errores.push("Nombre Entidad");
    if (!esCotizacionParticular && !departamento) errores.push("Departamento");
    if (!tipoCompra) errores.push("Tipo de Compra");
    if (!region) errores.push("Región");
    if (!comuna) errores.push("Comuna");
    // (2026-11-05) Mercado Público: tiempo de entrega y observaciones son
    // obligatorios mientras la cotización está abierta. Una ya cerrada
    // (adjudicada, perdida…) que nunca los tuvo se sigue pudiendo guardar.
    if (exigeEntregaYObs && !tiempoEntrega.trim()) errores.push("Tiempo de Entrega");
    if (exigeEntregaYObs && !String(observaciones || "").trim()) errores.push("Observaciones");

    if (errores.length > 0) {
      setToast({
        type: "error",
        message: "Faltan campos obligatorios:\n\n• " + errores.join("\n• "),
      });
      return false;
    }

    setGuardando(true);
    setToast({ type: "info", message: "Guardando cotización…" });

    try {
      const idLicitacionNorm = (idLicitacionInput || "").toString().trim();

      let dup;
      try {
        dup = await api.get(`/licitaciones?id_licitacion=${encodeURIComponent(idLicitacionNorm)}&exclude_id=${id}`);
      } catch (errDup) {
        console.error(errDup);
        setToast({
          type: "error",
          message: "No se pudo validar el ID de licitación.",
        });
        return false;
      }

      if (dup && dup.length > 0) {
        setToast({
          type: "error",
          message:
            `Ya existe una cotización con el ID "${idLicitacionNorm}".\n` +
            "No se puede guardar otra cotización con el mismo ID.",
        });
        return false;
      }

      try {
        await crearClienteSiNoExiste();
      } catch (e) {
        setToast({
          type: "error",
          message: "Error al guardar el cliente asociado.",
        });
        return false;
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

      const lineasBajoMargen = itemsParaGuardarConIndex
        .map(({ it, idx }) => {
          const margen = calcularMargenItem(it);
          return margen > 0 && margen < 20 ? idx + 1 : null;
        })
        .filter(Boolean);

      /* (2026-10-27) Estado y aprobación de margen FRESCOS del servidor. La
         página puede tenerlos viejos: abierta desde antes de que un admin la
         aprobara, o restaurada del borrador local (que guarda el estado). Con
         lo viejo, el guardado de la vendedora devolvía a «Pendiente Aprobación
         Peso» una cotización recién aprobada (6270: aprobada 09:35:14,
         revertida 09:36:05). */
      const esPendiente = (v) => String(v || "").startsWith("Pendiente Aprobación");
      let estadoServidor = null;
      let margenAprobadoServidor = false;
      try {
        const fresca = await api.get(`/licitaciones/${id}`);
        estadoServidor = fresca?.estado || null;
        margenAprobadoServidor = fresca?.margen_aprobado === true;
      } catch {
        /* sin dato fresco: se sigue con lo de la página */
      }
      const estadoDB = estadoServidor || estadoActualDB;
      const margenAprobadoVigente = margenAprobado || margenAprobadoServidor;
      const bloqueadoPendiente = !esAdmin && !tieneOcCargada && esPendiente(estadoDB);
      let estadoSolicitado = bloqueadoPendiente
        ? estadoDB // conserva el pendiente que corresponda (margen o peso)
        : estado;
      // Un pendiente no se elige: lo calculan las reglas de abajo. Si ya no
      // está pendiente en el servidor y nadie lo eligió en esta visita, se
      // parte del estado del servidor en vez de volver al pendiente viejo.
      if (esPendiente(estadoSolicitado) && estadoServidor && !esPendiente(estadoServidor) && !estadoElegidoRef.current) {
        estadoSolicitado = estadoServidor;
      }
      // Con OC cargada, las aprobaciones no retienen: el cliente ya compró
      // (bypass del pedido 2026-09-04).
      const requiereAprobacion = margenGeneral < 20 && !margenAprobadoVigente && !tieneOcCargada;
      // Aprobación por PESO: si algún producto de los ítems sigue sin peso
      // registrado, el estado se fuerza a "Pendiente Aprobación Peso" (prima
      // sobre la de margen; "En espera" elegido por un admin se respeta, igual
      // que en la aprobación por margen).
      let sinPesoAhora = tieneOcCargada ? [] : productosSinPesoDeItems();
      if (sinPesoAhora.length > 0 && estadoDB !== "Pendiente Aprobación Peso") {
        // Antes de mandarla a Peso, el catálogo fresco: el peso pudo
        // corregirse en Productos con esta página abierta.
        try {
          const data = await api.get("/productos");
          const visibles = (data || []).filter((p) => (p?.estado || "") !== "Inactivo");
          setProductos(visibles);
          sinPesoAhora = productosSinPesoDeItems(visibles);
        } catch {
          /* se sigue con el catálogo de la página */
        }
      }
      const requiereAprobacionPeso = sinPesoAhora.length > 0;
      let estadoFinal =
        requiereAprobacion && estadoSolicitado !== "En espera"
          ? "Pendiente Aprobación"
          : estadoSolicitado;
      if (requiereAprobacionPeso && estadoFinal !== "En espera") {
        estadoFinal = "Pendiente Aprobación Peso";
      }
      const margenAprobadoFinal = margenGeneral < 20 ? margenAprobadoVigente : false;
      const fechaAdjudicadaFinal =
        estadoFinal === "Adjudicada"
          ? fechaAdjudicada || new Date().toISOString()
          : fechaAdjudicada;

      if (estadoFinal !== estado) {
        setEstado(estadoFinal);
      }
      if (fechaAdjudicadaFinal !== fechaAdjudicada) {
        setFechaAdjudicada(fechaAdjudicadaFinal);
      }
      if (margenAprobadoFinal !== margenAprobado) {
        setMargenAprobado(margenAprobadoFinal);
      }

      // Confirmación del Monto Total al pasar a Adjudicada
      if (estadoFinal === "Adjudicada" && estadoDB !== "Adjudicada") {
        const totalActual = Number(totalConIVA) || 0;
        const decision = await new Promise((resolve) => {
          setAdjudicarPrompt({ stage: "check", total: totalActual, resolve });
        });
        if (decision !== "igual") {
          setGuardando(false);
          setToast(
            decision === "modificar"
              ? { type: "info", message: "Ajuste los items y vuelva a guardar como Adjudicada." }
              : null
          );
          return false;
        }
      }

      try {
        await api.put(`/licitaciones/${id}`, {
          id_licitacion: idLicitacionInput,
          nombre,
          // Cliente particular no tiene fecha de cierre: enviar null en vez de
          // "" para no romper el timestamp en Postgres (invalid input syntax).
          fecha_hora_cierre: fechaHoraCierre || null,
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

          estado: estadoFinal,
          margen_aprobado: margenAprobadoFinal,
          fecha_adjudicada: fechaAdjudicadaFinal,
          // "Flete por pagar" es EXCLUSIVO de cliente particular: si la
          // cotización dejó de serlo, el flag se apaga al guardar (así una
          // pública no queda con flete $0 sin que el PDF lo diga).
          // (2026-11-09) Destino San Bernardo: siempre $0.
          flete_estimado: fletePorPagarEfectivo || retiroEnLocalEfectivo || fleteSanBernardo ? 0 : Number(fleteEstimado),
          // Se envía solo si hay algo que decir (true, o volver a false tras
          // haber estado guardado en true): tolera la migración 20260914.
          ...(fletePorPagarEfectivo || fletePorPagarDB ? { flete_por_pagar: fletePorPagarEfectivo } : {}),
          // (2026-10-14) Entrega en local: mismo criterio (tolera la migración 20261014).
          ...(retiroEnLocalEfectivo || retiroEnLocalDB ? { retiro_en_local: retiroEnLocalEfectivo } : {}),
          // Estado del envío: mismo criterio — solo viaja si cambió o si ya
          // había algo guardado (tolera la migración 20260916 pendiente).
          ...(estadoEnvioEfectivo !== estadoEnvioDB
            ? {
                estado_envio: estadoEnvioEfectivo || null,
                estado_envio_actualizado_at: estadoEnvioEfectivo ? new Date().toISOString() : null,
              }
            : {}),

          total_con_iva: totalConIVA,
          total_sin_iva: totalNeto,
          total_iva: totalIVA,

          observaciones: observaciones || null,
          // (2026-11-05) Si la migración 20261105 aún no está, el backend quita la columna y reintenta.
          tiempo_entrega: tiempoEntrega.trim() || null,

          // Punto 35: motivo de pérdida (solo persistir si estado es Perdida; si cambia a otro
          // estado limpiamos para no dejar datos colgando).
          motivo_perdida: estadoFinal === "Perdida" ? motivoPerdida || null : null,
          motivo_perdida_otro:
            estadoFinal === "Perdida" && motivoPerdida === "Otro"
              ? motivoPerdidaOtro || null
              : null,

          // Descarte: motivo + comentario (solo si el estado final es Descartada).
          motivo_descarte: estadoFinal === "Descartada" ? motivoDescarte || null : null,
          comentario_descarte: estadoFinal === "Descartada" ? comentarioDescarte || null : null,
        });
      } catch (errUpdate) {
        console.error(errUpdate);
        setToast({ type: "error", message: "Error al guardar la cotización" });
        return false;
      }
      setEstadoActualDB(estadoFinal);
      estadoElegidoRef.current = false; // lo elegido ya quedó guardado
      setTipoClienteGuardado(tipoCliente || "");

      if (estadoFinal === "Pendiente Aprobación Peso") {
        // Aviso a los admin en segundo plano (el backend dedupe los no leídos).
        api.post(`/licitaciones/${id}/notificar-peso`).catch((e) =>
          console.warn("No se pudo notificar la aprobación por peso:", e?.message),
        );
        const sinPeso = sinPesoAhora;
        setToast({
          type: "warning",
          message: sinPeso.length
            ? `Cotización en APROBACIÓN POR PESO: ${sinPeso.length} producto(s) sin peso registrado ` +
              `(${sinPeso.slice(0, 4).map((p) => p.sku || p.nombre).join(", ")}${sinPeso.length > 4 ? "…" : ""}). ` +
              `Un administrador debe completar el peso, recalcular el flete y aprobarla.`
            : "La cotización sigue en APROBACIÓN POR PESO: falta que un administrador la apruebe (botón «Aprobar peso»).",
        });
      } else if (requiereAprobacion) {
        const detalleLineas = lineasBajoMargen.length
          ? ` Las líneas ${lineasBajoMargen.join(", ")} tienen un % de margen menor al 20%.`
          : "";
        setToast({
          type: "success",
          message: `Licitación pendiente de aprobación porque el margen general es inferior al 20%.${detalleLineas}`,
        });
      }

      // ✅ Seguridad extra: si la cotización no es editable ni lo era antes de
      // este guardado (p. ej. ya estaba Adjudicada), no se toca la estructura
      // de los ítems — pero el COSTO editado por el admin SÍ se persiste:
      // es lo que leen los KPIs de margen (Panel Indicadores / Comisiones) y
      // debe reflejar la última edición sin importar el estado.
      if (!esEditable && !eraEditable) {
        let costosGuardados = 0;
        if (esAdmin) {
          for (const it of itemsParaGuardar) {
            if (!it.id_item) continue;
            try {
              await api.put(`/licitaciones/items/${it.id_item}`, {
                costo: getCostoParaItem(it),
              });
              costosGuardados++;
            } catch (eCosto) {
              console.error(eCosto);
              setToast({ type: "error", message: "Error al guardar el costo de un ítem" });
              return false;
            }
          }
        }
        setToast({
          type: "success",
          message: costosGuardados > 0
            ? "Estado y costos actualizados: los KPIs de margen ya reflejan el cambio."
            : "Estado actualizado correctamente.",
        });
        localStorage.removeItem(STORAGE_KEY);
        baselineRef.current = buildSnapshot();
        setIsDirty(false);
        return true;
      }

      // 2) Validar mínimos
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
          return false;
        }
      }

      // 3) UPSERT (update/insert) + ✅ ORDEN
      for (let idx = 0; idx < itemsParaGuardar.length; idx++) {
        const it = itemsParaGuardar[idx];
        const skuLimpio = String(it?.sku ?? "").trim();

        const payload = {
          licitacion_id: id,
          orden: idx + 1, // ✅ orden persistido
          producto: String(it?.producto ?? ""),
          formato: String(it?.formato ?? ""),
          cantidad: Number(it?.cantidad ?? 0),
          valor_unitario: Number(it?.precio ?? 0) + fletePorUnidad,
          sku: skuLimpio ? skuLimpio : null,
          total: Number(it?.total ?? 0),
          categoria: String(it?.categoria ?? ""),
          observacion: String(it?.observacion ?? ""),
          // El costo con el que se calculó el margen EN ESTA cotización
          // (editado a mano o el de catálogo al guardar): es lo que leen los
          // KPIs de margen de los paneles, para que digan lo mismo que acá.
          costo: getCostoParaItem(it),
        };
        // (2026-11-05) Campaña de margen con la que se vende la línea (suma a
        // su cupo al adjudicarse). Viaja cuando la hay, o para quitarla si la
        // línea la tenía y su precio ya no es el de la campaña.
        const campanaId = campanaDeLinea(it, productoDeItem(it, productos), listado, campanasMargen);
        if (campanaId || it.campanaMargenId) payload.campana_margen_id = campanaId;

        if (it.id_item) {
          try {
            await api.put(`/licitaciones/items/${it.id_item}`, payload);
          } catch (eUpd) {
            console.error(eUpd);
            setToast({ type: "error", message: "Error al guardar un ítem" });
            return false;
          }
        } else {
          try {
            const ins = await api.post(`/licitaciones/${id}/items`, { items: [payload] });

            const newId = Array.isArray(ins) ? ins[0]?.id : ins?.id;
            if (newId) {
              setItems((prev) =>
                prev.map((x) =>
                  x.uid === it.uid
                    ? { ...x, id_item: newId, orden: payload.orden }
                    : x
                )
              );
            }
          } catch (eIns) {
            console.error(eIns);
            setToast({ type: "error", message: "Error al insertar un ítem" });
            return false;
          }
        }
      }

      // Aviso al adjudicar con ítems sin costo: el margen de esos ítems se
      // mostrará como 100% en los paneles (no hay costo guardado ni SKU con
      // costo en el catálogo del que tomarlo).
      const itemsSinCosto = itemsParaGuardar.filter(
        (it) => !(Number(getCostoParaItem(it)) > 0)
      ).length;
      if (estadoFinal === "Adjudicada" && itemsSinCosto > 0) {
        setToast({
          type: "info",
          message: `Guardado, pero ${itemsSinCosto} ítem(es) quedaron con costo $0: su margen se mostrará como 100% en los paneles. Ingresa el costo del ítem o usa un SKU con costo en el catálogo.`,
        });
      } else {
        setToast({
          type: "success",
          message: `La cotización "${nombre}" fue actualizada correctamente.${avisoCliente ? " Al cliente no se le avisó: para hacerlo, usa «Avisar al cliente»." : ""}`,
        });
      }

      localStorage.removeItem(STORAGE_KEY);
      baselineRef.current = buildSnapshot();
      setIsDirty(false);

      return true;
    } finally {
      setGuardando(false);
    }
  }

  /* ============================================================
     UI
============================================================ */
  if (loading) {
    return <div className="p-8 text-gray-600">Cargando licitación…</div>;
  }

  return (
    <div className="page">
      {/* Overlay durante guardado / generación de PDF */}

      {/* Tooltip */}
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

      {guiaOc && (
        <EmitirDespachoBsale
          tipo="guia"
          licitacionId={Number(id)}
          ocDocId={guiaOc.ocId}
          onCerrar={() => setGuiaOc(null)}
          onEmitida={(r) => {
            setToast({ type: "success", message: `Guía ${r.numero} emitida en Bsale${r.registrada ? " y registrada en los documentos." : "."}` });
            cargarDocumentosLicitacion();
          }}
        />
      )}
      {anularGuia && (
        <AnularGuiaBsale
          bsaleId={anularGuia.bsaleId || null}
          documentoId={anularGuia.documentoId || null}
          onCerrar={() => setAnularGuia(null)}
          onAnulada={(r) => {
            setToast({ type: r.anulada ? "success" : "error", message: r.anulada ? `Guía ${r.numero} anulada en Bsale.` : `Bsale respondió, pero la guía ${r.numero} sigue vigente: revísala en Bsale.` });
            cargarDocumentosLicitacion();
          }}
        />
      )}
      {guiaLibre && (
        <DocumentoLibreBsale
          tipo="guia"
          cotizacionId={Number(id)}
          onCerrar={() => setGuiaLibre(false)}
          onEmitida={(r) => {
            setToast({ type: "success", message: `Guía ${r.numero} emitida en Bsale${r.registrada ? " y registrada en los documentos." : "."}` });
            cargarDocumentosLicitacion();
          }}
        />
      )}
      {elegirOc && (
        <div onClick={() => setElegirOc(false)} style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,.45)", zIndex: 11000, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
          <div onClick={(e) => e.stopPropagation()} className="elegir-oc-guia" style={{ width: 420, maxWidth: "100%", background: "var(--surface)", borderRadius: "var(--radius-lg)", border: "1px solid var(--border)", boxShadow: "var(--shadow-lg)", padding: 18, display: "flex", flexDirection: "column", gap: 10 }}>
            <strong style={{ fontSize: 15 }}>¿De qué orden de compra es la guía?</strong>
            {documentos.filter((d) => d.tipo === "orden_compra").map((oc) => (
              <button key={oc.id} type="button" className="btn btn-secondary" style={{ justifyContent: "space-between", height: "auto", minHeight: 38, whiteSpace: "normal", textAlign: "left" }} onClick={() => { setElegirOc(false); setGuiaOc({ ocId: oc.id }); }}>
                <span style={{ fontWeight: 700, overflowWrap: "anywhere" }}>OC {oc.numero || `#${oc.id}`}</span>
                <span style={{ color: "var(--text-muted)", fontSize: 12.5, whiteSpace: "nowrap" }}>{oc.monto ? `Neto $${Number(oc.monto).toLocaleString("es-CL")}` : ""}</span>
              </button>
            ))}
            <button type="button" className="btn btn-ghost" onClick={() => setElegirOc(false)} style={{ alignSelf: "flex-end" }}>Cancelar</button>
          </div>
        </div>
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
        actualizado={!!validarCosto?.actualizado}
        onValidado={() => {
          const v = validarCosto;
          setValidarCosto(null);
          if (!v) return;
          if (v.aplicarDirecto) aplicarProductoDePicker(v.idx, v.prod);
          else actualizarItem(v.idx, v.campo, v.valor, { costoValidado: true });
        }}
        onCancelar={() => setValidarCosto(null)}
      />

      <div className="page-header">
        <div>
          <h1 className="page-title">Edición de Cotizaciones #{idLicitacionInput}</h1>
        </div>
        <div className="btn-row">
          {esAdmin && idLicitacionInput && rutEntidad && (
            <button
              type="button"
              onClick={() => setMostrarPortalModal(true)}
              className="btn btn-secondary"
              title="Ver datos del portal del cliente"
            >
              Compartir portal
            </button>
          )}
          <button
            type="button"
            onClick={() => setConfirmDuplicarOpen(true)}
            className="btn btn-secondary"
          >
            Duplicar
          </button>
          <button
            type="button"
            onClick={async () => {
              setHistorialOpen(true);
              setCargandoHistorial(true);
              try {
                const data = await api.get(`/licitaciones/${id}/historial`);
                setHistorialData(data);
              } catch (e) {
                console.error(e);
                setHistorialData({ eventos: [], error: true });
              } finally {
                setCargandoHistorial(false);
              }
            }}
            className="btn btn-secondary"
            title="Línea de tiempo con todo lo ocurrido en esta cotización"
          >
            <History size={15} strokeWidth={2.2} aria-hidden="true" />
            Historial
          </button>
          {puedeAprobar && estado === "Pendiente Aprobación" && (
            <button
              type="button"
              onClick={aprobarLicitacion}
              className="btn btn-primary"
              disabled={aprobando}
            >
              {aprobando ? "Aprobando…" : "Aprobar"}
            </button>
          )}
          {puedeAprobar && estado === "Pendiente Aprobación Peso" && (
            <button
              type="button"
              onClick={aprobarPeso}
              className="btn btn-primary"
              disabled={aprobandoPeso}
              title="Verifica que todos los productos tengan peso y aprueba"
            >
              {aprobandoPeso ? "Verificando…" : "Aprobar peso"}
            </button>
          )}
          <button
            type="button"
            onClick={volver}
            className="btn btn-ghost"
          >
            ← Volver
          </button>
        </div>
      </div>

      {/* Aviso bloqueo */}
      {!esEditable && (
        <div className="mb-6 rounded-lg border border-yellow-200 bg-yellow-50 px-4 py-3 text-sm text-yellow-900">
          Esta licitación está en estado <b>{estado}</b>. Los campos están
          bloqueados. Para editar, cambia el estado a <b>En espera</b>.
        </div>
      )}

      {/* Aprobación por PESO: banner con los productos a corregir. */}
      {estado === "Pendiente Aprobación Peso" && (
        <div className="mb-6 rounded-lg border border-violet-300 bg-violet-50 px-4 py-3 text-sm text-violet-900">
          <div style={{ fontWeight: 700, marginBottom: 4 }}>
            ⚖️ Pendiente Aprobación Peso — productos sin peso registrado
          </div>
          <div style={{ marginBottom: 6 }}>
            Esta cotización no puede avanzar: los siguientes productos no tienen
            peso en el catálogo (sin peso el flete se estima a ciegas). Un
            administrador debe completarlos, <b>recalcular el flete</b> y pulsar{" "}
            <b>Aprobar peso</b>.
          </div>
          <ul style={{ margin: 0, paddingLeft: 18, display: "grid", gap: 2 }}>
            {productosSinPesoDeItems().map((p) => (
              <li key={p.id || p.sku || p.nombre}>
                <b>{p.sku || "sin SKU"}</b> — {p.nombre}{" "}
                {p.id != null && (
                  <Link
                    to={`/productos/editar/${p.id}`}
                    target="_blank"
                    rel="noreferrer"
                    className="table-link"
                  >
                    Agregar peso →
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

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
              className={inputClass}
              value={tipoCliente}
              onChange={(e) => {
                const nuevo = e.target.value;
                setTipoCliente(nuevo);
                if (esEditable) {
                  if (nuevo.toLowerCase() === "cliente particular") {
                    setTipoCompra("Cliente particular");
                    setListado("1");
                  } else if (nuevo.toLowerCase() === "entidad pública" && tipoCompra === "Cliente particular") {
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
            {!esEditable && tipoCliente && tipoCliente !== tipoClienteGuardado && (
              <button
                type="button"
                className="mt-2 text-xs font-medium rounded-md border border-blue-600 text-blue-700 bg-white hover:bg-blue-50 px-3 py-1 disabled:opacity-50"
                onClick={guardarSoloTipoCliente}
                disabled={guardandoTipoCliente}
              >
                {guardandoTipoCliente ? "Guardando..." : "Guardar Tipo de Cotización"}
              </button>
            )}
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              ID Cotización *
            </label>
            <input
              className={inputClass}
              value={idLicitacionInput}
              onChange={(e) => {
                setIdLicitacionInput(e.target.value);
                setIsDirty(true);
              }}
              disabled={!esEditable || tipoCliente.toLowerCase() === "cliente particular"}
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Nombre Cotización *
            </label>
            <input
              className={inputClass}
              value={nombre}
              onChange={(e) => setNombre(e.target.value)}
              disabled={!esEditable}
            />
          </div>

          {/* Cliente Particular: no aplica fecha/hora de cierre ni monto presupuesto. */}
          {tipoCliente.toLowerCase() !== "cliente particular" && (
            <>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Fecha y Hora de Cierre *
                </label>
                <CampoFecha
                  type="datetime-local"
                  className={inputClass}
                  value={fechaHoraCierre}
                  onChange={(e) => setFechaHoraCierre(e.target.value)}
                  disabled={!esEditable}
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Monto Presupuesto *
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  className={inputClass}
                  value={monto ? `$${formatearCLDesdeString(String(monto))}` : ""}
                  onChange={(e) => setMonto(soloDigitos(e.target.value))}
                  disabled={!esEditable}
                />
              </div>
            </>
          )}

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Tipo de Compra *
            </label>
            <select
              className={inputClass}
              value={tipoCompra}
              onChange={(e) => {
                const next = e.target.value;
                setTipoCompra(next);
                if (next === "Cliente particular") setListado("1");
                else if (next === "Licitación 9 a 24 meses") setListado("3");
                else setListado("2");
              }}
              disabled={!esEditable}
            >
              {tipoCliente.toLowerCase() === "cliente particular" ? (
                <option value="Cliente particular">Cliente particular</option>
              ) : (
                <>
                  <option value="Compra ágil">Compra ágil</option>
                  <option value="Compra directa">Compra directa</option>
                  <option value="Licitación 0 a 8 meses">Licitación 0 a 8 meses</option>
                  <option value="Licitación 9 a 24 meses">Licitación 9 a 24 meses</option>
                  {!tipoCliente && <option value="Cliente particular">Cliente particular</option>}
                </>
              )}
            </select>
            <p className="text-[11px] text-gray-500 mt-1">
              Cliente particular usa Lista 1, Licitación 9 a 24 meses usa Lista 3 (Lista 2 × 1.08); el resto usa Lista 2.
            </p>
          </div>

          {/* ✅ Estado bloqueado en "Pendiente Aprobación" para no-admin */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Estado
            </label>

            <select
              className={`w-full rounded-md border px-3 py-2 ${
                estadoStyles[estado] || ""
              } disabled:opacity-70 disabled:cursor-not-allowed`}
              value={estado}
              onChange={(e) => {
                const next = e.target.value;
                // Punto 35: al pasar a Perdida, exigimos seleccionar el motivo vía modal antes de
                // efectuar el cambio. Si el usuario cancela el modal, no aplicamos el cambio.
                if (next === "Perdida" && estado !== "Perdida") {
                  estadoPrevioRef.current = estado;
                  setModalMotivoPerdidaOpen(true);
                  return;
                }
                // Al pasar a Descartada exigimos motivo + comentario vía modal.
                if (next === "Descartada" && estado !== "Descartada") {
                  estadoPrevioRef.current = estado;
                  setModalMotivoDescarteOpen(true);
                  return;
                }
                // Si saliendo de Perdida, limpiamos motivo para no persistir datos colgando.
                if (estado === "Perdida" && next !== "Perdida") {
                  setMotivoPerdida("");
                  setMotivoPerdidaOtro("");
                }
                if (estado === "Descartada" && next !== "Descartada") {
                  setMotivoDescarte("");
                  setComentarioDescarte("");
                }
                estadoElegidoRef.current = true;
                setEstado(next);
              }}
              disabled={!puedeEditarEstado}
            >
              <option value="En espera">En espera</option>
              <option value="Pendiente Aprobación">Pendiente Aprobación</option>
              <option value="Pendiente Aprobación Peso">Pendiente Aprobación Peso</option>
              <option value="Adjudicada">Adjudicada</option>
              <option value="Perdida">Perdida</option>
              <option value="Desierta">Desierta</option>
              <option value="Descartada">Descartada</option>
              <option value="Cancelada">Cancelada</option>
            </select>
            {tieneOcCargada && estadoActualDB.startsWith("Pendiente Aprobación") && (
              <div style={{ marginTop: 6, fontSize: 11.5, color: "#15803d", fontWeight: 600 }}>
                Esta cotización tiene una OC cargada: la aprobación pendiente no retiene el avance de estado.
              </div>
            )}
            {estado === "Perdida" && motivoPerdida && (
              <div
                style={{
                  marginTop: 8,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                  padding: "8px 10px",
                  background: "#fef2f2",
                  border: "1px solid #fecaca",
                  borderRadius: 8,
                }}
              >
                <div style={{ display: "flex", flexDirection: "column", lineHeight: 1.25, minWidth: 0 }}>
                  <span style={{ fontSize: 10, fontWeight: 600, color: "#b91c1c", textTransform: "uppercase", letterSpacing: 0.4 }}>
                    Motivo de pérdida
                  </span>
                  <span
                    title={motivoPerdida === "Otro" ? motivoPerdidaOtro : motivoPerdida}
                    style={{
                      fontSize: 13,
                      fontWeight: 600,
                      color: "#7f1d1d",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {motivoPerdida === "Otro" ? (motivoPerdidaOtro || "Otro") : motivoPerdida}
                  </span>
                </div>
                {puedeEditarEstado && (
                  <button
                    type="button"
                    onClick={() => setModalMotivoPerdidaOpen(true)}
                    style={{
                      flexShrink: 0,
                      background: "transparent",
                      border: "1px solid #fca5a5",
                      borderRadius: 6,
                      color: "#b91c1c",
                      cursor: "pointer",
                      fontSize: 11,
                      fontWeight: 600,
                      padding: "4px 10px",
                    }}
                  >
                    Editar
                  </button>
                )}
              </div>
            )}
            {estado === "Descartada" && motivoDescarte && (
              <div
                style={{
                  marginTop: 8,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                  padding: "8px 10px",
                  background: "#faf5ff",
                  border: "1px solid #e9d5ff",
                  borderRadius: 8,
                }}
              >
                <div style={{ display: "flex", flexDirection: "column", lineHeight: 1.25, minWidth: 0 }}>
                  <span style={{ fontSize: 10, fontWeight: 600, color: "#7e22ce", textTransform: "uppercase", letterSpacing: 0.4 }}>
                    Motivo de descarte
                  </span>
                  <span style={{ fontSize: 13, fontWeight: 600, color: "#581c87" }}>{motivoDescarte}</span>
                  {comentarioDescarte && (
                    <span title={comentarioDescarte} style={{ fontSize: 12, color: "#6b21a8", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {comentarioDescarte}
                    </span>
                  )}
                </div>
                {puedeEditarEstado && (
                  <button
                    type="button"
                    onClick={() => setModalMotivoDescarteOpen(true)}
                    style={{
                      flexShrink: 0,
                      background: "transparent",
                      border: "1px solid #d8b4fe",
                      borderRadius: 6,
                      color: "#7e22ce",
                      cursor: "pointer",
                      fontSize: 11,
                      fontWeight: 600,
                      padding: "4px 10px",
                    }}
                  >
                    Editar
                  </button>
                )}
              </div>
            )}
          </div>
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

        <div className={`transition-all duration-300 overflow-hidden ${mostrarEntidad ? "max-h-[2000px] opacity-100" : "max-h-0 opacity-0"}`}>
        <div className="surface-body">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              RUT *
            </label>
            <input
              className={inputClass}
              value={rutEntidad}
              onChange={(e) => setRutEntidad(e.target.value)}
              onBlur={() => buscarClientePorRut(rutEntidad)}
              disabled={!esEditable}
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Nombre Entidad *
            </label>
            <input
              className={inputClass}
              value={nombreEntidad}
              onChange={(e) => setNombreEntidad(e.target.value)}
              disabled={!esEditable}
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Giro
            </label>
            <input
              className={inputClass}
              value={giro}
              onChange={(e) => setGiro(e.target.value)}
              disabled={!esEditable}
              placeholder="Ej: Servicios dentales"
            />
            {/* (2026-10-23) Los giros de la ficha del cliente, para elegir uno con un clic. */}
            <GirosRapidos giros={girosCliente} value={giro} onChange={setGiro} disabled={!esEditable} />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Departamento{!esCotizacionParticular ? " *" : ""}
            </label>
            <input
              className={inputClass}
              value={departamento}
              onChange={(e) => setDepartamento(e.target.value)}
              disabled={!esEditable || esCotizacionParticular}
              placeholder={esCotizacionParticular ? "No aplica para cliente particular" : ""}
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Municipalidad
            </label>
            <input
              className={inputClass}
              value={municipalidad}
              onChange={(e) => setMunicipalidad(e.target.value)}
              disabled={!esEditable}
            />
          </div>

          {/* Región */}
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
              isDisabled={!esEditable}
            />
          </div>

          {/* Comuna */}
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
              isDisabled={!region || !esEditable}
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
                !rutEntidad ? "Sin cliente"
                  : sucursales.length ? "Seleccione sucursal…"
                  : "Sin sucursales registradas"
              }
              menuPortalTarget={document.body}
              isSearchable
              isClearable
              filterOption={filtrarPorTerminos}
              isDisabled={!esEditable || !rutEntidad || sucursales.length === 0}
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
              className={inputClass}
              value={direccion}
              onChange={(e) => setDireccion(e.target.value)}
              disabled={!esEditable}
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Contacto
            </label>
            <input
              className={inputClass}
              value={contacto}
              onChange={(e) => setContacto(e.target.value)}
              disabled={!esEditable}
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Email
            </label>
            <input
              type="email"
              className={inputClass}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={!esEditable}
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Teléfono
            </label>
            <input
              className={inputClass}
              value={telefono}
              onChange={(e) => setTelefono(e.target.value)}
              disabled={!esEditable}
            />
          </div>

          {/* (Punto 2) Segundo contacto — solo licitaciones (entidad pública) */}
          {!esCotizacionParticular && (
            <>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Nombre (contacto 2)
                </label>
                <input
                  className={inputClass}
                  value={contacto2}
                  onChange={(e) => setContacto2(e.target.value)}
                  disabled={!esEditable}
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Correo (contacto 2)
                </label>
                <input
                  type="email"
                  className={inputClass}
                  value={email2}
                  onChange={(e) => setEmail2(e.target.value)}
                  disabled={!esEditable}
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Teléfono (contacto 2)
                </label>
                <input
                  className={inputClass}
                  value={telefono2}
                  onChange={(e) => setTelefono2(e.target.value)}
                  disabled={!esEditable}
                />
              </div>
            </>
          )}

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Condiciones de Venta *
            </label>

            <select
              className={inputClass}
              value={condVenta}
              onChange={(e) => setCondVenta(e.target.value)}
              disabled={!esEditable}
            >
              <option value="">Seleccione…</option>
              {OPCIONES_COND_VENTA.map((op) => (
                <option key={op} value={op}>
                  {op}
                </option>
              ))}
            </select>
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
          {/* (2026-11-03) Productos con la ficha técnica incompleta: mientras
              haya alguno no se genera el PDF de la cotización. */}
          <ChipSinFicha productos={productosSinFicha} admin={esAdmin} />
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
            nombreZip={`fichas-tecnicas-${(idLicitacionInput || id || "").toString().trim()}`}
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
          items={items.map((it) => it.uid)}
          strategy={verticalListSortingStrategy}
        >
          <div className="space-y-3 max-h-[900px] overflow-y-auto pr-2">
            {items.map((it, index) => {
              const margenItem = calcularMargenItem(it);
              const isLowMargin = margenItem > 0 && margenItem < 20;
              // Producto del catálogo detrás de la línea (ficha técnica y botón Editar).
              const prodLinea = productos.find((p) => String(p.sku || "").trim() && String(p.sku || "").trim() === String(it.sku || "").trim()) || productos.find((p) => String(p.nombre || "").trim() === String(it.producto || "").trim() && String(it.producto || "").trim()) || null;
              // Destaca el ítem cuyo producto no tiene peso registrado
              // (flujo "Pendiente Aprobación Peso").
              const sinPeso =
                estado === "Pendiente Aprobación Peso" &&
                getPesoParaItem(it) <= 0 &&
                Boolean(
                  (String(it?.sku || "").trim() &&
                    productos.some((p) => String(p.sku || "").trim() === String(it.sku).trim())) ||
                    (it?.producto && productos.some((p) => p.nombre === it.producto)),
                );

              return (
                <SortableItem key={it.uid} itemId={it.uid} disabled={!esEditable}>
                  {({ dragHandleProps }) => (
                    <div
                      className={`bg-white border rounded-lg p-4 shadow-sm space-y-3 ${
                        sinPeso
                          ? "border-violet-400 bg-violet-50"
                          : isLowMargin
                          ? "border-red-400 bg-red-50"
                          : "border-gray-200"
                      } ${!esEditable ? "opacity-95" : ""}`}
                    >
                    {sinPeso && (
                      <div
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 6,
                          background: "#ede9fe",
                          color: "#5b21b6",
                          border: "1px solid #c4b5fd",
                          borderRadius: 999,
                          padding: "2px 10px",
                          fontSize: 11.5,
                          fontWeight: 700,
                        }}
                      >
                        ⚖️ Producto sin peso registrado
                      </div>
                    )}
                    <div className="grid grid-cols-1 md:grid-cols-[repeat(24,minmax(0,1fr))] gap-4 items-end fila-item-cot">
                      {/* Items */}
                      <div className="md:col-span-1">
                        <label className="block text-xs text-gray-600 mb-1">
                          Items
                        </label>
                        <div className="form-display form-display-value" style={{justifyContent:"center",fontWeight:700}}>
                          {index + 1}
                        </div>
                      </div>

                      {/* SKU */}
                      <div className={esAdmin ? "md:col-span-3" : "md:col-span-4"}>
                        {/* (2026-10-22) «Editar» abre Editar Producto en otra pestaña; al guardar,
                            esta cotización toma los cambios en vivo. Va junto al SKU porque la
                            cabecera de Producto (vista admin) no tiene espacio. */}
                        <div className="flex items-center mb-1 cab-sku-editar cab-sku-editar--largo" style={{ gap: 6, flexWrap: "nowrap", height: 20, overflow: "hidden" }}>
                          <label className="block text-xs text-gray-600" style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", minWidth: 0 }} title="SKU (opcional)">
                            SKU (opcional)
                          </label>
                          {esEditable && <BotonEditarProducto producto={prodLinea} />}
                        </div>
                        <Select
                          options={opcionesSKU}
                          styles={customStyles}
                          placeholder="Seleccione SKU…"
                          menuPortalTarget={document.body}
                          isSearchable={true}
                          filterOption={filtrarPorTerminos}
                          formatOptionLabel={etiquetaOpcionSku}
                          isDisabled={!esEditable}
                          value={opcionesSKU.find((o) => o.value === it.sku) || null}
                          onChange={(op) =>
                            actualizarItem(index, "sku", op ? op.value : "")
                          }
                        />
                      </div>

                      {/* Producto */}
                      <div className={esAdmin ? "md:col-span-4" : "md:col-span-7"}>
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
                          {esEditable && (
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
                          )}
                        </div>
                        <Select
                          options={opcionesProducto}
                          styles={customStyles}
                          placeholder="Seleccione producto…"
                          menuPortalTarget={document.body}
                          isSearchable={true}
                          filterOption={filtrarPorTerminos}
                          isDisabled={!esEditable}
                          value={
                            opcionesProducto.find((o) => o.value === it.producto) ||
                            null
                          }
                          onChange={(op) =>
                            actualizarItem(index, "producto", op ? op.value : "")
                          }
                          components={{ SingleValue: ProductoSingleValue }}
                          setTooltip={setTooltip}
                        />
                      </div>

                      {/* Formato */}
                      <div className="md:col-span-2">
                        <label className="block text-xs text-gray-600 mb-1">
                          Formato
                        </label>
                        <input
                          className={`${inputClassH10} text-sm`}
                          value={it.formato}
                          onChange={(e) =>
                            actualizarItem(index, "formato", e.target.value)
                          }
                          disabled={!esEditable}
                        />
                      </div>

                      {/* Cantidad */}
                      <div className="md:col-span-2">
                        <label className="block text-xs text-gray-600 mb-1">
                          Cantidad *
                        </label>
                        <input
                          type="number"
                          min="1"
                          className={`${inputClassH10} text-sm no-spinner`}
                          value={it.cantidad}
                          onInput={(e) => {
                            if (!esEditable) return;
                            e.target.value = e.target.value.replace(/[^0-9]/g, "");
                            if (e.target.value === "" || Number(e.target.value) <= 0) {
                              e.target.value = "1";
                            }
                          }}
                          onChange={(e) =>
                            actualizarItem(index, "cantidad", e.target.value)
                          }
                          disabled={!esEditable}
                        />
                      </div>

                      {/* Precio Unitario */}
                      <div className="md:col-span-2">
                        <label className="block text-xs text-gray-600 mb-1">
                          Precio Unitario
                        </label>

                        <input
                          type="text"
                          inputMode="numeric"
                          className={`${inputClassH10} text-sm font-semibold`}
                          value={
                            (it.precioUnitarioStr ?? "") !== ""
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
                          disabled={!esEditable}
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
                            readOnly={!esAdmin}
                            className={`${inputClassH10} text-sm font-semibold ${esAdmin ? "" : "bg-gray-50"}`}
                            value={
                              (it.costoStr ?? "").toString() !== ""
                                ? it.costoStr
                                : formatearCLDesdeString(
                                    String(Math.round(Number(getCostoParaItem(it) || 0))),
                                  )
                            }
                            onChange={(e) => { if (esAdmin) actualizarCostoItem(index, e.target.value); }}
                            onBlur={() => { if (esAdmin) finalizarEdicionCosto(index); }}
                            title={esAdmin ? "Costo solo para esta cotización — no modifica el producto. Editable en cualquier estado: al guardar actualiza los KPIs de margen." : String(listado) === "1" ? "Costo 1 del producto, el de la lista 1 (solo lectura)" : `Costo 2 del producto, el de la lista ${listado}; si no tiene, el Costo 1 (solo lectura)`}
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
                          className={`${inputClassH10} text-sm bg-gray-50`}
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

                      {/* Total */}
                      <div className="md:col-span-3">
                        <label className="block text-xs text-gray-600 mb-1">
                          Total
                        </label>
                        <div className="h-10 flex items-center font-semibold whitespace-nowrap">
                          ${Number(it.total).toLocaleString("es-CL")}
                        </div>
                      </div>

                      {/* Acciones */}
                      <div
                        className={`flex justify-start pr-1 ${
                          esAdmin ? "md:col-span-2" : "md:col-span-3"
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <button
                            onClick={() => toggleObservacion(index)}
                            disabled={!esEditable}
                            className="item-action-btn"
                            title="Observación"
                            type="button"
                          >
                            {it.mostrarObs ? <Minus size={14}/> : <MessageSquare size={14}/>}
                          </button>

                          {items.length > 1 && (
                            <button
                              onClick={() => eliminarItem(index)}
                              disabled={!esEditable}
                              className="item-action-btn item-action-danger"
                              type="button"
                              title="Eliminar ítem"
                            >
                              <Trash2 size={14}/>
                            </button>
                          )}
                        </div>
                      </div>

                    </div>

                    {/* mover + insertar */}
                    <div className="flex items-center gap-2">
                      <button
                        ref={dragHandleProps.ref}
                        {...dragHandleProps}
                        disabled={!esEditable}
                        className="item-action-btn item-drag-handle"
                        style={{ touchAction: "none" }}
                        title="Arrastrar para reordenar"
                        type="button"
                      >
                        <GripVertical size={14}/>
                      </button>

                      <button
                        type="button"
                        onClick={() => insertarItemDespues(index)}
                        disabled={!esEditable}
                        className="item-action-btn item-action-primary"
                        title="Agregar ítem debajo"
                      >
                        <Plus size={14}/>
                      </button>

                      {/* (2026-11-12) Con qué precios se ha adjudicado este producto en
                          Mercado Público (misma ventana que en Crear Cotización). */}
                      <BotonPreciosAdjudicados
                        sku={it.sku}
                        producto={it.producto}
                        precioActual={Number(it.precio || 0) + Number(fletePorUnidad || 0)}
                      />

                    </div>

                    {/* Observación */}
                    {it.mostrarObs && (
                      <div className="grid grid-cols-1 md:grid-cols-[repeat(24,minmax(0,1fr))] transition-all">
                        <div className="md:col-span-12">
                          <label className="block text-xs text-gray-600 mb-1">
                            Observación
                          </label>
                          <input
                            className={`${inputClassH10} text-sm`}
                            value={it.observacion}
                            onChange={(e) =>
                              actualizarItem(index, "observacion", e.target.value)
                            }
                            disabled={!esEditable}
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
        {/* id para el scroll automático tras "Aprobar peso" (recalcular flete) */}
        <div className="mb-6" id="seccion-flete">
          <p className="form-section-title">Logística</p>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Cantidad de Productos
              </label>
              <div className="form-display form-display-value" style={{fontWeight:600}}>
                {cantidadProductos}
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Flete Estimado
              </label>
              {/* (2026-09-14) Cliente particular: flete POR PAGAR — sin cobro
                  de flete en la cotización; el cliente lo paga al courier. */}
              {esCotizacionParticular && (
                <>
                  <label style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 12.5, color: "#0f172a", marginBottom: 6, cursor: esEditable ? "pointer" : "default" }}>
                    <input
                      type="checkbox"
                      checked={fletePorPagar}
                      disabled={!esEditable}
                      onChange={(e) => {
                        const v = e.target.checked;
                        setFletePorPagar(v);
                        if (v) {
                          setRetiroEnLocal(false);
                          setFleteEstimado(0);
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
                  <label style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 12.5, color: "#0f172a", marginBottom: 6, cursor: esEditable ? "pointer" : "default" }}>
                    <input
                      type="checkbox"
                      checked={retiroEnLocal}
                      disabled={!esEditable}
                      onChange={(e) => {
                        const v = e.target.checked;
                        setRetiroEnLocal(v);
                        if (v) {
                          setFletePorPagar(false);
                          setFleteEstimado(0);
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
              {/* Edición manual SOLO admin (pedido 2026-09-01), respetando el
                  bloqueo por estado (esEditable); el resto lo fija únicamente
                  con el botón de cálculo de la calculadora. */}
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
                  className={inputClassH10}
                  value={fleteEstimado}
                  onChange={(e) => setFleteEstimado(e.target.value)}
                  disabled={!esEditable}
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
              <div className="form-display form-display-value">
                ${fletePorUnidad.toLocaleString("es-CL")}
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Centímetro cúbico general (cm³)
              </label>
              <div className="form-display form-display-value" style={{fontWeight:600}}>
                {metroCubicoGeneral.toFixed(2)}
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Peso total (kg)
              </label>
              <div className="form-display form-display-value" style={{fontWeight:600}}>
                {pesoTotalGeneral.toFixed(2)}
              </div>
            </div>

            {/* (2026-09-16) Estado del envío: solo cliente particular, que es
                quien está esperando su pedido. No reemplaza el N° de tracking
                del courier (ese vive en la guía de despacho). */}
            {esCotizacionParticular && (
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Estado del envío
                </label>
                <DropdownSelect
                  className={inputClassH10}
                  value={estadoEnvio}
                  onChange={setEstadoEnvio}
                  disabled={!esEditable}
                  options={[{ value: "", label: "Sin estado" }, ...ESTADOS_ENVIO]}
                />
                {estadoEnvioActualizado && (
                  <div className="field-hint">
                    Actualizado el {String(estadoEnvioActualizado).slice(0, 10).split("-").reverse().join("-")}
                  </div>
                )}
              </div>
            )}
          </div>

          <CalculadoraFlete
            pesoTotal={pesoTotalGeneral}
            volumenTotal={metroCubicoGeneral}
            regionCliente={region}
            comunaCliente={comuna}
            direccionCliente={direccion}
            tipoCotizacion={esCotizacionParticular ? "particular" : "publico"}
            totalCompra={totalConIVA}
            origen={vieneDelPortal ? "portal" : ""}
            solicitudStockId={solicitudStockId}
            deshabilitado={!esEditable || fletePorPagar || retiroEnLocal || fleteSanBernardo}
            onAplicar={(neto) => setFleteEstimado(neto)}
          />
        </div>

        <div className="mb-6">
          <p className="form-section-title">Financiero</p>
          <div className="grid grid-cols-1 md:grid-cols-3 xl:grid-cols-6 gap-6">
            {puedeVerMargen && (
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Margen General
                </label>
                <div className="form-display form-display-value">
                  {margenGeneral.toFixed(2)}%
                </div>
              </div>
            )}

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Neto
              </label>
              <div className="form-display form-display-value" style={{fontWeight:600}}>
                ${totalNeto.toLocaleString("es-CL")}
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                IVA 19%
              </label>
              <div className="form-display form-display-value">
                ${totalIVA.toLocaleString("es-CL")}
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Total
              </label>
              <div className="form-display form-display-value" style={{fontWeight:600}}>
                ${totalConIVA.toLocaleString("es-CL")}
              </div>
            </div>

            {tipoCliente.toLowerCase() !== "cliente particular" && (
              <>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Saldo Presupuesto
                  </label>
                  <div className="form-display form-display-value" style={{fontWeight:600}}>
                    {saldoPresupuesto >= 0 ? "$" : "-$"}
                    {Math.abs(saldoPresupuesto).toLocaleString("es-CL")}
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    % Presupuesto
                  </label>
                  <div className={`form-display form-display-value ${colorPresupuesto}`} style={{fontWeight:600}}>
                    {porcentajePresupuesto > 0
                      ? formatPorcentajePresupuesto(porcentajePresupuesto)
                      : "0%"}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>

        <div>
          <p className="form-section-title">Órdenes de Compra</p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Valor consumido
              </label>
              <div className="form-display form-display-value" style={{fontWeight:600}}>
                ${montoConsumido.toLocaleString("es-CL")}
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Saldo por consumir
              </label>
              <div className="form-display form-display-value" style={{fontWeight:600}}>
                ${saldoPorConsumirResumen.toLocaleString("es-CL")}
              </div>
            </div>
          </div>
        </div>
        </div>
      </div>

      {/* OBSERVACIONES GENERALES */}
      <div className="surface">
        <div className="surface-header">
          <h3 className="surface-title">Observaciones</h3>
        </div>
        <div className="surface-body">
        {/* (2026-11-05) En Mercado Público ambos campos son obligatorios.
            (2026-11-06) En cliente particular el tiempo de entrega no va. */}
        {!esCotizacionParticular && (
        <>
        <label className="block text-sm font-medium text-gray-700 mb-1">
          Tiempo de Entrega<span style={{ color: "#dc2626" }}> *</span>
        </label>
        <input
          className={`${inputClass} campo-tiempo-entrega`}
          style={{ marginBottom: 12 }}
          value={tiempoEntrega}
          maxLength={200}
          onChange={(e) => setTiempoEntrega(e.target.value)}
          placeholder="Ej: 5 días hábiles desde la orden de compra"
          disabled={!esEditable}
        />
        </>
        )}

        <label className="block text-sm font-medium text-gray-700 mb-1">
          Observaciones generales{!esCotizacionParticular && <span style={{ color: "#dc2626" }}> *</span>}
        </label>

        <textarea
          className={textareaClass}
          value={observaciones}
          onChange={(e) => setObservaciones(e.target.value)}
          placeholder="Escribe observaciones generales para la licitación…"
          disabled={!esEditable}
        />
        </div>
      </div>

      {/* DOCUMENTOS */}
      <div className="surface">
        <div className="surface-header" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
          <h3 className="surface-title">Documentos</h3>
          {estadoActualDB === "Adjudicada" && puedeBsale && (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => {
                const ocs = documentos.filter((d) => d.tipo === "orden_compra");
                if (ocs.length === 1) setGuiaOc({ ocId: ocs[0].id });
                else if (ocs.length > 1) setElegirOc(true);
                else setGuiaLibre(true);
              }}
              title="Emitir en Bsale la guía de despacho de esta cotización adjudicada (simular primero)"
            >
              Emitir guía de despacho
            </button>
          )}
        </div>
        <div className="surface-body">

        {/* Línea 1: comunes (Tipo, Número) + campos específicos del tipo */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
          <div className="md:col-span-3">
            <label className="block text-sm font-medium text-gray-700 mb-1">Tipo *</label>
            <select
              className={`${inputClass} text-sm`}
              value={docTipo}
              onChange={(e) => setDocTipo(e.target.value)}
              disabled={subiendoDoc}
            >
              {esCotizacionParticular ? (
                <>
                  <option value="factura_boleta">Factura o Boleta</option>
                  <option value="comprobante_pago">Comprobante de Transferencia</option>
                  <option value="webpay">Pago con tarjeta (Transbank / Getnet)</option>
                  <option value="efectivo">Efectivo</option>
                  <option value="info_despacho">Información de Despacho</option>
                </>
              ) : (
                <>
                  <option value="orden_compra">Orden de Compra</option>
                  <option value="guia_despacho">Guía de Despacho</option>
                </>
              )}
            </select>
          </div>

          {docTipo !== "info_despacho" && (
            <div className="md:col-span-3">
              <label className="block text-sm font-medium text-gray-700 mb-1">Número</label>
              <input
                className={`${inputClass} text-sm`}
                value={docNumero}
                onChange={(e) => setDocNumero(e.target.value)}
                placeholder={
                  docTipo === "orden_compra" ? "Ej: OC-2026-001" :
                  docTipo === "factura_boleta" ? "Ej: FB-2026-001" :
                  docTipo === "comprobante_pago" ? "Ej: TRX-2026-001" :
                  docTipo === "webpay" ? "Ej: WP-2026-001" :
                  docTipo === "efectivo" ? "Ej: EFE-2026-001" :
                  "Ej: GD-2026-001"
                }
                disabled={subiendoDoc}
              />
            </div>
          )}

          {/* Cliente particular — Factura/Boleta y Efectivo: mismos campos (monto + fecha) */}
          {(docTipo === "factura_boleta" || docTipo === "efectivo") && (
            <>
              {docTipo === "efectivo" && (
                <div className="md:col-span-3">
                  <label className="block text-sm font-medium text-gray-700 mb-1">Factura / Boleta asociada</label>
                  <Select
                    options={opcionesDerivaSelect}
                    styles={{
                      ...customStyles,
                      control: (base, state) => ({
                        ...customStyles.control(base, state),
                        minHeight: "38px",
                        height: "38px",
                      }),
                      valueContainer: (base) => ({
                        ...customStyles.valueContainer(base),
                        padding: "0 8px",
                      }),
                      indicatorsContainer: (base) => ({
                        ...base,
                        height: "38px",
                      }),
                    }}
                    placeholder="Buscar factura/boleta (opcional)"
                    menuPortalTarget={document.body}
                    isSearchable={true}
                    filterOption={filtrarPorTerminos}
                    isClearable={true}
                    isDisabled={subiendoDoc}
                    noOptionsMessage={() => "Sin boletas/facturas disponibles"}
                    value={
                      opcionesDerivaSelect.find((o) => o.value === String(docDerivaDeId)) || null
                    }
                    onChange={(op) => setDocDerivaDeId(op?.value || "")}
                  />
                </div>
              )}
              <div className="md:col-span-2">
                <label className="block text-sm font-medium text-gray-700 mb-1">Monto Neto *</label>
                <input
                  type="text"
                  inputMode="numeric"
                  className={`${inputClass} text-sm`}
                  value={docMonto}
                  onChange={(e) => setDocMonto(formatearCLDesdeString(e.target.value))}
                  placeholder="Ej: 1.250.000"
                  disabled={subiendoDoc}
                />
              </div>
              <div className="md:col-span-2">
                <label className="block text-sm font-medium text-gray-700 mb-1">Fecha *</label>
                <DateFilter
                  className={`${inputClass} text-sm`}
                  value={docFechaOC}
                  onChange={setDocFechaOC}
                  disabled={subiendoDoc}
                />
              </div>
              <div className="md:col-span-2">
                <label className="block text-sm font-medium text-gray-700 mb-1">Monto Bruto</label>
                <input
                  type="text"
                  className={`${inputClass} text-sm bg-gray-100`}
                  value={montoNetoOCFormulario > 0 ? `$${montoBrutoOCFormulario.toLocaleString("es-CL")}` : ""}
                  placeholder="Neto x 1,19"
                  readOnly
                  disabled
                />
              </div>
            </>
          )}

          {/* Cliente particular — Comprobante de Transferencia / Webpay: boleta/factura asociada + monto + fecha (+ URL en Webpay) */}
          {(docTipo === "comprobante_pago" || docTipo === "webpay") && (
            <>
              <div className="md:col-span-3">
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Boleta / Factura asociada {puedePagoSinFactura ? <span className="font-normal text-gray-500">(opcional)</span> : "*"}
                </label>
                <Select
                  options={opcionesDerivaSelect}
                  styles={{
                    ...customStyles,
                    control: (base, state) => ({
                      ...customStyles.control(base, state),
                      minHeight: "38px",
                      height: "38px",
                    }),
                    valueContainer: (base) => ({
                      ...customStyles.valueContainer(base),
                      padding: "0 8px",
                    }),
                    indicatorsContainer: (base) => ({
                      ...base,
                      height: "38px",
                    }),
                  }}
                  placeholder={puedePagoSinFactura ? "Sin boleta/factura todavía" : "Buscar boleta/factura"}
                  menuPortalTarget={document.body}
                  isSearchable={true}
                  filterOption={filtrarPorTerminos}
                  isClearable={true}
                  isDisabled={subiendoDoc}
                  noOptionsMessage={() => "Sin boletas/facturas disponibles"}
                  value={
                    opcionesDerivaSelect.find((o) => o.value === String(docDerivaDeId)) || null
                  }
                  onChange={(op) => setDocDerivaDeId(op?.value || "")}
                />
                {puedePagoSinFactura && !docDerivaDeId && (
                  <p className="text-xs text-gray-500 mt-1">
                    Sin boleta ni factura, el pago queda como anticipo de la cotización y se descuenta de la que se emita después.
                  </p>
                )}
              </div>
              <div className="md:col-span-2">
                <label className="block text-sm font-medium text-gray-700 mb-1">Monto Neto *</label>
                <input
                  type="text"
                  inputMode="numeric"
                  className={`${inputClass} text-sm`}
                  value={docMonto}
                  onChange={(e) => setDocMonto(formatearCLDesdeString(e.target.value))}
                  placeholder="Ej: 1.250.000"
                  disabled={subiendoDoc}
                />
              </div>
              <div className="md:col-span-2">
                <label className="block text-sm font-medium text-gray-700 mb-1">Fecha *</label>
                <DateFilter
                  className={`${inputClass} text-sm`}
                  value={docFechaOC}
                  onChange={setDocFechaOC}
                  disabled={subiendoDoc}
                />
              </div>
              <div className="md:col-span-2">
                <label className="block text-sm font-medium text-gray-700 mb-1">Monto Bruto</label>
                <input
                  type="text"
                  className={`${inputClass} text-sm bg-gray-100`}
                  value={montoNetoOCFormulario > 0 ? `$${montoBrutoOCFormulario.toLocaleString("es-CL")}` : ""}
                  placeholder="Neto x 1,19"
                  readOnly
                  disabled
                />
              </div>
              {docTipo === "webpay" && (
                <div className="md:col-span-12">
                  <label className="block text-sm font-medium text-gray-700 mb-1">Procesador del pago *</label>
                  <div style={{ display: "inline-flex", border: "1px solid #d1d5db", borderRadius: 8, overflow: "hidden" }}>
                    {[
                      { value: "transbank", label: "Transbank (Webpay)" },
                      { value: "getnet", label: "Getnet" },
                    ].map((op) => (
                      <button
                        key={op.value}
                        type="button"
                        onClick={() => setDocProcesador(op.value)}
                        disabled={subiendoDoc}
                        style={{
                          padding: "7px 14px",
                          fontSize: 13,
                          border: "none",
                          cursor: "pointer",
                          fontWeight: docProcesador === op.value ? 700 : 500,
                          background: docProcesador === op.value ? "var(--primary)" : "#fff",
                          color: docProcesador === op.value ? "#fff" : "#374151",
                        }}
                      >
                        {op.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {docTipo === "webpay" && (
                <div className="md:col-span-12">
                  <label className="block text-sm font-medium text-gray-700 mb-1">URL del comprobante (opcional)</label>
                  <input
                    type="url"
                    className={`${inputClass} text-sm`}
                    value={docUrl}
                    onChange={(e) => setDocUrl(e.target.value)}
                    placeholder="https://… (link al voucher del pago)"
                    disabled={subiendoDoc}
                  />
                </div>
              )}
            </>
          )}

          {/* Cliente particular — Información de Despacho: empresa + N° seguimiento (sin archivo) */}
          {docTipo === "info_despacho" && (
            <>
              <div className="md:col-span-3">
                <label className="block text-sm font-medium text-gray-700 mb-1">Empresa *</label>
                <DropdownSelect
                  value={docEmpresa}
                  onChange={(next) => { setDocEmpresa(next); if (sinNumeroSeguimiento(next)) setDocNumSeguimiento(""); }}
                  options={EMPRESAS_DESPACHO_OPCIONES}
                  disabled={subiendoDoc}
                  minWidth={160}
                  style={{ width: "100%" }}
                />
              </div>
              {!sinNumeroSeguimiento(docEmpresa) && (
                <div className="md:col-span-3">
                  <label className="block text-sm font-medium text-gray-700 mb-1">N° Seguimiento</label>
                  <input
                    type="text"
                    className={`${inputClass} text-sm`}
                    value={docNumSeguimiento}
                    onChange={(e) => setDocNumSeguimiento(e.target.value)}
                    placeholder="Código de tracking del courier"
                    disabled={subiendoDoc}
                  />
                </div>
              )}
              {docEmpresa === "Despacho interno" && (
                <div className="md:col-span-3 flex items-end">
                  <p className="text-xs text-gray-500">
                    Se generará automáticamente un N° de seguimiento interno (AMSO…) al guardar.
                  </p>
                </div>
              )}
              {docEmpresa === "Entrega inmediata" && (
                <div className="md:col-span-3 flex items-end">
                  <p className="text-xs text-gray-500">Entrega en el momento: queda sin N° de seguimiento.</p>
                </div>
              )}
              <div className="md:col-span-3">
                <label className="block text-sm font-medium text-gray-700 mb-1">Factura / Boleta asociada</label>
                <Select
                  options={opcionesDerivaSelect}
                  styles={{
                    ...customStyles,
                    control: (base, state) => ({
                      ...customStyles.control(base, state),
                      minHeight: "38px",
                      height: "38px",
                    }),
                    valueContainer: (base) => ({
                      ...customStyles.valueContainer(base),
                      padding: "0 8px",
                    }),
                    indicatorsContainer: (base) => ({
                      ...base,
                      height: "38px",
                    }),
                  }}
                  placeholder="Asociar despacho a factura (opcional)"
                  menuPortalTarget={document.body}
                  isSearchable={true}
                  filterOption={filtrarPorTerminos}
                  isClearable={true}
                  isDisabled={subiendoDoc}
                  noOptionsMessage={() => "Sin boletas/facturas disponibles"}
                  value={
                    opcionesDerivaSelect.find((o) => o.value === String(docDerivaDeId)) || null
                  }
                  onChange={(op) => setDocDerivaDeId(op?.value || "")}
                />
              </div>
            </>
          )}

          {docTipo === "orden_compra" && (
            <>
              <div className="md:col-span-2">
                <label className="block text-sm font-medium text-gray-700 mb-1">Monto Neto OC *</label>
                <input
                  type="text"
                  inputMode="numeric"
                  className={`${inputClass} text-sm`}
                  value={docMonto}
                  onChange={(e) => setDocMonto(formatearCLDesdeString(e.target.value))}
                  placeholder="Ej: 1.250.000"
                  disabled={subiendoDoc}
                />
              </div>
              <div className="md:col-span-2">
                <label className="block text-sm font-medium text-gray-700 mb-1">Fecha OC *</label>
                <DateFilter
                  className={`${inputClass} text-sm`}
                  value={docFechaOC}
                  onChange={setDocFechaOC}
                  disabled={subiendoDoc}
                />
              </div>
              <div className="md:col-span-2">
                <label className="block text-sm font-medium text-gray-700 mb-1">Monto Bruto OC</label>
                <input
                  type="text"
                  className={`${inputClass} text-sm bg-gray-100`}
                  value={montoNetoOCFormulario > 0 ? `$${montoBrutoOCFormulario.toLocaleString("es-CL")}` : ""}
                  placeholder="Neto x 1,19"
                  readOnly
                  disabled
                />
              </div>
            </>
          )}

          {docTipo === "guia_despacho" && (
            <>
              <div className="md:col-span-3">
                <label className="block text-sm font-medium text-gray-700 mb-1">Deriva de *</label>
                <Select
                  options={opcionesDerivaSelect}
                  styles={{
                    ...customStyles,
                    control: (base, state) => ({
                      ...customStyles.control(base, state),
                      minHeight: "38px",
                      height: "38px",
                    }),
                    valueContainer: (base) => ({
                      ...customStyles.valueContainer(base),
                      padding: "0 8px",
                    }),
                    indicatorsContainer: (base) => ({
                      ...base,
                      height: "38px",
                    }),
                  }}
                  placeholder="Buscar OC"
                  menuPortalTarget={document.body}
                  isSearchable={true}
                  filterOption={filtrarPorTerminos}
                  isClearable={true}
                  isDisabled={subiendoDoc}
                  noOptionsMessage={() => "Sin documentos disponibles"}
                  value={
                    opcionesDerivaSelect.find((o) => o.value === String(docDerivaDeId)) || null
                  }
                  onChange={(op) => setDocDerivaDeId(op?.value || "")}
                />
              </div>
              <div className="md:col-span-3">
                <label className="block text-sm font-medium text-gray-700 mb-1">Fecha *</label>
                <DateFilter
                  className={`${inputClass} text-sm`}
                  value={docFechaOC}
                  onChange={setDocFechaOC}
                  disabled={subiendoDoc}
                />
              </div>
            </>
          )}
        </div>

        {/* Línea 2 (sólo guía): Monto + Empresa + N° Seguimiento */}
        {docTipo === "guia_despacho" && (
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4 mt-4">
            <div className="md:col-span-3">
              <label className="block text-sm font-medium text-gray-700 mb-1">Monto Neto Guía *</label>
              <input
                type="text"
                inputMode="numeric"
                className={`${inputClass} text-sm`}
                value={docMonto}
                onChange={(e) => setDocMonto(formatearCLDesdeString(e.target.value))}
                placeholder="Ej: 1.250.000"
                disabled={subiendoDoc}
              />
            </div>
            <div className="md:col-span-3">
              <label className="block text-sm font-medium text-gray-700 mb-1">Empresa *</label>
              <DropdownSelect
                value={docEmpresa}
                onChange={(next) => { setDocEmpresa(next); if (sinNumeroSeguimiento(next)) setDocNumSeguimiento(""); }}
                options={EMPRESAS_DESPACHO_OPCIONES}
                disabled={subiendoDoc}
                minWidth={160}
                style={{ width: "100%" }}
              />
            </div>
            {!sinNumeroSeguimiento(docEmpresa) && (
              <div className="md:col-span-6">
                <label className="block text-sm font-medium text-gray-700 mb-1">N° Seguimiento</label>
                <input
                  type="text"
                  className={`${inputClass} text-sm`}
                  value={docNumSeguimiento}
                  onChange={(e) => setDocNumSeguimiento(e.target.value)}
                  placeholder="Código de tracking del courier"
                  disabled={subiendoDoc}
                />
              </div>
            )}
          </div>
        )}

        {/* (2026-11-26) Observación interna al cargar la OC, la guía o la factura: sale en la columna «Observación» de Trazabilidad. */}
        {TIPOS_CON_OBSERVACION.includes(docTipo) && (
          <div className="mt-4">
            <CampoObservacionInterna
              valor={docObservacion}
              onChange={setDocObservacion}
              disabled={subiendoDoc}
              nombreDocumento={docTipo === "orden_compra" ? "la orden de compra" : docTipo === "guia_despacho" ? "la guía" : "la factura"}
            />
          </div>
        )}

        {/* Línea 3: PDF + Botón agregar */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 mt-4 items-end">
          <div className="md:col-span-9">
            <label className="block text-sm font-medium text-gray-700 mb-1">
              {docTipo === "info_despacho" ? "Documento (opcional)" : "PDF *"}
            </label>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/pdf,.pdf"
              style={{ display: "none" }}
              onChange={(e) => setDocFile(e.target.files?.[0] || null)}
              disabled={subiendoDoc}
            />
            <div className="flex items-center gap-2">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => fileInputRef.current?.click()}
                disabled={subiendoDoc}
              >
                {docTipo === "info_despacho" ? "Adjuntar documento" : "Seleccionar PDF"}
              </button>
              <span className="text-sm text-gray-500 truncate">
                {docFile ? docFile.name : "Sin archivo"}
              </span>
            </div>
          </div>
          <div className="md:col-span-3 flex md:justify-end">
            <button
              type="button"
              onClick={subirDocumento}
              disabled={subiendoDoc}
              className="btn btn-primary"
            >
              {subiendoDoc ? "Subiendo…" : "Agregar documento"}
            </button>
          </div>
        </div>

        <div className="mt-6 overflow-x-auto">
          <table className="min-w-full divide-y divide-gray-200">
            <thead className="bg-gray-50">
              <tr>
                <th className="px-3 py-2 text-left text-xs font-semibold text-gray-600">Tipo</th>
                <th className="px-3 py-2 text-left text-xs font-semibold text-gray-600">Número</th>
                <th className="px-3 py-2 text-left text-xs font-semibold text-gray-600">Monto Neto</th>
                <th className="px-3 py-2 text-left text-xs font-semibold text-gray-600">Monto Bruto</th>
                <th className="px-3 py-2 text-left text-xs font-semibold text-gray-600">Deriva de</th>
                <th className="px-3 py-2 text-left text-xs font-semibold text-gray-600">Archivo</th>
                <th className="px-3 py-2 text-left text-xs font-semibold text-gray-600">Fecha</th>
                <th className="px-3 py-2 text-left text-xs font-semibold text-gray-600">Acción</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200 bg-white">
              {documentos.map((doc) => {
                const docOrigen = documentos.find((x) => x.id === doc.deriva_de_id);
                const editando = docEditando?.id === doc.id;
                return (
                  <tr key={doc.id}>
                    <td className="px-3 py-2 text-sm">{etiquetaDocumento(doc)}</td>
                    <td className="px-3 py-2 text-sm">
                      {editando ? (
                        <input
                          type="text"
                          className="input text-sm"
                          style={{ width: 100 }}
                          value={docEditNumero}
                          onChange={(e) => setDocEditNumero(e.target.value)}
                        />
                      ) : (
                        <>
                          {doc.numero || "-"}
                          {/* (2026-10-07) Imprimir en hoja carta los documentos que están en Bsale. */}
                          {["guia_despacho", "factura", "factura_boleta", "nota_credito", "nota_debito"].includes(doc.tipo) && (
                            <>
                              <BotonImprimirTermica urlPdf={doc.bsale_url || estadosBsale?.[doc.id]?.url} compacto style={{ marginLeft: 4, verticalAlign: "middle" }} />
                              <BotonImprimirCarta bsaleId={doc.bsale_id || estadosBsale?.[doc.id]?.bsale_id} compacto style={{ marginLeft: 2, verticalAlign: "middle" }} />
                            </>
                          )}
                          {/* (2026-10-16) Anular la guía en Bsale (simular y anular en una ventana). */}
                          {doc.tipo === "guia_despacho" && puedeAnularGuia && (doc.bsale_id || estadosBsale?.[doc.id]?.bsale_id) && estadosBsale?.[doc.id]?.estado !== "anulado" && (
                            <button
                              type="button"
                              className="btn btn-ghost boton-anular-guia"
                              onClick={() => setAnularGuia({ bsaleId: doc.bsale_id || estadosBsale?.[doc.id]?.bsale_id, documentoId: doc.id })}
                              title="Anular la guía en Bsale"
                              aria-label="Anular la guía en Bsale"
                              style={{ marginLeft: 2, padding: 4, verticalAlign: "middle", color: "#b91c1c" }}
                            >
                              <Ban size={14} />
                            </button>
                          )}
                          <EstadoBsaleBadge estado={estadosBsale?.[doc.id]} style={{ display: "block", width: "fit-content", marginTop: 2 }} />
                        </>
                      )}
                    </td>
                    <td className="px-3 py-2 text-sm">
                      {editando && (doc.tipo === "orden_compra" || doc.tipo === "factura_boleta" || doc.tipo === "efectivo") ? (
                        <input
                          type="number"
                          className="input text-sm"
                          style={{ width: 110 }}
                          value={docEditMonto}
                          onChange={(e) => setDocEditMonto(e.target.value)}
                        />
                      ) : doc.monto !== null && doc.monto !== undefined
                        ? `$${Number(doc.monto).toLocaleString("es-CL")}`
                        : "-"}
                    </td>
                    <td className="px-3 py-2 text-sm">
                      {doc.monto !== null && doc.monto !== undefined
                        ? `$${calcularBrutoDesdeNeto(editando && (doc.tipo === "orden_compra" || doc.tipo === "factura_boleta" || doc.tipo === "efectivo") ? Number(docEditMonto || 0) : doc.monto).toLocaleString("es-CL")}`
                        : "-"}
                    </td>
                    <td className="px-3 py-2 text-sm">
                      {docOrigen
                        ? `${etiquetaDocumento(docOrigen)}${docOrigen.numero ? ` - ${docOrigen.numero}` : ""}`
                        : "-"}
                    </td>
                    <td className="px-3 py-2 text-sm">
                      {editando && puedeEditarDocAvanzado ? (
                        <div className="flex flex-col gap-1">
                          <input
                            type="text"
                            className="input text-sm"
                            style={{ minWidth: 170 }}
                            value={docEditFileName}
                            onChange={(e) => setDocEditFileName(e.target.value)}
                            placeholder="Nombre del documento"
                          />
                          {doc.tipo === "guia_despacho" && (
                            <input
                              type="text"
                              className="input text-sm"
                              style={{ minWidth: 170 }}
                              value={docEditTracking}
                              onChange={(e) => setDocEditTracking(e.target.value)}
                              placeholder="N° de tracking"
                            />
                          )}
                        </div>
                      ) : (
                        <>
                          <div>{doc.file_name || "-"}</div>
                          {(doc.tipo === "guia_despacho" || doc.tipo === "info_despacho") && (doc.empresa_despacho || doc.n_seguimiento) && (
                            <div className="text-xs text-gray-500 mt-1">
                              {doc.empresa_despacho || ""}
                              {doc.empresa_despacho && doc.n_seguimiento ? " · " : ""}
                              {doc.n_seguimiento ? `Tracking: ${doc.n_seguimiento}` : ""}
                            </div>
                          )}
                          {/* (2026-10-07) Guía sin N° de seguimiento: se agrega cuando se tenga. */}
                          {doc.tipo === "guia_despacho" && !doc.n_seguimiento && !sinNumeroSeguimiento(doc.empresa_despacho) && (puedeBsale || puedeEditarDocAvanzado) && (
                            seguimientoEdit?.id === doc.id ? (
                              <div className="agregar-seguimiento" style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center", marginTop: 6 }}>
                                {/* (2026-10-09) Empresa siempre editable, sin opción falsa; con Despacho interno o Entrega inmediata no hay N°. */}
                                <DropdownSelect
                                  value={seguimientoEdit.empresa}
                                  onChange={(v) => setSeguimientoEdit((x) => ({ ...x, empresa: v, numero: sinNumeroSeguimiento(v) ? "" : x.numero }))}
                                  options={EMPRESAS_DESPACHO_OPCIONES}
                                  placeholder="Empresa"
                                  minWidth={150}
                                  style={{ minWidth: 150, fontSize: 12.5 }}
                                  disabled={guardandoSeguimiento}
                                />
                                {!sinNumeroSeguimiento(seguimientoEdit.empresa) && (
                                  <input
                                    type="text"
                                    className="input text-sm"
                                    style={{ minWidth: 150, flex: "1 1 150px" }}
                                    value={seguimientoEdit.numero}
                                    onChange={(e) => setSeguimientoEdit((x) => ({ ...x, numero: e.target.value.slice(0, 80) }))}
                                    placeholder="N° de seguimiento"
                                    disabled={guardandoSeguimiento}
                                  />
                                )}
                                <button
                                  type="button"
                                  className="btn btn-primary btn-sm"
                                  disabled={guardandoSeguimiento || (sinNumeroSeguimiento(seguimientoEdit.empresa) ? !seguimientoEdit.empresa : !seguimientoEdit.numero.trim())}
                                  onClick={async () => {
                                    setGuardandoSeguimiento(true);
                                    try {
                                      const sinNumero = sinNumeroSeguimiento(seguimientoEdit.empresa);
                                      await api.put(`/licitaciones/documentos/${doc.id}`, {
                                        n_seguimiento: sinNumero ? null : seguimientoEdit.numero.trim(),
                                        ...(seguimientoEdit.empresa ? { empresa_despacho: seguimientoEdit.empresa } : {}),
                                      });
                                      setSeguimientoEdit(null);
                                      setToast({ type: "success", message: "N° de seguimiento guardado." });
                                      await cargarDocumentosLicitacion();
                                    } catch (e) {
                                      setToast({ type: "error", message: e?.message || "No se pudo guardar el N° de seguimiento." });
                                    } finally {
                                      setGuardandoSeguimiento(false);
                                    }
                                  }}
                                >
                                  {guardandoSeguimiento ? "Guardando…" : "Guardar"}
                                </button>
                                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSeguimientoEdit(null)} disabled={guardandoSeguimiento}>Cancelar</button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                style={{ marginTop: 6, fontSize: 11.5, height: "auto", minHeight: 26, padding: "3px 8px" }}
                                onClick={() => setSeguimientoEdit({ id: doc.id, numero: "", empresa: doc.empresa_despacho || "" })}
                                title="Esta guía todavía no tiene N° de seguimiento del transporte"
                              >
                                + N° de seguimiento
                              </button>
                            )
                          )}
                        </>
                      )}
                    </td>
                    <td className="px-3 py-2 text-sm">
                      {editando && ["orden_compra", "factura_boleta", "comprobante_pago", "efectivo"].includes(doc.tipo) ? (
                        <DateFilter
                          className="input text-sm"
                          value={docEditFechaOC}
                          onChange={setDocEditFechaOC}
                        />
                      ) : ["orden_compra", "guia_despacho", "factura_boleta", "comprobante_pago", "efectivo"].includes(doc.tipo) && doc.fecha_oc
                        ? formatearFechaCorta(doc.fecha_oc)
                        : doc.created_at
                        ? new Date(doc.created_at).toLocaleString("es-CL")
                        : "-"}
                    </td>
                    <td className="px-3 py-2 text-sm">
                      <div className="flex gap-2">
                        {editando ? (
                          <>
                            <button
                              type="button"
                              onClick={guardarEdicionDocumento}
                              disabled={guardandoDocEdit}
                              className="btn btn-primary btn-sm"
                            >
                              {guardandoDocEdit ? "…" : "Guardar"}
                            </button>
                            <button
                              type="button"
                              onClick={cancelarEdicionDocumento}
                              disabled={guardandoDocEdit}
                              className="btn btn-secondary btn-sm"
                            >
                              Cancelar
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => iniciarEdicionDocumento(doc)}
                              className="btn btn-secondary btn-sm"
                            >
                              Editar
                            </button>
                            <button
                              type="button"
                              onClick={() => abrirDocumento(doc)}
                              className="btn btn-secondary btn-sm"
                            >
                              Ver
                            </button>
                            <button
                              type="button"
                              onClick={() => solicitarEliminarDocumento(doc)}
                              className="btn btn-danger btn-sm"
                            >
                              Eliminar
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}

              {documentos.length === 0 && (
                <tr>
                  <td colSpan="8" className="px-3 py-4 text-sm text-gray-500 text-center">
                    No hay documentos cargados para esta licitación.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        </div>
      </div>

      {/* BOTONES */}
      <div className="btn-row" style={{marginTop: "1.5rem"}}>
        <button
          onClick={agregarItem}
          className="btn btn-secondary"
          type="button"
          disabled={!esEditable || guardando || generandoPDF}
        >
          + Agregar Ítem
        </button>

        {/* Guardar permitido siempre (para guardar cambio de estado) */}
        <button
          onClick={guardarCambios}
          className="btn btn-primary"
          type="button"
          disabled={guardando || generandoPDF}
        >
          {guardando ? "Guardando…" : "Guardar Cambios"}
        </button>

        {avisoCliente && (
          <button
            onClick={() => setAvisarAbierto(true)}
            className="btn btn-secondary btn-avisar-cliente"
            type="button"
            disabled={guardando}
            title={`Avisarle al cliente por correo y en su portal que esta cotización cambió (pedido N° ${avisoCliente.pedido}). Guardar no le avisa.`}
          >
            <Mail size={15} strokeWidth={2.2} aria-hidden="true" />
            Avisar al cliente
          </button>
        )}

        {estado !== "Pendiente Aprobación" && estado !== "Pendiente Aprobación Peso" && (
          <button
            onClick={() => exportarPDF("carta")}
            className="btn btn-secondary"
            type="button"
            disabled={guardando || generandoPDF}
            title={
              productosSinFicha.length && esAdmin
                ? `${resumenSinFicha(productosSinFicha, 6)}. Como administrador puedes generar el PDF igual; el resto del equipo no hasta completarlas en Productos → Editar.`
                : productosSinFicha.length
                ? `No se puede generar todavía: ${resumenSinFicha(productosSinFicha, 6)}. Completa las fichas en Productos → Editar.`
                : "PDF de la cotización en tamaño carta"
            }
            // (2026-11-03) En rojo mientras falte alguna ficha técnica: el clic explica cuáles.
            // (2026-11-04) Para el administrador va en ámbar: no lo bloquea, solo le avisa.
            style={
              productosSinFicha.length && esAdmin
                ? { borderColor: "#fcd34d", color: "#b45309", background: "#fffbeb" }
                : productosSinFicha.length
                ? { borderColor: "#fca5a5", color: "#b91c1c", background: "#fef2f2" }
                : undefined
            }
          >
            {generandoPDF ? "Generando…" : "PDF Carta"}
          </button>
        )}
        {estado !== "Pendiente Aprobación" && estado !== "Pendiente Aprobación Peso" && (
          <button
            onClick={() => exportarPDF("termica")}
            className="btn btn-secondary"
            type="button"
            disabled={guardando || generandoPDF}
            title="Vista de la cotización para impresora térmica (rollo de 80 mm)"
          >
            Impresora térmica
          </button>
        )}

        {esAdmin && (
          <button
            type="button"
            onClick={() => setConfirmEliminarOpen(true)}
            className="btn btn-danger"
            disabled={guardando || generandoPDF || eliminando}
          >
            Eliminar
          </button>
        )}
      </div>

      <ConfirmModal
        open={confirmDuplicarOpen}
        title="Duplicar licitación"
        message="Se abrirá una nueva licitación en creación con los mismos datos e ítems de esta licitación. El ID de licitación quedará vacío para que ingreses uno nuevo. ¿Deseas continuar?"
        confirmText="Duplicar"
        confirmTone="primary"
        onCancel={() => setConfirmDuplicarOpen(false)}
        onConfirm={() => {
          setConfirmDuplicarOpen(false);
          duplicarLicitacion();
        }}
      />

      {historialOpen && (
        <ModalHistorialCotizacion
          cargando={cargandoHistorial}
          data={historialData}
          codigo={idLicitacionInput || String(id)}
          entidad={nombreEntidad}
          licitacionId={id}
          onClose={() => setHistorialOpen(false)}
        />
      )}

      <ConfirmModal
        open={confirmEliminarDocOpen}
        title="Eliminar documento"
        message={`Vas a eliminar ${
          DOC_TIPOS[docAEliminar?.tipo] || "documento"
        }${docAEliminar?.numero ? ` (${docAEliminar.numero})` : ""}${
          docAEliminar?.file_name ? ` - ${docAEliminar.file_name}` : ""
        }. Esta acción no se puede deshacer.${avisoEliminarFacturaConNotas(notasDeFactura(documentos, docAEliminar))}`}
        onCancel={() => {
          setConfirmEliminarDocOpen(false);
          setDocAEliminar(null);
        }}
        onConfirm={confirmarEliminarDocumento}
      />

      <ConfirmModal
        open={!!adjudicarPrompt && adjudicarPrompt.stage === "check"}
        title="Confirmar adjudicación"
        message={
          adjudicarPrompt
            ? `La cotización pasará a "Adjudicada". El Monto Total es $${adjudicarPrompt.total.toLocaleString("es-CL")}. ¿El monto adjudicado es igual a este total?`
            : ""
        }
        confirmText="Sí, es igual"
        cancelText="No, es distinto"
        confirmTone="primary"
        onConfirm={() => {
          const r = adjudicarPrompt?.resolve;
          setAdjudicarPrompt(null);
          r && r("igual");
        }}
        onCancel={() => {
          // Pasar a la segunda pregunta
          const total = adjudicarPrompt?.total || 0;
          const prevResolve = adjudicarPrompt?.resolve;
          setAdjudicarPrompt({
            stage: "modificar",
            total,
            resolve: prevResolve,
          });
        }}
      />

      <ConfirmModal
        open={!!adjudicarPrompt && adjudicarPrompt.stage === "modificar"}
        title="Monto distinto"
        message={
          adjudicarPrompt
            ? `El monto adjudicado es distinto al total de la cotización ($${adjudicarPrompt.total.toLocaleString("es-CL")}). ¿Desea modificar la cotización (cantidad, items, etc.) antes de adjudicar?`
            : ""
        }
        confirmText="Sí, modificar"
        cancelText="Abortar"
        confirmTone="primary"
        onConfirm={() => {
          const r = adjudicarPrompt?.resolve;
          setAdjudicarPrompt(null);
          r && r("modificar");
        }}
        onCancel={() => {
          const r = adjudicarPrompt?.resolve;
          setAdjudicarPrompt(null);
          r && r("abortar");
        }}
      />

      <ConfirmModal
        open={confirmEliminarOpen}
        title="Eliminar licitación"
        message="¿Seguro que deseas eliminar esta licitación? Esta acción no se puede deshacer."
        onCancel={() => setConfirmEliminarOpen(false)}
        onConfirm={eliminarLicitacion}
      />

      {mostrarPortalModal && (
        <CompartirPortalModal
          rut={rutEntidad}
          idLicitacion={idLicitacionInput}
          onClose={() => setMostrarPortalModal(false)}
          onToast={setToast}
        />
      )}

      {avisarAbierto && avisoCliente && (
        <AvisarClienteModal
          idCotizacion={id}
          aviso={avisoCliente}
          sinGuardar={isDirty}
          onCerrar={() => setAvisarAbierto(false)}
          onToast={setToast}
        />
      )}

      {modalMotivoPerdidaOpen && (
        <ModalMotivoPerdida
          motivoActual={motivoPerdida}
          otroActual={motivoPerdidaOtro}
          onCancel={() => setModalMotivoPerdidaOpen(false)}
          onConfirm={(nuevoMotivo, nuevoOtro) => {
            setMotivoPerdida(nuevoMotivo);
            setMotivoPerdidaOtro(nuevoMotivo === "Otro" ? nuevoOtro : "");
            // Si veníamos del select (estado !== "Perdida"), aplicamos el cambio ahora.
            if (estado !== "Perdida") setEstado("Perdida");
            setModalMotivoPerdidaOpen(false);
          }}
        />
      )}

      {modalMotivoDescarteOpen && (
        <ModalMotivoDescarte
          motivoActual={motivoDescarte}
          comentarioActual={comentarioDescarte}
          onCancel={() => setModalMotivoDescarteOpen(false)}
          onConfirm={(nuevoMotivo, nuevoComentario) => {
            setMotivoDescarte(nuevoMotivo);
            setComentarioDescarte(nuevoComentario);
            if (estado !== "Descartada") setEstado("Descartada");
            setModalMotivoDescarteOpen(false);
          }}
        />
      )}
    </div>
  );
}

/* ============================================================
   Modal: motivo de pérdida (selección única + texto si "Otro")
============================================================ */
function ModalMotivoPerdida({ motivoActual, otroActual, onCancel, onConfirm }) {
  const [seleccion, setSeleccion] = useState(motivoActual || "");
  const [otro, setOtro] = useState(otroActual || "");

  const opciones = [
    "Precio",
    "Especificación técnica",
    "Documentación",
    "Plazo de entrega",
    "Otro",
  ];

  function confirmar() {
    if (!seleccion) return;
    if (seleccion === "Otro" && !otro.trim()) return;
    onConfirm(seleccion, otro.trim());
  }

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(15,23,42,0.45)",
        zIndex: 9999,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 16,
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div
        style={{
          background: "var(--surface, #fff)",
          borderRadius: 10,
          padding: "20px 22px",
          width: "min(420px, 100%)",
          boxShadow: "0 20px 50px rgba(0,0,0,0.25)",
        }}
      >
        <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>Motivo de pérdida</h3>
        <p style={{ fontSize: 12, color: "var(--text-muted, #64748b)", margin: "6px 0 14px" }}>
          Selecciona la razón por la que la cotización se perdió.
        </p>

        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {opciones.map((op) => (
            <label
              key={op}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                fontSize: 14,
                cursor: "pointer",
              }}
            >
              <input
                type="radio"
                name="motivo_perdida"
                value={op}
                checked={seleccion === op}
                onChange={() => setSeleccion(op)}
              />
              {op}
            </label>
          ))}
        </div>

        {seleccion === "Otro" && (
          <div style={{ marginTop: 12 }}>
            <label style={{ fontSize: 12, color: "var(--text-muted, #64748b)" }}>
              Especificar
            </label>
            <input
              type="text"
              value={otro}
              onChange={(e) => setOtro(e.target.value)}
              style={{
                width: "100%",
                padding: "8px 10px",
                borderRadius: 6,
                border: "1px solid var(--border, #e2e8f0)",
                marginTop: 4,
                fontSize: 14,
              }}
              autoFocus
            />
          </div>
        )}

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 18 }}>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onCancel}>
            Cancelar
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={!seleccion || (seleccion === "Otro" && !otro.trim())}
            onClick={confirmar}
          >
            Confirmar
          </button>
        </div>
      </div>
    </div>
  );
}

/* ============================================================
   Modal: motivo de descarte (Presupuesto / Quiebre stock) + comentario obligatorio
============================================================ */
function ModalMotivoDescarte({ motivoActual, comentarioActual, onCancel, onConfirm }) {
  const [seleccion, setSeleccion] = useState(motivoActual || "");
  const [comentario, setComentario] = useState(comentarioActual || "");

  const opciones = ["Presupuesto", "Quiebre stock", "Otro Motivo"];
  const valido = Boolean(seleccion) && comentario.trim().length > 0;

  function confirmar() {
    if (!valido) return;
    onConfirm(seleccion, comentario.trim());
  }

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(15,23,42,0.45)",
        zIndex: 9999,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 16,
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div
        style={{
          background: "var(--surface, #fff)",
          borderRadius: 10,
          padding: "20px 22px",
          width: "min(440px, 100%)",
          boxShadow: "0 20px 50px rgba(0,0,0,0.25)",
        }}
      >
        <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>Motivo de descarte</h3>
        <p style={{ fontSize: 12, color: "var(--text-muted, #64748b)", margin: "6px 0 14px" }}>
          Selecciona el motivo y agrega un comentario (obligatorio).
        </p>

        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {opciones.map((op) => (
            <label
              key={op}
              style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 14, cursor: "pointer" }}
            >
              <input
                type="radio"
                name="motivo_descarte"
                value={op}
                checked={seleccion === op}
                onChange={() => setSeleccion(op)}
              />
              {op}
            </label>
          ))}
        </div>

        <div style={{ marginTop: 14 }}>
          <label style={{ fontSize: 12, color: "var(--text-muted, #64748b)" }}>
            Comentario <span style={{ color: "#dc2626" }}>*</span>
          </label>
          <textarea
            value={comentario}
            onChange={(e) => setComentario(e.target.value)}
            rows={3}
            placeholder="Detalle del descarte…"
            style={{
              width: "100%",
              padding: "8px 10px",
              borderRadius: 6,
              border: "1px solid var(--border, #e2e8f0)",
              marginTop: 4,
              fontSize: 14,
              resize: "vertical",
              fontFamily: "inherit",
            }}
            autoFocus
          />
        </div>

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 18 }}>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onCancel}>
            Cancelar
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={!valido}
            onClick={confirmar}
          >
            Confirmar
          </button>
        </div>
      </div>
    </div>
  );
}

function CompartirPortalModal({ rut, idLicitacion, onClose, onToast }) {
  const portalBase = (import.meta.env.VITE_PORTAL_URL || window.location.origin).replace(/\/$/, "");
  const url = `${portalBase}/portal`;

  async function copiar(valor, etiqueta) {
    try {
      await navigator.clipboard.writeText(valor);
      onToast?.({ type: "success", message: `${etiqueta} copiado.` });
    } catch {
      onToast?.({ type: "error", message: "No se pudo copiar." });
    }
  }

  const filas = [
    { label: "URL del portal", valor: url, monospace: true },
    { label: "RUT", valor: rut, monospace: true },
    { label: "N° de cotización", valor: idLicitacion, monospace: true },
  ];

  return (
    <div
      onClick={onClose}
      style={{
        position: "fixed", inset: 0, zIndex: 1000,
        background: "rgba(15,23,42,.45)",
        display: "flex", alignItems: "center", justifyContent: "center",
        padding: 16,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: "var(--surface, #fff)", borderRadius: 12,
          width: "100%", maxWidth: 520,
          boxShadow: "0 24px 64px rgba(15,23,42,.18)",
          border: "1px solid var(--border, #e2e8f0)",
          overflow: "hidden",
        }}
      >
        <div style={{
          padding: "16px 20px",
          borderBottom: "1px solid var(--border, #e2e8f0)",
          display: "flex", justifyContent: "space-between", alignItems: "center",
        }}>
          <div>
            <div style={{ fontSize: 16, fontWeight: 700, color: "var(--text)" }}>Compartir portal del cliente</div>
            <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 2 }}>
              Copia cada dato y pégalo en el correo al cliente.
            </div>
          </div>
          <button
            onClick={onClose}
            style={{ background: "none", border: "none", cursor: "pointer", fontSize: 22, lineHeight: 1, color: "var(--text-muted)" }}
          >
            ×
          </button>
        </div>

        <div style={{ padding: "16px 20px", display: "flex", flexDirection: "column", gap: 12 }}>
          {filas.map((f) => (
            <div key={f.label}>
              <div style={{ fontSize: 11, fontWeight: 600, color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: ".06em", marginBottom: 4 }}>
                {f.label}
              </div>
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <input
                  type="text"
                  readOnly
                  value={f.valor || ""}
                  onFocus={(e) => e.target.select()}
                  style={{
                    flex: 1, padding: "8px 12px",
                    border: "1px solid var(--border, #cbd5e1)", borderRadius: 8,
                    fontSize: 13, background: "var(--bg, #f8fafc)",
                    fontFamily: f.monospace ? "ui-monospace, monospace" : undefined,
                    color: "var(--text)",
                  }}
                />
                <button
                  type="button"
                  onClick={() => copiar(f.valor, f.label)}
                  className="btn btn-secondary"
                  style={{ whiteSpace: "nowrap" }}
                >
                  Copiar
                </button>
              </div>
            </div>
          ))}
        </div>

        <div style={{
          padding: "12px 20px 16px",
          borderTop: "1px solid var(--border, #e2e8f0)",
          display: "flex", justifyContent: "space-between", gap: 10, alignItems: "center",
        }}>
          <button
            type="button"
            onClick={() => {
              const texto = [
                "Portal de seguimiento Amsodent",
                `URL: ${url}`,
                `RUT: ${rut}`,
                `N° de cotización: ${idLicitacion}`,
              ].join("\n");
              copiar(texto, "Bloque completo");
            }}
            className="btn btn-secondary"
          >
            Copiar todo (para correo)
          </button>
          <button type="button" onClick={onClose} className="btn btn-primary">
            Listo
          </button>
        </div>
      </div>
    </div>
  );
}

/* ============================================================
   (Punto 1 — 2026-09-10) Timeline de la cotización
   Línea de tiempo vertical con todos los hitos que el sistema tiene
   registrados para esta cotización (endpoint /licitaciones/:id/historial).
============================================================ */
const HISTORIAL_ESTILOS = {
  creacion:     { color: "#6366f1", icono: "✦", label: "Creación" },
  adjudicacion: { color: "#16a34a", icono: "★", label: "Adjudicación" },
  documento:    { color: "#0ea5e9", icono: "▤", label: "Documento" },
  despacho:     { color: "#c2570c", icono: "⛟", label: "Despacho" },
  pago:         { color: "#15803d", icono: "$", label: "Pago" },
  cobranza:     { color: "#b45309", icono: "☎", label: "Cobranza" },
  actividad:    { color: "#7c3aed", icono: "✎", label: "Actividad" },
  cierre:       { color: "#dc2626", icono: "■", label: "Cierre" },
};

/* (2026-10-27, pedido de Ariel) Pestaña «Acciones», solo para administradores
   (el servidor manda `acciones` únicamente a ellos): quién hizo qué y cuándo.
   Ver backend/src/licitaciones/licitaciones-acciones.ts. */
const ACCION_ESTILOS = {
  aprobacion: { color: "#15803d", label: "Aprobación" },
  reversion:  { color: "#b91c1c", label: "Deshizo la aprobación" },
  estado:     { color: "#7c3aed", label: "Estado" },
  motivo:     { color: "#7c3aed", label: "Motivo" },
  producto:   { color: "#0f766e", label: "Producto" },
  edicion:    { color: "#0369a1", label: "Edición" },
  documento:  { color: "#c2570c", label: "Documento" },
  creacion:   { color: "#4f46e5", label: "Creación" },
  items:      { color: "#0e7490", label: "Ítems" },
  guardado:   { color: "#475569", label: "Guardado" },
  otro:       { color: "#475569", label: "Otro" },
};
const fmtFechaHoraChile = (iso) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return { fecha: "—", hora: "" };
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false })
      .formatToParts(d)
      .map((x) => [x.type, x.value]),
  );
  return { fecha: `${p.day}-${p.month}-${p.year}`, hora: `${p.hour}:${p.minute}:${p.second}` };
};

function ListaAccionesCotizacion({ acciones, resumen }) {
  const hayAccesos = acciones.some((a) => a.origen === "acceso");
  const alerta = resumen?.tono === "alerta";
  return (
    <div>
      {/* Resumen en palabras y con datos: estado actual, por qué, quién y qué
          falta (lo arma el servidor, explicarAcciones). */}
      {resumen?.puntos?.length > 0 && (
        <div
          style={{
            fontSize: 13, lineHeight: 1.5, borderRadius: 10, padding: "10px 12px", marginBottom: 12,
            color: alerta ? "#7c2d12" : "var(--text)",
            background: alerta ? "#fff7ed" : "var(--bg-subtle, #f8fafc)",
            border: `1px solid ${alerta ? "#fdba74" : "var(--border, #e2e8f0)"}`,
          }}
        >
          <div style={{ fontWeight: 700, marginBottom: 4 }}>{resumen.puntos[0]}</div>
          {resumen.puntos.length > 1 && (
            <ul style={{ margin: 0, paddingLeft: 18, display: "grid", gap: 4 }}>
              {resumen.puntos.slice(1).map((p, i) => (
                <li key={i} style={{ overflowWrap: "anywhere" }}>{p}</li>
              ))}
            </ul>
          )}
        </div>
      )}
      {acciones.length > 0 && (
        <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: ".04em", textTransform: "uppercase", color: "var(--text-muted)", margin: "2px 0 2px" }}>
          Lo que pasó, en orden
        </div>
      )}
      {!acciones.length && <div style={{ color: "var(--text-muted)", fontSize: 13, padding: "20px 0" }}>Sin acciones registradas todavía.</div>}
      {acciones.map((a, i) => {
        const est = ACCION_ESTILOS[a.accion] || ACCION_ESTILOS.otro;
        const { fecha, hora } = fmtFechaHoraChile(a.fecha);
        return (
          <div key={i} style={{ display: "flex", gap: 12, padding: "9px 0", borderBottom: i === acciones.length - 1 ? "none" : "1px solid var(--border, #eef2f7)" }}>
            <div style={{ width: 82, flexShrink: 0, fontSize: 11.5, color: "var(--text-muted)", fontVariantNumeric: "tabular-nums", lineHeight: 1.4 }}>
              <div>{fecha}</div>
              <div style={{ fontWeight: 700, color: "var(--text)" }}>{hora}</div>
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ display: "flex", alignItems: "baseline", gap: 6, flexWrap: "wrap" }}>
                <span style={{ fontSize: 12.5, fontWeight: 700, color: "var(--text)", overflowWrap: "anywhere" }}>{a.persona || a.email || "Sistema"}</span>
                <span style={{ fontSize: 10.5, fontWeight: 700, color: est.color, background: `${est.color}14`, padding: "1px 7px", borderRadius: 9 }}>{est.label}</span>
              </div>
              <div style={{ fontSize: 12.5, color: a.accion === "reversion" ? "#991b1b" : "var(--text)", fontWeight: a.accion === "reversion" ? 600 : 400, marginTop: 2, overflowWrap: "anywhere", lineHeight: 1.45 }}>{a.detalle}</div>
            </div>
          </div>
        );
      })}
      {hayAccesos && (
        <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 10, lineHeight: 1.45 }}>
          Lo anterior al 27-10-2026 se reconstruyó del registro del sistema: se sabe quién guardó y cuándo, pero no cada cambio.
        </div>
      )}
    </div>
  );
}

function ModalHistorialCotizacion({ cargando, data, codigo, entidad, licitacionId, onClose }) {
  const eventos = Array.isArray(data?.eventos) ? data.eventos : [];
  const acciones = Array.isArray(data?.acciones) ? data.acciones : null;
  const [vista, setVista] = useState("linea");
  const verAcciones = vista === "acciones" && !!acciones;
  // (2026-12-03) Pestaña «Postventa»: la historia de postventa de la cotización
  // (pedido de Ariel). La ve todo el equipo; «Abrir en Postventa», quien entra al módulo.
  const postventa = useHistoriaPostventa(licitacionId);
  const { puede } = useAuth();
  const verPostventa = vista === "postventa";
  const pestanas = [
    ["linea", "Línea de tiempo"],
    ...(acciones ? [["acciones", `Acciones (${acciones.length})`]] : []),
    ["postventa", `Postventa (${postventa.cargando ? "…" : postventa.total})`],
  ];

  // (2026-11-09) En hora de Chile; antes mostraba la hora UTC del timestamp.
  const fmtFechaHora = (iso) => fmtFechaHoraCL(iso, { ocultarMedianoche: true });

  return (
    <div
      style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,.55)", zIndex: 90, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div style={{ background: "var(--surface, #fff)", borderRadius: 14, width: "min(700px, 96vw)", maxHeight: "86vh", display: "flex", flexDirection: "column", boxShadow: "0 24px 60px rgba(15,23,42,.35)" }}>
        <div style={{ padding: "14px 20px", borderBottom: "1px solid var(--border, #e2e8f0)", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
          <div>
            <div style={{ fontSize: 16, fontWeight: 700, color: "var(--text)" }}>
              Historial de la cotización {codigo}
            </div>
            <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 2 }}>
              {entidad || ""} ·{" "}
              {verPostventa
                ? `${postventa.total} solicitud${postventa.total === 1 ? "" : "es"} de postventa${postventa.abiertas ? ` · ${postventa.abiertas} abierta${postventa.abiertas === 1 ? "" : "s"}` : ""}`
                : verAcciones
                ? `${acciones.length} acci${acciones.length === 1 ? "ón" : "ones"}`
                : `${eventos.length} hito${eventos.length === 1 ? "" : "s"} registrados`}
            </div>
          </div>
          <button
            onClick={onClose}
            style={{ background: "none", border: "none", cursor: "pointer", fontSize: 22, lineHeight: 1, color: "var(--text-muted)" }}
          >
            ×
          </button>
        </div>

        {!cargando && (
          <div role="tablist" className="pestanas-historial-cotizacion" style={{ display: "flex", gap: 6, flexWrap: "wrap", padding: "10px 20px 2px" }}>
            {pestanas.map(([k, t]) => (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={vista === k}
                onClick={() => setVista(k)}
                className={vista === k ? "btn btn-primary btn-sm" : "btn btn-secondary btn-sm"}
                title={k === "acciones" ? "Quién hizo qué y cuándo (solo administradores)" : k === "postventa" ? "Reclamos de postventa de esta cotización y todo lo que se hizo con ellos" : undefined}
              >
                {t}
              </button>
            ))}
          </div>
        )}

        {!verAcciones && !verPostventa && (
          <div style={{ padding: "6px 20px 4px", display: "flex", gap: 10, flexWrap: "wrap", borderBottom: "1px solid var(--border, #eef2f7)" }}>
            {Object.entries(HISTORIAL_ESTILOS).map(([k, v]) => (
              <span key={k} style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 10.5, color: "var(--text-muted)", padding: "3px 0" }}>
                <span style={{ width: 8, height: 8, borderRadius: 4, background: v.color, display: "inline-block" }} />
                {v.label}
              </span>
            ))}
          </div>
        )}

        <div style={{ overflowY: "auto", padding: verAcciones ? "8px 20px 16px" : verPostventa ? "12px 20px 18px" : "16px 24px 20px" }}>
          {verPostventa && !cargando ? (
            <HistoriaPostventaCotizacion historia={postventa} puedeAbrir={puede("postventa") || puede("gestion_compras")} />
          ) : cargando ? (
            <div style={{ color: "var(--text-muted)", fontSize: 13, padding: "20px 0" }}>Cargando historial…</div>
          ) : data?.error ? (
            <div style={{ color: "var(--danger, #dc2626)", fontSize: 13, padding: "20px 0" }}>No se pudo cargar el historial.</div>
          ) : verAcciones ? (
            <ListaAccionesCotizacion acciones={acciones} resumen={data?.acciones_resumen} />
          ) : eventos.length === 0 ? (
            <div style={{ color: "var(--text-muted)", fontSize: 13, padding: "20px 0" }}>Sin hitos registrados todavía.</div>
          ) : (
            <div style={{ position: "relative", paddingLeft: 26 }}>
              {/* riel vertical */}
              <div style={{ position: "absolute", left: 9, top: 6, bottom: 6, width: 2, background: "linear-gradient(180deg,#e0e7ff,#e2e8f0)", borderRadius: 2 }} />
              {eventos.map((ev, i) => {
                const est = HISTORIAL_ESTILOS[ev.categoria] || HISTORIAL_ESTILOS.documento;
                return (
                  <div key={i} style={{ position: "relative", paddingBottom: i === eventos.length - 1 ? 0 : 18 }}>
                    <span
                      style={{
                        position: "absolute", left: -26, top: 1, width: 20, height: 20, borderRadius: 10,
                        background: "#fff", border: `2px solid ${est.color}`, color: est.color,
                        display: "flex", alignItems: "center", justifyContent: "center",
                        fontSize: 10, fontWeight: 700, boxShadow: "0 1px 3px rgba(15,23,42,.15)",
                      }}
                    >
                      {est.icono}
                    </span>
                    <div style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
                      <span style={{ fontSize: 13, fontWeight: 700, color: "var(--text)" }}>{ev.titulo}</span>
                      <span style={{ fontSize: 11, fontWeight: 600, color: est.color, background: `${est.color}14`, padding: "1px 8px", borderRadius: 9 }}>
                        {fmtFechaHora(ev.fecha)}
                      </span>
                    </div>
                    {ev.detalle && (
                      <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 2 }}>{ev.detalle}</div>
                    )}
                    {ev.persona && (
                      <div style={{ fontSize: 11.5, color: "#475569", marginTop: 2 }}>
                        <span style={{ opacity: 0.7 }}>Responsable:</span> {ev.persona}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
