import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useStickyState } from "../lib/useStickyState";
import { api } from "../lib/api";
import { Link } from "react-router-dom";
import DropdownSelect from "../components/ui/DropdownSelect";
import useAuth from "../hooks/useAuth";
import Toast from "../components/Toast";
import BotonLimpiarFiltros from "../components/BotonLimpiarFiltros";
import ConfirmModal from "../components/ConfirmModal";
import Select from "react-select";
import DateFilter from "../components/DateFilter";
import { calcularSLAGuiaDespacho, cargarFeriadosParaAnios } from "../utils/diasHabiles";

const SLA_GUIA_DIAS_HABILES = 3;

function hoyLocalISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// Formatea fechas de DB (date o timestamptz) como dd-mm-yyyy sin pasar
// por `new Date()`, que mete shifts de timezone.
function formatearFechaCorta(fecha) {
  if (!fecha) return "";
  const s = String(fecha).slice(0, 10);
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : s;
}

function SLABadge({ fechaOc }) {
  if (!fechaOc) return null;
  const sla = calcularSLAGuiaDespacho(fechaOc, hoyLocalISO(), SLA_GUIA_DIAS_HABILES);

  let bg = "#dcfce7";
  let color = "#15803d";
  let texto = `Quedan ${sla.diasRestantes} días háb.`;
  let titulo = `Vence el ${sla.vence}`;

  if (sla.estado === "vencido") {
    bg = "#fee2e2";
    color = "#b91c1c";
    const atraso = Math.abs(Number(sla.diasRestantes || 0));
    texto = atraso > 0 ? `Vencido hace ${atraso} días háb.` : "Vencido";
    titulo = `Vencía el ${sla.vence}`;
  } else if (sla.estado === "vence_hoy") {
    bg = "#fef3c7";
    color = "#b45309";
    texto = "Vence hoy";
  } else if (sla.estado === "por_vencer") {
    bg = "#fef3c7";
    color = "#b45309";
    texto = `Vence en ${sla.diasRestantes} día háb.`;
  }

  return (
    <span
      title={titulo}
      style={{
        display: "inline-block",
        marginTop: 4,
        padding: "2px 8px",
        fontSize: 10,
        fontWeight: 600,
        borderRadius: 999,
        backgroundColor: bg,
        color,
        whiteSpace: "nowrap",
      }}
    >
      {texto}
    </span>
  );
}
import { Upload, Eye, Trash2, ArrowUpDown, ArrowUp, ArrowDown, Calendar, FileCheck, ChevronDown, Truck, Download, Clock, CheckCircle2, Check, Pencil, X, AlertTriangle, Package, Receipt, Workflow, FileDiff } from "lucide-react";
import { SunflowerIcon } from "../components/DamarIAWidget";
import EmitirFacturaBsale from "../components/EmitirFacturaBsale";
import DocumentoLibreBsale from "../components/DocumentoLibreBsale";
import EstadoBsaleBadge from "../components/EstadoBsale";
import FacturasTrazabilidad from "../components/FacturasTrazabilidad";
import NotasTrazabilidad from "../components/NotasTrazabilidad";
import { useEstadosBsale } from "../lib/estadosBsale";
import { cobroDeCotizacion, documentosConPago } from "../lib/cuentasFacturas";
import { pedirPendientesFacturar } from "../lib/pendientesFacturar";
import { avisoEliminarFacturaConNotas, esNotaSinSuFactura, notasDeFactura, textoNotas } from "../lib/notasSinFactura";
import { BotonComentarioDocumento, ObservacionesDocumentos } from "../components/ComentarioDocumento";
import RecepcionConformeGuia from "../components/RecepcionConforme";
import CampoFecha from "../components/ui/CampoFecha";

// Mapping empresa courier → builder de URL de tracking. Si la empresa no
// tiene URL o no hay número, devuelve "" (no renderizamos el link).
const TRACKING_URL_BUILDER = {
  "Starken": (codigo) =>
    `https://www.starken.cl/seguimiento?codigo=${encodeURIComponent(codigo)}`,
  "Blue Express": (codigo) =>
    `https://www.blue.cl/seguimiento/?n_seguimiento=${encodeURIComponent(codigo)}`,
};

function buildTrackingUrl(empresa, nSeguimiento) {
  const codigo = String(nSeguimiento || "").trim();
  if (!codigo) return "";
  const builder = TRACKING_URL_BUILDER[String(empresa || "").trim()];
  return builder ? builder(codigo) : "";
}

// Contenido de la celda "Tracking Envío": empresa + N° seguimiento (link al
// courier si aplica). Sirve tanto para guía pública como para info de despacho.
function TrackingEnvioContenido({ empresa, nSeguimiento }) {
  const empresaTxt = String(empresa || "").trim();
  const cod = String(nSeguimiento || "").trim();
  if (!empresaTxt && !cod) return <span style={{ color: "var(--text-muted)" }}>—</span>;
  const url = buildTrackingUrl(empresaTxt, cod);
  return (
    <div>
      {empresaTxt && (
        <div style={{ color: "#1f2937", fontWeight: 500, fontSize: 12 }}>{empresaTxt}</div>
      )}
      {cod && (
        url ? (
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => {
              if (navigator?.clipboard) navigator.clipboard.writeText(cod).catch(() => {});
            }}
            // (2026-12-10) Pedido de Ariel: el botón con el N° de envío completo, en una sola línea.
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 3,
              marginTop: 3,
              padding: "3px 6px",
              borderRadius: 6,
              backgroundColor: "#ea580c",
              color: "#fff",
              fontSize: 10.5,
              fontWeight: 600,
              textDecoration: "none",
              lineHeight: 1,
              whiteSpace: "nowrap",
              fontVariantNumeric: "tabular-nums",
            }}
            title={`Abrir tracking ${empresaTxt} (${cod})`}
          >
            <Truck size={11} style={{ flexShrink: 0 }} /> {cod}
          </a>
        ) : (
          <div style={{ color: "var(--text-muted)", fontSize: 11, marginTop: 2, whiteSpace: "nowrap" }}>{cod}</div>
        )
      )}
    </div>
  );
}

/* ============================================================
   Helpers
============================================================ */
function soloDigitos(str) {
  return (str ?? "").toString().replace(/[^\d]/g, "");
}
function formatearCL(str) {
  const digits = soloDigitos(str);
  if (!digits) return "";
  return Number(digits).toLocaleString("es-CL");
}
function parseMontoCL(str) {
  return Number(soloDigitos(str) || 0);
}

function normalizarNombreArchivo(value) {
  return (value ?? "")
    .toString()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9_.-]+/g, "_");
}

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

const DOC_TIPOS = {
  orden_compra: "Orden de Compra",
  guia_despacho: "Guía de Despacho",
  factura: "Factura",
};

// Una factura puede cubrir varias guias: su guia principal (deriva_de_id) y
// las adicionales de guias_ids. Lo usan tanto buildCycles (para armar las
// filas) como tierCiclo (para ordenarlas), asi el orden coincide con lo que
// se ve en pantalla.
function facturaCubreGuia(f, gId) {
  return f.deriva_de_id === gId || (Array.isArray(f.guias_ids) && f.guias_ids.includes(gId));
}

/* (2026-11-26) Dos filtros pedidos por Ariel para quien factura:
   · «OC» + «Guía» marcados y «Factura» sin marcar = solo lo que falta FACTURAR:
     las guías de despacho que todavía no tienen factura. Antes ese filtro traía
     toda cotización con OC y guía, también las ya facturadas y las que seguían
     abiertas solo por saldo de la OC.
   · «Entrega parcial» (Estado de ciclo) = las órdenes de compra con al menos
     una guía y saldo por entregar (OC − guías > 0), tengan o no factura
     pendiente. Es la otra forma de ver las que quedan abiertas por saldo.
   En los dos casos la tabla muestra solo las filas que calzan, no toda la
   cotización. */
const ES_FACTURA = (d) => d.tipo === "factura" || d.tipo === "factura_boleta" || d.tipo === "efectivo";
function guiaSinFactura(guia, docs) {
  return !docs.some((d) => ES_FACTURA(d) && facturaCubreGuia(d, guia.id));
}
function ocConEntregaParcial(oc, docs) {
  const guias = docs.filter((d) => d.tipo === "guia_despacho" && d.deriva_de_id === oc.id);
  if (!guias.length) return false;
  return Math.round(Number(oc.monto || 0) - guias.reduce((a, g) => a + Number(g.monto || 0), 0)) > 0;
}

// Cliente particular: no usa OC ni guia de despacho, su documento es la
// factura/boleta.
function esParticular(lic) {
  return (
    (lic?.tipo_cliente || "").toLowerCase().includes("particular") ||
    (lic?.tipo_compra || "").toLowerCase().includes("particular")
  );
}

// Grupo de avance del ciclo documental de una cotizacion, de lo menos completo
// a lo mas completo. Es el primer nivel de orden de la tabla y tambien la
// columna "Estado del ciclo" del reporte descargable.
function tierCicloDe(lic, docs) {
  const esPart = esParticular(lic);
  const ocs = docs.filter((d) => d.tipo === "orden_compra");
  const guias = docs.filter((d) => d.tipo === "guia_despacho");
  const facturas = docs.filter(
    (d) => d.tipo === "factura" || d.tipo === "factura_boleta" || d.tipo === "efectivo",
  );
  const facturaImpaga = docs.some(
    (d) => (d.tipo === "factura" || d.tipo === "factura_boleta") && !d.pagada,
  );

  if (!esPart) {
    if (ocs.length === 0) return 0;
    if (guias.length === 0) return 1;
    if (facturas.length === 0) return 2;
    // Ciclo documentado a medias: alguna OC sin guia derivada o alguna guia
    // sin factura asociada. Antes se preguntaba solo "existe alguna guia /
    // alguna factura", asi que una cotizacion con dos guias y una sola
    // facturada (y pagada) se ordenaba como completa. Un cierre forzado se da
    // por terminado, por eso queda fuera de este chequeo.
    if (!lic.ciclo_cerrado) {
      if (ocs.some((oc) => !guias.some((g) => g.deriva_de_id === oc.id))) return 1;
      if (guias.some((g) => !facturas.some((f) => facturaCubreGuia(f, g.id)))) return 2;
    }
  } else if (facturas.length === 0) {
    return 2;
  }
  if (facturaImpaga) return 3;
  // Todo facturado y pagado, pero la OC aun tiene saldo por consumir
  // (licitaciones grandes con entregas parciales) -> sigue activa.
  if (!esPart && !lic.ciclo_cerrado) {
    const sumaOC = ocs.reduce((acc, d) => acc + Number(d.monto || 0), 0);
    const sumaGuias = guias.reduce((acc, d) => acc + Number(d.monto || 0), 0);
    if (sumaOC - sumaGuias > 0) return 4;
  }
  return 5;
}

const TIER_NOMBRE = [
  "Sin orden de compra",
  "Falta guía de despacho",
  "Falta factura",
  "Factura impaga",
  "Saldo de OC por consumir",
  "Ciclo completo",
];

// Etiqueta legible de cada tipo de documento, para el reporte descargable.
const DOC_TIPO_LABEL = {
  orden_compra: "Orden de compra",
  guia_despacho: "Guía de despacho",
  factura: "Factura",
  factura_boleta: "Factura / Boleta",
  comprobante_pago: "Comprobante de pago",
  efectivo: "Efectivo",
  webpay: "Webpay",
  info_despacho: "Info de despacho",
  nota_credito: "Nota de crédito",
  nota_debito: "Nota de débito",
  cierre_forzado: "Cierre forzado",
  multa: "Multa",
  portal_cliente: "Documento del portal",
  recepcion_conforme: "Recepción conforme",
};

// Columnas del reporte que se formatean como pesos.
const COLS_MONEDA = [
  "Monto Cotizado (bruto)",
  "OC Neto",
  "Guías Neto",
  "Saldo por Consumir",
  "Neto sin Facturar",
  "Facturado Neto",
  "Facturado Bruto",
  "Base a Cobrar (bruto)",
  "Notas de Crédito",
  "Multas",
  "Pagado (bruto)",
  "Por Cobrar",
  "Saldo al Cerrar",
  "Guía Neto",
  "Saldo OC tras la Guía",
  "Factura Neto",
  "Factura Bruto",
  "Monto Neto",
  "Monto Bruto",
  // Hoja "Saldo por consumir" (por OC)
  "OC Bruto",
  "Guías de la OC Neto",
  "Saldo por Consumir (bruto)",
  // Hoja "Pendiente por producto"
  "Saldo por Consumir de la Cotización",
  "Valor Unitario Neto",
  "Total Neto",
  "Pendiente Neto",
  "Despachado Neto",
  "Costo Unitario",
  "Costo Total",
];

// Tramos de antigüedad del saldo por consumir (días desde la fecha de la OC).
const TRAMOS_ANTIGUEDAD = [
  ["0 a 30 días", 0, 30],
  ["31 a 60 días", 31, 60],
  ["61 a 90 días", 61, 90],
  ["91 a 180 días", 91, 180],
  ["Más de 180 días", 181, Infinity],
  ["Sin fecha de OC", null, null],
];

const customSelectStyles = {
  control: (base, state) => ({
    ...base,
    minHeight: "36px",
    fontSize: "13px",
    fontFamily: "inherit",
    backgroundColor: state.isDisabled ? "#f3f4f6" : "white",
    borderColor: state.isFocused ? "#6366f1" : "#d1d5db",
    boxShadow: state.isFocused ? "0 0 0 1px #6366f1" : "none",
    "&:hover": { borderColor: "#6366f1" },
  }),
  option: (base, state) => ({
    ...base,
    fontSize: "13px",
    backgroundColor: state.isSelected
      ? "#6366f1"
      : state.isFocused
      ? "#eef2ff"
      : "white",
  }),
  menuPortal: (base) => ({ ...base, zIndex: 9999 }),
};

/* ============================================================
   Component
============================================================ */
/* ============================================================
   SELECTOR DE ESTADO DE ENTREGA (listbox personalizado)
============================================================ */
const ESTADOS_ENTREGA = [
  {
    valor: "Preparación",
    color: "#b45309",
    bg: "#fef3c7",
    borde: "#fcd34d",
    punto: "#f59e0b",
    icono: Clock,
  },
  {
    valor: "Entregado",
    color: "#15803d",
    bg: "#dcfce7",
    borde: "#86efac",
    punto: "#16a34a",
    icono: CheckCircle2,
  },
];

function SelectorEstadoEntrega({ valor, onCambiar }) {
  const [abierto, setAbierto] = useState(false);
  const [pos, setPos] = useState({ top: 0, left: 0, width: 210 });
  const btnRef = useRef(null);
  const actual = ESTADOS_ENTREGA.find((e) => e.valor === valor) || ESTADOS_ENTREGA[0];

  function alternar() {
    if (abierto) {
      setAbierto(false);
      return;
    }
    const r = btnRef.current?.getBoundingClientRect();
    if (r) {
      const alto = 124;
      const arriba = r.bottom + alto + 12 > window.innerHeight;
      setPos({
        top: arriba ? r.top - alto - 6 : r.bottom + 6,
        left: r.left,
        width: Math.max(r.width, 190),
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
        title="Estado de entrega"
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          width: "100%",
          height: 34,
          padding: "0 12px",
          borderRadius: 9,
          border: "1.5px solid",
          borderColor: actual.borde,
          background: actual.bg,
          color: actual.color,
          fontSize: 12.5,
          fontWeight: 700,
          cursor: "pointer",
          transition: "all .14s ease",
        }}
      >
        <span style={{ width: 8, height: 8, borderRadius: "50%", background: actual.punto, flexShrink: 0 }} />
        <span style={{ flex: 1, textAlign: "left", whiteSpace: "nowrap" }}>{actual.valor}</span>
        <ChevronDown
          size={14}
          style={{
            transform: abierto ? "rotate(180deg)" : "none",
            transition: "transform .15s ease",
            opacity: 0.65,
            flexShrink: 0,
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
                width: pos.width,
                zIndex: 9001,
                background: "#fff",
                borderRadius: 12,
                border: "1px solid #e8edf2",
                boxShadow: "0 16px 38px -10px rgba(16,24,40,.36)",
                padding: 6,
                animation: "trz-menu-in .14s ease",
              }}
            >
              <style>{`
                @keyframes trz-menu-in { from { opacity: 0; transform: translateY(-6px); } to { opacity: 1; transform: none; } }
                .trz-opt { transition: background .12s ease; }
                .trz-opt:hover { background: #f6f8fa; }
              `}</style>
              {ESTADOS_ENTREGA.map((e) => {
                const sel = e.valor === actual.valor;
                const IconoE = e.icono;
                return (
                  <button
                    key={e.valor}
                    type="button"
                    className="trz-opt"
                    onClick={() => {
                      setAbierto(false);
                      if (e.valor !== actual.valor) onCambiar(e.valor);
                    }}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 10,
                      width: "100%",
                      padding: "8px 9px",
                      borderRadius: 9,
                      border: "none",
                      background: sel ? e.bg : "transparent",
                      cursor: "pointer",
                      fontSize: 13,
                      fontWeight: 700,
                      color: e.color,
                      textAlign: "left",
                    }}
                  >
                    <span
                      style={{
                        width: 30,
                        height: 30,
                        borderRadius: 9,
                        background: e.bg,
                        color: e.color,
                        border: `1px solid ${e.borde}`,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        flexShrink: 0,
                      }}
                    >
                      <IconoE size={16} />
                    </span>
                    <span style={{ flex: 1 }}>{e.valor}</span>
                    {sel && <Check size={15} style={{ color: e.color }} />}
                  </button>
                );
              })}
            </div>
          </>,
          document.body,
        )}
    </>
  );
}

export default function Trazabilidad() {
  const { user, rol, cargando, puede } = useAuth();
  // (2026-10-23) Booleano estable para el efecto de carga (puede() cambia de identidad en cada render).
  const verTodas = puede("cotizaciones_todas");
  const [data, setData] = useState([]);
  const [documentosCrudos, setDocumentosMap] = useState({});
  // (2026-12-22) «Pagada» sale de la misma cuenta que Seguimiento de Pagos, no
  // solo del flag guardado: las dos pantallas dicen siempre lo mismo.
  const documentosMap = useMemo(() => {
    const licPorId = new Map(data.map((l) => [String(l.id), l]));
    return Object.fromEntries(Object.entries(documentosCrudos).map(([lid, docs]) => [lid, documentosConPago(licPorId.get(lid), docs)]));
  }, [data, documentosCrudos]);
  const [usuariosMap, setUsuariosMap] = useState({});
  const [toast, setToast] = useState(null);
  const [loading, setLoading] = useState(true);

  // Filtros — persistentes: se conservan al buscar una OC, entrar a un detalle
  // y volver atrás (no se pierden los filtros ni la búsqueda).
  const [filtroId, setFiltroId] = useStickyState("trazabilidad.filtroId", "");
  const [filtroEntidad, setFiltroEntidad] = useStickyState("trazabilidad.filtroEntidad", "");
  const [filtroVendedor, setFiltroVendedor] = useStickyState("trazabilidad.filtroVendedor", "");
  const [filtroOC, setFiltroOC] = useStickyState("trazabilidad.filtroOC", "");
  // (2026-11-28) Búsqueda por N° de guía de despacho, pedida por Ariel.
  const [filtroGuia, setFiltroGuia] = useStickyState("trazabilidad.filtroGuia", "");
  const [filtroFactura, setFiltroFactura] = useStickyState("trazabilidad.filtroFactura", "");
  const [filtroFechaDesde, setFiltroFechaDesde] = useStickyState("trazabilidad.fechaDesde", "");
  const [filtroFechaHasta, setFiltroFechaHasta] = useStickyState("trazabilidad.fechaHasta", "");
  const [filtroTipoCotizacion, setFiltroTipoCotizacion] = useStickyState("trazabilidad.tipoCotizacion", "");
  const [filtroTipoCompra, setFiltroTipoCompra] = useStickyState("trazabilidad.tipoCompra", []);
  // Estado de ciclo: preparacion | entregado | forzado (cierre forzado).
  const [filtroEstadoCiclo, setFiltroEstadoCiclo] = useStickyState("trazabilidad.estadoCiclo", "");
  const [openTipoCompra, setOpenTipoCompra] = useState(false);
  const [openDescargar, setOpenDescargar] = useState(false);
  // Filtro de documentos — INCLUSIVO (cambiado a pedido 2026-09-04): cada flag
  // marcado exige que la cotización TENGA ese documento, sin excluir a las que
  // además tienen otros (OC+Guía marcados muestra también las que ya tienen
  // factura). Sin flags → todas. El caso "sin ningún documento" tiene su
  // propio chip aparte.
  const [flagOc, setFlagOc] = useStickyState("trazabilidad.flagOc", false);
  const [flagGuia, setFlagGuia] = useStickyState("trazabilidad.flagGuia", false);
  const [flagFactura, setFlagFactura] = useStickyState("trazabilidad.flagFactura", false);
  const [flagSinDocs, setFlagSinDocs] = useStickyState("trazabilidad.flagSinDocs", false);

  // Ordenamiento
  const [sortCol, setSortCol] = useStickyState("trazabilidad.sortCol", "id");
  const [sortDir, setSortDir] = useStickyState("trazabilidad.sortDir", "desc");

  // Hover de cadena con scope específico:
  // type: "cot" | "oc" | "guia" | "factura"
  const [hoverChain, setHoverChain] = useState(null);
  const clearHover = () => setHoverChain(null);

  // Upload documento state (per cotización): factura o guía de despacho
  const [uploadingFor, setUploadingFor] = useState(null);
  const [docTipoUp, setDocTipoUp] = useState("factura"); // "factura" | "guia_despacho"
  // Productos despachados según la guía emitida en Bsale (modal):
  // { numero, ocNumero, cliente } | null.
  const [guiaBsale, setGuiaBsale] = useState(null);
  // Falta por despachar de una OC según las guías emitidas en Bsale (modal):
  // { ocNumero, ocMonto, ocFecha, cliente } | null.
  const [despachoBsale, setDespachoBsale] = useState(null);
  // Emitir la factura de una guía en Bsale (ventana): { licId, guiaId } | null.
  const [emitirFactura, setEmitirFactura] = useState(null);
  // (2026-10-07) Boleta o factura del cliente particular, armada con su cotización.
  const [emitirBoleta, setEmitirBoleta] = useState(null); // { licId } | null
  // ¿Puede este usuario emitir? Lo decide el backend (rol + integración).
  const [puedeEmitirBsale, setPuedeEmitirBsale] = useState(false);
  // Estado en Bsale (anulada, SII pendiente/rechazado, no está en Bsale) de guías y facturas.
  const estadosBsale = useEstadosBsale();
  /* (2026-10-07) Pestañas: «Seguimiento» (el ciclo OC → guía → factura de
     siempre) y «Facturas» (emitir facturas y notas de crédito/débito).
     (2026-10-22) «Notas»: repositorio de las notas de crédito y débito. */
  const [pestanaTraz, setPestanaTraz] = useStickyState("trazabilidad.pestana", "seguimiento");
  // (2026-10-08) El aviso de devolución pendiente enlaza a /trazabilidad?pestana=facturas.
  useEffect(() => {
    const p = new URLSearchParams(window.location.search).get("pestana");
    if (p === "facturas" || p === "notas" || p === "seguimiento") setPestanaTraz(p);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [facturaNumero, setFacturaNumero] = useState("");
  const [facturaFecha, setFacturaFecha] = useState("");
  // (2026-11-26) Observación interna escrita al cargar la guía o la factura.
  const [docObservacionUp, setDocObservacionUp] = useState("");
  const [facturaMonto, setFacturaMonto] = useState(""); // monto NETO de la factura (solo dígitos)
  const [facturaFile, setFacturaFile] = useState(null);
  const [leyendoIA, setLeyendoIA] = useState(false); // lectura del PDF con IA
  const [facturaGuiaIds, setFacturaGuiaIds] = useState([]); // factura puede asociarse a varias guías
  const [guiaEmpresa, setGuiaEmpresa] = useState("Starken");
  const [guiaSeguimiento, setGuiaSeguimiento] = useState("");
  const [guiaOcId, setGuiaOcId] = useState("");
  const [subiendoFactura, setSubiendoFactura] = useState(false);
  const fileInputRef = useRef(null);
  const tipoCompraRef = useRef(null);

  // Delete confirm
  const [confirmEliminar, setConfirmEliminar] = useState(null);
  // Edición del monto neto de una factura ya cargada (para las que no lo tenían).
  const [editFactura, setEditFactura] = useState(null); // doc factura en edición
  const [editMonto, setEditMonto] = useState(""); // solo dígitos (monto neto)
  const [guardandoMonto, setGuardandoMonto] = useState(false);

  useEffect(() => {
    const onClickOutside = (e) => {
      if (tipoCompraRef.current && !tipoCompraRef.current.contains(e.target)) {
        setOpenTipoCompra(false);
      }
    };
    document.addEventListener("mousedown", onClickOutside);
    return () => document.removeEventListener("mousedown", onClickOutside);
  }, []);

  useEffect(() => {
    const yearActual = new Date().getFullYear();
    cargarFeriadosParaAnios([yearActual, yearActual + 1]);
  }, []);

  const opcionesTipoCompra = [
    "Compra ágil",
    "Compra directa",
    "Licitación 0 a 8 meses",
    "Licitación 9 a 24 meses",
    "Cliente particular",
  ];

  const textoTipoCompra = useMemo(() => {
    if (filtroTipoCompra.length === 0) return "Todos";
    return filtroTipoCompra.join(", ");
  }, [filtroTipoCompra]);

  // Tipos de cotización presentes en los datos (tipo_cliente).
  const opcionesTipoCotizacion = useMemo(() => {
    const set = new Set();
    data.forEach((l) => {
      const t = (l?.tipo_cliente || "").toString().trim();
      if (t) set.add(t);
    });
    return [...set].sort();
  }, [data]);

  // Cuando el Tipo de Cotización seleccionado es Cliente Particular, ocultamos
  // las columnas Orden de Compra y Guía de Despacho — ese flujo no las usa
  // (solo factura/boleta). Se basa en el tipo de cotización, no en el de compra.
  const esSoloClienteParticular =
    (filtroTipoCotizacion || "").toLowerCase().includes("particular");

  // Cliente Particular seleccionado en el filtro "Tipo de Compra": en ese flujo
  // el documento es "Factura / Boleta". Mostramos el filtro por N° de
  // Factura/Boleta y ocultamos el de N° Factura estándar.
  const esCompraParticular = (filtroTipoCompra || []).some((t) =>
    (t || "").toLowerCase().includes("particular"),
  );
  // El filtro de número pasa a "N° Factura / Boleta" cuando se está en el flujo
  // de cliente particular, ya sea por Tipo de Cotización o por Tipo de Compra.
  const mostrarFacturaBoleta = esSoloClienteParticular || esCompraParticular;

  const rolNorm = (rol ?? "").toString().trim().toLowerCase();
  const esAdmin = rolNorm === "admin";
  const esVentas = rolNorm === "ventas";
  const puedeVerTrazabilidad =
    esAdmin ||
    esVentas ||
    rolNorm === "jefe_ventas" ||
    rolNorm === "jefe_ventas_especial" ||
    rolNorm === "contabilidad";
  // (2026-11-26) Filtros que además recortan las filas de cada cotización. Buscar
  // por N° de OC, de guía o de factura manda sobre los botones de documentos, igual que antes.
  const verSoloPorFacturar = !esSoloClienteParticular && flagGuia && !flagFactura && !flagSinDocs && !filtroOC.trim() && !filtroGuia.trim() && !filtroFactura.trim();
  const verSoloParciales = filtroEstadoCiclo === "parcial";

  // ventas: acceso solo de visualización (no puede cambiar estado de entrega,
  // cerrar ciclo, ni subir/eliminar documentos).
  // (2026-12-02) Los comentarios internos de los documentos (ícono junto a la
  // OC, la guía y la factura, y la columna «Observación») quedan FUERA de ese
  // solo lectura: los edita cualquiera que vea Trazabilidad. Pedido de Ariel
  // para Francisco (rol ventas). Cada cambio queda con autor, fecha e historial.
  const soloLectura = esVentas;

  // Reload counter para forzar recargas desde subir/eliminar factura
  // Refresca solo los documentos de una cotización (sin tocar loading global)
  async function refrescarDocumentosLic(licId) {
    try {
      const docs = await api.post("/licitaciones/documentos/filter", {
        filter: { licitacion_ids: [licId] },
        fields: "*",
      });
      setDocumentosMap((prev) => ({ ...prev, [licId]: docs || [] }));
    } catch (err) {
      console.error("Error refrescando documentos:", err);
    }
  }

  // (2026-11-19) Comentario interno de una guía o factura: se refleja en la fila sin recargar.
  function alGuardarComentario(licId, r) {
    if (!r?.id) return;
    setDocumentosMap((prev) => ({
      ...prev,
      [licId]: (prev[licId] || []).map((d) =>
        d.id === r.id ? { ...d, comentario: r.comentario, comentario_at: r.comentario_at, comentario_por: r.comentario_por } : d,
      ),
    }));
  }

  // Emisión de facturas en Bsale: el botón solo aparece si el backend dice
  // que este usuario puede (rol permitido e integración configurada).
  useEffect(() => {
    if (cargando || soloLectura) return;
    let vivo = true;
    api.get("/bsale/facturas/estado")
      .then((e) => {
        if (vivo) setPuedeEmitirBsale(!!e?.puede);
        // (2026-10-08) Las guías por facturar se piden ya, en paralelo con la
        // carga de la página: la pestaña Facturas las encuentra listas.
        if (e?.puede) pedirPendientesFacturar().catch(() => {});
      })
      .catch(() => { /* backend sin la función: el botón no aparece */ });
    return () => { vivo = false; };
  }, [cargando, soloLectura]);

  /* ── Load data ────────────────────────────────────────────── */
  useEffect(() => {
    if (cargando) return;

    async function loadData() {
      setLoading(true);

      // Cotizaciones adjudicadas
      let rows;
      try {
        // Solo las adjudicadas (el servidor filtra: antes llegaban todas).
        const licitaciones = await api.get("/licitaciones/with-fields?estado=Adjudicada&fields=id,id_licitacion,nombre,nombre_entidad,estado,fecha_adjudicada,total_con_iva,total_sin_iva,creado_por,comuna,tipo_compra,tipo_cliente,estado_entrega,ciclo_cerrado,monto_forzado");
        rows = (licitaciones || []).filter((l) => l.estado === "Adjudicada");
      } catch (error) {
        console.error("Error cargando cotizaciones:", error);
        setLoading(false);
        return;
      }

      const rlNorm = (rol ?? "").toString().trim().toLowerCase();
      const emailUser = (user?.email || "").trim().toLowerCase();
      // (2026-10-23) Igual que el listado de cotizaciones: un vendedor ve solo
      // las suyas, salvo que su perfil tenga «Ver todas las cotizaciones»
      // (pedido de Ariel para Francisco; antes Trazabilidad ignoraba ese permiso).
      if (rlNorm === "ventas" && emailUser && !verTodas) {
        rows = rows.filter((l) => (l.creado_por || "").trim().toLowerCase() === emailUser);
      }

      setData(rows);

      // Cargar documentos de todas las cotizaciones adjudicadas
      const ids = rows.map((l) => l.id);
      if (ids.length > 0) {
        try {
          const docs = await api.post("/licitaciones/documentos/filter", {
            filter: { licitacion_ids: ids },
            fields: "*",
          });

          const map = {};
          (docs || []).forEach((d) => {
            if (!map[d.licitacion_id]) map[d.licitacion_id] = [];
            map[d.licitacion_id].push(d);
          });
          setDocumentosMap(map);
        } catch (errDocs) {
          console.error("Error cargando documentos:", errDocs);
        }
      } else {
        setDocumentosMap({});
      }

      // Cargar nombres de usuarios
      const emailsUnicos = Array.from(new Set(rows.map((l) => l.creado_por).filter(Boolean)));
      if (emailsUnicos.length > 0) {
        try {
          const perfiles = await api.post("/usuarios/profiles/by-emails", { emails: emailsUnicos });

          const mapa = {};
          (perfiles || []).forEach((p) => {
            const email = (p?.email || "").trim().toLowerCase();
            if (email) mapa[email] = (p?.nombre || "").trim();
          });
          setUsuariosMap(mapa);
        } catch (errPerfiles) {
          console.error("Error cargando perfiles:", errPerfiles);
        }
      }

      setLoading(false);
    }

    loadData();
  }, [cargando, rol, user?.email, verTodas]);

  /* ── Filtrado ──────────────────────────────────────────────── */
  const dataFiltrada = useMemo(() => {
    return data.filter((l) => {
      const id = (l.id_licitacion || "").toString().toLowerCase();
      const entidad = (l.nombre_entidad || "").toString().toLowerCase();
      const emailCreador = (l.creado_por || "").trim().toLowerCase();
      const nombreCreador = (usuariosMap[emailCreador] || "").toLowerCase();

      const matchesText =
        (!filtroId || id.includes(filtroId.toLowerCase()) || String(l.id).includes(filtroId)) &&
        (!filtroEntidad || entidad.includes(filtroEntidad.toLowerCase())) &&
        (!filtroVendedor || nombreCreador.includes(filtroVendedor.toLowerCase()) || emailCreador.includes(filtroVendedor.toLowerCase()));
      if (!matchesText) return false;

      // Filtro de fecha (sobre fecha_adjudicada)
      if (filtroFechaDesde || filtroFechaHasta) {
        const fechaRef = l.fecha_adjudicada ? l.fecha_adjudicada.toString().slice(0, 10) : "";
        if (!fechaRef) return false;
        if (filtroFechaDesde && fechaRef < filtroFechaDesde) return false;
        if (filtroFechaHasta && fechaRef > filtroFechaHasta) return false;
      }

      // Filtro por tipo de cotización (tipo_cliente; vacío = todas)
      if (filtroTipoCotizacion && (l.tipo_cliente || "").toString().trim() !== filtroTipoCotizacion) {
        return false;
      }

      // Filtro por tipo de compra (multi-select; vacío = todos)
      if (filtroTipoCompra.length > 0) {
        const tipoRow = (l.tipo_compra || "").toString().trim();
        if (!filtroTipoCompra.includes(tipoRow)) return false;
      }

      // Filtro por estado de ciclo (preparación / entregado / cierre forzado)
      if (filtroEstadoCiclo) {
        const cerrado = !!l.ciclo_cerrado;
        const entrega = (l.estado_entrega || "Preparación").toString();
        if (filtroEstadoCiclo === "parcial") {
          const docsL = documentosMap[l.id] || [];
          if (cerrado || !docsL.some((d) => d.tipo === "orden_compra" && ocConEntregaParcial(d, docsL))) return false;
        }
        if (filtroEstadoCiclo === "forzado" && !cerrado) return false;
        if (filtroEstadoCiclo === "entregado" && (cerrado || entrega !== "Entregado")) return false;
        if (filtroEstadoCiclo === "preparacion" && (cerrado || entrega === "Entregado")) return false;
      }

      // Filtro por documentos — match EXACTO sobre {OC, Guía, Factura}.
      // Sin selección → cotizaciones sin ningún documento de esos tres tipos.
      // Con selección → cotizaciones cuyo conjunto de tipos coincida exactamente.
      const docs = documentosMap[l.id] || [];

      // Filtro por N° de OC, de guía de despacho y/o de factura (texto). Si se
      // busca por alguno, ese criterio manda: se ignora el filtro exacto de
      // documentos. Si se busca por más de uno, deben cumplirse todos.
      const qOC = filtroOC.trim().toLowerCase();
      const qGuia = filtroGuia.trim().toLowerCase();
      const qFactura = filtroFactura.trim().toLowerCase();
      if (qOC || qGuia || qFactura) {
        const okOC =
          !qOC ||
          docs.some(
            (d) =>
              d.tipo === "orden_compra" &&
              String(d.numero || "").toLowerCase().includes(qOC),
          );
        const okGuia =
          !qGuia ||
          docs.some(
            (d) =>
              d.tipo === "guia_despacho" &&
              String(d.numero || "").toLowerCase().includes(qGuia),
          );
        const okFactura =
          !qFactura ||
          docs.some(
            (d) =>
              (d.tipo === "factura" || d.tipo === "factura_boleta") &&
              String(d.numero || "").toLowerCase().includes(qFactura),
          );
        return okOC && okGuia && okFactura;
      }

      // Cliente particular no tiene OC ni guía: el único flag aplicable es
      // Factura/Boleta (incluye factura_boleta y efectivo).
      if (esSoloClienteParticular) {
        const tieneFactBoleta = docs.some(
          (d) => d.tipo === "factura" || d.tipo === "factura_boleta" || d.tipo === "efectivo",
        );
        if (flagSinDocs) return !tieneFactBoleta;
        if (flagFactura && !tieneFactBoleta) return false;
        return true;
      }

      const tieneOC = docs.some((d) => d.tipo === "orden_compra");
      const tieneGuia = docs.some((d) => d.tipo === "guia_despacho");
      const tieneFactura = docs.some((d) => d.tipo === "factura");

      // "Sin documentos": ninguno de los tres tipos del ciclo.
      if (flagSinDocs) return !tieneOC && !tieneGuia && !tieneFactura;

      // Inclusivo: cada flag marcado exige tener ese documento; tener más no excluye.
      if (flagOc && !tieneOC) return false;
      if (flagGuia && !tieneGuia) return false;
      if (flagFactura && !tieneFactura) return false;

      // (2026-11-26) «Guía» marcada y «Factura» sin marcar = guías POR FACTURAR
      // de ciclos abiertos (con «OC» marcada, además, que la guía tenga su OC).
      if (flagGuia && !flagFactura) {
        if (l.ciclo_cerrado) return false;
        const ocIds = new Set(docs.filter((d) => d.tipo === "orden_compra").map((d) => d.id));
        const pendiente = docs.some((d) => d.tipo === "guia_despacho" && (!flagOc || ocIds.has(d.deriva_de_id)) && guiaSinFactura(d, docs));
        if (!pendiente) return false;
      }

      return true;
    });
  }, [data, filtroId, filtroEntidad, filtroVendedor, filtroOC, filtroGuia, filtroFactura, filtroFechaDesde, filtroFechaHasta, filtroTipoCotizacion, filtroTipoCompra, filtroEstadoCiclo, flagOc, flagGuia, flagFactura, flagSinDocs, usuariosMap, documentosMap]);

  /* ── Ordenamiento ──────────────────────────────────────────── */
  function toggleSort(col) {
    if (sortCol === col) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortCol(col);
      // Montos: el primer clic muestra los saldos más altos primero (lo que
      // se busca al ordenar por plata); el texto parte alfabético.
      setSortDir(col === "monto" ? "desc" : "asc");
    }
  }

  function SortIcon({ col }) {
    if (sortCol !== col) return <ArrowUpDown size={12} className="text-gray-300" />;
    return sortDir === "asc"
      ? <ArrowUp size={12} className="text-indigo-500" />
      : <ArrowDown size={12} className="text-indigo-500" />;
  }

  const puedeCerrarCiclo = useMemo(() => {
    const r = (rol ?? "").toString().trim().toLowerCase();
    return r === "admin" || r === "administrador" || r === "jefe_ventas_especial";
  }, [rol]);

  // Forzar cierre: exige adjuntar un archivo de respaldo Y el motivo del
  // cierre. El archivo queda como documento tipo 'cierre_forzado' y el motivo
  // en su campo `numero` (se muestra en Seguimiento de Pagos).
  const [forzandoCierre, setForzandoCierre] = useState(null); // lic del modal
  const [guardandoCierre, setGuardandoCierre] = useState(false);

  async function confirmarForzarCierre(file, motivo) {
    const lic = forzandoCierre;
    if (!lic || !file || !(motivo || "").trim()) return;
    setGuardandoCierre(true);
    try {
      const ext = (file.name.split(".").pop() || "pdf").toLowerCase();
      const safeName = normalizarNombreArchivo(file.name.replace(/\.[^.]+$/, ""));
      const fileName = `${Date.now()}-${Math.random().toString(36).slice(2)}-${safeName}.${ext}`;
      const bucket = "factura";
      const storagePath = `${lic.id}/${fileName}`;
      const formData = new FormData();
      formData.append("file", file);
      await api.postForm(`/licitaciones/storage/upload?bucket=${bucket}&path=${encodeURIComponent(storagePath)}`, formData);
      try {
        await api.post("/licitaciones/documentos", {
          licitacion_id: Number(lic.id),
          tipo: "cierre_forzado",
          numero: (motivo || "").trim() || null,
          fecha_oc: new Date().toISOString().slice(0, 10),
          bucket,
          storage_path: storagePath,
          file_name: file.name,
          mime_type: file.type || "application/pdf",
          size_bytes: Number(file.size || 0),
        });
      } catch (insErr) {
        try { await api.delete(`/licitaciones/storage/file?bucket=${bucket}&path=${encodeURIComponent(storagePath)}`); } catch {}
        throw insErr;
      }
      setForzandoCierre(null);
      await cambiarCicloCerrado(lic.id, true);
    } catch (e) {
      console.error(e);
      setToast({ type: "error", message: e?.message || "No se pudo registrar el respaldo del cierre forzado. ¿Está aplicada la migración?" });
    } finally {
      setGuardandoCierre(false);
    }
  }

  async function cambiarCicloCerrado(licId, valor) {
    let anterior;
    let anteriorMonto;
    // Al FORZAR el cierre capturamos el monto neto por consumir (OC − guías) en
    // este instante; al reabrir lo anulamos.
    const lic = data.find((l) => l.id === licId);
    const montoForzado = valor && lic ? Math.max(0, montoPorConsumir(lic).porConsumir) : null;
    setData((prev) =>
      prev.map((l) => {
        if (l.id === licId) {
          anterior = l.ciclo_cerrado;
          anteriorMonto = l.monto_forzado;
          return { ...l, ciclo_cerrado: valor, monto_forzado: montoForzado };
        }
        return l;
      }),
    );
    try {
      const guardada = await api.put(`/licitaciones/${licId}`, { ciclo_cerrado: valor, monto_forzado: montoForzado });
      // El saldo al cerrar lo calcula y guarda el servidor desde los documentos:
      // se muestra ese, que es el que quedó registrado.
      const cerradoCon = valor ? Number(guardada?.monto_forzado ?? montoForzado ?? 0) : null;
      if (valor) {
        setData((prev) => prev.map((l) => (l.id === licId ? { ...l, monto_forzado: cerradoCon } : l)));
      }
      setToast({
        type: "success",
        message: valor
          ? `Ciclo cerrado. El saldo de la orden queda en $0; se cerró con $${Number(cerradoCon || 0).toLocaleString("es-CL")} sin consumir (queda guardado).`
          : "Ciclo reabierto.",
      });
    } catch {
      setData((prev) =>
        prev.map((l) =>
          l.id === licId ? { ...l, ciclo_cerrado: anterior, monto_forzado: anteriorMonto } : l,
        ),
      );
      setToast({ type: "error", message: "No se pudo actualizar el ciclo." });
    }
  }

  async function cambiarEstadoEntrega(licId, nuevo) {
    let anterior;
    setData((prev) =>
      prev.map((l) => {
        if (l.id === licId) {
          anterior = l.estado_entrega;
          return { ...l, estado_entrega: nuevo };
        }
        return l;
      }),
    );
    try {
      await api.put(`/licitaciones/${licId}`, { estado_entrega: nuevo });
    } catch {
      setData((prev) =>
        prev.map((l) => (l.id === licId ? { ...l, estado_entrega: anterior } : l)),
      );
      setToast({ type: "error", message: "No se pudo actualizar el estado de entrega." });
    }
  }

  const dataOrdenada = useMemo(() => {
    const rows = [...dataFiltrada];
    const dir = sortDir === "asc" ? 1 : -1;

    // Primer nivel SIEMPRE (pedido 2026-09-10): por AVANCE del ciclo
    // documental — lo menos completo arriba. Así, filtrando por OC aparecen
    // primero las que les falta guía y factura; con OC+Guía, primero las que
    // les falta factura; y así sucesivamente:
    //   0 = sin OC · 1 = falta alguna guía · 2 = falta alguna factura · 3 = impaga
    //   4 = pagada pero con saldo de OC por consumir · 5 = todo completo.
    // Cliente particular no usa OC/guía: parte en "falta factura/boleta".
    // Ese nivel rige SOLO en el orden por defecto (por cotización). Si el
    // usuario elige una columna (saldo por consumir, cliente), esa columna
    // manda de punta a punta (pedido 2026-09-24: ordenar por saldo no traía
    // los saldos más altos primero porque el avance del ciclo se imponía).
    const tierCiclo = (lic) => tierCicloDe(lic, documentosMap[lic.id] || []);
    const agruparPorAvance = sortCol === "id";

    rows.sort((a, b) => {
      if (agruparPorAvance) {
        const pa = tierCiclo(a);
        const pb = tierCiclo(b);
        if (pa !== pb) return pa - pb;
      }

      let va, vb;
      switch (sortCol) {
        case "id":
          return (a.id - b.id) * dir;
        case "id_licitacion":
          va = (a.id_licitacion || "").toLowerCase();
          vb = (b.id_licitacion || "").toLowerCase();
          return va.localeCompare(vb) * dir;
        case "entidad":
          va = (a.nombre_entidad || "").toLowerCase();
          vb = (b.nombre_entidad || "").toLowerCase();
          return va.localeCompare(vb) * dir;
        case "vendedor":
          va = (usuariosMap[(a.creado_por || "").trim().toLowerCase()] || "").toLowerCase();
          vb = (usuariosMap[(b.creado_por || "").trim().toLowerCase()] || "").toLowerCase();
          return va.localeCompare(vb) * dir;
        case "monto":
          return (montoPorConsumir(a).porConsumir - montoPorConsumir(b).porConsumir) * dir;
        case "factura": {
          // Orden definido para la columna Factura (pedido 2026-09-24): el
          // avance del ciclo — sin OC, falta guía, falta factura, impaga,
          // saldo por consumir, completo. Ascendente = lo pendiente arriba.
          const ta = tierCiclo(a);
          const tb = tierCiclo(b);
          if (ta !== tb) return (ta - tb) * dir;
          return (b.id - a.id); // desempate: cotización más nueva primero
        }
        default:
          return 0;
      }
    });
    return rows;
  }, [dataFiltrada, sortCol, sortDir, usuariosMap, documentosMap]);

  /* ── Docs helpers ──────────────────────────────────────────── */
  function getDocsForLic(licId) {
    return documentosMap[licId] || [];
  }

  /* (2026-10-24) Guías de la cotización sin factura y con número: las que
     puede juntar una factura general («Facturar las N guías»). */
  function guiasSinFactura(licId) {
    const docs = getDocsForLic(licId);
    const facturas = docs.filter((d) => d.tipo === "factura" || d.tipo === "factura_boleta" || d.tipo === "efectivo");
    return docs
      .filter((d) => d.tipo === "guia_despacho" && String(d.numero || "").trim() && !facturas.some((f) => facturaCubreGuia(f, d.id)))
      .sort((a, b) => a.id - b.id);
  }

  // `soloFilas`: con los filtros «por facturar» o «entrega parcial» la tabla
  // muestra solo las filas que calzan (el reporte Excel siempre va completo).
  function buildCycles(licId, soloFilas = false) {
    const docs = getDocsForLic(licId);
    const ocs = docs.filter((d) => d.tipo === "orden_compra");
    const guias = docs.filter((d) => d.tipo === "guia_despacho");
    // Incluye factura_boleta y efectivo (flujo Cliente Particular), no solo
    // "factura". Si no, la columna "Factura / Boleta" mostraba "Pendiente"
    // aunque la boleta estuviera cargada.
    const facturas = docs.filter(
      (d) => d.tipo === "factura" || d.tipo === "factura_boleta" || d.tipo === "efectivo",
    );

    const cycles = [];

    // Para cada OC (con índice de grupo), busca guías derivadas, y para cada guía las facturas
    ocs.forEach((oc, ocIdx) => {
      const ocGroup = ocIdx; // índice del grupo de OC
      const guiasDeOc = guias.filter((g) => g.deriva_de_id === oc.id);
      if (guiasDeOc.length === 0) {
        const facturasDeOc = facturas.filter((f) => f.deriva_de_id === oc.id);
        if (facturasDeOc.length === 0) {
          cycles.push({ oc, guia: null, factura: null, ocGroup });
        } else {
          facturasDeOc.forEach((f) => cycles.push({ oc, guia: null, factura: f, ocGroup }));
        }
      } else {
        guiasDeOc.forEach((g) => {
          const facturasDeGuia = facturas.filter((f) => facturaCubreGuia(f, g.id));
          if (facturasDeGuia.length === 0) {
            cycles.push({ oc, guia: g, factura: null, ocGroup });
          } else {
            facturasDeGuia.forEach((f) => cycles.push({ oc, guia: g, factura: f, ocGroup }));
          }
        });
      }
    });

    // Guías huérfanas (sin OC asociada)
    let huerfanoGroup = ocs.length;
    const guiasUsadas = new Set(cycles.map((c) => c.guia?.id).filter(Boolean));
    for (const g of guias) {
      if (guiasUsadas.has(g.id)) continue;
      const facturasDeGuia = facturas.filter((f) => facturaCubreGuia(f, g.id));
      if (facturasDeGuia.length === 0) {
        cycles.push({ oc: null, guia: g, factura: null, ocGroup: huerfanoGroup });
      } else {
        facturasDeGuia.forEach((f) => cycles.push({ oc: null, guia: g, factura: f, ocGroup: huerfanoGroup }));
      }
      huerfanoGroup++;
    }

    // Facturas huérfanas (sin guía ni OC)
    const facturasUsadas = new Set(cycles.map((c) => c.factura?.id).filter(Boolean));
    for (const f of facturas) {
      if (facturasUsadas.has(f.id)) continue;
      cycles.push({ oc: null, guia: null, factura: f, ocGroup: huerfanoGroup++ });
    }

    if (soloFilas && (verSoloPorFacturar || verSoloParciales)) {
      const calzan = cycles.filter((c) =>
        (!verSoloPorFacturar || (c.guia && !c.factura && (!flagOc || c.oc))) &&
        (!verSoloParciales || (c.oc && ocConEntregaParcial(c.oc, docs))));
      // Si ninguna calza (no debería: la cotización pasó el filtro), se deja completa.
      if (calzan.length) cycles.splice(0, cycles.length, ...calzan);
    }

    if (cycles.length === 0) cycles.push({ oc: null, guia: null, factura: null, ocGroup: 0 });

    // Orden dentro de la cotización (pedido 2026-09-24): lo pendiente arriba.
    // Mismo espíritu que el orden entre cotizaciones: 0 = sin factura (falta
    // facturar) · 1 = factura con pago pendiente · 2 = pagada (o efectivo).
    // Se ordena por niveles (OC → guía → factura) para que las celdas
    // fusionadas por rowSpan sigan siendo contiguas: cada OC hereda el mejor
    // rango de sus ciclos, cada guía el de los suyos, y dentro de una guía
    // van primero las facturas pendientes. El orden original desempata.
    const rangoCiclo = (c) => {
      const f = c.factura;
      if (!f) return 0;
      if (f.tipo === "efectivo" || f.pagada) return 2;
      return 1;
    };
    const mejorPorClave = (clave) => {
      const m = new Map();
      cycles.forEach((c) => {
        const k = clave(c);
        const r = rangoCiclo(c);
        if (!m.has(k) || r < m.get(k)) m.set(k, r);
      });
      return m;
    };
    const rangoOc = mejorPorClave((c) => c.ocGroup);
    const rangoGuia = mejorPorClave((c) => `${c.ocGroup}|${c.guia?.id ?? "-"}`);
    const posGuia = new Map();
    cycles.forEach((c, i) => {
      const k = `${c.ocGroup}|${c.guia?.id ?? "-"}`;
      if (!posGuia.has(k)) posGuia.set(k, i);
    });
    cycles.forEach((c, i) => { c._orden = i; });
    cycles.sort((a, b) => {
      const ra = rangoOc.get(a.ocGroup), rb = rangoOc.get(b.ocGroup);
      if (ra !== rb) return ra - rb;
      if (a.ocGroup !== b.ocGroup) return a.ocGroup - b.ocGroup;
      const ka = `${a.ocGroup}|${a.guia?.id ?? "-"}`, kb = `${b.ocGroup}|${b.guia?.id ?? "-"}`;
      const ga = rangoGuia.get(ka), gb = rangoGuia.get(kb);
      if (ga !== gb) return ga - gb;
      if (ka !== kb) return posGuia.get(ka) - posGuia.get(kb);
      const fa = rangoCiclo(a), fb = rangoCiclo(b);
      if (fa !== fb) return fa - fb;
      return a._orden - b._orden;
    });

    // Marcar metadata + rowSpan para fusionar celdas (OC, Guía y Factura). Una
    // misma factura (mismo id) puede aparecer en varias filas (cuando cubre
    // varias guías): se fusiona en una sola celda igual que la OC. Las facturas
    // sin id (pendientes) usan una clave única por fila para no fusionarse.
    cycles.forEach((c, i) => {
      const ocKey = c.oc?.id ?? `null-${i}`;
      const guiaKey = c.guia?.id ?? `null-${i}`;
      const facturaKey = c.factura?.id ?? `null-${i}`;
      c.ocKey = ocKey;
      c.guiaKey = guiaKey;
      c.facturaKey = facturaKey;
    });

    // Calcular spans
    const ocCounts = {};
    const guiaCounts = {};
    const facturaCounts = {};
    cycles.forEach((c) => {
      ocCounts[c.ocKey] = (ocCounts[c.ocKey] || 0) + 1;
      guiaCounts[c.guiaKey] = (guiaCounts[c.guiaKey] || 0) + 1;
      facturaCounts[c.facturaKey] = (facturaCounts[c.facturaKey] || 0) + 1;
    });

    // Asignar índice de grupo de guía (0, 1, 2…) para alternar colores de fondo
    let guiaGroupIdx = -1;
    let prevGuiaKeyForGroup = null;
    cycles.forEach((c) => {
      if (c.guiaKey !== prevGuiaKeyForGroup) {
        guiaGroupIdx++;
        prevGuiaKeyForGroup = c.guiaKey;
      }
      c.guiaGroupIdx = guiaGroupIdx;
    });

    let prevOcKey = null;
    let prevGuiaKey = null;
    let prevFacturaKey = null;
    cycles.forEach((c, i) => {
      c.firstOfOc = c.ocKey !== prevOcKey;
      c.firstOfGuia = c.guiaKey !== prevGuiaKey;
      c.firstOfFactura = c.facturaKey !== prevFacturaKey;
      c.ocSpan = c.firstOfOc ? ocCounts[c.ocKey] : 0;
      c.guiaSpan = c.firstOfGuia ? guiaCounts[c.guiaKey] : 0;
      c.facturaSpan = c.firstOfFactura ? facturaCounts[c.facturaKey] : 0;
      c.cycleIdx = i;
      prevOcKey = c.ocKey;
      prevGuiaKey = c.guiaKey;
      prevFacturaKey = c.facturaKey;
    });

    return cycles;
  }

  // Tonos alternados de verde para cada grupo de guía dentro de la columna factura
  const FACTURA_BG_TONOS = ["#f0fdf4", "#dcfce7"];

  // Colores suaves para alternar grupos de OC dentro de la misma cotización
  const OC_GROUP_COLORS = [
    "#ffffff",
    "#fafbff",
  ];

  function cicloEstado(cycle) {
    const { oc, guia, factura } = cycle;
    if (oc && guia && factura) return "completo";
    if (oc && guia && !factura) return "falta_factura";
    if (oc && !guia && !factura) return "solo_oc";
    if (!oc && !guia && !factura) return "vacio";
    return "parcial";
  }

  const ESTADO_BG = {
    completo: "#f0fdf4",
    falta_factura: "#fefce8",
    solo_oc: "#eff6ff",
    parcial: "#fafafa",
    vacio: "#ffffff",
  };

  function getOrdenes(licId) {
    return getDocsForLic(licId).filter((d) => d.tipo === "orden_compra");
  }
  function getGuias(licId) {
    return getDocsForLic(licId).filter((d) => d.tipo === "guia_despacho");
  }
  // Información de despacho del Cliente Particular (empresa + N° seguimiento).
  function getInfoDespacho(licId) {
    return getDocsForLic(licId).filter((d) => d.tipo === "info_despacho")[0] || null;
  }
  function getFacturas(licId) {
    // Cliente particular: una "factura/boleta" y un pago en "efectivo" son
    // equivalentes al ciclo OC en el flujo público, así que los incluimos como
    // factura para que aparezcan en la columna "Factura/Boleta" cuando el
    // filtro es solo Cliente Particular.
    return getDocsForLic(licId).filter(
      (d) => d.tipo === "factura" || d.tipo === "factura_boleta" || d.tipo === "efectivo",
    );
  }
  function getComprobantes(licId) {
    return getDocsForLic(licId).filter((d) => d.tipo === "comprobante_pago");
  }
  // Respaldo adjuntado al forzar el cierre del ciclo (el más reciente si hay varios).
  function getCierreForzado(licId) {
    const docs = getDocsForLic(licId).filter((d) => d.tipo === "cierre_forzado");
    if (docs.length === 0) return null;
    return [...docs].sort((a, b) => Number(b.id) - Number(a.id))[0];
  }

  // Monto (neto) que aún falta despachar: suma de OC cargadas − suma de guías de
  // despacho cargadas. OC y guías guardan su monto neto. Si el ciclo se cerró
  // de forma forzada, el saldo por consumir queda en $0 (el valor que había al
  // momento del cierre quedó guardado en monto_forzado).
  // (2026-12-08 → 2026-12-10) El 8-12 pasó a «cotización − guías»; el 10-12,
  // a pedido de Ariel («déjalo como estaba antes»), volvió a OC − guías (neto).
  function montoPorConsumir(lic) {
    const sumaOC = getOrdenes(lic.id).reduce((acc, o) => acc + Number(o.monto || 0), 0);
    const sumaGuias = getGuias(lic.id).reduce((acc, g) => acc + Number(g.monto || 0), 0);
    return {
      hayOC: getOrdenes(lic.id).length > 0,
      sumaOC,
      sumaGuias,
      porConsumir: lic.ciclo_cerrado ? 0 : Math.round(sumaOC - sumaGuias),
      // Con cuánto saldo se cerró (registro; no se contabiliza). Sale de
      // monto_forzado y, en los cierres antiguos que no lo guardaron, de los
      // documentos.
      alCerrar: lic.ciclo_cerrado
        ? (Number(lic.monto_forzado || 0) > 0 ? Number(lic.monto_forzado) : Math.max(0, Math.round(sumaOC - sumaGuias)))
        : null,
    };
  }

  // Monto (neto) que ya se despachó y todavía no se facturó: la suma de las
  // guías de despacho sin factura asociada, la misma regla de la pestaña
  // Facturas y de la columna "Neto sin Facturar" del reporte. El cliente
  // particular no usa guías: está por facturar mientras no tenga su
  // factura/boleta (o pago en efectivo), por el neto cotizado. Un ciclo
  // cerrado a la fuerza ya no cuenta, igual que en Pendiente por Despachar.
  function montoPorFacturar(lic) {
    const vacio = { porFacturar: 0, guiasSinFactura: 0, pendiente: false };
    if (lic.ciclo_cerrado) return vacio;
    const facturas = getFacturas(lic.id);
    if (esParticular(lic)) {
      if (facturas.length > 0) return vacio;
      const neto =
        Number(lic.total_sin_iva || 0) || Math.round(Number(lic.total_con_iva || 0) / 1.19);
      return { porFacturar: Math.max(0, Math.round(neto)), guiasSinFactura: 0, pendiente: true };
    }
    const sinFactura = getGuias(lic.id).filter(
      (g) => !facturas.some((f) => facturaCubreGuia(f, g.id)),
    );
    return {
      porFacturar: Math.round(sinFactura.reduce((acc, g) => acc + Number(g.monto || 0), 0)),
      guiasSinFactura: sinFactura.length,
      pendiente: sinFactura.length > 0,
    };
  }

  /* ── Reporte de trazabilidad (Excel multi-hoja) ─────────────── */
  // Agregados por cotización. Son la base de las hojas "Resumen" y "Por
  // cotización". Los montos de licitacion_documentos se guardan NETOS (las
  // notas de crédito y las multas son la excepción: se digitan brutas), así
  // que el bruto se deriva ×1,19 con la misma aritmética de Seguimiento de
  // Pagos, para que ambos módulos muestren las mismas cifras.
  function agregadosCotizacion(lic) {
    const docs = getDocsForLic(lic.id);
    const ocs = docs.filter((d) => d.tipo === "orden_compra");
    const guias = docs.filter((d) => d.tipo === "guia_despacho");
    const facturas = docs.filter((d) => d.tipo === "factura" || d.tipo === "factura_boleta");
    // Una NC que perdió su factura (se eliminó) no descuenta: misma regla que Seguimiento de Pagos.
    const idsFacturas = new Set(facturas.map((f) => f.id));
    const notasCredito = docs.filter((d) => d.tipo === "nota_credito" && !esNotaSinSuFactura(d, (id) => idsFacturas.has(id)));
    const multas = docs.filter((d) => d.tipo === "multa");
    const pagos = docs.filter(
      (d) => d.tipo === "comprobante_pago" || d.tipo === "webpay" || d.tipo === "efectivo",
    );
    const suma = (arr) => arr.reduce((acc, d) => acc + Number(d.monto || 0), 0);

    const ocNeto = suma(ocs);
    const guiasNeto = suma(guias);
    const facturadoNeto = suma(facturas);
    const facturadoBruto = Math.round(facturadoNeto * 1.19);
    const ncBruto = suma(notasCredito);
    const multaBruto = suma(multas);
    // (2026-12-22) Con facturas, lo pagado y lo que falta salen de la cuenta de
    // Seguimiento de Pagos: sin la comisión de la tarjeta, la 606 y la 813
    // figuraban «Pagada» y a la vez con $341 y $4.786 por cobrar en el Excel.
    const cobro = cobroDeCotizacion(lic, docs);
    const pagadoBruto = cobro ? cobro.pagado : Math.round(suma(pagos) * 1.19);

    // Base a cobrar, en bruto: el cliente particular paga contra su
    // factura/boleta; el sector público paga contra la orden de compra.
    const esPart = esParticular(lic);
    const baseCobro = esPart
      ? facturadoBruto || Number(lic.total_con_iva || 0)
      : ocNeto > 0
      ? Math.round(ocNeto * 1.19)
      : Number(lic.total_con_iva || 0) || Math.round(Number(lic.total_sin_iva || 0) * 1.19);

    const ocsSinGuia = ocs.filter((oc) => !guias.some((g) => g.deriva_de_id === oc.id));
    const guiasSinFactura = guias.filter(
      (g) =>
        !docs.some(
          (f) =>
            (f.tipo === "factura" || f.tipo === "factura_boleta" || f.tipo === "efectivo") &&
            facturaCubreGuia(f, g.id),
        ),
    );
    const fechasFactura = facturas.map((f) => f.fecha_factura || "").filter(Boolean).sort();
    const atrasos = facturas.map((f) => Number(f.dias_atraso_pago || 0)).filter((n) => n > 0);
    const factoring = Array.from(
      new Set(facturas.map((f) => (f.factoring_empresa || "").trim()).filter(Boolean)),
    );

    return {
      ocs,
      guias,
      facturas,
      ocNeto,
      guiasNeto,
      facturadoNeto,
      facturadoBruto,
      ncBruto,
      multaBruto,
      pagadoBruto,
      baseCobro,
      // El cierre forzado congela el saldo: lo que quedaba pendiente al momento
      // de cerrar quedó guardado en monto_forzado.
      saldoPorConsumir: lic.ciclo_cerrado ? 0 : Math.round(ocNeto - guiasNeto),
      porCobrar: cobro ? cobro.porCobrar : Math.round(baseCobro - ncBruto - multaBruto - pagadoBruto),
      ocsSinGuia,
      guiasSinFactura,
      netoSinFacturar: suma(guiasSinFactura),
      ultimaFactura: fechasFactura.length ? fechasFactura[fechasFactura.length - 1] : "",
      diasAtrasoMax: atrasos.length ? Math.max(...atrasos) : "",
      cierre: getCierreForzado(lic.id),
      factoring: factoring.join(", "),
      tier: tierCicloDe(lic, docs),
    };
  }

  function nombreVendedor(lic) {
    const email = (lic.creado_por || "").trim().toLowerCase();
    return usuariosMap[email] || email || "";
  }

  // Hoja "Por cotización": una fila por cotización, con el saldo por consumir
  // y su desglose (OC neto, guías neto, qué falta despachar y qué falta cobrar).
  function filasPorCotizacion() {
    return dataOrdenada.map((lic) => {
      const a = agregadosCotizacion(lic);
      const nums = (arr) =>
        Array.from(
          new Set(arr.map((d) => String(d.numero || "").trim()).filter(Boolean)),
        ).join(", ");
      return {
        "ID Cotización": lic.id_licitacion || lic.id || "",
        "Cotización": lic.nombre || "",
        "Cliente": lic.nombre_entidad || "",
        "Comuna": lic.comuna || "",
        "Vendedor": nombreVendedor(lic),
        "Tipo de Cliente": lic.tipo_cliente || "",
        "Tipo de Compra": lic.tipo_compra || "",
        "Fecha Adjudicación": (lic.fecha_adjudicada || "").toString().slice(0, 10),
        "Estado del Ciclo": TIER_NOMBRE[a.tier] || "",
        "Estado de Entrega": lic.estado_entrega || "Preparación",
        "Monto Cotizado (bruto)": Number(lic.total_con_iva || 0),
        "N° OC": nums(a.ocs),
        "# OCs": a.ocs.length,
        "OC Neto": a.ocNeto,
        "# Guías": a.guias.length,
        "Guías Neto": a.guiasNeto,
        "Saldo por Consumir": a.saldoPorConsumir,
        "% Despachado": a.ocNeto > 0 ? a.guiasNeto / a.ocNeto : "",
        "OCs sin Guía": a.ocsSinGuia.length,
        "Guías sin Facturar": a.guiasSinFactura.length,
        "Neto sin Facturar": a.netoSinFacturar,
        "N° Factura": nums(a.facturas),
        "# Facturas": a.facturas.length,
        "Facturado Neto": a.facturadoNeto,
        "Facturado Bruto": a.facturadoBruto,
        "Última Factura": a.ultimaFactura,
        "Base a Cobrar (bruto)": a.baseCobro,
        "Notas de Crédito": a.ncBruto,
        "Multas": a.multaBruto,
        "Pagado (bruto)": a.pagadoBruto,
        "Por Cobrar": a.porCobrar,
        "Días de Atraso (máx)": a.diasAtrasoMax,
        "Factoring": a.factoring,
        "Ciclo Cerrado": lic.ciclo_cerrado ? "Sí" : "No",
        "Motivo Cierre Forzado": a.cierre ? a.cierre.numero || "" : "",
        "Saldo al Cerrar": lic.ciclo_cerrado ? Number(montoPorConsumir(lic).alCerrar || 0) : "",
      };
    });
  }

  // Hoja "Detalle por ciclo": una fila por ciclo OC → guía → factura, las
  // mismas que arma la tabla. Cuando un documento ocupa varias filas (una
  // factura que cubre varias guías, una OC con varias guías) su monto va solo
  // en la primera, igual que las celdas fusionadas en pantalla, para poder
  // sumar la columna sin duplicar.
  function filasPorCiclo() {
    const filas = [];
    dataOrdenada.forEach((lic) => {
      const a = agregadosCotizacion(lic);
      const vendedor = nombreVendedor(lic);
      // Saldo que le va quedando a cada OC a medida que se le cargan guías.
      const restanteOC = {};
      a.ocs.forEach((oc) => {
        restanteOC[oc.id] = Number(oc.monto || 0);
      });
      buildCycles(lic.id).forEach((c) => {
        const { oc, guia, factura } = c;
        if (guia && c.firstOfGuia && oc && restanteOC[oc.id] != null) {
          restanteOC[oc.id] = Math.round(restanteOC[oc.id] - Number(guia.monto || 0));
        }
        const netoFactura = factura ? Number(factura.monto || 0) : 0;
        filas.push({
          "ID Cotización": lic.id_licitacion || lic.id || "",
          "Cliente": lic.nombre_entidad || "",
          "Vendedor": vendedor,
          "Estado del Ciclo": TIER_NOMBRE[a.tier] || "",
          "N° OC": oc ? oc.numero || "S/N" : "PENDIENTE",
          "Fecha OC": oc ? (oc.fecha_oc || "").toString().slice(0, 10) : "",
          "OC Neto": oc && c.firstOfOc ? Number(oc.monto || 0) : "",
          "N° Guía": guia ? guia.numero || "S/N" : "PENDIENTE",
          "Fecha Guía": guia ? (guia.fecha_oc || guia.created_at || "").toString().slice(0, 10) : "",
          "Guía Neto": guia && c.firstOfGuia ? Number(guia.monto || 0) : "",
          "Saldo OC tras la Guía": oc ? restanteOC[oc.id] ?? "" : "",
          "Courier": guia ? guia.empresa_despacho || "" : "",
          "N° Seguimiento": guia ? guia.n_seguimiento || "" : "",
          "Observación Despacho": guia ? guia.observacion_despacho || "" : "",
          "N° Factura": factura ? factura.numero || "S/N" : "PENDIENTE",
          "Fecha Factura": factura ? (factura.fecha_factura || "").toString().slice(0, 10) : "",
          "Factura Neto": factura && c.firstOfFactura ? netoFactura : "",
          "Factura Bruto": factura && c.firstOfFactura ? Math.round(netoFactura * 1.19) : "",
          "Pagada": factura ? (factura.pagada ? "Sí" : "No") : "",
          "Banco de Pago": factura ? factura.banco_pago || "" : "",
          "Días de Atraso":
            factura && factura.dias_atraso_pago != null ? Number(factura.dias_atraso_pago) : "",
          "Factoring": factura ? factura.factoring_empresa || "" : "",
          "Comisión Factoring %":
            factura && factura.factoring_comision_pct != null
              ? Number(factura.factoring_comision_pct)
              : "",
          "Vencimiento Factoring": factura
            ? (factura.factoring_vencimiento || "").toString().slice(0, 10)
            : "",
        });
      });
    });
    return filas;
  }

  // Hoja "Saldo por consumir": el detalle de lo pendiente, ORDEN DE COMPRA
  // por orden de compra (pedido 2026-09-24). Cada fila es una OC de un ciclo
  // abierto con saldo distinto de cero: monto de la OC, las guías que se le
  // cargaron y lo que falta por despachar, con la antigüedad desde la OC.
  // Las guías cargadas sin OC asociada van en una fila propia por cotización
  // (saldo negativo) para que la suma de la hoja calce con el saldo por
  // cotización. Ordenada por saldo descendente.
  function filasSaldoPorOC() {
    const hoy = new Date();
    const dias = (fecha) => {
      const f = fecha ? new Date(String(fecha).slice(0, 10) + "T00:00:00") : null;
      if (!f || Number.isNaN(f.getTime())) return "";
      return Math.max(0, Math.round((hoy - f) / 86400000));
    };
    const nums = (arr) =>
      Array.from(new Set(arr.map((d) => String(d.numero || "").trim()).filter(Boolean))).join(", ");
    const filas = [];
    dataOrdenada.forEach((lic) => {
      if (lic.ciclo_cerrado) return;
      const a = agregadosCotizacion(lic);
      const vendedor = nombreVendedor(lic);
      const base = {
        "ID Cotización": lic.id_licitacion || lic.id || "",
        "Cotización": lic.nombre || "",
        "Cliente": lic.nombre_entidad || "",
        "Comuna": lic.comuna || "",
        "Vendedor": vendedor,
        "Tipo de Cliente": lic.tipo_cliente || "",
        "Tipo de Compra": lic.tipo_compra || "",
        "Estado del Ciclo": TIER_NOMBRE[a.tier] || "",
        "Estado de Entrega": lic.estado_entrega || "Preparación",
      };
      a.ocs.forEach((oc) => {
        const guiasOc = a.guias.filter((g) => g.deriva_de_id === oc.id);
        const ocNeto = Number(oc.monto || 0);
        const guiasNeto = guiasOc.reduce((acc, g) => acc + Number(g.monto || 0), 0);
        const saldo = Math.round(ocNeto - guiasNeto);
        if (saldo === 0) return;
        const fechasGuia = guiasOc
          .map((g) => (g.fecha_oc || g.created_at || "").toString().slice(0, 10))
          .filter(Boolean)
          .sort();
        const fechaOc = (oc.fecha_oc || oc.created_at || "").toString().slice(0, 10);
        filas.push({
          ...base,
          "N° OC": oc.numero || "S/N",
          "Fecha OC": fechaOc,
          "Días desde la OC": dias(fechaOc),
          "OC Neto": ocNeto,
          "OC Bruto": Math.round(ocNeto * 1.19),
          "# Guías de la OC": guiasOc.length,
          "N° Guías": nums(guiasOc),
          "Guías de la OC Neto": guiasNeto,
          "Última Guía": fechasGuia.length ? fechasGuia[fechasGuia.length - 1] : "",
          "Días sin Despachar": dias(fechasGuia.length ? fechasGuia[fechasGuia.length - 1] : fechaOc),
          "Saldo por Consumir": saldo,
          "Saldo por Consumir (bruto)": Math.round(saldo * 1.19),
          "% Despachado": ocNeto > 0 ? guiasNeto / ocNeto : "",
          "Situación": saldo < 0 ? "Despachado sobre la OC" : guiasOc.length === 0 ? "Sin despachos" : "Despacho parcial",
          "Observación OC": oc.descripcion || oc.observacion_despacho || "",
        });
      });
      const huerfanas = a.guias.filter((g) => !g.deriva_de_id || !a.ocs.some((oc) => oc.id === g.deriva_de_id));
      if (huerfanas.length > 0) {
        const neto = huerfanas.reduce((acc, g) => acc + Number(g.monto || 0), 0);
        if (Math.round(neto) !== 0) {
          filas.push({
            ...base,
            "N° OC": "SIN OC ASOCIADA",
            "Fecha OC": "",
            "Días desde la OC": "",
            "OC Neto": 0,
            "OC Bruto": 0,
            "# Guías de la OC": huerfanas.length,
            "N° Guías": nums(huerfanas),
            "Guías de la OC Neto": neto,
            "Última Guía": "",
            "Días sin Despachar": "",
            "Saldo por Consumir": -Math.round(neto),
            "Saldo por Consumir (bruto)": -Math.round(neto * 1.19),
            "% Despachado": "",
            "Situación": "Guías cargadas sin OC",
            "Observación OC": "",
          });
        }
      }
    });
    return filas.sort((x, y) => Number(y["Saldo por Consumir"]) - Number(x["Saldo por Consumir"]));
  }

  // Hoja "Pendiente por producto": el DETALLE del saldo por consumir, producto
  // a producto (pedido 2026-09-24). Para cada cotización abierta con saldo:
  // cantidad cotizada vs despachada según las líneas de sus guías en Bsale
  // (endpoint /bsale/pendiente-productos, una consulta para todo el lote) y
  // lo que falta por despachar valorizado al precio cotizado. Si Bsale no
  // está disponible para este usuario (no es admin) o falla, la hoja igual
  // sale con los ítems cotizados y la columna de despacho vacía.
  async function filasPendientePorProducto() {
    const abiertas = dataOrdenada
      .map((lic) => ({ lic, a: agregadosCotizacion(lic) }))
      .filter(({ lic, a }) => !lic.ciclo_cerrado && a.saldoPorConsumir !== 0);
    if (abiertas.length === 0) return { filas: [], meta: null };
    const ids = abiertas.map(({ lic }) => Number(lic.id));

    let cruce = null;
    try {
      cruce = await api.post("/bsale/pendiente-productos", { licitacion_ids: ids });
      if (!cruce?.disponible) cruce = null;
    } catch {
      cruce = null;
    }
    let filasBase = cruce?.filas || null;
    if (!filasBase) {
      // Sin Bsale: solo lo cotizado.
      try {
        const items = await api.post("/licitaciones/items/filter", {
          licitacion_ids: ids,
          fields: "licitacion_id,sku,producto,formato,cantidad,valor_unitario,costo",
        });
        filasBase = (Array.isArray(items) ? items : []).map((it) => ({
          licitacion_id: Number(it.licitacion_id),
          sku: it.sku || "",
          producto: it.producto || "",
          formato: it.formato || "",
          cotizada: Number(it.cantidad || 0),
          despachada: null,
          pendiente: null,
          sobre_despacho: null,
          valor_unitario: Number(it.valor_unitario || 0),
          costo: Number(it.costo || 0),
          en_cotizacion: true,
          guias: "",
        }));
      } catch {
        return { filas: [], meta: null };
      }
    }
    const porLic = new Map();
    filasBase.forEach((f) => {
      const k = Number(f.licitacion_id);
      if (!porLic.has(k)) porLic.set(k, []);
      porLic.get(k).push(f);
    });
    const nums = (arr) =>
      Array.from(new Set(arr.map((d) => String(d.numero || "").trim()).filter(Boolean))).join(", ");
    const conBsale = !!cruce;
    const filas = [];
    abiertas.forEach(({ lic, a }) => {
      const its = (porLic.get(Number(lic.id)) || []).slice().sort((x, y) => {
        const px = (x.pendiente ?? x.cotizada) * Number(x.valor_unitario || 0);
        const py = (y.pendiente ?? y.cotizada) * Number(y.valor_unitario || 0);
        return py - px;
      });
      const vendedor = nombreVendedor(lic);
      const totalCot = its.reduce(
        (acc, it) => acc + (it.en_cotizacion ? Number(it.cotizada || 0) * Number(it.valor_unitario || 0) : 0),
        0,
      );
      its.forEach((it) => {
        const vu = Number(it.valor_unitario || 0);
        const costo = Number(it.costo || 0);
        const cot = Number(it.cotizada || 0);
        const desp = it.despachada == null ? "" : Number(it.despachada || 0);
        const pend = it.pendiente == null ? "" : Number(it.pendiente || 0);
        let situacion = "";
        if (conBsale) {
          if (!it.en_cotizacion) situacion = "Despachado sin estar en la cotización";
          else if (Number(it.sobre_despacho || 0) > 0) situacion = "Despachado sobre lo cotizado";
          else if (pend === 0) situacion = "Despachado completo";
          else if (desp > 0) situacion = "Despacho parcial";
          else situacion = "Sin despachar";
        }
        filas.push({
          "ID Cotización": lic.id_licitacion || lic.id || "",
          "Cliente": lic.nombre_entidad || "",
          "Vendedor": vendedor,
          "Estado del Ciclo": TIER_NOMBRE[a.tier] || "",
          "Estado de Entrega": lic.estado_entrega || "Preparación",
          "N° OC": nums(a.ocs) || "PENDIENTE",
          "OC Neto": a.ocNeto,
          "Guías Neto": a.guiasNeto,
          "Saldo por Consumir de la Cotización": a.saldoPorConsumir,
          "SKU": it.sku || "",
          "Producto": it.producto || "",
          "Formato": it.formato || "",
          "Cantidad Cotizada": it.en_cotizacion ? cot : 0,
          "Cantidad Despachada": desp,
          "Cantidad Pendiente": pend,
          "Valor Unitario Neto": vu,
          "Total Neto": Math.round(cot * vu),
          "Despachado Neto": desp === "" ? "" : Math.round(desp * vu),
          "Pendiente Neto": pend === "" ? "" : Math.round(pend * vu),
          "% del Total Cotizado": totalCot > 0 && it.en_cotizacion ? (cot * vu) / totalCot : "",
          "Situación": situacion,
          "Guías (Bsale)": it.guias || "",
          "Costo Unitario": costo,
          "Costo Total": Math.round(cot * costo),
        });
      });
    });
    return {
      filas,
      meta: {
        conBsale,
        cotizaciones: abiertas.length,
        guiasConsultadas: cruce?.guias_consultadas ?? 0,
        guiasNoEncontradas: cruce?.guias_no_encontradas || [],
        guiasOmitidas: cruce?.guias_omitidas ?? 0,
      },
    };
  }

  // Hoja "Documentos": todos los documentos cargados, planos, incluidos los que
  // no aparecen en el ciclo (comprobantes, notas de crédito, multas, cierres).
  function filasDocumentos() {
    const filas = [];
    dataOrdenada.forEach((lic) => {
      const vendedor = nombreVendedor(lic);
      const docs = [...getDocsForLic(lic.id)].sort(
        (x, y) =>
          String(x.tipo || "").localeCompare(String(y.tipo || "")) || Number(x.id) - Number(y.id),
      );
      docs.forEach((d) => {
        const monto = Number(d.monto || 0);
        // Notas de crédito y multas se digitan brutas; el resto va neto.
        const digitadoBruto = d.tipo === "nota_credito" || d.tipo === "multa";
        filas.push({
          "ID Cotización": lic.id_licitacion || lic.id || "",
          "Cliente": lic.nombre_entidad || "",
          "Vendedor": vendedor,
          "Tipo de Documento": DOC_TIPO_LABEL[d.tipo] || d.tipo || "",
          "N° / Motivo": d.numero || "",
          "Fecha": (d.fecha_factura || d.fecha_oc || d.created_at || "").toString().slice(0, 10),
          "Monto Neto": digitadoBruto ? "" : monto,
          "Monto Bruto": digitadoBruto ? monto : Math.round(monto * 1.19),
          "Deriva del Documento": d.deriva_de_id ?? "",
          "Guías Cubiertas": Array.isArray(d.guias_ids) ? d.guias_ids.join(", ") : "",
          "Pagada": d.pagada == null ? "" : d.pagada ? "Sí" : "No",
          "Courier": d.empresa_despacho || "",
          "N° Seguimiento": d.n_seguimiento || "",
          "Banco de Pago": d.banco_pago || "",
          "Días de Atraso": d.dias_atraso_pago ?? "",
          "Factoring": d.factoring_empresa || "",
          "Comisión Factoring %": d.factoring_comision_pct ?? "",
          "Vencimiento Factoring": (d.factoring_vencimiento || "").toString().slice(0, 10),
          "Observación": d.observacion_despacho || d.descripcion || "",
          "Comentario Interno": d.comentario || "",
          "Subido por Cliente": d.subido_por_cliente ? "Sí" : "",
          "ID Documento": d.id,
          "Archivo": d.url_pdf || d.url || "",
        });
      });
    });
    return filas;
  }

  // Filtros activos en texto, para dejar constancia en el reporte de sobre qué
  // universo se calcularon los totales.
  function descripcionFiltros() {
    const f = [];
    if (filtroFechaDesde || filtroFechaHasta) {
      f.push([
        "Período de adjudicación",
        `${filtroFechaDesde || "sin inicio"} → ${filtroFechaHasta || "sin término"}`,
      ]);
    }
    if (filtroTipoCotizacion) f.push(["Tipo de cotización", filtroTipoCotizacion]);
    if (filtroTipoCompra.length > 0) f.push(["Tipo de compra", filtroTipoCompra.join(", ")]);
    if (filtroEstadoCiclo) f.push(["Estado de ciclo", filtroEstadoCiclo]);
    if (filtroId) f.push(["ID cotización contiene", filtroId]);
    if (filtroEntidad) f.push(["Cliente contiene", filtroEntidad]);
    if (filtroVendedor) f.push(["Vendedor", filtroVendedor]);
    if (filtroOC) f.push(["N° de OC contiene", filtroOC]);
    if (filtroGuia) f.push(["N° de guía de despacho contiene", filtroGuia]);
    if (filtroFactura) f.push(["N° de factura contiene", filtroFactura]);
    const flags = [flagOc && "OC", flagGuia && "Guía", flagFactura && "Factura"].filter(Boolean);
    if (flagSinDocs) f.push(["Documentos", "solo cotizaciones sin documentos"]);
    else if (flags.length > 0) f.push(["Tiene al menos", flags.join(" + ")]);
    if (f.length === 0) f.push(["Sin filtros", "todas las cotizaciones adjudicadas visibles"]);
    return f;
  }

  // Hoja "Resumen": totales del filtro actual, con el desglose por estado del
  // ciclo y por vendedor, y la explicación de cómo se calcula cada monto.
  function hojaResumen(XLSX, porCotizacion, porOC = [], porProducto = [], metaProd = null) {
    const total = (col) => porCotizacion.reduce((acc, r) => acc + (Number(r[col]) || 0), 0);
    const sumaDe = (filas, col) => filas.reduce((acc, r) => acc + (Number(r[col]) || 0), 0);

    // Saldo por consumir por antigüedad de la OC (solo saldos positivos: lo
    // que falta despachar; lo despachado sobre la OC va aparte).
    const ocConSaldo = porOC.filter((r) => Number(r["Saldo por Consumir"]) > 0);
    const porAntiguedad = TRAMOS_ANTIGUEDAD.map(([nombre, desde, hasta]) => {
      const filas = ocConSaldo.filter((r) => {
        const d = r["Días desde la OC"];
        if (desde == null) return d === "";
        return d !== "" && Number(d) >= desde && Number(d) <= hasta;
      });
      return [nombre, filas.length, sumaDe(filas, "Saldo por Consumir"), sumaDe(filas, "Saldo por Consumir (bruto)")];
    }).filter((fila) => fila[1] > 0);
    const sobreOC = porOC.filter((r) => Number(r["Saldo por Consumir"]) < 0);

    const clientes = Array.from(new Set(ocConSaldo.map((r) => r["Cliente"]).filter(Boolean)));
    const topClientes = clientes
      .map((c) => {
        const filas = ocConSaldo.filter((r) => r["Cliente"] === c);
        return [c, new Set(filas.map((r) => r["ID Cotización"])).size, filas.length, sumaDe(filas, "Saldo por Consumir")];
      })
      .sort((x, y) => y[3] - x[3])
      .slice(0, 15);

    const porTier = TIER_NOMBRE.map((nombre) => {
      const filas = porCotizacion.filter((r) => r["Estado del Ciclo"] === nombre);
      return [
        nombre,
        filas.length,
        sumaDe(filas, "Saldo por Consumir"),
        sumaDe(filas, "Por Cobrar"),
      ];
    }).filter((fila) => fila[1] > 0);

    const vendedores = Array.from(
      new Set(porCotizacion.map((r) => r["Vendedor"]).filter(Boolean)),
    ).sort((a, b) => a.localeCompare(b, "es"));
    const porVendedor = vendedores.map((v) => {
      const filas = porCotizacion.filter((r) => r["Vendedor"] === v);
      return [
        v,
        filas.length,
        sumaDe(filas, "OC Neto"),
        sumaDe(filas, "Saldo por Consumir"),
        sumaDe(filas, "Por Cobrar"),
      ];
    });

    const aoa = [
      ["REPORTE DE TRAZABILIDAD"],
      ["Generado", new Date().toLocaleString("es-CL")],
      ["Generado por", user?.email || ""],
      ["Cotizaciones en el reporte", porCotizacion.length],
      [],
      ["FILTROS APLICADOS"],
      ...descripcionFiltros(),
      [],
      ["MONTOS (CLP)"],
      ["Concepto", "Monto", "Cómo se calcula"],
      ["OC neto cargado", total("OC Neto"), "Suma del monto neto de las órdenes de compra"],
      ["Guías neto cargado", total("Guías Neto"), "Suma del monto neto de las guías de despacho"],
      [
        "SALDO POR CONSUMIR",
        total("Saldo por Consumir"),
        "OC neto − guías neto. Un ciclo cerrado a la fuerza queda en $0",
      ],
      [
        "Neto despachado sin facturar",
        total("Neto sin Facturar"),
        "Suma de las guías que todavía no tienen factura asociada",
      ],
      ["Facturado neto", total("Facturado Neto"), "Suma de facturas y boletas"],
      ["Facturado bruto", total("Facturado Bruto"), "Facturado neto × 1,19"],
      [
        "Base a cobrar (bruto)",
        total("Base a Cobrar (bruto)"),
        "Particular: su factura/boleta. Público: la OC. Ambas en bruto",
      ],
      [
        "Notas de crédito",
        total("Notas de Crédito"),
        "Descuentan del monto a cobrar (se digitan brutas)",
      ],
      ["Multas", total("Multas"), "Descuentan del monto a cobrar (se digitan brutas)"],
      ["Pagado (bruto)", total("Pagado (bruto)"), "Comprobantes, Webpay y efectivo × 1,19, más la comisión de la tarjeta y menos lo devuelto"],
      [
        "POR COBRAR",
        total("Por Cobrar"),
        "El saldo de cada factura sin pagar, igual que en Seguimiento de Pagos, más lo que falta facturar de la OC",
      ],
      [],
      ["SALDO POR CONSUMIR · DETALLE"],
      ["Órdenes de compra con saldo", ocConSaldo.length, 'Una fila por OC en la hoja "Saldo por consumir"'],
      ["Saldo por consumir (neto)", sumaDe(ocConSaldo, "Saldo por Consumir"), "Suma de las OC con saldo positivo"],
      ["Saldo por consumir (bruto)", sumaDe(ocConSaldo, "Saldo por Consumir (bruto)"), "Neto × 1,19"],
      ["OC sin ningún despacho", ocConSaldo.filter((r) => r["Situación"] === "Sin despachos").length, "OC cargadas que aún no tienen guía"],
      ["Despachado sobre la OC", -sumaDe(sobreOC, "Saldo por Consumir"), `${sobreOC.length} OC o guías sin OC con más despacho que orden`],
      [],
      ["PENDIENTE POR PRODUCTO (según guías en Bsale)"],
      ...(metaProd && metaProd.conBsale
        ? [
            ["Cotizaciones cruzadas", metaProd.cotizaciones, "Abiertas y con saldo por consumir"],
            ["Guías leídas en Bsale", metaProd.guiasConsultadas, "Se usan sus líneas para el despachado por producto"],
            ["Guías no encontradas en Bsale", metaProd.guiasNoEncontradas.length, metaProd.guiasNoEncontradas.slice(0, 20).join(", ")],
            ...(metaProd.guiasOmitidas > 0 ? [["Guías no consultadas (tope)", metaProd.guiasOmitidas, "Acota el filtro para cruzar todas"]] : []),
            ["Productos con pendiente", porProducto.filter((r) => Number(r["Cantidad Pendiente"]) > 0).length, "Filas con cantidad pendiente > 0"],
            ["Unidades pendientes", porProducto.reduce((acc, r) => acc + (Number(r["Cantidad Pendiente"]) || 0), 0), "Suma de cantidad cotizada − despachada"],
            ["Pendiente neto valorizado", sumaDe(porProducto, "Pendiente Neto"), "Cantidad pendiente × valor unitario cotizado"],
            ["Despachado sin estar en la cotización", porProducto.filter((r) => r["Situación"] === "Despachado sin estar en la cotización").length, "Productos que salieron en guías y no estaban cotizados"],
          ]
        : [["", "", metaProd ? "No se pudo consultar Bsale (solo administración): la hoja trae lo cotizado sin el despachado." : "Sin cotizaciones abiertas con saldo."]]),
      [],
      ["SALDO POR CONSUMIR POR ANTIGÜEDAD DE LA OC"],
      ["Tramo", "OC", "Saldo neto", "Saldo bruto"],
      ...porAntiguedad,
      [],
      ["CLIENTES CON MÁS SALDO POR CONSUMIR (top 15)"],
      ["Cliente", "Cotizaciones", "OC", "Saldo neto"],
      ...topClientes,
      [],
      ["POR ESTADO DEL CICLO"],
      ["Estado", "Cotizaciones", "Saldo por consumir", "Por cobrar"],
      ...porTier,
      [],
      ["POR VENDEDOR"],
      ["Vendedor", "Cotizaciones", "OC neto", "Saldo por consumir", "Por cobrar"],
      ...porVendedor,
      [],
      ["NOTAS"],
      [
        "",
        "Los montos de los documentos se guardan NETOS y el bruto se deriva ×1,19. Las notas de crédito y las multas son la excepción: se digitan brutas.",
      ],
      [
        "",
        'En "Detalle por ciclo", el monto de una OC, guía o factura que ocupa varias filas aparece solo en la primera, igual que las celdas fusionadas de la tabla, para poder sumar la columna sin duplicar.',
      ],
      [
        "",
        'El saldo por consumir de un ciclo cerrado a la fuerza queda en $0; lo que quedaba pendiente al cerrarlo está en la columna "Saldo al Cerrar".',
      ],
      [
        "",
        'La hoja "Saldo por consumir" desglosa el saldo OC por OC (ciclos abiertos, saldo distinto de $0): monto de la OC, guías cargadas, días desde la OC y desde la última guía. Las guías cargadas sin OC van en una fila "SIN OC ASOCIADA" con saldo negativo.',
      ],
      [
        "",
        'La hoja "Pendiente por producto" es el detalle del saldo: por cada cotización abierta con saldo, cada producto con su cantidad cotizada, la despachada según las líneas de sus guías en Bsale, la pendiente y su valor neto. Las guías se leen por número desde Bsale; una guía anulada o no encontrada no aporta despacho.',
      ],
    ];

    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws["!cols"] = [{ wch: 34 }, { wch: 18 }, { wch: 22 }, { wch: 20 }, { wch: 20 }];
    for (let r = 0; r < aoa.length; r++) {
      for (let c = 1; c < (aoa[r] || []).length; c++) {
        const cell = ws[XLSX.utils.encode_cell({ r, c })];
        if (cell && cell.t === "n") cell.z = "#,##0";
      }
    }
    return ws;
  }

  function hojaTabla(XLSX, filas) {
    const ws = XLSX.utils.json_to_sheet(filas);
    const cabeceras = Object.keys(filas[0] || {});
    ws["!cols"] = cabeceras.map((h) => ({ wch: Math.min(34, Math.max(11, h.length + 3)) }));
    const rango = XLSX.utils.decode_range(ws["!ref"] || "A1");
    // Filtro automático sobre los títulos, para poder acotar el detalle en Excel.
    // (Congelar paneles no sirve: la versión community de xlsx no lo escribe.)
    ws["!autofilter"] = { ref: ws["!ref"] || "A1" };
    for (let c = rango.s.c; c <= rango.e.c; c++) {
      const cabecera = cabeceras[c];
      const esMoneda = COLS_MONEDA.includes(cabecera);
      const esPorcentaje = cabecera === "% Despachado" || cabecera === "% del Total Cotizado";
      if (!esMoneda && !esPorcentaje) continue;
      for (let r = rango.s.r + 1; r <= rango.e.r; r++) {
        const cell = ws[XLSX.utils.encode_cell({ r, c })];
        if (cell && cell.t === "n") cell.z = esMoneda ? "#,##0" : "0.0%";
      }
    }
    return ws;
  }

  async function descargarReporte(formato) {
    const porCotizacion = filasPorCotizacion();
    if (porCotizacion.length === 0) {
      setToast({ type: "info", message: "No hay datos en el filtro actual para exportar." });
      return;
    }
    const ts = new Date().toISOString().slice(0, 10);
    const nombreArchivo = `trazabilidad_${ts}`;
    try {
      const XLSX = await import("xlsx");

      if (formato === "csv") {
        // El CSV no soporta hojas: se exporta el detalle por cotización.
        const csv = XLSX.utils.sheet_to_csv(XLSX.utils.json_to_sheet(porCotizacion), { FS: ";" });
        // BOM para que Excel detecte UTF-8.
        const blob = new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" });
        const link = document.createElement("a");
        link.href = URL.createObjectURL(blob);
        link.download = `${nombreArchivo}.csv`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(link.href);
        setToast({ type: "success", message: "CSV generado con el detalle por cotización." });
        return;
      }

      const porOC = filasSaldoPorOC();
      setToast({ type: "info", message: "Generando el reporte: leyendo las guías en Bsale para el pendiente por producto…" });
      const { filas: porProducto, meta: metaProd } = await filasPendientePorProducto();
      const porCiclo = filasPorCiclo();
      const documentos = filasDocumentos();
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, hojaResumen(XLSX, porCotizacion, porOC, porProducto, metaProd), "Resumen");
      XLSX.utils.book_append_sheet(wb, hojaTabla(XLSX, porCotizacion), "Por cotización");
      if (porOC.length > 0) {
        XLSX.utils.book_append_sheet(wb, hojaTabla(XLSX, porOC), "Saldo por consumir");
      }
      if (porProducto.length > 0) {
        XLSX.utils.book_append_sheet(wb, hojaTabla(XLSX, porProducto), "Pendiente por producto");
      }
      if (porCiclo.length > 0) {
        XLSX.utils.book_append_sheet(wb, hojaTabla(XLSX, porCiclo), "Detalle por ciclo");
      }
      if (documentos.length > 0) {
        XLSX.utils.book_append_sheet(wb, hojaTabla(XLSX, documentos), "Documentos");
      }
      XLSX.writeFile(wb, `${nombreArchivo}.xlsx`);
      setToast({
        type: "success",
        message: `Reporte generado: ${porCotizacion.length} cotizaciones, ${porOC.length} OC con saldo, ${porProducto.length} productos en el detalle del saldo${metaProd?.conBsale ? ` (${metaProd.guiasConsultadas} guías leídas en Bsale)` : ""}, ${porCiclo.length} ciclos, ${documentos.length} documentos.`,
      });
    } catch (err) {
      console.error(err);
      setToast({ type: "error", message: "No se pudo generar el reporte." });
    }
  }

  /* ── Open doc ──────────────────────────────────────────────── */
  async function abrirDocumento(doc) {
    if (!doc?.bucket || !doc?.storage_path) {
      // (2026-12-09) Emitido en Bsale pero sin PDF guardado: se abre el de Bsale en vez de no hacer nada.
      if (doc?.bsale_url) window.open(doc.bsale_url, "_blank", "noopener,noreferrer");
      else setToast({ type: "error", message: "Este documento no tiene archivo adjunto." });
      return;
    }
    try {
      const data = await api.get(`/licitaciones/storage/signed-url?bucket=${encodeURIComponent(doc.bucket)}&path=${encodeURIComponent(doc.storage_path)}`);

      if (!data?.signedUrl) {
        setToast({ type: "error", message: "No se pudo abrir el documento." });
        return;
      }
      window.open(data.signedUrl, "_blank", "noopener,noreferrer");
    } catch (error) {
      setToast({ type: "error", message: "No se pudo abrir el documento." });
    }
  }

  /* ── Upload factura ────────────────────────────────────────── */
  function iniciarUploadFactura(licId) {
    setUploadingFor(licId);
    setDocTipoUp("factura");
    setFacturaNumero("");
    setFacturaFecha(new Date().toISOString().slice(0, 10));
    setFacturaMonto("");
    setFacturaFile(null);
    setFacturaGuiaIds([]);
    setGuiaEmpresa("Starken");
    setGuiaSeguimiento("");
    setGuiaOcId("");
  }

  function cancelarUploadFactura() {
    setUploadingFor(null);
    setDocTipoUp("factura");
    setFacturaNumero("");
    setFacturaFecha("");
    setDocObservacionUp("");
    setFacturaMonto("");
    setFacturaFile(null);
    setFacturaGuiaIds([]);
    setGuiaEmpresa("Starken");
    setGuiaSeguimiento("");
    setGuiaOcId("");
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  // Lee el PDF seleccionado con la IA del backend y precarga los campos del
  // formulario (número, fecha, monto neto; en guías además courier y
  // seguimiento). El usuario revisa y confirma antes de guardar.
  async function leerDocumentoIA() {
    if (!facturaFile || leyendoIA || subiendoFactura) return;
    setLeyendoIA(true);
    try {
      const formData = new FormData();
      formData.append("file", facturaFile);
      const res = await api.postForm("/ia/extraer-documento", formData);
      const d = res?.datos || {};

      // Si el documento es de otro tipo que el seleccionado, lo ajustamos.
      const esGuiaDetectada = d.tipo_documento === "guia_despacho";
      const esFacturaDetectada = ["factura", "factura_boleta", "boleta"].includes(d.tipo_documento);
      if (esGuiaDetectada && docTipoUp !== "guia_despacho") setDocTipoUp("guia_despacho");
      if (esFacturaDetectada && docTipoUp !== "factura") setDocTipoUp("factura");

      if (d.numero) setFacturaNumero(String(d.numero));
      if (d.fecha) setFacturaFecha(d.fecha);
      if (esGuiaDetectada) {
        const emp = String(d.empresa_transporte || "").toLowerCase();
        if (emp.includes("starken")) setGuiaEmpresa("Starken");
        else if (emp.includes("blue")) setGuiaEmpresa("Blue Express");
        if (d.n_seguimiento) setGuiaSeguimiento(String(d.n_seguimiento));
      } else {
        const neto = d.monto_neto || (d.monto_total ? Math.round(d.monto_total / 1.19) : null);
        if (neto) setFacturaMonto(String(neto));
      }

      const partes = [];
      if (d.numero) partes.push(`N° ${d.numero}`);
      if (d.fecha) partes.push(d.fecha.split("-").reverse().join("-"));
      if (!esGuiaDetectada && (d.monto_neto || d.monto_total)) {
        partes.push(`$${Number(d.monto_neto || Math.round(d.monto_total / 1.19)).toLocaleString("es-CL")} neto`);
      }
      setToast({
        type: d.confianza === "baja" ? "info" : "success",
        message: partes.length
          ? `DamarIA leyó el documento: ${partes.join(" · ")}. Revisa y guarda.${d.confianza === "baja" ? " (A DamarIA le costó leerlo: verifica bien los datos.)" : ""}`
          : "DamarIA no encontró datos claros en el documento; complétalos a mano.",
      });
    } catch (e) {
      setToast({ type: "error", message: e?.message || "DamarIA no pudo leer el documento." });
    } finally {
      setLeyendoIA(false);
    }
  }

  async function subirFactura() {
    if (subiendoFactura || !uploadingFor) return;
    setToast(null);

    const file = facturaFile;
    if (!file) {
      setToast({ type: "error", message: "Debes seleccionar un PDF." });
      return;
    }

    const esPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
    if (!esPdf) {
      setToast({ type: "error", message: "Solo se permite subir archivos PDF." });
      return;
    }

    const esGuia = docTipoUp === "guia_despacho";

    if (esGuia) {
      // La guía de despacho deriva de una orden de compra de la cotización.
      const ocs = getOrdenes(uploadingFor);
      if (!guiaOcId || !ocs.find((d) => String(d.id) === String(guiaOcId))) {
        setToast({ type: "error", message: "Selecciona la orden de compra de la que deriva la guía." });
        return;
      }
      if (!facturaFecha) {
        setToast({ type: "error", message: "Debes ingresar la fecha de la guía." });
        return;
      }
    } else {
      // Factura: el monto neto es obligatorio.
      if (!facturaMonto || Number(facturaMonto) <= 0) {
        setToast({ type: "error", message: "Debes ingresar el monto neto de la factura." });
        return;
      }
      // Las guías son opcionales; si seleccionan, validamos que sean válidas.
      if (facturaGuiaIds.length > 0) {
        const guias = getGuias(uploadingFor);
        const todasValidas = facturaGuiaIds.every((gid) => {
          const docOrigen = guias.find((d) => String(d.id) === String(gid));
          return docOrigen && docOrigen.tipo === "guia_despacho";
        });
        if (!todasValidas) {
          setToast({ type: "error", message: "Alguna guía de despacho seleccionada no es válida." });
          return;
        }
      }
    }

    setSubiendoFactura(true);

    try {
      const ext = (file.name.split(".").pop() || "pdf").toLowerCase();
      const safeName = normalizarNombreArchivo(file.name.replace(/\.[^.]+$/, ""));
      const fileName = `${Date.now()}-${Math.random().toString(36).slice(2)}-${safeName}.${ext}`;
      const storagePath = `${uploadingFor}/${fileName}`;
      const bucket = esGuia ? "guia-despacho" : "factura";

      const formData = new FormData();
      formData.append("file", file);
      await api.postForm(`/licitaciones/storage/upload?bucket=${bucket}&path=${encodeURIComponent(storagePath)}`, formData);

      const esDespachoInterno = guiaEmpresa === "Despacho interno" || guiaEmpresa === "Entrega inmediata";
      const payload = esGuia
        ? {
            licitacion_id: Number(uploadingFor),
            tipo: "guia_despacho",
            numero: (facturaNumero || "").trim() || null,
            monto: null,
            fecha_oc: facturaFecha || null,
            deriva_de_id: Number(guiaOcId),
            empresa_despacho: guiaEmpresa,
            n_seguimiento: esDespachoInterno ? null : ((guiaSeguimiento || "").trim() || null),
            bucket,
            storage_path: storagePath,
            file_name: file.name,
            mime_type: file.type || "application/pdf",
            size_bytes: Number(file.size || 0),
          }
        : {
            licitacion_id: Number(uploadingFor),
            tipo: "factura",
            numero: (facturaNumero || "").trim() || null,
            // Monto NETO de la factura (opcional). Solo dígitos → entero.
            monto: facturaMonto ? Number(facturaMonto) : null,
            fecha_oc: null,
            fecha_factura: facturaFecha || null,
            // deriva_de_id = primera guía (compatibilidad); guias_ids = todas.
            deriva_de_id: facturaGuiaIds[0] ? Number(facturaGuiaIds[0]) : null,
            guias_ids: facturaGuiaIds.length ? facturaGuiaIds.map(Number) : null,
            bucket,
            storage_path: storagePath,
            file_name: file.name,
            mime_type: file.type || "application/pdf",
            size_bytes: Number(file.size || 0),
          };

      // (2026-11-26) Observación interna: sale en la columna «Observación».
      if (docObservacionUp.trim()) payload.comentario = docObservacionUp.trim();

      let creado = null;
      try {
        creado = await api.post("/licitaciones/documentos", payload);
      } catch (insErr) {
        await api.delete(`/licitaciones/storage/file?bucket=${bucket}&path=${encodeURIComponent(storagePath)}`);
        throw insErr;
      }

      // (2026-11-19) La guía que reemplaza a una ya avisada no vuelve a abrir la ventana de correo.
      const reemplazo = esGuia && creado?.aviso_correo === "reemplazo";
      setToast({
        type: "success",
        message: reemplazo
          ? "Guía de despacho cargada. Reemplaza a una guía que ya tuvo su aviso de envío: no se vuelve a pedir enviarla al cliente."
          : esGuia ? "Guía de despacho cargada correctamente." : "Factura cargada correctamente.",
      });
      const licIdActual = uploadingFor;
      cancelarUploadFactura();
      await refrescarDocumentosLic(licIdActual);
      // Al cargar una guía o una factura, avisar al detector de correos pendientes (abre la ventana para enviarla).
      window.dispatchEvent(new Event("correos:check"));
    } catch (e) {
      console.error("Error subiendo documento:", e);
      const detalle = [e?.code, e?.message].filter(Boolean).join(" - ");
      setToast({
        type: "error",
        message: detalle ? `No se pudo cargar el documento. ${detalle}` : "No se pudo cargar el documento.",
      });
    } finally {
      setSubiendoFactura(false);
    }
  }

  /* ── Delete factura ────────────────────────────────────────── */
  async function eliminarFactura(doc) {
    if (!doc?.id) return;
    setToast(null);

    // El backend se lleva las notas de crédito/débito de la factura (ver lib/notasSinFactura.js).
    let notas = [];
    try {
      const r = await api.delete(`/licitaciones/documentos/${doc.id}`);
      notas = Array.isArray(r?.notas) ? r.notas : [];
    } catch (errDb) {
      setToast({ type: "error", message: "No se pudo eliminar la factura." });
      return;
    }

    if (doc.bucket && doc.storage_path) {
      try {
        await api.delete(`/licitaciones/storage/file?bucket=${encodeURIComponent(doc.bucket)}&path=${encodeURIComponent(doc.storage_path)}`);
      } catch (e) {
        console.error("Error eliminando archivo de storage:", e);
      }
    }

    setToast({ type: "success", message: notas.length ? `Factura eliminada junto con ${textoNotas(notas)}.` : "Factura eliminada." });
    await refrescarDocumentosLic(doc.licitacion_id);
  }

  // Abre el modal para editar/agregar el monto neto de una factura ya cargada.
  function abrirEditarMonto(factura) {
    setEditFactura(factura);
    setEditMonto(factura?.monto ? String(Math.round(Number(factura.monto))) : "");
  }

  async function guardarMontoFactura() {
    if (!editFactura?.id) return;
    if (!editMonto || Number(editMonto) <= 0) {
      setToast({ type: "error", message: "Debes ingresar el monto neto de la factura." });
      return;
    }
    setGuardandoMonto(true);
    try {
      await api.put(`/licitaciones/documentos/${editFactura.id}`, { monto: Number(editMonto) });
      setToast({ type: "success", message: "Monto de la factura actualizado." });
      const licId = editFactura.licitacion_id;
      setEditFactura(null);
      setEditMonto("");
      await refrescarDocumentosLic(licId);
    } catch (e) {
      setToast({ type: "error", message: e?.message || "No se pudo actualizar el monto." });
    } finally {
      setGuardandoMonto(false);
    }
  }

  if (!cargando && !puedeVerTrazabilidad) {
    return (
      <div className="page">
        <div className="surface">
          <div className="surface-body" style={{ color: "var(--danger)" }}>
            Acceso restringido.
          </div>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="page">
        <div className="page-header">
          <h1 className="page-title">Trazabilidad</h1>
        </div>
        <p className="text-gray-500 text-sm mt-4">Cargando...</p>
      </div>
    );
  }


  /* (2026-09-24) Volver a ver todo sin ir borrando filtro por filtro. */
  const hayFiltros = filtroId !== "" || filtroEntidad !== "" || filtroVendedor !== "" || filtroOC !== "" || filtroGuia !== "" || filtroFactura !== "" || filtroFechaDesde !== "" || filtroFechaHasta !== "" || filtroTipoCotizacion !== "" || filtroTipoCompra.length > 0 || filtroEstadoCiclo !== "" || flagOc || flagGuia || flagFactura || flagSinDocs;
  function limpiarFiltros() {
    setFiltroId("");
    setFiltroEntidad("");
    setFiltroVendedor("");
    setFiltroOC("");
    setFiltroGuia("");
    setFiltroFactura("");
    setFiltroFechaDesde("");
    setFiltroFechaHasta("");
    setFiltroTipoCotizacion("");
    setFiltroTipoCompra([]);
    setFiltroEstadoCiclo("");
    setFlagOc(false);
    setFlagGuia(false);
    setFlagFactura(false);
    setFlagSinDocs(false);
  }

  return (
    <div className="page vista-compacta">
      {toast && <Toast type={toast.type} message={toast.message} onClose={() => setToast(null)} />}
      {guiaBsale && <ModalGuiaBsale {...guiaBsale} onCerrar={() => setGuiaBsale(null)} />}
      {despachoBsale && <ModalDespachoBsale {...despachoBsale} onCerrar={() => setDespachoBsale(null)} />}
      {emitirBoleta && (
        <DocumentoLibreBsale
          tipo="boleta"
          cotizacionId={emitirBoleta.licId}
          onCerrar={() => setEmitirBoleta(null)}
          onEmitida={(r) => {
            setToast({ type: "success", message: `${r.tipo === "boleta" ? "Boleta" : "Factura"} ${r.numero} emitida en Bsale${r.registrada ? " y registrada en la cotización." : "."}` });
            refrescarDocumentosLic(emitirBoleta.licId);
          }}
        />
      )}
      {emitirFactura && (
        <EmitirFacturaBsale
          licitacionId={emitirFactura.licId}
          guiaDocId={emitirFactura.guiaId}
          guiaDocIds={emitirFactura.guiaIds}
          onCerrar={() => setEmitirFactura(null)}
          onEmitida={(r) => {
            setToast({ type: "success", message: `Factura ${r.numero} emitida en Bsale${r.registrada ? " y registrada en la cotización." : "."}` });
            refrescarDocumentosLic(emitirFactura.licId);
          }}
        />
      )}

      {/* Header */}
      <div className="page-header" style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 16, flexWrap: "wrap" }}>
        <div>
          <h1 className="page-title">Trazabilidad de Facturación</h1>
          <p className="page-subtitle">
            {dataFiltrada.length} cotización{dataFiltrada.length !== 1 ? "es" : ""} adjudicada{dataFiltrada.length !== 1 ? "s" : ""}
          </p>
        </div>
        <div style={{ position: "relative" }}>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => setOpenDescargar((v) => !v)}
            style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
            disabled={dataFiltrada.length === 0}
          >
            <Download size={14} /> Descargar reporte <ChevronDown size={14} />
          </button>
          {openDescargar && (
            <div
              style={{
                position: "absolute",
                right: 0,
                marginTop: 4,
                background: "var(--surface, #fff)",
                border: "1px solid var(--border, #e2e8f0)",
                borderRadius: 8,
                boxShadow: "0 4px 12px rgba(0,0,0,0.08)",
                zIndex: 30,
                minWidth: 160,
              }}
              onMouseLeave={() => setOpenDescargar(false)}
            >
              <button
                type="button"
                onClick={() => { setOpenDescargar(false); descargarReporte("xlsx"); }}
                style={{ display: "block", width: "100%", textAlign: "left", padding: "8px 12px", background: "transparent", border: "none", cursor: "pointer", fontSize: 13 }}
              >
                Excel · 6 hojas
              </button>
              <button
                type="button"
                onClick={() => { setOpenDescargar(false); descargarReporte("csv"); }}
                style={{ display: "block", width: "100%", textAlign: "left", padding: "8px 12px", background: "transparent", border: "none", cursor: "pointer", fontSize: 13 }}
              >
                CSV · por cotización
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="pagos-tabs" role="tablist" aria-label="Vista de Trazabilidad">
        {[
          { value: "seguimiento", label: "Seguimiento", Icono: Workflow },
          { value: "facturas", label: "Facturas", Icono: Receipt },
          { value: "notas", label: "Notas", Icono: FileDiff },
        ].map((p) => (
          <button key={p.value} type="button" role="tab" aria-selected={pestanaTraz === p.value} className={pestanaTraz === p.value ? "activo" : ""} onClick={() => setPestanaTraz(p.value)}>
            <p.Icono size={15} />
            {p.label}
          </button>
        ))}
      </div>

      {pestanaTraz === "notas" ? (
        <NotasTrazabilidad
          lics={data}
          documentosMap={documentosMap}
          estadosBsale={estadosBsale}
          puedeEmitir={puedeEmitirBsale && !soloLectura}
          onRefrescar={(licId) => refrescarDocumentosLic(licId)}
          onAviso={(tipo, mensaje) => setToast({ type: tipo, message: mensaje })}
          onAbrirDocumento={abrirDocumento}
        />
      ) : pestanaTraz === "facturas" ? (
        <FacturasTrazabilidad
          lics={data}
          documentosMap={documentosMap}
          puedeEmitir={puedeEmitirBsale && !soloLectura}
          estadosBsale={estadosBsale}
          onRefrescar={(licId) => refrescarDocumentosLic(licId)}
          onAviso={(tipo, mensaje) => setToast({ type: tipo, message: mensaje })}
          onComentario={alGuardarComentario}
        />
      ) : (
      <>
      {/* Stats — totales de documentos creados dentro del filtro activo */}
      {(() => {
        const totalOCs = dataFiltrada.reduce((acc, l) => acc + getOrdenes(l.id).length, 0);
        const totalGuias = dataFiltrada.reduce((acc, l) => acc + getGuias(l.id).length, 0);
        const totalFacturas = dataFiltrada.reduce((acc, l) => acc + getFacturas(l.id).length, 0);
        // Pendiente por facturar = guías sin factura (neto) de ciclos abiertos,
        // con cuántas cotizaciones y guías lo componen.
        const porFacturar = dataFiltrada.reduce(
          (acc, l) => {
            const m = montoPorFacturar(l);
            if (!m.pendiente) return acc;
            return {
              monto: acc.monto + m.porFacturar,
              cotizaciones: acc.cotizaciones + 1,
              guias: acc.guias + m.guiasSinFactura,
            };
          },
          { monto: 0, cotizaciones: 0, guias: 0 },
        );
        // Pendiente por despachar = OC − guías, solo de ciclos NO cerrados (no forzados).
        const pendienteDespachar = dataFiltrada.reduce((acc, l) => {
          if (l.ciclo_cerrado) return acc;
          return acc + Math.max(0, montoPorConsumir(l).porConsumir);
        }, 0);
        return (
          <div className="stats-row stats-6">
            <div className="stat-card">
              <div className="stat-label">Cotizaciones</div>
              <div className="stat-value">{dataFiltrada.length}</div>
              <div className="stat-sub">adjudicadas</div>
            </div>
            <div className="stat-card">
              <div className="stat-label">Órdenes de Compra</div>
              <div className="stat-value" style={{ color: "#1d4ed8" }}>{totalOCs}</div>
              <div className="stat-sub">documentos</div>
            </div>
            <div className="stat-card">
              <div className="stat-label">Guías de Despacho</div>
              <div className="stat-value" style={{ color: "#7c3aed" }}>{totalGuias}</div>
              <div className="stat-sub">documentos</div>
            </div>
            <div className="stat-card">
              <div className="stat-label">Facturas</div>
              <div className="stat-value" style={{ color: "var(--success)" }}>{totalFacturas}</div>
              <div className="stat-sub">documentos</div>
            </div>
            <div className="stat-card">
              <div className="stat-label">Pendiente por Facturar</div>
              <div className="stat-value stat-value-money" style={{ color: "var(--warning)" }}>
                ${porFacturar.monto.toLocaleString("es-CL")}
              </div>
              <div className="stat-sub">
                {porFacturar.cotizaciones} {porFacturar.cotizaciones === 1 ? "cotización" : "cotizaciones"}
                {porFacturar.guias > 0
                  ? ` · ${porFacturar.guias} ${porFacturar.guias === 1 ? "guía" : "guías"} sin factura`
                  : " · sin factura"}
              </div>
            </div>
            <div className="stat-card">
              <div className="stat-label">Pendiente por Despachar</div>
              <div className="stat-value stat-value-money" style={{ color: "#0d9488" }}>
                ${pendienteDespachar.toLocaleString("es-CL")}
              </div>
              <div className="stat-sub">OC − guías · ciclos abiertos</div>
            </div>
          </div>
        );
      })()}

      {/* Filtros unificados — 2 filas */}
      <div
        style={{
          marginTop: 4,
          marginBottom: 20,
          padding: "18px 24px",
          backgroundColor: "#ffffff",
          border: "1px solid var(--border, #e5e7eb)",
          borderRadius: "10px",
          display: "flex",
          flexDirection: "column",
          gap: 16,
        }}
      >
        {/* Fila 1: búsquedas de texto. (2026-11-28) Con la de N° de guía son
            seis: van las seis en una línea si cada una alcanza 160 px (área de
            1050 px o más) y, si no, de a tres, para no dejar una sola huérfana
            abajo. En pantallas angostas vuelven a apilarse (mínimo 200 px). */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(clamp(calc((100% - 90px) / 6), calc((1050px - 100%) * 999), max(calc((100% - 36px) / 3), min(100%, 200px))), 1fr))",
            gap: 18,
          }}
        >
          <div>
            <label className="filter-label">ID Cotización</label>
            <input
              type="text"
              className="input"
              placeholder="Buscar ID..."
              value={filtroId}
              onChange={(e) => setFiltroId(e.target.value)}
              style={{ width: "100%" }}
            />
          </div>
          <div>
            <label className="filter-label">Entidad / Cliente</label>
            <input
              type="text"
              className="input"
              placeholder="Buscar entidad..."
              value={filtroEntidad}
              onChange={(e) => setFiltroEntidad(e.target.value)}
              style={{ width: "100%" }}
            />
          </div>
          <div>
            <label className="filter-label">Vendedor</label>
            <input
              type="text"
              className="input"
              placeholder="Buscar vendedor..."
              value={filtroVendedor}
              onChange={(e) => setFiltroVendedor(e.target.value)}
              style={{ width: "100%" }}
            />
          </div>
          <div>
            <label className="filter-label">N° Orden de Compra</label>
            <input
              type="text"
              className="input"
              placeholder="Buscar N° OC..."
              value={filtroOC}
              onChange={(e) => setFiltroOC(e.target.value)}
              style={{ width: "100%" }}
            />
          </div>
          <div>
            <label className="filter-label">N° Guía de Despacho</label>
            <input
              type="text"
              className="input"
              placeholder="Buscar N° Guía..."
              value={filtroGuia}
              onChange={(e) => setFiltroGuia(e.target.value)}
              style={{ width: "100%" }}
            />
          </div>
          <div>
            <label className="filter-label">
              {mostrarFacturaBoleta ? "N° Factura / Boleta" : "N° Factura"}
            </label>
            <input
              type="text"
              className="input"
              placeholder={mostrarFacturaBoleta ? "Factura o boleta..." : "Buscar N° Factura..."}
              value={filtroFactura}
              onChange={(e) => setFiltroFactura(e.target.value)}
              style={{ width: "100%" }}
            />
          </div>
        </div>

        {/* Separador sutil */}
        <div style={{ height: 1, backgroundColor: "#f1f5f9" }} />

        {/* Fila 2: período + tipo cotización + tipo compra + flags + limpiar.
            auto-fit: en pantallas chicas los filtros se apilan en vez de
            comprimirse en 5 columnas (pedido responsive 2026-09-04). */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 220px), 1fr))",
            gap: 18,
            alignItems: "end",
          }}
        >
          <div>
            <label className="filter-label">Período de adjudicación</label>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <DateFilter
                value={filtroFechaDesde}
                onChange={setFiltroFechaDesde}
                placeholder="Desde"
              />
              <span style={{ color: "var(--text-muted)", fontSize: 13 }}>→</span>
              <DateFilter
                value={filtroFechaHasta}
                onChange={setFiltroFechaHasta}
                placeholder="Hasta"
                minDate={filtroFechaDesde ? new Date(`${filtroFechaDesde}T00:00:00`) : null}
              />
            </div>
          </div>

          <div>
            <label className="filter-label">Tipo de Cotización</label>
            <DropdownSelect
              value={filtroTipoCotizacion}
              onChange={setFiltroTipoCotizacion}
              minWidth={200}
              style={{ width: "100%" }}
              options={[{ value: "", label: "Todas" }, ...opcionesTipoCotizacion.map((t) => ({ value: t, label: t }))]}
            />
          </div>

          <div style={{ position: "relative" }} ref={tipoCompraRef}>
            <label className="filter-label">Tipo de Compra</label>
            <button
              type="button"
              className="dropdown-trigger"
              onClick={() => setOpenTipoCompra((v) => !v)}
              style={{ width: "100%", height: 36 }}
            >
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {textoTipoCompra}
              </span>
              <ChevronDown size={14} style={{ flexShrink: 0, opacity: 0.6 }} />
            </button>
            {openTipoCompra && (
              <div className="dropdown-menu">
                <div className="dropdown-menu-header">
                  <button
                    className="btn btn-sm btn-secondary"
                    onClick={() => setFiltroTipoCompra([...opcionesTipoCompra])}
                  >
                    Todos
                  </button>
                  <button
                    className="btn btn-sm btn-secondary"
                    onClick={() => setFiltroTipoCompra([])}
                  >
                    Limpiar
                  </button>
                </div>
                <div className="dropdown-menu-body">
                  {opcionesTipoCompra.map((op) => (
                    <label key={op} className="dropdown-option">
                      <input
                        type="checkbox"
                        checked={filtroTipoCompra.includes(op)}
                        onChange={(e) => {
                          if (e.target.checked) setFiltroTipoCompra((prev) => [...prev, op]);
                          else setFiltroTipoCompra((prev) => prev.filter((x) => x !== op));
                        }}
                      />
                      {op}
                    </label>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div>
            <label className="filter-label">Estado de ciclo</label>
            <DropdownSelect
              value={filtroEstadoCiclo}
              onChange={setFiltroEstadoCiclo}
              minWidth={200}
              style={{ width: "100%" }}
              options={[
                { value: "", label: "Todos" },
                { value: "preparacion", label: "En preparación" },
                { value: "entregado", label: "Entregado" },
                { value: "parcial", label: "Entrega parcial (OC con saldo)" },
                { value: "forzado", label: "Cierre forzado" },
              ]}
            />
          </div>

          <div>
            <label className="filter-label" title="Cada botón marcado exige que la cotización tenga ese documento. «Guía» marcada con «Factura» sin marcar muestra solo las guías que todavía no tienen factura (lo que falta facturar)">Filtrar por documentos</label>
            <div style={{ display: "flex", gap: 6 }}>
              {[
                { key: "oc", label: "OC", value: flagOc, set: (v) => { setFlagOc(v); if (v) setFlagSinDocs(false); }, color: "#1d4ed8", bg: "#dbeafe" },
                { key: "guia", label: "Guía", value: flagGuia, set: (v) => { setFlagGuia(v); if (v) setFlagSinDocs(false); }, color: "#b45309", bg: "#fef3c7" },
                { key: "factura", label: esSoloClienteParticular ? "Factura / Boleta" : "Factura", value: flagFactura, set: (v) => { setFlagFactura(v); if (v) setFlagSinDocs(false); }, color: "#15803d", bg: "#dcfce7" },
                { key: "sindocs", label: "Sin docs", value: flagSinDocs, set: (v) => { setFlagSinDocs(v); if (v) { setFlagOc(false); setFlagGuia(false); setFlagFactura(false); } }, color: "#475569", bg: "#e2e8f0" },
              ]
                .filter((b) => !esSoloClienteParticular || b.key === "factura" || b.key === "sindocs")
                .map(({ label, value, set, color, bg }) => (
                <button
                  key={label}
                  type="button"
                  onClick={() => set(!value)}
                  style={{
                    flex: 1,
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 4,
                    padding: "8px 10px",
                    borderRadius: "6px",
                    border: value ? `1.5px solid ${color}` : "1px solid #d1d5db",
                    backgroundColor: value ? bg : "#ffffff",
                    color: value ? color : "#64748b",
                    fontSize: "12px",
                    fontWeight: 600,
                    cursor: "pointer",
                    transition: "all 0.15s ease",
                    justifyContent: "center",
                    height: 36,
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                  }}
                >
                  {value && <span style={{ fontSize: 11, lineHeight: 1 }}>✓</span>}
                  {label}
                </button>
              ))}
            </div>
            {/* (2026-11-26) Qué se está viendo cuando el filtro recorta las filas. */}
            {verSoloPorFacturar && (
              <div className="aviso-por-facturar" style={{ fontSize: 11.5, color: "#b45309", fontWeight: 600, marginTop: 4, lineHeight: 1.3 }}>
                Solo guías sin factura (por facturar).
              </div>
            )}
          </div>

          {/* (2026-10-22) Un solo «Limpiar filtros»: antes convivían el botón
              antiguo (solo con filtros aplicados) y el compartido, y se veían
              los dos a la vez. El compartido queda a la derecha de la fila y
              también limpia las casillas de documentos. */}
          <div style={{ display: "flex", justifyContent: "flex-end", alignItems: "end" }}>
            <BotonLimpiarFiltros hay={hayFiltros} onLimpiar={limpiarFiltros} />
          </div>
        </div>
      </div>

      {/* Table */}
      <div
        className="table-wrap"
        style={{
          boxShadow: "0 1px 3px rgba(15, 23, 42, 0.04), 0 0 0 1px rgba(15, 23, 42, 0.04)",
          borderRadius: 10,
          overflow: "hidden",
        }}
      >
        <div className="table-scroll" style={{ maxHeight: "calc(100vh - 240px)" }}>
          <table className="data-table trazabilidad-table table-fit">
            <thead>
              <tr>
                <th
                  onClick={() => toggleSort("entidad")}
                  style={{ cursor: "pointer", userSelect: "none", width: esSoloClienteParticular ? "26%" : "17.5%", textAlign: "left" }}
                >
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                    Cotización / Cliente <SortIcon col="entidad" />
                  </span>
                </th>
                <th
                  onClick={() => toggleSort("monto")}
                  style={{ cursor: "pointer", userSelect: "none", textAlign: "right", width: "10.5%" }}
                >
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 4, justifyContent: "flex-end" }}>
                    Saldo por consumir <SortIcon col="monto" />
                  </span>
                </th>
                {!esSoloClienteParticular && (
                  <>
                    <th style={{ width: "12%", textAlign: "left" }}>Orden de Compra</th>
                    <th style={{ width: "12%", textAlign: "left" }}>Guía Despacho</th>
                  </>
                )}
                <th
                  onClick={() => toggleSort("factura")}
                  style={{ width: esSoloClienteParticular ? "15%" : "12%", textAlign: "left", cursor: "pointer", userSelect: "none" }}
                  title="Ordenar por avance del ciclo: sin factura y pago pendiente primero, pagadas al final"
                >
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                    {esSoloClienteParticular ? "Factura / Boleta" : "Factura"} <SortIcon col="factura" />
                  </span>
                </th>
                {esSoloClienteParticular && (
                  <th style={{ width: esSoloClienteParticular ? "14%" : "12%", textAlign: "left" }}>Comprobante</th>
                )}
                <th style={{ width: esSoloClienteParticular ? "12%" : "11%", textAlign: "left" }}>Tracking Envío</th>
                {/* (2026-11-26) Observaciones internas de la OC, las guías y las facturas de la cotización. */}
                <th style={{ width: esSoloClienteParticular ? "13%" : "12%", textAlign: "left", whiteSpace: "nowrap" }} title="Observaciones internas de los documentos de la cotización (no van a Bsale ni al cliente)">Observación</th>
                <th style={{ textAlign: "right", width: esSoloClienteParticular ? "15%" : "15%" }}>Acción</th>
              </tr>
            </thead>
            <tbody>
              {dataFiltrada.length === 0 ? (
                <tr>
                  <td colSpan={esSoloClienteParticular ? 7 : 8} style={{ textAlign: "center", padding: "60px 0", color: "var(--text-muted)" }}>
                    No hay cotizaciones adjudicadas que coincidan con los filtros.
                  </td>
                </tr>
              ) : (
                dataOrdenada.flatMap((lic) => {
                  const cycles = buildCycles(lic.id, true);
                  const guias = getGuias(lic.id);
                  const emailCreador = (lic.creado_por || "").trim().toLowerCase();
                  const nombreCreador = usuariosMap[emailCreador] || emailCreador;

                  return cycles.map((cycle, idx) => {
                    const isFirstRow = idx === 0;
                    const { oc, guia, factura, firstOfOc, firstOfGuia, ocSpan, guiaSpan, firstOfFactura, facturaSpan } = cycle;

                    const hoverBg = "#f0fdfd";
                    const sameLic = hoverChain?.licId === lic.id;

                    // Una celda se ilumina si pertenece a la cadena activa.
                    // Reglas según el TIPO de hover:
                    //  - "cot": resalta toda la cotización
                    //  - "oc": resalta esa OC + sus guías + sus facturas
                    //  - "guia": resalta esa guía + parent OC + sus facturas
                    //  - "factura": resalta esa factura + parent guía + parent OC
                    let hoverCotizacion = false, hoverOc = false, hoverGuia = false, hoverFactura = false;
                    if (sameLic) {
                      hoverCotizacion = true;
                      const t = hoverChain.type;
                      if (t === "cot") {
                        hoverOc = true; hoverGuia = true; hoverFactura = true;
                      } else if (t === "oc") {
                        hoverOc = hoverChain.ocKey === cycle.ocKey;
                        hoverGuia = hoverOc;     // todas las guías del OC
                        hoverFactura = hoverOc;  // todas las facturas del OC
                      } else if (t === "guia") {
                        hoverOc = hoverChain.ocKey === cycle.ocKey;
                        hoverGuia = hoverChain.guiaKey === cycle.guiaKey;
                        hoverFactura = hoverGuia; // todas las facturas de la guía
                      } else if (t === "factura") {
                        // Una factura puede cubrir varias guías (guias_ids). Al
                        // resaltarla se iluminan TODAS las guías que comparten esa
                        // misma factura, no solo la primera de la celda fusionada.
                        const enFactura = hoverChain.facturaKey != null && cycle.facturaKey === hoverChain.facturaKey;
                        hoverOc = hoverChain.ocKey === cycle.ocKey;
                        hoverGuia = enFactura;
                        hoverFactura = enFactura;
                      }
                    }

                    return (
                      <tr
                        key={`${lic.id}-${idx}`}
                        style={{
                          borderTop: isFirstRow ? "1px solid #e5e7eb" : undefined,
                        }}
                      >
                        {/* Cotización + Cliente + Vendedor combinados */}
                        {isFirstRow && (
                          <td
                            rowSpan={cycles.length}
                            onMouseEnter={() => setHoverChain({ type: "cot", licId: lic.id })}
                            onMouseLeave={clearHover}
                            style={{ verticalAlign: "middle", backgroundColor: hoverCotizacion ? hoverBg : undefined }}
                          >
                            <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
                              <div
                                style={{
                                  flexShrink: 0,
                                  width: 36,
                                  height: 36,
                                  borderRadius: "50%",
                                  background: "linear-gradient(135deg, #28aeb1, #1e8a8d)",
                                  color: "white",
                                  display: "flex",
                                  alignItems: "center",
                                  justifyContent: "center",
                                  fontWeight: 600,
                                  fontSize: "13px",
                                }}
                                title={nombreCreador}
                              >
                                {(nombreCreador || "?").charAt(0).toUpperCase()}
                              </div>
                              <div style={{ minWidth: 0, flex: 1 }}>
                                <Link
                                  to={`/detalle/${lic.id}`}
                                  className="table-link"
                                  style={{ fontWeight: 600, fontSize: "13px" }}
                                >
                                  #{lic.id}
                                </Link>
                                {lic.id_licitacion && (
                                  <span style={{ color: "var(--text-muted)", fontSize: "11px", marginLeft: 6 }}>
                                    {lic.id_licitacion}
                                  </span>
                                )}
                                <div style={{ fontWeight: 500, fontSize: "13px", marginTop: 1, color: "#1f2937" }}>
                                  {lic.nombre_entidad || "—"}
                                </div>
                                <div style={{ color: "var(--text-muted)", fontSize: "11px", marginTop: 1 }}>
                                  {lic.comuna && <span>{lic.comuna}</span>}
                                  {lic.comuna && nombreCreador && <span> · </span>}
                                  {nombreCreador && <span>{nombreCreador}</span>}
                                  {cycles.length > 1 && <span> · {cycles.length} ciclos</span>}
                                </div>
                              </div>
                            </div>
                          </td>
                        )}

                        {/* Monto + comparación con las OC (#15) */}
                        {isFirstRow && (
                          <td
                            rowSpan={cycles.length}
                            onMouseEnter={() => setHoverChain({ type: "cot", licId: lic.id })}
                            onMouseLeave={clearHover}
                            style={{ verticalAlign: "middle", textAlign: "right", whiteSpace: "nowrap", fontSize: "13px", backgroundColor: hoverCotizacion ? hoverBg : undefined }}
                          >
                            {(() => {
                              const m = montoPorConsumir(lic);
                              if (!m.hayOC) {
                                return <div style={{ fontWeight: 600, color: "#94a3b8" }}>—</div>;
                              }
                              const color = m.porConsumir > 0
                                ? "#b45309"
                                : m.porConsumir < 0
                                ? "#dc2626"
                                : "#16a34a";
                              return (
                                <>
                                  <div style={{ fontWeight: 700, color }}>
                                    ${m.porConsumir.toLocaleString("es-CL")}
                                  </div>
                                  <div
                                    style={{
                                      marginTop: 4,
                                      paddingTop: 4,
                                      borderTop: "1px solid #f1f5f9",
                                      fontWeight: 400,
                                      fontSize: "11px",
                                      lineHeight: 1.35,
                                      color: "#94a3b8",
                                      whiteSpace: "normal",
                                      overflowWrap: "anywhere",
                                    }}
                                    title="OC cargadas (neto) menos guías de despacho cargadas (neto)"
                                  >
                                    <div>OC neto ${m.sumaOC.toLocaleString("es-CL")}</div>
                                    <div>Guías neto ${m.sumaGuias.toLocaleString("es-CL")}</div>
                                    {lic.ciclo_cerrado && (
                                      <div style={{ color: "#b91c1c", fontWeight: 600 }} title="Ciclo cerrado de forma forzada: el saldo por consumir se contabiliza en $0. Queda el registro de con cuánto se cerró.">
                                        Cierre forzado · se cerró con ${Number(m.alCerrar || 0).toLocaleString("es-CL")}
                                      </div>
                                    )}
                                  </div>
                                </>
                              );
                            })()}
                          </td>
                        )}

                        {/* Orden de Compra */}
                        {!esSoloClienteParticular && firstOfOc && (
                          <td
                            rowSpan={ocSpan}
                            onMouseEnter={() => setHoverChain({ type: "oc", licId: lic.id, ocKey: cycle.ocKey })}
                            onMouseLeave={clearHover}
                            style={{
                              verticalAlign: "middle",
                              borderLeft: "1px solid #e5e7eb",
                              backgroundColor: hoverOc ? hoverBg : undefined,
                            }}
                          >
                            {oc ? (() => {
                              const tieneGuia = getDocsForLic(lic.id).some(
                                (d) => d.tipo === "guia_despacho" && d.deriva_de_id === oc.id
                              );
                              return (
                                <div>
                                  <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: "2px 6px" }}>
                                    <span style={{ fontWeight: 500, color: "#1f2937", overflowWrap: "anywhere" }}>{oc.numero || "S/N"}</span>
                                    <button
                                      type="button"
                                      onClick={() => abrirDocumento(oc)}
                                      style={{ background: "none", border: "none", cursor: "pointer", color: "var(--primary)", padding: 0 }}
                                      title="Ver PDF"
                                    >
                                      <Eye size={13} />
                                    </button>
                                    <BotonComentarioDocumento
                                      documentoId={oc.id}
                                      comentario={oc.comentario}
                                      comentarioAt={oc.comentario_at}
                                      comentarioPor={oc.comentario_por}
                                      nombreDocumento={`la orden de compra${oc.numero ? ` N° ${oc.numero}` : ""}`}
                                      onGuardado={(r) => alGuardarComentario(lic.id, r)}
                                    />
                                    {oc.numero && (
                                      <button
                                        type="button"
                                        onClick={() => setDespachoBsale({ ocNumero: oc.numero, ocMonto: Number(oc.monto || 0), ocFecha: oc.fecha_oc || null, cliente: lic.nombre_entidad || "", licId: lic.id })}
                                        style={{ background: "none", border: "none", cursor: "pointer", color: "#c2570c", padding: 0 }}
                                        title="Cuánto falta por despachar según las guías emitidas en Bsale"
                                      >
                                        <Truck size={13} />
                                      </button>
                                    )}
                                  </div>
                                  {/* (2026-10-14) El neto de la OC a la vista. */}
                                  {Number(oc.monto) > 0 && (
                                    <div className="neto-doc" style={{ fontSize: 11, fontWeight: 700, color: "#0f766e", whiteSpace: "nowrap" }}>Neto ${Math.round(Number(oc.monto)).toLocaleString("es-CL")}</div>
                                  )}
                                  <div style={{ color: "var(--text-muted)", fontSize: "11px" }}>
                                    {oc.fecha_oc
                                      ? formatearFechaCorta(oc.fecha_oc)
                                      : <span style={{ fontStyle: "italic", color: "#cbd5e1" }}>Sin fecha</span>}
                                  </div>
                                  {!tieneGuia && oc.fecha_oc && (
                                    <SLABadge fechaOc={oc.fecha_oc} />
                                  )}
                                </div>
                              );
                            })() : (
                              <span style={{ color: "var(--text-muted)" }}>—</span>
                            )}
                          </td>
                        )}

                        {/* Guía de Despacho */}
                        {!esSoloClienteParticular && firstOfGuia && (
                          <td
                            rowSpan={guiaSpan}
                            onMouseEnter={() => setHoverChain({ type: "guia", licId: lic.id, ocKey: cycle.ocKey, guiaKey: cycle.guiaKey })}
                            onMouseLeave={clearHover}
                            style={{
                              verticalAlign: "middle",
                              borderLeft: "1px solid #e5e7eb",
                              backgroundColor: hoverGuia ? hoverBg : undefined,
                            }}
                          >
                            {guia ? (
                              <div>
                                <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 6 }}>
                                  <span style={{ fontWeight: 500, color: "#1f2937" }}>{guia.numero || "S/N"}</span>
                                  <button
                                    type="button"
                                    onClick={() => abrirDocumento(guia)}
                                    style={{ background: "none", border: "none", cursor: "pointer", color: "var(--primary)", padding: 0 }}
                                    title="Ver PDF"
                                  >
                                    <Eye size={13} />
                                  </button>
                                  {guia.numero && (
                                    <button
                                      type="button"
                                      onClick={() => setGuiaBsale({ numero: guia.numero, ocNumero: oc?.numero || null, cliente: lic.nombre_entidad || "" })}
                                      style={{ background: "none", border: "none", cursor: "pointer", color: "#c2570c", padding: 0 }}
                                      title="Ver los productos despachados (guía emitida en Bsale)"
                                    >
                                      <Package size={13} />
                                    </button>
                                  )}
                                  <BotonComentarioDocumento
                                    documentoId={guia.id}
                                    comentario={guia.comentario}
                                    comentarioAt={guia.comentario_at}
                                    comentarioPor={guia.comentario_por}
                                    nombreDocumento={`la guía${guia.numero ? ` N° ${guia.numero}` : ""}`}
                                    onGuardado={(r) => alGuardarComentario(lic.id, r)}
                                  />
                                </div>
                                {/* (2026-10-14) El neto de la guía a la vista. */}
                                {Number(guia.monto) > 0 && (
                                  <div className="neto-doc" style={{ fontSize: 11, fontWeight: 700, color: "#0f766e", whiteSpace: "nowrap" }}>Neto ${Math.round(Number(guia.monto)).toLocaleString("es-CL")}</div>
                                )}
                                <div style={{ color: "var(--text-muted)", fontSize: "11px" }}>
                                  {(guia.fecha_oc || guia.created_at)
                                    ? formatearFechaCorta(guia.fecha_oc || guia.created_at)
                                    : ""}
                                </div>
                                <EstadoBsaleBadge estado={estadosBsale?.[guia.id]} style={{ marginTop: 2 }} />
                                {/* (2026-12-03) Despacho interno: el documento «Recepción Conforme» que firma el cliente.
                                    Va en esta columna, junto a su guía (corrección de Ariel: no en «Tracking Envío»). */}
                                <RecepcionConformeGuia
                                  guia={guia}
                                  docs={getDocsForLic(lic.id)}
                                  soloLectura={soloLectura}
                                  onCambio={() => refrescarDocumentosLic(lic.id)}
                                  onAviso={setToast}
                                />
                              </div>
                            ) : (
                              <span style={{ color: "var(--text-muted)" }}>—</span>
                            )}
                          </td>
                        )}

                        {/* Factura — una misma factura (mismo id) se fusiona en
                            una sola celda aunque cubra varias guías (igual OC). */}
                        {firstOfFactura && (
                        <td
                          rowSpan={facturaSpan}
                          onMouseEnter={() => setHoverChain({ type: "factura", licId: lic.id, ocKey: cycle.ocKey, guiaKey: cycle.guiaKey, facturaKey: cycle.facturaKey, idx })}
                          onMouseLeave={clearHover}
                          style={{
                            verticalAlign: "middle",
                            borderLeft: "1px solid #e5e7eb",
                            backgroundColor: hoverFactura ? hoverBg : undefined,
                          }}
                        >
                          {factura ? (
                            <div>
                              <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 6 }}>
                                <span style={{ fontWeight: 500, color: "#1f2937" }}>{factura.numero || "S/N"}</span>
                                <button
                                  type="button"
                                  onClick={() => abrirDocumento(factura)}
                                  style={{ background: "none", border: "none", cursor: "pointer", color: "var(--primary)", padding: 0 }}
                                  title="Ver PDF"
                                >
                                  <Eye size={13} />
                                </button>
                                {!soloLectura && (
                                  <button
                                    type="button"
                                    onClick={() => abrirEditarMonto(factura)}
                                    style={{ background: "none", border: "none", cursor: "pointer", color: "var(--primary-dark)", padding: 0 }}
                                    title={factura.monto ? "Editar monto" : "Agregar monto"}
                                  >
                                    <Pencil size={12} />
                                  </button>
                                )}
                                {!soloLectura && (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmEliminar(factura)}
                                    style={{ background: "none", border: "none", cursor: "pointer", color: "#ef4444", padding: 0 }}
                                    title="Eliminar"
                                  >
                                    <Trash2 size={12} />
                                  </button>
                                )}
                                <BotonComentarioDocumento
                                  documentoId={factura.id}
                                  comentario={factura.comentario}
                                  comentarioAt={factura.comentario_at}
                                  comentarioPor={factura.comentario_por}
                                  nombreDocumento={`la ${factura.descripcion === "Boleta electrónica" ? "boleta" : "factura"}${factura.numero ? ` N° ${factura.numero}` : ""}`}
                                  onGuardado={(r) => alGuardarComentario(lic.id, r)}
                                />
                              </div>
                              <div style={{ color: "var(--text-muted)", fontSize: "11px" }}>
                                {factura.fecha_factura
                                  ? formatearFechaCorta(factura.fecha_factura)
                                  : factura.created_at
                                  ? formatearFechaCorta(factura.created_at)
                                  : ""}
                              </div>
                              <div style={{ fontSize: "11px", fontWeight: 600, color: factura.monto ? "#15803d" : "#b45309" }}>
                                {factura.monto
                                  ? `Neto $${Number(factura.monto).toLocaleString("es-CL")}`
                                  : "Sin monto"}
                              </div>
                              <EstadoBsaleBadge estado={estadosBsale?.[factura.id]} style={{ marginTop: 2 }} />
                              {/* Estado de cobro (la misma cuenta de Seguimiento de Pagos); el orden
                                  de la tabla prioriza el ciclo incompleto (falta guía /
                                  factura primero, luego impagas, al final lo completo). */}
                              {(factura.tipo === "factura" || factura.tipo === "factura_boleta") && (
                                <div style={{ marginTop: 2 }}>
                                  {factura.pagada ? (
                                    <span style={{ fontSize: "10px", fontWeight: 600, color: "#15803d" }}>✓ Pagada</span>
                                  ) : (
                                    <span style={{ fontSize: "10px", fontWeight: 600, color: "#b45309", background: "#fef3c7", padding: "1px 6px", borderRadius: 8 }}>
                                      Pago pendiente
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>
                          ) : (
                            <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 5 }}>
                              <span className="badge badge-warning">Pendiente</span>
                              {/* Emitir la factura en Bsale a partir de la guía (quien pueda).
                                  (2026-12-08) Cliente particular: solo «Emitir Boleta / Factura». */}
                              {puedeEmitirBsale && !soloLectura && !esParticular(lic) && guia?.id && guia?.numero && (
                                <button
                                  type="button"
                                  onClick={() => setEmitirFactura({ licId: lic.id, guiaId: guia.id })}
                                  className="btn btn-secondary btn-sm"
                                  style={{ height: "auto", minHeight: 26, padding: "3px 8px", fontSize: 11.5, whiteSpace: "normal", textAlign: "left", lineHeight: 1.2 }}
                                  title={`Emitir en Bsale la factura de la guía ${guia.numero}: se arma con los productos de la guía y queda registrada aquí`}
                                >
                                  <FileCheck size={12} style={{ flexShrink: 0 }} /> Emitir factura
                                </button>
                              )}
                              {/* (2026-10-24) Una sola factura con todas las guías pendientes; solo en la fila de la primera. */}
                              {puedeEmitirBsale && !soloLectura && !esParticular(lic) && guia?.id && guia?.numero && (() => {
                                const pendientes = guiasSinFactura(lic.id);
                                if (pendientes.length < 2 || pendientes[0].id !== guia.id) return null;
                                return (
                                  <button
                                    type="button"
                                    onClick={() => setEmitirFactura({ licId: lic.id, guiaId: guia.id, guiaIds: pendientes.map((g) => g.id) })}
                                    className="btn btn-secondary btn-sm"
                                    style={{ height: "auto", minHeight: 26, padding: "3px 8px", fontSize: 11.5, whiteSpace: "normal", textAlign: "left", lineHeight: 1.2 }}
                                    title={`Una sola factura en Bsale con las guías ${pendientes.map((g) => g.numero).join(", ")}`}
                                  >
                                    <FileCheck size={12} style={{ flexShrink: 0 }} /> Facturar las {pendientes.length} guías
                                  </button>
                                );
                              })()}
                              {/* Cliente particular: su boleta o factura, armada con los productos de la cotización. */}
                              {puedeEmitirBsale && !soloLectura && esParticular(lic) && (
                                <button
                                  type="button"
                                  onClick={() => setEmitirBoleta({ licId: lic.id })}
                                  className="btn btn-secondary btn-sm"
                                  style={{ height: "auto", minHeight: 26, padding: "3px 8px", fontSize: 11.5, whiteSpace: "normal", textAlign: "left", lineHeight: 1.2 }}
                                  title="Emitir en Bsale la boleta o factura de esta cotización: se arma con su cliente y sus productos, y queda registrada aquí"
                                >
                                  <FileCheck size={12} style={{ flexShrink: 0 }} /> Emitir Boleta / Factura
                                </button>
                              )}
                            </div>
                          )}
                        </td>
                        )}

                        {/* Comprobante de transferencia (solo Cliente Particular) — uno por cotización */}
                        {esSoloClienteParticular && isFirstRow && (() => {
                          const comprobantes = getComprobantes(lic.id);
                          const comprobante = comprobantes[0];
                          return (
                            <td rowSpan={cycles.length} style={{ verticalAlign: "middle" }}>
                              {comprobante ? (
                                <div>
                                  <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                                    <span style={{ fontWeight: 500, color: "#1f2937" }}>
                                      {comprobante.numero || "S/N"}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => abrirDocumento(comprobante)}
                                      style={{ background: "none", border: "none", cursor: "pointer", color: "var(--primary)", padding: 0 }}
                                      title="Ver PDF"
                                    >
                                      <Eye size={13} />
                                    </button>
                                    {!soloLectura && (
                                      <button
                                        type="button"
                                        onClick={() => setConfirmEliminar(comprobante)}
                                        style={{ background: "none", border: "none", cursor: "pointer", color: "#ef4444", padding: 0 }}
                                        title="Eliminar"
                                      >
                                        <Trash2 size={12} />
                                      </button>
                                    )}
                                  </div>
                                  <div style={{ color: "var(--text-muted)", fontSize: "11px" }}>
                                    {comprobante.fecha_oc
                                      ? formatearFechaCorta(comprobante.fecha_oc)
                                      : comprobante.created_at
                                      ? formatearFechaCorta(comprobante.created_at)
                                      : ""}
                                  </div>
                                </div>
                              ) : (
                                <span className="badge badge-warning">Pendiente</span>
                              )}
                            </td>
                          );
                        })()}

                        {/* Tracking Envío — guía (pública) o info de despacho (particular) */}
                        {!esSoloClienteParticular && firstOfGuia && (
                          <td rowSpan={guiaSpan} style={{ verticalAlign: "middle", borderLeft: "1px solid #e5e7eb" }}>
                            <TrackingEnvioContenido empresa={guia?.empresa_despacho} nSeguimiento={guia?.n_seguimiento} />
                          </td>
                        )}
                        {esSoloClienteParticular && isFirstRow && (() => {
                          const info = getInfoDespacho(lic.id);
                          return (
                            <td rowSpan={cycles.length} style={{ verticalAlign: "middle", borderLeft: "1px solid #e5e7eb" }}>
                              <TrackingEnvioContenido empresa={info?.empresa_despacho} nSeguimiento={info?.n_seguimiento} />
                              {/* Cliente particular: no hay columna de guía; la recepción conforme queda junto al despacho. */}
                              <RecepcionConformeGuia
                                guia={info}
                                docs={getDocsForLic(lic.id)}
                                soloLectura={soloLectura}
                                onCambio={() => refrescarDocumentosLic(lic.id)}
                                onAviso={setToast}
                              />
                            </td>
                          );
                        })()}

                        {/* (2026-11-26) Observación — una celda por cotización con las de sus documentos. */}
                        {isFirstRow && (
                          <td
                            className="celda-observaciones"
                            rowSpan={cycles.length}
                            onMouseEnter={() => setHoverChain({ type: "cot", licId: lic.id })}
                            onMouseLeave={clearHover}
                            style={{ verticalAlign: "middle", borderLeft: "1px solid #e5e7eb", backgroundColor: hoverCotizacion ? hoverBg : undefined }}
                          >
                            <ObservacionesDocumentos
                              docs={getDocsForLic(lic.id)}
                              onGuardado={(r) => alGuardarComentario(lic.id, r)}
                            />
                          </td>
                        )}

                        {/* Acción - solo en la primera fila */}
                        {isFirstRow && (
                          <td
                            rowSpan={cycles.length}
                            onMouseEnter={() => setHoverChain({ type: "cot", licId: lic.id })}
                            onMouseLeave={clearHover}
                            style={{ verticalAlign: "middle", textAlign: "right", backgroundColor: hoverCotizacion ? hoverBg : undefined }}
                          >
                            <div style={{ display: "flex", flexDirection: "column", gap: 6, alignItems: "stretch", width: "100%", maxWidth: 240, marginLeft: "auto" }}>
                            {soloLectura ? (() => {
                              const e = ESTADOS_ENTREGA.find((x) => x.valor === lic.estado_entrega) || ESTADOS_ENTREGA[0];
                              return (
                                <span style={{ display: "inline-flex", alignItems: "center", gap: 8, height: 34, padding: "0 12px", borderRadius: 9, border: `1.5px solid ${e.borde}`, background: e.bg, color: e.color, fontSize: 12.5, fontWeight: 700 }}>
                                  <span style={{ width: 8, height: 8, borderRadius: "50%", background: e.punto, flexShrink: 0 }} />
                                  {e.valor}
                                </span>
                              );
                            })() : (
                              <SelectorEstadoEntrega
                                valor={lic.estado_entrega}
                                onCambiar={(nuevo) => cambiarEstadoEntrega(lic.id, nuevo)}
                              />
                            )}
                            {/* (2026-10-07) flexWrap: en un notebook de 13" la columna mide
                                ~150px y "Forzar cierre + Documento" o "Ciclo cerrado + Reabrir"
                                en una sola línea se salían de la tabla. */}
                            <div style={{ display: "flex", flexDirection: (uploadingFor === lic.id || lic.ciclo_cerrado) ? "column" : "row", flexWrap: "wrap", gap: 6, alignItems: "stretch" }}>
                            {lic.ciclo_cerrado ? (
                              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 6 }}>
                                <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                                  <span className="badge badge-success" style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                                    <CheckCircle2 size={13} /> Ciclo cerrado
                                  </span>
                                  {(() => {
                                    const respaldo = getCierreForzado(lic.id);
                                    return respaldo?.bucket && respaldo?.storage_path ? (
                                      <button
                                        type="button"
                                        onClick={() => abrirDocumento(respaldo)}
                                        style={{ background: "none", border: "none", cursor: "pointer", color: "var(--primary)", padding: 0 }}
                                        title={`Ver respaldo del cierre forzado${respaldo.numero ? ` · ${respaldo.numero}` : ""}`}
                                      >
                                        <Eye size={13} />
                                      </button>
                                    ) : null;
                                  })()}
                                </span>
                                {puedeCerrarCiclo && (
                                  <button
                                    type="button"
                                    className="btn btn-secondary btn-sm"
                                    onClick={() => cambiarCicloCerrado(lic.id, false)}
                                  >
                                    Reabrir
                                  </button>
                                )}
                              </div>
                            ) : (
                              puedeCerrarCiclo && (
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-sm"
                                  style={{ flex: "1 1 auto", display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 6 }}
                                  onClick={() => setForzandoCierre(lic)}
                                >
                                  <Check size={14} /> Forzar Cierre
                                </button>
                              )
                            )}
                            {uploadingFor === lic.id ? (
                              <div style={{ display: "flex", flexDirection: "column", gap: 6, width: "100%", textAlign: "left" }}>
                                <DropdownSelect
                                  value={docTipoUp}
                                  onChange={setDocTipoUp}
                                  disabled={subiendoFactura}
                                  style={{ width: "100%" }}
                                  options={[
                                    { value: "factura", label: "Factura" },
                                    { value: "guia_despacho", label: "Guía de Despacho" },
                                  ]}
                                />
                                <input
                                  type="text"
                                  className="input"
                                  value={facturaNumero}
                                  onChange={(e) => setFacturaNumero(e.target.value)}
                                  placeholder={docTipoUp === "guia_despacho" ? "N° Guía" : "N° Factura"}
                                  disabled={subiendoFactura}
                                />
                                <CampoFecha
                                  type="date"
                                  className="input"
                                  value={facturaFecha}
                                  onChange={(e) => setFacturaFecha(e.target.value)}
                                  disabled={subiendoFactura}
                                />
                                {docTipoUp === "guia_despacho" ? (
                                  <>
                                    <Select
                                      options={getOrdenes(lic.id).map((o) => ({
                                        value: String(o.id),
                                        label: `OC${o.numero ? ` - ${o.numero}` : ` #${o.id}`}`,
                                      }))}
                                      styles={customSelectStyles}
                                      placeholder="Orden de compra..."
                                      menuPortalTarget={document.body}
                                      isSearchable
                                      isDisabled={subiendoFactura}
                                      noOptionsMessage={() => "Sin órdenes de compra"}
                                      value={
                                        getOrdenes(lic.id)
                                          .map((o) => ({
                                            value: String(o.id),
                                            label: `OC${o.numero ? ` - ${o.numero}` : ` #${o.id}`}`,
                                          }))
                                          .find((o) => o.value === String(guiaOcId)) || null
                                      }
                                      onChange={(op) => setGuiaOcId(op?.value || "")}
                                    />
                                    <DropdownSelect
                                      value={guiaEmpresa}
                                      onChange={(v) => { setGuiaEmpresa(v); if (v === "Despacho interno" || v === "Entrega inmediata") setGuiaSeguimiento(""); }}
                                      options={[
                                        { value: "Starken", label: "Starken" },
                                        { value: "Blue Express", label: "Blue Express" },
                                        { value: "Despacho interno", label: "Despacho interno", detalle: "Correlativo AMSO automático" },
                                        { value: "Entrega inmediata", label: "Entrega inmediata", detalle: "Sin N° de seguimiento" },
                                        { value: "Otro", label: "Otro transporte" },
                                      ]}
                                      disabled={subiendoFactura}
                                      minWidth={160}
                                    />
                                    {guiaEmpresa !== "Despacho interno" && guiaEmpresa !== "Entrega inmediata" && (
                                      <input
                                        type="text"
                                        className="input"
                                        value={guiaSeguimiento}
                                        onChange={(e) => setGuiaSeguimiento(e.target.value)}
                                        placeholder="N° Seguimiento (opcional)"
                                        disabled={subiendoFactura}
                                      />
                                    )}
                                  </>
                                ) : (
                                  <>
                                    {guias.length > 0 && (
                                      <Select
                                        isMulti
                                        options={guias.map((g) => ({
                                          value: String(g.id),
                                          label: `Guía${g.numero ? ` - ${g.numero}` : ""}`,
                                        }))}
                                        styles={customSelectStyles}
                                        placeholder="Guía(s) (opcional)..."
                                        menuPortalTarget={document.body}
                                        isSearchable
                                        isClearable
                                        isDisabled={subiendoFactura}
                                        noOptionsMessage={() => "Sin guías"}
                                        value={guias
                                          .map((g) => ({
                                            value: String(g.id),
                                            label: `Guía${g.numero ? ` - ${g.numero}` : ""}`,
                                          }))
                                          .filter((o) => facturaGuiaIds.includes(o.value))}
                                        onChange={(ops) => setFacturaGuiaIds((ops || []).map((o) => o.value))}
                                      />
                                    )}
                                    <input
                                      type="text"
                                      inputMode="numeric"
                                      className="input"
                                      value={facturaMonto ? Number(facturaMonto).toLocaleString("es-CL") : ""}
                                      onChange={(e) => setFacturaMonto(e.target.value.replace(/[^\d]/g, ""))}
                                      placeholder="Monto neto *"
                                      disabled={subiendoFactura}
                                    />
                                  </>
                                )}
                                {/* (2026-11-26) Observación interna del documento (no va a Bsale ni al cliente). */}
                                <textarea
                                  className="input campo-observacion-carga"
                                  rows={2}
                                  value={docObservacionUp}
                                  maxLength={1000}
                                  onChange={(e) => setDocObservacionUp(e.target.value)}
                                  placeholder="Observación (opcional)"
                                  title="Observación interna: se ve en la columna «Observación». No se envía a Bsale ni al cliente."
                                  disabled={subiendoFactura}
                                  style={{ resize: "vertical", minHeight: 44, fontSize: 12.5, lineHeight: 1.35 }}
                                />
                                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                                  <input
                                    ref={fileInputRef}
                                    type="file"
                                    accept="application/pdf,.pdf"
                                    style={{ display: "none" }}
                                    onChange={(e) => setFacturaFile(e.target.files?.[0] || null)}
                                    disabled={subiendoFactura}
                                  />
                                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => fileInputRef.current?.click()} disabled={subiendoFactura || leyendoIA}>
                                    PDF
                                  </button>
                                  {facturaFile && (
                                    <button
                                      type="button"
                                      className="btn btn-secondary btn-sm"
                                      onClick={leerDocumentoIA}
                                      disabled={subiendoFactura || leyendoIA}
                                      title="DamarIA lee el documento y precarga número, fecha y monto"
                                      style={{ display: "inline-flex", alignItems: "center", gap: 4, color: "var(--primary-dark)", whiteSpace: "nowrap" }}
                                    >
                                      <SunflowerIcon size={13} /> {leyendoIA ? "DamarIA leyendo…" : "Pedir a DamarIA"}
                                    </button>
                                  )}
                                  <span style={{ fontSize: "11px", color: "var(--text-muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: 100 }}>
                                    {facturaFile ? facturaFile.name : "Sin archivo"}
                                  </span>
                                </div>
                                <div style={{ display: "flex", gap: 6 }}>
                                  <button type="button" onClick={subirFactura} disabled={subiendoFactura} className="btn btn-primary btn-sm">
                                    {subiendoFactura ? "Subiendo..." : "Guardar"}
                                  </button>
                                  <button type="button" onClick={cancelarUploadFactura} disabled={subiendoFactura} className="btn btn-secondary btn-sm">
                                    Cancelar
                                  </button>
                                </div>
                              </div>
                            ) : (
                              !soloLectura && (
                                <button
                                  type="button"
                                  onClick={() => iniciarUploadFactura(lic.id)}
                                  className="btn btn-primary btn-sm"
                                  style={{ flex: "1 1 auto", display: "inline-flex", alignItems: "center", justifyContent: "center" }}
                                >
                                  <Upload size={12} style={{ marginRight: 4 }} /> Documento
                                </button>
                              )
                            )}
                            </div>
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  });
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Confirm delete modal */}
      <ConfirmModal
        open={!!confirmEliminar}
        title="Eliminar factura"
        message={`Vas a eliminar Factura${confirmEliminar?.numero ? ` (${confirmEliminar.numero})` : ""}${
          confirmEliminar?.file_name ? ` - ${confirmEliminar.file_name}` : ""
        }. Esta acción no se puede deshacer.${avisoEliminarFacturaConNotas(notasDeFactura(documentosMap[confirmEliminar?.licitacion_id], confirmEliminar))}`}
        onCancel={() => setConfirmEliminar(null)}
        onConfirm={async () => {
          const doc = confirmEliminar;
          setConfirmEliminar(null);
          await eliminarFactura(doc);
        }}
      />

      {/* Editar / agregar el monto neto de una factura ya cargada */}
      {forzandoCierre && (
        <ModalForzarCierre
          lic={forzandoCierre}
          monto={Math.max(0, montoPorConsumir(forzandoCierre).porConsumir)}
          guardando={guardandoCierre}
          onClose={() => { if (!guardandoCierre) setForzandoCierre(null); }}
          onConfirm={confirmarForzarCierre}
        />
      )}

      {editFactura && (
        <div
          onClick={(e) => { if (e.target === e.currentTarget && !guardandoMonto) { setEditFactura(null); setEditMonto(""); } }}
          style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,.55)", zIndex: 12000, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}
        >
          <div style={{ width: 420, maxWidth: "100%", background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius-lg)", boxShadow: "var(--shadow-lg)", padding: 22 }}>
            <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, display: "flex", alignItems: "center", gap: 8 }}>
              <Pencil size={16} /> {editFactura.monto ? "Editar monto de la factura" : "Agregar monto a la factura"}
            </h3>
            <p style={{ fontSize: 12.5, color: "var(--text-muted)", marginTop: 6, marginBottom: 14 }}>
              Factura {editFactura.numero ? `N° ${editFactura.numero}` : "sin número"}. Ingresa el <strong>monto neto</strong> (sin IVA).
            </p>
            <label className="filter-label">Monto neto *</label>
            <input
              className="input"
              autoFocus
              inputMode="numeric"
              placeholder="Ej: 1.000.000"
              value={editMonto ? Number(editMonto).toLocaleString("es-CL") : ""}
              onChange={(e) => setEditMonto(e.target.value.replace(/[^\d]/g, ""))}
              onKeyDown={(e) => { if (e.key === "Enter" && !guardandoMonto) guardarMontoFactura(); }}
              style={{ width: "100%" }}
            />
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 18 }}>
              <button className="btn btn-secondary" onClick={() => { setEditFactura(null); setEditMonto(""); }} disabled={guardandoMonto}>Cancelar</button>
              <button className="btn btn-primary" onClick={guardarMontoFactura} disabled={guardandoMonto || !editMonto || Number(editMonto) <= 0}>
                {guardandoMonto ? "Guardando…" : "Guardar monto"}
              </button>
            </div>
          </div>
        </div>
      )}
      </>
      )}
    </div>
  );
}

/* ── Modal: forzar cierre del ciclo (respaldo y motivo obligatorios) ────── */
// Antes de forzar el cierre se exige un archivo de respaldo (autorización o
// justificación) que queda guardado como documento 'cierre_forzado' de la
// cotización, y el MOTIVO del cierre (se muestra en el KPI "Forzado a
// cierre" de Seguimiento de Pagos y sale en su export).
function ModalForzarCierre({ lic, monto, guardando, onClose, onConfirm }) {
  const [file, setFile] = useState(null);
  const [motivo, setMotivo] = useState("");
  const inputRef = useRef(null);

  return (
    <div
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
      style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,.55)", zIndex: 12000, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}
    >
      <div style={{ width: 480, maxWidth: "100%", background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius-lg)", boxShadow: "var(--shadow-lg)", padding: 22 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
          <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, display: "flex", alignItems: "center", gap: 8 }}>
            <AlertTriangle size={17} style={{ color: "#b45309" }} /> Forzar cierre del ciclo
          </h3>
          <button className="btn btn-ghost" onClick={onClose} style={{ padding: 6 }} disabled={guardando}><X size={18} /></button>
        </div>
        <p style={{ fontSize: 12.5, color: "var(--text-muted)", marginTop: 2, marginBottom: 12 }}>
          Cotización <strong>{lic.id_licitacion || `#${lic.id}`}</strong> · {lic.nombre_entidad || "—"}.
          Se cerrará el ciclo capturando un monto forzado de <strong>${Number(monto || 0).toLocaleString("es-CL")}</strong> (neto
          por consumir: OC − guías). Debes adjuntar un archivo de respaldo.
        </p>

        <div className="field" style={{ marginBottom: 10 }}>
          <label className="field-label">Archivo de respaldo *</label>
          <div
            onClick={() => !guardando && inputRef.current?.click()}
            style={{ border: "2px dashed var(--border)", borderRadius: 10, padding: "16px 14px", textAlign: "center", cursor: "pointer", background: "var(--bg)" }}
          >
            <Upload size={18} style={{ color: "var(--text-muted)" }} />
            <div style={{ fontSize: 12.5, marginTop: 5 }}>
              {file ? <strong>{file.name}</strong> : "Haz clic para adjuntar el respaldo (PDF o imagen)"}
            </div>
            <input
              ref={inputRef}
              type="file"
              accept=".pdf,.png,.jpg,.jpeg"
              style={{ display: "none" }}
              onChange={(e) => setFile(e.target.files?.[0] || null)}
            />
          </div>
        </div>

        <div className="field" style={{ marginBottom: 14 }}>
          <label className="field-label">Motivo *</label>
          <input
            className="input"
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            placeholder="Ej: cliente no emitirá más OC, saldo no despachable…"
            disabled={guardando}
          />
        </div>

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <button className="btn btn-secondary" onClick={onClose} disabled={guardando}>Cancelar</button>
          <button
            className="btn btn-primary"
            onClick={() => onConfirm(file, motivo)}
            disabled={guardando || !file || !motivo.trim()}
            title={!file ? "Adjunta el archivo de respaldo para continuar" : !motivo.trim() ? "Indica el motivo del cierre forzado" : undefined}
            style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
          >
            <Check size={15} /> {guardando ? "Cerrando…" : "Forzar cierre"}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ── Modal: productos despachados según la guía emitida en Bsale ──────────
   Busca la guía electrónica (SII 52) por número en Bsale y muestra sus
   ítems y referencias; si la cotización tiene OC, cruza la referencia de la
   guía contra el número de la OC (pedido 2026-09-04). */
function ModalGuiaBsale({ numero, ocNumero, cliente, onCerrar }) {
  const [estado, setEstado] = useState({ loading: true, data: null, error: "" });

  useEffect(() => {
    let activo = true;
    api.get(`/bsale/guia?numero=${encodeURIComponent(numero)}`)
      .then((data) => { if (activo) setEstado({ loading: false, data, error: "" }); })
      .catch((e) => {
        if (!activo) return;
        const msg = e?.response?.status === 403
          ? "Solo administración puede consultar los documentos de Bsale."
          : (e?.response?.data?.message || e?.message || "No se pudo consultar Bsale.");
        setEstado({ loading: false, data: null, error: msg });
      });
    return () => { activo = false; };
  }, [numero]);

  const d = estado.data;
  // Solo dígitos y SIN ceros a la izquierda: Bsale guarda "000761-26" donde el
  // sistema tiene "OCS 00761-26" (misma OC, verificado con datos reales
  // 2026-09-04). Para códigos MP tipo 1057539-7037-AG26 los dígitos calzan tal
  // cual.
  const normNum = (v) => String(v || "").replace(/\D/g, "").replace(/^0+/, "");
  const refs = d?.referencias || [];
  const cruceOc = ocNumero
    ? refs.some((r) =>
        (normNum(r.numero) && normNum(r.numero) === normNum(ocNumero)) ||
        (r.razon || "").toLowerCase().includes(String(ocNumero).toLowerCase()))
    : null;
  const fmt$ = (v) => `$${Math.round(Number(v) || 0).toLocaleString("es-CL")}`;

  return createPortal(
    <div
      onClick={(e) => { if (e.target === e.currentTarget) onCerrar(); }}
      style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,0.55)", display: "grid", placeItems: "center", zIndex: 12000, padding: 16 }}
    >
      <div style={{ background: "var(--surface)", borderRadius: "var(--radius-lg)", border: "1px solid var(--border)", width: "min(760px, 100%)", maxHeight: "86vh", overflow: "auto", boxShadow: "var(--shadow-lg)" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10, padding: "14px 18px", borderBottom: "1px solid var(--border)", position: "sticky", top: 0, background: "var(--surface)", zIndex: 1 }}>
          <div>
            <h3 className="surface-title" style={{ margin: 0, display: "flex", alignItems: "center", gap: 8 }}>
              <Package size={16} color="#c2570c" /> Guía N° {numero} · productos despachados
            </h3>
            <p style={{ fontSize: 12, color: "var(--text-muted)", margin: "2px 0 0" }}>
              Según la guía electrónica emitida en Bsale{cliente ? ` · ${cliente}` : ""}
            </p>
          </div>
          <button className="btn btn-ghost" style={{ padding: 6 }} onClick={onCerrar}><X size={16} /></button>
        </div>

        <div style={{ padding: "14px 18px" }}>
          {estado.loading ? (
            <div style={{ color: "var(--text-muted)", padding: "20px 0" }}>Consultando Bsale…</div>
          ) : estado.error ? (
            <div style={{ color: "var(--danger)", padding: "12px 0" }}>{estado.error}</div>
          ) : d?.disponible === false ? (
            <div style={{ color: "var(--text-muted)", padding: "12px 0" }}>
              La integración con Bsale no está configurada en el backend (falta el token).
            </div>
          ) : !d?.encontrado ? (
            <div style={{ color: "var(--text-muted)", padding: "12px 0" }}>
              Bsale no tiene una guía de despacho electrónica con el N° {numero}. Puede tratarse de una
              guía manual o emitida fuera de Bsale.
            </div>
          ) : (
            <>
              <div style={{ display: "flex", gap: 16, flexWrap: "wrap", fontSize: 12.5, marginBottom: 12 }}>
                {d.emitida && <span><strong>Emitida:</strong> {d.emitida}</span>}
                <span><strong>Neto:</strong> {fmt$(d.neto)}</span>
                {d.anulada && <span style={{ color: "var(--danger)", fontWeight: 700 }}>ANULADA en Bsale</span>}
                {d.url_pdf && (
                  <a className="table-link" href={d.url_pdf} target="_blank" rel="noreferrer">Ver PDF de Bsale</a>
                )}
              </div>

              {/* Cruce guía ↔ OC de la cotización */}
              {ocNumero && (
                <div style={{
                  fontSize: 12.5, padding: "8px 12px", borderRadius: 8, marginBottom: 12,
                  background: cruceOc ? "#dcfce7" : "#fef3c7",
                  color: cruceOc ? "#15803d" : "#a16207",
                  border: `1px solid ${cruceOc ? "#bbf7d0" : "#fde68a"}`,
                }}>
                  {cruceOc
                    ? `✓ La guía referencia la OC N° ${ocNumero} de esta cotización.`
                    : `⚠ La guía emitida en Bsale no trae una referencia que calce con la OC N° ${ocNumero} de esta cotización — revisar que corresponda.`}
                </div>
              )}
              {refs.length > 0 && (
                <div style={{ fontSize: 12, color: "var(--text-muted)", marginBottom: 12 }}>
                  <strong>Referencias de la guía:</strong>{" "}
                  {refs.map((r, i) => `${r.razon || "Ref."}${r.numero ? ` N° ${r.numero}` : ""}`).join(" · ")}
                </div>
              )}

              <div style={{ border: "1px solid var(--border)", borderRadius: 8, overflowX: "auto" }}>
                <table className="data-table" style={{ width: "100%", fontSize: 12.5, minWidth: 520 }}>
                  <thead>
                    <tr>
                      <th style={{ textAlign: "left" }}>SKU</th>
                      <th style={{ textAlign: "left" }}>Producto</th>
                      <th style={{ textAlign: "right" }}>Cantidad</th>
                      <th style={{ textAlign: "right" }}>Precio neto</th>
                      <th style={{ textAlign: "right" }}>Total neto</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(d.items || []).length === 0 ? (
                      <tr><td colSpan={5} style={{ padding: "16px 12px", color: "var(--text-muted)", textAlign: "center" }}>La guía no trae detalle de ítems.</td></tr>
                    ) : d.items.map((it, i) => (
                      <tr key={i}>
                        <td>{it.sku || "—"}</td>
                        <td>{it.producto || "—"}</td>
                        <td style={{ textAlign: "right" }}>{Number(it.cantidad || 0).toLocaleString("es-CL")}</td>
                        <td style={{ textAlign: "right" }}>{fmt$(it.precio_neto)}</td>
                        <td style={{ textAlign: "right", fontWeight: 600 }}>{fmt$(it.total_neto)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

/* ── Modal: falta por despachar según Bsale (pedido 2026-09-04) ───────────
   Busca en Bsale TODAS las guías electrónicas emitidas desde la fecha de la
   OC que la referencian (incluidas las no registradas en el sistema), suma su
   neto y muestra cuánto falta por despachar: monto OC − despachado Bsale. */
function ModalDespachoBsale({ ocNumero, ocMonto, ocFecha, cliente, licId, onCerrar }) {
  const [estado, setEstado] = useState({ loading: true, data: null, error: "" });
  const [itemsCot, setItemsCot] = useState(null); // ítems de la cotización, para el detalle por producto

  useEffect(() => {
    let activo = true;
    const desde = ocFecha ? String(ocFecha).slice(0, 10) : "";
    api.get(`/bsale/despacho?oc=${encodeURIComponent(ocNumero)}&desde=${encodeURIComponent(desde)}`)
      .then((data) => { if (activo) setEstado({ loading: false, data, error: "" }); })
      .catch((e) => {
        if (!activo) return;
        const msg = e?.response?.status === 403
          ? "Solo administración puede consultar los documentos de Bsale."
          : (e?.response?.data?.message || e?.message || "No se pudo consultar Bsale.");
        setEstado({ loading: false, data: null, error: msg });
      });
    return () => { activo = false; };
  }, [ocNumero, ocFecha]);

  useEffect(() => {
    if (!licId) { setItemsCot([]); return; }
    let activo = true;
    api.post("/licitaciones/items/filter", { licitacion_ids: [Number(licId)], fields: "sku,cantidad,producto" })
      .then((rows) => { if (activo) setItemsCot(rows || []); })
      .catch(() => { if (activo) setItemsCot([]); });
    return () => { activo = false; };
  }, [licId]);

  const d = estado.data;

  // Cruce por producto: ítems de la cotización vs cantidades despachadas en
  // las guías de Bsale (agregadas por SKU; sin SKU, por nombre).
  const detalleProductos = useMemo(() => {
    const despachados = d?.productos || [];
    if (!despachados.length && !(itemsCot || []).length) return [];
    const clave = (sku, nombre) => (String(sku || "").trim().toUpperCase() || String(nombre || "").trim().toLowerCase());
    const m = new Map();
    (itemsCot || []).forEach((it) => {
      const k = clave(it.sku, it.producto);
      if (!k) return;
      const e = m.get(k) || { sku: String(it.sku || "").trim(), nombre: it.producto || "", cotizada: 0, despachada: 0, enCotizacion: true };
      e.cotizada += Number(it.cantidad || 0);
      e.enCotizacion = true;
      if (!e.nombre) e.nombre = it.producto || "";
      m.set(k, e);
    });
    despachados.forEach((p) => {
      const k = clave(p.sku, p.nombre);
      if (!k) return;
      const e = m.get(k) || { sku: p.sku, nombre: p.nombre, cotizada: 0, despachada: 0, enCotizacion: false };
      e.despachada += Number(p.cantidad || 0);
      if (!e.nombre) e.nombre = p.nombre;
      m.set(k, e);
    });
    return [...m.values()]
      .map((e) => ({ ...e, pendiente: Math.max(0, e.cotizada - e.despachada) }))
      .sort((a, b) => b.pendiente - a.pendiente || b.despachada - a.despachada);
  }, [d, itemsCot]);
  const fmt$ = (v) => `$${Math.round(Number(v) || 0).toLocaleString("es-CL")}`;
  const despachado = Number(d?.total_neto || 0);
  const falta = Math.max(0, Number(ocMonto || 0) - despachado);
  const completo = Number(ocMonto || 0) > 0 && falta <= 0.5;

  return createPortal(
    <div
      onClick={(e) => { if (e.target === e.currentTarget) onCerrar(); }}
      style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,0.55)", display: "grid", placeItems: "center", zIndex: 12000, padding: 16 }}
    >
      <div style={{ background: "var(--surface)", borderRadius: "var(--radius-lg)", border: "1px solid var(--border)", width: "min(760px, 100%)", maxHeight: "86vh", overflow: "auto", boxShadow: "var(--shadow-lg)" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10, padding: "14px 18px", borderBottom: "1px solid var(--border)", position: "sticky", top: 0, background: "var(--surface)", zIndex: 1 }}>
          <div>
            <h3 className="surface-title" style={{ margin: 0, display: "flex", alignItems: "center", gap: 8 }}>
              <Truck size={16} color="#c2570c" /> Despacho según Bsale · OC {ocNumero}
            </h3>
            <p style={{ fontSize: 12, color: "var(--text-muted)", margin: "2px 0 0" }}>
              Guías electrónicas emitidas en Bsale que referencian esta OC{cliente ? ` · ${cliente}` : ""}
            </p>
          </div>
          <button className="btn btn-ghost" style={{ padding: 6 }} onClick={onCerrar}><X size={16} /></button>
        </div>

        <div style={{ padding: "14px 18px" }}>
          {estado.loading ? (
            <div style={{ color: "var(--text-muted)", padding: "20px 0" }}>Buscando guías en Bsale…</div>
          ) : estado.error ? (
            <div style={{ color: "var(--danger)", padding: "12px 0" }}>{estado.error}</div>
          ) : d?.disponible === false ? (
            <div style={{ color: "var(--text-muted)", padding: "12px 0" }}>
              La integración con Bsale no está configurada en el backend (falta el token).
            </div>
          ) : (
            <>
              {/* Resumen: OC vs despachado vs falta */}
              <div style={{ display: "flex", gap: "20px 36px", flexWrap: "wrap", marginBottom: 14 }}>
                {[
                  { label: "Monto OC (neto)", valor: Number(ocMonto) > 0 ? fmt$(ocMonto) : "—", color: "var(--text)" },
                  { label: "Despachado según Bsale", valor: fmt$(despachado), color: "#0e7490" },
                  {
                    label: "Falta por despachar",
                    valor: Number(ocMonto) > 0 ? fmt$(falta) : "—",
                    color: completo ? "#15803d" : "#b45309",
                  },
                ].map((s) => (
                  <div key={s.label}>
                    <div style={{ fontSize: 11, textTransform: "uppercase", letterSpacing: ".08em", color: "var(--text-muted)", fontWeight: 700 }}>{s.label}</div>
                    <div style={{ fontSize: 20, fontWeight: 800, color: s.color, marginTop: 3 }}>{s.valor}</div>
                  </div>
                ))}
              </div>
              {Number(ocMonto) > 0 && (
                <div style={{ height: 8, borderRadius: 4, background: "var(--bg)", border: "1px solid var(--border)", overflow: "hidden", marginBottom: 14 }}>
                  <div style={{
                    height: "100%", borderRadius: 4,
                    width: `${Math.min(100, Math.round((despachado / Number(ocMonto)) * 100))}%`,
                    background: completo ? "#16a34a" : "linear-gradient(90deg, var(--primary), #14b8a6)",
                  }} />
                </div>
              )}
              {completo && (
                <div style={{ fontSize: 12.5, padding: "8px 12px", borderRadius: 8, marginBottom: 12, background: "#dcfce7", color: "#15803d", border: "1px solid #bbf7d0" }}>
                  ✓ La OC está completamente despachada según los documentos emitidos en Bsale.
                </div>
              )}

              {(d?.guias || []).length === 0 ? (
                <div style={{ color: "var(--text-muted)", padding: "8px 0" }}>
                  Bsale no tiene guías electrónicas que referencien la OC {ocNumero}
                  {d?.desde ? ` desde el ${d.desde}` : ""}. Si se despachó con guía manual, este cruce no la ve.
                </div>
              ) : (
                <div style={{ border: "1px solid var(--border)", borderRadius: 8, overflowX: "auto" }}>
                  <table className="data-table" style={{ width: "100%", fontSize: 12.5, minWidth: 420 }}>
                    <thead>
                      <tr>
                        <th style={{ textAlign: "left" }}>Guía Bsale</th>
                        <th style={{ textAlign: "left" }}>Emitida</th>
                        <th style={{ textAlign: "right" }}>Neto</th>
                        <th></th>
                      </tr>
                    </thead>
                    <tbody>
                      {d.guias.map((g, i) => (
                        <tr key={i} style={g.anulada ? { opacity: 0.55 } : undefined}>
                          <td style={{ fontWeight: 600 }}>
                            N° {g.numero}{g.anulada ? " · ANULADA" : ""}
                          </td>
                          <td>{g.emitida || "—"}</td>
                          <td style={{ textAlign: "right" }}>{fmt$(g.neto)}</td>
                          <td style={{ textAlign: "right" }}>
                            {g.url_pdf && (
                              <a className="table-link" href={g.url_pdf} target="_blank" rel="noreferrer" style={{ fontSize: 12 }}>PDF</a>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr>
                        <td colSpan={2} style={{ fontWeight: 700 }}>Total despachado (sin anuladas)</td>
                        <td style={{ textAlign: "right", fontWeight: 800 }}>{fmt$(despachado)}</td>
                        <td></td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
              {/* Detalle por producto: cotizado vs despachado vs pendiente (pedido 2026-09-04) */}
              {detalleProductos.length > 0 && (
                <>
                  <div style={{ fontSize: 12, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".06em", color: "var(--text-muted)", margin: "16px 0 6px" }}>
                    Detalle por producto · despachado vs pendiente
                  </div>
                  <div style={{ border: "1px solid var(--border)", borderRadius: 8, overflowX: "auto" }}>
                    <table className="data-table" style={{ width: "100%", fontSize: 12.5, minWidth: 520 }}>
                      <thead>
                        <tr>
                          <th style={{ textAlign: "left" }}>Producto</th>
                          <th style={{ textAlign: "left" }}>SKU</th>
                          <th style={{ textAlign: "right" }}>Cotizado</th>
                          <th style={{ textAlign: "right" }}>Despachado</th>
                          <th style={{ textAlign: "right" }}>Pendiente</th>
                          <th style={{ textAlign: "left" }}>Estado</th>
                        </tr>
                      </thead>
                      <tbody>
                        {detalleProductos.map((p, i) => {
                          const completoProd = p.enCotizacion && p.cotizada > 0 && p.pendiente <= 0;
                          const sinDespachar = p.enCotizacion && p.despachada <= 0;
                          const chip = !p.enCotizacion
                            ? { t: "No está en la cotización", bg: "#e0e7ff", c: "#3730a3" }
                            : completoProd
                            ? { t: "Completo", bg: "#dcfce7", c: "#15803d" }
                            : sinDespachar
                            ? { t: "Sin despachar", bg: "#fee2e2", c: "#b91c1c" }
                            : { t: "Parcial", bg: "#fef3c7", c: "#b45309" };
                          return (
                            <tr key={i}>
                              <td style={{ maxWidth: 240, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={p.nombre}>{p.nombre || "—"}</td>
                              <td style={{ whiteSpace: "nowrap", color: "var(--text-muted)" }}>{p.sku || "—"}</td>
                              <td style={{ textAlign: "right" }}>{p.enCotizacion ? p.cotizada.toLocaleString("es-CL") : "—"}</td>
                              <td style={{ textAlign: "right", fontWeight: 600 }}>{p.despachada.toLocaleString("es-CL")}</td>
                              <td style={{ textAlign: "right", fontWeight: 700, color: p.pendiente > 0 ? "#b45309" : "#15803d" }}>
                                {p.enCotizacion ? p.pendiente.toLocaleString("es-CL") : "—"}
                              </td>
                              <td>
                                <span style={{ fontSize: 10.5, fontWeight: 700, padding: "2px 8px", borderRadius: 999, whiteSpace: "nowrap", background: chip.bg, color: chip.c }}>
                                  {chip.t}
                                </span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  {itemsCot === null && (
                    <p style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 6, marginBottom: 0 }}>Cargando ítems de la cotización…</p>
                  )}
                </>
              )}

              <p style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 10, marginBottom: 0 }}>
                Fuente: guías electrónicas (SII 52) emitidas en Bsale desde la fecha de la OC (con una semana de
                margen) cuyas referencias calzan con el N° de la OC. Incluye guías aunque no estén registradas en
                el sistema — por eso este número es el control contra el documento real. El detalle por producto
                compara los ítems de la cotización con las cantidades de esas guías (cruce por SKU).
              </p>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
