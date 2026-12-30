import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { esSanBernardo } from "../constants/regiones";
import {
  ShieldCheck,
  UserCog,
  FileText,
  Database,
  Lock,
  LogOut,
  Plus,
  Trash2,
  Save,
  CheckCircle2,
  AlertTriangle,
  AlertCircle,
  ExternalLink,
  FileSpreadsheet,
  Send,
  X,
  Activity,
  Zap,
  HelpCircle,
  FileDown,
  Printer,
  Search,
  Phone,
  Mail,
  MapPin,
  Instagram,
  MessageCircle,
  Globe,
  Eye,
  EyeOff,
  KeyRound,
  Upload,
  Download,
  ShoppingCart,
  Minus,
  Truck,
  RefreshCw,
  Tag,
  History,
  ClipboardCheck,
  Boxes,
  CalendarPlus,
  PackagePlus,
  ArrowRight,
  ChevronDown,
  ChevronRight,
  Bell,
  CreditCard,
  Receipt,
  MessageSquareWarning,
} from "lucide-react";

import DropdownSelect from "../components/ui/DropdownSelect";
import PostventaPortal from "../components/postventa/PostventaPortal";
import { ChipNavidad, GorroNavidad, GuirnaldaLuces, NieveNavidad, PaisajeNavidad, SaludoNavidad } from "../components/navidad/Navidad";
import useNavidad, { atributosNavidad } from "../hooks/useNavidad";
import { celdaFecha, celdaMonto, descargarExcel, descargarReportePDF } from "../lib/reporteStock";
import { generarPDFcotizacion } from "../utils/generarPDFcotizacion";
import { CUENTA_VACIA, calcularCuentas, dedupFacturas, estadoDeFactura, plazoDias } from "../lib/cuentasFacturas";
import CampoFecha from "../components/ui/CampoFecha";
import { RUTA_SOLICITAR_ACCESO, RUTA_SOLICITAR_DEMO } from "../lib/solicitudAccesoPortal";

const API_URL = import.meta.env.VITE_API_URL || "http://localhost:3001/api";
const TOKEN_KEY = "portal_stock_token";
const CLIENTE_KEY = "portal_stock_cliente";
// Pasos pendientes tras el login (cambiar clave temporal / aceptar acuerdo),
// para retomar el flujo correcto si el cliente recarga la página.
const PENDIENTE_KEY = "portal_stock_pendiente";

const TEAL = "#0f766e";
const TEAL_LIGHT = "#25b7bd";

function safeJSON(s) {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
}

async function apiRequest(path, options = {}) {
  const token = localStorage.getItem(TOKEN_KEY) || "";
  const headers = { ...(options.headers || {}) };
  if (!options.skipJson) headers["Content-Type"] = "application/json";
  if (token) headers["Authorization"] = `Bearer ${token}`;

  const res = await fetch(`${API_URL}${path}`, { ...options, headers });
  const text = await res.text();
  const body = text ? safeJSON(text) : null;
  if (!res.ok) {
    // Sesión inválida o expirada (p.ej. el secreto del portal cambió): en vez
    // de dejar la pantalla pegada en "Cargando…", se cierra la sesión y se
    // vuelve al login. Solo aplica a llamadas que iban CON token: el login
    // mismo también responde 401 y ese error sí debe mostrarse.
    if (res.status === 401 && token) {
      try {
        localStorage.removeItem(TOKEN_KEY);
        localStorage.removeItem(CLIENTE_KEY);
      } catch { /* */ }
      window.location.reload();
      return null;
    }
    const err = new Error((body && (body.message || body.error)) || `Error ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return body;
}

function formatearRutVisual(input) {
  const limpio = String(input || "").replace(/[^0-9kK]/g, "");
  if (!limpio) return "";
  const cuerpo = limpio.slice(0, -1);
  const dv = limpio.slice(-1).toUpperCase();
  const conPuntos = cuerpo.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return cuerpo ? `${conPuntos}-${dv}` : dv;
}

// Formatea un teléfono chileno como "+56 9 1234 5678" (o "+56 2 2854 0000"
// para fijos). Acepta que el usuario teclee con o sin el prefijo 56.
function formatearTelefonoCL(input) {
  let d = String(input || "").replace(/\D/g, "");
  if (d.startsWith("56")) d = d.slice(2);
  d = d.slice(0, 9);
  if (!d) return "";
  if (d.length <= 1) return `+56 ${d}`;
  if (d.length <= 5) return `+56 ${d[0]} ${d.slice(1)}`;
  return `+56 ${d[0]} ${d.slice(1, 5)} ${d.slice(5)}`;
}

// Calcula el color del semáforo según los dos umbrales declarados por el
// cliente para cada producto:
//   - Rojo (crítico): stock actual ≤ stock crítico
//   - Amarillo (bajo): stock actual ≤ stock bajo (debe ser > crítico)
//   - Verde: por sobre el umbral de stock bajo.
// Si el umbral "bajo" no se declara, se usa el respaldo de 1.5×crítico.
function semaforoColor(actual, critico, bajo) {
  const a = Number(actual) || 0;
  const c = Number(critico) || 0;
  if (c <= 0) return "verde";
  if (a <= c) return "rojo";
  const b = bajo == null || bajo === "" ? NaN : Number(bajo);
  const umbralBajo = Number.isFinite(b) && b > c ? b : c * 1.5;
  if (a <= umbralBajo) return "amarillo";
  return "verde";
}

// Formato de moneda chilena (sin decimales) para precios y totales.
function fmtMoneda(n) {
  const v = Number(n);
  if (!Number.isFinite(v) || v === 0) return "—";
  return v.toLocaleString("es-CL", {
    style: "currency",
    currency: "CLP",
    maximumFractionDigits: 0,
  });
}

// Precio en pesos (entero). Los precios CLP no llevan decimales, así que se
// toman solo los dígitos: "19.900" → 19900. Evita que Number("19.900") se
// interprete como 19,9 (el punto de miles como decimal) y descuadre el total.
function parsePrecio(v) {
  if (v == null || v === "") return 0;
  const soloDigitos = String(v).replace(/[^\d]/g, "");
  return soloDigitos ? Number(soloDigitos) : 0;
}
// Muestra el precio con separador de miles CL para el input ("19.900").
function fmtPrecioInput(v) {
  const n = parsePrecio(v);
  return n ? n.toLocaleString("es-CL") : "";
}

/* Flete del pedido del portal. Tres reglas, en este orden:
     · destino San Bernardo → gratis siempre, sin mínimo de compra;
     · el carrito trae productos de OTRA casa dental (salidos del Explorador
       de Precios) → gratis en la RM sobre $150.000, porque hay que ir a
       comprarlos afuera y el despacho sale mucho más caro;
     · solo productos nuestros → gratis en la RM sobre $70.000, igual que
       cualquier otra cotización.
   Fuera de la RM lo cotiza el vendedor y viaja como ítem aparte. Quien decide
   de verdad es el backend (fletes.service.ts); acá solo se anuncia. */
const PORTAL_FLETE_GRATIS_RM = 70000;
const PORTAL_FLETE_GRATIS_OTRA_CASA = 150000;

/* ¿Hay en el carrito algo de una casa dental que no seamos nosotros? Las
   líneas del Explorador guardan la tienda de donde salieron; las de Gestión de
   Stock y las del Showroom son nuestras. */
const carritoConOtraCasa = (carrito) =>
  (Array.isArray(carrito) ? carrito : []).some((c) => {
    const tienda = String(c?.tienda || "").trim();
    return tienda !== "" && !/amsodent/i.test(tienda);
  });

// Aviso del umbral: si falta poco, dice cuánto; si ya lo superó, lo celebra.
// En San Bernardo no hay umbral que mostrar: siempre es gratis.
function AvisoDespachoGratis({ total, compacto = false, comuna = "", otraCasa = false }) {
  const siempreGratis = esSanBernardo(comuna);
  const minimo = otraCasa ? PORTAL_FLETE_GRATIS_OTRA_CASA : PORTAL_FLETE_GRATIS_RM;
  const alcanza = siempreGratis || Number(total || 0) >= minimo;
  const falta = Math.max(0, minimo - Number(total || 0));
  const pct = Math.min(100, (Number(total || 0) / minimo) * 100);
  return (
    <div
      style={{
        border: `1px solid ${alcanza ? "#bbf7d0" : "#e2e8f0"}`,
        background: alcanza ? "#f0fdf4" : "#f8fafc",
        borderRadius: 10,
        padding: compacto ? "8px 11px" : "10px 13px",
        display: "flex",
        flexDirection: "column",
        gap: 6,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 11.5, lineHeight: 1.4, color: alcanza ? "#15803d" : "#475569" }}>
        <Truck size={14} style={{ flexShrink: 0 }} />
        {siempreGratis ? (
          <span><strong>¡Despacho gratuito!</strong> Despachamos sin costo a San Bernardo, sin monto mínimo.</span>
        ) : alcanza ? (
          <span>
            <strong>¡Despacho gratuito!</strong> Tu pedido supera los {fmtMoneda(minimo)} en Región Metropolitana.
          </span>
        ) : (
          <span>
            <strong>Sobre {fmtMoneda(minimo)} en RM despacho gratuito.</strong> Te faltan {fmtMoneda(falta)}.
            {otraCasa && (
              <span style={{ display: "block", marginTop: 2, fontSize: 11, opacity: 0.85 }}>
                Tu pedido incluye productos de otra casa dental, que tienen un mínimo más alto.
              </span>
            )}
          </span>
        )}
      </div>
      {!alcanza && (
        <div style={{ height: 4, background: "#e2e8f0", borderRadius: 3, overflow: "hidden" }}>
          <div style={{ width: `${pct}%`, height: "100%", background: TEAL, borderRadius: 3, transition: "width .25s" }} />
        </div>
      )}
    </div>
  );
}

/* ── Carrito único del portal (2026-09-16, punto 8) ────────────────────────
   Antes había dos caminos separados para pedir: el carrito del Explorador de
   Precios y el botón "Solicitar cotización" de Gestión de Stock. El cliente
   que quería productos de los dos lados tenía que mandar dos pedidos.

   Ahora hay UN carrito. Vive en localStorage (sobrevive a la recarga) y los
   dos paneles lo leen y escriben a través de este hook; el evento mantiene
   sincronizadas las dos vistas sin tener que subir el estado ni pasar props
   por media pantalla. Cada línea lleva `origen` para saber de dónde salió. */
const CARRITO_KEY = "portal_carrito";
const CARRITO_EVENTO = "portal-carrito-cambio";
const CARRITO_ABRIR = "portal-carrito-abrir";
/* (2026-09-24) Al enviar un pedido, "Mis cotizaciones" quedaba desactualizada
   hasta que el cliente recargaba la página: el pedido recién enviado no
   aparecía por ninguna parte y daba la sensación de que no se había mandado.
   El carrito vive lejos del panel en el árbol, así que avisa por evento. */
const PEDIDO_ENVIADO = "portal-pedido-enviado";
/* Lo dispara el botón Actualizar: cada panel que carga datos por su cuenta lo
   escucha y vuelve a pedirlos. */
const PORTAL_REFRESCAR = "portal-refrescar";
/* (2026-11-09) Campana del portal. NOTIF_REFRESCAR pide volver a leer las
   notificaciones (tras una acción sobre un pedido o al marcar leídas, para
   que la campana y el Resumen queden iguales); PORTAL_IR_A lleva a una
   pestaña y, si se indica, despliega un pedido. La campana vive en la barra
   superior, fuera de la pantalla que maneja las pestañas: por eso, evento. */
const NOTIF_REFRESCAR = "portal-notificaciones-refrescar";
const PORTAL_IR_A = "portal-ir-a";
const irAPortal = (tab, pedido = null) =>
  window.dispatchEvent(new CustomEvent(PORTAL_IR_A, { detail: { tab, pedido } }));

/* Pendientes del cliente (calculados del estado de sus pedidos) y avisos de
   Amsodent con leído / no leído. Cada componente que lo usa (campana y
   Resumen) lee por su cuenta y se sincronizan por NOTIF_REFRESCAR. */
function useNotificacionesPortal() {
  const [datos, setDatos] = useState({ pendientes: [], avisos: [], sin_leer: 0 });
  const [cargado, setCargado] = useState(false);
  const cargar = useCallback(async () => {
    try {
      const r = await apiRequest("/stock-clientes/mis-notificaciones");
      setDatos({
        pendientes: Array.isArray(r?.pendientes) ? r.pendientes : [],
        avisos: Array.isArray(r?.avisos) ? r.avisos : [],
        sin_leer: Number(r?.sin_leer) || 0,
      });
    } catch {
      /* sin conexión: se mantiene lo último que se leyó */
    } finally {
      setCargado(true);
    }
  }, []);
  useEffect(() => {
    cargar();
    // Cada minuto, mientras la pestaña está a la vista.
    const t = setInterval(() => { if (!document.hidden) cargar(); }, 60000);
    window.addEventListener(NOTIF_REFRESCAR, cargar);
    window.addEventListener(PORTAL_REFRESCAR, cargar);
    return () => {
      clearInterval(t);
      window.removeEventListener(NOTIF_REFRESCAR, cargar);
      window.removeEventListener(PORTAL_REFRESCAR, cargar);
    };
  }, [cargar]);
  // Sin ids, marca todas. Se refleja al tiro y después avisa a la otra vista.
  const marcarLeidas = useCallback(async (ids = null) => {
    const marcar = ids ? new Set(ids.map(Number)) : null;
    setDatos((d) => {
      const avisos = d.avisos.map((a) => (!marcar || marcar.has(Number(a.id)) ? { ...a, leido: true } : a));
      return { ...d, avisos, sin_leer: avisos.filter((a) => !a.leido).length };
    });
    try {
      await apiRequest("/stock-clientes/mis-notificaciones/leidas", {
        method: "POST",
        body: JSON.stringify(ids ? { ids } : {}),
      });
    } catch { /* se reintenta la próxima vez */ }
    window.dispatchEvent(new Event(NOTIF_REFRESCAR));
  }, []);
  return { ...datos, cargado, marcarLeidas };
}

const ICONO_PENDIENTE = {
  pago: { icono: CreditCard, color: "#6d28d9", bg: "#ede9fe" },
  observacion: { icono: AlertTriangle, color: "#c2410c", bg: "#ffedd5" },
  aprobar: { icono: ClipboardCheck, color: "#b45309", bg: "#fef3c7" },
  mensaje: { icono: MessageCircle, color: "#0369a1", bg: "#e0f2fe" },
};

/* (2026-09-24) Modificar un pedido ya cotizado se hace con el MISMO carrito:
   se cargan en el los productos que el pedido ya tiene -- los transitorios se
   mantienen tal cual -- y el cliente agrega, saca o cambia cantidades. Esta
   clave marca que el carrito no va a crear un pedido nuevo, sino a reemplazar
   los productos del pedido que dice `id`. */
const MODIFICANDO_KEY = "portal_carrito_modificando";

function leerModificando() {
  try {
    const v = JSON.parse(localStorage.getItem(MODIFICANDO_KEY) || "null");
    return v && v.id ? v : null;
  } catch {
    return null;
  }
}

function marcarModificando(info) {
  try {
    if (info) localStorage.setItem(MODIFICANDO_KEY, JSON.stringify(info));
    else localStorage.removeItem(MODIFICANDO_KEY);
  } catch { /* modo privado */ }
}

/* Carga en el carrito los productos de un pedido para modificarlo. */
function cargarPedidoEnCarrito(pedido, setCarrito) {
  const items = Array.isArray(pedido?.items) ? pedido.items : [];
  marcarModificando({ id: pedido.id, numero: pedido.id });
  carritoAbrirPendiente = true;
  setCarrito(items.map((it, i) => ({
    nombre: String(it?.nombre || "").trim(),
    sku: it?.sku || null,
    // Clave estable para que editar cantidades siga funcionando igual que con
    // los productos que vienen del explorador (que se identifican por url).
    url: it?.url || `pedido:${pedido.id}:${i}`,
    tienda: it?.tienda || null,
    origen: it?.oferta ? "oferta" : it?.tienda || it?.url ? "explorador" : "stock",
    oferta_id: it?.oferta?.id || undefined,
    precio_normal: Number(it?.precio_normal || 0) || undefined,
    precio: Number(it?.precio_referencia || 0) || 0,
    cantidad: Number(it?.cantidad || 0) || 1,
    unidad: it?.unidad || "un",
    observacion: it?.observacion || "",
    imagen: null,
  })).filter((it) => it.nombre));
}

function leerCarrito() {
  try {
    const v = JSON.parse(localStorage.getItem(CARRITO_KEY) || "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

function useCarritoPortal() {
  const [carrito, setEstado] = useState(leerCarrito);
  useEffect(() => {
    const alCambiar = (e) => setEstado(Array.isArray(e?.detail) ? e.detail : leerCarrito());
    window.addEventListener(CARRITO_EVENTO, alCambiar);
    // `storage` cubre el caso de tener el portal abierto en dos pestañas.
    const alStorage = (e) => { if (e.key === CARRITO_KEY) setEstado(leerCarrito()); };
    window.addEventListener("storage", alStorage);
    return () => {
      window.removeEventListener(CARRITO_EVENTO, alCambiar);
      window.removeEventListener("storage", alStorage);
    };
  }, []);

  const setCarrito = useCallback((actualizador) => {
    const previo = leerCarrito();
    const siguiente = typeof actualizador === "function" ? actualizador(previo) : actualizador;
    try { localStorage.setItem(CARRITO_KEY, JSON.stringify(siguiente)); } catch { /* */ }
    window.dispatchEvent(new CustomEvent(CARRITO_EVENTO, { detail: siguiente }));
  }, []);

  return [carrito, setCarrito];
}

// Clave de una línea del carrito: el producto del explorador se identifica por
// su URL; el de Gestión de Stock, por su nombre.
const claveItem = (it) => it?.url || `stock:${String(it?.nombre || "").trim().toLowerCase()}`;

/* El panel del Explorador (donde vive el cajón del carrito) puede no estar
   montado cuando se suma desde Gestión de Stock: el evento se perdería. Esta
   bandera deja la orden anotada para que el panel abra el carrito al montar. */
let carritoAbrirPendiente = false;
function tomarOrdenAbrirCarrito() {
  const v = carritoAbrirPendiente;
  carritoAbrirPendiente = false;
  return v;
}

// Suma productos de Gestión de Stock al carrito único y lo abre.
function agregarStockAlCarrito(productos, setCarrito) {
  carritoAbrirPendiente = true;
  setCarrito((prev) => {
    const copia = [...prev];
    for (const p of productos) {
      const clave = `stock:${String(p.nombre || "").trim().toLowerCase()}`;
      const idx = copia.findIndex((c) => claveItem(c) === clave);
      const cantidad = Number(p.cantidad) || 0;
      if (cantidad <= 0) continue;
      if (idx >= 0) {
        copia[idx] = { ...copia[idx], cantidad: Number(copia[idx].cantidad || 0) + cantidad };
      } else {
        copia.push({
          nombre: p.nombre,
          sku: p.sku || null,
          url: clave,          // clave sintética: no es un enlace real
          origen: "stock",
          tienda: "Mi inventario",
          unidad: p.unidad || "un",
          precio: 0,
          cantidad,
          observacion: p.observacion || "",
        });
      }
    }
    return copia;
  });
  window.dispatchEvent(new CustomEvent(CARRITO_ABRIR));
}

const SEMAFORO_BADGES = {
  verde: { bg: "#dcfce7", color: "#15803d", icono: CheckCircle2, label: "OK" },
  amarillo: { bg: "#fef3c7", color: "#b45309", icono: AlertTriangle, label: "Bajo" },
  rojo: { bg: "#fee2e2", color: "#b91c1c", icono: AlertCircle, label: "Crítico" },
};

export default function PortalStockCliente() {
  const [token, setToken] = useState(() => localStorage.getItem(TOKEN_KEY) || "");
  const [cliente, setCliente] = useState(() => safeJSON(localStorage.getItem(CLIENTE_KEY)));
  const [toast, setToast] = useState(null);
  // (2026-12-04) Adornos navideños del 1 de diciembre al 6 de enero, siempre
  // en la intensidad normal (sobria): nieve suave, guirnalda bajo la barra,
  // gorros, el saludo con la cuenta de días y nieve posada en el pie.
  const navidad = atributosNavidad(useNavidad(), { portal: true });

  // Pantallas:
  //   'login'         → cliente ingresa RUT + contraseña
  //   'cambiar_clave' → primer ingreso: debe cambiar la clave temporal
  //   'acuerdo'       → aún no acepta el acuerdo de confidencialidad
  //   'declaracion'   → ya autenticado, trabajando con su stock
  const [paso, setPaso] = useState(() => {
    if (!token) return "login";
    const p = safeJSON(localStorage.getItem(PENDIENTE_KEY)) || {};
    // Si al reabrir el portal quedó un cambio de clave a medias (primer ingreso
    // interrumpido), NO saltamos directo a esa pantalla: pedimos iniciar sesión
    // de nuevo. Evita que el portal parezca "atrapado" en la clave sin pasar por
    // el login (y que un token viejo impida completar el cambio).
    if (p.cambiar) return "login";
    if (p.acuerdo) return "acuerdo";
    return "declaracion";
  });

  useEffect(() => {
    if (toast) {
      const t = setTimeout(() => setToast(null), 3800);
      return () => clearTimeout(t);
    }
  }, [toast]);

  // Guarda la sesión y enruta según los pasos pendientes (cambiar clave o
  // aceptar acuerdo). El token se persiste de inmediato porque las pantallas
  // de cambio de clave/acuerdo son llamadas autenticadas.
  function iniciarSesion(tok, cli) {
    const pendiente = {
      cambiar: !!cli?.debe_cambiar_clave,
      acuerdo: !!cli?.requiere_acuerdo,
    };
    localStorage.setItem(TOKEN_KEY, tok);
    localStorage.setItem(CLIENTE_KEY, JSON.stringify(cli));
    localStorage.setItem(PENDIENTE_KEY, JSON.stringify(pendiente));
    setToken(tok);
    setCliente(cli);
    if (pendiente.cambiar) setPaso("cambiar_clave");
    else if (pendiente.acuerdo) setPaso("acuerdo");
    else {
      localStorage.removeItem(PENDIENTE_KEY);
      setPaso("declaracion");
    }
  }

  // Avanza tras completar el cambio de clave obligatorio.
  function claveCambiada() {
    const p = safeJSON(localStorage.getItem(PENDIENTE_KEY)) || {};
    p.cambiar = false;
    localStorage.setItem(PENDIENTE_KEY, JSON.stringify(p));
    if (p.acuerdo) setPaso("acuerdo");
    else {
      localStorage.removeItem(PENDIENTE_KEY);
      setPaso("declaracion");
    }
  }

  // Avanza tras aceptar el acuerdo de confidencialidad.
  function acuerdoAceptado() {
    localStorage.removeItem(PENDIENTE_KEY);
    setPaso("declaracion");
  }

  function cerrarSesion() {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(CLIENTE_KEY);
    localStorage.removeItem(PENDIENTE_KEY);
    setToken("");
    setCliente(null);
    setPaso("login");
  }

  return (
    <div style={styles.root} className={navidad.clase || undefined} {...navidad.datos}>
      <Estilos />

      <div style={styles.fondo} aria-hidden />
      <div style={styles.fondoPattern} aria-hidden />

      <div style={styles.shell}>
        <NieveNavidad />
        {/* Header solo cuando el cliente ya está identificado */}
        {paso === "declaracion" && (
          <header style={styles.header} data-portal-header>
            <div style={styles.brand}>
              <span className="nvd-logo-caja">
                <img
                  src="/logo-amsodent.png"
                  alt="Amsodent"
                  style={styles.brandLogo}
                />
                <GorroNavidad className="nvd-gorro-logo" />
              </span>
              <span style={styles.brandDivider} aria-hidden />
              <div style={styles.brandTextWrap}>
                <div style={styles.brandEyebrow}>Portal del Cliente</div>
                <div style={styles.brandTitle}>Gestión de Stock</div>
              </div>
            </div>

            {token && cliente && (
              // position: relative → la lista de la campana se alinea al
              // borde derecho de la barra y no se sale en pantallas chicas.
              <div style={{ position: "relative", display: "flex", alignItems: "center", gap: 10 }}>
                <ChipNavidad />
                <CampanaPortal />
                <button onClick={cerrarSesion} style={styles.btnGhost} title="Cerrar sesión">
                  <LogOut size={14} /> Cerrar sesión
                </button>
              </div>
            )}
          </header>
        )}

        {/* Guirnalda de pino: cuelga del borde de la barra y se va al bajar. */}
        <div className="nvd-portal-techo">
          <GuirnaldaLuces sobria />
        </div>

        <main style={styles.main} data-portal-main>
          {paso === "login" && (
            <div style={styles.loginViewport}>
              <PantallaLogin onLogin={iniciarSesion} setToast={setToast} />
            </div>
          )}
          {paso === "cambiar_clave" && (
            <div style={styles.loginViewport}>
              <PantallaCambiarClave
                cliente={cliente}
                onListo={claveCambiada}
                onVolver={cerrarSesion}
                setToast={setToast}
              />
            </div>
          )}
          {paso === "acuerdo" && cliente && (
            <div style={styles.loginViewport}>
              <PantallaAcuerdo
                cliente={cliente}
                onAceptar={acuerdoAceptado}
                onVolver={cerrarSesion}
                setToast={setToast}
              />
            </div>
          )}
          {paso === "declaracion" && token && cliente && (
            <PantallaDeclaracion cliente={cliente} setToast={setToast} />
          )}
        </main>

        {paso !== "declaracion" && <PaisajeNavidad variante="portal" />}
        {paso === "declaracion" && <FooterContacto />}
        {paso !== "declaracion" && (
          <footer style={styles.footer} className="nvd-pie-portal">
            <div style={styles.footerInner}>
              <div style={styles.footerBrand}>
                <span>© {new Date().getFullYear()} Amsodent · Portal seguro</span>
              </div>
              <div style={styles.footerLinks}>
                <span style={styles.footerLink}>
                  <ShieldCheck size={12} /> Conexión cifrada
                </span>
                <a
                  href="https://www.amsodentmedical.cl"
                  target="_blank"
                  rel="noopener noreferrer"
                  style={styles.footerLink}
                >
                  amsodentmedical.cl <ExternalLink size={11} />
                </a>
              </div>
            </div>
          </footer>
        )}
      </div>

      {toast && <ToastFlotante toast={toast} onClose={() => setToast(null)} />}
    </div>
  );
}

/* ──────────────────────────────────────────────────────────────────────
   PASO 2 — Acuerdo de confidencialidad (+ razón social si es 1er ingreso)
   ────────────────────────────────────────────────────────────────────── */
function PantallaAcuerdo({ cliente, onAceptar, onVolver, setToast }) {
  const [aceptado, setAceptado] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState("");

  async function continuar() {
    setError("");
    if (!aceptado) {
      setError("Debe aceptar el acuerdo para continuar.");
      return;
    }
    setEnviando(true);
    try {
      await apiRequest("/stock-clientes/aceptar-acuerdo", {
        method: "POST",
        body: JSON.stringify({}),
      });
      onAceptar();
    } catch (e) {
      setError(e?.message || "No pudimos completar el ingreso.");
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div style={styles.acuerdoWrap} className="anim-fade-up">
      <div style={{ display: "flex", justifyContent: "center", marginBottom: 22 }}>
        <div style={styles.brandMark} className="anim-chip">
          <img
            src="/logo-amsodent.png"
            alt="Amsodent Medical"
            style={styles.brandMarkLogo}
          />
          <span style={styles.brandMarkDivider} aria-hidden />
          <div style={styles.brandMarkInfo}>
            <span style={styles.brandMarkEyebrow}>Portal del Cliente</span>
            <span style={styles.brandMarkSub}>Acuerdo de confidencialidad</span>
          </div>
        </div>
      </div>

      <div style={styles.acuerdoCard}>
        <div style={styles.acuerdoIcon}>
          <ShieldCheck size={28} />
        </div>
        <h1 style={styles.acuerdoTitulo}>Acuerdo de Confidencialidad</h1>
        <p style={styles.acuerdoSub}>
          Antes de continuar, le pedimos leer y aceptar las condiciones de
          uso de su información. Esta aceptación se solicita una sola vez.
        </p>

        {/* Identidad confirmada contra el maestro de clientes */}
        <div style={styles.identidadConfirmada}>
          <div style={styles.identidadEmpresa}>{cliente?.razon_social}</div>
          <div style={styles.identidadRut}>{cliente?.rut_formateado}</div>
        </div>

        <div style={styles.acuerdoLista}>
          <BloqueAcuerdo
            icono={UserCog}
            titulo="Uso Exclusivo"
            texto="Los datos proporcionados se utilizan únicamente para el análisis de rotación y la generación de sus alertas de stock."
          />
          <BloqueAcuerdo
            icono={FileText}
            titulo="Secreto Profesional"
            texto="Garantizamos por contrato la no divulgación de sus cifras de compra o marcas estratégicas a terceros."
          />
          <BloqueAcuerdo
            icono={Database}
            titulo="Integridad de Datos"
            texto={`Protocolos de seguridad para asegurar que su "receta" operativa permanezca privada y protegida.`}
          />
        </div>

        <label style={styles.checkboxRow}>
          <input
            type="checkbox"
            checked={aceptado}
            onChange={(e) => setAceptado(e.target.checked)}
            style={styles.checkbox}
          />
          <span>
            <strong>Estoy de acuerdo</strong> con los términos descritos y autorizo
            el tratamiento de mis datos para los fines indicados.
          </span>
        </label>

        {error && <div style={styles.errorBox}>{error}</div>}

        <div style={{ display: "flex", gap: 10, marginTop: 6 }}>
          <button
            type="button"
            onClick={onVolver}
            style={styles.btnGhostFlat}
            disabled={enviando}
          >
            Volver
          </button>
          <button
            type="button"
            onClick={continuar}
            disabled={!aceptado || enviando}
            style={{
              ...styles.btnPrimario,
              flex: 1,
              opacity: aceptado && !enviando ? 1 : 0.55,
              cursor: aceptado && !enviando ? "pointer" : "not-allowed",
            }}
          >
            {enviando ? "Ingresando…" : "Continuar al portal"}
          </button>
        </div>
      </div>
    </div>
  );
}

function BloqueAcuerdo({ icono: Icon, titulo, texto }) {
  return (
    <div style={styles.acuerdoBloque}>
      <div style={styles.acuerdoBloqueIcono}>
        <Icon size={20} />
      </div>
      <div>
        <div style={styles.acuerdoBloqueTitulo}>{titulo}</div>
        <div style={styles.acuerdoBloqueTexto}>{texto}</div>
      </div>
    </div>
  );
}

/* ──────────────────────────────────────────────────────────────────────
   PASO 1 — Login: cliente ingresa RUT + contraseña
   ────────────────────────────────────────────────────────────────────── */
function PantallaLogin({ onLogin, setToast }) {
  const [rut, setRut] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [verClave, setVerClave] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState("");
  const [mostrarRecuperar, setMostrarRecuperar] = useState(false);

  async function continuar(e) {
    e?.preventDefault?.();
    setError("");

    const rutLimpio = String(rut || "").replace(/[^0-9kK]/g, "").toLowerCase();
    if (!rutLimpio) {
      setError("Debe ingresar su RUT.");
      return;
    }
    if (!email.trim()) {
      setError("Debe ingresar su correo.");
      return;
    }
    if (!password) {
      setError("Debe ingresar su contraseña.");
      return;
    }

    setEnviando(true);
    try {
      const res = await apiRequest("/stock-clientes/login", {
        method: "POST",
        body: JSON.stringify({ rut: rutLimpio, password, email: email.trim().toLowerCase() }),
      });
      if (res?.token) {
        onLogin(res.token, res.cliente);
      } else {
        setError("No pudimos iniciar la sesión.");
      }
    } catch (e) {
      setError(e?.message || "No pudimos iniciar la sesión.");
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div style={styles.loginGrid} className="anim-fade-up" data-portal-grid>
      {/* Orbes decorativos flotantes */}
      <div className="login-orb login-orb-a" aria-hidden />
      <div className="login-orb login-orb-b" aria-hidden />
      <div className="login-orb login-orb-c" aria-hidden />

      {/* Columna izquierda: pitch */}
      <section style={styles.loginPitch}>
        <div style={styles.brandMark} className="anim-chip">
          <span className="nvd-logo-caja">
            <img
              src="/logo-amsodent.png"
              alt="Amsodent Medical"
              style={styles.brandMarkLogo}
            />
            <GorroNavidad className="nvd-gorro-logo" />
          </span>
          <span style={styles.brandMarkDivider} aria-hidden />
          <div style={styles.brandMarkInfo}>
            <span style={styles.brandMarkEyebrow}>Portal del Cliente</span>
            <span style={styles.brandMarkSub}>Gestión de Stock</span>
          </div>
        </div>
        {/* (2026-12-04) Saludo de fiestas con la cuenta de días (solo en temporada). */}
        <div>
          <SaludoNavidad sobria className="es-claro" />
        </div>
        <h1 style={styles.loginHero}>
          Su stock,{" "}
          <span style={styles.loginHeroAccent} className="hero-shine">
            al día
          </span>
          <br />
          con un par de clicks.
        </h1>
        <p style={styles.loginHeroSub}>
          Declare el inventario de su empresa y le avisamos cuando un producto
          se acerca al mínimo. Sin correos cruzados, sin demoras.
        </p>

        <ul style={styles.featuresList}>
          <FeatureItem
            icono={Activity}
            titulo="Semáforo en tiempo real"
            texto="Verde, amarillo o rojo según los umbrales que usted define."
            delay={0}
          />
          <FeatureItem
            icono={Zap}
            titulo="Alertas automáticas"
            texto="Cuando un producto cae bajo su mínimo, nuestro equipo lo sabe."
            delay={100}
          />
          <FeatureItem
            icono={FileSpreadsheet}
            titulo="Solicite cotización"
            texto="Pida reposiciones desde el mismo portal, con respuesta rápida."
            delay={200}
          />
        </ul>

        <div style={styles.loginAyuda} className="anim-ayuda">
          <HelpCircle size={14} />
          <span>
            Su empresa debe estar registrada en nuestros sistemas para acceder.
          </span>
        </div>
      </section>

      {/* Columna derecha: formulario */}
      <section style={styles.loginFormCol}>
        <div style={styles.loginCard} className="login-card-float">
          <div style={styles.loginCardGlow} aria-hidden />
          <div style={styles.acuerdoIcon} className="anim-icon-pop">
            <Lock size={22} />
          </div>
          <h2 style={styles.loginTitulo}>Acceso del cliente</h2>
          <p style={styles.loginSub}>
            Ingrese el RUT de su empresa y su contraseña para continuar.
          </p>

          <form onSubmit={continuar} style={styles.form}>
            <label style={styles.label}>
              RUT
              <input
                type="text"
                inputMode="text"
                autoComplete="username"
                placeholder="12.345.678-9"
                value={formatearRutVisual(rut)}
                onChange={(e) => setRut(e.target.value)}
                style={styles.input}
                disabled={enviando}
                autoFocus
              />
            </label>

            {/* (2026-09-16) Un mismo RUT puede tener varios usuarios y el
                correo dice quién entra. Si no corresponde a un usuario creado,
                la clave se valida contra la cuenta principal del RUT — así
                los clientes antiguos entran igual que siempre. */}
            <label style={styles.label}>
              Correo
              <input
                type="email"
                autoComplete="username"
                placeholder="su.correo@empresa.cl"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                style={styles.input}
                disabled={enviando}
              />
            </label>

            <label style={styles.label}>
              Contraseña
              <div style={{ position: "relative" }}>
                <input
                  type={verClave ? "text" : "password"}
                  autoComplete="current-password"
                  placeholder="Su contraseña"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  style={{ ...styles.input, paddingRight: 44 }}
                  disabled={enviando}
                />
                <button
                  type="button"
                  onClick={() => setVerClave((v) => !v)}
                  aria-label={verClave ? "Ocultar contraseña" : "Mostrar contraseña"}
                  style={styles.verClaveBtn}
                  tabIndex={-1}
                >
                  {verClave ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </label>

            {error && <div style={styles.errorBox}>{error}</div>}

            <button
              type="submit"
              style={{ ...styles.btnPrimario, marginTop: 6 }}
              disabled={enviando}
              className="btn-guardar-shine"
            >
              {enviando ? "Ingresando…" : "Ingresar"}
            </button>

            <button
              type="button"
              onClick={() => setMostrarRecuperar(true)}
              style={styles.linkRecuperar}
              disabled={enviando}
            >
              ¿Olvidó su contraseña?
            </button>
          </form>

          {/* (2026-12-22) Pedido de Ariel: enlace para solicitar acceso, con su formulario. */}
          <div style={styles.solicitarAcceso}>
            ¿Su empresa aún no tiene acceso?{" "}
            <a href={RUTA_SOLICITAR_ACCESO} style={styles.solicitarAccesoLink}>Solicitar acceso</a>
            {/* (2026-12-29) Pedido de Ariel: botón de la demo, con su formulario. */}
            <a href={RUTA_SOLICITAR_DEMO} className="login-demo-btn">
              <span className="login-demo-icono" aria-hidden><CalendarPlus size={18} /></span>
              <span className="login-demo-texto">
                Solicitar demo gratis
                <small>Le mostramos cómo funciona</small>
              </span>
              <ArrowRight size={18} className="login-demo-flecha" aria-hidden />
            </a>
          </div>

          {mostrarRecuperar && (
            <ModalRecuperar
              rutInicial={rut}
              onCerrar={() => setMostrarRecuperar(false)}
              setToast={setToast}
            />
          )}

          <div style={styles.loginPie}>
            <ShieldCheck size={12} /> Conexión cifrada · Acuerdo de
            confidencialidad
          </div>
        </div>
      </section>
    </div>
  );
}

/* ──────────────────────────────────────────────────────────────────────
   PASO 1.5 — Cambio obligatorio de clave (primer ingreso / clave temporal)
   ────────────────────────────────────────────────────────────────────── */
// Política de contraseña del portal: mínimo 8 caracteres, con al menos una
// mayúscula, una minúscula y un número. Debe coincidir con la validación del
// backend (stock-clientes.service: validarPasswordPortal).
const REGLAS_CLAVE = [
  { test: (s) => s.length >= 8, label: "Al menos 8 caracteres" },
  { test: (s) => /[A-Z]/.test(s), label: "Una letra mayúscula" },
  { test: (s) => /[a-z]/.test(s), label: "Una letra minúscula" },
  { test: (s) => /[0-9]/.test(s), label: "Un número" },
];
function claveCumplePolitica(s) {
  return REGLAS_CLAVE.every((r) => r.test(String(s || "")));
}

function PantallaCambiarClave({ cliente, onListo, onVolver, setToast }) {
  const [clave, setClave] = useState("");
  const [confirmar, setConfirmar] = useState("");
  const [ver, setVer] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState("");

  async function guardar(e) {
    e?.preventDefault?.();
    setError("");
    if (!claveCumplePolitica(clave)) {
      setError("La contraseña no cumple los requisitos de seguridad indicados.");
      return;
    }
    if (clave !== confirmar) {
      setError("Las contraseñas no coinciden.");
      return;
    }
    setEnviando(true);
    try {
      await apiRequest("/stock-clientes/cambiar-clave", {
        method: "POST",
        body: JSON.stringify({ password_nueva: clave }),
      });
      setToast({
        type: "success",
        titulo: "Contraseña actualizada",
        mensaje: "Su nueva contraseña quedó guardada.",
      });
      onListo();
    } catch (e) {
      setError(e?.message || "No pudimos actualizar la contraseña.");
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div style={styles.acuerdoWrap} className="anim-fade-up">
      <div style={{ display: "flex", justifyContent: "center", marginBottom: 22 }}>
        <div style={styles.brandMark} className="anim-chip">
          <img
            src="/logo-amsodent.png"
            alt="Amsodent Medical"
            style={styles.brandMarkLogo}
          />
          <span style={styles.brandMarkDivider} aria-hidden />
          <div style={styles.brandMarkInfo}>
            <span style={styles.brandMarkEyebrow}>Portal del Cliente</span>
            <span style={styles.brandMarkSub}>Seguridad de su cuenta</span>
          </div>
        </div>
      </div>

      <div style={{ ...styles.acuerdoCard, maxWidth: 460 }}>
        <div style={styles.acuerdoIcon}>
          <KeyRound size={26} />
        </div>
        <h1 style={styles.acuerdoTitulo}>Cree su nueva contraseña</h1>
        <p style={styles.acuerdoSub}>
          Por su seguridad, debe reemplazar la contraseña temporal que le
          entregamos por una de su elección antes de continuar.
        </p>

        <form onSubmit={guardar} style={{ ...styles.form, marginTop: 4 }}>
          <label style={styles.label}>
            Nueva contraseña
            <div style={{ position: "relative" }}>
              <input
                type={ver ? "text" : "password"}
                autoComplete="new-password"
                placeholder="Mínimo 8 caracteres"
                value={clave}
                onChange={(e) => setClave(e.target.value)}
                style={{ ...styles.input, paddingRight: 44 }}
                disabled={enviando}
                autoFocus
              />
              <button
                type="button"
                onClick={() => setVer((v) => !v)}
                aria-label={ver ? "Ocultar contraseña" : "Mostrar contraseña"}
                style={styles.verClaveBtn}
                tabIndex={-1}
              >
                {ver ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </label>

          {/* Requisitos de seguridad — se marcan en verde a medida que se cumplen */}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "1fr 1fr",
              gap: "6px 14px",
              padding: "12px 14px",
              background: "#f8fafc",
              border: "1px solid #e2e8f0",
              borderRadius: 12,
              marginTop: -2,
            }}
          >
            {REGLAS_CLAVE.map((r) => {
              const ok = r.test(clave);
              return (
                <div
                  key={r.label}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 7,
                    fontSize: 12.5,
                    color: ok ? "#15803d" : "#94a3b8",
                    fontWeight: ok ? 600 : 500,
                    transition: "color .15s ease",
                  }}
                >
                  {ok ? (
                    <CheckCircle2 size={15} />
                  ) : (
                    <span
                      style={{
                        width: 13,
                        height: 13,
                        borderRadius: "50%",
                        border: "2px solid #cbd5e1",
                        flexShrink: 0,
                      }}
                    />
                  )}
                  {r.label}
                </div>
              );
            })}
          </div>

          <label style={styles.label}>
            Repita la contraseña
            <input
              type={ver ? "text" : "password"}
              autoComplete="new-password"
              placeholder="Repita la nueva contraseña"
              value={confirmar}
              onChange={(e) => setConfirmar(e.target.value)}
              style={styles.input}
              disabled={enviando}
            />
          </label>

          {error && <div style={styles.errorBox}>{error}</div>}

          <button
            type="submit"
            style={{ ...styles.btnPrimario, marginTop: 6 }}
            disabled={enviando}
            className="btn-guardar-shine"
          >
            {enviando ? "Guardando…" : "Guardar y continuar"}
          </button>

          {onVolver && (
            <button
              type="button"
              onClick={onVolver}
              disabled={enviando}
              style={{
                background: "none",
                border: "none",
                color: TEAL,
                fontSize: 13,
                fontWeight: 600,
                cursor: "pointer",
                marginTop: 2,
              }}
            >
              Volver al inicio de sesión
            </button>
          )}
        </form>
      </div>
    </div>
  );
}

/* ──────────────────────────────────────────────────────────────────────
   Modal — Solicitud de recuperación de clave (contacto con soporte)
   ────────────────────────────────────────────────────────────────────── */
function ModalRecuperar({ rutInicial, onCerrar, setToast }) {
  const [rut, setRut] = useState(rutInicial || "");
  const [nombre, setNombre] = useState("");
  const [email, setEmail] = useState("");
  const [telefono, setTelefono] = useState("");
  const [mensaje, setMensaje] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState("");

  async function enviar(e) {
    e?.preventDefault?.();
    setError("");
    const rutLimpio = String(rut || "").replace(/[^0-9kK]/g, "").toLowerCase();
    if (!rutLimpio) {
      setError("Indique su RUT.");
      return;
    }
    if (!email.trim() && !telefono.trim()) {
      setError("Indique un correo o teléfono para poder responderle.");
      return;
    }
    setEnviando(true);
    try {
      await apiRequest("/stock-clientes/recuperacion", {
        method: "POST",
        body: JSON.stringify({
          rut: rutLimpio,
          contacto_nombre: nombre.trim(),
          contacto_email: email.trim(),
          contacto_telefono: telefono.trim(),
          mensaje: mensaje.trim(),
        }),
      });
      onCerrar();
      setToast({
        type: "success",
        titulo: "Solicitud enviada",
        mensaje:
          "Recibimos su solicitud. Nuestro equipo de soporte se contactará para restablecer su clave.",
      });
    } catch (e) {
      setError(e?.message || "No pudimos enviar su solicitud.");
    } finally {
      setEnviando(false);
    }
  }

  // Se renderiza con portal al <body> para que el overlay (position: fixed)
  // cubra el viewport completo y NO quede confinado/recortado por la tarjeta
  // de login, que tiene transform (animación cardFloat) + overflow:hidden.
  return createPortal(
    <div style={styles.modalOverlay} onClick={onCerrar}>
      <div
        style={styles.modalRecuperar}
        className="anim-fade-up"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onCerrar}
          style={styles.modalCerrar}
          aria-label="Cerrar"
        >
          <X size={18} />
        </button>

        <div style={styles.acuerdoIcon}>
          <HelpCircle size={22} />
        </div>
        <h2 style={styles.loginTitulo}>Recuperar contraseña</h2>
        <p style={styles.loginSub}>
          Déjenos sus datos y nuestro equipo de soporte le ayudará a restablecer
          su acceso.
        </p>

        <form onSubmit={enviar} style={styles.form}>
          <label style={styles.label}>
            RUT
            <input
              type="text"
              placeholder="12.345.678-9"
              value={formatearRutVisual(rut)}
              onChange={(e) => setRut(e.target.value)}
              style={styles.input}
              disabled={enviando}
            />
          </label>
          <label style={styles.label}>
            Nombre de contacto
            <input
              type="text"
              placeholder="Su nombre"
              value={nombre}
              onChange={(e) => setNombre(e.target.value)}
              style={styles.input}
              disabled={enviando}
            />
          </label>
          <label style={styles.label}>
            Correo
            <input
              type="email"
              placeholder="correo@empresa.cl"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              style={styles.input}
              disabled={enviando}
            />
          </label>
          <label style={styles.label}>
            Teléfono
            <input
              type="tel"
              placeholder="+56 9 1234 5678"
              value={telefono}
              onChange={(e) => setTelefono(formatearTelefonoCL(e.target.value))}
              style={styles.input}
              disabled={enviando}
            />
          </label>
          <label style={styles.label}>
            Mensaje (opcional)
            <textarea
              placeholder="Cuéntenos brevemente su situación…"
              value={mensaje}
              onChange={(e) => setMensaje(e.target.value)}
              style={{ ...styles.input, minHeight: 70, resize: "vertical" }}
              disabled={enviando}
            />
          </label>

          {error && <div style={styles.errorBox}>{error}</div>}

          <button
            type="submit"
            style={{ ...styles.btnPrimario, marginTop: 4 }}
            disabled={enviando}
          >
            {enviando ? "Enviando…" : "Enviar solicitud"}
          </button>
        </form>
      </div>
    </div>,
    document.body,
  );
}

function BrandPortalCliente() {
  return (
    <div style={styles.loginBrand} className="anim-brand">
      <img
        src="/logo-amsodent.png"
        alt="Amsodent Medical"
        style={styles.loginBrandLogo}
      />
      <div style={styles.loginBrandEyebrow}>Portal del Cliente</div>
    </div>
  );
}

function FeatureItem({ icono: Icono, titulo, texto, delay = 0 }) {
  return (
    <li
      className="feature-item"
      style={{ ...styles.featureItem, animationDelay: `${delay}ms` }}
    >
      <span style={styles.featureIcono}>
        <Icono size={18} />
      </span>
      {/* minWidth 0: sin esto el bloque de texto no baja de su ancho mínimo
          natural y empuja la lista fuera de la pantalla. */}
      <div style={{ minWidth: 0 }}>
        <div style={styles.featureTitulo}>{titulo}</div>
        <div style={styles.featureTexto}>{texto}</div>
      </div>
    </li>
  );
}

/* ──────────────────────────────────────────────────────────────────────
   PASO 3 — Declaración de productos + semáforo
   ────────────────────────────────────────────────────────────────────── */
function PantallaDeclaracion({ cliente, setToast }) {
  const [tab, setTab] = useState("resumen"); // resumen | declaracion | recepcion | inventario | solicitudes | explorador | usuarios
  /* (2026-11-09) El link de pago del correo (?pagar=ID) y los avisos del
     portal (?pedido=ID) abren «Mis cotizaciones» con ese pedido desplegado.
     Antes el parámetro se ignoraba y el cliente caía en el Resumen. */
  const [pedidoDestacado, setPedidoDestacado] = useState(() => {
    const p = new URLSearchParams(window.location.search);
    return Number(p.get("pagar") || p.get("pedido")) || null;
  });
  useEffect(() => {
    if (!pedidoDestacado) return;
    setTab("solicitudes");
    window.history.replaceState({}, "", window.location.pathname);
    // Solo al montar: el parámetro se consume una vez.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  /* (2026-11-09) La campana y el Resumen llevan a una pestaña y, si el aviso
     es de un pedido, lo despliegan. Una pestaña no habilitada cae en Resumen
     (tabActiva lo resuelve). */
  useEffect(() => {
    const ir = (e) => {
      const { tab: destino, pedido } = e.detail || {};
      if (destino) setTab(destino);
      if (pedido) setPedidoDestacado(Number(pedido));
    };
    window.addEventListener(PORTAL_IR_A, ir);
    return () => window.removeEventListener(PORTAL_IR_A, ir);
  }, []);
  /* (2026-10-19) Inventario por lotes de costo: con las tablas listas, en
     Gestión de Stock el stock solo baja, el precio unitario no se edita (es el
     costo promedio de los lotes) y los productos nuevos entran por Inventario. */
  const [inventarioListo, setInventarioListo] = useState(false);
  const [recargaStock, setRecargaStock] = useState(0);
  const [mostrarReunion, setMostrarReunion] = useState(false);
  useEffect(() => {
    apiRequest("/stock-clientes/inventario/estado").then((r) => setInventarioListo(!!r?.listo)).catch(() => setInventarioListo(false));
  }, []);
  const [refrescando, setRefrescando] = useState(false);

  /* Recarga los datos del portal sin recargar la página: así no se pierde el
     carrito ni la pestaña en la que estaba. El evento lo escuchan los paneles
     que cargan lo suyo por su cuenta (stock, showroom, actividad). */
  async function refrescarTodo() {
    if (refrescando) return;
    setRefrescando(true);
    try {
      await cargarSolicitudes();
      window.dispatchEvent(new CustomEvent(PORTAL_REFRESCAR));
    } finally {
      // Un respiro para que el giro del ícono se note; sin esto parece que no
      // hizo nada cuando la respuesta vuelve al instante.
      setTimeout(() => setRefrescando(false), 350);
    }
  }
  /* (2026-09-16) Rol del usuario dentro del RUT: admin puede todo (incluido
     aprobar y pagar); asistente, todo lo demás. Las sesiones antiguas no
     traen usuario, y esas son la cuenta principal → admin. */
  const esAdminPortal = (cliente?.usuario?.rol || "admin") === "admin";
  /* (2026-10-05) Módulos habilitados para esta cuenta: Amsodent decide por
     cliente qué secciones ve. Vienen con el login y se refrescan al entrar
     (y con «Actualizar»). Sin dato = todo habilitado. */
  const [modulos, setModulos] = useState(cliente?.modulos || null);
  useEffect(() => {
    let vivo = true;
    const cargar = () => {
      apiRequest("/stock-clientes/mis-modulos")
        .then((r) => {
          if (!vivo || !r?.modulos) return;
          setModulos(r.modulos);
          try {
            const guardado = JSON.parse(localStorage.getItem(CLIENTE_KEY) || "null");
            if (guardado) localStorage.setItem(CLIENTE_KEY, JSON.stringify({ ...guardado, modulos: r.modulos }));
          } catch { /* sin almacenamiento */ }
        })
        .catch(() => {});
    };
    cargar();
    window.addEventListener(PORTAL_REFRESCAR, cargar);
    return () => { vivo = false; window.removeEventListener(PORTAL_REFRESCAR, cargar); };
  }, []);
  const habilCrudo = (clave) => !modulos || modulos[clave] !== false;
  // Desde dónde se puede pedir: con cualquiera de estas, el carrito existe.
  const puedePedir = ["declaracion", "ofertas", "showroom", "explorador"].some(habilCrudo);
  // Mis cotizaciones queda encendida mientras se pueda pedir (misma regla que el servidor).
  const habil = (clave) => (clave === "solicitudes" ? habilCrudo(clave) || puedePedir : habilCrudo(clave));
  const permitido = (t) =>
    t === "resumen" ||
    (t === "usuarios" ? esAdminPortal : t === "explorador" ? habil("explorador") || puedePedir : t === "inventario" || t === "recepcion" ? habil("declaracion") && inventarioListo : habil(t));
  const tabActiva = permitido(tab) ? tab : "resumen";
  // Cupo de crédito, para mostrarlo en el resumen comercial (punto 7 y 29).
  const [creditoCliente, setCreditoCliente] = useState(null);
  useEffect(() => {
    apiRequest("/stock-clientes/mi-credito").then(setCreditoCliente).catch(() => setCreditoCliente(null));
  }, []);
  /* (2026-10-02) Ofertas especiales vigentes. Se cargan acá y no dentro de su
     pestaña porque la pestaña dice cuántas hay aunque no esté abierta. */
  const [ofertasPortal, setOfertasPortal] = useState(null);
  const ofertasHabilitadas = habil("ofertas");
  useEffect(() => {
    let vivo = true;
    const vacio = { ofertas: [], items: [], total: 0 };
    if (!ofertasHabilitadas) { setOfertasPortal(vacio); return () => { vivo = false; }; }
    const cargar = () => {
      apiRequest("/stock-clientes/ofertas")
        .then((r) => { if (vivo) setOfertasPortal(r && Array.isArray(r.items) ? r : vacio); })
        .catch(() => { if (vivo) setOfertasPortal(vacio); });
    };
    cargar();
    window.addEventListener(PORTAL_REFRESCAR, cargar);
    return () => { vivo = false; window.removeEventListener(PORTAL_REFRESCAR, cargar); };
  }, [ofertasHabilitadas]);

  /* El carrito vive dentro del panel del Explorador, así que sumar productos
     desde Gestión de Stock tiene que llevar también a esa pestaña; si no, el
     cliente agrega al carrito y no ve nada pasar. */
  useEffect(() => {
    const irAlCarrito = () => setTab("explorador");
    window.addEventListener(CARRITO_ABRIR, irAlCarrito);
    return () => window.removeEventListener(CARRITO_ABRIR, irAlCarrito);
  }, []);
  const [items, setItems] = useState([]);
  // Copia del último estado guardado/cargado, para "Cancelar cambios".
  const [baseline, setBaseline] = useState([]);
  const [historial, setHistorial] = useState([]);
  const [solicitudes, setSolicitudes] = useState([]);
  const [cotizacionesHist, setCotizacionesHist] = useState([]); // cotizaciones del sistema por RUT
  const [cargando, setCargando] = useState(true);
  const [cargandoSolicitudes, setCargandoSolicitudes] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [mostrarSolicitud, setMostrarSolicitud] = useState(false);
  const [mostrarCargaMasiva, setMostrarCargaMasiva] = useState(false);
  // Sucursales (catálogos por dirección). Las gestiona el administrador; aquí
  // solo se seleccionan.
  const [sucursales, setSucursales] = useState([]);
  const [sucursalId, setSucursalId] = useState(null);
  const [mostrarSucursales, setMostrarSucursales] = useState(false);

  // Ubicaciones del cliente (bodega/caja/estante), gestionadas por él.
  const [ubicaciones, setUbicaciones] = useState([]);
  // (2026-10-07) Buscador de la tabla, historial de movimientos (admin) y
  // resumen de cambios antes de guardar.
  const [busquedaStock, setBusquedaStock] = useState("");
  const [movimientos, setMovimientos] = useState({});
  const [historialDe, setHistorialDe] = useState(null);
  const [confirmarGuardar, setConfirmarGuardar] = useState(null);
  const [mostrarUbicaciones, setMostrarUbicaciones] = useState(false);

  async function cargarUbicaciones() {
    try {
      const data = await apiRequest("/stock-clientes/mis-ubicaciones");
      setUbicaciones(Array.isArray(data) ? data : []);
    } catch { /* */ }
  }

  const sucursalActual = useMemo(
    () => sucursales.find((s) => String(s.id) === String(sucursalId)) || null,
    [sucursales, sucursalId],
  );

  async function cargarSucursales(preferirId) {
    try {
      const data = await apiRequest("/stock-clientes/mis-sucursales");
      const lista = Array.isArray(data) ? data : [];
      setSucursales(lista);
      setSucursalId((prev) => {
        const elegido = preferirId ?? prev;
        if (elegido && lista.some((s) => String(s.id) === String(elegido))) return elegido;
        return lista[0]?.id ?? null;
      });
      return lista;
    } catch {
      return [];
    }
  }

  /* Retorno de Webpay (2026-09-16): Transbank devuelve al navegador con
     ?token_ws=… El pago no se da por hecho aquí — se manda el token al
     backend, que lo confirma contra Transbank. Si el usuario anula, vuelve
     con TBK_TOKEN y sin token_ws. */
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const token = params.get("token_ws");
    const anulado = params.get("TBK_TOKEN");
    if (!token && !anulado) return;
    // La URL se limpia siempre, para que recargar no reintente el pago.
    const limpia = () => window.history.replaceState({}, "", window.location.pathname);

    if (!token) {
      limpia();
      setToast({ type: "warning", titulo: "Pago anulado", mensaje: "No se completó el pago. Puedes intentarlo de nuevo cuando quieras." });
      return;
    }
    (async () => {
      try {
        const r = await apiRequest("/stock-clientes/pagos/webpay/confirmar", {
          method: "POST",
          body: JSON.stringify({ token_ws: token }),
        });
        limpia();
        setToast({
          type: r?.aprobada ? "success" : "error",
          titulo: r?.aprobada ? "Pago confirmado" : "El pago no se completó",
          mensaje: r?.mensaje || (r?.aprobada ? "Tienen un plazo de 48 a 72 hrs para despachar el pedido." : "Intenta nuevamente."),
        });
        cargarSolicitudes();
      } catch (e) {
        limpia();
        setToast({ type: "error", titulo: "No pudimos confirmar el pago", mensaje: e?.message || "Contáctanos para verificarlo." });
      }
    })();
    // Solo al montar: el retorno de Transbank ocurre una vez.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* Refresco automático al enviar un pedido: el carrito avisa por evento y acá
     se recarga la lista y se salta a "Mis cotizaciones", donde el cliente ve
     inmediatamente lo que acaba de mandar. */
  useEffect(() => {
    const alEnviar = () => {
      cargarSolicitudes();
      setTab("solicitudes");
    };
    window.addEventListener(PEDIDO_ENVIADO, alEnviar);
    return () => window.removeEventListener(PEDIDO_ENVIADO, alEnviar);
    // cargarSolicitudes se redefine en cada render pero siempre hace lo mismo.
  }, []);

  async function cargarSolicitudes() {
    setCargandoSolicitudes(true);
    try {
      const [data, hist] = await Promise.all([
        apiRequest("/stock-clientes/mis-solicitudes"),
        apiRequest("/stock-clientes/mis-cotizaciones").catch(() => []),
      ]);
      setSolicitudes(Array.isArray(data) ? data : []);
      setCotizacionesHist(Array.isArray(hist) ? hist : []);
    } catch {
      // silencioso — no rompe la UI
    } finally {
      setCargandoSolicitudes(false);
      // Cambió algo en los pedidos (aprobó, pagó, respondió): la campana y el
      // Resumen recalculan los pendientes.
      window.dispatchEvent(new Event(NOTIF_REFRESCAR));
    }
  }

  // Cargar sucursales + ubicaciones al montar.
  useEffect(() => {
    cargarSucursales();
    cargarUbicaciones();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Cargar catálogo + declaraciones de la sucursal activa.
  // (2026-12-08) Pedido de Ariel: «cuando hago una acción en el portal (p. ej.
  // una recepción de factura) se actualiza todo el portal; solo debería
  // actualizarse el módulo correspondiente». Recargar la MISMA sucursal (por
  // recargaStock, tras una recepción o un ajuste de inventario) ahora es
  // silencioso: no pasa por «Cargando…», que desmontaba todas las secciones.
  const sucursalCargadaRef = useRef(null);
  useEffect(() => {
    if (!sucursalId) return;
    let cancel = false;
    const silencioso = sucursalCargadaRef.current === sucursalId;
    async function cargar() {
      if (!silencioso) setCargando(true);
      try {
        const qs = `?sucursal_id=${sucursalId}`;
        const [productos, decls, solics, cots] = await Promise.all([
          apiRequest(`/stock-clientes/mis-productos${qs}`),
          apiRequest(`/stock-clientes/mis-declaraciones${qs}`),
          apiRequest("/stock-clientes/mis-solicitudes").catch(() => []),
          apiRequest("/stock-clientes/mis-cotizaciones").catch(() => []),
        ]);
        if (cancel) return;
        setSolicitudes(Array.isArray(solics) ? solics : []);
        setCotizacionesHist(Array.isArray(cots) ? cots : []);
        const lista = Array.isArray(productos) ? productos : [];
        if (lista.length === 0) {
          const vacio = [crearItemVacio()];
          setItems(vacio);
          setBaseline(vacio.map((o) => ({ ...o })));
        } else {
          const mapeados = lista.map((p) => ({
            id: p.id,
            nombre: p.nombre,
            sku: p.sku || "",
            marca: p.marca || "",
            unidad: p.unidad || "",
            stock_actual: p.stock_actual ?? "",
            stock_bajo: p.stock_alerta ?? "",
            stock_minimo: p.stock_minimo ?? "",
            // El backend puede devolver el precio como numérico "19900.00";
            // se normaliza a entero de pesos para que el estado siempre tenga
            // dígitos limpios (evita que "19900.00" se lea como 1.990.000).
            precio_unitario:
              p.precio_unitario == null || p.precio_unitario === ""
                ? ""
                : String(Math.round(Number(p.precio_unitario))),
            ubicacion_id: p.ubicacion_id ?? "",
          }));
          setItems(mapeados);
          setBaseline(mapeados.map((o) => ({ ...o })));
        }
        setHistorial(Array.isArray(decls) ? decls : []);
        sucursalCargadaRef.current = sucursalId;
      } catch (e) {
        if (!cancel) {
          setToast({ type: "error", mensaje: e?.message || "No pudimos cargar sus productos." });
          // Al refrescar en silencio se conserva lo que ya se veía.
          if (!silencioso) setItems([crearItemVacio()]);
        }
      } finally {
        if (!cancel && !silencioso) setCargando(false);
      }
    }
    cargar();
    return () => {
      cancel = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sucursalId, recargaStock]);

  // Últimos 5 movimientos por producto (solo el administrador de la cuenta).
  async function cargarMovimientos() {
    if (!esAdminPortal || !sucursalId) return;
    try {
      const r = await apiRequest(`/stock-clientes/mis-movimientos?sucursal_id=${sucursalId}`);
      setMovimientos(r?.movimientos || {});
    } catch {
      setMovimientos({});
    }
  }
  useEffect(() => { cargarMovimientos(); /* al cambiar de sucursal */ }, [sucursalId, esAdminPortal]); // eslint-disable-line react-hooks/exhaustive-deps

  function crearItemVacio() {
    return {
      nombre: "",
      sku: "",
      marca: "",
      unidad: "",
      stock_actual: "",
      stock_bajo: "",
      stock_minimo: "",
      precio_unitario: "",
      ubicacion_id: "",
    };
  }

  function actualizarItem(idx, campo, valor) {
    setItems((prev) => {
      const next = [...prev];
      next[idx] = { ...next[idx], [campo]: valor };
      return next;
    });
  }

  function agregarItem() {
    setItems((prev) => [...prev, crearItemVacio()]);
  }

  function eliminarItem(idx) {
    setItems((prev) => (prev.length === 1 ? [crearItemVacio()] : prev.filter((_, i) => i !== idx)));
  }

  // Descarta los cambios no guardados y vuelve al último estado guardado.
  function revertirCambios() {
    setItems(baseline.length ? baseline.map((o) => ({ ...o })) : [crearItemVacio()]);
  }

  // Carga masiva: incorpora a la tabla los productos leídos de un archivo.
  // Si `reemplazar` es true sustituye la lista; si no, los agrega al final
  // (descartando las filas vacías actuales). El cliente revisa y luego guarda.
  function cargarMasivo(filasNuevas, reemplazar) {
    const nuevas = (filasNuevas || []).map((f) => ({ ...crearItemVacio(), ...f }));
    if (nuevas.length === 0) return;
    setItems((prev) => {
      if (reemplazar) return nuevas;
      const actuales = prev.filter(
        (it) => String(it.nombre || "").trim() || String(it.sku || "").trim(),
      );
      const combinadas = [...actuales, ...nuevas];
      return combinadas.length ? combinadas : [crearItemVacio()];
    });
    setMostrarCargaMasiva(false);
    setToast({
      type: "success",
      titulo: "Productos cargados",
      mensaje: `Se agregaron ${nuevas.length} producto${nuevas.length === 1 ? "" : "s"} a la tabla. Revise y presione "Guardar stock".`,
    });
  }

  // Hay cambios pendientes si la tabla difiere del último estado guardado.
  const hayCambios = useMemo(
    () => JSON.stringify(items) !== JSON.stringify(baseline),
    [items, baseline],
  );

  const { totales, itemsCriticos, itemsBajos } = useMemo(() => {
    const tot = { total: 0, verdes: 0, amarillos: 0, rojos: 0, valor: 0 };
    const criticos = [];
    const bajos = [];
    for (const it of items) {
      if (!String(it.nombre || "").trim()) continue;
      const s = semaforoColor(it.stock_actual, it.stock_minimo, it.stock_bajo);
      tot.total += 1;
      tot.valor +=
        (Number(it.stock_actual) || 0) * parsePrecio(it.precio_unitario);
      if (s === "rojo") {
        tot.rojos += 1;
        criticos.push(it);
      } else if (s === "amarillo") {
        tot.amarillos += 1;
        bajos.push(it);
      } else {
        tot.verdes += 1;
      }
    }
    return { totales: tot, itemsCriticos: criticos, itemsBajos: bajos };
  }, [items]);

  // (2026-10-07) «Guardar stock» primero muestra el resumen de cambios.
  function pedirConfirmacion() {
    if (!items.some((it) => String(it.nombre || "").trim())) {
      setToast({ type: "warning", mensaje: "Agregue al menos un producto antes de guardar." });
      return;
    }
    if (inventarioListo) {
      const subidos = items.filter((it) => it.id && stockGuardado.has(it.id) && (Number(it.stock_actual) || 0) > stockGuardado.get(it.id) + 1e-9);
      if (subidos.length) {
        setToast({
          type: "warning",
          titulo: "Aquí el stock solo puede bajar",
          mensaje: `Para sumar stock a «${subidos[0].nombre}»${subidos.length > 1 ? ` y ${subidos.length - 1} más` : ""} usa Recepción o Inventario: cada ingreso queda con su costo.`,
        });
        return;
      }
    }
    setConfirmarGuardar(resumenCambiosStock(baseline, items));
  }

  // Stock guardado de cada producto (por id): aquí solo se puede bajar.
  const stockGuardado = useMemo(() => new Map(baseline.filter((b) => b.id).map((b) => [b.id, Number(b.stock_actual) || 0])), [baseline]);

  /* (2026-11-06, pedido de Ariel) «El stock actual solo puede tener la opción
     de disminuir: el stock positivo se determina solamente en Inventario
     cuando cargamos». Antes el campo dejaba escribir un número mayor y recién
     al guardar avisaba; ahora el control no sube: lo escrito se recorta al
     stock guardado y el botón «−» rebaja de a una unidad. */
  function cambiarStock(idx, it, valor) {
    const tope = inventarioListo ? (it.id && stockGuardado.has(it.id) ? stockGuardado.get(it.id) : 0) : null;
    if (tope == null || valor === "") { actualizarItem(idx, "stock_actual", valor); return; }
    const n = Number(valor);
    if (!Number.isFinite(n)) return;
    actualizarItem(idx, "stock_actual", n >= tope ? tope : n < 0 ? 0 : valor);
  }

  async function guardar() {
    const limpios = items
      .map((it) => {
        const minimo = Number(it.stock_minimo) || 0;
        // El cliente declara el umbral de stock bajo (amarillo) por producto.
        const bajoNum = Number(it.stock_bajo);
        const stock_alerta =
          Number.isFinite(bajoNum) && bajoNum > 0 ? bajoNum : null;
        // Precio como entero de pesos (sin separadores), nunca 19,9 por miles.
        const precioNum = parsePrecio(it.precio_unitario);
        const precio_unitario = precioNum > 0 ? precioNum : null;
        return {
          id: it.id || undefined,
          nombre: String(it.nombre || "").trim(),
          sku: String(it.sku || "").trim() || undefined,
          marca: String(it.marca || "").trim() || undefined,
          unidad: String(it.unidad || "").trim() || undefined,
          stock_actual: Number(it.stock_actual) || 0,
          stock_minimo: minimo,
          stock_alerta,
          precio_unitario,
          ubicacion_id: it.ubicacion_id ? Number(it.ubicacion_id) : null,
        };
      })
      .filter((it) => it.nombre.length > 0);

    if (limpios.length === 0) {
      setToast({ type: "warning", mensaje: "Agregue al menos un producto antes de guardar." });
      return;
    }

    setGuardando(true);
    try {
      const res = await apiRequest("/stock-clientes/declaracion", {
        method: "POST",
        body: JSON.stringify({ items: limpios, sucursal_id: sucursalId }),
      });
      const decl = res?.declaracion;
      const totalAlertas = (decl?.total_rojos || 0) + (decl?.total_amarillos || 0);
      const tieneAlerta = totalAlertas > 0;
      setToast({
        type: tieneAlerta ? "warning" : "success",
        titulo: "Declaración guardada",
        mensaje: tieneAlerta
          ? `Avisaremos al equipo: ${totalAlertas} producto${totalAlertas === 1 ? "" : "s"} requieren atención.`
          : "Todos sus productos están por sobre el mínimo declarado.",
      });
      // El estado guardado pasa a ser la nueva línea base para "Cancelar cambios".
      setBaseline(items.map((o) => ({ ...o })));
      setConfirmarGuardar(null);
      cargarMovimientos();
      // refresca el historial
      const decls = await apiRequest("/stock-clientes/mis-declaraciones").catch(() => []);
      setHistorial(Array.isArray(decls) ? decls : []);
    } catch (e) {
      setToast({ type: "error", mensaje: e?.message || "No pudimos guardar la declaración." });
    } finally {
      setGuardando(false);
    }
  }

  // Productos en estado bajo o crítico, para el reporte exportable.
  function filasReporte() {
    return items
      .filter((it) => String(it.nombre || "").trim())
      .map((it) => ({
        ...it,
        sem: semaforoColor(it.stock_actual, it.stock_minimo, it.stock_bajo),
      }))
      .filter((r) => r.sem === "rojo" || r.sem === "amarillo");
  }

  // (2026-11-16) Sale como .xlsx de verdad (antes era un CSV), igual que el inventario completo.
  async function exportarAlertasExcel() {
    const filas = filasReporte();
    if (filas.length === 0) {
      setToast({
        type: "warning",
        mensaje: "No hay productos en estado bajo o crítico para exportar.",
      });
      return;
    }
    const headers = [
      "Producto",
      "Marca",
      "Formato",
      "Stock actual",
      "Stock bajo",
      "Stock crítico",
      // (2026-11-05) Con Inventario el precio es el promedio ponderado de los lotes.
      inventarioListo ? "Precio unitario promedio" : "Precio unitario",
      "Total",
      "Estado",
    ];
    const rows = filas.map((r) => [
      r.nombre,
      r.marca || "",
      r.unidad || "",
      Number(r.stock_actual) || 0,
      numeroOVacio(r.stock_bajo),
      numeroOVacio(r.stock_minimo),
      parsePrecio(r.precio_unitario),
      (Number(r.stock_actual) || 0) * parsePrecio(r.precio_unitario),
      r.sem === "rojo" ? "Crítico" : "Bajo",
    ]);
    const ok = await descargarExcel(`reporte-stock-${hoyChile()}.xlsx`, [
      { nombre: "Stock bajo y crítico", headers, rows, formatos: { 6: "$#,##0", 7: "$#,##0" } },
    ]);
    if (!ok) setToast({ type: "error", mensaje: "No pudimos generar el Excel. Intente nuevamente." });
  }

  /* (2026-11-16) Pedido de Ariel: descargar el inventario COMPLETO en Excel y
     en PDF (hasta ahora solo salía el reporte de productos en alerta). Va todo
     lo de la sucursal elegida, tal como está en pantalla —incluidos los
     cambios sin guardar— y sin importar lo escrito en el buscador. */
  function filasInventario() {
    const ubic = new Map(ubicaciones.map((u) => [String(u.id), u.nombre]));
    return items
      .filter((it) => String(it.nombre || "").trim())
      .map((it) => {
        const stock = Number(it.stock_actual) || 0;
        const precio = parsePrecio(it.precio_unitario);
        const sem = semaforoColor(it.stock_actual, it.stock_minimo, it.stock_bajo);
        return { ...it, stock, precio, total: stock * precio, sem, estado: SEMAFORO_BADGES[sem].label, ubicacion: ubic.get(String(it.ubicacion_id)) || "" };
      });
  }

  function sinProductosParaDescargar(filas) {
    if (filas.length > 0) return false;
    setToast({ type: "warning", mensaje: "Todavía no hay productos en el inventario para descargar." });
    return true;
  }

  async function descargarInventarioExcel() {
    const filas = filasInventario();
    if (sinProductosParaDescargar(filas)) return;
    const ok = await descargarExcel(`inventario-${slugArchivo(sucursalActual?.nombre)}${hoyChile()}.xlsx`, [
      {
        nombre: "Inventario",
        headers: [
          "SKU",
          "Producto",
          "Marca",
          "Formato",
          "Ubicación",
          "Stock actual",
          "Stock bajo",
          "Stock crítico",
          inventarioListo ? "Precio unitario promedio" : "Precio unitario",
          "Total",
          "Estado",
        ],
        rows: filas.map((r) => [
          r.sku || "",
          r.nombre,
          r.marca || "",
          r.unidad || "",
          r.ubicacion,
          r.stock,
          numeroOVacio(r.stock_bajo),
          numeroOVacio(r.stock_minimo),
          r.precio,
          r.total,
          r.estado,
        ]),
        formatos: { 8: "$#,##0", 9: "$#,##0" },
      },
      {
        nombre: "Resumen",
        headers: ["Dato", "Valor"],
        rows: [
          ["Cliente", cliente.razon_social || ""],
          ["RUT", cliente.rut_formateado || ""],
          ["Sucursal", sucursalActual?.nombre || ""],
          ["Fecha", celdaFecha(hoyChile())],
          ["Productos", filas.length],
          ["Unidades", filas.reduce((a, r) => a + r.stock, 0)],
          ["Productos en stock crítico", filas.filter((r) => r.sem === "rojo").length],
          ["Productos en stock bajo", filas.filter((r) => r.sem === "amarillo").length],
          ["Valor del inventario", celdaMonto(filas.reduce((a, r) => a + r.total, 0))],
        ],
      },
    ]);
    if (!ok) setToast({ type: "error", mensaje: "No pudimos generar el Excel. Intente nuevamente." });
  }

  async function descargarInventarioPDF() {
    const filas = filasInventario();
    if (sinProductosParaDescargar(filas)) return;
    // La columna Ubicación solo se imprime si algún producto tiene una.
    const columnas = [
      { titulo: "Producto", peso: 2.9, valor: (r) => r.nombre },
      { titulo: "SKU", peso: 1, valor: (r) => r.sku || "—" },
      { titulo: "Marca", peso: 1.05, valor: (r) => r.marca || "—" },
      { titulo: "Formato", peso: 0.95, valor: (r) => r.unidad || "—" },
      filas.some((r) => r.ubicacion) && { titulo: "Ubicación", peso: 1.35, valor: (r) => r.ubicacion || "—" },
      { titulo: "Stock", peso: 0.7, alinear: "right", valor: (r) => fmtCant(r.stock) },
      { titulo: "Bajo", peso: 0.6, alinear: "right", valor: (r) => (Number(r.stock_bajo) ? fmtCant(r.stock_bajo) : "—") },
      { titulo: "Crítico", peso: 0.7, alinear: "right", valor: (r) => (Number(r.stock_minimo) ? fmtCant(r.stock_minimo) : "—") },
      { titulo: inventarioListo ? "Precio prom." : "Precio unit.", peso: 1.05, alinear: "right", valor: (r) => fmtMoneda(r.precio) },
      { titulo: "Total", peso: 1.25, alinear: "right", valor: (r) => fmtMoneda(r.total) },
      { titulo: "Estado", peso: 0.9, alinear: "center", valor: (r) => r.estado },
    ].filter(Boolean);
    const ok = await descargarReportePDF({
      filename: `inventario-${slugArchivo(sucursalActual?.nombre)}${hoyChile()}.pdf`,
      titulo: "Inventario",
      subtitulo: inventarioListo ? "Stock de la clínica, valorizado a costo promedio" : "Stock declarado de la clínica",
      meta: [
        { label: "Cliente", valor: cliente.razon_social || "" },
        { label: "RUT", valor: cliente.rut_formateado || "" },
        { label: "Sucursal", valor: sucursalActual?.nombre || "" },
        { label: "Productos", valor: String(filas.length) },
      ],
      resumen: [
        { label: "Unidades", valor: fmtCant(filas.reduce((a, r) => a + r.stock, 0)), tono: "neutro" },
        { label: "Crítico", valor: filas.filter((r) => r.sem === "rojo").length, tono: "rojo" },
        { label: "Bajo", valor: filas.filter((r) => r.sem === "amarillo").length, tono: "amarillo" },
        { label: "Valor del inventario", valor: fmtMoneda(filas.reduce((a, r) => a + r.total, 0)), tono: "neutro" },
      ],
      headers: columnas.map((c) => c.titulo),
      aligns: columnas.map((c) => c.alinear || "left"),
      pesos: columnas.map((c) => c.peso),
      compacto: true,
      rows: filas.map((r) => columnas.map((c) => c.valor(r))),
    });
    if (!ok) setToast({ type: "error", mensaje: "No pudimos generar el PDF. Intente nuevamente." });
  }

  async function imprimirReporte() {
    const filas = filasReporte();
    if (filas.length === 0) {
      setToast({
        type: "warning",
        mensaje: "No hay productos en estado bajo o crítico para exportar.",
      });
      return;
    }
    const nCriticos = filas.filter((r) => r.sem === "rojo").length;
    const nBajos = filas.filter((r) => r.sem === "amarillo").length;
    const valorAlerta = filas.reduce(
      (acc, r) =>
        acc + (Number(r.stock_actual) || 0) * parsePrecio(r.precio_unitario),
      0,
    );
    const fecha = new Date().toISOString().slice(0, 10);
    const ok = await descargarReportePDF({
      filename: `reporte-stock-${fecha}.pdf`,
      titulo: "Reporte de stock bajo y crítico",
      subtitulo: "Productos que requieren reposición",
      meta: [
        { label: "Cliente", valor: cliente.razon_social || "" },
        { label: "RUT", valor: cliente.rut_formateado || "" },
        { label: "Productos en alerta", valor: String(filas.length) },
      ],
      resumen: [
        { label: "Crítico", valor: nCriticos, tono: "rojo" },
        { label: "Bajo", valor: nBajos, tono: "amarillo" },
        { label: "Valor en alerta", valor: fmtMoneda(valorAlerta), tono: "neutro" },
      ],
      headers: [
        "Producto",
        "Marca",
        "Formato",
        "Stock actual",
        "Stock bajo",
        "Stock crítico",
        "Total",
        "Estado",
      ],
      aligns: [
        "left",
        "left",
        "left",
        "right",
        "right",
        "right",
        "right",
        "center",
      ],
      rows: filas.map((r) => [
        r.nombre,
        r.marca || "—",
        r.unidad || "—",
        Number(r.stock_actual) || 0,
        r.stock_bajo || "—",
        r.stock_minimo || "—",
        fmtMoneda((Number(r.stock_actual) || 0) * parsePrecio(r.precio_unitario)),
        r.sem === "rojo" ? "Crítico" : "Bajo",
      ]),
    });
    if (!ok) {
      setToast({
        type: "error",
        mensaje: "No pudimos generar el PDF. Intente nuevamente.",
      });
    }
  }

  if (cargando) {
    return (
      <div style={{ textAlign: "center", padding: 60, color: "#475569" }}>
        Cargando sus productos…
      </div>
    );
  }

  const tieneCritico = totales.rojos > 0;
  const tieneBajo = totales.amarillos > 0;
  const nombreCliente = cliente.razon_social || cliente.rut_formateado;
  // Si el nombre viene en MAYÚSCULAS (como suele venir de los maestros),
  // lo bajamos a minúsculas para que el `text-transform: capitalize` del CSS
  // produzca un Title Case legible.
  const nombreClienteDisplay =
    nombreCliente === nombreCliente.toUpperCase()
      ? nombreCliente.toLowerCase()
      : nombreCliente;
  const iniciales = getIniciales(nombreCliente);

  // Mensaje de estado contextual según el semáforo agregado.
  const estadoInfo = tieneCritico
    ? {
        tono: "rojo",
        titulo: `${totales.rojos} producto(s) en estado crítico`,
        mensaje:
          "Coordinaremos su reposición a la brevedad. Al guardar, alertaremos a nuestro equipo.",
      }
    : tieneBajo
      ? {
          tono: "amarillo",
          titulo: `${totales.amarillos} producto(s) acercándose al mínimo`,
          mensaje:
            "Conviene reponer en los próximos días. Nuestro equipo recibirá un aviso al guardar.",
        }
      : totales.total > 0
        ? {
            tono: "verde",
            titulo: "Stock al día",
            mensaje: "Todos sus productos están por sobre el mínimo declarado.",
          }
        : null;

  return (
    <div style={styles.declWrap} className="anim-fade-up">
      {/* Hero card del cliente */}
      <div style={styles.heroCard} className="hero-card">
        <div style={styles.heroGlow} aria-hidden />

        <div style={styles.heroTop}>
          <div style={styles.heroLeft}>
            <div className="nvd-avatar-caja">
              <div style={styles.avatarRing}>
                <div style={styles.avatar}>{iniciales}</div>
              </div>
              <GorroNavidad className="nvd-gorro-avatar-portal" />
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={styles.heroNombre}>{nombreClienteDisplay}</div>
              <div style={styles.heroMeta}>
                <span style={styles.heroRut}>{cliente.rut_formateado}</span>
                {historial[0]?.fecha && habil("declaracion") && (
                  <>
                    <span style={styles.heroDivider} />
                    <span style={styles.heroUltimaInline}>
                      Última declaración: {fmtFechaHora(historial[0].fecha)}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          {habil("declaracion") && <div style={styles.kpiRow}>
            <MetricCard label="Productos" valor={totales.total} tono="neutro" />
            <MetricCard label="OK" valor={totales.verdes} tono="verde" />
            <MetricCard label="Bajo" valor={totales.amarillos} tono="amarillo" />
            <MetricCard
              label="Crítico"
              valor={totales.rojos}
              tono="rojo"
              pulse={tieneCritico}
            />
          </div>}
        </div>

        {tabActiva === "declaracion" && estadoInfo && (
          <EstadoBanner
            info={estadoInfo}
            criticos={itemsCriticos}
            bajos={itemsBajos}
          />
        )}
      </div>

      {/* Tabs */}
      <TabNavigator
        tab={tabActiva}
        onChange={setTab}
        contadorSolicitudes={solicitudes.length}
        contadorOfertas={ofertasPortal?.total || 0}
        esAdminPortal={esAdminPortal}
        habil={habil}
        puedePedir={puedePedir}
        conInventario={inventarioListo}
      />

      {/* (2026-11-09) Los avisos sin leer ya no van como franja sobre las
          pestañas: están en la campana de la barra superior y en el bloque
          «Pendientes / Novedades» del Resumen. */}

      {/* (2026-10-01) Refrescar. El portal carga sus datos al entrar y despues
          se queda quieto: si Amsodent valida un pedido o despacha mientras el
          cliente lo tiene abierto, no se entera. Esto recarga sin recargar la
          página, que es lo que vacía el carrito y obliga a reubicarse. */}
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
        {/* (2026-10-19) Pedir una cita o reunión: le llega a Lisbeth para agendarla. */}
        <button
          type="button"
          onClick={() => setMostrarReunion(true)}
          className="btn-solicitar-reunion"
          title="Pídenos una reunión: te contactamos para agendarla"
          style={{
            display: "inline-flex", alignItems: "center", gap: 6,
            border: `1px solid ${TEAL}`, background: "#f0fdfa", color: TEAL, fontWeight: 600,
            borderRadius: 999, padding: "6px 13px", fontSize: 12.5, fontFamily: "inherit", cursor: "pointer",
          }}
        >
          <CalendarPlus size={13} /> Solicitar reunión
        </button>
        <button
          type="button"
          onClick={refrescarTodo}
          disabled={refrescando}
          title="Volver a cargar tus datos"
          style={{
            display: "inline-flex", alignItems: "center", gap: 6,
            border: "1px solid #e2e8f0", background: "#fff", color: "#475569",
            borderRadius: 999, padding: "6px 13px", fontSize: 12.5, fontFamily: "inherit",
            cursor: refrescando ? "wait" : "pointer", opacity: refrescando ? 0.6 : 1,
          }}
        >
          <RefreshCw size={13} style={refrescando ? { animation: "girar 1s linear infinite" } : undefined} />
          {refrescando ? "Actualizando…" : "Actualizar"}
        </button>
      </div>

      {mostrarReunion && <ModalSolicitarReunion onCerrar={() => setMostrarReunion(false)} setToast={setToast} />}

      {tabActiva === "resumen" ? (
        <DashboardComercial
          items={items}
          solicitudes={solicitudes}
          cotizaciones={cotizacionesHist}
          credito={creditoCliente}
          onIrA={setTab}
          puedeIr={permitido}
          conStock={habil("declaracion")}
        />
      ) : tabActiva === "usuarios" ? (
        <PanelUsuariosPortal setToast={setToast} usuarioActual={cliente?.usuario || null} />
      ) : tabActiva === "ofertas" ? (
        <PanelOfertas datos={ofertasPortal} />
      ) : tabActiva === "showroom" ? (
        <PanelShowroom />
      ) : tabActiva === "actividad" ? (
        <PanelHistorialPortal />
      ) : tabActiva === "facturas" ? (
        <PanelFacturas />
      ) : tabActiva === "postventa" ? (
        <PostventaPortal apiRequest={apiRequest} eventoRefrescar={PORTAL_REFRESCAR} setToast={setToast} />
      ) : tabActiva === "explorador" ? (
        // Sin Explorador habilitado, la pestaña muestra solo el carrito ("Mi pedido").
        <PanelExploradorPrecios soloCarrito={!habil("explorador")} />
      ) : tabActiva === "recepcion" ? (
        <PanelRecepcion
          sucursalId={sucursalId}
          sucursales={sucursales}
          onCambiarSucursal={(v) => setSucursalId(v || null)}
          setToast={setToast}
          onCambio={() => setRecargaStock((n) => n + 1)}
        />
      ) : tabActiva === "inventario" ? (
        <PanelInventario
          cliente={cliente}
          sucursalId={sucursalId}
          sucursales={sucursales}
          onCambiarSucursal={(v) => setSucursalId(v || null)}
          setToast={setToast}
          esAdminPortal={esAdminPortal}
          onCambio={() => setRecargaStock((n) => n + 1)}
        />
      ) : tabActiva === "solicitudes" ? (
        <PanelMisSolicitudes
          solicitudes={solicitudes}
          cotizacionesHist={cotizacionesHist}
          cargando={cargandoSolicitudes}
          onSolicitarNueva={() => setMostrarSolicitud(true)}
          esAdminPortal={esAdminPortal}
          onRecargar={cargarSolicitudes}
          setToast={setToast}
          onIrAExplorador={() => setTab("explorador")}
          abrirPedidoId={pedidoDestacado}
          onPedidoAbierto={() => setPedidoDestacado(null)}
        />
      ) : (
      /* Listado de productos */
      <div style={styles.declCard}>
        <div style={styles.declCardHeader}>
          <div>
            <div style={styles.declTitulo}>{inventarioListo ? "Stock de la clínica" : "Inventario Clínica"}</div>
            <div style={styles.declSub}>
              {inventarioListo
                ? "Registre lo que se usa: aquí el stock solo puede disminuir (botón «−» o escribiendo una cantidad menor). Lo que entra se carga en Inventario o en Recepción, con su costo. El precio unitario promedio es el costo promedio de lo que queda."
                : "Declare su stock actual y los umbrales de stock bajo y crítico. El semáforo se calcula automáticamente."}
              {!esAdminPortal && " El stock bajo y el crítico los define el administrador de la cuenta."}
            </div>
          </div>
          <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
            {(() => {
              const sinProductos = !items.some((it) => String(it.nombre || "").trim());
              const sinAlertas = itemsCriticos.length + itemsBajos.length === 0;
              const motivoAlertas = sinAlertas ? "No hay productos en estado bajo o crítico." : undefined;
              return (
                <ExportarControl
                  disabled={sinProductos}
                  titulo={sinProductos ? "Todavía no hay productos en el inventario para descargar." : "Descargar el inventario en Excel o en PDF"}
                  grupos={[
                    {
                      titulo: "Inventario completo",
                      opciones: [
                        { id: "inventario-excel", icono: FileSpreadsheet, texto: "Excel", onClick: descargarInventarioExcel },
                        { id: "inventario-pdf", icono: FileText, texto: "PDF", onClick: descargarInventarioPDF },
                      ],
                    },
                    {
                      titulo: "Solo stock bajo y crítico",
                      opciones: [
                        { id: "alertas-excel", icono: FileSpreadsheet, texto: "Excel", onClick: exportarAlertasExcel, disabled: sinAlertas, motivo: motivoAlertas },
                        { id: "alertas-pdf", icono: FileText, texto: "PDF", onClick: imprimirReporte, disabled: sinAlertas, motivo: motivoAlertas },
                      ],
                    },
                  ]}
                />
              );
            })()}
            {inventarioListo ? (
              <button onClick={() => setTab("recepcion")} style={styles.btnSecundarioOutline} className="btn-hover ir-recepcion" title="Registrar la mercadería que llegó: con su guía, factura o despacho interno, o sin documento">
                <Truck size={15} /> Recibir mercadería
              </button>
            ) : (
              <>
                <button
                  onClick={() => setMostrarCargaMasiva(true)}
                  style={styles.btnSecundarioOutline}
                  className="btn-hover"
                  title="Cargar varios productos desde un archivo Excel o CSV"
                >
                  <Upload size={15} /> Carga masiva
                </button>
                <button onClick={agregarItem} style={styles.btnSecundarioOutline} className="btn-hover">
                  <Plus size={15} /> Agregar producto
                </button>
              </>
            )}
          </div>
        </div>

        {/* Selector de sucursal (catálogo por dirección) */}
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", padding: "0 0 14px", borderBottom: "1px solid #eef2f7", marginBottom: 14 }}>
          <span style={{ fontSize: 13, fontWeight: 600, color: "#334155" }}>Sucursal:</span>
          <DropdownSelect
            value={sucursalId ?? ""}
            onChange={(v) => setSucursalId(v || null)}
            minWidth={240}
            style={{ width: 260, flex: "0 1 260px", minWidth: 180, maxWidth: "100%", height: 38, fontSize: 13.5, borderRadius: 8 }}
            options={sucursales.map((s) => ({ value: s.id, label: s.nombre, detalle: s.direccion || undefined }))}
          />
          {sucursalActual?.comuna && (
            <span style={{ fontSize: 12, color: "#64748b" }}>{sucursalActual.comuna}</span>
          )}
          <button onClick={() => setMostrarUbicaciones(true)} style={styles.btnSecundarioOutline} className="btn-hover" title="Crear o editar tus ubicaciones (bodega, caja, etc.)">
            <MapPin size={15} /> Gestionar ubicaciones
          </button>
          {/* (2026-10-07) Buscador de productos de la tabla. */}
          <div className="buscador-stock" style={{ position: "relative", flex: "1 1 220px", minWidth: 180, maxWidth: 360, marginLeft: "auto" }}>
            <Search size={14} style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", color: "#94a3b8" }} />
            <input
              value={busquedaStock}
              onChange={(e) => setBusquedaStock(e.target.value)}
              placeholder="Buscar producto, SKU, marca o ubicación…"
              aria-label="Buscar en el inventario"
              style={{ width: "100%", height: 38, padding: "0 30px 0 30px", border: "1px solid #cbd5e1", borderRadius: 8, fontSize: 13.5, boxSizing: "border-box" }}
            />
            {busquedaStock && (
              <button type="button" onClick={() => setBusquedaStock("")} title="Limpiar búsqueda" style={{ position: "absolute", right: 6, top: "50%", transform: "translateY(-50%)", border: 0, background: "transparent", cursor: "pointer", color: "#64748b", padding: 2, display: "inline-flex" }}>
                <X size={14} />
              </button>
            )}
          </div>
        </div>
        {busquedaStock.trim() && (
          <div style={{ fontSize: 12.5, color: "#64748b", margin: "-6px 0 10px" }}>
            {(() => {
              const n = filtrarStock(items, busquedaStock, ubicaciones).filter(({ it }) => String(it.nombre || "").trim()).length;
              const total = items.filter((it) => String(it.nombre || "").trim()).length;
              return `Mostrando ${n} de ${total} productos.`;
            })()}
          </div>
        )}

        <div style={styles.tablaWrap}>
          <table style={styles.tabla}>
            <thead>
              <tr>
                <th style={{ ...styles.th, minWidth: 78 }} title="Código o SKU del producto (opcional).">SKU</th>
                <th style={{ ...styles.th, minWidth: 150 }}>Producto</th>
                <th style={{ ...styles.th, minWidth: 88 }}>Marca</th>
                <th style={{ ...styles.th, minWidth: 64 }}>Formato</th>
                <th style={{ ...styles.th, minWidth: 110 }} title="Ubicación física del producto (bodega, caja, estante). Gestiona tu lista con «Gestionar ubicaciones».">Ubicación</th>
                {/* (2026-11-06) Con el control que solo baja (botón «−» + campo) la columna necesita más ancho. */}
                <th style={{ ...styles.th, minWidth: inventarioListo ? 104 : 60, textAlign: "right" }}>
                  Stock actual
                </th>
                <th
                  style={{ ...styles.th, minWidth: 60, textAlign: "right" }}
                  title="Si el stock actual queda en o por debajo de este valor, se marca como bajo (amarillo)."
                >
                  Stock bajo
                </th>
                <th
                  style={{ ...styles.th, minWidth: 60, textAlign: "right" }}
                  title="Si el stock actual queda en o por debajo de este valor, se marca como crítico (rojo)."
                >
                  Stock crítico
                </th>
                {/* (2026-11-05) Pedido de Ariel: la columna se llama «Precio Unitario
                    Promedio» (con Inventario es el promedio ponderado de los lotes). */}
                <th
                  className="th-precio-promedio"
                  style={{ ...styles.th, minWidth: 76, textAlign: "right" }}
                  title={inventarioListo
                    ? "Precio Unitario Promedio: costo promedio de lo que queda, pesado por la cantidad de cada lote del Inventario."
                    : "Precio unitario de referencia para valorizar su inventario."}
                >
                  {inventarioListo ? "Precio unit. promedio" : "Precio unit."}
                </th>
                <th
                  style={{ ...styles.th, minWidth: 72, textAlign: "right" }}
                  title={inventarioListo ? "Stock actual × precio unitario promedio." : "Stock actual × precio unitario."}
                >
                  Total
                </th>
                <th style={{ ...styles.th, minWidth: 76, textAlign: "center" }}>Semáforo</th>
                <th style={{ ...styles.th, width: 34 }} />
              </tr>
            </thead>
            <tbody>
              {filtrarStock(items, busquedaStock, ubicaciones).map(({ it, idx }) => {
                const sem = semaforoColor(it.stock_actual, it.stock_minimo, it.stock_bajo);
                const badge = SEMAFORO_BADGES[sem];
                const Icono = badge.icono;
                const tieneNombre = String(it.nombre || "").trim();
                const borderColor =
                  !tieneNombre
                    ? "transparent"
                    : sem === "rojo"
                      ? "#ef4444"
                      : sem === "amarillo"
                        ? "#f59e0b"
                        : "#22c55e";
                // Tinte sutil del lado izquierdo de la fila según el semáforo
                const tinteFila = !tieneNombre
                  ? "transparent"
                  : sem === "rojo"
                    ? "linear-gradient(90deg, rgba(254,226,226,0.45) 0%, rgba(255,255,255,0) 32%)"
                    : sem === "amarillo"
                      ? "linear-gradient(90deg, rgba(254,243,199,0.45) 0%, rgba(255,255,255,0) 32%)"
                      : "linear-gradient(90deg, rgba(220,252,231,0.32) 0%, rgba(255,255,255,0) 32%)";
                return (
                  <tr
                    key={idx}
                    className="row-hover"
                    style={{
                      ...styles.tr,
                      boxShadow: `inset 4px 0 0 ${borderColor}`,
                      background: tinteFila,
                    }}
                  >
                    <td style={styles.td}>
                      <input
                        type="text"
                        value={it.sku}
                        onChange={(e) => actualizarItem(idx, "sku", e.target.value)}
                        placeholder="Código…"
                        style={styles.cellInput}
                      />
                    </td>
                    <td style={styles.td}>
                      <input
                        type="text"
                        value={it.nombre}
                        onChange={(e) => actualizarItem(idx, "nombre", e.target.value)}
                        placeholder="Ej: Resina compuesta A2"
                        style={styles.cellInput}
                      />
                    </td>
                    <td style={styles.td}>
                      <input
                        type="text"
                        value={it.marca}
                        onChange={(e) => actualizarItem(idx, "marca", e.target.value)}
                        placeholder="Ej: 3M, Kerr…"
                        style={styles.cellInput}
                      />
                    </td>
                    <td style={styles.td}>
                      <input
                        type="text"
                        value={it.unidad}
                        onChange={(e) => actualizarItem(idx, "unidad", e.target.value)}
                        placeholder="Ej: caja, frasco, set…"
                        style={styles.cellInput}
                      />
                    </td>
                    <td style={styles.td}>
                      <DropdownSelect
                        value={it.ubicacion_id ?? ""}
                        onChange={(v) => actualizarItem(idx, "ubicacion_id", v)}
                        className=""
                        minWidth={170}
                        placeholder="—"
                        style={{ ...styles.cellInput, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 4, textAlign: "left" }}
                        options={[{ value: "", label: "—" }, ...ubicaciones.map((u) => ({ value: u.id, label: u.nombre }))]}
                      />
                    </td>
                    <td style={styles.td}>
                      {inventarioListo ? (() => {
                        // Solo baja: «−» rebaja una unidad y lo escrito no pasa del stock guardado.
                        const tope = it.id && stockGuardado.has(it.id) ? stockGuardado.get(it.id) : 0;
                        const actual = Number(it.stock_actual) || 0;
                        const rebajado = actual < tope - 1e-9;
                        return (
                          <div className="stock-solo-baja" style={{ display: "flex", alignItems: "center", gap: 4 }}>
                            <button
                              type="button"
                              className="stock-menos"
                              onClick={() => cambiarStock(idx, it, String(Math.max(0, Math.round((actual - 1) * 100) / 100)))}
                              disabled={actual <= 0}
                              title="Rebajar una unidad"
                              aria-label={`Rebajar una unidad de ${it.nombre || "este producto"}`}
                              style={{ flex: "0 0 26px", width: 26, height: 30, borderRadius: 6, border: "1px solid #cbd5e1", background: actual <= 0 ? "#f1f5f9" : "#fff", color: actual <= 0 ? "#cbd5e1" : "#334155", fontSize: 16, fontWeight: 700, lineHeight: 1, cursor: actual <= 0 ? "not-allowed" : "pointer", padding: 0 }}
                            >
                              −
                            </button>
                            <input
                              type="number"
                              min="0"
                              max={tope}
                              step="any"
                              value={it.stock_actual}
                              onChange={(e) => cambiarStock(idx, it, e.target.value)}
                              placeholder="0"
                              disabled={tope <= 0}
                              title={tope <= 0 ? "Sin stock: lo que entra se carga en Inventario o en Recepción." : `Aquí el stock solo puede bajar (lo que se usa): como máximo ${tope.toLocaleString("es-CL")}. Lo que entra se carga en Inventario o en Recepción.`}
                              style={{ ...styles.cellInput, textAlign: "right", minWidth: 0, flex: "1 1 auto", ...(rebajado ? { borderColor: "#f59e0b", background: "#fffbeb" } : {}), ...(tope <= 0 ? { background: "#f8fafc", color: "#64748b", cursor: "not-allowed" } : {}) }}
                            />
                          </div>
                        );
                      })() : (
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={it.stock_actual}
                        onChange={(e) => actualizarItem(idx, "stock_actual", e.target.value)}
                        placeholder="0"
                        style={{ ...styles.cellInput, textAlign: "right" }}
                      />
                      )}
                    </td>
                    <td style={styles.td}>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={it.stock_bajo}
                        onChange={(e) => actualizarItem(idx, "stock_bajo", e.target.value)}
                        placeholder="0"
                        disabled={!esAdminPortal}
                        title={esAdminPortal ? undefined : "Solo el administrador de la cuenta cambia el stock bajo"}
                        style={{ ...styles.cellInput, textAlign: "right", ...(esAdminPortal ? {} : { background: "#f8fafc", color: "#64748b", cursor: "not-allowed" }) }}
                      />
                    </td>
                    <td style={styles.td}>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={it.stock_minimo}
                        onChange={(e) => actualizarItem(idx, "stock_minimo", e.target.value)}
                        placeholder="0"
                        disabled={!esAdminPortal}
                        title={esAdminPortal ? undefined : "Solo el administrador de la cuenta cambia el stock crítico"}
                        style={{ ...styles.cellInput, textAlign: "right", ...(esAdminPortal ? {} : { background: "#f8fafc", color: "#64748b", cursor: "not-allowed" }) }}
                      />
                    </td>
                    <td style={styles.td}>
                      {inventarioListo ? (
                        // (2026-10-19) No se edita: es el costo promedio de los lotes del Inventario.
                        <span className="precio-promedio" title="Costo promedio de lo que queda (lotes del Inventario)" style={{ display: "block", textAlign: "right", padding: "0 6px", color: "#334155", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>
                          {it.precio_unitario ? `$${fmtPrecioInput(it.precio_unitario)}` : "—"}
                        </span>
                      ) : (
                      <input
                        type="text"
                        inputMode="numeric"
                        // Precio en pesos enteros: se muestra con separador de
                        // miles ("19.900") y se guarda solo con dígitos (19900),
                        // evitando que "19.900" se lea como 19,9.
                        value={fmtPrecioInput(it.precio_unitario)}
                        onChange={(e) => actualizarItem(idx, "precio_unitario", e.target.value.replace(/[^\d]/g, ""))}
                        placeholder="0"
                        style={{ ...styles.cellInput, textAlign: "right" }}
                      />
                      )}
                    </td>
                    <td
                      style={{
                        ...styles.td,
                        textAlign: "right",
                        fontWeight: 700,
                        color: "#0f172a",
                        fontVariantNumeric: "tabular-nums",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {fmtMoneda(
                        (Number(it.stock_actual) || 0) *
                          parsePrecio(it.precio_unitario),
                      )}
                    </td>
                    <td style={{ ...styles.td, textAlign: "center" }}>
                      {tieneNombre ? (
                        <span
                          className={sem === "rojo" ? "badge-pulse" : ""}
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 6,
                            padding: "5px 12px",
                            borderRadius: 999,
                            background: badge.bg,
                            color: badge.color,
                            fontSize: 12,
                            fontWeight: 700,
                            border: `1px solid ${badge.color}25`,
                          }}
                        >
                          <Icono size={13} />
                          {badge.label}
                        </span>
                      ) : (
                        <span style={{ color: "#cbd5e1", fontSize: 12 }}>—</span>
                      )}
                    </td>
                    <td style={{ ...styles.td, textAlign: "center", whiteSpace: "nowrap" }}>
                      {esAdminPortal && tieneNombre && (
                        <button
                          type="button"
                          onClick={() => setHistorialDe(it)}
                          style={{ ...styles.btnEliminar, color: "#0e7490", marginRight: 2 }}
                          title="Últimos 5 movimientos de stock"
                          aria-label="Historial de movimientos"
                          className="btn-historial-stock"
                        >
                          <History size={14} />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => eliminarItem(idx)}
                        style={styles.btnEliminar}
                        title="Eliminar fila"
                        className="btn-eliminar"
                      >
                        <Trash2 size={14} />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div style={styles.declFooter}>
          <div style={styles.declLeyenda}>
            <span style={{ ...styles.leyendaItem, color: "#15803d" }}>
              <span style={{ ...styles.dot, background: "#22c55e" }} />
              Stock OK
            </span>
            <span style={{ ...styles.leyendaItem, color: "#b45309" }}>
              <span style={{ ...styles.dot, background: "#f59e0b" }} />
              Stock bajo
            </span>
            <span style={{ ...styles.leyendaItem, color: "#b91c1c" }}>
              <span style={{ ...styles.dot, background: "#ef4444" }} />
              Stock crítico
            </span>
            {totales.valor > 0 && (
              <span
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  paddingLeft: 14,
                  marginLeft: 4,
                  borderLeft: "1px solid #e2e8f0",
                  fontSize: 12.5,
                  color: "#475569",
                }}
              >
                Valor inventario:{" "}
                <strong style={{ color: "#0f172a" }}>
                  {fmtMoneda(totales.valor)}
                </strong>
              </span>
            )}
          </div>

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button
              onClick={() => setMostrarSolicitud(true)}
              style={styles.btnSecundarioOutline}
              className="btn-hover"
            >
              <FileSpreadsheet size={15} />
              Solicitar cotización
            </button>
            {hayCambios && (
              <button
                onClick={revertirCambios}
                disabled={guardando}
                style={styles.btnSecundario}
                className="btn-hover"
                title="Descartar los cambios no guardados"
              >
                <X size={15} />
                Cancelar cambios
              </button>
            )}
            <button
              onClick={pedirConfirmacion}
              disabled={guardando}
              style={styles.btnPrimarioCompacto}
              className="btn-guardar-shine"
            >
              <Save size={15} />
              {guardando ? "Guardando…" : "Guardar stock"}
            </button>
          </div>
        </div>
      </div>
      )}

      {historialDe && (
        <ModalHistorialStock
          producto={historialDe}
          movimientos={movimientos[claveProductoStock(historialDe)] || null}
          guardado={baseline.some((b) => claveProductoStock(b) === claveProductoStock(historialDe))}
          onCerrar={() => setHistorialDe(null)}
        />
      )}
      {confirmarGuardar && (
        <ModalConfirmarStock
          resumen={confirmarGuardar}
          ubicaciones={ubicaciones}
          guardando={guardando}
          onCancelar={() => setConfirmarGuardar(null)}
          onConfirmar={guardar}
        />
      )}

      {mostrarCargaMasiva && (
        <ModalCargaMasivaStock
          onCerrar={() => setMostrarCargaMasiva(false)}
          onCargar={cargarMasivo}
          setToast={setToast}
        />
      )}

      {mostrarUbicaciones && (
        <ModalUbicaciones
          ubicaciones={ubicaciones}
          apiRequest={apiRequest}
          onCerrar={() => setMostrarUbicaciones(false)}
          onCambio={cargarUbicaciones}
          setToast={setToast}
        />
      )}

      {mostrarSolicitud && (
        <ModalSolicitudCotizacion
          cliente={cliente}
          productos={items}
          sucursalId={sucursalId}
          onCerrar={() => setMostrarSolicitud(false)}
          onEnviado={(resumen) => {
            setMostrarSolicitud(false);
            setToast({
              type: "success",
              titulo: "Solicitud enviada",
              // (2026-11-09) Si el pedido espera la aprobación del administrador
              // de la cuenta (lo armó un asistente), el servidor lo dice.
              mensaje: resumen.mensaje
                ? `Recibimos su solicitud por ${resumen.items} producto${resumen.items === 1 ? "" : "s"}. ${resumen.mensaje}`
                : `Recibimos su solicitud por ${resumen.items} producto${resumen.items === 1 ? "" : "s"}. Nuestro equipo se contactará a la brevedad.`,
            });
            cargarSolicitudes();
            setTab("solicitudes");
          }}
          setToast={setToast}
        />
      )}
    </div>
  );
}

/* ── Historial de actividad de la cuenta (2026-09-24) ─────────────────────
   Antes la traza existía solo dentro de cada pedido: para saber qué había
   pasado en la cuenta había que abrirlos uno por uno. Acá se ve todo junto y
   en orden, y es exactamente lo mismo que ve Amsodent de su lado. */

const ICONO_ACTIVIDAD = {
  enviado: { icono: ShoppingCart, color: "#0f766e", bg: "#ccfbf1" },
  cotizacion: { icono: FileSpreadsheet, color: "#0369a1", bg: "#e0f2fe" },
  cotizacion_aprobada: { icono: CheckCircle2, color: "#15803d", bg: "#dcfce7" },
  aprobado_cliente: { icono: CheckCircle2, color: "#15803d", bg: "#dcfce7" },
  cotizacion_validada_cliente: { icono: CheckCircle2, color: "#15803d", bg: "#dcfce7" },
  modificacion_pedida: { icono: ShoppingCart, color: "#b45309", bg: "#fef3c7" },
  validado: { icono: Database, color: "#7c3aed", bg: "#f3e8ff" },
  validado_plataforma: { icono: Database, color: "#7c3aed", bg: "#f3e8ff" },
  pago_iniciado: { icono: Activity, color: "#475569", bg: "#f1f5f9" },
  pago_rechazado: { icono: AlertTriangle, color: "#b91c1c", bg: "#fee2e2" },
  // (2026-11-09) Pago por el link fijo de Webpay: el cliente avisa y Amsodent lo registra.
  pago_informado: { icono: Activity, color: "#6d28d9", bg: "#ede9fe" },
  pedido_listo_para_pagar: { icono: CreditCard, color: "#6d28d9", bg: "#ede9fe" },
  pagado: { icono: CheckCircle2, color: "#15803d", bg: "#dcfce7" },
  pedido_pagado: { icono: CheckCircle2, color: "#15803d", bg: "#dcfce7" },
  despacho: { icono: Truck, color: "#0369a1", bg: "#e0f2fe" },
  despacho_en_curso: { icono: Truck, color: "#0369a1", bg: "#e0f2fe" },
  factura: { icono: FileText, color: "#475569", bg: "#f1f5f9" },
  sos: { icono: Zap, color: "#b91c1c", bg: "#fee2e2" },
  reversa: { icono: RefreshCw, color: "#b45309", bg: "#fef3c7" },
  // (2026-11-09) Etapas intermedias de la validación y sus avisos.
  revision_iniciada: { icono: Search, color: "#0f766e", bg: "#ccfbf1" },
  pedido_en_revision: { icono: Search, color: "#0f766e", bg: "#ccfbf1" },
  cotizacion_enviada: { icono: FileSpreadsheet, color: "#4338ca", bg: "#e0e7ff" },
  pedido_cotizacion_enviada: { icono: FileSpreadsheet, color: "#4338ca", bg: "#e0e7ff" },
  observado: { icono: AlertTriangle, color: "#c2410c", bg: "#ffedd5" },
  pedido_observado: { icono: AlertTriangle, color: "#c2410c", bg: "#ffedd5" },
  observacion_respondida: { icono: CheckCircle2, color: "#15803d", bg: "#dcfce7" },
  rechazado: { icono: AlertCircle, color: "#b91c1c", bg: "#fee2e2" },
  pedido_rechazado: { icono: AlertCircle, color: "#b91c1c", bg: "#fee2e2" },
  cancelado: { icono: AlertCircle, color: "#475569", bg: "#f1f5f9" },
  pedido_cancelado: { icono: AlertCircle, color: "#475569", bg: "#f1f5f9" },
  reabierto: { icono: RefreshCw, color: "#0369a1", bg: "#e0f2fe" },
};

const CAMBIO_PEDIDO = {
  agrega: { texto: "Agregado", color: "#15803d" },
  cambia: { texto: "Cantidad", color: "#b45309" },
  quita: { texto: "Quitado", color: "#b91c1c" },
};

/* Un paso de la línea de tiempo: ícono, qué pasó, su detalle y quién/cuándo. */
function PasoActividad({ paso, ultimo }) {
  const meta = ICONO_ACTIVIDAD[paso.tipo] || { icono: Activity, color: "#475569", bg: "#f1f5f9" };
  const Icono = meta.icono;
  return (
    <div style={{ display: "flex", gap: 12 }}>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", width: 30, flexShrink: 0 }}>
        <div style={{ width: 30, height: 30, borderRadius: 999, background: meta.bg, color: meta.color, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
          <Icono size={15} />
        </div>
        {!ultimo && <div style={{ width: 2, flex: 1, background: "#e2e8f0", minHeight: 14 }} />}
      </div>
      <div style={{ paddingBottom: ultimo ? 0 : 16, flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 13.5, fontWeight: 700, color: "#0f172a" }}>{paso.titulo}</div>
        {paso.detalle && (
          <div style={{ fontSize: 12.5, color: "#475569", lineHeight: 1.45, marginTop: 2, overflowWrap: "anywhere" }}>{paso.detalle}</div>
        )}
        {Array.isArray(paso.cambios) && paso.cambios.length > 0 && (
          <div style={{ marginTop: 5, display: "flex", flexDirection: "column", gap: 3 }}>
            {paso.cambios.map((cb, i) => {
              const m = CAMBIO_PEDIDO[cb.accion] || { texto: cb.accion, color: "#475569" };
              return (
                <div key={i} style={{ fontSize: 12, color: "#334155", overflowWrap: "anywhere" }}>
                  <strong style={{ color: m.color }}>{m.texto}:</strong> {cb.nombre}
                  {cb.accion === "cambia" && cb.cantidad_anterior != null ? ` (de ${cb.cantidad_anterior} a ${cb.cantidad})` : ""}
                  {cb.accion === "agrega" ? ` (${cb.cantidad})` : ""}
                  {cb.accion === "quita" && cb.cantidad_anterior != null ? ` (eran ${cb.cantidad_anterior})` : ""}
                </div>
              );
            })}
          </div>
        )}
        <div style={{ fontSize: 11, color: "#94a3b8", marginTop: 3 }}>
          {fmtFechaHora(paso.fecha)}
          {paso.actor ? ` · ${paso.actor}` : ""}
          {paso.lado === "amsodent" ? " · Amsodent" : paso.lado === "cliente" ? " · tu equipo" : ""}
        </div>
      </div>
    </div>
  );
}

/* (2026-10-02) Una línea de tiempo POR PEDIDO. Antes era una sola lista con
   los eventos de todos los pedidos mezclados, de lo más nuevo a lo más viejo:
   para seguir un pedido había que ir saltando entre líneas de otros. Ahora
   cada pedido es una tarjeta con sus productos y sus pasos en el orden en que
   ocurrieron (enviado → cotización → validaciones → pago → despacho). */
function PanelHistorialPortal() {
  const [datos, setDatos] = useState(null);
  const [error, setError] = useState("");
  // Pedidos que el usuario abrió o cerró a mano (id → abierto).
  const [abiertos, setAbiertos] = useState({});
  const [conProductos, setConProductos] = useState({});

  useEffect(() => {
    let vivo = true;
    const vacio = { pedidos: [], otras: [] };
    const cargar = () => {
      apiRequest("/stock-clientes/mi-actividad")
        .then((r) => { if (vivo) setDatos(r && Array.isArray(r.pedidos) ? r : vacio); })
        .catch((e) => { if (vivo) { setError(e?.message || "No se pudo cargar la actividad."); setDatos(vacio); } });
    };
    cargar();
    // Al abrirlo, los avisos dejan de estar pendientes.
    apiRequest("/stock-clientes/mis-avisos/leidos", { method: "POST" }).catch(() => {});
    window.addEventListener(PORTAL_REFRESCAR, cargar);
    return () => { vivo = false; window.removeEventListener(PORTAL_REFRESCAR, cargar); };
  }, []);

  if (datos == null) {
    return <div style={{ padding: 24, color: "#64748b", fontSize: 14 }}>Cargando actividad…</div>;
  }

  const pedidos = datos.pedidos || [];
  const otras = datos.otras || [];
  // Los tres pedidos más recientes parten abiertos; el resto, cerrados.
  const estaAbierto = (p, i) => (p.id in abiertos ? abiertos[p.id] : i < 3);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div>
        <h2 style={{ fontSize: 17, fontWeight: 800, color: "#0f172a", margin: 0 }}>Actividad de la cuenta</h2>
        <p style={{ fontSize: 13, color: "#64748b", margin: "4px 0 0" }}>
          La línea de tiempo de cada pedido: qué se hizo, cuándo y quién lo hizo.
        </p>
      </div>

      {error && <div style={{ fontSize: 13, color: "#b91c1c" }}>{error}</div>}

      {pedidos.length === 0 && otras.length === 0 && !error && (
        <div style={{ border: "1px dashed #cbd5e1", borderRadius: 12, padding: 24, textAlign: "center", color: "#64748b", fontSize: 13.5 }}>
          Todavía no hay actividad registrada en esta cuenta.
        </div>
      )}

      {pedidos.map((p, i) => {
        const abierto = estaAbierto(p, i);
        const etapa = FLUJO_CLIENTE[p.etapa] || { label: p.etapa, color: "#475569", bg: "#f1f5f9" };
        const ultimoPaso = p.pasos[p.pasos.length - 1];
        const verProductos = Boolean(conProductos[p.id]);
        return (
          <div key={p.id} style={{ border: "1px solid #e2e8f0", borderRadius: 14, background: "#fff", overflow: "hidden" }}>
            <button
              type="button"
              onClick={() => setAbiertos((prev) => ({ ...prev, [p.id]: !abierto }))}
              title={abierto ? "Ocultar la línea de tiempo" : "Ver la línea de tiempo"}
              style={{
                display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", width: "100%", textAlign: "left",
                padding: "12px 14px", background: abierto ? "#f8fafc" : "#fff", border: "none",
                borderBottom: abierto ? "1px solid #e2e8f0" : "none", cursor: "pointer", fontFamily: "inherit",
              }}
            >
              <span style={{ fontSize: 14.5, fontWeight: 800, color: "#0f172a", whiteSpace: "nowrap" }}>Pedido N° {p.id}</span>
              <span style={{ fontSize: 11, fontWeight: 800, color: etapa.color, background: etapa.bg, borderRadius: 999, padding: "2px 9px", whiteSpace: "nowrap" }}>
                {etapa.label}
              </span>
              <span style={{ fontSize: 12, color: "#64748b", flex: "1 1 200px", minWidth: 0 }}>
                {fmtFechaHora(p.creado)} · {p.productos.length} producto{p.productos.length === 1 ? "" : "s"}
                {p.monto ? ` · ${fmtMoneda(p.monto)}` : ""}
                {p.cotizacion ? ` · Cotización ${p.cotizacion.codigo}` : ""}
              </span>
              {!abierto && ultimoPaso && (
                <span className="truncar" style={{ fontSize: 12, color: "#475569", maxWidth: "100%" }}>
                  Último: {ultimoPaso.titulo}
                </span>
              )}
              <span style={{ color: "#94a3b8", display: "inline-flex" }}><ChevronIcon abierto={abierto} /></span>
            </button>

            {abierto && (
              <div style={{ padding: "14px 14px 16px", display: "flex", flexDirection: "column", gap: 12 }}>
                {/* Productos del pedido */}
                <div>
                  <button
                    type="button"
                    onClick={() => setConProductos((prev) => ({ ...prev, [p.id]: !verProductos }))}
                    style={{ background: "none", border: "none", padding: 0, cursor: "pointer", color: TEAL, fontSize: 12.5, fontWeight: 700, fontFamily: "inherit" }}
                  >
                    {verProductos ? "Ocultar productos" : `Ver los ${p.productos.length} producto${p.productos.length === 1 ? "" : "s"} del pedido`}
                  </button>
                  {verProductos && (
                    <div style={{ marginTop: 6, display: "flex", flexDirection: "column", gap: 4 }}>
                      {p.productos.map((it, k) => (
                        <div key={k} style={{ fontSize: 12.5, color: "#334155", display: "flex", gap: 8, alignItems: "baseline", flexWrap: "wrap" }}>
                          <strong style={{ color: "#0f172a", whiteSpace: "nowrap" }}>{it.cantidad} {it.unidad || "un"}</strong>
                          <span style={{ flex: "1 1 180px", minWidth: 0, overflowWrap: "anywhere" }}>{it.nombre}</span>
                          {it.sku && <span style={{ fontSize: 11, color: "#94a3b8", fontFamily: "ui-monospace, monospace", whiteSpace: "nowrap" }}>SKU {it.sku}</span>}
                          {it.oferta && <span style={{ fontSize: 11, fontWeight: 800, color: "#c2410c", whiteSpace: "nowrap" }}>{it.oferta}</span>}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Línea de tiempo, en el orden en que pasaron las cosas */}
                <div style={{ display: "flex", flexDirection: "column" }}>
                  {p.pasos.map((paso, k) => (
                    <PasoActividad key={`${paso.fecha}-${k}`} paso={paso} ultimo={k === p.pasos.length - 1} />
                  ))}
                </div>
              </div>
            )}
          </div>
        );
      })}

      {otras.length > 0 && (
        <div style={{ border: "1px solid #e2e8f0", borderRadius: 14, background: "#fff", padding: "14px 14px 16px" }}>
          <div style={{ fontSize: 13.5, fontWeight: 800, color: "#0f172a", marginBottom: 10 }}>Otras novedades de la cuenta</div>
          <div style={{ display: "flex", flexDirection: "column" }}>
            {otras.map((paso, k) => (
              <PasoActividad key={`${paso.fecha}-${k}`} paso={paso} ultimo={k === otras.length - 1} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/* Aviso de despacho en curso (y cualquier otro aviso sin leer) arriba del
   portal: el cliente se entera al entrar, sin depender del correo. */
/* ── Notificaciones del portal (2026-11-09) ──────────────────────────────
   Reemplazan a la franja de avisos que salía sobre las pestañas. Dos piezas
   que leen lo mismo (useNotificacionesPortal):
   - CampanaPortal, en la barra superior: el número suma lo que le toca hacer
     al cliente y los avisos de Amsodent sin leer.
   - BloqueNotificacionesResumen, arriba del Resumen: «Pendientes de tu
     parte» y «Novedades», siempre a la vista aunque no haya nada.
   Tocar un aviso lo marca leído y lleva al pedido. */

/** A dónde lleva un aviso de Amsodent. */
function destinoAviso(a) {
  // (2026-11-26) Avisos de una solicitud de postventa: llevan a su pestaña.
  if (String(a?.tipo || "").startsWith("postventa")) return ["postventa", null];
  if (a?.solicitud_id) return ["solicitudes", a.solicitud_id];
  if (a?.licitacion_id) return ["solicitudes", null];
  return ["actividad", null];
}

function FilaPendiente({ p, onClick }) {
  const m = ICONO_PENDIENTE[p.tipo] || ICONO_PENDIENTE.mensaje;
  const Icono = m.icono;
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!onClick}
      style={{
        display: "flex", alignItems: "flex-start", gap: 10, width: "100%", textAlign: "left",
        background: "#fff", border: "1px solid #e2e8f0", borderRadius: 10, padding: "9px 11px",
        cursor: onClick ? "pointer" : "default", fontFamily: "inherit",
      }}
    >
      <span style={{ flex: "0 0 auto", width: 30, height: 30, borderRadius: 999, background: m.bg, color: m.color, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
        <Icono size={15} />
      </span>
      <span style={{ minWidth: 0, flex: 1 }}>
        <span style={{ display: "block", fontSize: 12.5, fontWeight: 700, color: "#0f172a" }}>{p.titulo}</span>
        <span style={{ display: "block", fontSize: 11.5, color: "#64748b", marginTop: 1 }}>{p.detalle}</span>
      </span>
      {onClick && <ChevronRight size={15} style={{ flex: "0 0 auto", color: "#94a3b8", marginTop: 7 }} />}
    </button>
  );
}

function FilaAviso({ a, onClick }) {
  const m = ICONO_ACTIVIDAD[a.tipo] || { icono: Activity, color: "#475569", bg: "#f1f5f9" };
  const Icono = m.icono;
  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        display: "flex", alignItems: "flex-start", gap: 10, width: "100%", textAlign: "left",
        background: a.leido ? "#fff" : "#f0fdfa", border: `1px solid ${a.leido ? "#f1f5f9" : "#99f6e4"}`,
        borderRadius: 10, padding: "9px 11px", cursor: "pointer", fontFamily: "inherit",
      }}
    >
      <span style={{ flex: "0 0 auto", width: 30, height: 30, borderRadius: 999, background: m.bg, color: m.color, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
        <Icono size={15} />
      </span>
      <span style={{ minWidth: 0, flex: 1 }}>
        <span style={{ display: "block", fontSize: 12.5, fontWeight: a.leido ? 500 : 700, color: "#0f172a", lineHeight: 1.4 }}>{a.descripcion}</span>
        <span style={{ display: "block", fontSize: 11, color: "#94a3b8", marginTop: 2 }}>{fmtFechaHora(a.created_at)}</span>
      </span>
      {!a.leido && <span aria-label="Sin leer" style={{ flex: "0 0 auto", width: 8, height: 8, borderRadius: 999, background: TEAL, marginTop: 6 }} />}
    </button>
  );
}

const tituloSeccionNotif = { fontSize: 10.5, fontWeight: 800, textTransform: "uppercase", letterSpacing: ".05em", color: "#94a3b8", margin: "4px 0 6px" };
const botonEnlaceNotif = { background: "none", border: "none", padding: 0, color: TEAL, fontSize: 12, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" };

function CampanaPortal() {
  const { pendientes, avisos, sin_leer, cargado, marcarLeidas } = useNotificacionesPortal();
  const [abierta, setAbierta] = useState(false);
  const botonRef = useRef(null);
  const panelRef = useRef(null);

  useEffect(() => {
    if (!abierta) return;
    const fuera = (e) => {
      if (botonRef.current?.contains(e.target) || panelRef.current?.contains(e.target)) return;
      setAbierta(false);
    };
    const esc = (e) => { if (e.key === "Escape") setAbierta(false); };
    document.addEventListener("mousedown", fuera);
    window.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", fuera);
      window.removeEventListener("keydown", esc);
    };
  }, [abierta]);

  const total = sin_leer + pendientes.length;
  const ir = (tab, pedido) => {
    setAbierta(false);
    irAPortal(tab, pedido);
  };

  return (
    <>
      <button
        ref={botonRef}
        type="button"
        onClick={() => setAbierta((v) => !v)}
        aria-expanded={abierta}
        aria-label={total > 0 ? `Notificaciones: ${total} por revisar` : "Notificaciones"}
        title="Notificaciones"
        style={{
          position: "relative", width: 40, height: 40, flex: "0 0 auto", borderRadius: 999,
          border: "1px solid #cbd5e1", background: abierta ? "#f0fdfa" : "#fff", color: "#0f172a",
          display: "inline-flex", alignItems: "center", justifyContent: "center", cursor: "pointer",
        }}
      >
        <Bell size={18} />
        {total > 0 && (
          <span
            style={{
              position: "absolute", top: -5, right: -5, minWidth: 19, height: 19, padding: "0 5px",
              borderRadius: 999, background: "#dc2626", color: "#fff", fontSize: 10.5, fontWeight: 800,
              display: "inline-flex", alignItems: "center", justifyContent: "center", border: "2px solid #fff",
            }}
          >
            {total > 99 ? "99+" : total}
          </span>
        )}
      </button>

      {abierta && (
        <div
          ref={panelRef}
          role="dialog"
          aria-label="Notificaciones"
          style={{
            position: "absolute", top: "calc(100% + 8px)", right: 0, zIndex: 13000, boxSizing: "border-box",
            width: "min(380px, calc(100vw - 32px))", maxHeight: "min(70vh, 560px)", overflowY: "auto",
            background: "#fff", border: "1px solid #e2e8f0", borderRadius: 14,
            boxShadow: "0 24px 60px -12px rgba(15,23,42,.30)", padding: "12px 12px 10px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
            <strong style={{ fontSize: 14, color: "#0f172a", flex: 1 }}>Notificaciones</strong>
            {sin_leer > 0 && (
              <button type="button" onClick={() => marcarLeidas()} style={botonEnlaceNotif}>
                Marcar todo como leído
              </button>
            )}
          </div>

          {!cargado ? (
            <div style={{ fontSize: 12.5, color: "#94a3b8", padding: "10px 2px" }}>Cargando…</div>
          ) : pendientes.length === 0 && avisos.length === 0 ? (
            <div style={{ fontSize: 12.5, color: "#64748b", padding: "10px 2px" }}>No tienes notificaciones.</div>
          ) : (
            <>
              {pendientes.length > 0 && (
                <>
                  <div style={tituloSeccionNotif}>Pendientes de tu parte</div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 10 }}>
                    {pendientes.map((p) => (
                      <FilaPendiente key={p.clave} p={p} onClick={() => ir("solicitudes", p.solicitud_id)} />
                    ))}
                  </div>
                </>
              )}
              {avisos.length > 0 && (
                <>
                  <div style={tituloSeccionNotif}>Novedades</div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    {avisos.map((a) => (
                      <FilaAviso
                        key={a.id}
                        a={a}
                        onClick={() => {
                          if (!a.leido) marcarLeidas([a.id]);
                          const [tab, pedido] = destinoAviso(a);
                          ir(tab, pedido);
                        }}
                      />
                    ))}
                  </div>
                </>
              )}
            </>
          )}

          <div style={{ borderTop: "1px solid #f1f5f9", marginTop: 10, paddingTop: 8, textAlign: "center" }}>
            <button type="button" onClick={() => ir("actividad")} style={botonEnlaceNotif}>
              Ver toda la actividad
            </button>
          </div>
        </div>
      )}
    </>
  );
}

function BloqueNotificacionesResumen({ puedeIr = () => true }) {
  const { pendientes, avisos, sin_leer, cargado, marcarLeidas } = useNotificacionesPortal();
  const recientes = avisos.slice(0, 6);
  const tarjeta = { background: "#fff", border: "1px solid #e2e8f0", borderRadius: 14, padding: "14px 16px", minWidth: 0 };
  const chip = (texto, color, bg) => (
    <span style={{ fontSize: 11, fontWeight: 800, color, background: bg, borderRadius: 999, padding: "2px 9px" }}>{texto}</span>
  );

  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(320px, 100%), 1fr))", gap: 14 }}>
      <div style={{ ...tarjeta, borderTop: `3px solid ${pendientes.length ? "#c2410c" : "#15803d"}` }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
          <span style={{ fontSize: 13, fontWeight: 800, color: "#0f172a" }}>Pendientes de tu parte</span>
          {pendientes.length > 0 && chip(String(pendientes.length), "#9a3412", "#ffedd5")}
        </div>
        {!cargado ? (
          <div style={{ fontSize: 12.5, color: "#94a3b8" }}>Cargando…</div>
        ) : pendientes.length === 0 ? (
          <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, color: "#15803d", fontWeight: 600 }}>
            <CheckCircle2 size={16} /> Estás al día: no tienes nada pendiente con Amsodent.
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {pendientes.map((p) => (
              <FilaPendiente
                key={p.clave}
                p={p}
                onClick={puedeIr("solicitudes") ? () => irAPortal("solicitudes", p.solicitud_id) : null}
              />
            ))}
          </div>
        )}
      </div>

      <div style={{ ...tarjeta, borderTop: `3px solid ${TEAL}` }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
          <span style={{ fontSize: 13, fontWeight: 800, color: "#0f172a" }}>Novedades</span>
          {sin_leer > 0 && chip(`${sin_leer} nueva${sin_leer === 1 ? "" : "s"}`, "#0f5f61", "#ccfbf1")}
          <span style={{ flex: 1 }} />
          {sin_leer > 0 && (
            <button type="button" onClick={() => marcarLeidas()} style={botonEnlaceNotif}>
              Marcar como leídas
            </button>
          )}
        </div>
        {!cargado ? (
          <div style={{ fontSize: 12.5, color: "#94a3b8" }}>Cargando…</div>
        ) : recientes.length === 0 ? (
          <div style={{ fontSize: 12.5, color: "#94a3b8" }}>Aún no hay novedades de Amsodent.</div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {recientes.map((a) => (
              <FilaAviso
                key={a.id}
                a={a}
                onClick={() => {
                  if (!a.leido) marcarLeidas([a.id]);
                  const [tab, pedido] = destinoAviso(a);
                  if (puedeIr(tab)) irAPortal(tab, pedido);
                }}
              />
            ))}
          </div>
        )}
        {puedeIr("actividad") && (
          <div style={{ marginTop: 10 }}>
            <button type="button" onClick={() => irAPortal("actividad")} style={botonEnlaceNotif}>
              Ver toda la actividad →
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
/* ── Showroom (2026-09-24) ────────────────────────────────────────────────
   Vitrina de venta al público para el cliente del portal: productos de
   Prevención e Higiene que él le revende a su paciente. Muestra tres números
   que solo tienen sentido juntos — lo que le cuesta comprarnos, lo que le
   sugerimos cobrar y lo que gana — y permite marcar VARIOS de una vez y
   mandarlos juntos al mismo carrito de siempre.

   Las líneas viajan con `origen: "showroom"`, que es lo que después separa
   estos pedidos en la bandeja de Amsodent y alimenta su KPI. */
function PanelShowroom() {
  const [datos, setDatos] = useState(null);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");
  const [marca, setMarca] = useState("");
  // Selección múltiple: sku → cantidad. Se manda todo junto al carrito.
  const [marcados, setMarcados] = useState({});
  const [, escribirCarrito] = useCarritoPortal();

  useEffect(() => {
    let vivo = true;
    const cargar = () => {
      apiRequest("/stock-clientes/showroom")
        .then((r) => { if (vivo) setDatos(r); })
        .catch((e) => { if (vivo) { setError(e?.message || "No se pudo cargar el Showroom."); setDatos({ items: [], marcas: [] }); } });
    };
    cargar();
    window.addEventListener(PORTAL_REFRESCAR, cargar);
    return () => { vivo = false; window.removeEventListener(PORTAL_REFRESCAR, cargar); };
  }, []);

  const items = useMemo(() => {
    const todos = datos?.items || [];
    const termino = q.trim().toLowerCase();
    return todos.filter((p) => {
      if (marca && p.marca !== marca) return false;
      if (!termino) return true;
      return `${p.nombre} ${p.sku || ""} ${p.marca || ""}`.toLowerCase().includes(termino);
    });
  }, [datos, q, marca]);

  const seleccionados = Object.entries(marcados).filter(([, c]) => Number(c) > 0);
  const totalSeleccion = seleccionados.reduce((acc, [sku, cant]) => {
    const p = (datos?.items || []).find((x) => x.sku === sku);
    return acc + (p ? Number(p.precio_cliente) * Number(cant) : 0);
  }, 0);

  function alternar(p) {
    setMarcados((prev) => {
      const copia = { ...prev };
      if (copia[p.sku]) delete copia[p.sku];
      else copia[p.sku] = 1;
      return copia;
    });
  }

  function cambiarCantidad(sku, delta) {
    setMarcados((prev) => {
      const actual = Number(prev[sku] || 0) + delta;
      const copia = { ...prev };
      if (actual <= 0) delete copia[sku];
      else copia[sku] = actual;
      return copia;
    });
  }

  function agregarSeleccionAlCarrito() {
    const lineas = seleccionados
      .map(([sku, cantidad]) => {
        const p = (datos?.items || []).find((x) => x.sku === sku);
        if (!p) return null;
        return {
          nombre: p.nombre,
          sku: p.sku,
          // Clave estable del carrito (los del explorador usan su URL).
          url: `showroom:${p.sku}`,
          tienda: "Showroom Amsodent",
          origen: "showroom",
          precio: Number(p.precio_cliente) || 0,
          imagen: p.imagen || null,
          cantidad: Number(cantidad) || 1,
          unidad: "un",
        };
      })
      .filter(Boolean);
    if (!lineas.length) return;
    carritoAbrirPendiente = true;
    escribirCarrito((prev) => {
      const copia = [...prev];
      for (const l of lineas) {
        const i = copia.findIndex((c) => c.url === l.url);
        if (i >= 0) copia[i] = { ...copia[i], cantidad: Number(copia[i].cantidad || 0) + l.cantidad };
        else copia.push(l);
      }
      return copia;
    });
    setMarcados({});
    window.dispatchEvent(new CustomEvent(CARRITO_ABRIR));
  }

  if (datos == null) {
    return <div style={{ padding: 24, color: "#64748b", fontSize: 14 }}>Cargando el Showroom…</div>;
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div>
        <h2 style={{ fontSize: 17, fontWeight: 800, color: "#0f172a", margin: 0 }}>Showroom</h2>
        <p style={{ fontSize: 13, color: "#64748b", margin: "4px 0 0" }}>
          Productos de prevención e higiene para revender en tu consulta. Marca los que
          quieras y mándalos todos juntos al carrito.
        </p>
      </div>

      {error && <div style={{ fontSize: 13, color: "#b91c1c" }}>{error}</div>}

      {/* Filtros */}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <div style={{ position: "relative", flex: "1 1 220px", minWidth: 180 }}>
          <Search size={15} style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", color: "#94a3b8" }} />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Buscar por nombre, SKU o marca…"
            style={{ width: "100%", padding: "9px 12px 9px 32px", borderRadius: 10, border: "1px solid #e2e8f0", fontSize: 13.5, fontFamily: "inherit" }}
          />
        </div>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          <button
            type="button"
            onClick={() => setMarca("")}
            style={{ ...chipShowroom, ...(marca === "" ? chipShowroomActivo : {}) }}
          >
            Todas
          </button>
          {(datos.marcas || []).slice(0, 12).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMarca(marca === m ? "" : m)}
              style={{ ...chipShowroom, ...(marca === m ? chipShowroomActivo : {}) }}
            >
              {m}
            </button>
          ))}
        </div>
      </div>

      {/* Grilla de productos */}
      {items.length === 0 ? (
        <div style={{ border: "1px dashed #cbd5e1", borderRadius: 12, padding: 28, textAlign: "center", color: "#64748b", fontSize: 13.5 }}>
          {datos.items?.length ? "Ningún producto calza con la búsqueda." : "Todavía no hay productos publicados en el Showroom."}
        </div>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(215px, 1fr))", gap: 12 }}>
          {items.map((p) => {
            const cant = Number(marcados[p.sku] || 0);
            const elegido = cant > 0;
            return (
              <div
                key={p.sku || p.id}
                style={{
                  border: `1.5px solid ${elegido ? TEAL : "#e2e8f0"}`,
                  background: elegido ? "#f0fdfa" : "#fff",
                  borderRadius: 14,
                  overflow: "hidden",
                  display: "flex",
                  flexDirection: "column",
                  transition: "border-color .15s, background .15s",
                }}
              >
                {/* Imagen + casilla de selección */}
                <button
                  type="button"
                  onClick={() => alternar(p)}
                  title={elegido ? "Quitar de la selección" : "Agregar a la selección"}
                  style={{ position: "relative", border: "none", padding: 0, background: "#f8fafc", cursor: "pointer", height: 132, display: "flex", alignItems: "center", justifyContent: "center" }}
                >
                  {p.imagen ? (
                    <img src={p.imagen} alt={p.nombre} style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }} loading="lazy" />
                  ) : (
                    <Database size={26} style={{ color: "#cbd5e1" }} />
                  )}
                  <span
                    style={{
                      position: "absolute", top: 8, left: 8, width: 21, height: 21, borderRadius: 6,
                      border: `1.5px solid ${elegido ? TEAL : "#cbd5e1"}`,
                      background: elegido ? TEAL : "rgba(255,255,255,.9)",
                      display: "flex", alignItems: "center", justifyContent: "center",
                    }}
                  >
                    {elegido && <CheckCircle2 size={14} style={{ color: "#fff" }} />}
                  </span>
                </button>

                <div style={{ padding: "9px 11px 11px", display: "flex", flexDirection: "column", gap: 5, flex: 1 }}>
                  <div style={{ fontSize: 12.5, fontWeight: 700, color: "#0f172a", lineHeight: 1.3 }}>{p.nombre}</div>
                  <div style={{ fontSize: 10.5, color: "#94a3b8", fontFamily: "ui-monospace, monospace" }}>
                    {p.sku}{p.marca ? ` · ${p.marca}` : ""}
                  </div>

                  {/* Los tres números: cuánto te cuesta, cuánto cobrar, cuánto ganas. */}
                  <div style={{ display: "flex", flexDirection: "column", gap: 2, marginTop: "auto", paddingTop: 6 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12 }}>
                      <span style={{ color: "#64748b" }}>Tu precio</span>
                      <strong style={{ color: "#0f172a" }}>{fmtMoneda(p.precio_cliente)}</strong>
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12 }}>
                      <span style={{ color: "#64748b" }}>Venta sugerida</span>
                      <strong style={{ color: p.precio_sugerido ? "#0f172a" : "#94a3b8" }}>
                        {p.precio_sugerido ? fmtMoneda(p.precio_sugerido) : "sin definir"}
                      </strong>
                    </div>
                    {p.margen != null && (
                      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12 }}>
                        <span style={{ color: "#15803d" }}>Ganas</span>
                        <strong style={{ color: "#15803d" }}>
                          {fmtMoneda(p.margen)}{p.margen_pct != null ? ` · ${p.margen_pct}%` : ""}
                        </strong>
                      </div>
                    )}
                  </div>

                  {elegido && (
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginTop: 6, borderTop: "1px solid #ccfbf1", paddingTop: 7 }}>
                      <button type="button" onClick={() => cambiarCantidad(p.sku, -1)} style={botonCantidad} title="Quitar una unidad">
                        <Minus size={13} />
                      </button>
                      <span style={{ fontSize: 13, fontWeight: 800, color: TEAL }}>{cant}</span>
                      <button type="button" onClick={() => cambiarCantidad(p.sku, 1)} style={botonCantidad} title="Agregar una unidad">
                        <Plus size={13} />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Barra de selección: sale del borde inferior cuando hay algo marcado. */}
      {seleccionados.length > 0 && (
        <div
          style={{
            position: "sticky", bottom: 12, zIndex: 20,
            display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap",
            background: "#0f172a", color: "#fff", borderRadius: 14, padding: "11px 16px",
            boxShadow: "0 12px 28px rgba(15,23,42,.28)",
          }}
        >
          <span style={{ fontSize: 13.5, fontWeight: 700 }}>
            {seleccionados.length} producto{seleccionados.length === 1 ? "" : "s"} seleccionado
            {seleccionados.length === 1 ? "" : "s"}
          </span>
          <span style={{ fontSize: 13, opacity: 0.85 }}>{fmtMoneda(totalSeleccion)}</span>
          <div style={{ flex: 1 }} />
          <button type="button" onClick={() => setMarcados({})} style={{ background: "none", border: "1px solid rgba(255,255,255,.35)", color: "#fff", borderRadius: 9, padding: "7px 12px", fontSize: 12.5, cursor: "pointer", fontFamily: "inherit" }}>
            Limpiar
          </button>
          <button type="button" onClick={agregarSeleccionAlCarrito} style={{ background: TEAL_LIGHT, border: "none", color: "#04252b", borderRadius: 9, padding: "7px 14px", fontSize: 12.5, fontWeight: 800, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 6, fontFamily: "inherit" }}>
            <ShoppingCart size={14} /> Agregar al carrito
          </button>
        </div>
      )}
    </div>
  );
}

/* ── Ofertas especiales (2026-10-02) ──────────────────────────────────────
   Productos con descuento por tiempo limitado, definidos por Amsodent (por
   producto, categoría o marca). Cada tarjeta muestra el precio normal tachado,
   el de oferta y hasta cuándo rige; se marcan varios y van juntos al mismo
   carrito de siempre.

   Las líneas viajan con `origen: "oferta"` y el id de la oferta. El precio que
   se ve acá es informativo: al enviar el pedido el servidor vuelve a validar
   la oferta y pone el precio él. */
const OFERTAS_POR_PAGINA = 48;

function fechaCortaOferta(iso) {
  const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}-${m[2]}` : "";
}

// (2026-12-08) Pedido de Ariel: «agrupar las ofertas por marca» y buscador de productos.
const SIN_MARCA_OFERTA = "Otras marcas";
const marcaDeOferta = (p) => String(p?.marca || "").trim() || SIN_MARCA_OFERTA;

function PanelOfertas({ datos }) {
  const [q, setQ] = useState("");
  const [ofertaId, setOfertaId] = useState(null);
  const [marcaSel, setMarcaSel] = useState(null);
  const [visibles, setVisibles] = useState(OFERTAS_POR_PAGINA);
  // Selección múltiple: sku → cantidad. Se manda todo junto al carrito.
  const [marcados, setMarcados] = useState({});
  const [, escribirCarrito] = useCarritoPortal();

  const todos = useMemo(() => datos?.items || [], [datos]);
  const sinTildesOferta = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  // Antes de elegir marca: las marcas con productos según la oferta y la búsqueda.
  const filtradosSinMarca = useMemo(() => {
    const termino = sinTildesOferta(q.trim());
    return todos.filter((p) => {
      if (ofertaId && p.oferta_id !== ofertaId) return false;
      if (!termino) return true;
      return sinTildesOferta(`${p.nombre} ${p.sku || ""} ${p.marca || ""} ${p.categoria || ""}`).includes(termino);
    });
  }, [todos, q, ofertaId]);
  const marcasOferta = useMemo(() => {
    const cuenta = new Map();
    for (const p of filtradosSinMarca) cuenta.set(marcaDeOferta(p), (cuenta.get(marcaDeOferta(p)) || 0) + 1);
    return [...cuenta.entries()].sort((a, b) => (a[0] === SIN_MARCA_OFERTA) - (b[0] === SIN_MARCA_OFERTA) || a[0].localeCompare(b[0], "es"));
  }, [filtradosSinMarca]);
  // Agrupados por marca (A–Z, «Otras marcas» al final); dentro, el orden del servidor.
  const items = useMemo(() => {
    const lista = marcaSel ? filtradosSinMarca.filter((p) => marcaDeOferta(p) === marcaSel) : filtradosSinMarca;
    const orden = new Map(marcasOferta.map(([m], i) => [m, i]));
    return [...lista].sort((a, b) => (orden.get(marcaDeOferta(a)) ?? 0) - (orden.get(marcaDeOferta(b)) ?? 0));
  }, [filtradosSinMarca, marcaSel, marcasOferta]);
  const grupos = useMemo(() => {
    const out = [];
    for (const p of items.slice(0, visibles)) {
      const m = marcaDeOferta(p);
      if (!out.length || out[out.length - 1].marca !== m) out.push({ marca: m, productos: [] });
      out[out.length - 1].productos.push(p);
    }
    return out;
  }, [items, visibles]);
  const totalPorMarca = useMemo(() => new Map(marcasOferta), [marcasOferta]);

  const seleccionados = Object.entries(marcados).filter(([, cant]) => Number(cant) > 0);
  const totalSeleccion = seleccionados.reduce((acc, [sku, cant]) => {
    const p = todos.find((x) => x.sku === sku);
    return acc + (p ? Number(p.precio_oferta) * Number(cant) : 0);
  }, 0);
  const ahorroSeleccion = seleccionados.reduce((acc, [sku, cant]) => {
    const p = todos.find((x) => x.sku === sku);
    return acc + (p ? Number(p.ahorro) * Number(cant) : 0);
  }, 0);

  function alternar(p) {
    setMarcados((prev) => {
      const copia = { ...prev };
      if (copia[p.sku]) delete copia[p.sku];
      else copia[p.sku] = 1;
      return copia;
    });
  }
  function cambiarCantidad(sku, delta) {
    setMarcados((prev) => {
      const actual = Number(prev[sku] || 0) + delta;
      const copia = { ...prev };
      if (actual <= 0) delete copia[sku];
      else copia[sku] = actual;
      return copia;
    });
  }
  const filtrar = (fn) => (valor) => { fn(valor); setVisibles(OFERTAS_POR_PAGINA); };

  function agregarSeleccionAlCarrito() {
    const lineas = seleccionados
      .map(([sku, cantidad]) => {
        const p = todos.find((x) => x.sku === sku);
        if (!p) return null;
        return {
          nombre: p.nombre,
          sku: p.sku,
          // Clave estable del carrito (los del explorador usan su URL).
          url: `oferta:${p.sku}`,
          tienda: `Oferta −${p.descuento_pct}%`,
          origen: "oferta",
          oferta_id: p.oferta_id,
          precio: Number(p.precio_oferta) || 0,
          precio_normal: Number(p.precio_normal) || 0,
          imagen: p.imagen || null,
          cantidad: Number(cantidad) || 1,
          unidad: "un",
        };
      })
      .filter(Boolean);
    if (!lineas.length) return;
    carritoAbrirPendiente = true;
    escribirCarrito((prev) => {
      const copia = [...prev];
      for (const l of lineas) {
        const i = copia.findIndex((x) => x.url === l.url);
        if (i >= 0) copia[i] = { ...copia[i], ...l, cantidad: Number(copia[i].cantidad || 0) + l.cantidad };
        else copia.push(l);
      }
      return copia;
    });
    setMarcados({});
    window.dispatchEvent(new CustomEvent(CARRITO_ABRIR));
  }

  if (datos == null) {
    return <div style={{ padding: 24, color: "#64748b", fontSize: 14 }}>Cargando las ofertas…</div>;
  }

  const ofertas = datos.ofertas || [];
  const ofertaActiva = ofertas.find((o) => o.id === ofertaId) || null;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div>
        <h2 style={{ fontSize: 17, fontWeight: 800, color: "#0f172a", margin: 0 }}>Ofertas especiales</h2>
        <p style={{ fontSize: 13, color: "#64748b", margin: "4px 0 0" }}>
          Productos con descuento por tiempo limitado. Marca los que quieras y mándalos todos juntos al carrito.
        </p>
      </div>

      {todos.length === 0 ? (
        <div style={{ border: "1px dashed #cbd5e1", borderRadius: 12, padding: 28, textAlign: "center", color: "#64748b", fontSize: 13.5 }}>
          Por ahora no hay ofertas vigentes. Cuando publiquemos una, la vas a ver acá.
        </div>
      ) : (
        <>
          {/* Las ofertas vigentes: sirven de filtro y dicen hasta cuándo rigen. */}
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {ofertas.length > 1 && (
              <button type="button" onClick={() => filtrar(setOfertaId)(null)} style={{ ...chipOferta, ...(ofertaId === null ? chipOfertaActivo : {}) }}>
                Todas · {todos.length}
              </button>
            )}
            {ofertas.map((o) => {
              const activa = ofertaId === o.id || ofertas.length === 1;
              return (
                <button
                  key={o.id}
                  type="button"
                  onClick={() => filtrar(setOfertaId)(ofertaId === o.id ? null : o.id)}
                  title={o.descripcion || o.nombre}
                  style={{ ...chipOferta, ...(activa ? chipOfertaActivo : {}) }}
                >
                  <strong>−{o.descuento_pct}%</strong>
                  <span className="truncar" style={{ maxWidth: 220 }}>{o.nombre}</span>
                  <span style={{ opacity: 0.75, whiteSpace: "nowrap" }}>hasta el {fechaCortaOferta(o.hasta)}</span>
                </button>
              );
            })}
          </div>
          {(ofertaActiva || ofertas.length === 1) && (ofertaActiva || ofertas[0]).descripcion && (
            <div style={{ fontSize: 13, color: "#9a3412", background: "#fff7ed", border: "1px solid #fed7aa", borderRadius: 10, padding: "8px 12px" }}>
              {(ofertaActiva || ofertas[0]).descripcion}
            </div>
          )}

          <div style={{ position: "relative", maxWidth: 460 }}>
            <Search size={15} style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", color: "#94a3b8" }} />
            <input
              value={q}
              onChange={(e) => filtrar(setQ)(e.target.value)}
              placeholder="Buscar productos en oferta: nombre, SKU, marca o categoría…"
              aria-label="Buscar productos en oferta"
              style={{ width: "100%", padding: "9px 12px 9px 32px", borderRadius: 10, border: "1px solid #e2e8f0", fontSize: 13.5, fontFamily: "inherit" }}
            />
          </div>

          {/* (2026-12-08) Marcas: filtran y ordenan los grupos de abajo. */}
          {marcasOferta.length > 1 && (
            <div className="ofertas-marcas" style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: "#64748b", marginRight: 2 }}>Marcas:</span>
              <button type="button" onClick={() => filtrar(setMarcaSel)(null)} style={{ ...chipOferta, padding: "5px 11px", fontSize: 12, ...(marcaSel === null ? chipOfertaActivo : {}) }}>
                Todas · {filtradosSinMarca.length}
              </button>
              {marcasOferta.map(([m, n]) => (
                <button key={m} type="button" onClick={() => filtrar(setMarcaSel)(marcaSel === m ? null : m)} style={{ ...chipOferta, padding: "5px 11px", fontSize: 12, ...(marcaSel === m ? chipOfertaActivo : {}) }}>
                  {m} · {n}
                </button>
              ))}
            </div>
          )}

          {items.length === 0 ? (
            <div style={{ border: "1px dashed #cbd5e1", borderRadius: 12, padding: 28, textAlign: "center", color: "#64748b", fontSize: 13.5 }}>
              Ningún producto en oferta calza con la búsqueda.
            </div>
          ) : grupos.map((g) => (
            <section key={g.marca} className="ofertas-grupo-marca" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <h3 style={{ margin: 0, display: "flex", alignItems: "baseline", gap: 8, fontSize: 14.5, fontWeight: 800, color: "#0f172a", borderBottom: "1px solid #e2e8f0", paddingBottom: 5 }}>
                {g.marca}
                <span style={{ fontSize: 12, fontWeight: 600, color: "#94a3b8" }}>{totalPorMarca.get(g.marca) || g.productos.length} producto{(totalPorMarca.get(g.marca) || g.productos.length) === 1 ? "" : "s"}</span>
              </h3>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(215px, 1fr))", gap: 12 }}>
              {g.productos.map((p) => {
                const cant = Number(marcados[p.sku] || 0);
                const elegido = cant > 0;
                return (
                  <div
                    key={p.sku}
                    style={{
                      border: `1.5px solid ${elegido ? TEAL : "#e2e8f0"}`,
                      background: elegido ? "#f0fdfa" : "#fff",
                      borderRadius: 14, overflow: "hidden", display: "flex", flexDirection: "column",
                      transition: "border-color .15s, background .15s",
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => alternar(p)}
                      title={elegido ? "Quitar de la selección" : "Agregar a la selección"}
                      style={{ position: "relative", border: "none", padding: 0, background: "#f8fafc", cursor: "pointer", height: 132, display: "flex", alignItems: "center", justifyContent: "center" }}
                    >
                      {p.imagen ? (
                        <img src={p.imagen} alt={p.nombre} style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }} loading="lazy" />
                      ) : (
                        <Tag size={26} style={{ color: "#cbd5e1" }} />
                      )}
                      <span
                        style={{
                          position: "absolute", top: 8, left: 8, width: 21, height: 21, borderRadius: 6,
                          border: `1.5px solid ${elegido ? TEAL : "#cbd5e1"}`,
                          background: elegido ? TEAL : "rgba(255,255,255,.9)",
                          display: "flex", alignItems: "center", justifyContent: "center",
                        }}
                      >
                        {elegido && <CheckCircle2 size={14} style={{ color: "#fff" }} />}
                      </span>
                      <span style={{ position: "absolute", top: 8, right: 8, background: "#ea580c", color: "#fff", fontSize: 12, fontWeight: 800, borderRadius: 999, padding: "2px 9px" }}>
                        −{p.descuento_pct}%
                      </span>
                      {p.sin_stock && (
                        <span title="Hoy no hay stock: se pide y se despacha cuando llegue" style={{ position: "absolute", bottom: 8, left: 8, background: "rgba(15,23,42,.78)", color: "#fff", fontSize: 11, fontWeight: 700, borderRadius: 999, padding: "2px 8px" }}>
                          A pedido
                        </span>
                      )}
                    </button>

                    <div style={{ padding: "9px 11px 11px", display: "flex", flexDirection: "column", gap: 5, flex: 1 }}>
                      <div style={{ fontSize: 12.5, fontWeight: 700, color: "#0f172a", lineHeight: 1.3 }}>{p.nombre}</div>
                      <div style={{ fontSize: 10.5, color: "#94a3b8", fontFamily: "ui-monospace, monospace" }}>
                        {p.sku}{p.marca ? ` · ${p.marca}` : ""}
                      </div>

                      <div style={{ display: "flex", flexDirection: "column", gap: 2, marginTop: "auto", paddingTop: 6 }}>
                        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12 }}>
                          <span style={{ color: "#64748b" }}>Precio normal</span>
                          <span style={{ color: "#94a3b8", textDecoration: "line-through" }}>{fmtMoneda(p.precio_normal)}</span>
                        </div>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", fontSize: 12 }}>
                          <span style={{ color: "#9a3412", fontWeight: 700 }}>Oferta</span>
                          <strong style={{ color: "#c2410c", fontSize: 15 }}>{fmtMoneda(p.precio_oferta)}</strong>
                        </div>
                        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11.5 }}>
                          <span style={{ color: "#15803d" }}>Ahorras {fmtMoneda(p.ahorro)}</span>
                          <span style={{ color: "#94a3b8" }}>hasta el {fechaCortaOferta(p.hasta)}</span>
                        </div>
                      </div>

                      {elegido && (
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginTop: 6, borderTop: "1px solid #ccfbf1", paddingTop: 7 }}>
                          <button type="button" onClick={() => cambiarCantidad(p.sku, -1)} style={botonCantidad} title="Quitar una unidad">
                            <Minus size={13} />
                          </button>
                          <span style={{ fontSize: 13, fontWeight: 800, color: TEAL }}>{cant}</span>
                          <button type="button" onClick={() => cambiarCantidad(p.sku, 1)} style={botonCantidad} title="Agregar una unidad">
                            <Plus size={13} />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
            </section>
          ))}

          {items.length > visibles && (
            <div style={{ display: "flex", justifyContent: "center" }}>
              <button type="button" onClick={() => setVisibles((n) => n + OFERTAS_POR_PAGINA)} style={{ ...chipOferta, padding: "8px 18px" }}>
                Ver más ({items.length - visibles} productos más)
              </button>
            </div>
          )}
        </>
      )}

      {/* Barra de selección: sale del borde inferior cuando hay algo marcado. */}
      {seleccionados.length > 0 && (
        <div
          style={{
            position: "sticky", bottom: 12, zIndex: 20,
            display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap",
            background: "#0f172a", color: "#fff", borderRadius: 14, padding: "11px 16px",
            boxShadow: "0 12px 28px rgba(15,23,42,.28)",
          }}
        >
          <span style={{ fontSize: 13.5, fontWeight: 700 }}>
            {seleccionados.length} producto{seleccionados.length === 1 ? "" : "s"} seleccionado{seleccionados.length === 1 ? "" : "s"}
          </span>
          <span style={{ fontSize: 13, opacity: 0.85 }}>{fmtMoneda(totalSeleccion)}</span>
          <span style={{ fontSize: 12.5, color: "#86efac" }}>ahorras {fmtMoneda(ahorroSeleccion)}</span>
          <div style={{ flex: 1 }} />
          <button type="button" onClick={() => setMarcados({})} style={{ background: "none", border: "1px solid rgba(255,255,255,.35)", color: "#fff", borderRadius: 9, padding: "7px 12px", fontSize: 12.5, cursor: "pointer", fontFamily: "inherit" }}>
            Limpiar
          </button>
          <button type="button" onClick={agregarSeleccionAlCarrito} style={{ background: TEAL_LIGHT, border: "none", color: "#04252b", borderRadius: 9, padding: "7px 14px", fontSize: 12.5, fontWeight: 800, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 6, fontFamily: "inherit" }}>
            <ShoppingCart size={14} /> Agregar al carrito
          </button>
        </div>
      )}
    </div>
  );
}

const chipOferta = {
  display: "inline-flex",
  alignItems: "center",
  gap: 7,
  border: "1px solid #fed7aa",
  background: "#fff",
  color: "#9a3412",
  borderRadius: 999,
  padding: "6px 13px",
  fontSize: 12.5,
  cursor: "pointer",
  fontFamily: "inherit",
  maxWidth: "100%",
};
const chipOfertaActivo = { background: "#ea580c", borderColor: "#ea580c", color: "#fff" };

const chipShowroom = {
  border: "1px solid #e2e8f0",
  background: "#fff",
  color: "#475569",
  borderRadius: 999,
  padding: "6px 12px",
  fontSize: 12,
  cursor: "pointer",
  fontFamily: "inherit",
  whiteSpace: "nowrap",
};
const chipShowroomActivo = { background: TEAL, borderColor: TEAL, color: "#fff", fontWeight: 700 };
const botonCantidad = {
  width: 26,
  height: 26,
  borderRadius: 7,
  border: "1px solid #ccfbf1",
  background: "#fff",
  color: TEAL,
  cursor: "pointer",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
};
function TabNavigator({ tab, onChange, contadorSolicitudes, contadorOfertas = 0, esAdminPortal, habil = () => true, puedePedir = true, conInventario = false }) {
  // (2026-10-05) Solo las secciones habilitadas para la cuenta. Sin Explorador,
  // su lugar lo toma "Mi pedido" (el carrito) si se puede pedir desde otra sección.
  const opciones = [
    { id: "resumen", label: "Resumen", icono: Activity },
    habil("declaracion") && { id: "declaracion", label: "Gestión de Stock", icono: Database },
    // (2026-10-19) Ingresos de stock por lotes de costo; va con Gestión de Stock.
    // (2026-11-05) Recepción: cargar stock según la guía, factura o despacho interno (o sin documento).
    habil("declaracion") && conInventario && { id: "recepcion", label: "Recepción", icono: Truck },
    habil("declaracion") && conInventario && { id: "inventario", label: "Inventario", icono: Boxes },
    habil("solicitudes") && { id: "solicitudes", label: "Mis cotizaciones", icono: FileSpreadsheet },
    // (2026-11-09) Facturas emitidas con su condición de pago y estado.
    habil("facturas") && { id: "facturas", label: "Facturas", icono: Receipt },
    // (2026-11-26) Solicitudes de postventa (reclamos) y su seguimiento.
    habil("postventa") && { id: "postventa", label: "Postventa", icono: MessageSquareWarning },
    habil("ofertas") && { id: "ofertas", label: "Ofertas", icono: Tag },
    habil("showroom") && { id: "showroom", label: "Showroom", icono: ShoppingCart },
    habil("explorador")
      ? { id: "explorador", label: "Explorador de precios", icono: Search }
      : puedePedir && { id: "explorador", label: "Mi pedido", icono: ShoppingCart },
    habil("actividad") && { id: "actividad", label: "Actividad", icono: Activity },
    // Solo el administrador de la cuenta administra a los usuarios del RUT.
    esAdminPortal && { id: "usuarios", label: "Usuarios", icono: UserCog },
  ].filter(Boolean);
  return (
    <div style={tabStyles.contenedor}>
      {opciones.map((o) => {
        const activa = tab === o.id;
        const Icono = o.icono;
        const contador = o.id === "solicitudes" ? contadorSolicitudes : o.id === "ofertas" ? contadorOfertas : 0;
        const mostrarBadge = contador > 0;
        return (
          <button
            key={o.id}
            type="button"
            onClick={() => onChange(o.id)}
            style={{
              ...tabStyles.boton,
              ...(activa ? tabStyles.botonActivo : {}),
            }}
          >
            <Icono size={15} />
            <span>{o.label}</span>
            {mostrarBadge && (
              <span
                style={{
                  ...tabStyles.badge,
                  background: activa ? "#fff" : TEAL,
                  color: activa ? TEAL : "#fff",
                }}
              >
                {contador}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

const tabStyles = {
  contenedor: {
    display: "inline-flex",
    background: "#fff",
    padding: 4,
    borderRadius: 14,
    border: "1px solid #e2e8f0",
    boxShadow: "0 2px 8px rgba(15,23,42,0.04)",
    gap: 2,
    alignSelf: "flex-start",
    // (2026-10-02) Con nueve pestañas la barra ya no cabe en una línea bajo
    // ~1.250 px, y como la página no tiene scroll lateral las últimas quedaban
    // cortadas e inalcanzables. Ahora bajan a una segunda línea.
    flexWrap: "wrap",
    maxWidth: "100%",
  },
  boton: {
    display: "inline-flex",
    alignItems: "center",
    whiteSpace: "nowrap",
    gap: 8,
    padding: "9px 16px",
    background: "transparent",
    color: "#64748b",
    border: "none",
    borderRadius: 10,
    fontSize: 13,
    fontWeight: 600,
    cursor: "pointer",
    transition: "background .15s ease, color .15s ease",
  },
  botonActivo: {
    background: `linear-gradient(135deg, ${TEAL}, ${TEAL_LIGHT})`,
    color: "#fff",
    boxShadow: "0 6px 14px rgba(15,118,110,0.22)",
  },
  badge: {
    fontSize: 11,
    fontWeight: 800,
    padding: "1px 7px",
    borderRadius: 999,
    minWidth: 18,
    textAlign: "center",
    lineHeight: 1.5,
  },
};

/* ── Explorador de precios dentales (2026-09-04) ──────────────────────────
   Estilo Knasta/SoloTodo: el cliente busca una palabra clave y el backend
   consulta en vivo las tiendas dentales chilenas con API pública, con
   histórico de capturas (mínimo registrado y variación vs la captura
   anterior). Los precios son referenciales, de sitios externos. */
/* ──────────────────────────────────────────────────────────────────────
   Usuarios del portal (2026-09-16) — el administrador de la cuenta agrega a
   la gente de su clínica con su propio correo y clave. Dos roles:
     · Administrador → puede todo, incluidas la aprobación y el pago.
     · Asistente     → puede todo lo demás.
   ────────────────────────────────────────────────────────────────────── */
const ROLES_PORTAL = [
  { value: "admin", label: "Administrador", detalle: "Puede todo, incluidas la aprobación de cotizaciones y el pago." },
  { value: "asistente", label: "Asistente", detalle: "Puede todo lo demás: armar pedidos, pedir cotizaciones y ver el historial." },
];

/* ──────────────────────────────────────────────────────────────────────
   Solicitar reunión (2026-10-19)
   Pedido de Ariel: un botón para pedir una cita o reunión, con el motivo de
   la sesión (lista con «Otros») y un texto para escribirlo. Le llega a
   Lisbeth (campana y correo) para que la agende.
   ────────────────────────────────────────────────────────────────────── */
const MOTIVOS_REUNION = [
  "Presentación de productos",
  "Capacitación en el portal",
  "Revisión de stock y reposición",
  "Cotizaciones y precios",
  "Pedido o despacho",
  "Otros",
];

function ModalSolicitarReunion({ onCerrar, setToast }) {
  const [motivo, setMotivo] = useState("");
  const [detalle, setDetalle] = useState("");
  const [enviando, setEnviando] = useState(false);
  const esOtros = motivo === "Otros";
  const puede = !!motivo && (!esOtros || detalle.trim().length >= 3) && !enviando;

  async function enviar() {
    if (!puede) return;
    setEnviando(true);
    try {
      await apiRequest("/stock-clientes/solicitud-reunion", {
        method: "POST",
        body: JSON.stringify({ motivo, detalle: detalle.trim() }),
      });
      setToast({ type: "success", titulo: "Solicitud enviada", mensaje: "Nuestro equipo te contactará para agendar la reunión." });
      onCerrar();
    } catch (e) {
      setToast({ type: "error", titulo: "No se pudo enviar", mensaje: e?.message || "Intente nuevamente." });
    } finally {
      setEnviando(false);
    }
  }

  return createPortal(
    <div
      onMouseDown={(e) => { if (e.target === e.currentTarget && !enviando) onCerrar(); }}
      style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,.55)", backdropFilter: "blur(4px)", zIndex: 13000, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}
    >
      <div className="modal-solicitar-reunion" style={{ width: 460, maxWidth: "100%", background: "#fff", borderRadius: 16, padding: 22, boxShadow: "0 24px 60px -12px rgba(15,23,42,.30)" }}>
        <h3 style={{ margin: "0 0 4px", fontSize: 16, fontWeight: 800, color: "#0f172a", display: "flex", alignItems: "center", gap: 8 }}>
          <CalendarPlus size={18} style={{ color: TEAL }} /> Solicitar una reunión
        </h3>
        <div style={{ fontSize: 13, color: "#64748b", marginBottom: 14 }}>Cuéntanos el motivo y te contactamos para agendarla.</div>

        <label style={styles.label}>
          Motivo de la reunión
          <DropdownSelect
            value={motivo}
            onChange={setMotivo}
            options={MOTIVOS_REUNION.map((m) => ({ value: m, label: m }))}
            placeholder="Elige el motivo…"
            minWidth={300}
            className=""
            style={styles.input}
          />
        </label>

        <label style={styles.label}>
          {esOtros ? "Escribe el motivo" : "Detalle"}{" "}
          {esOtros ? <span style={{ color: "#dc2626" }}>*</span> : <span style={{ fontWeight: 400, opacity: 0.7, textTransform: "none" }}>(opcional)</span>}
          <textarea
            value={detalle}
            onChange={(e) => setDetalle(e.target.value.slice(0, 600))}
            rows={4}
            placeholder={esOtros ? "¿De qué te gustaría conversar?" : "Algo que debamos saber: días u horarios que te acomodan, productos, etc."}
            style={{ ...styles.input, height: "auto", minHeight: 92, paddingTop: 8, resize: "vertical", textTransform: "none" }}
          />
        </label>

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 8, flexWrap: "wrap" }}>
          <button type="button" onClick={onCerrar} disabled={enviando} style={styles.btnSecundarioChico}>Cancelar</button>
          <button type="button" onClick={enviar} disabled={!puede} style={{ ...styles.btnPrimarioChico, opacity: puede ? 1 : 0.55, cursor: puede ? "pointer" : "not-allowed" }}>
            <Send size={14} /> {enviando ? "Enviando…" : "Enviar solicitud"}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/* ──────────────────────────────────────────────────────────────────────
   Inventario por lotes de costo (2026-10-19)
   Pedido de Ariel: aquí se va agregando el stock nuevo; cada ingreso (lote)
   tiene su costo, así que un mismo producto puede tener varios costos. Las
   salidas se registran en Gestión de Stock y descuentan primero el lote más
   antiguo; el precio unitario es el costo promedio de lo que queda. Se ven
   los últimos 5 movimientos de cada producto. Lo editan el administrador y
   el asistente de la cuenta. El cálculo vive en el backend
   (inventario-portal.service.ts).
   ────────────────────────────────────────────────────────────────────── */
const fmtCant = (n) => (n == null || n === "" ? "—" : Number(n).toLocaleString("es-CL", { maximumFractionDigits: 2 }));
const fmtPesos = (n) => (n == null ? "—" : `$${Math.round(Number(n) || 0).toLocaleString("es-CL")}`);
const fmtFechaCL = (iso) => {
  const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : "—";
};
const hoyChile = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago" }).format(new Date());
const sinTildesInv = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const TIPOS_MOV = { inicial: { texto: "Stock inicial", color: "#475569" }, ingreso: { texto: "Ingreso", color: "#15803d" }, salida: { texto: "Salida", color: "#b45309" } };

function PanelInventario({ cliente, sucursalId, sucursales = [], onCambiarSucursal, setToast, esAdminPortal, onCambio }) {
  const [datos, setDatos] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");
  const [abierto, setAbierto] = useState(null);
  const [modal, setModal] = useState(null); // { producto } | { nuevo: true }
  const [carga, setCarga] = useState(false);
  const [guardando, setGuardando] = useState(false);

  const cargar = useCallback(async () => {
    if (!sucursalId) return;
    setCargando(true);
    setError("");
    try {
      setDatos(await apiRequest(`/stock-clientes/inventario?sucursal_id=${sucursalId}`));
    } catch (e) {
      setError(e?.message || "No se pudo cargar el inventario.");
    } finally {
      setCargando(false);
    }
  }, [sucursalId]);
  useEffect(() => { cargar(); }, [cargar]);

  async function ingresar(form) {
    setGuardando(true);
    try {
      const r = await apiRequest("/stock-clientes/inventario/ingreso", { method: "POST", body: JSON.stringify({ ...form, sucursal_id: sucursalId }) });
      setToast({ type: "success", titulo: r?.creado ? "Producto creado" : "Stock ingresado", mensaje: `«${r?.producto?.nombre}» queda con ${fmtCant(r?.producto?.stock_actual)} unidades a un costo promedio de ${fmtPesos(r?.producto?.costo_promedio)}.` });
      setModal(null);
      cargar();
      onCambio?.();
    } catch (e) {
      setToast({ type: "error", titulo: "No se pudo ingresar", mensaje: e?.message || "Intente nuevamente." });
    } finally {
      setGuardando(false);
    }
  }

  async function cargarMasivo(filas) {
    const r = await apiRequest("/stock-clientes/inventario/carga-masiva", { method: "POST", body: JSON.stringify({ sucursal_id: sucursalId, filas }) });
    const errores = r?.errores || [];
    setToast({
      type: errores.length ? "warning" : "success",
      titulo: "Carga masiva",
      mensaje: `${r?.ingresados || 0} ingreso${r?.ingresados === 1 ? "" : "s"} (${r?.creados || 0} producto${r?.creados === 1 ? "" : "s"} nuevo${r?.creados === 1 ? "" : "s"})${errores.length ? `; ${errores.length} con error: ${errores.slice(0, 3).map((e) => `fila ${e.fila} ${e.error}`).join(" · ")}` : "."}`,
    });
    cargar();
    onCambio?.();
    return r;
  }

  const productos = (datos?.productos || []).filter((p) => !q.trim() || sinTildesInv(`${p.nombre} ${p.sku} ${p.marca}`).includes(sinTildesInv(q.trim())));
  const valor = (datos?.productos || []).reduce((a, p) => a + (Number(p.stock_actual) || 0) * (Number(p.costo_promedio) || 0), 0);

  /* (2026-11-16) Pedido de Ariel: descargar el inventario en Excel y en PDF.
     Sale completo (todos los productos de la sucursal, sin importar el
     buscador). El Excel trae además la hoja «Lotes», con cada ingreso que
     todavía tiene stock y su costo; el PDF es el resumen por producto. */
  const sucursalNombre = sucursales.find((s) => String(s.id) === String(sucursalId))?.nombre || "";
  const todos = datos?.productos || [];
  const valorDe = (p) => (Number(p.stock_actual) || 0) * (Number(p.costo_promedio) || 0);
  const unidades = todos.reduce((a, p) => a + (Number(p.stock_actual) || 0), 0);
  const lotesConStock = todos.reduce((a, p) => a + p.lotes.length, 0);

  async function descargarExcelInventario() {
    const ok = await descargarExcel(`inventario-lotes-${slugArchivo(sucursalNombre)}${hoyChile()}.xlsx`, [
      {
        nombre: "Inventario",
        headers: ["SKU", "Producto", "Marca", "Formato", "Stock", "Costo promedio", "Valorización", "Lotes con stock", "Unidades sin lote"],
        rows: todos.map((p) => [p.sku || "", p.nombre, p.marca || "", p.unidad || "", Number(p.stock_actual) || 0, Math.round(Number(p.costo_promedio) || 0), Math.round(valorDe(p)), p.lotes.length, p.sin_lote > 0 ? p.sin_lote : ""]),
        formatos: { 5: "$#,##0", 6: "$#,##0" },
      },
      {
        nombre: "Lotes",
        headers: ["SKU", "Producto", "Fecha de ingreso", "Ingresó", "Queda", "Costo unitario", "Valor de lo que queda", "Nota", "Ingresado por"],
        rows: todos.flatMap((p) => p.lotes.map((l) => [p.sku || "", p.nombre, celdaFecha(l.fecha), l.cantidad_inicial, l.cantidad_restante, l.costo_unitario, Math.round((Number(l.cantidad_restante) || 0) * (Number(l.costo_unitario) || 0)), l.nota || "", l.usuario || ""])),
        formatos: { 5: "$#,##0", 6: "$#,##0" },
      },
      {
        nombre: "Resumen",
        headers: ["Dato", "Valor"],
        rows: [
          ["Cliente", cliente?.razon_social || ""],
          ["RUT", cliente?.rut_formateado || ""],
          ["Sucursal", sucursalNombre],
          ["Fecha", celdaFecha(hoyChile())],
          ["Productos", todos.length],
          ["Unidades", unidades],
          ["Lotes con stock", lotesConStock],
          ["Valor del inventario (a costo)", celdaMonto(valor)],
        ],
      },
    ]);
    if (!ok) setToast({ type: "error", mensaje: "No pudimos generar el Excel. Intente nuevamente." });
  }

  async function descargarPDFInventario() {
    const columnas = [
      { titulo: "Producto", peso: 2.8, valor: (p) => p.nombre },
      { titulo: "SKU", peso: 1.1, valor: (p) => p.sku || "—" },
      { titulo: "Marca", peso: 1.2, valor: (p) => p.marca || "—" },
      { titulo: "Formato", peso: 1, valor: (p) => p.unidad || "—" },
      { titulo: "Stock", peso: 0.8, alinear: "right", valor: (p) => fmtCant(p.stock_actual) },
      { titulo: "Costo promedio", peso: 1.2, alinear: "right", valor: (p) => fmtPesos(p.costo_promedio) },
      { titulo: "Valorización", peso: 1.25, alinear: "right", valor: (p) => fmtPesos(valorDe(p)) },
      { titulo: "Lotes", peso: 0.65, alinear: "right", valor: (p) => String(p.lotes.length) },
    ];
    const ok = await descargarReportePDF({
      filename: `inventario-lotes-${slugArchivo(sucursalNombre)}${hoyChile()}.pdf`,
      titulo: "Inventario",
      subtitulo: "Stock por producto, valorizado a costo promedio",
      meta: [
        { label: "Cliente", valor: cliente?.razon_social || "" },
        { label: "RUT", valor: cliente?.rut_formateado || "" },
        { label: "Sucursal", valor: sucursalNombre },
      ],
      resumen: [
        { label: "Productos", valor: todos.length, tono: "neutro" },
        { label: "Unidades", valor: fmtCant(unidades), tono: "neutro" },
        { label: "Lotes con stock", valor: lotesConStock, tono: "neutro" },
        { label: "Valor a costo", valor: fmtPesos(valor), tono: "neutro" },
      ],
      headers: columnas.map((c) => c.titulo),
      aligns: columnas.map((c) => c.alinear || "left"),
      pesos: columnas.map((c) => c.peso),
      compacto: true,
      rows: todos.map((p) => columnas.map((c) => c.valor(p))),
    });
    if (!ok) setToast({ type: "error", mensaje: "No pudimos generar el PDF. Intente nuevamente." });
  }

  return (
    <div style={styles.declCard} className="panel-inventario">
      <div style={styles.declCardHeader}>
        <div>
          <div style={styles.declTitulo}>Inventario</div>
          <div style={styles.declSub}>
            Aquí entra el stock nuevo: cada ingreso queda como un lote con su costo (también los que llegan por Recepción). Lo que se usa se
            descuenta en Gestión de Stock, primero del lote más antiguo, y el precio unitario promedio es el costo promedio de lo que queda.
          </div>
        </div>
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <ExportarControl
            disabled={!todos.length}
            titulo={todos.length ? "Descargar el inventario en Excel o en PDF" : "Todavía no hay productos en el inventario para descargar."}
            grupos={[
              {
                titulo: "Inventario completo",
                opciones: [
                  { id: "inventario-excel", icono: FileSpreadsheet, texto: "Excel (con sus lotes)", onClick: descargarExcelInventario },
                  { id: "inventario-pdf", icono: FileText, texto: "PDF", onClick: descargarPDFInventario },
                ],
              },
            ]}
          />
          <button onClick={() => setCarga(true)} style={styles.btnSecundarioOutline} className="btn-hover" title="Ingresar varios productos desde un archivo Excel o CSV, con su costo">
            <Upload size={15} /> Carga masiva
          </button>
          <button onClick={() => setModal({ nuevo: true })} style={styles.btnSecundarioOutline} className="btn-hover btn-nuevo-producto-inventario">
            <Plus size={15} /> Nuevo producto
          </button>
        </div>
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", padding: "0 0 14px", borderBottom: "1px solid #eef2f7", marginBottom: 14 }}>
        {sucursales.length > 1 && (
          <>
            <span style={{ fontSize: 13, fontWeight: 600, color: "#334155" }}>Sucursal:</span>
            <DropdownSelect
              value={sucursalId ?? ""}
              onChange={onCambiarSucursal}
              minWidth={240}
              style={{ width: 260, flex: "0 1 260px", minWidth: 180, maxWidth: "100%", height: 38, fontSize: 13.5, borderRadius: 8 }}
              options={sucursales.map((s) => ({ value: s.id, label: s.nombre, detalle: s.direccion || undefined }))}
            />
          </>
        )}
        <div style={{ position: "relative", flex: "1 1 220px", minWidth: 180, maxWidth: 360, marginLeft: "auto" }}>
          <Search size={14} style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", color: "#94a3b8" }} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar producto, SKU o marca…" aria-label="Buscar en el inventario" style={{ width: "100%", height: 38, padding: "0 10px 0 30px", border: "1px solid #cbd5e1", borderRadius: 8, fontSize: 13.5, boxSizing: "border-box" }} />
        </div>
      </div>

      {cargando && !datos ? (
        <div style={{ padding: 24, color: "#64748b", fontSize: 13 }}>Cargando inventario…</div>
      ) : error ? (
        <div style={{ padding: 24, color: "#b91c1c", fontSize: 13 }}>{error}</div>
      ) : !productos.length ? (
        <div style={{ padding: 24, color: "#64748b", fontSize: 13 }}>
          {(datos?.productos || []).length ? "Ningún producto calza con la búsqueda." : "Todavía no hay productos: agrégalos con «Nuevo producto» o con la carga masiva."}
        </div>
      ) : (
        <div style={{ overflowX: "auto" }}>
          <table className="tabla-inventario-portal" style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <thead>
              <tr style={{ background: "#f8fafc" }}>
                <th style={{ ...thPortal, width: 26 }} aria-label="Detalle" />
                <th style={thPortal}>Producto</th>
                <th style={{ ...thPortal, textAlign: "right" }}>Stock</th>
                <th style={{ ...thPortal, textAlign: "right" }} title="Promedio de lo que queda, pesado por la cantidad de cada lote">Costo promedio</th>
                <th style={{ ...thPortal, textAlign: "right" }}>Valorización</th>
                <th style={{ ...thPortal, textAlign: "right" }}>Lotes</th>
                <th style={{ ...thPortal, textAlign: "right" }}>Acciones</th>
              </tr>
            </thead>
            <tbody>
              {productos.map((p) => {
                const ab = abierto === p.id;
                return (
                  <Fragment key={p.id}>
                    <tr style={{ borderTop: "1px solid #f1f5f9", cursor: "pointer" }} onClick={() => setAbierto(ab ? null : p.id)}>
                      <td style={tdPortal}>{ab ? <ChevronDown size={15} /> : <ChevronRight size={15} />}</td>
                      <td style={{ ...tdPortal, minWidth: 160 }}>
                        <div style={{ fontWeight: 700, color: "#0f172a", overflowWrap: "anywhere" }}>{p.nombre}</div>
                        <div style={{ fontSize: 11.5, color: "#94a3b8" }}>{[p.sku, p.marca, p.unidad].filter(Boolean).join(" · ") || "—"}</div>
                      </td>
                      <td style={{ ...tdPortal, textAlign: "right", fontWeight: 700, whiteSpace: "nowrap" }}>{fmtCant(p.stock_actual)}</td>
                      <td style={{ ...tdPortal, textAlign: "right", whiteSpace: "nowrap" }}>{fmtPesos(p.costo_promedio)}</td>
                      <td style={{ ...tdPortal, textAlign: "right", whiteSpace: "nowrap" }}>{fmtPesos((Number(p.stock_actual) || 0) * (Number(p.costo_promedio) || 0))}</td>
                      <td style={{ ...tdPortal, textAlign: "right" }}>{p.lotes.length}</td>
                      <td style={{ ...tdPortal, textAlign: "right" }}>
                        <button type="button" className="btn-ingresar-stock" onClick={(e) => { e.stopPropagation(); setModal({ producto: p }); }} style={{ ...styles.btnSecundarioChico, display: "inline-flex", alignItems: "center", gap: 5, whiteSpace: "nowrap" }}>
                          <PackagePlus size={14} /> Ingresar stock
                        </button>
                      </td>
                    </tr>
                    {ab && (
                      <tr className="detalle-inventario">
                        <td colSpan={7} style={{ background: "#f8fafc", padding: "10px 14px" }}>
                          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 14 }}>
                            <div>
                              <div style={{ fontSize: 11, fontWeight: 800, color: "#64748b", textTransform: "uppercase", letterSpacing: ".04em", marginBottom: 6 }}>Lotes con stock</div>
                              {p.lotes.length === 0 ? (
                                <div style={{ fontSize: 12.5, color: "#94a3b8" }}>Sin lotes con stock.</div>
                              ) : (
                                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5, background: "#fff", borderRadius: 8 }}>
                                  <thead><tr><th style={thPortal}>Fecha</th><th style={{ ...thPortal, textAlign: "right" }}>Ingresó</th><th style={{ ...thPortal, textAlign: "right" }}>Queda</th><th style={{ ...thPortal, textAlign: "right" }}>Costo</th></tr></thead>
                                  <tbody>
                                    {p.lotes.map((l) => (
                                      <tr key={l.id} style={{ borderTop: "1px solid #f1f5f9" }} title={[l.nota, l.usuario].filter(Boolean).join(" · ")}>
                                        <td style={tdPortal}>{fmtFechaCL(l.fecha)}</td>
                                        <td style={{ ...tdPortal, textAlign: "right" }}>{fmtCant(l.cantidad_inicial)}</td>
                                        <td style={{ ...tdPortal, textAlign: "right", fontWeight: 700 }}>{fmtCant(l.cantidad_restante)}</td>
                                        <td style={{ ...tdPortal, textAlign: "right" }}>{fmtPesos(l.costo_unitario)}</td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              )}
                              {p.sin_lote > 0 && <div style={{ fontSize: 11.5, color: "#b45309", marginTop: 6 }}>{fmtCant(p.sin_lote)} unidades del stock no están en ningún lote (se cargaron sin costo).</div>}
                            </div>
                            <div>
                              <div style={{ fontSize: 11, fontWeight: 800, color: "#64748b", textTransform: "uppercase", letterSpacing: ".04em", marginBottom: 6 }}>Últimos 5 movimientos</div>
                              {p.movimientos.length === 0 ? (
                                <div style={{ fontSize: 12.5, color: "#94a3b8" }}>Sin movimientos todavía.</div>
                              ) : (
                                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5, background: "#fff", borderRadius: 8 }}>
                                  <thead><tr><th style={thPortal}>Fecha</th><th style={thPortal}>Movimiento</th><th style={{ ...thPortal, textAlign: "right" }}>Cantidad</th><th style={{ ...thPortal, textAlign: "right" }}>Queda</th></tr></thead>
                                  <tbody>
                                    {p.movimientos.map((m) => {
                                      const t = TIPOS_MOV[m.tipo] || TIPOS_MOV.ingreso;
                                      return (
                                        <tr key={m.id} style={{ borderTop: "1px solid #f1f5f9" }}>
                                          <td style={{ ...tdPortal, whiteSpace: "nowrap" }}>{fmtFechaCL(m.fecha)}</td>
                                          <td style={tdPortal}>
                                            <span style={{ fontWeight: 700, color: t.color }}>{t.texto}</span>
                                            {m.costo_unitario != null && <span style={{ color: "#64748b" }}> · {fmtPesos(m.costo_unitario)}</span>}
                                            {m.usuario && <div style={{ fontSize: 11, color: "#94a3b8" }}>{m.usuario}</div>}
                                          </td>
                                          <td style={{ ...tdPortal, textAlign: "right", color: t.color, fontWeight: 700 }}>{m.tipo === "salida" ? "−" : "+"}{fmtCant(m.cantidad)}</td>
                                          <td style={{ ...tdPortal, textAlign: "right" }}>{fmtCant(m.stock_resultante)}</td>
                                        </tr>
                                      );
                                    })}
                                  </tbody>
                                </table>
                              )}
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

      <div style={{ ...styles.declFooter, justifyContent: "flex-start" }}>
        <span style={{ fontSize: 12.5, color: "#475569" }}>
          Valor del inventario (a costo): <strong style={{ color: "#0f172a" }}>{fmtPesos(valor)}</strong>
        </span>
      </div>

      {modal && <ModalIngresoInventario producto={modal.producto || null} esAdminPortal={esAdminPortal} guardando={guardando} onCerrar={() => setModal(null)} onGuardar={ingresar} />}
      {carga && <ModalCargaInventario onCerrar={() => setCarga(false)} onCargar={cargarMasivo} setToast={setToast} />}
    </div>
  );
}

function ModalIngresoInventario({ producto, guardando, onCerrar, onGuardar }) {
  const nuevo = !producto;
  const [nombre, setNombre] = useState("");
  const [sku, setSku] = useState("");
  const [marca, setMarca] = useState("");
  const [unidad, setUnidad] = useState("");
  // (2026-11-02) Los umbrales (stock bajo / crítico) ya no se piden acá: se
  // administran en Gestión de Stock por el admin de la cuenta. Ariel: "no
  // tiene sentido" pedirlos al crear el producto.
  const [cantidad, setCantidad] = useState("");
  const [costo, setCosto] = useState("");
  const [fecha, setFecha] = useState(hoyChile());
  const [nota, setNota] = useState("");

  const cant = Number(String(cantidad).replace(",", "."));
  const cst = Number(String(costo).replace(/[^\d]/g, ""));
  const ok = (!nuevo || nombre.trim()) && cant > 0 && costo !== "" && cst >= 0 && !guardando;
  const stockAntes = Number(producto?.stock_actual) || 0;
  const promedioAntes = Number(producto?.costo_promedio) || 0;
  const promedioDespues = cant > 0 && costo !== "" ? Math.round((stockAntes * promedioAntes + cant * cst) / (stockAntes + cant)) : null;

  function guardar() {
    if (!ok) return;
    onGuardar({
      ...(nuevo
        ? { nuevo: { nombre: nombre.trim(), sku: sku.trim(), marca: marca.trim(), unidad: unidad.trim() } }
        : { producto_id: producto.id }),
      cantidad: cant,
      costo_unitario: cst,
      fecha,
      nota: nota.trim(),
    });
  }

  const campo = (label, input, extra) => (
    <label style={{ ...styles.label, flex: "1 1 160px", minWidth: 0 }}>
      {label}
      {extra}
      {input}
    </label>
  );

  return createPortal(
    <div
      onMouseDown={(e) => { if (e.target === e.currentTarget && !guardando) onCerrar(); }}
      style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,.55)", backdropFilter: "blur(4px)", zIndex: 13000, display: "flex", alignItems: "center", justifyContent: "center", padding: 16, overflowY: "auto" }}
    >
      <div className="modal-ingreso-inventario" style={{ width: 520, maxWidth: "100%", margin: "auto", background: "#fff", borderRadius: 16, padding: 22, boxShadow: "0 24px 60px -12px rgba(15,23,42,.30)" }}>
        <h3 style={{ margin: "0 0 4px", fontSize: 16, fontWeight: 800, color: "#0f172a", display: "flex", alignItems: "center", gap: 8 }}>
          <PackagePlus size={18} style={{ color: TEAL }} /> {nuevo ? "Nuevo producto" : `Ingresar stock · ${producto.nombre}`}
        </h3>
        <div style={{ fontSize: 13, color: "#64748b", marginBottom: 14 }}>
          {nuevo ? "Se crea con su primer ingreso: la cantidad que llega y lo que costó cada unidad." : `Hoy tiene ${fmtCant(stockAntes)} a un costo promedio de ${fmtPesos(promedioAntes)}. Este ingreso queda como un lote con su propio costo.`}
        </div>

        {nuevo && (
          <>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              {campo("Producto *", <input value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Ej: Resina compuesta A2" style={styles.input} />)}
            </div>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              {campo("SKU", <input value={sku} onChange={(e) => setSku(e.target.value)} placeholder="Opcional" style={styles.input} />)}
              {campo("Marca", <input value={marca} onChange={(e) => setMarca(e.target.value)} placeholder="Opcional" style={styles.input} />)}
              {campo("Formato", <input value={unidad} onChange={(e) => setUnidad(e.target.value)} placeholder="Caja, unidad…" style={styles.input} />)}
            </div>
          </>
        )}

        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          {campo("Cantidad que entra *", <input type="number" min="0" step="any" value={cantidad} onChange={(e) => setCantidad(e.target.value)} placeholder="0" style={styles.input} />)}
          {campo("Costo unitario *", <input inputMode="numeric" value={costo === "" ? "" : `$${Number(String(costo).replace(/[^\d]/g, "") || 0).toLocaleString("es-CL")}`} onChange={(e) => setCosto(e.target.value.replace(/[^\d]/g, ""))} placeholder="$0" style={styles.input} />)}
          {campo("Fecha", <CampoFecha type="date" value={fecha} max={hoyChile()} onChange={(e) => setFecha(e.target.value)} style={styles.input} />)}
        </div>
        <label style={styles.label}>
          Nota <span style={{ fontWeight: 400, opacity: 0.7, textTransform: "none" }}>(opcional)</span>
          <input value={nota} onChange={(e) => setNota(e.target.value.slice(0, 200))} placeholder="Proveedor, N° de factura, lote…" style={styles.input} />
        </label>

        {!nuevo && promedioDespues != null && (
          <div className="resumen-ingreso" style={{ fontSize: 12.5, color: "#0f172a", background: "#f0fdfa", border: "1px solid #99f6e4", borderRadius: 10, padding: "8px 12px", marginBottom: 6 }}>
            Quedará con <strong>{fmtCant(stockAntes + cant)}</strong> unidades y un costo promedio de <strong>{fmtPesos(promedioDespues)}</strong>.
          </div>
        )}

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 10, flexWrap: "wrap" }}>
          <button type="button" onClick={onCerrar} disabled={guardando} style={styles.btnSecundarioChico}>Cancelar</button>
          <button type="button" onClick={guardar} disabled={!ok} style={{ ...styles.btnPrimarioChico, opacity: ok ? 1 : 0.55, cursor: ok ? "pointer" : "not-allowed" }}>
            <Save size={14} /> {guardando ? "Guardando…" : nuevo ? "Crear e ingresar" : "Ingresar stock"}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/* ──────────────────────────────────────────────────────────────────────
   Recepción de mercadería (2026-11-05)
   Pedido de Ariel: "Crear módulo «Recepción», el cual sirve para cargar stock.
   El stock se carga según Guía, Factura o Despacho Interno o sin documentos
   asociados". Es el ingreso del Inventario, pero partiendo de lo que llegó:
   se elige la guía, la factura o el despacho interno que Amsodent emitió (sus
   productos, cantidades y precios se cargan solos) o se arma a mano sin
   documento. Cada línea entra al Inventario como un lote con su costo. El
   historial queda con su documento, quién la registró y el detalle.
   El cálculo vive en el backend (recepcion-portal.service.ts).
   ────────────────────────────────────────────────────────────────────── */
const TIPOS_RECEPCION = [
  { clave: "guia", nombre: "Guía de despacho", detalle: "Una guía que le emitió Amsodent", Icono: Truck },
  { clave: "factura", nombre: "Factura", detalle: "Una factura o boleta de Amsodent", Icono: FileText },
  { clave: "despacho_interno", nombre: "Despacho interno", detalle: "Reparto propio de Amsodent", Icono: ClipboardCheck },
  { clave: "sin_documento", nombre: "Sin documento", detalle: "Otro proveedor, muestras, ajustes", Icono: PackagePlus },
];
const nombreTipoRecepcion = (clave) => TIPOS_RECEPCION.find((t) => t.clave === clave)?.nombre || "Documento";
const RECEPCIONES_POR_PAGINA = 10;
const soloDigitos = (v) => String(v ?? "").replace(/[^\d]/g, "");
const aNumero = (v) => Number(String(v ?? "").replace(",", ".")) || 0;
let secuenciaLineaRecepcion = 0;
const nuevaLineaManual = () => ({ key: `m${++secuenciaLineaRecepcion}`, origen: "manual", producto_id: "", nombre: "", sku: "", formato: "", cantidad: "", costo: "" });

function PanelRecepcion({ sucursalId, sucursales = [], onCambiarSucursal, setToast, onCambio }) {
  const [datos, setDatos] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState("");
  const [abierta, setAbierta] = useState(null);
  const [pagina, setPagina] = useState(1);
  const [nueva, setNueva] = useState(false);

  const cargar = useCallback(async () => {
    if (!sucursalId) return;
    setCargando(true);
    setError("");
    try {
      setDatos(await apiRequest(`/stock-clientes/recepciones?sucursal_id=${sucursalId}`));
    } catch (e) {
      setError(e?.message || "No se pudieron cargar las recepciones.");
    } finally {
      setCargando(false);
    }
  }, [sucursalId]);
  useEffect(() => { cargar(); }, [cargar]);
  useEffect(() => { setPagina(1); setAbierta(null); }, [sucursalId]);

  const recepciones = datos?.recepciones || [];
  const paginas = Math.max(1, Math.ceil(recepciones.length / RECEPCIONES_POR_PAGINA));
  const paginaActual = Math.min(pagina, paginas);
  const visibles = recepciones.slice((paginaActual - 1) * RECEPCIONES_POR_PAGINA, paginaActual * RECEPCIONES_POR_PAGINA);

  return (
    <div style={styles.declCard} className="panel-recepcion">
      <div style={styles.declCardHeader}>
        <div>
          <div style={styles.declTitulo}>Recepción</div>
          <div style={styles.declSub}>
            Registre la mercadería que llega: elija la guía, la factura o el despacho interno de Amsodent (sus productos se cargan solos) o
            ingrésela sin documento. Cada producto recibido entra al Inventario como un lote con su costo y sube el stock.
          </div>
        </div>
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <button onClick={() => setNueva(true)} disabled={datos?.listo === false || !sucursalId} style={{ ...styles.btnPrimarioChico, opacity: datos?.listo === false ? 0.55 : 1 }} className="btn-hover btn-nueva-recepcion">
            <PackagePlus size={15} /> Nueva recepción
          </button>
        </div>
      </div>

      {sucursales.length > 1 && (
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", padding: "0 0 14px", borderBottom: "1px solid #eef2f7", marginBottom: 14 }}>
          <span style={{ fontSize: 13, fontWeight: 600, color: "#334155" }}>Sucursal:</span>
          <DropdownSelect
            value={sucursalId ?? ""}
            onChange={onCambiarSucursal}
            minWidth={240}
            style={{ width: 260, flex: "0 1 260px", minWidth: 180, maxWidth: "100%", height: 38, fontSize: 13.5, borderRadius: 8 }}
            options={sucursales.map((s) => ({ value: s.id, label: s.nombre, detalle: s.direccion || undefined }))}
          />
        </div>
      )}

      {datos?.listo === false ? (
        <div style={{ padding: 16, color: "#92400e", background: "#fffbeb", border: "1px solid #fde68a", borderRadius: 10, fontSize: 13 }}>{datos.mensaje}</div>
      ) : cargando && !datos ? (
        <div style={{ padding: 24, color: "#64748b", fontSize: 13 }}>Cargando recepciones…</div>
      ) : error ? (
        <div style={{ padding: 24, color: "#b91c1c", fontSize: 13 }}>{error}</div>
      ) : !recepciones.length ? (
        <div style={{ padding: 24, color: "#64748b", fontSize: 13 }}>
          Todavía no hay recepciones registradas en esta sucursal. Use «Nueva recepción» cuando llegue mercadería.
        </div>
      ) : (
        <>
          <div style={{ overflowX: "auto" }}>
            <table className="tabla-recepciones-portal" style={{ width: "100%", borderCollapse: "collapse", fontSize: 13, minWidth: 620 }}>
              <thead>
                <tr style={{ background: "#f8fafc" }}>
                  <th style={{ ...thPortal, width: 26 }} aria-label="Detalle" />
                  <th style={thPortal}>Fecha</th>
                  <th style={thPortal}>Documento</th>
                  <th style={{ ...thPortal, textAlign: "right" }}>Productos</th>
                  <th style={{ ...thPortal, textAlign: "right" }}>Unidades</th>
                  <th style={{ ...thPortal, textAlign: "right" }}>Valor (a costo)</th>
                  <th style={thPortal}>Registró</th>
                </tr>
              </thead>
              <tbody>
                {visibles.map((r) => {
                  const ab = abierta === r.id;
                  return (
                    <Fragment key={r.id}>
                      <tr style={{ borderTop: "1px solid #f1f5f9", cursor: "pointer" }} onClick={() => setAbierta(ab ? null : r.id)} title={ab ? "Ocultar el detalle" : "Ver los productos recibidos"}>
                        <td style={tdPortal}>{ab ? <ChevronDown size={15} /> : <ChevronRight size={15} />}</td>
                        <td style={{ ...tdPortal, whiteSpace: "nowrap" }}>
                          <div style={{ fontWeight: 700, color: "#0f172a" }}>{fmtFechaCL(r.fecha)}</div>
                          <div style={{ fontSize: 11.5, color: "#94a3b8" }}>N° {r.id}</div>
                        </td>
                        <td style={{ ...tdPortal, minWidth: 150 }}>
                          <div style={{ fontWeight: 600, color: "#0f172a", overflowWrap: "anywhere" }}>{r.documento}</div>
                          {r.nota && <div style={{ fontSize: 11.5, color: "#64748b", overflowWrap: "anywhere" }}>{r.nota}</div>}
                        </td>
                        <td style={{ ...tdPortal, textAlign: "right" }}>{r.total_lineas}</td>
                        <td style={{ ...tdPortal, textAlign: "right", fontWeight: 700, whiteSpace: "nowrap" }}>{fmtCant(r.total_unidades)}</td>
                        <td style={{ ...tdPortal, textAlign: "right", whiteSpace: "nowrap" }}>{fmtPesos(r.total_valor)}</td>
                        <td style={{ ...tdPortal, fontSize: 12, color: "#64748b", overflowWrap: "anywhere" }}>{r.usuario || "—"}</td>
                      </tr>
                      {ab && (
                        <tr className="detalle-recepcion">
                          <td colSpan={7} style={{ background: "#f8fafc", padding: "10px 14px" }}>
                            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5, background: "#fff", borderRadius: 8 }}>
                              <thead>
                                <tr>
                                  <th style={thPortal}>Producto</th>
                                  <th style={{ ...thPortal, textAlign: "right" }}>Cantidad</th>
                                  <th style={{ ...thPortal, textAlign: "right" }}>Costo unit.</th>
                                  <th style={{ ...thPortal, textAlign: "right" }}>Subtotal</th>
                                </tr>
                              </thead>
                              <tbody>
                                {r.lineas.map((l) => (
                                  <tr key={l.id} style={{ borderTop: "1px solid #f1f5f9" }}>
                                    <td style={tdPortal}>
                                      <span style={{ fontWeight: 600, color: "#0f172a", overflowWrap: "anywhere" }}>{l.nombre}</span>
                                      {l.sku && <span style={{ color: "#94a3b8" }}> · {l.sku}</span>}
                                      {l.producto_creado && <span style={{ marginLeft: 6, fontSize: 10.5, fontWeight: 700, color: "#0369a1", background: "#e0f2fe", borderRadius: 999, padding: "1px 7px" }}>nuevo en inventario</span>}
                                    </td>
                                    <td style={{ ...tdPortal, textAlign: "right", fontWeight: 700 }}>+{fmtCant(l.cantidad)}</td>
                                    <td style={{ ...tdPortal, textAlign: "right" }}>{fmtPesos(l.costo_unitario)}</td>
                                    <td style={{ ...tdPortal, textAlign: "right" }}>{fmtPesos(l.cantidad * l.costo_unitario)}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
          {recepciones.length > RECEPCIONES_POR_PAGINA && (
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap", marginTop: 10, fontSize: 12.5, color: "#64748b" }}>
              <span>{(paginaActual - 1) * RECEPCIONES_POR_PAGINA + 1}–{Math.min(paginaActual * RECEPCIONES_POR_PAGINA, recepciones.length)} de {recepciones.length} recepciones</span>
              <span style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
                <button type="button" style={styles.btnSecundarioChico} disabled={paginaActual <= 1} onClick={() => { setPagina(paginaActual - 1); setAbierta(null); }}>Anterior</button>
                <span>Página {paginaActual} de {paginas}</span>
                <button type="button" style={styles.btnSecundarioChico} disabled={paginaActual >= paginas} onClick={() => { setPagina(paginaActual + 1); setAbierta(null); }}>Siguiente</button>
              </span>
            </div>
          )}
        </>
      )}

      {nueva && (
        <ModalNuevaRecepcion
          sucursalId={sucursalId}
          onCerrar={() => setNueva(false)}
          onRegistrada={(r) => {
            setNueva(false);
            const conError = (r?.errores || []).length;
            setToast({
              type: conError ? "warning" : "success",
              titulo: `Recepción N° ${r?.id} registrada`,
              mensaje: `${r?.lineas} producto${r?.lineas === 1 ? "" : "s"} y ${fmtCant(r?.unidades)} unidades entraron al Inventario${r?.creados ? ` (${r.creados} producto${r.creados === 1 ? " nuevo" : "s nuevos"})` : ""}.${conError ? ` ${conError} línea${conError === 1 ? "" : "s"} no se pudo ingresar: ${r.errores.slice(0, 2).map((e) => e.nombre || `línea ${e.linea}`).join(", ")}.` : ""}`,
            });
            cargar();
            onCambio?.();
          }}
          setToast={setToast}
        />
      )}
    </div>
  );
}

function ModalNuevaRecepcion({ sucursalId, onCerrar, onRegistrada, setToast }) {
  const [tipo, setTipo] = useState("");
  const [documentos, setDocumentos] = useState(null); // del tipo elegido
  const [docId, setDocId] = useState(""); // id del documento | "otro"
  const [numeroLibre, setNumeroLibre] = useState("");
  const [fuente, setFuente] = useState("");
  const [lineas, setLineas] = useState([]);
  const [cargandoLineas, setCargandoLineas] = useState(false);
  const [propios, setPropios] = useState([]); // productos del inventario del cliente
  const [fecha, setFecha] = useState(hoyChile());
  const [nota, setNota] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");

  // Inventario del cliente: para elegir el producto en las líneas a mano.
  useEffect(() => {
    apiRequest(`/stock-clientes/inventario?sucursal_id=${sucursalId}`)
      .then((r) => setPropios(Array.isArray(r?.productos) ? r.productos : []))
      .catch(() => setPropios([]));
  }, [sucursalId]);

  function elegirTipo(clave) {
    setTipo(clave);
    setDocId("");
    setNumeroLibre("");
    setFuente("");
    setError("");
    setDocumentos(null);
    if (clave === "sin_documento") { setLineas([nuevaLineaManual()]); return; }
    setLineas([]);
    apiRequest(`/stock-clientes/recepciones/documentos?tipo=${clave}`)
      .then((r) => setDocumentos(Array.isArray(r?.documentos) ? r.documentos : []))
      .catch((e) => { setDocumentos([]); setError(e?.message || "No se pudieron cargar los documentos."); });
  }

  async function elegirDocumento(valor) {
    setDocId(valor);
    setError("");
    setFuente("");
    if (!valor) { setLineas([]); return; }
    if (valor === "otro") { setLineas([nuevaLineaManual()]); return; }
    setCargandoLineas(true);
    try {
      const r = await apiRequest(`/stock-clientes/recepciones/documentos/${valor}/lineas?sucursal_id=${sucursalId}`);
      setFuente(r?.fuente || "");
      setLineas((r?.lineas || []).map((l) => ({
        key: `d${++secuenciaLineaRecepcion}`,
        origen: "documento",
        sku: l.sku || "",
        nombre: l.nombre || "",
        formato: l.formato || "",
        cantidad: String(l.cantidad ?? ""),
        cantidadDoc: Number(l.cantidad) || 0,
        costo: String(Math.round(Number(l.costo_unitario) || 0)),
        producto_id: l.producto_id || "",
        producto_nombre: l.producto_nombre || "",
      })));
    } catch (e) {
      setLineas([]);
      setError(e?.message || "No se pudieron cargar los productos del documento.");
    } finally {
      setCargandoLineas(false);
    }
  }

  const cambiar = (key, cambio) => setLineas((prev) => prev.map((l) => (l.key === key ? { ...l, ...cambio } : l)));
  const quitar = (key) => setLineas((prev) => prev.filter((l) => l.key !== key));

  const activas = lineas.filter((l) => aNumero(l.cantidad) > 0);
  const unidades = activas.reduce((a, l) => a + aNumero(l.cantidad), 0);
  const valor = activas.reduce((a, l) => a + aNumero(l.cantidad) * (Number(soloDigitos(l.costo)) || 0), 0);
  const docElegido = (documentos || []).find((d) => String(d.id) === String(docId)) || null;
  const necesitaDocumento = tipo && tipo !== "sin_documento";
  const documentoListo = !necesitaDocumento || (docId === "otro" ? numeroLibre.trim().length > 0 : !!docElegido);
  const lineaIncompleta = activas.find((l) => soloDigitos(l.costo) === "" || (l.origen === "manual" && !l.producto_id) || (l.origen === "manual" && l.producto_id === "__nuevo" && !l.nombre.trim()));
  const puedeGuardar = !!tipo && documentoListo && activas.length > 0 && !lineaIncompleta && !guardando;

  async function guardar() {
    if (!puedeGuardar) return;
    setGuardando(true);
    setError("");
    try {
      const r = await apiRequest("/stock-clientes/recepciones", {
        method: "POST",
        body: JSON.stringify({
          tipo_documento: tipo,
          documento_id: docElegido ? docElegido.id : null,
          documento_numero: docId === "otro" ? numeroLibre.trim() : docElegido?.numero || "",
          sucursal_id: sucursalId,
          fecha,
          nota: nota.trim(),
          lineas: activas.map((l) => {
            const base = { cantidad: aNumero(l.cantidad), costo_unitario: Number(soloDigitos(l.costo)) || 0, sku: l.sku, nombre: l.nombre };
            if (l.origen === "manual") {
              return l.producto_id === "__nuevo"
                ? { ...base, nuevo: { nombre: l.nombre.trim(), sku: l.sku.trim(), unidad: l.formato.trim() } }
                : { ...base, producto_id: Number(l.producto_id) };
            }
            return l.producto_id ? { ...base, producto_id: Number(l.producto_id) } : { ...base, nuevo: { nombre: l.nombre, sku: l.sku, unidad: l.formato } };
          }),
        }),
      });
      onRegistrada(r);
    } catch (e) {
      setError(e?.message || "No se pudo registrar la recepción.");
      setToast?.({ type: "error", titulo: "No se pudo registrar", mensaje: e?.message || "Intente nuevamente." });
      setGuardando(false);
    }
  }

  const opcionesPropios = [
    ...propios.map((p) => ({ value: p.id, label: p.nombre, detalle: [p.sku, `stock ${fmtCant(p.stock_actual)}`].filter(Boolean).join(" · ") })),
    { value: "__nuevo", label: "Producto nuevo…", detalle: "Se crea en su inventario con esta recepción" },
  ];
  const celda = { ...tdPortal, padding: "8px 8px" };
  const inputChico = { ...styles.input, height: 34, padding: "0 8px", fontSize: 13, marginTop: 0, textAlign: "right" };

  return createPortal(
    <div
      onMouseDown={(e) => { if (e.target === e.currentTarget && !guardando) onCerrar(); }}
      style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,.55)", backdropFilter: "blur(4px)", zIndex: 13000, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}
    >
      <div className="modal-nueva-recepcion" role="dialog" aria-modal="true" aria-label="Nueva recepción" style={{ width: 820, maxWidth: "100%", maxHeight: "92vh", background: "#fff", borderRadius: 16, boxShadow: "0 24px 60px -12px rgba(15,23,42,.30)", display: "flex", flexDirection: "column", overflow: "hidden" }}>
        <div style={{ padding: "16px 22px 10px", display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
          <div>
            <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800, color: "#0f172a", display: "flex", alignItems: "center", gap: 8 }}>
              <PackagePlus size={18} style={{ color: TEAL }} /> Nueva recepción
            </h3>
            <div style={{ fontSize: 13, color: "#64748b", marginTop: 2 }}>¿Con qué documento llegó la mercadería?</div>
          </div>
          <button type="button" onClick={onCerrar} disabled={guardando} aria-label="Cerrar" style={{ background: "none", border: "none", cursor: "pointer", color: "#94a3b8", padding: 4 }}><X size={18} /></button>
        </div>

        <div style={{ padding: "0 22px 14px", overflowY: "auto" }}>
          {/* 1. Tipo de documento */}
          <div className="tipos-recepcion" role="radiogroup" aria-label="Documento de la recepción" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 8, marginBottom: 14 }}>
            {TIPOS_RECEPCION.map((t) => {
              const activo = tipo === t.clave;
              return (
                <button
                  key={t.clave}
                  type="button"
                  role="radio"
                  aria-checked={activo}
                  onClick={() => elegirTipo(t.clave)}
                  disabled={guardando}
                  style={{ textAlign: "left", border: `1.5px solid ${activo ? TEAL : "#e2e8f0"}`, background: activo ? "#f0fdfa" : "#fff", borderRadius: 12, padding: "10px 12px", cursor: "pointer", display: "flex", gap: 10, alignItems: "flex-start" }}
                >
                  <t.Icono size={18} style={{ color: activo ? TEAL : "#94a3b8", flexShrink: 0, marginTop: 1 }} />
                  <span style={{ minWidth: 0 }}>
                    <span style={{ display: "block", fontSize: 13.5, fontWeight: 700, color: "#0f172a" }}>{t.nombre}</span>
                    <span style={{ display: "block", fontSize: 11.5, color: "#64748b", lineHeight: 1.35 }}>{t.detalle}</span>
                  </span>
                </button>
              );
            })}
          </div>

          {/* 2. El documento */}
          {necesitaDocumento && (
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end", marginBottom: 12 }}>
              <label style={{ ...styles.label, flex: "2 1 320px", minWidth: 0, marginBottom: 0 }}>
                {nombreTipoRecepcion(tipo)}
                {documentos === null ? (
                  <div style={{ ...styles.input, display: "flex", alignItems: "center", color: "#94a3b8" }}>Cargando documentos…</div>
                ) : (
                  <DropdownSelect
                    value={docId}
                    onChange={elegirDocumento}
                    placeholder={documentos.length ? "Elija el documento…" : "No hay documentos de este tipo: escriba el número"}
                    minWidth={360}
                    disabled={guardando}
                    style={{ width: "100%", height: 40, fontSize: 13.5, borderRadius: 8, marginTop: 6 }}
                    options={[
                      ...documentos.map((d) => ({
                        value: d.id,
                        label: `N° ${d.numero || "s/n"}${d.fecha ? ` · ${fmtFechaCL(d.fecha)}` : ""}`,
                        detalle: `${d.cotizacion ? `Cotización ${d.cotizacion}` : ""}${d.recibido ? `${d.cotizacion ? " · " : ""}Ya recibido el ${fmtFechaCL(d.recibido.ultima)} (${fmtCant(d.recibido.unidades)} u.)` : ""}` || undefined,
                        color: d.recibido ? "#d97706" : undefined,
                      })),
                      { value: "otro", label: "Otro: escribir el número", detalle: "El documento no está en la lista" },
                    ]}
                  />
                )}
              </label>
              {docId === "otro" && (
                <label style={{ ...styles.label, flex: "1 1 180px", minWidth: 0, marginBottom: 0 }}>
                  N° del documento *
                  <input value={numeroLibre} onChange={(e) => setNumeroLibre(e.target.value.slice(0, 60))} placeholder="Ej: 12345" style={styles.input} />
                </label>
              )}
            </div>
          )}
          {docElegido?.recibido && (
            <div style={{ fontSize: 12.5, color: "#92400e", background: "#fffbeb", border: "1px solid #fde68a", borderRadius: 10, padding: "8px 12px", marginBottom: 12 }}>
              Este documento ya se recibió el {fmtFechaCL(docElegido.recibido.ultima)} ({fmtCant(docElegido.recibido.unidades)} unidades en {docElegido.recibido.recepciones} recepci{docElegido.recibido.recepciones === 1 ? "ón" : "ones"}). Regístrelo de nuevo solo si llegó otra parte.
            </div>
          )}

          {/* 3. Los productos */}
          {tipo && (docId || tipo === "sin_documento") && (
            cargandoLineas ? (
              <div style={{ padding: 18, color: "#64748b", fontSize: 13 }}>Cargando los productos del documento…</div>
            ) : (
              <>
                {fuente === "cotizacion" && (
                  <div style={{ fontSize: 12, color: "#64748b", marginBottom: 8 }}>
                    Los productos se tomaron de la cotización de este documento: revise las cantidades que efectivamente llegaron.
                  </div>
                )}
                {lineas.length > 0 && (
                  <div style={{ overflowX: "auto", border: "1px solid #eef2f7", borderRadius: 10 }}>
                    <table className="tabla-lineas-recepcion" style={{ width: "100%", borderCollapse: "collapse", fontSize: 13, minWidth: 560 }}>
                      <thead>
                        <tr style={{ background: "#f8fafc" }}>
                          <th style={thPortal}>Producto</th>
                          <th style={{ ...thPortal, textAlign: "right", width: 110 }}>Cantidad recibida</th>
                          <th style={{ ...thPortal, textAlign: "right", width: 120 }} title="Lo que costó cada unidad, sin IVA">Costo unit. (neto)</th>
                          <th style={{ ...thPortal, textAlign: "right", width: 100 }}>Subtotal</th>
                          <th style={{ ...thPortal, width: 34 }} aria-label="Quitar" />
                        </tr>
                      </thead>
                      <tbody>
                        {lineas.map((l) => (
                          <tr key={l.key} style={{ borderTop: "1px solid #f1f5f9", opacity: aNumero(l.cantidad) > 0 ? 1 : 0.55 }}>
                            <td style={{ ...celda, minWidth: 200 }}>
                              {l.origen === "documento" ? (
                                <>
                                  <div style={{ fontWeight: 700, color: "#0f172a", overflowWrap: "anywhere" }}>{l.nombre}</div>
                                  <div style={{ fontSize: 11.5, color: "#94a3b8" }}>
                                    {[l.sku, l.formato].filter(Boolean).join(" · ")}
                                    <span style={{ marginLeft: l.sku || l.formato ? 6 : 0, fontWeight: 700, color: l.producto_id ? "#0f766e" : "#0369a1" }}>
                                      {l.producto_id ? "Ya está en su inventario" : "Se agrega a su inventario"}
                                    </span>
                                  </div>
                                </>
                              ) : (
                                <>
                                  <DropdownSelect
                                    value={l.producto_id}
                                    onChange={(v) => cambiar(l.key, { producto_id: v })}
                                    placeholder="Elija el producto…"
                                    minWidth={300}
                                    disabled={guardando}
                                    style={{ width: "100%", height: 34, fontSize: 13, borderRadius: 8 }}
                                    options={opcionesPropios}
                                  />
                                  {l.producto_id === "__nuevo" && (
                                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 6 }}>
                                      <input value={l.nombre} onChange={(e) => cambiar(l.key, { nombre: e.target.value.slice(0, 200) })} placeholder="Nombre del producto *" style={{ ...inputChico, textAlign: "left", flex: "2 1 160px", minWidth: 0 }} />
                                      <input value={l.sku} onChange={(e) => cambiar(l.key, { sku: e.target.value.slice(0, 80) })} placeholder="SKU" style={{ ...inputChico, textAlign: "left", flex: "1 1 80px", minWidth: 0 }} />
                                      <input value={l.formato} onChange={(e) => cambiar(l.key, { formato: e.target.value.slice(0, 50) })} placeholder="Formato" style={{ ...inputChico, textAlign: "left", flex: "1 1 80px", minWidth: 0 }} />
                                    </div>
                                  )}
                                </>
                              )}
                            </td>
                            <td style={celda}>
                              <input type="number" min="0" step="any" value={l.cantidad} onChange={(e) => cambiar(l.key, { cantidad: e.target.value })} placeholder="0" aria-label="Cantidad recibida" style={inputChico} />
                              {l.origen === "documento" && aNumero(l.cantidad) !== l.cantidadDoc && (
                                <div style={{ fontSize: 10.5, color: "#b45309", textAlign: "right", marginTop: 2 }}>documento: {fmtCant(l.cantidadDoc)}</div>
                              )}
                            </td>
                            <td style={celda}>
                              <input inputMode="numeric" value={l.costo === "" ? "" : `$${Number(soloDigitos(l.costo) || 0).toLocaleString("es-CL")}`} onChange={(e) => cambiar(l.key, { costo: soloDigitos(e.target.value) })} placeholder="$0" aria-label="Costo unitario" style={inputChico} />
                            </td>
                            <td style={{ ...celda, textAlign: "right", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>{fmtPesos(aNumero(l.cantidad) * (Number(soloDigitos(l.costo)) || 0))}</td>
                            <td style={{ ...celda, textAlign: "right" }}>
                              <button type="button" onClick={() => quitar(l.key)} disabled={guardando} title="Quitar de la recepción" style={{ background: "none", border: "none", cursor: "pointer", color: "#b91c1c", padding: 4 }}><Trash2 size={14} /></button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                {!lineas.length && docElegido && (
                  <div style={{ padding: 14, color: "#64748b", fontSize: 13, background: "#f8fafc", borderRadius: 10 }}>
                    Este documento no trae productos: agréguelos a mano.
                  </div>
                )}
                <button type="button" onClick={() => setLineas((prev) => [...prev, nuevaLineaManual()])} disabled={guardando} style={{ ...styles.btnSecundarioChico, marginTop: 10, display: "inline-flex", alignItems: "center", gap: 5 }}>
                  <Plus size={14} /> Agregar producto
                </button>

                <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 14 }}>
                  <label style={{ ...styles.label, flex: "0 1 180px", minWidth: 150, marginBottom: 0 }}>
                    Fecha de recepción
                    <CampoFecha type="date" value={fecha} max={hoyChile()} onChange={(e) => setFecha(e.target.value)} style={styles.input} />
                  </label>
                  <label style={{ ...styles.label, flex: "1 1 260px", minWidth: 0, marginBottom: 0 }}>
                    Nota <span style={{ fontWeight: 400, opacity: 0.7, textTransform: "none" }}>(opcional)</span>
                    <input value={nota} onChange={(e) => setNota(e.target.value.slice(0, 300))} placeholder="Quién recibió, estado de los bultos…" style={styles.input} />
                  </label>
                </div>
              </>
            )
          )}
          {error && <div style={{ color: "#b91c1c", fontSize: 12.5, marginTop: 10 }}>{error}</div>}
        </div>

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap", padding: "12px 22px", borderTop: "1px solid #eef2f7", background: "#f8fafc" }}>
          <span style={{ fontSize: 12.5, color: "#475569" }}>
            {activas.length
              ? <><strong style={{ color: "#0f172a" }}>{activas.length}</strong> producto{activas.length === 1 ? "" : "s"} · <strong style={{ color: "#0f172a" }}>{fmtCant(unidades)}</strong> unidades · <strong style={{ color: "#0f172a" }}>{fmtPesos(valor)}</strong></>
              : tipo ? "Indique la cantidad recibida de al menos un producto." : "Elija el tipo de documento para comenzar."}
            {lineaIncompleta && <span style={{ color: "#b45309" }}> Falta el producto o el costo en una línea.</span>}
          </span>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <button type="button" onClick={onCerrar} disabled={guardando} style={styles.btnSecundarioChico}>Cancelar</button>
            <button type="button" className="btn-registrar-recepcion" onClick={guardar} disabled={!puedeGuardar} style={{ ...styles.btnPrimarioChico, opacity: puedeGuardar ? 1 : 0.55, cursor: puedeGuardar ? "pointer" : "not-allowed" }}>
              <Save size={14} /> {guardando ? "Registrando…" : "Registrar recepción"}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

// Encabezados de la planilla de Inventario → campo. Se normalizan (minúsculas, sin tildes).
const INVENTARIO_ALIASES = {
  sku: "sku", codigo: "sku", code: "sku",
  producto: "nombre", nombre: "nombre", "nombre del producto": "nombre", descripcion: "nombre",
  marca: "marca",
  unidad: "unidad", formato: "unidad", "unidad de medida": "unidad", um: "unidad",
  cantidad: "cantidad", ingreso: "cantidad", stock: "cantidad", "stock actual": "cantidad", stock_actual: "cantidad",
  costo: "costo", "costo unitario": "costo", costo_unitario: "costo", precio: "costo", "precio unitario": "costo", precio_unitario: "costo", valor: "costo",
};

function ModalCargaInventario({ onCerrar, onCargar, setToast }) {
  const [archivo, setArchivo] = useState(null);
  const [filas, setFilas] = useState([]);
  const [parsing, setParsing] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [resultado, setResultado] = useState(null);

  async function manejarArchivo(file) {
    if (!file) return;
    setArchivo(file);
    setParsing(true);
    setFilas([]);
    setResultado(null);
    try {
      const XLSX = await import("xlsx");
      const wb = XLSX.read(await file.arrayBuffer(), { type: "array" });
      const raw = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: "", raw: false });
      const leidas = raw.map((row) => {
        const f = { sku: "", nombre: "", marca: "", unidad: "", cantidad: "", costo: "" };
        for (const [k, v] of Object.entries(row)) {
          const c = INVENTARIO_ALIASES[normalizarEncabezado(k)];
          if (!c) continue;
          f[c] = c === "cantidad" || c === "costo" ? parsearNumeroCarga(v) : typeof v === "string" ? v.trim() : v ?? "";
        }
        return f;
      }).filter((f) => String(f.nombre || "").trim() && Number(f.cantidad) > 0);
      setFilas(leidas);
      if (!leidas.length) setToast({ type: "warning", mensaje: "No se encontraron filas con producto y cantidad mayor que 0." });
    } catch (e) {
      console.error(e);
      setToast({ type: "error", mensaje: "No se pudo leer el archivo. ¿Es un .xlsx, .xls o .csv válido?" });
    } finally {
      setParsing(false);
    }
  }

  async function descargarPlantilla() {
    try {
      const XLSX = await import("xlsx");
      const ws = XLSX.utils.json_to_sheet([{ sku: "EJ-001", producto: "Resina compuesta A2", marca: "3M", unidad: "caja", cantidad: 12, costo: 18900 }], { header: ["sku", "producto", "marca", "unidad", "cantidad", "costo"] });
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "Inventario");
      XLSX.writeFile(wb, "plantilla_inventario.xlsx");
    } catch {
      setToast({ type: "error", mensaje: "No se pudo generar la plantilla." });
    }
  }

  async function enviar() {
    setEnviando(true);
    try {
      setResultado(await onCargar(filas));
    } catch (e) {
      setToast({ type: "error", titulo: "No se pudo cargar", mensaje: e?.message || "Intente nuevamente." });
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div style={modalStyles.overlay} onClick={() => { if (!enviando) onCerrar(); }}>
      <div className="modal-carga-inventario" style={{ ...modalStyles.card, maxWidth: 600 }} onClick={(e) => e.stopPropagation()}>
        <div style={modalStyles.header}>
          <div style={modalStyles.headerIcono}><Upload size={20} /></div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={modalStyles.eyebrow}>Inventario</div>
            <div style={modalStyles.titulo}>Carga masiva de ingresos</div>
            <div style={modalStyles.sub}>Cada fila es un ingreso con su costo. Si el producto no existe en esta sucursal, se crea.</div>
          </div>
          <button onClick={onCerrar} style={modalStyles.btnCerrar} title="Cerrar" disabled={enviando}><X size={18} /></button>
        </div>
        <div style={modalStyles.body}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 12 }}>
            <span style={{ fontSize: 12.5, color: "#64748b" }}>Columnas: SKU, producto, marca, unidad, cantidad, costo.</span>
            <button type="button" onClick={descargarPlantilla} style={cargaStyles.btnPlantilla}><Download size={14} /> Descargar plantilla</button>
          </div>
          <label style={cargaStyles.dropzone}>
            <input type="file" accept=".xlsx,.xls,.csv" onChange={(e) => manejarArchivo(e.target.files?.[0])} style={{ display: "none" }} />
            <FileSpreadsheet size={26} style={{ color: TEAL }} />
            <span style={{ fontWeight: 600, color: "#0f172a", fontSize: 13.5 }}>{archivo ? archivo.name : "Haga clic para elegir un archivo"}</span>
            <span style={{ fontSize: 11.5, color: "#94a3b8" }}>.xlsx, .xls o .csv</span>
          </label>
          {parsing && <div style={{ marginTop: 14, fontSize: 13, color: "#64748b", textAlign: "center" }}>Leyendo archivo…</div>}
          {filas.length > 0 && !resultado && (
            <div style={{ marginTop: 14, overflowX: "auto" }}>
              <div style={{ fontSize: 12.5, color: "#334155", marginBottom: 6 }}>{filas.length} ingreso{filas.length === 1 ? "" : "s"} leído{filas.length === 1 ? "" : "s"}{filas.length > 8 ? " (se muestran los primeros 8)" : ""}.</div>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
                <thead><tr style={{ background: "#f8fafc" }}><th style={thPortal}>Producto</th><th style={{ ...thPortal, textAlign: "right" }}>Cantidad</th><th style={{ ...thPortal, textAlign: "right" }}>Costo</th></tr></thead>
                <tbody>
                  {filas.slice(0, 8).map((f, i) => (
                    <tr key={i} style={{ borderTop: "1px solid #f1f5f9" }}>
                      <td style={tdPortal}>{f.nombre}{f.sku ? <span style={{ color: "#94a3b8" }}> · {f.sku}</span> : null}</td>
                      <td style={{ ...tdPortal, textAlign: "right" }}>{fmtCant(f.cantidad)}</td>
                      <td style={{ ...tdPortal, textAlign: "right" }}>{f.costo === "" ? "$0" : fmtPesos(f.costo)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {resultado && (
            <div style={{ marginTop: 14, fontSize: 13, color: "#0f172a" }}>
              <strong>{resultado.ingresados}</strong> ingreso{resultado.ingresados === 1 ? "" : "s"} registrado{resultado.ingresados === 1 ? "" : "s"} ({resultado.creados} producto{resultado.creados === 1 ? "" : "s"} nuevo{resultado.creados === 1 ? "" : "s"}).
              {(resultado.errores || []).length > 0 && (
                <ul style={{ margin: "8px 0 0", paddingLeft: 18, color: "#b91c1c", fontSize: 12.5 }}>
                  {resultado.errores.slice(0, 10).map((e) => <li key={e.fila}>Fila {e.fila} ({e.nombre || "sin nombre"}): {e.error}</li>)}
                </ul>
              )}
            </div>
          )}
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 16, flexWrap: "wrap" }}>
            <button type="button" onClick={onCerrar} disabled={enviando} style={styles.btnSecundarioChico}>{resultado ? "Cerrar" : "Cancelar"}</button>
            {!resultado && (
              <button type="button" onClick={enviar} disabled={!filas.length || enviando} style={{ ...styles.btnPrimarioChico, opacity: filas.length && !enviando ? 1 : 0.55 }}>
                <Upload size={14} /> {enviando ? "Ingresando…" : `Ingresar ${filas.length || ""} producto${filas.length === 1 ? "" : "s"}`}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function PanelUsuariosPortal({ setToast, usuarioActual = null }) {
  // (2026-11-05) La eliminación se confirma con una ventana propia del portal
  // (antes era el diálogo nativo del navegador). No se ofrece para el usuario
  // con el que se está conectado: el servidor igual lo rechaza.
  const [porEliminar, setPorEliminar] = useState(null);
  const [eliminando, setEliminando] = useState(false);
  const esYo = (u) =>
    !!usuarioActual &&
    ((usuarioActual.id != null && Number(usuarioActual.id) === Number(u.id)) ||
      (!!usuarioActual.email && String(usuarioActual.email).toLowerCase() === String(u.email || "").toLowerCase()));
  const [usuarios, setUsuarios] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState("");
  const [modal, setModal] = useState(null); // {} nuevo | { usuario }
  const [guardando, setGuardando] = useState(false);
  /* (2026-11-17) Pedido de Ariel: «del listado de usuarios, descartar todos
     los que están desactivados». No se listan; un enlace los deja ver para
     poder reactivarlos (se editan igual que antes). */
  const [verDesactivados, setVerDesactivados] = useState(false);
  const desactivados = usuarios.filter((u) => u.activo === false).length;
  const usuariosVisibles = verDesactivados ? usuarios : usuarios.filter((u) => u.activo !== false);

  async function cargar() {
    setCargando(true);
    setError("");
    try {
      const data = await apiRequest("/stock-clientes/usuarios");
      setUsuarios(Array.isArray(data) ? data : []);
    } catch (e) {
      setError(e?.message || "No se pudieron cargar los usuarios.");
    } finally {
      setCargando(false);
    }
  }
  useEffect(() => { cargar(); }, []);

  async function guardar(form) {
    setGuardando(true);
    try {
      const res = await apiRequest("/stock-clientes/usuarios", {
        method: "POST",
        body: JSON.stringify(form),
      });
      setModal(null);
      // Con clave nueva (usuario nuevo o cambio de clave) el servidor se la
      // manda por correo a la persona (2026-10-23); si no salió, se avisa.
      const conClave = !form.id || !!form.password;
      const base = form.id ? (form.password ? "Clave actualizada." : "Usuario actualizado.") : "Usuario creado.";
      const mensaje = !conClave
        ? base
        : res?.correo_enviado
          ? `${base} Le enviamos un correo a ${res.correo_destino || form.email} con su clave temporal; deberá cambiarla al ingresar.`
          : `${base} No se pudo enviar el correo: avísele su clave, deberá cambiarla al ingresar.`;
      setToast({ type: "success", titulo: "Listo", mensaje });
      cargar();
    } catch (e) {
      setToast({ type: "error", titulo: "No se pudo guardar", mensaje: e?.message || "Intente nuevamente." });
    } finally {
      setGuardando(false);
    }
  }

  async function eliminar() {
    const u = porEliminar;
    if (!u || eliminando) return;
    setEliminando(true);
    try {
      await apiRequest(`/stock-clientes/usuarios/${u.id}`, { method: "DELETE" });
      setPorEliminar(null);
      setToast({ type: "success", titulo: "Usuario eliminado", mensaje: `${u.email} ya no puede ingresar al portal.` });
      cargar();
    } catch (e) {
      // Se cierra la ventana para que el aviso de error quede a la vista.
      setPorEliminar(null);
      setToast({ type: "error", titulo: "No se pudo eliminar", mensaje: e?.message || "Intente nuevamente." });
    } finally {
      setEliminando(false);
    }
  }

  return (
    <div style={styles.declCard}>
      <div style={styles.declCardHeader}>
        <div>
          <div style={styles.declTitulo}>Usuarios de la cuenta</div>
          <div style={styles.declSub}>
            Cada persona de su clínica puede tener su propio acceso con el mismo RUT.
            El <strong>administrador</strong> puede todo, incluidas la aprobación y el pago;
            el <strong>asistente</strong>, todo lo demás.
          </div>
        </div>
        <button type="button" onClick={() => setModal({})} style={styles.btnPrimarioChico}>
          <Plus size={15} /> Agregar usuario
        </button>
      </div>

      {cargando ? (
        <div style={{ padding: 24, color: "#64748b", fontSize: 13 }}>Cargando…</div>
      ) : error ? (
        <div style={{ padding: 24, color: "#b91c1c", fontSize: 13 }}>{error}</div>
      ) : usuarios.length === 0 ? (
        <div style={{ padding: 24, color: "#64748b", fontSize: 13 }}>
          Todavía no hay usuarios adicionales: hoy se ingresa solo con el RUT y la clave de la cuenta principal.
        </div>
      ) : (
        <div style={{ overflowX: "auto" }}>
          {desactivados > 0 && (
            <div className="aviso-usuarios-desactivados" style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", padding: "8px 14px", fontSize: 12.5, color: "#64748b", borderBottom: "1px solid #f1f5f9" }}>
              <span>
                {verDesactivados
                  ? `Mostrando también ${desactivados} usuario${desactivados === 1 ? "" : "s"} desactivado${desactivados === 1 ? "" : "s"}.`
                  : `${desactivados} usuario${desactivados === 1 ? "" : "s"} desactivado${desactivados === 1 ? "" : "s"} no se ${desactivados === 1 ? "muestra" : "muestran"}.`}
              </span>
              <button type="button" onClick={() => setVerDesactivados((v) => !v)} style={{ background: "none", border: "none", padding: 0, color: "#0e7490", fontWeight: 700, cursor: "pointer", fontSize: 12.5 }}>
                {verDesactivados ? "Ocultar desactivados" : "Ver desactivados"}
              </button>
            </div>
          )}
          {usuariosVisibles.length === 0 && (
            <div style={{ padding: 24, color: "#64748b", fontSize: 13 }}>No hay usuarios activos: hoy se ingresa solo con el RUT y la clave de la cuenta principal.</div>
          )}
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13, minWidth: 620, display: usuariosVisibles.length ? "table" : "none" }}>
            <thead>
              <tr style={{ background: "#f8fafc" }}>
                <th style={thPortal}>Correo</th>
                <th style={thPortal}>Nombre</th>
                <th style={thPortal}>Rol</th>
                <th style={thPortal}>Último ingreso</th>
                <th style={{ ...thPortal, textAlign: "right" }}>Acciones</th>
              </tr>
            </thead>
            <tbody>
              {usuariosVisibles.map((u) => (
                <tr key={u.id} style={{ borderTop: "1px solid #f1f5f9", opacity: u.activo === false ? 0.55 : 1 }}>
                  <td style={tdPortal}>
                    <span style={{ fontWeight: 700, color: "#0f172a" }}>{u.email}</span>
                    {u.password_temporal && (
                      <div style={{ fontSize: 11, color: "#b45309" }}>Clave temporal: debe cambiarla al ingresar</div>
                    )}
                    {u.activo === false && (
                      <div style={{ fontSize: 11, color: "#b91c1c" }}>Desactivado</div>
                    )}
                  </td>
                  <td style={tdPortal}>{u.nombre || "—"}</td>
                  <td style={tdPortal}>
                    <span style={{
                      fontSize: 11, fontWeight: 700, padding: "2px 9px", borderRadius: 999,
                      background: u.rol === "admin" ? "#e0f2fe" : "#f1f5f9",
                      color: u.rol === "admin" ? "#0369a1" : "#475569",
                    }}>
                      {u.rol === "admin" ? "Administrador" : "Asistente"}
                    </span>
                  </td>
                  <td style={{ ...tdPortal, fontSize: 12, color: "#64748b" }}>
                    {u.ultimo_acceso ? String(u.ultimo_acceso).slice(0, 10).split("-").reverse().join("-") : "Nunca"}
                  </td>
                  <td style={{ ...tdPortal, textAlign: "right", whiteSpace: "nowrap" }}>
                    <button type="button" onClick={() => setModal({ usuario: u })} title="Editar" style={iconBtnPortal}>
                      <UserCog size={15} />
                    </button>
                    {esYo(u) ? (
                      <span title="Es el usuario con el que está conectado: no puede eliminarse a sí mismo" style={{ ...iconBtnPortal, color: "#cbd5e1", cursor: "not-allowed", display: "inline-flex" }}>
                        <Trash2 size={15} />
                      </span>
                    ) : (
                      <button type="button" className="btn-eliminar-usuario-portal" onClick={() => setPorEliminar(u)} title="Eliminar usuario" style={{ ...iconBtnPortal, color: "#b91c1c" }}>
                        <Trash2 size={15} />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {modal && (
        <ModalUsuarioPortal
          usuario={modal.usuario || null}
          guardando={guardando}
          onCerrar={() => setModal(null)}
          onGuardar={guardar}
        />
      )}
      {porEliminar && (
        <ConfirmarPortal
          titulo="Eliminar usuario"
          mensaje={<>¿Eliminar el acceso de <strong>{porEliminar.email}</strong>{porEliminar.nombre ? ` (${porEliminar.nombre})` : ""}?</>}
          detalle="Dejará de poder ingresar al portal de inmediato. Los pedidos y movimientos que registró se conservan, y puede volver a crearlo cuando quiera."
          textoConfirmar="Eliminar usuario"
          textoOcupado="Eliminando…"
          ocupado={eliminando}
          onConfirmar={eliminar}
          onCancelar={() => setPorEliminar(null)}
        />
      )}
    </div>
  );
}

/* ── Facturas (2026-11-09) ──────────────────────────────────────────────────
   Pedido de Ariel: «una sección de facturas: todas las facturas que se emiten
   asociadas a las cotizaciones, con la condición de pago declarada e info
   relevante». El servidor (facturas-portal.service.ts) entrega las facturas y
   los documentos de su cuenta; el vencimiento, el saldo y el estado salen de
   lib/cuentasFacturas.js, la misma lógica de Seguimiento de Pagos, para que el
   cliente vea las mismas cifras que el equipo de Amsodent. */
const FACTURAS_POR_PAGINA = 10;
const ESTILO_ESTADO_FACTURA = {
  pagada: { color: "#15803d", bg: "#dcfce7" },
  anulada: { color: "#475569", bg: "#f1f5f9" },
  en_cuotas: { color: "#1d4ed8", bg: "#dbeafe" },
  pendiente: { color: "#b45309", bg: "#fef3c7" },
  vencida: { color: "#b91c1c", bg: "#fee2e2" },
  por_vencer: { color: "#b45309", bg: "#fef3c7" },
  en_plazo: { color: "#0369a1", bg: "#e0f2fe" },
  sin_fecha: { color: "#475569", bg: "#f1f5f9" },
};
// Estados que todavía tienen algo por pagar.
const FACTURA_POR_PAGAR = new Set(["en_plazo", "por_vencer", "vencida", "en_cuotas", "pendiente", "sin_fecha"]);
const FILTROS_ESTADO_FACTURA = [
  { value: "", label: "Todos los estados" },
  { value: "por_pagar", label: "Por pagar", detalle: "En plazo, por vencer, vencidas o en cuotas" },
  { value: "vencida", label: "Vencidas", color: "#b91c1c" },
  { value: "pagada", label: "Pagadas", color: "#15803d" },
  { value: "anulada", label: "Anuladas con nota de crédito" },
];
const MEDIOS_PAGO_FACTURA = {
  transferencia: "Transferencia",
  cheque: "Cheque",
  vale_vista: "Vale vista",
  efectivo: "Efectivo",
  factoring: "Factoring",
  transbank: "Tarjeta (Transbank)",
  getnet: "Tarjeta (Getnet)",
  webpay: "Webpay",
  webpay_link: "Webpay",
  credito: "Crédito",
};
const TIPOS_PAGO_FACTURA = ["comprobante_pago", "webpay", "efectivo", "devolucion"];
const brutoDeNeto = (n) => Math.round((Number(n) || 0) * 1.19);
const medioDePago = (d) =>
  d?.tipo === "devolucion" ? "Devolución"
  : MEDIOS_PAGO_FACTURA[d?.forma_pago] || (d?.tipo === "webpay" ? "Webpay" : d?.tipo === "efectivo" ? "Efectivo" : d?.forma_pago || "Transferencia");
const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

/* Filas de la sección: cada factura con su cotización, su cuenta (base, notas,
   pagos, saldo) y su estado, más los documentos que la acompañan. */
function armarFacturasCliente(datos, hoyIso) {
  const lics = datos?.cotizaciones || [];
  const docs = datos?.documentos || [];
  const pedidos = datos?.pedidos || {};
  const licMap = Object.fromEntries(lics.map((l) => [l.id, l]));
  const porTipo = (tipos) => {
    const m = {};
    for (const d of docs) if (tipos.includes(d.tipo)) (m[d.licitacion_id] = m[d.licitacion_id] || []).push(d);
    return m;
  };
  const facturas = dedupFacturas(docs.filter((d) => d.tipo === "factura" || d.tipo === "factura_boleta"));
  const montoOcMap = {};
  for (const d of docs) if (d.tipo === "orden_compra") montoOcMap[d.licitacion_id] = (montoOcMap[d.licitacion_id] || 0) + (Number(d.monto) || 0);
  // Pagos: comprobantes, webpay y efectivo; una devolución es un pago con signo contrario.
  const pagosMap = {};
  for (const d of docs) {
    if (!TIPOS_PAGO_FACTURA.includes(d.tipo)) continue;
    const fila = d.tipo === "devolucion" ? { ...d, monto: -(Number(d.monto) || 0), devolucion: true } : d;
    (pagosMap[d.licitacion_id] = pagosMap[d.licitacion_id] || []).push(fila);
  }
  const ncMap = porTipo(["nota_credito"]);
  const ndMap = porTipo(["nota_debito"]);
  const multasMap = porTipo(["multa"]);
  const guiasMap = porTipo(["guia_despacho"]);
  const ocMap = porTipo(["orden_compra"]);
  const cuentas = calcularCuentas({ facturas, licMap, montoOcMap, pagosMap, notasCreditoMap: ncMap, notasDebitoMap: ndMap, multasMap, guiasMap });

  const facturasDeLic = {};
  for (const f of facturas) (facturasDeLic[f.licitacion_id] = facturasDeLic[f.licitacion_id] || new Set()).add(f.id);

  return facturas
    .map((f) => {
      const lic = licMap[f.licitacion_id] || {};
      const cuenta = cuentas.porFactura[f.id] || CUENTA_VACIA;
      // Las facturas cargadas a mano en Trazabilidad guardan su fecha en
      // `fecha_oc` (el campo de fecha del documento), no en `fecha_factura`.
      const emision = f.fecha_factura || f.fecha_oc || null;
      const estado = estadoDeFactura({ ...f, fecha_factura: emision }, cuenta, lic, hoyIso);
      const propias = facturasDeLic[f.licitacion_id] || new Set();
      const variasFacturas = propias.size > 1;
      // Pagos de esta factura, y los de la cotización sin factura asignada (se
      // reparten de la factura más antigua a la más nueva).
      const pagos = (pagosMap[f.licitacion_id] || [])
        .filter((d) => d.deriva_de_id === f.id || d.deriva_de_id == null || !propias.has(d.deriva_de_id))
        .map((d) => ({ ...d, de_la_cotizacion: variasFacturas && d.deriva_de_id !== f.id }))
        .sort((a, b) => String(b.fecha_oc || b.created_at || "").localeCompare(String(a.fecha_oc || a.created_at || "")));
      const notas = [...(ncMap[f.licitacion_id] || []), ...(ndMap[f.licitacion_id] || [])]
        .filter((d) => d.deriva_de_id === f.id || (!variasFacturas && d.deriva_de_id == null && d.bsale_id == null));
      const guiasLic = guiasMap[f.licitacion_id] || [];
      const idsGuia = new Set([...(f.guias_ids || []), f.deriva_de_id].filter((x) => x != null).map(Number));
      const guiasPropias = guiasLic.filter((g) => idsGuia.has(Number(g.id)));
      return {
        factura: f,
        emision,
        lic,
        cuenta,
        estado,
        pagos,
        notas,
        guias: guiasPropias.length ? guiasPropias : variasFacturas ? [] : guiasLic,
        ocs: [...new Set((ocMap[f.licitacion_id] || []).map((o) => String(o.numero || "").trim()).filter(Boolean))],
        pedido: pedidos[f.licitacion_id] || null,
        multas: (multasMap[f.licitacion_id] || []).filter((d) => d.deriva_de_id === f.id),
      };
    })
    .sort((a, b) => String(b.emision || "").localeCompare(String(a.emision || "")) || b.factura.id - a.factura.id);
}

function PanelFacturas() {
  const [datos, setDatos] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState("");
  const [busqueda, setBusqueda] = useState("");
  const [filtro, setFiltro] = useState("");
  const [pagina, setPagina] = useState(1);
  const [abierta, setAbierta] = useState(null);
  const [abriendoPdf, setAbriendoPdf] = useState(null);
  const [errorPdf, setErrorPdf] = useState("");

  const cargar = useCallback(async () => {
    setCargando(true);
    setError("");
    try {
      setDatos(await apiRequest("/stock-clientes/mis-facturas"));
    } catch (e) {
      setError(e?.message || "No se pudieron cargar las facturas.");
    } finally {
      setCargando(false);
    }
  }, []);
  useEffect(() => {
    cargar();
    window.addEventListener(PORTAL_REFRESCAR, cargar);
    return () => window.removeEventListener(PORTAL_REFRESCAR, cargar);
  }, [cargar]);
  useEffect(() => { setPagina(1); setAbierta(null); }, [busqueda, filtro]);

  const hoy = hoyChile();
  const filas = useMemo(() => armarFacturasCliente(datos, hoy), [datos, hoy]);
  const resumen = useMemo(() => {
    const r = { facturado: 0, nFacturas: 0, porPagar: 0, nPorPagar: 0, vencido: 0, nVencidas: 0 };
    for (const x of filas) {
      if (x.estado.clave === "anulada") continue;
      r.facturado += x.cuenta.base;
      r.nFacturas += 1;
      if (FACTURA_POR_PAGAR.has(x.estado.clave)) { r.porPagar += x.estado.saldo; r.nPorPagar += 1; }
      if (x.estado.clave === "vencida") { r.vencido += x.estado.saldo; r.nVencidas += 1; }
    }
    return r;
  }, [filas]);

  const filtradas = useMemo(() => {
    const q = sinTildesInv(busqueda.trim());
    return filas.filter((x) => {
      if (filtro === "por_pagar" ? !FACTURA_POR_PAGAR.has(x.estado.clave) : filtro && x.estado.clave !== filtro) return false;
      if (!q) return true;
      const texto = [x.factura.numero, x.lic.id_licitacion, x.lic.id, x.pedido, ...x.ocs].map(sinTildesInv).join(" ");
      return texto.includes(q);
    });
  }, [filas, filtro, busqueda]);
  const paginas = Math.max(1, Math.ceil(filtradas.length / FACTURAS_POR_PAGINA));
  const paginaActual = Math.min(pagina, paginas);
  const visibles = filtradas.slice((paginaActual - 1) * FACTURAS_POR_PAGINA, paginaActual * FACTURAS_POR_PAGINA);

  async function abrirPdf(docId) {
    setErrorPdf("");
    setAbriendoPdf(docId);
    // La pestaña se abre ya, dentro del clic: si se abre después de la
    // respuesta, el navegador la bloquea como ventana emergente.
    const ventana = window.open("", "_blank");
    try {
      const r = await apiRequest(`/stock-clientes/mis-facturas/${docId}/pdf`);
      if (!r?.url) throw new Error("No se encontró el PDF.");
      if (ventana) {
        ventana.opener = null;
        ventana.location.href = r.url;
      } else {
        window.location.assign(r.url);
      }
    } catch (e) {
      ventana?.close();
      setErrorPdf(e?.message || "No se pudo abrir el PDF.");
    } finally {
      setAbriendoPdf(null);
    }
  }

  const botonPdf = (doc, texto = "PDF") =>
    doc?.tiene_pdf ? (
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); abrirPdf(doc.id); }}
        disabled={abriendoPdf === doc.id}
        title="Abrir el PDF en otra pestaña"
        style={{ ...styles.btnSecundarioChico, display: "inline-flex", alignItems: "center", gap: 5, whiteSpace: "nowrap", opacity: abriendoPdf === doc.id ? 0.6 : 1 }}
      >
        <FileDown size={13} /> {abriendoPdf === doc.id ? "Abriendo…" : texto}
      </button>
    ) : null;

  const textoPlazo = (lic) => {
    if (!lic?.condicion_venta) return null;
    const dias = plazoDias(lic.condicion_venta);
    return dias === 0 ? "Pago al contado" : `Plazo de ${dias} días`;
  };
  const textoVencimiento = (est) => {
    if (est.clave === "pagada" || est.clave === "anulada" || est.dias_restantes == null) return null;
    if (est.dias_restantes < 0) return `Venció hace ${plural(-est.dias_restantes, "día", "días")}`;
    if (est.dias_restantes === 0) return "Vence hoy";
    return `Vence en ${plural(est.dias_restantes, "día", "días")}`;
  };
  // «factura_boleta» no dice cuál es; si Amsodent la emitió en Bsale desde la plataforma, sí se sabe.
  const etiquetaDoc = (f) => (f.clase === "boleta" ? "Boleta" : f.clase === "factura" || f.tipo === "factura" ? "Factura" : "Factura o boleta");

  const kpiCard = (etiqueta, valor, detalle, color) => (
    <div style={{ background: "#fff", border: "1px solid #e2e8f0", borderTop: `3px solid ${color}`, borderRadius: 12, padding: "12px 14px", minWidth: 0 }}>
      <div style={{ fontSize: 10.5, fontWeight: 800, textTransform: "uppercase", letterSpacing: ".04em", color: "#94a3b8" }}>{etiqueta}</div>
      <div style={{ fontSize: "clamp(18px, 4.5vw, 22px)", fontWeight: 800, color: "#0f172a", lineHeight: 1.15, overflowWrap: "anywhere" }}>{valor}</div>
      <div style={{ fontSize: 11, color: "#64748b", marginTop: 2 }}>{detalle}</div>
    </div>
  );
  const linea = (etiqueta, valor, opciones = {}) => (
    <div style={{ display: "flex", justifyContent: "space-between", gap: 10, fontSize: 12.5, padding: "3px 0", color: opciones.color || "#334155", fontWeight: opciones.fuerte ? 800 : 400, borderTop: opciones.separado ? "1px solid #e2e8f0" : undefined, marginTop: opciones.separado ? 4 : 0, paddingTop: opciones.separado ? 6 : 3 }}>
      <span style={{ color: opciones.fuerte ? undefined : "#64748b" }}>{etiqueta}</span>
      <span style={{ textAlign: "right", overflowWrap: "anywhere" }}>{valor}</span>
    </div>
  );
  const bloque = (titulo, contenido) => (
    <div style={{ background: "#fff", border: "1px solid #eef2f7", borderRadius: 10, padding: "10px 12px", minWidth: 0 }}>
      <div style={{ fontSize: 10.5, fontWeight: 800, textTransform: "uppercase", letterSpacing: ".04em", color: "#94a3b8", marginBottom: 6 }}>{titulo}</div>
      {contenido}
    </div>
  );

  return (
    <div style={styles.declCard} className="panel-facturas">
      <style>{`
        .facturas-kpis { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
        @media (max-width: 640px) { .facturas-kpis { grid-template-columns: 1fr; } }
        .facturas-detalle { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(240px, 100%), 1fr)); gap: 12px; }
      `}</style>
      <div style={styles.declCardHeader}>
        <div>
          <div style={styles.declTitulo}>Facturas</div>
          <div style={styles.declSub}>
            Las facturas que Amsodent emitió de sus cotizaciones, con su condición de pago, vencimiento y estado de pago.
            Despliegue una factura para ver sus pagos, notas de crédito y documentos.
          </div>
        </div>
      </div>

      <div style={{ padding: "16px 22px 20px", display: "flex", flexDirection: "column", gap: 14 }}>
        {cargando && !datos ? (
          <div style={{ padding: 12, color: "#64748b", fontSize: 13 }}>Cargando facturas…</div>
        ) : error ? (
          <div style={{ padding: 12, color: "#b91c1c", fontSize: 13 }}>{error}</div>
        ) : !filas.length ? (
          <div style={{ padding: 12, color: "#64748b", fontSize: 13 }}>
            Todavía no hay facturas emitidas a su nombre. Aparecerán aquí apenas Amsodent facture una de sus cotizaciones.
          </div>
        ) : (
          <>
            <div className="facturas-kpis">
              {kpiCard("Facturado", fmtPesos(resumen.facturado), plural(resumen.nFacturas, "factura", "facturas"), TEAL)}
              {kpiCard("Por pagar", fmtPesos(resumen.porPagar), resumen.nPorPagar ? plural(resumen.nPorPagar, "factura pendiente", "facturas pendientes") : "Todo al día", "#b45309")}
              {kpiCard("Vencido", fmtPesos(resumen.vencido), resumen.nVencidas ? plural(resumen.nVencidas, "factura vencida", "facturas vencidas") : "Nada vencido", "#b91c1c")}
            </div>

            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
              <div style={{ position: "relative", flex: "1 1 260px", minWidth: 0 }}>
                <Search size={14} style={{ position: "absolute", left: 11, top: "50%", transform: "translateY(-50%)", color: "#94a3b8" }} />
                <input
                  value={busqueda}
                  onChange={(e) => setBusqueda(e.target.value)}
                  placeholder="Buscar por N° de factura, cotización, orden de compra o pedido"
                  style={{ ...styles.input, marginTop: 0, height: 38, padding: "0 12px 0 32px", fontSize: 13 }}
                />
              </div>
              <DropdownSelect
                value={filtro}
                onChange={setFiltro}
                options={FILTROS_ESTADO_FACTURA}
                minWidth={230}
                className=""
                style={{ ...styles.input, marginTop: 0, width: 230, flex: "0 1 230px", minWidth: 170, maxWidth: "100%", height: 38, padding: "0 12px", fontSize: 13 }}
              />
            </div>
            {errorPdf && <div style={{ fontSize: 12.5, color: "#b91c1c" }}>{errorPdf}</div>}

            {!filtradas.length ? (
              <div style={{ padding: 12, color: "#64748b", fontSize: 13 }}>Ninguna factura coincide con la búsqueda.</div>
            ) : (
              <>
                {/* containerType: el detalle mide 100cqw = lo visible de esta caja. */}
                <div style={{ overflowX: "auto", containerType: "inline-size" }}>
                  <table className="tabla-facturas-portal" style={{ width: "100%", borderCollapse: "collapse", fontSize: 13, minWidth: 760 }}>
                    <thead>
                      <tr style={{ background: "#f8fafc" }}>
                        <th style={{ ...thPortal, width: 26 }} aria-label="Detalle" />
                        <th style={thPortal}>Factura</th>
                        <th style={thPortal}>Cotización</th>
                        <th style={thPortal}>Condición de pago</th>
                        <th style={{ ...thPortal, textAlign: "right" }}>Total</th>
                        <th style={{ ...thPortal, textAlign: "right" }}>Saldo</th>
                        <th style={thPortal}>Estado</th>
                        <th style={{ ...thPortal, width: 80 }} aria-label="PDF" />
                      </tr>
                    </thead>
                    <tbody>
                      {visibles.map((x) => {
                        const f = x.factura;
                        const ab = abierta === f.id;
                        const est = x.estado;
                        const tono = ESTILO_ESTADO_FACTURA[est.clave] || ESTILO_ESTADO_FACTURA.sin_fecha;
                        const venceTxt = textoVencimiento(est);
                        const ncTotal = x.cuenta.nc;
                        return (
                          <Fragment key={f.id}>
                            <tr style={{ borderTop: "1px solid #f1f5f9", cursor: "pointer" }} onClick={() => setAbierta(ab ? null : f.id)} title={ab ? "Ocultar el detalle" : "Ver el detalle de la factura"}>
                              <td style={tdPortal}>{ab ? <ChevronDown size={15} /> : <ChevronRight size={15} />}</td>
                              <td style={{ ...tdPortal, whiteSpace: "nowrap" }}>
                                <div style={{ fontWeight: 800, color: "#0f172a" }}>N° {f.numero || "s/n"}</div>
                                <div style={{ fontSize: 11.5, color: "#94a3b8" }}>{etiquetaDoc(f)} · {x.emision ? fmtFechaCL(x.emision) : "sin fecha"}</div>
                              </td>
                              <td style={{ ...tdPortal, minWidth: 130 }}>
                                <div style={{ fontWeight: 600, color: "#0f172a", overflowWrap: "anywhere" }}>{x.lic.id_licitacion || `#${f.licitacion_id}`}</div>
                                {(x.pedido || x.ocs.length > 0) && (
                                  <div style={{ fontSize: 11.5, color: "#64748b", overflowWrap: "anywhere" }}>
                                    {[x.pedido ? `Pedido N° ${x.pedido}` : null, x.ocs.length ? `OC ${x.ocs.join(", ")}` : null].filter(Boolean).join(" · ")}
                                  </div>
                                )}
                              </td>
                              <td style={{ ...tdPortal, minWidth: 130 }}>
                                <div style={{ fontWeight: 600, color: "#0f172a" }}>{x.lic.condicion_venta || "No informada"}</div>
                                <div style={{ fontSize: 11.5, color: "#64748b" }}>{est.vencimiento ? `Vence ${fmtFechaCL(est.vencimiento)}` : "Sin vencimiento"}</div>
                              </td>
                              <td style={{ ...tdPortal, textAlign: "right", whiteSpace: "nowrap" }}>
                                <div style={{ fontWeight: 700, color: "#0f172a" }}>{fmtPesos(x.cuenta.base)}</div>
                                {ncTotal > 0 && <div style={{ fontSize: 11.5, color: "#64748b" }}>NC −{fmtPesos(ncTotal)}</div>}
                              </td>
                              <td style={{ ...tdPortal, textAlign: "right", whiteSpace: "nowrap", fontWeight: 700, color: est.saldo > 0 ? (est.clave === "vencida" ? "#b91c1c" : "#0f172a") : "#94a3b8" }}>
                                {est.saldo > 0 ? fmtPesos(est.saldo) : "—"}
                              </td>
                              <td style={tdPortal}>
                                <span style={{ display: "inline-block", fontSize: 11, fontWeight: 800, padding: "3px 9px", borderRadius: 999, background: tono.bg, color: tono.color, whiteSpace: "nowrap" }}>{est.etiqueta}</span>
                                {venceTxt && <div style={{ fontSize: 11, color: est.clave === "vencida" ? "#b91c1c" : "#64748b", marginTop: 3, whiteSpace: "nowrap" }}>{venceTxt}</div>}
                              </td>
                              <td style={{ ...tdPortal, textAlign: "right" }}>{botonPdf(f)}</td>
                            </tr>
                            {ab && (
                              <tr className="detalle-factura">
                                <td colSpan={8} style={{ background: "#f8fafc", padding: 0 }}>
                                  {/* En pantallas angostas la tabla se desplaza de lado: el detalle
                                      queda fijo a la izquierda y del ancho visible, para leerse entero. */}
                                  <div className="facturas-detalle" style={{ position: "sticky", left: 0, width: "100cqw", boxSizing: "border-box", padding: "12px 14px" }}>
                                    {bloque("Montos", (
                                      <>
                                        {Number(f.monto) > 0 && linea("Neto", fmtPesos(f.monto))}
                                        {Number(f.monto) > 0 && linea("IVA (19 %)", fmtPesos(brutoDeNeto(f.monto) - Math.round(Number(f.monto))))}
                                        {linea("Total", fmtPesos(x.cuenta.base), { fuerte: true })}
                                        {x.cuenta.nc > 0 && linea("Notas de crédito", `−${fmtPesos(x.cuenta.nc)}`)}
                                        {x.cuenta.nd > 0 && linea("Notas de débito", `+${fmtPesos(x.cuenta.nd)}`)}
                                        {x.cuenta.multas > 0 && linea("Multas", `−${fmtPesos(x.cuenta.multas)}`)}
                                        {x.cuenta.pagado !== 0 && linea("Pagado", fmtPesos(x.cuenta.pagado))}
                                        {linea("Saldo por pagar", est.saldo > 0 ? fmtPesos(est.saldo) : "$0", { fuerte: true, separado: true, color: est.clave === "vencida" ? "#b91c1c" : undefined })}
                                      </>
                                    ))}
                                    {bloque("Condición de pago", (
                                      <>
                                        {linea("Condición", x.lic.condicion_venta || "No informada")}
                                        {textoPlazo(x.lic) && linea("Plazo", textoPlazo(x.lic))}
                                        {linea("Emisión", x.emision ? fmtFechaCL(x.emision) : "—")}
                                        {linea("Vencimiento", est.vencimiento ? fmtFechaCL(est.vencimiento) : "—")}
                                        {linea("Estado", est.etiqueta + (venceTxt ? ` · ${venceTxt.toLowerCase()}` : ""), { color: tono.color })}
                                        {f.forma_pago && f.forma_pago !== "factoring" && linea("Forma de pago", MEDIOS_PAGO_FACTURA[f.forma_pago] || f.forma_pago)}
                                        {Number(f.cuotas_total) > 1 && linea("Cuotas", `${f.cuotas_total}${Number(f.valor_cuota) > 0 ? ` de ${fmtPesos(f.valor_cuota)}` : ""}`)}
                                        {f.pagada && f.fecha_pago && linea("Pagada el", fmtFechaCL(f.fecha_pago))}
                                        {f.forma_pago === "factoring" && (
                                          <div style={{ marginTop: 6, fontSize: 12, color: "#92400e", background: "#fffbeb", border: "1px solid #fde68a", borderRadius: 8, padding: "6px 9px" }}>
                                            Factura cedida a factoring{f.factoring_empresa ? ` (${f.factoring_empresa})` : ""}: el pago se hace a esa empresa.
                                          </div>
                                        )}
                                      </>
                                    ))}
                                    {bloque("Pagos registrados", x.pagos.length ? (
                                      x.pagos.map((p) => (
                                        <div key={p.id} style={{ fontSize: 12.5, padding: "3px 0", display: "flex", justifyContent: "space-between", gap: 10 }}>
                                          <span style={{ color: "#475569", minWidth: 0, overflowWrap: "anywhere" }}>
                                            {fmtFechaCL(p.fecha_oc || p.created_at)} · {medioDePago(p)}
                                            {p.numero ? ` · N° ${p.numero}` : ""}
                                            {p.de_la_cotizacion ? " · de la cotización" : ""}
                                          </span>
                                          <strong style={{ whiteSpace: "nowrap", color: p.devolucion ? "#b91c1c" : "#0f172a" }}>
                                            {p.devolucion ? "−" : ""}{fmtPesos(Math.abs(brutoDeNeto(p.monto)) + (Number(p.comision_pago) || 0))}
                                          </strong>
                                        </div>
                                      ))
                                    ) : (
                                      <div style={{ fontSize: 12.5, color: "#64748b" }}>
                                        {f.pagada ? `Marcada como pagada${f.fecha_pago ? ` el ${fmtFechaCL(f.fecha_pago)}` : ""}.` : "Aún no hay pagos registrados para esta factura."}
                                      </div>
                                    ))}
                                    {bloque("Documentos relacionados", (
                                      <div style={{ display: "flex", flexDirection: "column", gap: 5, fontSize: 12.5, color: "#475569" }}>
                                        {x.pedido && <div>Pedido del portal N° {x.pedido}</div>}
                                        {x.ocs.length > 0 && <div>Orden de compra {x.ocs.join(", ")}</div>}
                                        {x.guias.map((g) => (
                                          <div key={g.id} style={{ overflowWrap: "anywhere" }}>
                                            Guía de despacho N° {g.numero || "s/n"}
                                            {g.empresa_despacho ? ` · ${g.empresa_despacho}` : ""}
                                            {g.n_seguimiento ? ` · seguimiento ${g.n_seguimiento}` : ""}
                                          </div>
                                        ))}
                                        {x.notas.map((n) => (
                                          <div key={n.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                                            <span>
                                              {n.tipo === "nota_debito" ? "Nota de débito" : "Nota de crédito"} N° {n.numero || "s/n"}
                                              {Number(n.monto) > 0 ? ` · ${n.tipo === "nota_debito" ? "+" : "−"}${fmtPesos(n.monto)}` : ""}
                                            </span>
                                            {botonPdf(n)}
                                          </div>
                                        ))}
                                        {!x.pedido && !x.ocs.length && !x.guias.length && !x.notas.length && <div style={{ color: "#94a3b8" }}>Sin otros documentos.</div>}
                                      </div>
                                    ))}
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
                {filtradas.length > FACTURAS_POR_PAGINA && (
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap", fontSize: 12.5, color: "#64748b" }}>
                    <span>{(paginaActual - 1) * FACTURAS_POR_PAGINA + 1}–{Math.min(paginaActual * FACTURAS_POR_PAGINA, filtradas.length)} de {filtradas.length} facturas</span>
                    <span style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
                      <button type="button" style={styles.btnSecundarioChico} disabled={paginaActual <= 1} onClick={() => { setPagina(paginaActual - 1); setAbierta(null); }}>Anterior</button>
                      <span>Página {paginaActual} de {paginas}</span>
                      <button type="button" style={styles.btnSecundarioChico} disabled={paginaActual >= paginas} onClick={() => { setPagina(paginaActual + 1); setAbierta(null); }}>Siguiente</button>
                    </span>
                  </div>
                )}
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}

const thPortal = { textAlign: "left", padding: "9px 12px", fontSize: 10.5, fontWeight: 800, color: "#94a3b8", textTransform: "uppercase", letterSpacing: ".04em" };
const tdPortal = { padding: "10px 12px", color: "#334155", verticalAlign: "top" };
const iconBtnPortal = { background: "none", border: "none", cursor: "pointer", color: TEAL, padding: 5 };

/* ── Confirmación del portal (2026-11-05) ────────────────────────────────────
   Reemplaza al diálogo nativo del navegador (window.confirm) al eliminar un
   usuario de la cuenta y al cerrar un pedido con crédito. Va por encima de
   los demás modales del portal (13000). Escape o clic afuera cancelan. */
function ConfirmarPortal({ titulo, mensaje, detalle, textoConfirmar = "Confirmar", textoOcupado = "Procesando…", tono = "peligro", ocupado = false, onConfirmar, onCancelar }) {
  useEffect(() => {
    const alTeclear = (e) => { if (e.key === "Escape" && !ocupado) onCancelar?.(); };
    window.addEventListener("keydown", alTeclear);
    return () => window.removeEventListener("keydown", alTeclear);
  }, [ocupado, onCancelar]);
  const color = tono === "peligro" ? "#dc2626" : TEAL;
  const Icono = tono === "peligro" ? AlertTriangle : CheckCircle2;
  return createPortal(
    <div
      className="confirmar-portal"
      role="dialog"
      aria-modal="true"
      aria-label={titulo}
      onMouseDown={(e) => { if (e.target === e.currentTarget && !ocupado) onCancelar?.(); }}
      style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,.55)", backdropFilter: "blur(4px)", zIndex: 13500, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}
    >
      <div style={{ width: 420, maxWidth: "100%", background: "#fff", borderRadius: 16, padding: 22, boxShadow: "0 24px 60px -12px rgba(15,23,42,.30)" }}>
        <div style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
          <span style={{ flex: "0 0 auto", width: 38, height: 38, borderRadius: 999, background: tono === "peligro" ? "#fee2e2" : "#ccfbf1", color, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
            <Icono size={19} />
          </span>
          <div style={{ minWidth: 0 }}>
            <h3 style={{ margin: "2px 0 6px", fontSize: 16, fontWeight: 800, color: "#0f172a" }}>{titulo}</h3>
            <div style={{ fontSize: 13.5, color: "#334155", lineHeight: 1.5, overflowWrap: "anywhere" }}>{mensaje}</div>
            {detalle && <div style={{ fontSize: 12.5, color: "#64748b", lineHeight: 1.5, marginTop: 8 }}>{detalle}</div>}
          </div>
        </div>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 18, flexWrap: "wrap" }}>
          <button type="button" onClick={onCancelar} disabled={ocupado} style={styles.btnSecundarioChico}>Cancelar</button>
          <button
            type="button"
            className="confirmar-portal-ok"
            onClick={onConfirmar}
            disabled={ocupado}
            autoFocus
            style={{ ...styles.btnPrimarioChico, ...(tono === "peligro" ? { background: color } : {}), opacity: ocupado ? 0.6 : 1, cursor: ocupado ? "wait" : "pointer" }}
          >
            {ocupado ? textoOcupado : textoConfirmar}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function ModalUsuarioPortal({ usuario, guardando, onCerrar, onGuardar }) {
  const [email, setEmail] = useState(usuario?.email || "");
  const [nombre, setNombre] = useState(usuario?.nombre || "");
  const [rol, setRol] = useState(usuario?.rol || "asistente");
  const [activo, setActivo] = useState(usuario ? usuario.activo !== false : true);
  const [password, setPassword] = useState("");

  const claveOk = !password || claveCumplePolitica(password);
  const puedeGuardar =
    /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(email.trim()) &&
    claveOk &&
    (usuario ? true : !!password);

  return createPortal(
    <div
      onMouseDown={(e) => { if (e.target === e.currentTarget) onCerrar(); }}
      style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,.55)", backdropFilter: "blur(4px)", zIndex: 13000, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}
    >
      <div style={{ width: 460, maxWidth: "100%", background: "#fff", borderRadius: 16, padding: 22, boxShadow: "0 24px 60px -12px rgba(15,23,42,.30)" }}>
        <h3 style={{ margin: "0 0 14px", fontSize: 16, fontWeight: 800, color: "#0f172a" }}>
          {usuario ? `Editar ${usuario.email}` : "Nuevo usuario de la cuenta"}
        </h3>

        <label style={styles.label}>
          Correo
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="persona@suclinica.cl"
            style={styles.input}
          />
        </label>

        <label style={styles.label}>
          Nombre <span style={{ fontWeight: 400, opacity: 0.7 }}>(opcional)</span>
          <input value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Nombre y apellido" style={styles.input} />
        </label>

        <label style={styles.label}>
          Rol
          <DropdownSelect
            value={rol}
            onChange={setRol}
            options={ROLES_PORTAL}
            minWidth={300}
            className=""
            style={styles.input}
          />
        </label>
        <div style={{ fontSize: 11.5, color: "#64748b", marginTop: -6, marginBottom: 10, lineHeight: 1.4 }}>
          {ROLES_PORTAL.find((r) => r.value === rol)?.detalle}
        </div>

        <label style={styles.label}>
          {usuario ? "Nueva contraseña (dejar en blanco para no cambiarla)" : "Contraseña inicial"}
          <input
            type="text"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Mínimo 8 caracteres, con mayúscula, minúscula y número"
            style={styles.input}
          />
        </label>
        {password && !claveOk && (
          <div style={{ fontSize: 11.5, color: "#b91c1c", marginTop: -6, marginBottom: 10 }}>
            La clave debe tener al menos 8 caracteres, con mayúscula, minúscula y número.
          </div>
        )}

        {usuario && (
          <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: "#0f172a", margin: "4px 0 12px", cursor: "pointer" }}>
            <input type="checkbox" checked={activo} onChange={(e) => setActivo(e.target.checked)} style={{ width: 16, height: 16 }} />
            Puede ingresar al portal
          </label>
        )}

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 8 }}>
          <button type="button" onClick={onCerrar} style={styles.btnSecundarioChico}>Cancelar</button>
          <button
            type="button"
            disabled={!puedeGuardar || guardando}
            onClick={() => onGuardar({
              id: usuario?.id,
              email: email.trim().toLowerCase(),
              nombre: nombre.trim(),
              rol,
              activo,
              password: password || undefined,
            })}
            style={{ ...styles.btnPrimarioChico, opacity: !puedeGuardar || guardando ? 0.6 : 1 }}
          >
            {guardando ? "Guardando…" : "Guardar"}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function PanelExploradorPrecios({ soloCarrito = false }) {
  const [q, setQ] = useState("");
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState("");
  const [resultado, setResultado] = useState(null); // respuesta del backend
  const [tiendaFiltro, setTiendaFiltro] = useState(""); // "" = todas

  // (Punto 14 — 2026-09-10) Carrito de pedido: el cliente junta productos del
  // explorador y los envía como solicitud de pedido a Amsodent (llega por el
  // mismo canal que las solicitudes de cotización: campana + correo al equipo).
  // Carrito único compartido con Gestión de Stock (punto 8).
  const [carrito, setCarrito] = useCarritoPortal();
  const [carritoAbierto, setCarritoAbierto] = useState(false);
  // Abrir el carrito al agregar desde Gestión de Stock: por evento si el
  // panel ya estaba montado, o por la bandera si acaba de montarse.
  useEffect(() => {
    const abrir = () => { setPasoCarrito("carrito"); setCarritoAbierto(true); };
    if (tomarOrdenAbrirCarrito()) abrir();
    window.addEventListener(CARRITO_ABRIR, abrir);
    return () => window.removeEventListener(CARRITO_ABRIR, abrir);
  }, []);
  // Flujo en dos pasos: "carrito" (editar) → "resumen" (revisar y confirmar).
  // El pedido NUNCA se envía directo desde el carrito: siempre pasa por la
  // revisión del detalle completo.
  const [pasoCarrito, setPasoCarrito] = useState("carrito");
  // Sin Explorador, esta pestaña ES el pedido: al entrar se abre el carrito si tiene algo.
  useEffect(() => {
    if (soloCarrito && leerCarrito().length) { setPasoCarrito("carrito"); setCarritoAbierto(true); }
  }, [soloCarrito]);
  const [notaPedido, setNotaPedido] = useState("");
  const [contactoPedido, setContactoPedido] = useState({ nombre: "", email: "", telefono: "" });
  const [enviandoPedido, setEnviandoPedido] = useState(false);
  const [pedidoEnviado, setPedidoEnviado] = useState(null); // { id }
  const [errorPedido, setErrorPedido] = useState("");
  const totalUnidades = carrito.reduce((acc, c) => acc + Number(c.cantidad || 0), 0);
  const totalReferencial = carrito.reduce((acc, c) => acc + Number(c.precio || 0) * Number(c.cantidad || 0), 0);

  /* `variante` (opcional): cuando el producto viene en varias presentaciones
     (forma, tamaño…), cada una tiene su propio SKU y precio. La línea del
     carrito es la variante elegida, no el producto genérico — si no, el
     pedido llega sin poder saberse qué se pidió. */
  function agregarAlCarrito(it, variante = null) {
    setPedidoEnviado(null);
    const url = variante ? `${it.url}#v${variante.id}` : it.url;
    setCarrito((prev) => {
      const idx = prev.findIndex((p) => p.url === url);
      if (idx >= 0) {
        const copia = [...prev];
        copia[idx] = { ...copia[idx], cantidad: Number(copia[idx].cantidad || 0) + 1 };
        return copia;
      }
      return [...prev, {
        nombre: variante ? `${it.nombre} — ${variante.etiqueta}` : it.nombre,
        url,
        tienda: it.tienda_nombre,
        sku: (variante ? variante.sku : it.sku) || null,
        esAmsodent: it.tienda === "amsodent",
        precio: Number((variante ? variante.precio : it.precio) || 0),
        imagen: it.imagen || null,
        cantidad: 1,
      }];
    });
  }

  function cambiarCantidad(url, delta) {
    setCarrito((prev) => prev
      .map((p) => (p.url === url ? { ...p, cantidad: Math.max(0, Number(p.cantidad || 0) + delta) } : p))
      .filter((p) => p.cantidad > 0));
  }

  async function enviarPedido() {
    if (enviandoPedido || carrito.length === 0) return;
    setEnviandoPedido(true);
    setErrorPedido("");
    try {
      /* Modificacion de un pedido ya cotizado: el carrito no crea uno nuevo,
         reemplaza los productos del pedido. Se manda la lista COMPLETA (lo
         que se mantiene mas lo que se agrego) y el backend compara contra la
         anterior para dejar dicho que cambio. */
      const modificando = leerModificando();
      if (modificando?.id) {
        const r = await apiRequest(`/stock-clientes/mis-solicitudes/${modificando.id}/modificar`, {
          method: "POST",
          body: JSON.stringify({
            items: carrito.map((c) => ({
              nombre: c.nombre,
              sku: c.sku || undefined,
              unidad: c.unidad || "un",
              cantidad: Number(c.cantidad || 0),
              precio_referencia: Number(c.precio || 0) || undefined,
              observacion: String(c.observacion || "").trim() || undefined,
              oferta_id: c.oferta_id || undefined,
              // De qué tienda es y su enlace: sin esto la bandeja ya no
              // distinguía un producto de Amsodent de uno de otra tienda.
              tienda: c.origen === "stock" ? undefined : c.tienda || undefined,
              url: c.origen === "stock" || !/^https?:/i.test(String(c.url || "")) ? undefined : c.url,
            })),
            nota: notaPedido.trim() || undefined,
          }),
        });
        marcarModificando(null);
        setPedidoEnviado({ id: modificando.id, modificado: true, mensaje: r?.mensaje });
        window.dispatchEvent(new CustomEvent(PEDIDO_ENVIADO, { detail: { id: modificando.id } }));
        setCarrito([]);
        setNotaPedido("");
        setPasoCarrito("carrito");
        setCarritoAbierto(false);
        return;
      }

      // El carrito puede traer productos de los dos orígenes (punto 8): la
      // nota lo dice, y cada línea de stock viaja sin tienda ni URL para que
      // la bandeja interna no la confunda con un hallazgo del explorador.
      const hayStock = carrito.some((c) => c.origen === "stock");
      const hayExplorador = carrito.some((c) => c.origen !== "stock");
      const notaFinal = [
        hayStock && hayExplorador
          ? "Solicitud de PEDIDO del portal (Explorador de Precios + Gestión de Stock)."
          : hayStock
            ? "Solicitud de PEDIDO generada desde Gestión de Stock del portal."
            : carrito.every((c) => c.origen === "oferta")
              ? "Solicitud de PEDIDO generada desde las Ofertas especiales del portal."
              : carrito.every((c) => c.origen === "showroom")
                ? "Solicitud de PEDIDO generada desde el Showroom del portal."
                : "Solicitud de PEDIDO generada desde el Explorador de Precios del portal.",
        notaPedido.trim() ? `Nota del cliente: ${notaPedido.trim()}` : null,
      ].filter(Boolean).join(" ");
      const resp = await apiRequest("/stock-clientes/solicitud-cotizacion", {
        method: "POST",
        body: JSON.stringify({
          items: carrito.map((c) => {
            const deStock = c.origen === "stock";
            return {
              nombre: c.nombre,
              unidad: c.unidad || "un",
              cantidad: Number(c.cantidad || 0),
              precio_referencia: deStock ? undefined : Number(c.precio || 0) || undefined,
              sku: c.sku || undefined,
              tienda: deStock ? undefined : c.tienda || undefined,
              url: deStock ? undefined : c.url || undefined,
              observacion: String(c.observacion || "").trim() || undefined,
              // Oferta especial: el servidor vuelve a validar la oferta y a
              // poner el precio; acá solo se dice de cuál viene.
              oferta_id: c.oferta_id || undefined,
            };
          }),
          nota: notaFinal,
          // De qué sección del portal salió: la bandeja de Amsodent separa el
          // Showroom del resto y el KPI de Showroom se calcula sobre esto.
          origen_seccion: carrito.some((c) => c.origen === "showroom")
            ? "showroom"
            : carrito.some((c) => c.origen === "oferta")
              ? "ofertas"
            : hayStock && !hayExplorador
              ? "stock"
              : "explorador",
          contacto_nombre: contactoPedido.nombre.trim() || undefined,
          contacto_email: contactoPedido.email.trim() || undefined,
          contacto_telefono: contactoPedido.telefono.trim() || undefined,
        }),
      });
      setPedidoEnviado({ id: resp?.solicitud?.id, mensaje: resp?.mensaje });
      // Que la lista de cotizaciones se refresque sola, sin recargar la página.
      window.dispatchEvent(new CustomEvent(PEDIDO_ENVIADO, { detail: { id: resp?.solicitud?.id } }));
      setCarrito([]);
      setNotaPedido("");
      setPasoCarrito("carrito");
      setCarritoAbierto(false);
    } catch (err) {
      setErrorPedido(err?.message || "No se pudo enviar el pedido. Intenta de nuevo.");
    } finally {
      setEnviandoPedido(false);
    }
  }

  async function buscar(e) {
    e?.preventDefault?.();
    const term = q.trim();
    if (term.length < 3) { setError("Escribe al menos 3 letras para buscar."); return; }
    setCargando(true);
    setError("");
    setTiendaFiltro("");
    try {
      const data = await apiRequest(`/stock-clientes/explorador?q=${encodeURIComponent(term)}`);
      setResultado(data);
    } catch (err) {
      setError(err?.message || "No se pudo completar la búsqueda. Intenta de nuevo.");
      setResultado(null);
    } finally {
      setCargando(false);
    }
  }

  const items = resultado?.items || [];
  const tiendas = [...new Set(items.map((i) => i.tienda_nombre))];
  const filtrados = tiendaFiltro ? items.filter((i) => i.tienda_nombre === tiendaFiltro) : items;

  const ex = {
    card: { background: "#fff", borderRadius: 18, border: "1px solid #e2e8f0", boxShadow: "0 2px 12px rgba(15,23,42,.05)", padding: "22px 24px" },
    titulo: { fontSize: 17, fontWeight: 800, color: "#0f172a", margin: 0 },
    sub: { fontSize: 12.5, color: "#64748b", margin: "4px 0 0", lineHeight: 1.5 },
    form: { display: "flex", gap: 10, marginTop: 16, flexWrap: "wrap" },
    input: {
      flex: "1 1 240px", height: 44, borderRadius: 12, border: "1px solid #e2e8f0", padding: "0 14px",
      fontSize: 14, outline: "none", background: "#f8fafc",
    },
    boton: {
      height: 44, padding: "0 22px", borderRadius: 12, border: "none", cursor: "pointer",
      background: `linear-gradient(135deg, ${TEAL}, ${TEAL_LIGHT})`, color: "#fff", fontWeight: 700, fontSize: 14,
      display: "inline-flex", alignItems: "center", gap: 8, opacity: cargando ? 0.7 : 1,
    },
    chip: (activo) => ({
      fontSize: 12, fontWeight: 700, padding: "5px 12px", borderRadius: 999, cursor: "pointer",
      border: `1px solid ${activo ? TEAL : "#e2e8f0"}`, background: activo ? TEAL : "#fff",
      color: activo ? "#fff" : "#475569",
    }),
    grilla: { display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(250px, 1fr))", gap: 14, marginTop: 16 },
    prodCard: {
      border: "1px solid #e2e8f0", borderRadius: 14, padding: 14, display: "flex", flexDirection: "column",
      gap: 8, background: "#fff",
    },
    prodNombre: {
      fontSize: 13, fontWeight: 700, color: "#0f172a", lineHeight: 1.35, minHeight: 35,
      display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden",
    },
    tiendaBadge: {
      fontSize: 10.5, fontWeight: 800, textTransform: "uppercase", letterSpacing: ".04em",
      color: TEAL, background: "#f0fdfa", border: "1px solid #ccfbf1", padding: "2px 8px",
      borderRadius: 999, alignSelf: "flex-start",
    },
    precio: { fontSize: 19, fontWeight: 800, color: "#0f172a" },
    hist: { fontSize: 11.5, color: "#64748b", lineHeight: 1.5 },
    verLink: {
      marginTop: "auto", display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12.5,
      fontWeight: 700, color: TEAL, textDecoration: "none",
    },
  };

  return (
    <div style={ex.card}>
      {soloCarrito && (
        <>
          <h2 style={ex.titulo}>Mi pedido</h2>
          <p style={ex.sub}>
            {carrito.length
              ? "Aquí está lo que juntaste para pedir. Revisa cantidades y envíalo a Amsodent."
              : "Tu pedido está vacío. Agrega productos desde las secciones del portal y vuelve aquí para enviarlo."}
          </p>
          {carrito.length > 0 && !carritoAbierto && (
            <button type="button" style={ex.boton} onClick={() => { setPasoCarrito("carrito"); setCarritoAbierto(true); }}>
              <ShoppingCart size={16} /> Ver mi pedido ({totalUnidades})
            </button>
          )}
        </>
      )}
      {!soloCarrito && (<>
      <h2 style={ex.titulo}>Explorador de precios dentales</h2>
      <p style={ex.sub}>
        Busca un insumo por palabra clave y compara en vivo los precios publicados por las principales
        tiendas dentales online de Chile, con el histórico que registra el portal en cada búsqueda.
      </p>

      <form onSubmit={buscar} style={ex.form}>
        <input
          style={ex.input}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Ej: resina, ionómero, guantes nitrilo, lidocaína…"
          maxLength={60}
        />
        <button type="submit" style={ex.boton} disabled={cargando}>
          <Search size={16} /> {cargando ? "Buscando…" : "Buscar"}
        </button>
      </form>

      {cargando && (
        <p style={{ marginTop: 18, fontSize: 13, color: "#64748b" }}>
          Consultando {resultado?.tiendas_consultadas?.length || 7} tiendas… esto toma unos segundos.
        </p>
      )}
      {error && !cargando && (
        <p style={{ marginTop: 18, fontSize: 13, color: "#b91c1c" }}>{error}</p>
      )}

      {resultado && !cargando && (
        <>
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginTop: 18 }}>
            <span style={{ fontSize: 12.5, color: "#475569" }}>
              <strong>{resultado.total}</strong> resultado{resultado.total === 1 ? "" : "s"} para «{resultado.consulta}»
            </span>
            {tiendas.length > 1 && (
              <>
                <button type="button" style={ex.chip(!tiendaFiltro)} onClick={() => setTiendaFiltro("")}>Todas</button>
                {tiendas.map((t) => (
                  <button key={t} type="button" style={ex.chip(tiendaFiltro === t)} onClick={() => setTiendaFiltro(t)}>
                    {t} ({items.filter((i) => i.tienda_nombre === t).length})
                  </button>
                ))}
              </>
            )}
          </div>
          {resultado.tiendas_sin_respuesta?.length > 0 && (
            <p style={{ marginTop: 8, fontSize: 11.5, color: "#b45309" }}>
              Sin respuesta en este momento: {resultado.tiendas_sin_respuesta.join(", ")}.
            </p>
          )}

          {filtrados.length === 0 ? (
            <p style={{ marginTop: 16, fontSize: 13, color: "#64748b" }}>
              Ninguna tienda publicó resultados para esa búsqueda. Prueba con una palabra más general
              (por ejemplo la marca o el tipo de insumo).
            </p>
          ) : (
            <div style={ex.grilla}>
              {filtrados.map((it) => (
                <div
                  key={it.url}
                  style={{
                    ...ex.prodCard,
                    ...(it.tienda === "amsodent"
                      ? { border: `1.5px solid ${TEAL}`, boxShadow: "0 4px 14px rgba(15,118,110,.12)" }
                      : {}),
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
                    <span
                      style={
                        it.tienda === "amsodent"
                          ? { ...ex.tiendaBadge, background: TEAL, color: "#fff", border: `1px solid ${TEAL}` }
                          : ex.tiendaBadge
                      }
                    >
                      {it.tienda === "amsodent" ? "★ Amsodent" : it.tienda_nombre}
                    </span>
                    {it.oferta && (
                      <span style={{ fontSize: 10.5, fontWeight: 800, color: "#b91c1c", background: "#fee2e2", padding: "2px 8px", borderRadius: 999 }}>
                        OFERTA
                      </span>
                    )}
                  </div>
                  {it.imagen ? (
                    <img
                      src={it.imagen}
                      alt=""
                      loading="lazy"
                      style={{ width: "100%", height: 110, objectFit: "contain", background: "#f8fafc", borderRadius: 10 }}
                    />
                  ) : (
                    <div style={{ width: "100%", height: 110, background: "#f8fafc", borderRadius: 10, display: "grid", placeItems: "center", color: "#cbd5e1" }}>
                      <Search size={26} />
                    </div>
                  )}
                  <div style={ex.prodNombre} title={it.nombre}>{it.nombre}</div>
                  {/* SKU del catálogo de Amsodent: sirve para pedirlo por código
                      y para que el pedido llegue identificado a la bandeja. */}
                  {it.sku && (
                    <div style={{ fontSize: 11, color: "#64748b", fontFamily: "ui-monospace, monospace" }}>
                      SKU {it.sku}
                    </div>
                  )}
                  <div style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
                    <span style={ex.precio}>{fmtMoneda(it.precio)}</span>
                    {it.precio_normal && (
                      <span style={{ fontSize: 12.5, color: "#94a3b8", textDecoration: "line-through" }}>
                        {fmtMoneda(it.precio_normal)}
                      </span>
                    )}
                  </div>
                  <div style={ex.hist}>
                    {it.historico ? (
                      <>
                        {it.historico.variacion != null && it.historico.variacion !== 0 && (
                          <span style={{ color: it.historico.variacion > 0 ? "#b91c1c" : "#15803d", fontWeight: 700 }}>
                            {it.historico.variacion > 0 ? "▲ subió" : "▼ bajó"} {fmtMoneda(Math.abs(it.historico.variacion))}
                            {" "}desde el {it.historico.anterior?.fecha}
                            <br />
                          </span>
                        )}
                        Mínimo registrado: <strong>{fmtMoneda(it.historico.precio_min)}</strong>
                        {" "}· {it.historico.capturas + 1} captura{it.historico.capturas === 0 ? "" : "s"}
                      </>
                    ) : (
                      "Primera vez que el portal registra este producto."
                    )}
                    {!it.disponible && (
                      <span style={{ color: "#b45309" }}><br />Sin stock en la tienda.</span>
                    )}
                  </div>
                  <div style={{ marginTop: "auto", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                    <a href={it.url} target="_blank" rel="noopener noreferrer" style={{ ...ex.verLink, marginTop: 0 }}>
                      Ver en tienda <ExternalLink size={13} />
                    </a>
                    {(() => {
                      // Si el producto ya está en el pedido, la tarjeta lo dice
                      // y muestra el stepper con la cantidad seleccionada.
                      /* Producto con variantes: se elige cuál (cada una tiene su
                         SKU) y esa es la que entra al pedido. */
                      if (Array.isArray(it.variantes) && it.variantes.length > 1) {
                        const enPedido = carrito
                          .filter((p) => String(p.url || "").startsWith(`${it.url}#v`))
                          .reduce((acc, p) => acc + Number(p.cantidad || 0), 0);
                        return (
                          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 3, minWidth: 0, flex: "1 1 150px" }}>
                            {enPedido > 0 && (
                              <span style={{ fontSize: 10, fontWeight: 800, color: TEAL, display: "inline-flex", alignItems: "center", gap: 4 }}>
                                <CheckCircle2 size={11} /> {enPedido} EN EL PEDIDO
                              </span>
                            )}
                            <DropdownSelect
                              value=""
                              onChange={(id) => {
                                const v = it.variantes.find((x) => String(x.id) === String(id));
                                if (v) agregarAlCarrito(it, v);
                              }}
                              placeholder="Elegir variante…"
                              minWidth={200}
                              className=""
                              title="Este producto viene en varias presentaciones: elige cuál agregar al pedido"
                              style={{ width: "100%", fontSize: 11.5, fontWeight: 800, padding: "6px 10px", borderRadius: 999, border: `1px solid ${TEAL}`, fontFamily: "inherit" }}
                              options={it.variantes.map((v) => ({ value: String(v.id), label: v.etiqueta, detalle: [v.sku ? `SKU ${v.sku}` : "", fmtMoneda(v.precio)].filter(Boolean).join(" · ") }))}
                            />
                          </div>
                        );
                      }
                      const enCarro = carrito.find((p) => p.url === it.url);
                      const cant = Number(enCarro?.cantidad || 0);
                      if (cant > 0) {
                        return (
                          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 3 }}>
                            <span style={{ fontSize: 10, fontWeight: 800, color: TEAL, display: "inline-flex", alignItems: "center", gap: 4 }}>
                              <CheckCircle2 size={11} /> EN EL PEDIDO
                            </span>
                            <div style={{ display: "inline-flex", alignItems: "center", gap: 7, border: `1.5px solid ${TEAL}`, borderRadius: 999, padding: "3px 7px", background: "#f0fdfa" }}>
                              <button
                                type="button"
                                onClick={() => cambiarCantidad(it.url, -1)}
                                title="Quitar una unidad"
                                style={{ width: 20, height: 20, borderRadius: 10, border: "none", background: "#fff", cursor: "pointer", display: "grid", placeItems: "center", color: TEAL, boxShadow: "0 1px 2px rgba(15,23,42,.12)" }}
                              >
                                <Minus size={11} />
                              </button>
                              <span style={{ fontSize: 13, fontWeight: 900, color: TEAL, minWidth: 18, textAlign: "center" }}>{cant}</span>
                              <button
                                type="button"
                                onClick={() => cambiarCantidad(it.url, +1)}
                                title="Agregar una unidad"
                                style={{ width: 20, height: 20, borderRadius: 10, border: "none", background: TEAL, cursor: "pointer", display: "grid", placeItems: "center", color: "#fff" }}
                              >
                                <Plus size={11} />
                              </button>
                            </div>
                          </div>
                        );
                      }
                      return (
                        <button
                          type="button"
                          onClick={() => agregarAlCarrito(it)}
                          title="Agregar al pedido para Amsodent"
                          style={{
                            display: "inline-flex", alignItems: "center", gap: 5, fontSize: 11.5, fontWeight: 800,
                            padding: "6px 10px", borderRadius: 999, cursor: "pointer",
                            border: `1px solid ${TEAL}`,
                            background: it.tienda === "amsodent" ? TEAL : "#fff",
                            color: it.tienda === "amsodent" ? "#fff" : TEAL,
                          }}
                        >
                          <ShoppingCart size={13} /> Agregar
                        </button>
                      );
                    })()}
                  </div>
                </div>
              ))}
            </div>
          )}

          <p style={{ marginTop: 16, fontSize: 11, color: "#94a3b8", lineHeight: 1.5 }}>
            * Precios referenciales publicados por tiendas externas al momento de la búsqueda; pueden
            cambiar sin aviso y no constituyen una oferta de Amsodent. Para condiciones preferentes,
            solicita tu cotización en la pestaña «Mis cotizaciones».
          </p>
        </>
      )}
      </>)}

      {/* (Punto 14) Aviso de pedido enviado */}
      {pedidoEnviado && (
        <div style={{ marginTop: 16, padding: "12px 16px", borderRadius: 12, background: "#f0fdf4", border: "1px solid #bbf7d0", display: "flex", alignItems: "center", gap: 10 }}>
          <CheckCircle2 size={18} style={{ color: "#15803d", flexShrink: 0 }} />
          <div style={{ fontSize: 13, color: "#166534" }}>
            {/* (2026-11-09) Con mensaje del servidor (espera aprobación,
                cambios recibidos) se muestra ese: el texto fijo decía que el
                pedido ya había llegado a Amsodent aunque esperara aprobación. */}
            {pedidoEnviado.mensaje ? (
              <>
                <strong>{pedidoEnviado.modificado ? "¡Cambios enviados!" : "¡Pedido enviado!"}</strong>{" "}
                {pedidoEnviado.id ? `Solicitud N° ${pedidoEnviado.id}. ` : ""}{pedidoEnviado.mensaje}
              </>
            ) : (
              <>
                <strong>¡Pedido enviado!</strong> Tu solicitud {pedidoEnviado.id ? `N° ${pedidoEnviado.id} ` : ""}
                llegó al equipo de Amsodent, que la revisará y te contactará con la cotización formal.
                Puedes seguirla en la pestaña «Mis cotizaciones».
              </>
            )}
          </div>
        </div>
      )}

      {/* (Punto 14) Botón flotante del carrito */}
      {carrito.length > 0 && !carritoAbierto && (
        <button
          type="button"
          onClick={() => { setPasoCarrito("carrito"); setCarritoAbierto(true); }}
          style={{
            position: "fixed", right: 22, bottom: 22, zIndex: 60,
            display: "inline-flex", alignItems: "center", gap: 10,
            padding: "13px 20px", borderRadius: 999, border: "none", cursor: "pointer",
            background: `linear-gradient(135deg, ${TEAL}, ${TEAL_LIGHT})`, color: "#fff",
            fontWeight: 800, fontSize: 14, boxShadow: "0 10px 28px rgba(13,148,136,.4)",
          }}
        >
          <ShoppingCart size={18} />
          Mi pedido
          <span style={{ background: "#fff", color: TEAL, borderRadius: 999, padding: "1px 9px", fontSize: 12.5, fontWeight: 900 }}>
            {totalUnidades}
          </span>
        </button>
      )}

      {/* (Punto 14) Panel del carrito de pedido — checkout en DOS pasos:
          1) "carrito": editar productos, cantidades y nota (aquí NO se envía nada)
          2) "resumen": revisión formal del detalle + datos de contacto → recién
             ahí el botón "Confirmar y enviar" despacha el pedido a Amsodent. */}
      {carritoAbierto && (() => {
        const clientePortal = (() => {
          try { return JSON.parse(localStorage.getItem(CLIENTE_KEY) || "null"); } catch { return null; }
        })();
        // Comuna de despacho: define si el flete es gratis sin mínimo.
        const comunaDespacho =
          clientePortal?.comuna || clientePortal?.sucursal?.comuna || clientePortal?.direccion_comuna || "";
        const enResumen = pasoCarrito === "resumen";
        const hoy = new Date();
        const fechaHoy = `${String(hoy.getDate()).padStart(2, "0")}-${String(hoy.getMonth() + 1).padStart(2, "0")}-${hoy.getFullYear()}`;
        return (
        <div
          style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,.5)", zIndex: 70, display: "flex", justifyContent: "flex-end" }}
          onMouseDown={(e) => { if (e.target === e.currentTarget && !enviandoPedido) setCarritoAbierto(false); }}
        >
          <div style={{ width: "min(460px, 96vw)", height: "100%", background: "#fff", display: "flex", flexDirection: "column", boxShadow: "-16px 0 44px rgba(15,23,42,.25)" }}>
            {/* Cabecera con indicador de paso */}
            <div style={{ padding: "16px 20px 12px", borderBottom: "1px solid #e2e8f0" }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <div style={{ fontSize: 16, fontWeight: 800, color: "#0f172a", display: "flex", alignItems: "center", gap: 8 }}>
                  <ShoppingCart size={18} style={{ color: TEAL }} />
                  {enResumen ? "Revisa tu pedido" : "Mi pedido"}
                </div>
                <button type="button" onClick={() => !enviandoPedido && setCarritoAbierto(false)} style={{ background: "none", border: "none", cursor: "pointer", color: "#64748b" }}>
                  <X size={20} />
                </button>
              </div>
              {/* Pasos */}
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 10 }}>
                {[
                  { n: 1, label: "Carrito", activo: !enResumen },
                  { n: 2, label: "Revisión y envío", activo: enResumen },
                ].map((p, i) => (
                  <Fragment key={p.n}>
                    {i > 0 && <div style={{ flex: 1, height: 2, background: enResumen ? TEAL : "#e2e8f0", borderRadius: 2 }} />}
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                      <span style={{
                        width: 20, height: 20, borderRadius: 10, display: "grid", placeItems: "center",
                        fontSize: 11, fontWeight: 800,
                        background: p.activo ? TEAL : "#f1f5f9",
                        color: p.activo ? "#fff" : "#94a3b8",
                      }}>{p.n}</span>
                      <span style={{ fontSize: 11.5, fontWeight: 700, color: p.activo ? "#0f172a" : "#94a3b8" }}>{p.label}</span>
                    </span>
                  </Fragment>
                ))}
              </div>
            </div>

            {/* ── PASO 1: carrito editable ── */}
            {!enResumen && (
              <>
                <div style={{ flex: 1, overflowY: "auto", padding: "14px 20px", display: "flex", flexDirection: "column", gap: 12 }}>
                  {carrito.length === 0 ? (
                    <p style={{ fontSize: 13, color: "#64748b" }}>Tu pedido está vacío. Agrega productos desde el explorador.</p>
                  ) : carrito.map((c) => (
                    <div key={c.url} style={{ display: "flex", gap: 10, border: "1px solid #e2e8f0", borderRadius: 12, padding: 10 }}>
                      {c.imagen ? (
                        <img src={c.imagen} alt="" style={{ width: 52, height: 52, objectFit: "contain", background: "#f8fafc", borderRadius: 8, flexShrink: 0 }} />
                      ) : (
                        <div style={{ width: 52, height: 52, background: "#f8fafc", borderRadius: 8, display: "grid", placeItems: "center", color: "#cbd5e1", flexShrink: 0 }}>
                          <Search size={18} />
                        </div>
                      )}
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 12.5, fontWeight: 700, color: "#0f172a", lineHeight: 1.3, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>
                          {c.nombre}
                        </div>
                        <div style={{ fontSize: 11, color: c.esAmsodent ? TEAL : "#64748b", fontWeight: 700, marginTop: 2 }}>
                          {c.esAmsodent ? "★ Amsodent" : c.tienda} · ref. {fmtMoneda(c.precio)}
                        </div>
                        <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 6 }}>
                          <button type="button" onClick={() => cambiarCantidad(c.url, -1)} style={{ width: 24, height: 24, borderRadius: 7, border: "1px solid #e2e8f0", background: "#fff", cursor: "pointer", display: "grid", placeItems: "center", color: "#475569" }}>
                            <Minus size={12} />
                          </button>
                          <span style={{ fontSize: 13, fontWeight: 800, minWidth: 20, textAlign: "center" }}>{c.cantidad}</span>
                          <button type="button" onClick={() => cambiarCantidad(c.url, +1)} style={{ width: 24, height: 24, borderRadius: 7, border: "1px solid #e2e8f0", background: "#fff", cursor: "pointer", display: "grid", placeItems: "center", color: "#475569" }}>
                            <Plus size={12} />
                          </button>
                          <button type="button" onClick={() => cambiarCantidad(c.url, -Number(c.cantidad || 0))} title="Quitar del pedido" style={{ marginLeft: "auto", background: "none", border: "none", cursor: "pointer", color: "#b91c1c" }}>
                            <Trash2 size={14} />
                          </button>
                        </div>
                        {/* Observación por producto (2026-09-10): viaja con el
                            ítem y la ve el equipo en Pedidos del Portal. */}
                        <input
                          value={c.observacion || ""}
                          onChange={(e) =>
                            setCarrito((prev) =>
                              prev.map((p) => (p.url === c.url ? { ...p, observacion: e.target.value } : p)),
                            )
                          }
                          placeholder="Observación (opcional): tono, formato, marca…"
                          maxLength={300}
                          style={{ marginTop: 7, width: "100%", height: 30, borderRadius: 8, border: "1px solid #e2e8f0", padding: "0 10px", fontSize: 11.5, background: "#f8fafc" }}
                        />
                      </div>
                    </div>
                  ))}
                </div>

                <div style={{ padding: "14px 20px 18px", borderTop: "1px solid #e2e8f0", display: "flex", flexDirection: "column", gap: 10 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, color: "#475569" }}>
                    <span>Total referencial*</span>
                    <strong style={{ color: "#0f172a" }}>{fmtMoneda(totalReferencial)}</strong>
                  </div>
                  <AvisoDespachoGratis total={totalReferencial} compacto comuna={comunaDespacho} otraCasa={carritoConOtraCasa(carrito)} />
                  <textarea
                    value={notaPedido}
                    onChange={(e) => setNotaPedido(e.target.value)}
                    placeholder="Nota para Amsodent (opcional): plazos, dirección de entrega, referencias…"
                    maxLength={600}
                    rows={2}
                    style={{ width: "100%", borderRadius: 10, border: "1px solid #e2e8f0", padding: "8px 12px", fontSize: 12.5, resize: "vertical", background: "#f8fafc" }}
                  />
                  <button
                    type="button"
                    onClick={() => { setErrorPedido(""); setPasoCarrito("resumen"); }}
                    disabled={carrito.length === 0}
                    style={{
                      height: 44, borderRadius: 12, border: "none", cursor: "pointer",
                      background: `linear-gradient(135deg, ${TEAL}, ${TEAL_LIGHT})`, color: "#fff",
                      fontWeight: 800, fontSize: 14, display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 8,
                      opacity: carrito.length === 0 ? 0.6 : 1,
                    }}
                  >
                    Revisar pedido →
                  </button>
                  <p style={{ fontSize: 10.5, color: "#94a3b8", margin: 0, lineHeight: 1.4 }}>
                    Aún no se envía nada: en el siguiente paso verás el resumen completo antes de confirmar.
                  </p>
                </div>
              </>
            )}

            {/* ── PASO 2: resumen formal + confirmación ── */}
            {enResumen && (
              <>
                <div style={{ flex: 1, overflowY: "auto", padding: "14px 20px", display: "flex", flexDirection: "column", gap: 14 }}>
                  {/* Encabezado del pedido */}
                  <div style={{ border: "1px solid #e2e8f0", borderRadius: 12, padding: "12px 14px", background: "#f8fafc" }}>
                    <div style={{ fontSize: 11, fontWeight: 800, color: "#94a3b8", textTransform: "uppercase", letterSpacing: ".05em" }}>Solicitud de pedido</div>
                    <div style={{ fontSize: 14, fontWeight: 800, color: "#0f172a", marginTop: 4 }}>
                      {clientePortal?.razon_social || "Cliente del portal"}
                    </div>
                    <div style={{ fontSize: 12, color: "#64748b", marginTop: 2 }}>
                      {clientePortal?.rut ? `RUT ${clientePortal.rut} · ` : ""}Fecha {fechaHoy} · {totalUnidades} unidad{totalUnidades === 1 ? "" : "es"} en {carrito.length} producto{carrito.length === 1 ? "" : "s"}
                    </div>
                  </div>

                  {/* Detalle de productos */}
                  <div style={{ border: "1px solid #e2e8f0", borderRadius: 12, overflow: "hidden" }}>
                    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
                      <thead>
                        <tr style={{ background: "#f8fafc" }}>
                          <th style={{ textAlign: "left", padding: "8px 12px", fontSize: 10.5, fontWeight: 800, color: "#94a3b8", textTransform: "uppercase", letterSpacing: ".04em" }}>Producto</th>
                          <th style={{ textAlign: "right", padding: "8px 8px", fontSize: 10.5, fontWeight: 800, color: "#94a3b8", textTransform: "uppercase" }}>Cant.</th>
                          <th style={{ textAlign: "right", padding: "8px 12px", fontSize: 10.5, fontWeight: 800, color: "#94a3b8", textTransform: "uppercase" }}>Ref.</th>
                        </tr>
                      </thead>
                      <tbody>
                        {carrito.map((c) => (
                          <tr key={c.url} style={{ borderTop: "1px solid #f1f5f9" }}>
                            <td style={{ padding: "8px 12px" }}>
                              <div style={{ fontWeight: 600, color: "#0f172a", lineHeight: 1.3 }}>{c.nombre}</div>
                              <div style={{ fontSize: 10.5, color: c.esAmsodent ? TEAL : "#94a3b8", fontWeight: 700 }}>
                                {c.esAmsodent ? "★ Amsodent" : c.tienda}
                              </div>
                              {String(c.observacion || "").trim() && (
                                <div style={{ fontSize: 10.5, color: "#64748b", marginTop: 2, fontStyle: "italic" }}>
                                  Obs: {String(c.observacion).trim()}
                                </div>
                              )}
                            </td>
                            <td style={{ padding: "8px 8px", textAlign: "right", fontWeight: 800, whiteSpace: "nowrap" }}>{c.cantidad}</td>
                            <td style={{ padding: "8px 12px", textAlign: "right", whiteSpace: "nowrap", color: "#475569" }}>
                              {fmtMoneda(Number(c.precio || 0) * Number(c.cantidad || 0))}
                            </td>
                          </tr>
                        ))}
                        <tr style={{ borderTop: "1px solid #e2e8f0", background: "#f8fafc" }}>
                          <td colSpan={2} style={{ padding: "8px 12px", fontWeight: 700, color: "#475569" }}>Total referencial*</td>
                          <td style={{ padding: "8px 12px", textAlign: "right", fontWeight: 800, color: "#0f172a" }}>{fmtMoneda(totalReferencial)}</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>

                  <AvisoDespachoGratis total={totalReferencial} comuna={comunaDespacho} otraCasa={carritoConOtraCasa(carrito)} />

                  {/* Nota */}
                  {notaPedido.trim() && (
                    <div style={{ fontSize: 12.5, color: "#475569", border: "1px solid #e2e8f0", borderRadius: 12, padding: "10px 14px" }}>
                      <span style={{ fontWeight: 800, color: "#334155" }}>Nota para Amsodent:</span> {notaPedido.trim()}
                    </div>
                  )}

                  {/* Datos de contacto (opcionales) */}
                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    <div style={{ fontSize: 11.5, fontWeight: 800, color: "#475569", textTransform: "uppercase", letterSpacing: ".04em" }}>
                      ¿A quién contactamos por este pedido? <span style={{ fontWeight: 400, textTransform: "none", color: "#94a3b8" }}>(opcional)</span>
                    </div>
                    <input
                      value={contactoPedido.nombre}
                      onChange={(e) => setContactoPedido((p) => ({ ...p, nombre: e.target.value }))}
                      placeholder="Nombre de contacto"
                      maxLength={120}
                      style={{ height: 40, borderRadius: 10, border: "1px solid #e2e8f0", padding: "0 12px", fontSize: 13, background: "#f8fafc" }}
                    />
                    <div style={{ display: "flex", gap: 8 }}>
                      <input
                        value={contactoPedido.email}
                        onChange={(e) => setContactoPedido((p) => ({ ...p, email: e.target.value }))}
                        placeholder="Correo"
                        type="email"
                        maxLength={120}
                        style={{ flex: 1, height: 40, borderRadius: 10, border: "1px solid #e2e8f0", padding: "0 12px", fontSize: 13, background: "#f8fafc", minWidth: 0 }}
                      />
                      <input
                        value={contactoPedido.telefono}
                        onChange={(e) => setContactoPedido((p) => ({ ...p, telefono: e.target.value }))}
                        placeholder="Teléfono"
                        maxLength={30}
                        style={{ width: 140, height: 40, borderRadius: 10, border: "1px solid #e2e8f0", padding: "0 12px", fontSize: 13, background: "#f8fafc" }}
                      />
                    </div>
                  </div>
                </div>

                <div style={{ padding: "14px 20px 18px", borderTop: "1px solid #e2e8f0", display: "flex", flexDirection: "column", gap: 10 }}>
                  {errorPedido && <div style={{ fontSize: 12, color: "#b91c1c" }}>{errorPedido}</div>}
                  <div style={{ display: "flex", gap: 10 }}>
                    <button
                      type="button"
                      onClick={() => setPasoCarrito("carrito")}
                      disabled={enviandoPedido}
                      style={{
                        height: 44, borderRadius: 12, cursor: "pointer", padding: "0 16px",
                        border: "1px solid #e2e8f0", background: "#fff", color: "#475569", fontWeight: 700, fontSize: 13.5,
                      }}
                    >
                      ← Volver
                    </button>
                    <button
                      type="button"
                      onClick={enviarPedido}
                      disabled={enviandoPedido || carrito.length === 0}
                      style={{
                        flex: 1, height: 44, borderRadius: 12, border: "none", cursor: "pointer",
                        background: `linear-gradient(135deg, ${TEAL}, ${TEAL_LIGHT})`, color: "#fff",
                        fontWeight: 800, fontSize: 14, display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 8,
                        opacity: enviandoPedido || carrito.length === 0 ? 0.6 : 1,
                      }}
                    >
                      <Send size={15} /> {enviandoPedido ? "Enviando pedido…" : "Confirmar y enviar pedido"}
                    </button>
                  </div>
                  <p style={{ fontSize: 10.5, color: "#94a3b8", margin: 0, lineHeight: 1.4 }}>
                    * Los precios son referenciales de las tiendas consultadas al momento de la búsqueda.
                    Amsodent te responderá con una cotización formal con sus propias condiciones.
                  </p>
                </div>
              </>
            )}
          </div>
        </div>
        );
      })()}
    </div>
  );
}

// Historial de cotizaciones del sistema principal a nombre del cliente (por RUT).
// Cada fila se expande para ver los productos y descargar el PDF.
function HistorialCotizacionesCliente({ cotizaciones }) {
  const [expandidaId, setExpandidaId] = useState(null);
  const [detalles, setDetalles] = useState({}); // { [id]: { datos } }
  const [cargandoId, setCargandoId] = useState(null);
  const [pdfId, setPdfId] = useState(null);
  const [errorId, setErrorId] = useState(null);

  const fmtF = (iso) => {
    if (!iso) return "—";
    const s = String(iso).slice(0, 10);
    const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return m ? `${m[3]}-${m[2]}-${m[1]}` : s;
  };
  const colorEstado = (e) => {
    const t = (e || "").toLowerCase();
    if (t.includes("adjud")) return { bg: "#dcfce7", fg: "#15803d" };
    if (t.includes("perd") || t.includes("descart")) return { bg: "#fee2e2", fg: "#b91c1c" };
    if (t.includes("espera") || t.includes("pendiente")) return { bg: "#fef9c3", fg: "#a16207" };
    return { bg: "#e2e8f0", fg: "#334155" };
  };

  async function cargarDetalle(id) {
    if (detalles[id]) return detalles[id];
    setCargandoId(id);
    setErrorId(null);
    try {
      const r = await apiRequest(`/stock-clientes/mis-cotizaciones/${id}`);
      setDetalles((prev) => ({ ...prev, [id]: r }));
      return r;
    } catch {
      setErrorId(id);
      return null;
    } finally {
      setCargandoId(null);
    }
  }

  function toggle(id) {
    const abrir = expandidaId !== id;
    setExpandidaId(abrir ? id : null);
    if (abrir) cargarDetalle(id);
  }

  async function descargarPDF(id) {
    setPdfId(id);
    try {
      const det = detalles[id] || (await cargarDetalle(id));
      if (det?.datos) await generarPDFcotizacion(det.datos);
    } catch {
      setErrorId(id);
    } finally {
      setPdfId(null);
    }
  }

  return (
    <div style={histStyles.card}>
      <div style={histStyles.header}>
        <div>
          <div style={histStyles.titulo}>Cotizaciones de Amsodent</div>
          <div style={histStyles.sub}>
            Todas las cotizaciones que nuestro equipo ha registrado a nombre de su institución.
            Haga clic en una para ver sus productos y descargar el PDF.
          </div>
        </div>
        <span style={histStyles.pill}>{cotizaciones.length}</span>
      </div>
      <div style={{ overflowX: "auto" }}>
        <table style={histStyles.table}>
          <thead>
            <tr>
              <th style={{ ...histStyles.th, width: 28 }} />
              <th style={histStyles.th}>N° cotización</th>
              <th style={histStyles.th}>Descripción</th>
              <th style={{ ...histStyles.th, whiteSpace: "nowrap" }}>Fecha</th>
              <th style={histStyles.th}>Estado</th>
              <th style={{ ...histStyles.th, textAlign: "right", whiteSpace: "nowrap" }}>Monto con IVA</th>
            </tr>
          </thead>
          <tbody>
            {cotizaciones.map((c) => {
              const col = colorEstado(c.estado);
              const abierta = expandidaId === c.id;
              const det = detalles[c.id];
              const items = det?.datos?.items || [];
              return (
                <Fragment key={c.id}>
                  <tr
                    onClick={() => toggle(c.id)}
                    style={{ cursor: "pointer", background: abierta ? "rgba(40,174,177,.06)" : undefined }}
                  >
                    <td style={{ ...histStyles.td, color: "#0f766e", textAlign: "center" }}>{abierta ? "▾" : "▸"}</td>
                    <td style={{ ...histStyles.td, fontWeight: 700, whiteSpace: "nowrap", fontFamily: "ui-monospace, monospace" }}>{c.id_licitacion || `#${c.id}`}</td>
                    <td style={histStyles.td}>{c.nombre || c.nombre_entidad || "—"}</td>
                    <td style={{ ...histStyles.td, whiteSpace: "nowrap" }}>{fmtF(c.fecha)}</td>
                    <td style={histStyles.td}>
                      <span style={{ display: "inline-block", padding: "2px 9px", borderRadius: 999, fontSize: 11, fontWeight: 700, background: col.bg, color: col.fg }}>
                        {c.estado || "—"}
                      </span>
                    </td>
                    <td style={{ ...histStyles.td, textAlign: "right", fontWeight: 700, whiteSpace: "nowrap" }}>{fmtMoneda(c.total_con_iva)}</td>
                  </tr>
                  {abierta && (
                    <tr>
                      <td colSpan={6} style={{ padding: "0 12px 14px", background: "rgba(40,174,177,.04)" }}>
                        {cargandoId === c.id && !det ? (
                          <div style={{ padding: 14, fontSize: 12.5, color: "#64748b" }}>Cargando detalle…</div>
                        ) : errorId === c.id && !det ? (
                          <div style={{ padding: 14, fontSize: 12.5, color: "#b91c1c" }}>No se pudo cargar el detalle.</div>
                        ) : (
                          <div style={{ paddingTop: 12 }}>
                            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap", marginBottom: 8 }}>
                              <div style={{ fontSize: 12, fontWeight: 700, color: "#0f172a" }}>
                                Productos ({items.length})
                              </div>
                              <button
                                type="button"
                                onClick={(e) => { e.stopPropagation(); descargarPDF(c.id); }}
                                disabled={pdfId === c.id}
                                style={histStyles.btnPdf}
                                className="btn-hover"
                              >
                                {pdfId === c.id ? "Generando…" : "⬇ Descargar PDF"}
                              </button>
                            </div>
                            {items.length === 0 ? (
                              <div style={{ fontSize: 12.5, color: "#64748b", padding: "6px 0" }}>Sin productos registrados.</div>
                            ) : (
                              <div style={{ overflowX: "auto" }}>
                                <table style={histStyles.table}>
                                  <thead>
                                    <tr>
                                      <th style={histStyles.th}>SKU</th>
                                      <th style={histStyles.th}>Producto</th>
                                      <th style={histStyles.th}>Formato</th>
                                      <th style={{ ...histStyles.th, textAlign: "right" }}>Cant.</th>
                                      <th style={{ ...histStyles.th, textAlign: "right" }}>P. Unit.</th>
                                      <th style={{ ...histStyles.th, textAlign: "right" }}>Total</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {items.map((it, i) => (
                                      <tr key={i}>
                                        <td style={{ ...histStyles.td, whiteSpace: "nowrap", fontFamily: "ui-monospace, monospace", fontSize: 12 }}>{it.sku || "—"}</td>
                                        <td style={histStyles.td}>{it.producto || "—"}</td>
                                        <td style={histStyles.td}>{it.formato || "—"}</td>
                                        <td style={{ ...histStyles.td, textAlign: "right", whiteSpace: "nowrap" }}>{it.cantidad}</td>
                                        <td style={{ ...histStyles.td, textAlign: "right", whiteSpace: "nowrap" }}>${it.precio_unitario}</td>
                                        <td style={{ ...histStyles.td, textAlign: "right", whiteSpace: "nowrap", fontWeight: 600 }}>${it.total}</td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const histStyles = {
  card: { background: "#fff", border: "1px solid #e2e8f0", borderRadius: 16, boxShadow: "0 10px 30px rgba(15,23,42,.06)", padding: "16px 18px", marginBottom: 6 },
  header: { display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12, marginBottom: 12 },
  titulo: { fontSize: 14, fontWeight: 700, color: "#0f172a" },
  sub: { fontSize: 12, color: "#64748b", marginTop: 2, maxWidth: 560 },
  pill: { flex: "none", padding: "3px 10px", fontSize: 11, fontWeight: 700, background: "rgba(40,174,177,.12)", color: "#0f5f61", borderRadius: 999, border: "1px solid rgba(40,174,177,.25)" },
  table: { width: "100%", borderCollapse: "collapse", fontSize: 13, minWidth: 620 },
  th: { textAlign: "left", fontSize: 10.5, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".05em", color: "#64748b", padding: "8px 12px", borderBottom: "1px solid #e2e8f0", whiteSpace: "nowrap" },
  td: { padding: "10px 12px", borderBottom: "1px solid #f1f5f9", color: "#334155", verticalAlign: "top" },
  btnPdf: { display: "inline-flex", alignItems: "center", gap: 6, padding: "7px 13px", borderRadius: 9, fontSize: 12.5, fontWeight: 700, cursor: "pointer", border: "1px solid rgba(40,174,177,.35)", background: "#fff", color: "#0f5f61" },
};

/* ──────────────────────────────────────────────────────────────────────
   Resumen comercial del cliente (2026-09-16, punto 7)
   Lo primero que ve al entrar: cuánto vale su inventario declarado, cuántos
   artículos tiene, qué está en rojo, en qué van sus pedidos y cuánto lleva
   comprado. Todo se calcula con datos que el portal ya carga.
   ────────────────────────────────────────────────────────────────────── */
function DashboardComercial({ items, solicitudes, cotizaciones, credito, onIrA, puedeIr = () => true, conStock = true }) {
  const resumen = useMemo(() => {
    const conNombre = (items || []).filter((it) => String(it?.nombre || "").trim());
    let valor = 0;
    let unidades = 0;
    let criticos = 0;
    let bajos = 0;
    for (const it of conNombre) {
      const stock = Number(it.stock_actual) || 0;
      const precio = parsePrecio(it.precio_unitario);
      valor += stock * precio;
      unidades += stock;
      const color = semaforoColor(it.stock_actual, it.stock_minimo, it.stock_bajo);
      if (color === "rojo") criticos += 1;
      else if (color === "amarillo") bajos += 1;
    }

    // Compras: las cotizaciones adjudicadas son las que efectivamente compró.
    const compras = (cotizaciones || []).filter((c) =>
      String(c?.estado || "").toLowerCase().includes("adjudicada"),
    );
    const totalComprado = compras.reduce((acc, c) => acc + (Number(c.total_con_iva) || 0), 0);
    const ultimas = [...compras]
      .sort((a, b) => String(b.fecha_adjudicada || b.fecha || "").localeCompare(String(a.fecha_adjudicada || a.fecha || "")))
      .slice(0, 5);

    // Compras de los últimos 12 meses, para el mini gráfico.
    const porMes = new Map();
    const hoy = new Date();
    for (let i = 11; i >= 0; i--) {
      const d = new Date(hoy.getFullYear(), hoy.getMonth() - i, 1);
      porMes.set(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`, 0);
    }
    for (const c of compras) {
      const k = String(c.fecha_adjudicada || c.fecha || "").slice(0, 7);
      if (porMes.has(k)) porMes.set(k, porMes.get(k) + (Number(c.total_con_iva) || 0));
    }

    const pedidosAbiertos = (solicitudes || []).filter(
      (s) => !["pagado", "cancelado", "rechazado"].includes(String(s.flujo_estado || "")),
    );

    return {
      productos: conNombre.length,
      valor,
      unidades,
      criticos,
      bajos,
      totalComprado,
      compras: compras.length,
      ultimas,
      serie: [...porMes.entries()],
      pedidosAbiertos: pedidosAbiertos.length,
    };
  }, [items, solicitudes, cotizaciones]);

  const maxSerie = Math.max(1, ...resumen.serie.map(([, v]) => v));

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14, marginBottom: 18 }}>
      {/* Lo que requiere acción va primero, no escondido entre los números.
          (2026-11-09) Pendientes y novedades en un solo bloque, siempre a la
          vista: reemplaza a las franjas sueltas de «observado» y «por pagar». */}
      <BloqueNotificacionesResumen puedeIr={puedeIr} />
      {conStock && resumen.criticos > 0 && (
        <div style={{ border: "1px solid #fecaca", background: "#fef2f2", borderRadius: 12, padding: "12px 16px", display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <AlertTriangle size={16} color="#b91c1c" />
          <span style={{ fontSize: 13, color: "#991b1b", fontWeight: 600 }}>
            {resumen.criticos} producto{resumen.criticos === 1 ? "" : "s"} en stock crítico
            {resumen.bajos > 0 ? ` y ${resumen.bajos} en stock bajo` : ""}.
          </span>
          {puedeIr("declaracion") && (
            <button type="button" onClick={() => onIrA?.("declaracion")} style={styles.btnSecundarioChico}>
              Revisar inventario
            </button>
          )}
        </div>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(190px, 100%), 1fr))", gap: 12 }}>
        {conStock && (<>
        <TarjetaResumen etiqueta="Valor del inventario" valor={fmtMoneda(resumen.valor)} detalle={`${resumen.unidades.toLocaleString("es-CL")} unidades declaradas`} color={TEAL} />
        <TarjetaResumen etiqueta="Artículos" valor={String(resumen.productos)} detalle={`${resumen.criticos} críticos · ${resumen.bajos} bajos`} color="#b45309" />
        </>)}
        <TarjetaResumen etiqueta="Total comprado" valor={fmtMoneda(resumen.totalComprado)} detalle={`${resumen.compras} compra${resumen.compras === 1 ? "" : "s"} registradas`} color="#15803d" />
        <TarjetaResumen etiqueta="Pedidos en curso" valor={String(resumen.pedidosAbiertos)} detalle="esperando aprobación, revisión o pago" color="#6d28d9" />
        {credito?.habilitado && (
          <TarjetaResumen
            etiqueta="Crédito disponible"
            valor={fmtMoneda(credito.disponible)}
            detalle={`de ${fmtMoneda(credito.cupo)}${credito.dias ? ` · ${credito.dias} días` : ""}`}
            color="#0369a1"
          />
        )}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(300px, 100%), 1fr))", gap: 14 }}>
        {/* Compras por mes: barras simples, sin librería */}
        <div style={{ background: "#fff", border: "1px solid #e2e8f0", borderRadius: 14, padding: "14px 16px" }}>
          <div style={{ fontSize: 13, fontWeight: 800, color: "#0f172a", marginBottom: 12 }}>Compras de los últimos 12 meses</div>
          {resumen.totalComprado === 0 ? (
            <div style={{ fontSize: 12.5, color: "#94a3b8" }}>Todavía no hay compras registradas.</div>
          ) : (
            <div style={{ display: "flex", alignItems: "flex-end", gap: 5, height: 110 }}>
              {resumen.serie.map(([k, v]) => (
                <div key={k} style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", alignItems: "center", gap: 4 }} title={`${k}: ${fmtMoneda(v)}`}>
                  <div
                    style={{
                      width: "100%",
                      height: `${Math.max(2, (v / maxSerie) * 86)}px`,
                      background: v > 0 ? TEAL : "#e2e8f0",
                      borderRadius: "4px 4px 0 0",
                    }}
                  />
                  <span style={{ fontSize: 9, color: "#94a3b8", whiteSpace: "nowrap" }}>{k.slice(5)}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Últimas compras */}
        <div style={{ background: "#fff", border: "1px solid #e2e8f0", borderRadius: 14, padding: "14px 16px" }}>
          <div style={{ fontSize: 13, fontWeight: 800, color: "#0f172a", marginBottom: 10 }}>Últimas compras</div>
          {resumen.ultimas.length === 0 ? (
            <div style={{ fontSize: 12.5, color: "#94a3b8" }}>Aún no registramos compras a tu nombre.</div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {resumen.ultimas.map((c) => (
                <div key={c.id} style={{ display: "flex", justifyContent: "space-between", gap: 10, fontSize: 12.5, borderBottom: "1px solid #f1f5f9", paddingBottom: 6 }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 700, color: "#0f172a", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {c.id_licitacion || `Cotización ${c.id}`}
                    </div>
                    <div style={{ fontSize: 11, color: "#94a3b8" }}>
                      {String(c.fecha_adjudicada || c.fecha || "").slice(0, 10).split("-").reverse().join("-")}
                    </div>
                  </div>
                  <strong style={{ color: "#0f172a", whiteSpace: "nowrap" }}>{fmtMoneda(c.total_con_iva)}</strong>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function TarjetaResumen({ etiqueta, valor, detalle, color }) {
  return (
    <div style={{ background: "#fff", border: "1px solid #e2e8f0", borderTop: `3px solid ${color}`, borderRadius: 12, padding: "13px 15px", minWidth: 0 }}>
      <div style={{ fontSize: 10.5, fontWeight: 800, textTransform: "uppercase", letterSpacing: ".04em", color: "#94a3b8" }}>{etiqueta}</div>
      <div style={{ fontSize: "clamp(18px, 5vw, 23px)", fontWeight: 800, color: "#0f172a", lineHeight: 1.15, overflowWrap: "anywhere" }}>{valor}</div>
      <div style={{ fontSize: 11, color: "#64748b", marginTop: 2 }}>{detalle}</div>
    </div>
  );
}

/* Etapas del pedido tal como las ve el cliente (2026-09-16). */
/* (2026-11-09) Con las etapas intermedias el cliente sabe si alguien ya está
   en su pedido o si Amsodent le hizo una pregunta que espera respuesta.
   «Cotización enviada» se retiró esa misma noche: el cliente no valida la
   cotización (la acepta pagando), así que con ella el pedido sigue «En
   revisión». Un pedido que aún la tenga guardada se muestra en revisión. */
const FLUJO_CLIENTE = {
  pendiente_aprobacion: { label: "Espera tu aprobación", color: "#b45309", bg: "#fef3c7" },
  aprobado_cliente: { label: "Recibido por Amsodent", color: "#0369a1", bg: "#e0f2fe" },
  en_revision: { label: "En revisión", color: "#0f766e", bg: "#ccfbf1" },
  observado: { label: "Requiere tu respuesta", color: "#c2410c", bg: "#ffedd5" },
  validado_plataforma: { label: "Listo para pagar", color: "#6d28d9", bg: "#ede9fe" },
  pagado: { label: "Pagado", color: "#15803d", bg: "#dcfce7" },
  rechazado: { label: "Rechazado", color: "#b91c1c", bg: "#fee2e2" },
  cancelado: { label: "Cancelado", color: "#475569", bg: "#f1f5f9" },
};

function PanelMisSolicitudes({ solicitudes, cotizacionesHist = [], cargando, onSolicitarNueva, esAdminPortal = true, onRecargar, setToast, onIrAExplorador, abrirPedidoId = null, onPedidoAbierto }) {
  const [expandidaId, setExpandidaId] = useState(abrirPedidoId ?? null);
  /* (2026-11-09) Llegó por el link de pago del correo o por un aviso: se
     despliega ese pedido y se baja hasta él, una sola vez. */
  useEffect(() => {
    if (!abrirPedidoId || cargando) return;
    if (!(solicitudes || []).some((s) => Number(s.id) === Number(abrirPedidoId))) return;
    setExpandidaId(Number(abrirPedidoId));
    setTimeout(() => document.getElementById(`pedido-cliente-${abrirPedidoId}`)?.scrollIntoView({ behavior: "smooth", block: "start" }), 120);
    onPedidoAbierto?.();
    // Solo cuando cambia el pedido pedido o termina de cargar la lista.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [abrirPedidoId, cargando, solicitudes]);
  // Mismo carrito que el Explorador: modificar un pedido lo carga ahi.
  const [, escribirCarrito] = useCarritoPortal();
  /* (2026-10-01) Ejecutivo asignado al cliente. Se pide una vez: es el mismo
     para todos sus pedidos. Si no tiene vendedor asignado o el vendedor no
     tiene celular cargado, viene null y no se muestra nada. */
  const [ejecutivo, setEjecutivo] = useState(null);
  useEffect(() => {
    apiRequest("/stock-clientes/mi-ejecutivo").then(setEjecutivo).catch(() => setEjecutivo(null));
  }, []);
  const [trabajando, setTrabajando] = useState(null); // id del pedido en curso
  // Cupo de crédito del cliente (punto 29). Si no tiene, no se muestra nada.
  const [credito, setCredito] = useState(null);
  useEffect(() => {
    apiRequest("/stock-clientes/mi-credito").then(setCredito).catch(() => setCredito(null));
  }, []);

  /* (2026-11-09) Amsodent dejó una observación (sin stock, reemplazo, dato que
     falta) y el administrador acepta seguir con el pedido tal como está, con
     un comentario opcional. Si prefiere cambiar productos, usa «Modificar». */
  const [porAceptarObs, setPorAceptarObs] = useState(null); // { pedido, comentario }
  async function aceptarObservacion(s, comentario) {
    setPorAceptarObs(null);
    setTrabajando(s.id);
    try {
      const r = await apiRequest(`/stock-clientes/mis-solicitudes/${s.id}/aceptar-observacion`, {
        method: "POST",
        body: JSON.stringify({ respuesta: String(comentario || "").trim() }),
      });
      setToast?.({ type: "success", titulo: "Seguimos con tu pedido", mensaje: r?.mensaje || "Amsodent retoma la revisión." });
      onRecargar?.();
    } catch (e) {
      setToast?.({ type: "error", titulo: "No se pudo responder", mensaje: e?.message || "Intenta nuevamente." });
    } finally {
      setTrabajando(null);
    }
  }

  // (2026-11-05) Se confirma con la ventana del portal, no con el diálogo del navegador.
  const [porPagarCredito, setPorPagarCredito] = useState(null);
  async function pagarConCredito(s) {
    setPorPagarCredito(null);
    setTrabajando(s.id);
    try {
      const r = await apiRequest(`/stock-clientes/mis-solicitudes/${s.id}/pagar-credito`, { method: "POST" });
      setToast?.({
        type: "success",
        titulo: "Pedido cerrado con crédito",
        mensaje: r?.mensaje || "Tienen un plazo de 48 a 72 hrs para despachar el pedido.",
      });
      apiRequest("/stock-clientes/mi-credito").then(setCredito).catch(() => {});
      onRecargar?.();
    } catch (e) {
      setToast?.({ type: "error", titulo: "No se pudo pagar con crédito", mensaje: e?.message || "Intenta nuevamente." });
    } finally {
      setTrabajando(null);
    }
  }

  /* (2026-09-24) Sobre la cotizacion recibida: pedir cambios. Pasa por el
     carrito, cargado con los productos que el pedido ya tiene, para que el
     cliente agregue o saque como en una compra. (2026-11-09) «Darla por
     buena» se retiró: no movía el pedido; la acepta pagando. */
  function modificarCotizacion(s) {
    cargarPedidoEnCarrito(s, escribirCarrito);
    onIrAExplorador?.();
    setToast?.({
      type: "info",
      titulo: `Modificando el pedido N° ${s.id}`,
      mensaje: "Tus productos estan en el carrito. Agrega o saca lo que necesites y confirma para enviarnos los cambios.",
    });
  }

  /* Punto 9: el administrador de la cuenta aprueba el pedido (desde el
     2026-11-09 todos, también los que él mismo envía). Punto 15: recién ahí
     le prometemos 24-48 hrs. */
  async function aprobar(s) {
    setTrabajando(s.id);
    try {
      const r = await apiRequest(`/stock-clientes/mis-solicitudes/${s.id}/aprobar`, { method: "POST" });
      setToast?.({
        type: "success",
        titulo: "Pedido aprobado",
        mensaje: r?.mensaje || "Se revisará tu solicitud, en un plazo de 24-48 hrs.",
      });
      onRecargar?.();
    } catch (e) {
      setToast?.({ type: "error", titulo: "No se pudo aprobar", mensaje: e?.message || "Intenta nuevamente." });
    } finally {
      setTrabajando(null);
    }
  }

  /* Punto 13, desde el 2026-11-09: el pago va por el link fijo de Webpay de
     Amsodent (LINK_PAGO_WEBPAY), que se abre en otra pestaña desde el botón
     del pedido. Transbank no avisa de vuelta, así que el cliente informa que
     pagó y Amsodent lo registra al verlo en Transbank. La integración por API
     (token + retorno) sigue en el backend para cuando llegue la llave de
     producción. */
  const [porInformarPago, setPorInformarPago] = useState(null); // { pedido, nota }
  async function informarPago(s, nota) {
    setTrabajando(s.id);
    try {
      const r = await apiRequest(`/stock-clientes/mis-solicitudes/${s.id}/informar-pago`, {
        method: "POST",
        body: JSON.stringify({ nota: String(nota || "").trim() }),
      });
      setPorInformarPago(null);
      setToast?.({
        type: "success",
        titulo: "Confirmación recibida",
        mensaje: r?.mensaje || "Amsodent verificará la transacción y te avisará cuando el pago quede acreditado.",
      });
      onRecargar?.();
    } catch (e) {
      setToast?.({ type: "error", titulo: "No pudimos registrar tu aviso", mensaje: e?.message || "Intenta nuevamente." });
    } finally {
      setTrabajando(null);
    }
  }

  // Punto 17: SOS — el cliente pide que se despache dentro de 24 hrs.
  async function pedirSos(s) {
    const motivo = window.prompt("SOS: pedir que el despacho salga dentro de 24 hrs.\n¿Por qué es urgente?", "");
    if (motivo === null) return;
    setTrabajando(s.id);
    try {
      await apiRequest(`/stock-clientes/mis-solicitudes/${s.id}/sos`, {
        method: "POST",
        body: JSON.stringify({ motivo }),
      });
      setToast?.({ type: "success", titulo: "SOS enviado", mensaje: "Avisamos a nuestro equipo que este pedido es urgente." });
      onRecargar?.();
    } catch (e) {
      setToast?.({ type: "error", titulo: "No se pudo enviar el SOS", mensaje: e?.message || "Intenta nuevamente." });
    } finally {
      setTrabajando(null);
    }
  }

  if (cargando) {
    return (
      <div style={{ textAlign: "center", padding: 40, color: "#64748b", fontSize: 13 }}>
        Cargando sus cotizaciones…
      </div>
    );
  }

  const haySol = solicitudes && solicitudes.length > 0;
  const hayHist = cotizacionesHist && cotizacionesHist.length > 0;

  if (!haySol && !hayHist) {
    return (
      <div style={solStyles.vacioCard}>
        <div style={solStyles.vacioIcono}>
          <FileSpreadsheet size={28} />
        </div>
        <div style={solStyles.vacioTitulo}>Aún no hay cotizaciones</div>
        <div style={solStyles.vacioMensaje}>
          Cuando solicite una cotización desde la sección "Gestión de Stock" —o
          nuestro equipo genere una a su nombre— aparecerá aquí con su estado de
          seguimiento.
        </div>
        <button
          type="button"
          onClick={onSolicitarNueva}
          style={solStyles.btnPrimario}
          className="btn-hover"
        >
          <FileSpreadsheet size={14} /> Solicitar mi primera cotización
        </button>
      </div>
    );
  }

  return (
    <div style={solStyles.lista}>
      {hayHist && <HistorialCotizacionesCliente cotizaciones={cotizacionesHist} />}

      {haySol && (
        <div style={{ fontSize: 12, fontWeight: 700, color: "#0f766e", textTransform: "uppercase", letterSpacing: ".06em", margin: "6px 2px 0" }}>
          Solicitudes de cotización de stock
        </div>
      )}

      {(solicitudes || []).map((s) => {
        const expandida = expandidaId === s.id;
        const items = Array.isArray(s.items) ? s.items : [];
        const estado = ESTADOS_SOLICITUD[s.estado] || ESTADOS_SOLICITUD.pendiente;
        return (
          <div key={s.id} id={`pedido-cliente-${s.id}`} style={solStyles.card}>
            <button
              type="button"
              onClick={() => setExpandidaId(expandida ? null : s.id)}
              style={solStyles.cardHeader}
            >
              <div style={solStyles.cardHeaderIzq}>
                <span
                  style={{
                    ...solStyles.estadoBadge,
                    background: estado.bg,
                    color: estado.color,
                    border: `1px solid ${estado.borde}`,
                  }}
                >
                  {estado.label}
                </span>
                <div style={{ minWidth: 0 }}>
                  <div style={solStyles.cardTitulo}>
                    Solicitud #{s.id}
                    <span style={solStyles.cardSeparador}>·</span>
                    <span style={solStyles.cardFecha}>
                      {fmtFechaHora(s.created_at)}
                    </span>
                  </div>
                  <div style={solStyles.cardSub}>
                    {items.length} producto{items.length === 1 ? "" : "s"} solicitado
                    {items.length === 1 ? "" : "s"}
                  </div>
                </div>
              </div>
              <ChevronIcon abierto={expandida} />
            </button>

            {expandida && (
              <div style={solStyles.cardBody}>
                {ejecutivo?.whatsapp && (
                  <ContactoEjecutivo ejecutivo={ejecutivo} pedidoId={s.id} />
                )}
                <BloqueFlujoPedido
                  pedido={s}
                  esAdminPortal={esAdminPortal}
                  trabajando={trabajando === s.id}
                  credito={credito}
                  onAprobar={() => aprobar(s)}
                  onModificar={() => modificarCotizacion(s)}
                  onInformarPago={() => setPorInformarPago({ pedido: s, nota: "" })}
                  onPagarCredito={() => setPorPagarCredito(s)}
                  onSos={() => pedirSos(s)}
                  onAceptarObservacion={(comentario) => setPorAceptarObs({ pedido: s, comentario })}
                />
                {items.length > 0 && (
                  <div style={solStyles.tablaWrap}>
                    <table style={solStyles.tabla}>
                      <thead>
                        <tr>
                          <th style={solStyles.th}>Producto</th>
                          <th style={{ ...solStyles.th, textAlign: "right" }}>
                            Cantidad
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {items.map((it, idx) => {
                          const unidad = it.unidad ? ` ${it.unidad}` : "";
                          return (
                            <tr key={idx}>
                              <td style={solStyles.td}>{it.nombre}</td>
                              <td
                                style={{
                                  ...solStyles.td,
                                  textAlign: "right",
                                  fontWeight: 700,
                                  fontVariantNumeric: "tabular-nums",
                                }}
                              >
                                {it.cantidad}
                                {unidad}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}

                {s.nota && (
                  <div style={solStyles.notaBloque}>
                    <div style={solStyles.notaLabel}>Su comentario</div>
                    <div style={solStyles.notaTexto}>{s.nota}</div>
                  </div>
                )}

                {(s.contacto_email || s.contacto_telefono) && (
                  <div style={solStyles.contacto}>
                    {s.contacto_email && (
                      <span>
                        <strong>Correo:</strong> {s.contacto_email}
                      </span>
                    )}
                    {s.contacto_telefono && (
                      <span>
                        <strong>Tel:</strong> {s.contacto_telefono}
                      </span>
                    )}
                  </div>
                )}

                {s.estado === "respondida" && s.respondida_at && !s.cotizacion && (
                  <div style={solStyles.respondidaInfo}>
                    Respondida el {fmtFechaHora(s.respondida_at)}
                  </div>
                )}

                {s.cotizacion && (
                  <CotizacionGenerada
                    solicitud={s}
                  />
                )}

                <HiloMensajesCliente solicitudId={s.id} />
              </div>
            )}
          </div>
        );
      })}
      {porPagarCredito && (
        <ConfirmarPortal
          tono="ok"
          titulo="Cerrar el pedido con crédito"
          mensaje={<>¿Cerrar el pedido N° <strong>{porPagarCredito.id}</strong> por <strong>{fmtMoneda(porPagarCredito.monto_total)}</strong> con tu línea de crédito?</>}
          detalle="El monto se descuenta de tu cupo disponible."
          textoConfirmar="Cerrar con crédito"
          onConfirmar={() => pagarConCredito(porPagarCredito)}
          onCancelar={() => setPorPagarCredito(null)}
        />
      )}
      {porInformarPago && (
        <ConfirmarPortal
          tono="ok"
          titulo="Confirmar pago"
          mensaje={
            <>
              Confirma que realizaste el pago de <strong>{fmtMoneda(porInformarPago.pedido.monto_total)}</strong> del
              pedido N° <strong>{porInformarPago.pedido.id}</strong> en Webpay.
              <input
                type="text"
                value={porInformarPago.nota}
                onChange={(e) => setPorInformarPago((prev) => (prev ? { ...prev, nota: e.target.value } : prev))}
                placeholder="Código de autorización o comentario (opcional)"
                maxLength={300}
                style={{ display: "block", width: "100%", marginTop: 10, padding: "8px 10px", border: "1px solid #cbd5e1", borderRadius: 8, fontSize: 13, fontFamily: "inherit" }}
              />
            </>
          }
          detalle="Amsodent verificará la transacción en Webpay y te avisará cuando el pago quede acreditado."
          textoConfirmar="Confirmar pago"
          textoOcupado="Enviando…"
          ocupado={trabajando === porInformarPago.pedido.id}
          onConfirmar={() => informarPago(porInformarPago.pedido, porInformarPago.nota)}
          onCancelar={() => setPorInformarPago(null)}
        />
      )}
      {porAceptarObs && (
        <ConfirmarPortal
          tono="ok"
          titulo="Continuar con el pedido"
          mensaje={<>¿Seguimos con el pedido N° <strong>{porAceptarObs.pedido.id}</strong> tal como está?</>}
          detalle={porAceptarObs.comentario ? `Tu comentario para Amsodent: «${porAceptarObs.comentario}»` : "Amsodent retoma la revisión y te avisa cuando quede listo para pagar."}
          textoConfirmar="Sí, continuar"
          textoOcupado="Enviando…"
          ocupado={trabajando === porAceptarObs.pedido.id}
          onConfirmar={() => aceptarObservacion(porAceptarObs.pedido, porAceptarObs.comentario)}
          onCancelar={() => setPorAceptarObs(null)}
        />
      )}
    </div>
  );
}

/* Bloque "cotización generada" + descarga de PDF en el portal del cliente.
   (2026-11-09) Aquí estaban «Validar cotización» y «Necesito modificarla».
   Validar no movía el pedido (el cliente creía haber avanzado y el pedido
   seguía igual), así que se retiró: la cotización se acepta pagándola cuando
   Amsodent confirma existencias. Modificar sigue en el bloque del flujo
   («Modificar pedido»), que estaba repetido aquí. */
function CotizacionGenerada({ solicitud }) {
  const [descargando, setDescargando] = useState(false);
  const [error, setError] = useState("");
  const cot = solicitud.cotizacion || {};

  const ESTADO_LABEL = {
    "En espera": "En preparación",
    "Pendiente Aprobación": "En revisión interna",
    "Pendiente Aprobación Peso": "En revisión interna",
    Adjudicada: "Aceptada / Adjudicada",
    Perdida: "No concretada",
    Desierta: "No concretada",
    Descartada: "Descartada",
    Cancelada: "Cancelada",
  };
  const estadoTxt = ESTADO_LABEL[cot.estado] || cot.estado || "En proceso";

  async function descargar() {
    setDescargando(true);
    setError("");
    try {
      const r = await apiRequest(`/stock-clientes/mis-solicitudes/${solicitud.id}/cotizacion`);
      if (!r?.datos) throw new Error("La cotización aún no está disponible.");
      await generarPDFcotizacion(r.datos);
    } catch (e) {
      setError(e?.message || "No se pudo descargar la cotización.");
    } finally {
      setDescargando(false);
    }
  }

  return (
    <div style={{ marginTop: 12, padding: "12px 14px", background: "#ecfdf5", border: "1px solid #a7f3d0", borderRadius: 12 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
        <div>
          <div style={{ fontSize: 13.5, fontWeight: 700, color: "#065f46" }}>
            ✅ Se generó una cotización basada en su solicitud
          </div>
          <div style={{ fontSize: 12, color: "#047857", marginTop: 2 }}>
            N° {cot.id_licitacion || `#${cot.id}`} · Estado: <strong>{estadoTxt}</strong>
          </div>
        </div>
        <button
          type="button"
          onClick={descargar}
          disabled={descargando}
          style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "8px 14px", background: "#047857", color: "#fff", border: "none", borderRadius: 999, fontSize: 12.5, fontWeight: 600, cursor: descargando ? "wait" : "pointer" }}
        >
          <FileDown size={14} /> {descargando ? "Generando…" : "Descargar PDF"}
        </button>
      </div>

      {error && <div style={{ fontSize: 11.5, color: "#b91c1c", marginTop: 6 }}>{error}</div>}
    </div>
  );
}

/* Hilo de mensajes (lado cliente) ligado a su solicitud/cotización. */
function HiloMensajesCliente({ solicitudId }) {
  const [mensajes, setMensajes] = useState([]);
  const [texto, setTexto] = useState("");
  const [cargando, setCargando] = useState(true);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState("");

  async function cargar() {
    setCargando(true);
    try {
      const data = await apiRequest(`/stock-clientes/mis-solicitudes/${solicitudId}/mensajes`);
      setMensajes(Array.isArray(data) ? data : []);
    } catch { /* */ } finally { setCargando(false); }
  }
  useEffect(() => { cargar(); /* eslint-disable-next-line */ }, [solicitudId]);

  async function enviar(e) {
    e?.preventDefault?.();
    const t = texto.trim();
    if (!t || enviando) return;
    setEnviando(true);
    setError("");
    try {
      await apiRequest(`/stock-clientes/mis-solicitudes/${solicitudId}/mensajes`, {
        method: "POST",
        body: JSON.stringify({ mensaje: t }),
      });
      setTexto("");
      await cargar();
    } catch (err) {
      setError(err?.message || "No se pudo enviar el mensaje.");
    } finally { setEnviando(false); }
  }

  return (
    <div style={{ marginTop: 12, border: "1px solid #e2e8f0", borderRadius: 12, padding: 12 }}>
      <div style={{ fontSize: 11, fontWeight: 700, color: "#475569", textTransform: "uppercase", letterSpacing: ".04em", marginBottom: 8, display: "flex", alignItems: "center", gap: 5 }}>
        <MessageCircle size={12} /> Comunicación con Amsodent
      </div>
      <div style={{ maxHeight: 220, overflowY: "auto", display: "flex", flexDirection: "column", gap: 6, marginBottom: 8 }}>
        {cargando ? (
          <div style={{ fontSize: 12, color: "#94a3b8" }}>Cargando…</div>
        ) : mensajes.length === 0 ? (
          <div style={{ fontSize: 12, color: "#94a3b8" }}>¿Necesita una modificación o tiene dudas? Escríbanos aquí.</div>
        ) : mensajes.map((m) => {
          const mio = m.autor_tipo === "cliente";
          return (
            <div key={m.id} style={{ alignSelf: mio ? "flex-end" : "flex-start", maxWidth: "85%", background: mio ? "#dbeafe" : "#f1f5f9", borderRadius: 10, padding: "6px 10px" }}>
              <div style={{ fontSize: 13, color: "#0f172a", whiteSpace: "pre-wrap" }}>{m.mensaje}</div>
              <div style={{ fontSize: 10, color: "#94a3b8", marginTop: 2 }}>{mio ? "Usted" : (m.autor_nombre || "Amsodent")} · {fmtFechaHora(m.created_at)}</div>
            </div>
          );
        })}
      </div>
      <form onSubmit={enviar} style={{ display: "flex", gap: 6 }}>
        <input
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          placeholder="Escriba un mensaje o solicite una modificación…"
          style={{ flex: 1, height: 36, padding: "0 10px", border: "1px solid #cbd5e1", borderRadius: 8, fontSize: 13, outline: "none" }}
        />
        <button type="submit" disabled={enviando || !texto.trim()} style={{ display: "inline-flex", alignItems: "center", gap: 5, padding: "0 14px", background: "#0ea5a4", color: "#fff", border: "none", borderRadius: 8, fontSize: 13, fontWeight: 600, cursor: "pointer" }}>
          <Send size={13} /> Enviar
        </button>
      </form>
      {error && <div style={{ fontSize: 11.5, color: "#b91c1c", marginTop: 6 }}>{error}</div>}
    </div>
  );
}

/* Bloque del flujo dentro del pedido, en el portal del cliente: en qué etapa
   va, qué falta y el botón de la acción que le toca a él. */
/* Contacto directo con el ejecutivo asignado (2026-10-01). Antes, para una
   duda sobre un pedido, el cliente tenia que buscar el telefono por fuera del
   portal. El mensaje va prellenado con el numero de pedido para que del otro
   lado no haya que preguntar de cual se trata. */
function ContactoEjecutivo({ ejecutivo, pedidoId }) {
  const texto = encodeURIComponent(
    `Hola ${String(ejecutivo.nombre || "").split(" ")[0]}, te escribo por el pedido N° ${pedidoId} del portal.`,
  );
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", border: "1px solid #e2e8f0", borderRadius: 12, padding: "10px 13px", marginBottom: 12, background: "#f8fafc" }}>
      {ejecutivo.avatar_url ? (
        <img src={ejecutivo.avatar_url} alt="" style={{ width: 34, height: 34, borderRadius: 999, objectFit: "cover" }} />
      ) : (
        <div style={{ width: 34, height: 34, borderRadius: 999, background: TEAL, color: "#fff", display: "grid", placeItems: "center", fontWeight: 800, fontSize: 13 }}>
          {String(ejecutivo.nombre || "?").trim().charAt(0).toUpperCase()}
        </div>
      )}
      <div style={{ flex: 1, minWidth: 140 }}>
        <div style={{ fontSize: 13, fontWeight: 700, color: "#0f172a" }}>{ejecutivo.nombre}</div>
        <div style={{ fontSize: 11.5, color: "#64748b" }}>{ejecutivo.cargo || "Tu ejecutivo de cuenta"}</div>
      </div>
      <a
        href={`https://wa.me/${ejecutivo.whatsapp}?text=${texto}`}
        target="_blank"
        rel="noopener noreferrer"
        style={{ display: "inline-flex", alignItems: "center", gap: 6, background: "#25D366", color: "#fff", borderRadius: 999, padding: "7px 14px", fontSize: 12.5, fontWeight: 700, textDecoration: "none", whiteSpace: "nowrap" }}
      >
        <MessageCircle size={14} /> Escribir por WhatsApp
      </a>
    </div>
  );
}

/* (2026-11-09) Página de pago de Amsodent en Webpay. El cliente escribe ahí
   el monto; mientras Transbank no entregue la llave de producción de la API,
   todos los pedidos se pagan por este link. */
const LINK_PAGO_WEBPAY = "https://www.webpay.cl/company/166477?utm_source=transbank&utm_medium=portal3.0&utm_campaign=link_portal";

function BloqueFlujoPedido({ pedido, esAdminPortal, trabajando, credito, onAprobar, onModificar, onInformarPago, onPagarCredito, onSos, onAceptarObservacion }) {
  // (2026-11-09) «cotizacion_enviada» se retiró: el pedido que la tenga va en revisión.
  const crudo = String(pedido?.flujo_estado || "");
  const estado = crudo === "cotizacion_enviada" ? "en_revision" : crudo;
  // El cliente ya avisó que pagó por Webpay: falta que Amsodent lo registre.
  const pagoInformado = estado === "validado_plataforma" && pedido?.pago_estado === "informado";
  const informadoAt = pedido?.pago_detalle?.informado_at || null;
  // Comentario opcional al responder una observación (2026-11-09).
  const [comentario, setComentario] = useState("");
  // Sin flujo (migración pendiente o pedido antiguo) no se muestra nada.
  if (!estado || !FLUJO_CLIENTE[estado]) return null;
  const m = FLUJO_CLIENTE[estado];
  const disponibilidad = Array.isArray(pedido.disponibilidad) ? pedido.disponibilidad : [];
  const faltantes = disponibilidad.filter((d) => Number(d.cantidad_disponible) < Number(d.cantidad_solicitada));
  const quienRevisa = pedido.revision_por ? String(pedido.revision_por).split("@")[0] : "";

  return (
    <div style={{ border: "1px solid #e2e8f0", borderRadius: 12, padding: "12px 14px", marginBottom: 12, background: "#f8fafc" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <span style={{ fontSize: 11, fontWeight: 800, padding: "3px 10px", borderRadius: 999, background: m.bg, color: m.color }}>
          {m.label}
        </span>
        {pedido.sos && (
          <span style={{ fontSize: 11, fontWeight: 800, color: "#b91c1c" }}>⚡ SOS · despacho en 24 hrs</span>
        )}
      </div>

      {estado === "pendiente_aprobacion" && (
        <p style={{ fontSize: 12.5, color: "#475569", margin: "8px 0 0", lineHeight: 1.5 }}>
          {/* (2026-11-09) Solo llegan aquí los pedidos que arma un asistente: el
              del administrador va directo a Amsodent. Aprobar es enviarlo, no
              aceptar una cotización (esa se acepta cuando llega). */}
          {esAdminPortal
            ? `${pedido.creado_por_email ? `${String(pedido.creado_por_email).split("@")[0]} armó este pedido` : "Este pedido lo armó un usuario de tu cuenta"}. Revísalo y apruébalo para enviarlo a Amsodent, que te responderá con la cotización.`
            : "Este pedido está esperando la aprobación del administrador de la cuenta, que lo envía a Amsodent."}
        </p>
      )}
      {estado === "aprobado_cliente" && (
        <p style={{ fontSize: 12.5, color: "#475569", margin: "8px 0 0", lineHeight: 1.5 }}>
          Recibimos tu pedido. Se revisará tu solicitud, en un plazo de 24-48 hrs.
        </p>
      )}
      {estado === "en_revision" && (pedido.cotizacion || pedido.licitacion_id ? (
        /* (2026-11-09) Con la cotización ya enviada no se le pide nada: la
           acepta pagando cuando Amsodent confirma existencias. */
        <p style={{ fontSize: 12.5, color: "#475569", margin: "8px 0 0", lineHeight: 1.5 }}>
          Te enviamos la cotización de tu pedido (más abajo). Estamos confirmando existencias para
          habilitarte el pago{esAdminPortal ? "; si necesitas cambiar algo, usa «Modificar pedido»." : "."}
        </p>
      ) : (
        <p style={{ fontSize: 12.5, color: "#475569", margin: "8px 0 0", lineHeight: 1.5 }}>
          {quienRevisa ? `${quienRevisa} de Amsodent` : "Amsodent"} está revisando tu pedido
          {pedido.revision_iniciada_at ? ` desde el ${fmtFechaHora(pedido.revision_iniciada_at)}` : ""}.
          {pedido.observacion_respondida_at ? " Gracias por tu respuesta: seguimos con la revisión." : " Te respondemos dentro de 24-48 hrs."}
        </p>
      ))}
      {estado === "observado" && (
        <div style={{ margin: "8px 0 0", border: "1px solid #fed7aa", background: "#fff7ed", borderRadius: 10, padding: "10px 12px" }}>
          <div style={{ fontSize: 12.5, fontWeight: 800, color: "#9a3412" }}>Amsodent necesita tu respuesta para seguir</div>
          <div style={{ fontSize: 12.5, color: "#475569", marginTop: 4, whiteSpace: "pre-wrap", lineHeight: 1.5 }}>
            {pedido.observacion_texto || "Revisa el hilo de mensajes del pedido."}
          </div>
          {esAdminPortal ? (
            <>
              <textarea
                value={comentario}
                onChange={(e) => setComentario(e.target.value)}
                placeholder="Comentario para Amsodent (opcional)"
                rows={2}
                style={{ width: "100%", marginTop: 8, padding: "8px 10px", border: "1px solid #fed7aa", borderRadius: 8, fontSize: 12.5, fontFamily: "inherit", resize: "vertical", background: "#fff" }}
              />
              <p style={{ fontSize: 11.5, color: "#9a3412", margin: "6px 0 0" }}>
                Puedes continuar con el pedido tal como está o modificar los productos desde el carrito.
              </p>
            </>
          ) : (
            <p style={{ fontSize: 11.5, color: "#9a3412", margin: "6px 0 0" }}>La responde el administrador de la cuenta.</p>
          )}
        </div>
      )}
      {estado === "rechazado" && (
        <div style={{ margin: "8px 0 0", fontSize: 12.5, color: "#991b1b", lineHeight: 1.5 }}>
          No pudimos seguir con este pedido{pedido.rechazado_at ? ` (${fmtFechaHora(pedido.rechazado_at)})` : ""}.
          {pedido.rechazo_motivo && <div style={{ color: "#475569", marginTop: 4, whiteSpace: "pre-wrap" }}>{pedido.rechazo_motivo}</div>}
          <div style={{ marginTop: 4 }}>Si quieres, arma un pedido nuevo o escríbenos en el hilo del pedido.</div>
        </div>
      )}
      {estado === "cancelado" && (
        <p style={{ fontSize: 12.5, color: "#475569", margin: "8px 0 0", lineHeight: 1.5 }}>Este pedido fue cancelado.</p>
      )}
      {estado === "validado_plataforma" && (
        <div style={{ margin: "8px 0 0" }}>
          <p style={{ fontSize: 12.5, color: "#475569", margin: 0, lineHeight: 1.5 }}>
            Confirmamos las existencias de tu pedido. Total a pagar:{" "}
            <strong style={{ color: "#0f172a" }}>{fmtMoneda(pedido.monto_total)}</strong> (IVA incluido).
          </p>
          {disponibilidad.length > 0 && (
            <ul style={{ margin: "8px 0 0", paddingLeft: 18, fontSize: 12, color: "#475569", lineHeight: 1.6 }}>
              {disponibilidad.map((d, i) => (
                <li key={i} style={{ color: Number(d.cantidad_disponible) < Number(d.cantidad_solicitada) ? "#b45309" : undefined }}>
                  {d.nombre}: {d.cantidad_disponible} de {d.cantidad_solicitada}
                  {/* (2026-11-09) Desde la validación con precios sugeridos, el unitario es neto. */}
                  {d.precio_unitario ? ` · ${fmtMoneda(d.precio_unitario)} c/u + IVA` : ""}
                  {d.nota ? ` — ${d.nota}` : ""}
                </li>
              ))}
            </ul>
          )}
          {faltantes.length > 0 && (
            <p style={{ fontSize: 11.5, color: "#b45309", margin: "6px 0 0" }}>
              {faltantes.length} producto{faltantes.length === 1 ? "" : "s"} sin stock completo: el monto
              considera solo lo disponible.
            </p>
          )}
          {pagoInformado ? (
            <div style={{ margin: "8px 0 0", border: "1px solid #ddd6fe", background: "#f5f3ff", borderRadius: 10, padding: "9px 12px", fontSize: 12.5, color: "#5b21b6", lineHeight: 1.5 }}>
              <strong>Confirmaste el pago{informadoAt ? ` el ${fmtFechaHora(informadoAt)}` : ""}.</strong>{" "}
              Amsodent está verificando la transacción en Webpay y te avisará cuando el pago quede acreditado.
            </div>
          ) : esAdminPortal && (
            <ol style={{ margin: "8px 0 0", paddingLeft: 18, fontSize: 12, color: "#475569", lineHeight: 1.6 }}>
              <li>Presiona <strong>Pagar con Webpay</strong>: la página de pago de Amsodent se abre en otra pestaña.</li>
              <li>
                Escribe el monto exacto: <strong style={{ color: "#0f172a" }}>{fmtMoneda(pedido.monto_total)}</strong>. Si
                te pide una descripción, pon <strong>Pedido N° {pedido.id}</strong>.
              </li>
              <li>Al terminar, vuelve a esta página y presiona <strong>Confirmar pago</strong> para que verifiquemos la transacción.</li>
            </ol>
          )}
        </div>
      )}
      {estado === "pagado" && (
        <p style={{ fontSize: 12.5, color: "#15803d", margin: "8px 0 0", lineHeight: 1.5, fontWeight: 600 }}>
          Pago recibido. Tienen un plazo de 48 a 72 hrs para despachar el pedido.
        </p>
      )}

      <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
        {estado === "pendiente_aprobacion" && esAdminPortal && (
          <button type="button" onClick={onAprobar} disabled={trabajando} style={{ ...styles.btnPrimarioChico, opacity: trabajando ? 0.6 : 1 }}>
            {trabajando ? "Enviando…" : "Aprobar y enviar a Amsodent"}
          </button>
        )}
        {estado === "validado_plataforma" && esAdminPortal && !pagoInformado && (
          <>
            <a
              href={LINK_PAGO_WEBPAY}
              target="_blank"
              rel="noopener noreferrer"
              style={{ ...styles.btnPrimarioChico, textDecoration: "none" }}
            >
              Pagar {fmtMoneda(pedido.monto_total)} con Webpay ↗
            </a>
            <button type="button" onClick={onInformarPago} disabled={trabajando} style={{ ...styles.btnSecundarioChico, opacity: trabajando ? 0.6 : 1 }}>
              {trabajando ? "Enviando…" : "Confirmar pago"}
            </button>
          </>
        )}
        {/* (2026-11-09) Responder la observación: seguir tal como está. */}
        {estado === "observado" && esAdminPortal && (
          <button type="button" onClick={() => onAceptarObservacion?.(comentario)} disabled={trabajando} style={{ ...styles.btnPrimarioChico, opacity: trabajando ? 0.6 : 1 }}>
            {trabajando ? "Enviando…" : "Continuar con el pedido"}
          </button>
        )}
        {["validado_plataforma", "observado", "en_revision", "aprobado_cliente", "pendiente_aprobacion"].includes(estado) && esAdminPortal && (
          <button type="button" onClick={onModificar} disabled={trabajando} style={styles.btnSecundarioChico} title="Cambiar los productos de este pedido desde el carrito">
            Modificar pedido
          </button>
        )}
        {/* Crédito (punto 29): solo si el cliente lo tiene habilitado y el
            cupo disponible alcanza para este pedido. */}
        {estado === "validado_plataforma" && esAdminPortal && credito?.habilitado && !pagoInformado && (
          <button
            type="button"
            onClick={onPagarCredito}
            disabled={trabajando || Number(pedido.monto_total || 0) > Number(credito.disponible || 0)}
            style={{
              ...styles.btnSecundarioChico,
              opacity: trabajando || Number(pedido.monto_total || 0) > Number(credito.disponible || 0) ? 0.55 : 1,
            }}
            title={
              Number(pedido.monto_total || 0) > Number(credito.disponible || 0)
                ? `Tu crédito disponible (${fmtMoneda(credito.disponible)}) no alcanza para este pedido`
                : `Crédito disponible: ${fmtMoneda(credito.disponible)}${credito.dias ? ` · ${credito.dias} días de plazo` : ""}`
            }
          >
            Pagar con crédito
          </button>
        )}
        {estado === "validado_plataforma" && !esAdminPortal && (
          <span style={{ fontSize: 12, color: "#b45309" }}>
            El pago lo realiza el administrador de la cuenta.
          </span>
        )}
        {estado !== "pagado" && estado !== "cancelado" && estado !== "rechazado" && !pedido.sos && (
          <button type="button" onClick={onSos} disabled={trabajando} style={styles.btnSecundarioChico} title="Pedir despacho dentro de 24 hrs">
            Necesito SOS (24 h)
          </button>
        )}
      </div>
    </div>
  );
}

const ESTADOS_SOLICITUD = {
  pendiente: {
    label: "Pendiente",
    color: "#b45309",
    bg: "#fef3c7",
    borde: "rgba(245,158,11,0.30)",
  },
  respondida: {
    label: "Respondida",
    color: "#15803d",
    bg: "#dcfce7",
    borde: "rgba(34,197,94,0.30)",
  },
  cancelada: {
    label: "Cancelada",
    color: "#64748b",
    bg: "#f1f5f9",
    borde: "rgba(100,116,139,0.30)",
  },
};

function ChevronIcon({ abierto }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="#94a3b8"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{
        transform: abierto ? "rotate(180deg)" : "none",
        transition: "transform .2s ease",
        flexShrink: 0,
      }}
    >
      <polyline points="6 9 12 15 18 9" />
    </svg>
  );
}

const solStyles = {
  lista: { display: "flex", flexDirection: "column", gap: 12 },
  card: {
    background: "#fff",
    border: "1px solid #e2e8f0",
    borderRadius: 14,
    overflow: "hidden",
    boxShadow: "0 2px 8px rgba(15,23,42,0.04)",
  },
  cardHeader: {
    width: "100%",
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    padding: "14px 18px",
    background: "transparent",
    border: "none",
    cursor: "pointer",
    gap: 14,
    textAlign: "left",
  },
  cardHeaderIzq: {
    display: "flex",
    alignItems: "center",
    gap: 14,
    minWidth: 0,
    flex: 1,
  },
  estadoBadge: {
    display: "inline-block",
    padding: "4px 12px",
    borderRadius: 999,
    fontSize: 11,
    fontWeight: 700,
    textTransform: "uppercase",
    letterSpacing: 0.5,
    flexShrink: 0,
  },
  cardTitulo: {
    fontSize: 14,
    fontWeight: 700,
    color: "#0f172a",
    display: "flex",
    alignItems: "center",
    gap: 6,
    flexWrap: "wrap",
  },
  cardSeparador: { color: "#cbd5e1", fontWeight: 400 },
  cardFecha: { fontSize: 12.5, fontWeight: 500, color: "#64748b" },
  cardSub: { fontSize: 12, color: "#94a3b8", marginTop: 2 },

  cardBody: {
    padding: "0 18px 18px",
    display: "flex",
    flexDirection: "column",
    gap: 12,
  },
  tablaWrap: {
    border: "1px solid #f1f5f9",
    borderRadius: 10,
    overflow: "hidden",
  },
  tabla: { width: "100%", borderCollapse: "collapse" },
  th: {
    textAlign: "left",
    padding: "9px 12px",
    fontSize: 10.5,
    fontWeight: 700,
    color: "#64748b",
    textTransform: "uppercase",
    letterSpacing: 0.5,
    background: "#f8fafc",
    borderBottom: "1px solid #f1f5f9",
  },
  td: {
    padding: "9px 12px",
    borderBottom: "1px solid #f8fafc",
    fontSize: 13,
    color: "#0f172a",
  },
  notaBloque: {
    padding: 12,
    background: "#f8fafc",
    borderRadius: 10,
    border: "1px solid #f1f5f9",
  },
  notaLabel: {
    fontSize: 10.5,
    fontWeight: 700,
    color: "#64748b",
    textTransform: "uppercase",
    letterSpacing: 0.5,
    marginBottom: 4,
  },
  notaTexto: {
    fontSize: 13,
    color: "#334155",
    lineHeight: 1.5,
    whiteSpace: "pre-wrap",
  },
  contacto: {
    display: "flex",
    gap: 16,
    flexWrap: "wrap",
    fontSize: 12.5,
    color: "#475569",
  },
  respondidaInfo: {
    fontSize: 12,
    color: "#15803d",
    fontWeight: 600,
    background: "#dcfce7",
    padding: "8px 12px",
    borderRadius: 8,
    border: "1px solid rgba(34,197,94,0.20)",
  },
  vacioCard: {
    background: "#fff",
    border: "1px dashed #cbd5e1",
    borderRadius: 14,
    padding: "40px 24px",
    textAlign: "center",
  },
  vacioIcono: {
    width: 60,
    height: 60,
    borderRadius: "50%",
    background: "#f0fdfa",
    color: TEAL,
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 14,
  },
  vacioTitulo: {
    fontSize: 16,
    fontWeight: 700,
    color: "#0f172a",
    marginBottom: 6,
  },
  vacioMensaje: {
    fontSize: 13,
    color: "#64748b",
    maxWidth: 380,
    margin: "0 auto 18px",
    lineHeight: 1.5,
  },
  btnPrimario: {
    display: "inline-flex",
    alignItems: "center",
    gap: 8,
    background: `linear-gradient(135deg, ${TEAL}, ${TEAL_LIGHT})`,
    color: "#fff",
    border: "none",
    padding: "10px 20px",
    borderRadius: 999,
    fontSize: 13.5,
    fontWeight: 600,
    cursor: "pointer",
    boxShadow: "0 8px 18px rgba(15,118,110,0.22)",
  },
};

// Modal para que el cliente arme una solicitud de cotización a partir de
// sus productos declarados. Cada producto trae una cantidad sugerida igual
// a (stock_minimo - stock_actual) si está negativo, o cero. El cliente
// ajusta, agrega contacto opcional y un comentario, y envía. El backend
// envía correo + campana a los destinatarios configurados.
// Buscador sobre el catálogo PERSONAL del cliente (sus productos declarados).
// Filtra en memoria por nombre, marca o SKU. Permite agregar a la cotización
// cualquiera de sus productos, no solo los que están bajos o críticos.
function BuscadorMiCatalogo({ productos, onAgregar }) {
  const [q, setQ] = useState("");
  const [abierto, setAbierto] = useState(false);

  const disponibles = useMemo(
    () => (productos || []).filter((p) => String(p.nombre || "").trim().length > 0),
    [productos],
  );

  const resultados = useMemo(() => {
    const term = q.trim().toLowerCase();
    const base = term.length < 1
      ? disponibles
      : disponibles.filter((p) =>
          [p.nombre, p.marca, p.sku]
            .filter(Boolean)
            .some((v) => String(v).toLowerCase().includes(term)),
        );
    return base.slice(0, 30);
  }, [q, disponibles]);

  if (disponibles.length === 0) return null;

  return (
    <div style={{ position: "relative" }}>
      <label style={{ ...modalStyles.label, marginBottom: 4 }}>
        Agregar de mi catálogo
      </label>
      <div style={{ position: "relative" }}>
        <Search
          size={15}
          style={{
            position: "absolute",
            left: 12,
            top: "50%",
            transform: "translateY(-50%)",
            color: "#94a3b8",
            pointerEvents: "none",
          }}
        />
        <input
          type="text"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onFocus={() => setAbierto(true)}
          onBlur={() => setTimeout(() => setAbierto(false), 150)}
          placeholder="Buscar entre mis productos declarados…"
          style={{ ...modalStyles.input, paddingLeft: 36 }}
          autoComplete="off"
        />
      </div>
      {abierto && resultados.length > 0 && (
        <div style={modalStyles.catalogoDropdown}>
          {resultados.map((p, idx) => (
            <button
              type="button"
              key={`${p.nombre}-${idx}`}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                onAgregar(p);
                setQ("");
                setAbierto(false);
              }}
              style={modalStyles.catalogoItem}
            >
              <span style={{ fontWeight: 600, color: "#0f172a", fontSize: 13 }}>
                {p.nombre}
              </span>
              <span style={{ fontSize: 11, color: "#94a3b8", marginTop: 1 }}>
                {[p.marca, p.sku, p.unidad].filter(Boolean).join(" · ") || "Mi catálogo"}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// Buscador con autocompletado sobre el catálogo Amsodent. Debounce de 300ms.
function BuscadorCatalogo({ onAgregar }) {
  const [q, setQ] = useState("");
  const [resultados, setResultados] = useState([]);
  const [cargando, setCargando] = useState(false);
  const [abierto, setAbierto] = useState(false);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) {
      setResultados([]);
      setCargando(false);
      return;
    }
    setCargando(true);
    const t = setTimeout(async () => {
      try {
        const data = await apiRequest(
          `/stock-clientes/catalogo?q=${encodeURIComponent(term)}`,
        );
        setResultados(Array.isArray(data) ? data : []);
        setAbierto(true);
      } catch {
        setResultados([]);
      } finally {
        setCargando(false);
      }
    }, 300);
    return () => clearTimeout(t);
  }, [q]);

  return (
    <div style={{ position: "relative" }}>
      <label style={{ ...modalStyles.label, marginBottom: 4 }}>
        Buscar en catálogo Amsodent{" "}
        <span style={modalStyles.opt}>(opcional)</span>
      </label>
      <div style={{ position: "relative" }}>
        <Search
          size={15}
          style={{
            position: "absolute",
            left: 12,
            top: "50%",
            transform: "translateY(-50%)",
            color: "#94a3b8",
            pointerEvents: "none",
          }}
        />
        <input
          type="text"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onFocus={() => resultados.length > 0 && setAbierto(true)}
          onBlur={() => setTimeout(() => setAbierto(false), 150)}
          placeholder="Buscar por nombre, SKU o marca…"
          style={{ ...modalStyles.input, paddingLeft: 36 }}
          autoComplete="off"
        />
      </div>
      {abierto && (cargando || resultados.length > 0) && (
        <div style={modalStyles.catalogoDropdown}>
          {cargando ? (
            <div style={modalStyles.catalogoVacio}>Buscando…</div>
          ) : (
            resultados.map((p, idx) => (
              <button
                type="button"
                key={`${p.sku || ""}-${idx}`}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onAgregar(p);
                  setQ("");
                  setResultados([]);
                  setAbierto(false);
                }}
                style={modalStyles.catalogoItem}
              >
                <span style={{ fontWeight: 600, color: "#0f172a", fontSize: 13 }}>
                  {p.nombre}
                </span>
                <span style={{ fontSize: 11, color: "#94a3b8", marginTop: 1 }}>
                  {[p.marca, p.sku].filter(Boolean).join(" · ") || "Catálogo"}
                </span>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}

/* Gestión de ubicaciones del cliente (bodega, caja, estante, etc.). */
function ModalUbicaciones({ ubicaciones, apiRequest, onCerrar, onCambio, setToast }) {
  const [lista, setLista] = useState(ubicaciones || []);
  const [form, setForm] = useState({ nombre: "" });
  const [editId, setEditId] = useState(null);
  const [guardando, setGuardando] = useState(false);

  const inputStyle = { width: "100%", height: 38, padding: "0 10px", border: "1px solid #cbd5e1", borderRadius: 8, fontSize: 13.5, outline: "none", boxSizing: "border-box" };

  async function recargar() {
    await onCambio?.();
    try {
      const l = await apiRequest("/stock-clientes/mis-ubicaciones");
      if (Array.isArray(l)) setLista(l);
    } catch { /* */ }
  }

  async function guardar(e) {
    e?.preventDefault?.();
    const nombre = form.nombre.trim();
    if (!nombre) { setToast({ type: "warning", mensaje: "Ingrese el nombre de la ubicación." }); return; }
    setGuardando(true);
    try {
      if (editId) {
        await apiRequest(`/stock-clientes/ubicaciones/${editId}`, { method: "PUT", body: JSON.stringify({ nombre }) });
      } else {
        await apiRequest(`/stock-clientes/ubicaciones`, { method: "POST", body: JSON.stringify({ nombre }) });
      }
      setForm({ nombre: "" });
      setEditId(null);
      await recargar();
      setToast({ type: "success", mensaje: editId ? "Ubicación actualizada." : "Ubicación creada." });
    } catch (err) {
      setToast({ type: "error", mensaje: err?.message || "No se pudo guardar la ubicación." });
    } finally {
      setGuardando(false);
    }
  }

  function editar(u) {
    setEditId(u.id);
    setForm({ nombre: u.nombre || "" });
  }

  async function eliminar(u) {
    try {
      await apiRequest(`/stock-clientes/ubicaciones/${u.id}`, { method: "DELETE" });
      if (editId === u.id) { setEditId(null); setForm({ nombre: "" }); }
      await recargar();
    } catch (err) {
      setToast({ type: "error", mensaje: err?.message || "No se pudo eliminar la ubicación." });
    }
  }

  return createPortal(
    <div onClick={(e) => { if (e.target === e.currentTarget) onCerrar(); }} style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,.55)", zIndex: 11000, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div style={{ width: 460, maxWidth: "100%", maxHeight: "90vh", overflow: "auto", background: "#fff", borderRadius: 14, boxShadow: "0 20px 50px rgba(0,0,0,.3)" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "16px 20px", borderBottom: "1px solid #e2e8f0" }}>
          <strong style={{ fontSize: 16 }}>Ubicaciones</strong>
          <button type="button" onClick={onCerrar} style={{ background: "none", border: "none", cursor: "pointer", color: "#64748b" }}><X size={18} /></button>
        </div>
        <div style={{ padding: 20 }}>
          <p style={{ fontSize: 12.5, color: "#64748b", marginTop: 0 }}>
            Define tus ubicaciones (bodega, caja, estante…) y luego asígnalas a cada producto en la tabla de stock.
          </p>
          <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 18 }}>
            {lista.length === 0 ? (
              <div style={{ fontSize: 13, color: "#94a3b8" }}>Aún no hay ubicaciones.</div>
            ) : lista.map((u) => (
              <div key={u.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, padding: "8px 12px", border: "1px solid #e2e8f0", borderRadius: 10 }}>
                <div style={{ fontSize: 13.5, fontWeight: 600, color: "#0f172a", minWidth: 0 }}>{u.nombre}</div>
                <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
                  <button type="button" onClick={() => editar(u)} style={{ border: "1px solid #cbd5e1", background: "#fff", borderRadius: 8, padding: "4px 10px", fontSize: 12, cursor: "pointer" }}>Editar</button>
                  <button type="button" onClick={() => eliminar(u)} style={{ border: "1px solid #fecaca", background: "#fff", color: "#dc2626", borderRadius: 8, padding: "4px 10px", fontSize: 12, cursor: "pointer" }}><Trash2 size={13} /></button>
                </div>
              </div>
            ))}
          </div>

          <form onSubmit={guardar} style={{ borderTop: "1px solid #eef2f7", paddingTop: 16, display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: "#334155" }}>{editId ? "Editar ubicación" : "Nueva ubicación"}</div>
            <input value={form.nombre} onChange={(e) => setForm({ nombre: e.target.value })} placeholder="Nombre (ej: Bodega central, Caja 3, Estante A)" style={inputStyle} />
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              {editId && (
                <button type="button" onClick={() => { setEditId(null); setForm({ nombre: "" }); }} style={{ border: "1px solid #cbd5e1", background: "#fff", borderRadius: 8, padding: "8px 14px", fontSize: 13, cursor: "pointer" }}>Cancelar</button>
              )}
              <button type="submit" disabled={guardando} style={{ border: "none", background: "#0ea5a4", color: "#fff", borderRadius: 8, padding: "8px 16px", fontSize: 13, fontWeight: 600, cursor: "pointer" }}>
                {guardando ? "Guardando…" : editId ? "Guardar cambios" : "Agregar ubicación"}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function ModalSolicitudCotizacion({
  cliente,
  productos,
  sucursalId,
  onCerrar,
  onEnviado,
  setToast,
}) {
  // Carrito único del portal (punto 8): este modal puede mandar el pedido por
  // su cuenta o sumar los productos al carrito compartido.
  const [, setCarritoUnico] = useCarritoPortal();
  const productosBase = useMemo(() => {
    return (productos || [])
      .filter((p) => String(p.nombre || "").trim().length > 0)
      .map((p) => {
        const minimo = Number(p.stock_minimo) || 0;
        const actual = Number(p.stock_actual) || 0;
        const sem = semaforoColor(actual, minimo, p.stock_bajo);
        const referencia = Number(p.stock_bajo) > 0 ? Number(p.stock_bajo) : minimo * 1.5;
        const sugerida = Math.max(0, Math.ceil(referencia - actual));
        return {
          nombre: String(p.nombre).trim(),
          sku: String(p.sku || "").trim(),
          marca: p.marca || "",
          unidad: p.unidad || "",
          stock_actual: actual,
          stock_minimo: minimo,
          sem,
          origen: "declarado",
          incluir: true,
          cantidad: sugerida > 0 ? sugerida : 1,
        };
      })
      // Solo mostramos los productos en estado bajo o crítico; el resto se puede
      // agregar manualmente desde el buscador del catálogo.
      .filter((p) => p.sem === "rojo" || p.sem === "amarillo");
  }, [productos]);

  const [filas, setFilas] = useState(productosBase);
  const [nota, setNota] = useState("");
  const [contactoNombre, setContactoNombre] = useState("");
  const [contactoEmail, setContactoEmail] = useState(cliente?.email || "");
  const [contactoTel, setContactoTel] = useState("");
  const [enviando, setEnviando] = useState(false);

  function toggleIncluir(idx) {
    setFilas((prev) =>
      prev.map((f, i) => (i === idx ? { ...f, incluir: !f.incluir } : f)),
    );
  }
  function cambiarCantidad(idx, valor) {
    setFilas((prev) =>
      prev.map((f, i) => (i === idx ? { ...f, cantidad: valor } : f)),
    );
  }
  function cambiarNombre(idx, valor) {
    setFilas((prev) =>
      prev.map((f, i) => (i === idx ? { ...f, nombre: valor } : f)),
    );
  }
  function quitarFila(idx) {
    setFilas((prev) => prev.filter((_, i) => i !== idx));
  }
  function agregarManual() {
    setFilas((prev) => [
      ...prev,
      {
        nombre: "",
        marca: "",
        unidad: "",
        stock_actual: null,
        stock_minimo: null,
        origen: "manual",
        editable: true,
        incluir: true,
        cantidad: 1,
      },
    ]);
  }
  // Agrega un producto desde el catálogo PERSONAL del cliente (sus productos
  // declarados, incluso los que están en verde y no se preseleccionan).
  function agregarMiCatalogo(prod) {
    setFilas((prev) => {
      const existe = prev.some(
        (f) =>
          f.nombre.trim().toLowerCase() ===
          String(prod.nombre || "").trim().toLowerCase(),
      );
      if (existe) {
        setToast({ type: "warning", mensaje: "Ese producto ya está en la lista." });
        return prev;
      }
      const actual = Number(prod.stock_actual) || 0;
      const minimo = Number(prod.stock_minimo) || 0;
      const sem = semaforoColor(actual, minimo, prod.stock_bajo);
      const referencia =
        Number(prod.stock_bajo) > 0 ? Number(prod.stock_bajo) : minimo * 1.5;
      const sugerida = Math.max(0, Math.ceil(referencia - actual));
      return [
        ...prev,
        {
          nombre: String(prod.nombre || "").trim(),
          sku: String(prod.sku || "").trim(),
          marca: prod.marca || "",
          unidad: prod.unidad || "",
          stock_actual: actual,
          stock_minimo: minimo,
          sem,
          origen: "mi_catalogo",
          incluir: true,
          cantidad: sugerida > 0 ? sugerida : 1,
        },
      ];
    });
  }
  function agregarDelCatalogo(prod) {
    setFilas((prev) => {
      // Evita duplicar un producto ya presente (por nombre).
      const existe = prev.some(
        (f) =>
          f.nombre.trim().toLowerCase() ===
          String(prod.nombre || "").trim().toLowerCase(),
      );
      if (existe) {
        setToast({
          type: "warning",
          mensaje: "Ese producto ya está en la lista.",
        });
        return prev;
      }
      return [
        ...prev,
        {
          nombre: String(prod.nombre || "").trim(),
          // El SKU del catálogo de Amsodent: es lo que identifica el producto
          // cuando el pedido se convierte en cotización.
          sku: String(prod.sku || "").trim(),
          marca: prod.marca || "",
          unidad: "",
          stock_actual: null,
          stock_minimo: null,
          origen: "catalogo",
          incluir: true,
          cantidad: 1,
        },
      ];
    });
  }

  const itemsListos = filas
    .filter(
      (f) => f.incluir && Number(f.cantidad) > 0 && String(f.nombre || "").trim(),
    )
    .map((f) => ({
      nombre: f.nombre.trim(),
      sku: f.sku || undefined,
      unidad: f.unidad || undefined,
      cantidad: Number(f.cantidad) || 0,
    }));

  async function enviar() {
    if (!contactoNombre.trim()) {
      setToast({
        type: "warning",
        mensaje: "Indique el nombre de quien solicita la cotización.",
      });
      return;
    }
    if (itemsListos.length === 0) {
      setToast({
        type: "warning",
        mensaje: "Marque al menos un producto con cantidad mayor a cero.",
      });
      return;
    }
    setEnviando(true);
    try {
      const res = await apiRequest("/stock-clientes/solicitud-cotizacion", {
        method: "POST",
        body: JSON.stringify({
          items: itemsListos,
          nota: nota.trim() || undefined,
          contacto_nombre: contactoNombre.trim() || undefined,
          contacto_email: contactoEmail.trim() || undefined,
          contacto_telefono: contactoTel.trim() || undefined,
          sucursal_id: sucursalId ?? undefined,
        }),
      });
      onEnviado?.({ items: itemsListos.length, id: res?.solicitud?.id, mensaje: res?.mensaje });
    } catch (e) {
      setToast({
        type: "error",
        mensaje: e?.message || "No pudimos enviar la solicitud.",
      });
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div style={modalStyles.overlay} onClick={onCerrar}>
      <div style={modalStyles.card} onClick={(e) => e.stopPropagation()}>
        <div style={modalStyles.header}>
          <div style={modalStyles.headerIcono}>
            <FileSpreadsheet size={20} />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={modalStyles.eyebrow}>Cotización</div>
            <div style={modalStyles.titulo}>Solicitar cotización</div>
            <div style={modalStyles.sub}>
              Preseleccionamos sus productos bajos o críticos. Agregue otros desde
              su catálogo y, si lo necesita, búsquelos en el catálogo Amsodent.
            </div>
          </div>
          <button onClick={onCerrar} style={modalStyles.btnCerrar} title="Cerrar">
            <X size={18} />
          </button>
        </div>

        <div style={modalStyles.body}>
          <div style={{ display: "grid", gap: 10 }}>
            <BuscadorMiCatalogo productos={productos} onAgregar={agregarMiCatalogo} />
            <BuscadorCatalogo onAgregar={agregarDelCatalogo} />
          </div>

          <div style={modalStyles.listaHeader}>
            <span style={modalStyles.listaTitulo}>
              Productos a cotizar
              {itemsListos.length > 0 && (
                <span style={modalStyles.listaConteo}>{itemsListos.length}</span>
              )}
            </span>
            <button
              type="button"
              onClick={agregarManual}
              style={modalStyles.btnAgregarFila}
            >
              <Plus size={14} /> Agregar producto
            </button>
          </div>

          <div style={modalStyles.tablaWrap}>
            {filas.length === 0 ? (
              <div style={modalStyles.vacioInterno}>
                No hay productos en estado bajo o crítico. Búsquelos en el
                catálogo o use “Agregar producto” para incluirlos manualmente.
              </div>
            ) : (
              <table style={modalStyles.tabla}>
                <thead>
                  <tr>
                    <th style={modalStyles.th}> </th>
                    <th style={{ ...modalStyles.th, textAlign: "left" }}>
                      Producto
                    </th>
                    <th style={{ ...modalStyles.th, textAlign: "right" }}>
                      Cantidad
                    </th>
                    <th style={{ ...modalStyles.th, width: 36 }} />
                  </tr>
                </thead>
                <tbody>
                  {filas.map((f, idx) => (
                    <tr
                      key={idx}
                      style={{
                        opacity: f.incluir ? 1 : 0.45,
                        transition: "opacity .15s ease",
                      }}
                    >
                      <td style={{ ...modalStyles.td, width: 40 }}>
                        <input
                          type="checkbox"
                          checked={f.incluir}
                          onChange={() => toggleIncluir(idx)}
                          style={{ width: 16, height: 16, cursor: "pointer" }}
                        />
                      </td>
                      <td style={modalStyles.td}>
                        {f.editable ? (
                          <input
                            type="text"
                            value={f.nombre}
                            onChange={(e) => cambiarNombre(idx, e.target.value)}
                            placeholder="Nombre del producto"
                            autoFocus
                            style={{
                              ...modalStyles.input,
                              padding: "8px 10px",
                              fontSize: 13,
                            }}
                          />
                        ) : (
                          <>
                            <div
                              style={{
                                display: "flex",
                                alignItems: "center",
                                gap: 7,
                                flexWrap: "wrap",
                              }}
                            >
                              <span style={{ fontWeight: 600, color: "#0f172a" }}>
                                {f.nombre}
                              </span>
                              {f.sem === "rojo" && (
                                <span style={{ ...modalStyles.estadoChip, background: "#fee2e2", color: "#b91c1c" }}>
                                  Crítico
                                </span>
                              )}
                              {f.sem === "amarillo" && (
                                <span style={{ ...modalStyles.estadoChip, background: "#fef3c7", color: "#b45309" }}>
                                  Bajo
                                </span>
                              )}
                            </div>
                            <div style={{ fontSize: 11, color: "#94a3b8", marginTop: 2 }}>
                              {f.origen === "catalogo"
                                ? `Catálogo Amsodent${f.marca ? ` · ${f.marca}` : ""}`
                                : f.origen === "mi_catalogo"
                                  ? `Mi catálogo · stock actual: ${f.stock_actual}`
                                  : `Stock actual: ${f.stock_actual}`}
                            </div>
                          </>
                        )}
                      </td>
                      <td style={{ ...modalStyles.td, textAlign: "right" }}>
                        <input
                          type="number"
                          min="0"
                          step="any"
                          value={f.cantidad}
                          onChange={(e) => cambiarCantidad(idx, e.target.value)}
                          disabled={!f.incluir}
                          style={modalStyles.inputCantidad}
                        />
                      </td>
                      <td style={{ ...modalStyles.td, textAlign: "center" }}>
                        {f.origen !== "declarado" && (
                          <button
                            type="button"
                            onClick={() => quitarFila(idx)}
                            title="Quitar producto"
                            style={modalStyles.btnQuitar}
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          <div style={modalStyles.grid}>
            <label style={{ ...modalStyles.label, gridColumn: "1 / -1" }}>
              Nombre de quien solicita
              <input
                type="text"
                value={contactoNombre}
                onChange={(e) => setContactoNombre(e.target.value)}
                placeholder="Ej: María Pérez"
                style={modalStyles.input}
              />
            </label>
            <label style={modalStyles.label}>
              Correo de contacto <span style={modalStyles.opt}>(opcional)</span>
              <input
                type="email"
                value={contactoEmail}
                onChange={(e) => setContactoEmail(e.target.value)}
                placeholder="contacto@empresa.cl"
                style={modalStyles.input}
              />
            </label>
            <label style={modalStyles.label}>
              Teléfono <span style={modalStyles.opt}>(opcional)</span>
              <input
                type="tel"
                value={contactoTel}
                onChange={(e) => setContactoTel(formatearTelefonoCL(e.target.value))}
                placeholder="+56 9 1234 5678"
                style={modalStyles.input}
              />
            </label>
          </div>

          <label style={modalStyles.label}>
            Comentario <span style={modalStyles.opt}>(opcional)</span>
            <textarea
              value={nota}
              onChange={(e) => setNota(e.target.value)}
              rows={3}
              placeholder="Plazo deseado, observaciones, etc."
              style={{ ...modalStyles.input, resize: "vertical", fontFamily: "inherit" }}
            />
          </label>
        </div>

        <div style={modalStyles.footer}>
          <div style={modalStyles.resumen}>
            {itemsListos.length === 0 ? (
              <span style={{ color: "#94a3b8" }}>
                Seleccione al menos un producto
              </span>
            ) : (
              <span>
                <strong style={{ color: "#0f172a" }}>{itemsListos.length}</strong>{" "}
                producto{itemsListos.length === 1 ? "" : "s"} listo
                {itemsListos.length === 1 ? "" : "s"} para enviar
              </span>
            )}
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button
              type="button"
              onClick={onCerrar}
              style={modalStyles.btnGhost}
              disabled={enviando}
            >
              Cancelar
            </button>
            {/* Punto 8: en vez de mandar un pedido aparte, se pueden sumar
                estos productos al carrito único y enviarlos junto con los del
                Explorador de Precios en una sola solicitud. */}
            <button
              type="button"
              onClick={() => {
                agregarStockAlCarrito(itemsListos, setCarritoUnico);
                onCerrar?.();
              }}
              disabled={enviando || itemsListos.length === 0}
              style={modalStyles.btnGhost}
              title="Súmalos al carrito para enviarlos junto con productos del Explorador de Precios"
            >
              <ShoppingCart size={14} /> Sumar al carrito
            </button>
            <button
              type="button"
              onClick={enviar}
              disabled={enviando || itemsListos.length === 0}
              style={modalStyles.btnEnviar}
              className="btn-guardar-shine"
            >
              <Send size={14} />
              {enviando ? "Enviando…" : "Enviar solicitud"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ──────────────────────────────────────────────────────────────────────
   Modal — Carga masiva de productos al stock
   Lee un archivo .xlsx/.xls/.csv y llena la tabla en memoria. El cliente
   revisa y luego presiona "Guardar stock" (misma carga de siempre).
   ────────────────────────────────────────────────────────────────────── */
// Encabezados aceptados → campo interno. Se normalizan (minúsculas, sin tildes).
const CARGA_ALIASES = {
  sku: "sku", codigo: "sku", code: "sku",
  producto: "nombre", nombre: "nombre", "nombre del producto": "nombre", descripcion: "nombre",
  marca: "marca",
  unidad: "unidad", "unidad de medida": "unidad", um: "unidad",
  "stock actual": "stock_actual", stock_actual: "stock_actual", actual: "stock_actual", stock: "stock_actual", cantidad: "stock_actual",
  "stock bajo": "stock_bajo", stock_bajo: "stock_bajo", bajo: "stock_bajo",
  "stock critico": "stock_minimo", stock_critico: "stock_minimo", critico: "stock_minimo",
  "stock minimo": "stock_minimo", minimo: "stock_minimo", "stock mínimo": "stock_minimo",
  precio: "precio_unitario", "precio unitario": "precio_unitario", precio_unitario: "precio_unitario", valor: "precio_unitario",
};
const CARGA_COLUMNAS = ["sku", "producto", "marca", "unidad", "stock_actual", "stock_bajo", "stock_critico", "precio"];

function normalizarEncabezado(k) {
  return String(k || "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");
}

// Parsea un número en formato chileno ("$12.500", "1.234,5") → 12500 / 1234.5.
function parsearNumeroCarga(v) {
  if (v == null || v === "") return "";
  const limpio = String(v).replace(/[^\d.,-]/g, "");
  if (limpio === "") return "";
  const n = Number(limpio.replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) ? n : "";
}

function ModalCargaMasivaStock({ onCerrar, onCargar, setToast }) {
  const [archivo, setArchivo] = useState(null);
  const [filas, setFilas] = useState([]);
  const [omitidas, setOmitidas] = useState(0);
  const [parsing, setParsing] = useState(false);
  const [reemplazar, setReemplazar] = useState(false);

  async function manejarArchivo(file) {
    if (!file) return;
    setArchivo(file);
    setParsing(true);
    setFilas([]);
    setOmitidas(0);
    try {
      const XLSX = await import("xlsx");
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: "array" });
      const sheet = wb.Sheets[wb.SheetNames[0]];
      const raw = XLSX.utils.sheet_to_json(sheet, { defval: "", raw: false });
      let sinNombre = 0;
      const numericos = ["stock_actual", "stock_bajo", "stock_minimo", "precio_unitario"];
      const parsed = raw.map((row) => {
        const item = {
          sku: "", nombre: "", marca: "", unidad: "",
          stock_actual: "", stock_bajo: "", stock_minimo: "", precio_unitario: "",
        };
        for (const [k, v] of Object.entries(row)) {
          const campo = CARGA_ALIASES[normalizarEncabezado(k)];
          if (!campo) continue;
          if (numericos.includes(campo)) item[campo] = parsearNumeroCarga(v);
          else item[campo] = typeof v === "string" ? v.trim() : v ?? "";
        }
        return item;
      });
      const validas = parsed.filter((it) => {
        const ok = String(it.nombre || "").trim().length > 0;
        if (!ok) sinNombre += 1;
        return ok;
      });
      setFilas(validas);
      setOmitidas(sinNombre);
      if (validas.length === 0) {
        setToast({
          type: "warning",
          mensaje: "No se encontraron productos con nombre. Revise que el archivo tenga la columna \"producto\".",
        });
      }
    } catch (e) {
      console.error(e);
      setToast({ type: "error", mensaje: "No se pudo leer el archivo. ¿Es un .xlsx, .xls o .csv válido?" });
      setFilas([]);
      setOmitidas(0);
    } finally {
      setParsing(false);
    }
  }

  async function descargarPlantilla() {
    try {
      const XLSX = await import("xlsx");
      const ejemplo = [
        {
          sku: "EJ-001", producto: "Resina compuesta A2", marca: "3M", unidad: "caja",
          stock_actual: 12, stock_bajo: 6, stock_critico: 3, precio: 18900,
        },
      ];
      const ws = XLSX.utils.json_to_sheet(ejemplo, { header: CARGA_COLUMNAS });
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "Stock");
      XLSX.writeFile(wb, "plantilla_stock.xlsx");
    } catch (e) {
      console.error(e);
      setToast({ type: "error", mensaje: "No se pudo generar la plantilla." });
    }
  }

  return (
    <div style={modalStyles.overlay} onClick={onCerrar}>
      <div style={{ ...modalStyles.card, maxWidth: 560 }} onClick={(e) => e.stopPropagation()}>
        <div style={modalStyles.header}>
          <div style={modalStyles.headerIcono}>
            <Upload size={20} />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={modalStyles.eyebrow}>Stock</div>
            <div style={modalStyles.titulo}>Carga masiva de productos</div>
            <div style={modalStyles.sub}>
              Suba un archivo Excel o CSV. Los productos se cargan en la tabla
              para que los revise y luego presione “Guardar stock”.
            </div>
          </div>
          <button onClick={onCerrar} style={modalStyles.btnCerrar} title="Cerrar">
            <X size={18} />
          </button>
        </div>

        <div style={modalStyles.body}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 12 }}>
            <span style={{ fontSize: 12.5, color: "#64748b" }}>
              Columnas: SKU, producto, marca, unidad, stock_actual, stock_bajo,
              stock_critico, precio.
            </span>
            <button type="button" onClick={descargarPlantilla} style={cargaStyles.btnPlantilla}>
              <Download size={14} /> Descargar plantilla
            </button>
          </div>

          <label style={cargaStyles.dropzone}>
            <input
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={(e) => manejarArchivo(e.target.files?.[0])}
              style={{ display: "none" }}
            />
            <FileSpreadsheet size={26} style={{ color: TEAL }} />
            <span style={{ fontWeight: 600, color: "#0f172a", fontSize: 13.5 }}>
              {archivo ? archivo.name : "Haga clic para elegir un archivo"}
            </span>
            <span style={{ fontSize: 11.5, color: "#94a3b8" }}>.xlsx, .xls o .csv</span>
          </label>

          {parsing && (
            <div style={{ marginTop: 14, fontSize: 13, color: "#64748b", textAlign: "center" }}>
              Leyendo archivo…
            </div>
          )}

          {!parsing && filas.length > 0 && (
            <div style={cargaStyles.resumen}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, color: "#15803d", fontWeight: 700, fontSize: 14 }}>
                <CheckCircle2 size={17} />
                {filas.length} producto{filas.length === 1 ? "" : "s"} listo{filas.length === 1 ? "" : "s"} para cargar
              </div>
              {omitidas > 0 && (
                <div style={{ display: "flex", alignItems: "center", gap: 7, color: "#b45309", fontSize: 12.5, marginTop: 6 }}>
                  <AlertTriangle size={14} />
                  {omitidas} fila{omitidas === 1 ? "" : "s"} sin nombre de producto se omitirá{omitidas === 1 ? "" : "n"}.
                </div>
              )}
              <label style={cargaStyles.checkbox}>
                <input
                  type="checkbox"
                  checked={reemplazar}
                  onChange={(e) => setReemplazar(e.target.checked)}
                  style={{ width: 15, height: 15, cursor: "pointer" }}
                />
                Reemplazar los productos actuales de la tabla (si no, se agregan al final).
              </label>
            </div>
          )}
        </div>

        <div style={modalStyles.footer}>
          <div style={modalStyles.resumen}>
            {filas.length > 0 && (
              <span>
                <strong style={{ color: "#0f172a" }}>{filas.length}</strong> para cargar
              </span>
            )}
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" onClick={onCerrar} style={modalStyles.btnGhost}>
              Cancelar
            </button>
            <button
              type="button"
              onClick={() => onCargar(filas, reemplazar)}
              disabled={filas.length === 0 || parsing}
              style={{
                ...modalStyles.btnEnviar,
                opacity: filas.length === 0 || parsing ? 0.5 : 1,
                cursor: filas.length === 0 || parsing ? "not-allowed" : "pointer",
              }}
              className="btn-guardar-shine"
            >
              <Upload size={14} />
              Cargar a la tabla
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

const cargaStyles = {
  btnPlantilla: {
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    background: "#fff",
    color: TEAL,
    border: `1.5px solid ${TEAL}30`,
    fontSize: 12.5,
    fontWeight: 600,
    padding: "7px 13px",
    borderRadius: 999,
    cursor: "pointer",
  },
  dropzone: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    padding: "26px 18px",
    border: "2px dashed #cbd5e1",
    borderRadius: 14,
    cursor: "pointer",
    background: "#f8fafc",
    textAlign: "center",
    transition: "border-color .15s ease, background .15s ease",
  },
  resumen: {
    marginTop: 16,
    padding: "14px 16px",
    background: "#f0fdf4",
    border: "1px solid #bbf7d0",
    borderRadius: 12,
  },
  checkbox: {
    display: "flex",
    alignItems: "center",
    gap: 9,
    marginTop: 12,
    fontSize: 12.5,
    color: "#475569",
    cursor: "pointer",
    lineHeight: 1.4,
  },
};

/* ── Gestión de Stock: buscador, historial y resumen de cambios (2026-10-07) ──
   Pedidos de Ariel: "agregar un buscador para los productos", "en cada
   producto, un historial de los últimos 5 movimientos (solo rol admin)" y
   "antes de guardar stock, un resumen de los cambios en un popup con la opción
   de confirmar". La clave de un producto es su SKU o, sin SKU, su nombre sin
   tildes ni mayúsculas: la misma que usa el servidor para los movimientos. */
function claveProductoStock(it) {
  const sku = String(it?.sku || "").replace(/\s+/g, "").toUpperCase();
  if (sku) return `sku:${sku}`;
  const nombre = String(it?.nombre || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
  return nombre ? `n:${nombre}` : "";
}

const sinTildesStock = (v) => String(v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

// Filas visibles con su índice real (la edición va por índice). Las filas sin
// nombre (recién agregadas) siempre se ven, para no esconder lo que se escribe.
function filtrarStock(items, texto, ubicaciones) {
  const t = sinTildesStock(String(texto || "").trim());
  const conIdx = items.map((it, idx) => ({ it, idx }));
  if (!t) return conIdx;
  const ubic = new Map((ubicaciones || []).map((u) => [String(u.id), u.nombre]));
  return conIdx.filter(({ it }) => !String(it.nombre || "").trim()
    || sinTildesStock(`${it.nombre} ${it.sku} ${it.marca} ${it.unidad} ${ubic.get(String(it.ubicacion_id)) || ""}`).includes(t));
}

const CAMPOS_STOCK = [
  { campo: "stock_actual", etiqueta: "Stock actual", numero: true },
  { campo: "stock_bajo", etiqueta: "Stock bajo", numero: true },
  { campo: "stock_minimo", etiqueta: "Stock crítico", numero: true },
  { campo: "precio_unitario", etiqueta: "Precio unit.", numero: true, dinero: true },
  { campo: "ubicacion_id", etiqueta: "Ubicación" },
  { campo: "marca", etiqueta: "Marca" },
  { campo: "unidad", etiqueta: "Formato" },
  { campo: "nombre", etiqueta: "Producto" },
];

function resumenCambiosStock(baseline, items) {
  const llenos = (arr) => (arr || []).filter((it) => String(it.nombre || "").trim());
  const antes = new Map();
  for (const it of llenos(baseline)) { const k = claveProductoStock(it); if (k && !antes.has(k)) antes.set(k, it); }
  const despues = new Map();
  for (const it of llenos(items)) { const k = claveProductoStock(it); if (k && !despues.has(k)) despues.set(k, it); }
  const normal = (c, v) => (c.numero ? (v === "" || v == null ? 0 : Number(String(v).replace(/[^\d.-]/g, "")) || 0) : String(v ?? "").trim());
  const nuevos = [...despues.entries()].filter(([k]) => !antes.has(k)).map(([, it]) => it);
  const eliminados = [...antes.entries()].filter(([k]) => !despues.has(k)).map(([, it]) => it);
  const modificados = [];
  for (const [k, d] of despues) {
    const a = antes.get(k);
    if (!a) continue;
    const cambios = CAMPOS_STOCK.filter((c) => normal(c, a[c.campo]) !== normal(c, d[c.campo])).map((c) => ({ ...c, antes: a[c.campo], despues: d[c.campo] }));
    if (cambios.length) modificados.push({ it: d, cambios });
  }
  return { nuevos, eliminados, modificados, total: llenos(items).length };
}

function ModalConfirmarStock({ resumen, ubicaciones, guardando, onCancelar, onConfirmar }) {
  const { nuevos, eliminados, modificados, total } = resumen;
  const ubic = new Map((ubicaciones || []).map((u) => [String(u.id), u.nombre]));
  const valor = (c, v) => {
    if (c.campo === "ubicacion_id") return ubic.get(String(v)) || (v ? `#${v}` : "—");
    if (c.dinero) return Number(v) > 0 ? fmtMoneda(Number(v)) : "—";
    return v === "" || v == null ? "—" : String(v);
  };
  const sinCambios = !nuevos.length && !eliminados.length && !modificados.length;
  const fila = { padding: "7px 10px", borderBottom: "1px solid #f1f5f9", fontSize: 13 };
  return (
    <div style={modalStyles.overlay} onClick={guardando ? undefined : onCancelar}>
      <div className="modal-confirmar-stock" style={{ ...modalStyles.card, maxWidth: 640 }} onClick={(e) => e.stopPropagation()}>
        <div style={modalStyles.header}>
          <div style={modalStyles.headerIcono}><ClipboardCheck size={20} /></div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={modalStyles.eyebrow}>Stock</div>
            <div style={modalStyles.titulo}>Revise los cambios antes de guardar</div>
            <div style={modalStyles.sub}>
              {sinCambios
                ? "No hay cambios respecto de lo guardado. Se registrará igual una declaración con la fecha de hoy (confirma que el stock sigue igual)."
                : `${total} producto${total === 1 ? "" : "s"} en total: ${nuevos.length} nuevo${nuevos.length === 1 ? "" : "s"}, ${modificados.length} modificado${modificados.length === 1 ? "" : "s"} y ${eliminados.length} eliminado${eliminados.length === 1 ? "" : "s"}.`}
            </div>
          </div>
          <button onClick={onCancelar} style={modalStyles.btnCerrar} title="Volver a editar" disabled={guardando}><X size={18} /></button>
        </div>
        <div style={{ ...modalStyles.body, gap: 12 }}>
          {modificados.length > 0 && (
            <div className="resumen-modificados">
              <div style={{ fontSize: 12, fontWeight: 800, color: "#0e7490", textTransform: "uppercase", letterSpacing: 0.4, marginBottom: 6 }}>Modificados ({modificados.length})</div>
              <div style={{ border: "1px solid #e2e8f0", borderRadius: 10, overflow: "hidden" }}>
                {modificados.map(({ it, cambios }, i) => (
                  <div key={i} style={fila}>
                    <div style={{ fontWeight: 700, color: "#0f172a", overflowWrap: "anywhere" }}>{it.nombre}{it.sku ? <span style={{ fontWeight: 400, color: "#64748b" }}> · {it.sku}</span> : null}</div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: "2px 14px", marginTop: 2, color: "#334155" }}>
                      {cambios.map((c) => {
                        const dif = c.campo === "stock_actual" ? (Number(c.despues) || 0) - (Number(c.antes) || 0) : null;
                        return (
                          <span key={c.campo}>
                            {c.etiqueta}: <span style={{ color: "#94a3b8", textDecoration: "line-through" }}>{valor(c, c.antes)}</span> → <b>{valor(c, c.despues)}</b>
                            {dif ? <span style={{ color: dif < 0 ? "#b91c1c" : "#15803d", fontWeight: 700 }}> ({dif > 0 ? "+" : ""}{dif})</span> : null}
                          </span>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
          {nuevos.length > 0 && (
            <div className="resumen-nuevos">
              <div style={{ fontSize: 12, fontWeight: 800, color: "#15803d", textTransform: "uppercase", letterSpacing: 0.4, marginBottom: 6 }}>Nuevos ({nuevos.length})</div>
              <div style={{ border: "1px solid #e2e8f0", borderRadius: 10, overflow: "hidden" }}>
                {nuevos.map((it, i) => (
                  <div key={i} style={{ ...fila, display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
                    <span style={{ overflowWrap: "anywhere" }}>{it.nombre}{it.sku ? <span style={{ color: "#64748b" }}> · {it.sku}</span> : null}</span>
                    <span>Stock <b>{it.stock_actual === "" ? 0 : it.stock_actual}</b></span>
                  </div>
                ))}
              </div>
            </div>
          )}
          {eliminados.length > 0 && (
            <div className="resumen-eliminados">
              <div style={{ fontSize: 12, fontWeight: 800, color: "#b91c1c", textTransform: "uppercase", letterSpacing: 0.4, marginBottom: 6 }}>Se quitan de la lista ({eliminados.length})</div>
              <div style={{ border: "1px solid #fecaca", borderRadius: 10, overflow: "hidden" }}>
                {eliminados.map((it, i) => (
                  <div key={i} style={{ ...fila, color: "#7f1d1d", overflowWrap: "anywhere" }}>{it.nombre}{it.sku ? ` · ${it.sku}` : ""}</div>
                ))}
              </div>
            </div>
          )}
        </div>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, flexWrap: "wrap", padding: "14px 22px", borderTop: "1px solid #f1f5f9" }}>
          <button type="button" onClick={onCancelar} disabled={guardando} style={styles.btnSecundario} className="btn-hover">Volver a editar</button>
          <button type="button" onClick={onConfirmar} disabled={guardando} style={styles.btnPrimarioCompacto} className="btn-guardar-shine">
            <Save size={15} /> {guardando ? "Guardando…" : "Confirmar y guardar"}
          </button>
        </div>
      </div>
    </div>
  );
}

function ModalHistorialStock({ producto, movimientos, guardado, onCerrar }) {
  const lista = Array.isArray(movimientos) ? movimientos : [];
  const fecha = (iso) => {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? "—" : d.toLocaleString("es-CL", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
  };
  return (
    <div style={modalStyles.overlay} onClick={onCerrar}>
      <div className="modal-historial-stock" style={{ ...modalStyles.card, maxWidth: 520 }} onClick={(e) => e.stopPropagation()}>
        <div style={modalStyles.header}>
          <div style={modalStyles.headerIcono}><History size={20} /></div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={modalStyles.eyebrow}>Últimos 5 movimientos</div>
            <div style={{ ...modalStyles.titulo, overflowWrap: "anywhere" }}>{producto?.nombre}</div>
            <div style={modalStyles.sub}>{producto?.sku ? `SKU ${producto.sku} · ` : ""}Cada vez que se guardó el stock con un valor distinto.</div>
          </div>
          <button onClick={onCerrar} style={modalStyles.btnCerrar} title="Cerrar"><X size={18} /></button>
        </div>
        <div style={modalStyles.body}>
          {!guardado ? (
            <div style={{ fontSize: 13, color: "#64748b" }}>Este producto aún no se ha guardado: su historial empieza al presionar «Guardar stock».</div>
          ) : lista.length === 0 ? (
            <div style={{ fontSize: 13, color: "#64748b" }}>Sin movimientos registrados todavía.</div>
          ) : (
            <div style={{ border: "1px solid #e2e8f0", borderRadius: 10, overflow: "hidden" }}>
              {lista.map((m, i) => (
                <div key={i} style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap", padding: "9px 12px", borderBottom: i < lista.length - 1 ? "1px solid #f1f5f9" : 0, fontSize: 13 }}>
                  <div>
                    <div style={{ fontWeight: 700, color: "#0f172a" }}>
                      {m.antes == null ? <>Alta con <b>{m.despues}</b></> : <>{m.antes} → <b>{m.despues}</b></>}
                      {m.diferencia ? <span style={{ color: m.diferencia < 0 ? "#b91c1c" : "#15803d" }}> ({m.diferencia > 0 ? "+" : ""}{m.diferencia})</span> : null}
                    </div>
                    <div style={{ fontSize: 12, color: "#64748b" }}>{m.usuario ? `Por ${m.usuario}` : "Usuario no registrado"}</div>
                  </div>
                  <div style={{ fontSize: 12, color: "#64748b", whiteSpace: "nowrap" }}>{fecha(m.fecha)}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

const modalStyles = {
  overlay: {
    position: "fixed",
    inset: 0,
    background: "rgba(15,23,42,0.55)",
    backdropFilter: "blur(4px)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    padding: 20,
    zIndex: 10000,
    animation: "stockFadeUp .25s ease-out",
  },
  card: {
    background: "#fff",
    borderRadius: 18,
    maxWidth: 720,
    width: "100%",
    maxHeight: "90vh",
    display: "flex",
    flexDirection: "column",
    overflow: "hidden",
    boxShadow: "0 30px 80px rgba(15,23,42,0.30)",
    border: "1px solid #e2e8f0",
  },
  header: {
    display: "flex",
    gap: 14,
    alignItems: "flex-start",
    padding: "20px 22px 16px",
    borderBottom: "1px solid #f1f5f9",
    background: "linear-gradient(135deg, #ffffff 0%, #f0fdfa 100%)",
  },
  headerIcono: {
    width: 44,
    height: 44,
    borderRadius: 12,
    background: `linear-gradient(135deg, ${TEAL}, ${TEAL_LIGHT})`,
    color: "#fff",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
    boxShadow: "0 8px 20px rgba(15,118,110,0.22)",
  },
  eyebrow: {
    fontSize: 10.5,
    color: "#64748b",
    textTransform: "uppercase",
    letterSpacing: 1.2,
    fontWeight: 700,
  },
  titulo: { fontSize: 19, fontWeight: 800, color: "#0f172a", marginTop: 2 },
  sub: { fontSize: 12.5, color: "#64748b", marginTop: 4, lineHeight: 1.5 },
  btnCerrar: {
    border: "none",
    background: "transparent",
    cursor: "pointer",
    color: "#94a3b8",
    padding: 6,
    borderRadius: 6,
    transition: "color .15s, background .15s",
  },
  body: { padding: 22, overflowY: "auto", flex: 1, display: "flex", flexDirection: "column", gap: 16 },
  vacio: {
    padding: 32,
    textAlign: "center",
    color: "#64748b",
    fontSize: 13,
    background: "#f8fafc",
    borderRadius: 12,
    border: "1px dashed #cbd5e1",
  },
  tablaWrap: {
    border: "1px solid #e2e8f0",
    borderRadius: 12,
    overflow: "hidden",
    minHeight: 160,
    maxHeight: "46vh",
    overflowY: "auto",
  },
  listaHeader: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: -4,
  },
  listaTitulo: {
    display: "inline-flex",
    alignItems: "center",
    gap: 8,
    fontSize: 11,
    fontWeight: 700,
    color: "#64748b",
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  listaConteo: {
    background: "#e7f8f8",
    color: TEAL,
    fontSize: 11,
    fontWeight: 800,
    padding: "1px 8px",
    borderRadius: 999,
  },
  btnAgregarFila: {
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    padding: "7px 14px",
    background: "#f0fdfa",
    color: TEAL,
    border: `1px solid ${TEAL}33`,
    borderRadius: 999,
    fontSize: 12.5,
    fontWeight: 700,
    cursor: "pointer",
  },
  vacioInterno: {
    padding: "34px 24px",
    textAlign: "center",
    color: "#94a3b8",
    fontSize: 12.5,
    lineHeight: 1.6,
  },
  tabla: { width: "100%", borderCollapse: "collapse" },
  th: {
    fontSize: 10.5,
    fontWeight: 700,
    color: "#64748b",
    textTransform: "uppercase",
    letterSpacing: 0.6,
    padding: "10px 14px",
    background: "#f8fafc",
    borderBottom: "1px solid #e2e8f0",
    textAlign: "center",
  },
  td: {
    padding: "10px 14px",
    borderBottom: "1px solid #f1f5f9",
    fontSize: 13,
    color: "#0f172a",
    verticalAlign: "middle",
  },
  inputCantidad: {
    width: 96,
    padding: "7px 10px",
    border: "1px solid #cbd5e1",
    borderRadius: 8,
    fontSize: 13,
    textAlign: "right",
    outline: "none",
  },
  btnQuitar: {
    border: "none",
    background: "transparent",
    color: "#cbd5e1",
    cursor: "pointer",
    padding: 4,
    borderRadius: 6,
    display: "inline-flex",
  },
  estadoChip: {
    padding: "1px 8px",
    borderRadius: 999,
    fontSize: 10,
    fontWeight: 700,
    textTransform: "uppercase",
    letterSpacing: 0.4,
  },
  catalogoDropdown: {
    position: "absolute",
    top: "calc(100% + 4px)",
    left: 0,
    right: 0,
    background: "#fff",
    border: "1px solid #e2e8f0",
    borderRadius: 10,
    boxShadow: "0 12px 28px rgba(15,23,42,0.14)",
    maxHeight: 240,
    overflowY: "auto",
    zIndex: 80,
    padding: 4,
  },
  catalogoItem: {
    display: "flex",
    flexDirection: "column",
    width: "100%",
    textAlign: "left",
    padding: "8px 10px",
    border: "none",
    background: "transparent",
    cursor: "pointer",
    borderRadius: 6,
  },
  catalogoVacio: {
    padding: "10px 12px",
    fontSize: 12.5,
    color: "#94a3b8",
    textAlign: "center",
  },
  grid: {
    display: "grid",
    gridTemplateColumns: "1fr 1fr",
    gap: 12,
  },
  label: {
    display: "flex",
    flexDirection: "column",
    gap: 6,
    fontSize: 11,
    color: "#64748b",
    fontWeight: 600,
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  opt: { textTransform: "none", color: "#94a3b8", fontWeight: 400 },
  input: {
    width: "100%",
    padding: "10px 12px",
    border: "1.5px solid #e2e8f0",
    borderRadius: 10,
    fontSize: 13.5,
    color: "#0f172a",
    outline: "none",
    boxSizing: "border-box",
  },
  footer: {
    padding: "14px 22px",
    borderTop: "1px solid #f1f5f9",
    background: "#f8fafc",
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 12,
    flexWrap: "wrap",
  },
  resumen: { fontSize: 12.5, color: "#64748b" },
  btnGhost: {
    padding: "10px 18px",
    border: "1px solid #cbd5e1",
    background: "#fff",
    color: "#475569",
    fontSize: 13,
    fontWeight: 600,
    borderRadius: 999,
    cursor: "pointer",
  },
  btnEnviar: {
    display: "inline-flex",
    alignItems: "center",
    gap: 7,
    padding: "10px 22px",
    background: `linear-gradient(135deg, ${TEAL}, ${TEAL_LIGHT})`,
    color: "#fff",
    border: "none",
    fontSize: 13.5,
    fontWeight: 700,
    borderRadius: 999,
    cursor: "pointer",
    boxShadow: "0 10px 22px rgba(15,118,110,0.28)",
  },
};

// Control de exportación del reporte de productos en estado bajo/crítico.
// Menú compacto con dos opciones: descargar CSV o imprimir/PDF.
// "Casa Matriz / Ñuñoa" → "casa-matriz-nunoa-" (con su guion final; vacío si no hay nombre).
const slugArchivo = (texto) => {
  const s = sinTildesStock(texto).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return s ? `${s}-` : "";
};
// Umbral sin declarar (vacío o 0) → celda vacía en el Excel; si no, el número.
const numeroOVacio = (v) => (Number(v) ? Number(v) : "");

/* Botón «Descargar» con su menú. (2026-11-16) Es genérico: recibe `grupos`
   = [{ titulo, opciones: [{ id, icono, texto, onClick, disabled, motivo }] }]
   y lo usan Gestión de Stock (inventario completo + solo alertas) e
   Inventario. El menú se abre hacia el lado donde cabe: en el teléfono el
   botón queda pegado a la izquierda y abierto hacia allá se salía de la pantalla. */
const ANCHO_MENU_DESCARGA = 232;
function ExportarControl({ grupos = [], disabled, titulo, etiqueta = "Descargar" }) {
  const [abierto, setAbierto] = useState(false);
  const [lado, setLado] = useState("right");
  const ref = useRef(null);

  useEffect(() => {
    if (!abierto) return;
    const cerrar = () => setAbierto(false);
    const porTecla = (e) => { if (e.key === "Escape") setAbierto(false); };
    window.addEventListener("click", cerrar);
    window.addEventListener("keydown", porTecla);
    return () => {
      window.removeEventListener("click", cerrar);
      window.removeEventListener("keydown", porTecla);
    };
  }, [abierto]);

  function alternar() {
    const r = ref.current?.getBoundingClientRect();
    if (r) setLado(r.right - ANCHO_MENU_DESCARGA < 8 ? "left" : "right");
    setAbierto((v) => !v);
  }

  return (
    <div ref={ref} className="control-descargar" style={{ position: "relative" }} onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        onClick={alternar}
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={abierto}
        style={{
          ...exportStyles.boton,
          opacity: disabled ? 0.5 : 1,
          cursor: disabled ? "not-allowed" : "pointer",
        }}
        title={titulo}
      >
        <FileDown size={14} /> {etiqueta} <ChevronDown size={13} style={{ marginLeft: -2 }} />
      </button>
      {abierto && !disabled && (
        <div role="menu" className="menu-descargar" style={{ ...exportStyles.menu, right: lado === "right" ? 0 : "auto", left: lado === "left" ? 0 : "auto" }}>
          {grupos.filter(Boolean).map((g, gi) => (
            <div key={g.titulo || gi} style={gi > 0 ? { borderTop: "1px solid #eef2f7", marginTop: 4, paddingTop: 4 } : undefined}>
              {g.titulo && <div style={exportStyles.grupo}>{g.titulo}</div>}
              {g.opciones.map((o) => {
                const Icono = o.icono;
                return (
                  <button
                    key={o.id}
                    type="button"
                    role="menuitem"
                    className={`opcion-descargar opcion-${o.id}`}
                    disabled={o.disabled}
                    title={o.disabled ? o.motivo : undefined}
                    style={{ ...exportStyles.opcion, opacity: o.disabled ? 0.45 : 1, cursor: o.disabled ? "not-allowed" : "pointer" }}
                    onClick={() => {
                      setAbierto(false);
                      o.onClick();
                    }}
                  >
                    {Icono && <Icono size={14} />} {o.texto}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const exportStyles = {
  boton: {
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    padding: "9px 14px",
    background: "#fff",
    color: "#475569",
    border: "1px solid #cbd5e1",
    borderRadius: 999,
    fontSize: 13,
    fontWeight: 600,
  },
  menu: {
    position: "absolute",
    top: "calc(100% + 6px)",
    right: 0,
    background: "#fff",
    border: "1px solid #e2e8f0",
    borderRadius: 10,
    boxShadow: "0 12px 28px rgba(15,23,42,0.14)",
    padding: 6,
    zIndex: 60,
    width: ANCHO_MENU_DESCARGA,
    maxWidth: "calc(100vw - 24px)",
    boxSizing: "border-box",
  },
  grupo: {
    padding: "6px 12px 3px",
    fontSize: 11,
    fontWeight: 800,
    color: "#64748b",
    textTransform: "uppercase",
    letterSpacing: ".04em",
  },
  opcion: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    width: "100%",
    textAlign: "left",
    padding: "9px 12px",
    background: "transparent",
    border: "none",
    borderRadius: 8,
    fontSize: 13,
    color: "#334155",
    fontWeight: 500,
    cursor: "pointer",
  },
};

function EstadoBanner({ info, criticos = [], bajos = [] }) {
  const tonoMap = {
    verde: {
      bg: "rgba(34,197,94,0.08)",
      border: "rgba(34,197,94,0.22)",
      color: "#15803d",
      icono: CheckCircle2,
    },
    amarillo: {
      bg: "rgba(245,158,11,0.10)",
      border: "rgba(245,158,11,0.25)",
      color: "#b45309",
      icono: AlertTriangle,
    },
    rojo: {
      bg: "rgba(239,68,68,0.08)",
      border: "rgba(239,68,68,0.22)",
      color: "#b91c1c",
      icono: AlertCircle,
    },
  };
  const cfg = tonoMap[info.tono];
  const Icono = cfg.icono;
  const tieneProblemas = criticos.length > 0 || bajos.length > 0;

  return (
    <div
      style={{
        marginTop: 18,
        padding: "14px 16px",
        background: cfg.bg,
        border: `1px solid ${cfg.border}`,
        borderRadius: 12,
        display: "flex",
        gap: 12,
        alignItems: "flex-start",
        color: cfg.color,
        position: "relative",
        zIndex: 1,
      }}
    >
      <Icono size={20} style={{ flexShrink: 0, marginTop: 1 }} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 13.5, fontWeight: 700 }}>{info.titulo}</div>
        <div style={{ fontSize: 12.5, marginTop: 2, opacity: 0.85, lineHeight: 1.45 }}>
          {info.mensaje}
        </div>

        {tieneProblemas && (
          <div style={{ marginTop: 10, display: "flex", flexDirection: "column", gap: 8 }}>
            {criticos.length > 0 && (
              <ListaProductosBanner
                etiqueta="Críticos"
                productos={criticos}
                color="#b91c1c"
                bg="#fee2e2"
                borde="rgba(239,68,68,0.30)"
              />
            )}
            {bajos.length > 0 && (
              <ListaProductosBanner
                etiqueta="Bajos"
                productos={bajos}
                color="#b45309"
                bg="#fef3c7"
                borde="rgba(245,158,11,0.30)"
              />
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function ListaProductosBanner({ etiqueta, productos, color, bg, borde }) {
  const MAX_VISIBLES = 6;
  const visibles = productos.slice(0, MAX_VISIBLES);
  const extra = productos.length - visibles.length;

  return (
    <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
      <span
        style={{
          fontSize: 10.5,
          fontWeight: 800,
          color,
          textTransform: "uppercase",
          letterSpacing: 0.7,
          marginRight: 2,
        }}
      >
        {etiqueta}:
      </span>
      {visibles.map((p, idx) => {
        const actual = p.stock_actual || 0;
        const unidad = p.unidad ? ` ${p.unidad}` : "";
        return (
          <span
            key={idx}
            title={`Stock actual declarado: ${actual}${unidad}`}
            style={{
              display: "inline-block",
              padding: "3px 12px",
              background: bg,
              color,
              border: `1px solid ${borde}`,
              borderRadius: 999,
              fontSize: 12,
              fontWeight: 600,
              lineHeight: 1.6,
              maxWidth: 260,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
              fontVariantNumeric: "tabular-nums",
            }}
          >
            {p.nombre}
            <span style={{ opacity: 0.45, margin: "0 6px" }}>·</span>
            <span style={{ fontWeight: 700 }}>
              {actual}
              {unidad}
            </span>
          </span>
        );
      })}
      {extra > 0 && (
        <span
          style={{
            fontSize: 11,
            fontWeight: 600,
            color,
            opacity: 0.75,
            padding: "3px 6px",
          }}
        >
          +{extra} más
        </span>
      )}
    </div>
  );
}

function MetricCard({ label, valor, tono, pulse }) {
  const tonoMap = {
    neutro: {
      bg: "rgba(255,255,255,0.7)",
      color: "#0f172a",
      borde: "rgba(15,118,110,0.10)",
      icono: PackageMini,
      iconoColor: "#0f766e",
    },
    verde: {
      bg: "rgba(220,252,231,0.85)",
      color: "#15803d",
      borde: "rgba(34,197,94,0.22)",
      icono: CheckMini,
      iconoColor: "#22c55e",
    },
    amarillo: {
      bg: "rgba(254,243,199,0.85)",
      color: "#b45309",
      borde: "rgba(245,158,11,0.25)",
      icono: WarnMini,
      iconoColor: "#f59e0b",
    },
    rojo: {
      bg: "rgba(254,226,226,0.85)",
      color: "#b91c1c",
      borde: "rgba(239,68,68,0.25)",
      icono: AlertMini,
      iconoColor: "#ef4444",
    },
  };
  const cfg = tonoMap[tono] || tonoMap.neutro;
  const Icono = cfg.icono;
  return (
    <div
      className={pulse ? "metric-pulse" : ""}
      style={{
        ...styles.metricCard,
        background: cfg.bg,
        color: cfg.color,
        border: `1px solid ${cfg.borde}`,
      }}
    >
      <div style={styles.metricIconoWrap}>
        <Icono color={cfg.iconoColor} />
      </div>
      <div style={styles.metricValor}>{valor}</div>
      <div style={styles.metricLabel}>{label}</div>
    </div>
  );
}

// Iconos mini SVG inline — más livianos que lucide para chips chicos.
function PackageMini({ color }) {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
      <path d="M16.5 9.4 7.5 4.21" />
      <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
      <polyline points="3.27 6.96 12 12.01 20.73 6.96" />
    </svg>
  );
}
function CheckMini({ color }) {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="20 6 9 17 4 12" />
    </svg>
  );
}
function WarnMini({ color }) {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
      <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
      <line x1="12" y1="9" x2="12" y2="13" />
      <line x1="12" y1="17" x2="12.01" y2="17" />
    </svg>
  );
}
function AlertMini({ color }) {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10" />
      <line x1="12" y1="8" x2="12" y2="12" />
      <line x1="12" y1="16" x2="12.01" y2="16" />
    </svg>
  );
}

function getIniciales(nombre) {
  const s = String(nombre || "").trim();
  if (!s) return "?";
  const parts = s.split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

/* ──────────────────────────────────────────────────────────────────────
   Footer enriquecido con contactos y RRSS — solo visible dentro del portal
   ya autenticado, sin saturar el login ni la pantalla de acuerdo.
   ────────────────────────────────────────────────────────────────────── */
function FooterContacto() {
  const anio = new Date().getFullYear();
  return (
    <footer style={stylesFooter.wrap} className="nvd-pie-portal">
      <div style={stylesFooter.inner} data-portal-footer>
        <span style={stylesFooter.copy}>© {anio} Amsodent Medical</span>

        <span style={stylesFooter.contactos}>
          <a href="tel:+56228540000" style={stylesFooter.item}>
            <Phone size={12} /> +56 2 2854 0000
          </a>
          <span style={stylesFooter.sep} />
          <a
            href="mailto:contacto@amsodentmedical.cl"
            style={stylesFooter.item}
          >
            <Mail size={12} /> contacto@amsodentmedical.cl
          </a>
        </span>

        <span style={stylesFooter.acciones}>
          <a
            href="https://www.instagram.com/amsodentmedical"
            target="_blank"
            rel="noopener noreferrer"
            style={stylesFooter.iconBtn}
            data-social
            title="Instagram"
          >
            <Instagram size={13} />
          </a>
          <a
            href="https://wa.me/56228540000"
            target="_blank"
            rel="noopener noreferrer"
            style={stylesFooter.iconBtn}
            data-social
            title="WhatsApp"
          >
            <MessageCircle size={13} />
          </a>
          <a
            href="https://www.amsodentmedical.cl"
            target="_blank"
            rel="noopener noreferrer"
            style={stylesFooter.iconBtn}
            data-social
            title="Sitio web"
          >
            <Globe size={13} />
          </a>
        </span>
      </div>
    </footer>
  );
}

const stylesFooter = {
  wrap: {
    borderTop: "1px solid rgba(15,118,110,0.10)",
    background: "rgba(255,255,255,0.70)",
    backdropFilter: "blur(8px)",
  },
  inner: {
    maxWidth: 1200,
    margin: "0 auto",
    padding: "8px 24px",
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 16,
    flexWrap: "wrap",
    fontSize: 11.5,
    color: "#64748b",
  },
  copy: { fontWeight: 500 },
  contactos: {
    display: "inline-flex",
    alignItems: "center",
    gap: 10,
    flexWrap: "wrap",
  },
  item: {
    display: "inline-flex",
    alignItems: "center",
    gap: 5,
    color: "#475569",
    textDecoration: "none",
    fontWeight: 500,
  },
  sep: {
    width: 1,
    height: 12,
    background: "rgba(15,118,110,0.18)",
  },
  acciones: {
    display: "inline-flex",
    alignItems: "center",
    gap: 5,
  },
  iconBtn: {
    width: 24,
    height: 24,
    borderRadius: 7,
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    background: "#ffffff",
    border: "1px solid rgba(15,118,110,0.14)",
    color: TEAL,
    textDecoration: "none",
    transition: "transform .15s ease, box-shadow .15s ease",
  },
};

function ToastFlotante({ toast, onClose }) {
  const cfg =
    toast.type === "error"
      ? { color: "#b91c1c", bg: "#fee2e2", icono: AlertCircle }
      : toast.type === "warning"
        ? { color: "#b45309", bg: "#fef3c7", icono: AlertTriangle }
        : { color: "#15803d", bg: "#dcfce7", icono: CheckCircle2 };
  const Icono = cfg.icono;
  const titulo =
    toast.titulo ||
    (toast.type === "error"
      ? "Hubo un problema"
      : toast.type === "warning"
        ? "Aviso"
        : "Listo");

  return (
    <div className="anim-toast" style={styles.toast}>
      <div style={{ ...styles.toastBarra, background: cfg.color }} />
      <div style={{ ...styles.toastIcono, background: cfg.bg, color: cfg.color }}>
        <Icono size={20} />
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={styles.toastTitulo}>{titulo}</div>
        {toast.mensaje && (
          <div style={styles.toastMensaje}>{toast.mensaje}</div>
        )}
      </div>
      <button
        type="button"
        onClick={onClose}
        style={styles.toastCerrar}
        title="Cerrar"
        aria-label="Cerrar notificación"
      >
        ×
      </button>
    </div>
  );
}

function fmtFechaHora(iso) {
  if (!iso) return "—";
  try {
    const d = new Date(iso);
    return d.toLocaleString("es-CL", { dateStyle: "short", timeStyle: "short" });
  } catch {
    return String(iso);
  }
}

/* ──────────────────────────────────────────────────────────────────────
   Estilos
   ────────────────────────────────────────────────────────────────────── */
const styles = {
  root: {
    minHeight: "100vh",
    fontFamily: '"Jost", system-ui, -apple-system, Arial, sans-serif',
    color: "#0f172a",
    position: "relative",
    overflow: "hidden",
  },
  fondo: {
    position: "fixed",
    inset: 0,
    background: "linear-gradient(135deg, #f0fdfa 0%, #ecfeff 50%, #f0f9ff 100%)",
    zIndex: 0,
  },
  fondoPattern: {
    position: "fixed",
    inset: 0,
    background:
      "radial-gradient(circle at 20% 30%, rgba(15,118,110,0.08) 0%, transparent 40%), radial-gradient(circle at 80% 70%, rgba(37,183,189,0.10) 0%, transparent 50%)",
    zIndex: 0,
    pointerEvents: "none",
  },
  shell: {
    position: "relative",
    zIndex: 1,
    minHeight: "100vh",
    display: "flex",
    flexDirection: "column",
  },
  header: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    padding: "16px 32px",
    borderBottom: "1px solid rgba(15,118,110,0.10)",
    background: "rgba(255,255,255,0.82)",
    backdropFilter: "blur(12px)",
    WebkitBackdropFilter: "blur(12px)",
    position: "sticky",
    top: 0,
    zIndex: 50,
  },
  brand: { display: "flex", alignItems: "center", gap: 16 },
  brandLogo: { height: 42, width: "auto", display: "block" },
  brandDivider: {
    width: 1,
    height: 32,
    background:
      "linear-gradient(180deg, rgba(15,118,110,0) 0%, rgba(15,118,110,0.32) 50%, rgba(15,118,110,0) 100%)",
    flexShrink: 0,
  },
  brandTextWrap: {
    display: "flex",
    flexDirection: "column",
    gap: 2,
    lineHeight: 1.15,
  },
  brandEyebrow: {
    fontSize: 10.5,
    color: "#64748b",
    textTransform: "uppercase",
    letterSpacing: 1.4,
    fontWeight: 700,
  },
  brandTitle: {
    fontSize: 16,
    fontWeight: 700,
    color: TEAL,
    letterSpacing: -0.2,
  },
  btnGhost: {
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    border: "1px solid rgba(15,118,110,0.2)",
    background: "#fff",
    color: TEAL,
    fontSize: 13,
    fontWeight: 500,
    padding: "8px 14px",
    borderRadius: 8,
    cursor: "pointer",
  },
  btnGhostFlat: {
    border: "1px solid #cbd5e1",
    background: "#fff",
    color: "#475569",
    fontSize: 14,
    fontWeight: 500,
    padding: "11px 18px",
    borderRadius: 10,
    cursor: "pointer",
  },
  main: { flex: 1, padding: "32px 24px 60px", maxWidth: 1200, margin: "0 auto", width: "100%" },
  footer: {
    borderTop: "1px solid rgba(15,118,110,0.08)",
    padding: "16px 28px",
    background: "rgba(255,255,255,0.7)",
    backdropFilter: "blur(8px)",
  },
  footerInner: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 12,
    color: "#475569",
    fontSize: 12,
  },
  footerBrand: { display: "flex", alignItems: "center", gap: 8 },
  footerLinks: { display: "flex", gap: 18 },
  footerLink: {
    display: "inline-flex",
    alignItems: "center",
    gap: 4,
    color: "#64748b",
    textDecoration: "none",
  },

  // Acuerdo
  acuerdoWrap: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    paddingTop: 20,
    width: "100%",
  },
  acuerdoCard: {
    background: "#fff",
    borderRadius: 18,
    boxShadow: "0 20px 50px rgba(15,118,110,0.10)",
    border: "1px solid rgba(15,118,110,0.08)",
    padding: "36px 40px",
    maxWidth: 620,
    width: "100%",
    textAlign: "center",
  },
  acuerdoIcon: {
    width: 64,
    height: 64,
    margin: "0 auto 18px",
    borderRadius: 18,
    background: `linear-gradient(135deg, ${TEAL}, ${TEAL_LIGHT})`,
    color: "#fff",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    boxShadow: "0 10px 25px rgba(15,118,110,0.30)",
  },
  acuerdoTitulo: { fontSize: 24, fontWeight: 700, color: "#0f172a", margin: "0 0 8px" },
  acuerdoSub: {
    color: "#475569",
    fontSize: 14,
    lineHeight: 1.55,
    margin: "0 0 22px",
  },
  identidadConfirmada: {
    padding: "14px 18px",
    background: "#f0fdfa",
    border: `1px solid ${TEAL_LIGHT}30`,
    borderRadius: 12,
    marginBottom: 20,
    textAlign: "center",
  },
  identidadEmpresa: {
    fontSize: 16,
    fontWeight: 800,
    color: "#0f172a",
    lineHeight: 1.2,
  },
  identidadRut: {
    fontSize: 12,
    color: TEAL,
    fontWeight: 600,
    marginTop: 4,
    fontVariantNumeric: "tabular-nums",
  },
  acuerdoLista: {
    display: "flex",
    flexDirection: "column",
    gap: 14,
    margin: "0 0 24px",
    textAlign: "left",
  },
  acuerdoBloque: {
    display: "flex",
    gap: 14,
    padding: "14px 16px",
    background: "#f8fafc",
    borderRadius: 12,
    border: "1px solid #e2e8f0",
  },
  acuerdoBloqueIcono: {
    width: 38,
    height: 38,
    borderRadius: 10,
    background: "#ecfeff",
    color: TEAL,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  acuerdoBloqueTitulo: { fontSize: 14, fontWeight: 600, color: "#0f172a", marginBottom: 2 },
  acuerdoBloqueTexto: { fontSize: 13, color: "#475569", lineHeight: 1.5 },
  checkboxRow: {
    display: "flex",
    alignItems: "flex-start",
    gap: 12,
    padding: "14px 16px",
    background: "#f0fdfa",
    border: `1px solid ${TEAL_LIGHT}50`,
    borderRadius: 12,
    margin: "0 0 18px",
    fontSize: 13,
    color: "#0f172a",
    lineHeight: 1.5,
    textAlign: "left",
    cursor: "pointer",
  },
  checkbox: { width: 18, height: 18, accentColor: TEAL, marginTop: 2, flexShrink: 0, cursor: "pointer" },
  btnPrimario: {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    background: `linear-gradient(135deg, ${TEAL}, ${TEAL_LIGHT})`,
    color: "#fff",
    border: "none",
    fontSize: 15,
    fontWeight: 600,
    padding: "13px 28px",
    borderRadius: 10,
    cursor: "pointer",
    width: "100%",
    boxShadow: "0 10px 22px rgba(15,118,110,0.28)",
  },
  // Botones compactos del mantenedor de usuarios (2026-09-16).
  btnPrimarioChico: {
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    background: `linear-gradient(135deg, ${TEAL}, ${TEAL_LIGHT})`,
    color: "#fff",
    border: "none",
    fontSize: 13,
    fontWeight: 700,
    padding: "9px 16px",
    borderRadius: 10,
    cursor: "pointer",
  },
  btnSecundarioChico: {
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    background: "#fff",
    color: "#334155",
    border: "1px solid #e2e8f0",
    fontSize: 13,
    fontWeight: 600,
    padding: "9px 16px",
    borderRadius: 10,
    cursor: "pointer",
  },
  btnSecundarioOutline: {
    display: "inline-flex",
    alignItems: "center",
    gap: 8,
    background: "#fff",
    color: TEAL,
    border: `1.5px solid ${TEAL}30`,
    fontSize: 13.5,
    fontWeight: 600,
    padding: "9px 18px",
    borderRadius: 999,
    cursor: "pointer",
    transition: "border-color .15s ease, background .15s ease, transform .15s ease",
  },
  btnPrimarioCompacto: {
    display: "inline-flex",
    alignItems: "center",
    gap: 8,
    background: `linear-gradient(135deg, ${TEAL}, ${TEAL_LIGHT})`,
    color: "#fff",
    border: "none",
    fontSize: 13.5,
    fontWeight: 600,
    padding: "10px 20px",
    borderRadius: 999,
    cursor: "pointer",
    boxShadow: "0 8px 18px rgba(15,118,110,0.26)",
  },
  btnSecundario: {
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    background: TEAL,
    color: "#fff",
    border: "none",
    fontSize: 13,
    fontWeight: 500,
    padding: "9px 14px",
    borderRadius: 8,
    cursor: "pointer",
  },
  btnEliminar: {
    border: "none",
    background: "transparent",
    color: "#94a3b8",
    cursor: "pointer",
    padding: 6,
    borderRadius: 6,
  },

  // Brand mark fijo en la esquina superior izquierda (login/acuerdo)
  loginBrandFixed: {
    position: "absolute",
    top: 28,
    left: 32,
    display: "flex",
    alignItems: "center",
    gap: 12,
    zIndex: 5,
  },
  loginBrandFixedLogo: {
    height: 36,
    width: "auto",
    display: "block",
  },
  loginBrandFixedEyebrow: {
    fontSize: 10.5,
    color: "#64748b",
    textTransform: "uppercase",
    letterSpacing: 1.4,
    fontWeight: 700,
    paddingLeft: 12,
    borderLeft: "1px solid rgba(15,118,110,0.18)",
  },

  // Wrapper que centra verticalmente el login + acuerdo
  loginViewport: {
    minHeight: "calc(100vh - 110px)", // descuenta header (no presente aquí) + footer aprox
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    padding: "20px 0 40px",
    gap: 28,
    width: "100%",
  },
  loginBrand: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: 6,
  },
  loginBrandLogo: {
    height: 44,
    width: "auto",
    display: "block",
  },
  loginBrandEyebrow: {
    fontSize: 10.5,
    color: "#64748b",
    textTransform: "uppercase",
    letterSpacing: 1.4,
    fontWeight: 700,
  },

  // Login (layout 2 columnas)
  loginGrid: {
    display: "grid",
    gridTemplateColumns: "1.1fr 1fr",
    gap: 48,
    alignItems: "center",
    maxWidth: 1080,
    margin: "0 auto",
    paddingTop: 8,
  },
  loginPitch: {
    color: "#0f172a",
    minWidth: 0,
  },
  brandMark: {
    display: "inline-flex",
    alignItems: "center",
    gap: 16,
    marginBottom: 26,
  },
  brandMarkLogo: {
    height: 52,
    width: "auto",
    display: "block",
    flexShrink: 0,
  },
  brandMarkDivider: {
    width: 1,
    height: 36,
    background:
      "linear-gradient(180deg, rgba(15,118,110,0) 0%, rgba(15,118,110,0.35) 50%, rgba(15,118,110,0) 100%)",
    flexShrink: 0,
  },
  brandMarkInfo: {
    display: "flex",
    flexDirection: "column",
    gap: 3,
    lineHeight: 1.2,
  },
  brandMarkEyebrow: {
    fontSize: 11,
    fontWeight: 800,
    color: TEAL,
    textTransform: "uppercase",
    letterSpacing: 1.4,
  },
  brandMarkSub: {
    fontSize: 12.5,
    color: "#64748b",
    fontWeight: 500,
  },
  loginHero: {
    fontSize: 38,
    fontWeight: 800,
    color: "#0f172a",
    lineHeight: 1.1,
    margin: "0 0 16px",
    letterSpacing: -0.5,
  },
  // El gradiente animado vive enteramente en la clase `.hero-shine` para
  // que el shine pueda animarse. Solo dejamos display:inline-block acá.
  loginHeroAccent: {
    display: "inline-block",
  },
  loginHeroSub: {
    fontSize: 15,
    color: "#475569",
    lineHeight: 1.55,
    margin: "0 0 28px",
    maxWidth: 460,
  },
  featuresList: {
    listStyle: "none",
    padding: 0,
    margin: "0 0 24px",
    display: "flex",
    flexDirection: "column",
    gap: 16,
  },
  featureItem: {
    display: "flex",
    gap: 14,
    alignItems: "flex-start",
  },
  featureIcono: {
    width: 38,
    height: 38,
    borderRadius: 10,
    background: "rgba(15,118,110,0.10)",
    color: TEAL,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  featureTitulo: {
    fontSize: 14,
    fontWeight: 700,
    color: "#0f172a",
    marginBottom: 2,
  },
  featureTexto: {
    fontSize: 13,
    color: "#64748b",
    lineHeight: 1.45,
  },
  loginAyuda: {
    display: "inline-flex",
    alignItems: "center",
    gap: 8,
    padding: "10px 14px",
    background: "rgba(15,118,110,0.06)",
    border: "1px dashed rgba(15,118,110,0.20)",
    borderRadius: 10,
    fontSize: 12.5,
    color: "#475569",
    lineHeight: 1.4,
  },
  loginFormCol: {
    display: "flex",
    justifyContent: "center",
    minWidth: 0,
  },
  loginCard: {
    background: "#fff",
    borderRadius: 20,
    boxShadow:
      "0 30px 60px rgba(15,118,110,0.12), 0 4px 10px rgba(15,118,110,0.04)",
    border: "1px solid rgba(15,118,110,0.08)",
    padding: "38px 42px",
    maxWidth: 440,
    width: "100%",
    textAlign: "center",
    position: "relative",
    overflow: "hidden",
  },
  loginCardGlow: {
    position: "absolute",
    top: -80,
    left: "50%",
    transform: "translateX(-50%)",
    width: 280,
    height: 280,
    background:
      "radial-gradient(circle, rgba(37,183,189,0.18) 0%, transparent 70%)",
    pointerEvents: "none",
    filter: "blur(2px)",
  },
  loginTitulo: { fontSize: 22, fontWeight: 700, margin: "0 0 6px" },
  loginSub: { fontSize: 13, color: "#64748b", lineHeight: 1.5, margin: "0 0 22px" },
  loginPie: {
    marginTop: 18,
    paddingTop: 14,
    borderTop: "1px solid #f1f5f9",
    fontSize: 11,
    color: "#94a3b8",
    fontWeight: 500,
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    justifyContent: "center",
    width: "100%",
  },
  form: { display: "flex", flexDirection: "column", gap: 14, textAlign: "left" },
  label: { fontSize: 12, color: "#64748b", fontWeight: 600, textTransform: "uppercase", letterSpacing: 0.4 },
  opt: { textTransform: "none", color: "#94a3b8", fontWeight: 400 },
  input: {
    width: "100%",
    marginTop: 6,
    padding: "11px 14px",
    border: "1.5px solid #e2e8f0",
    borderRadius: 10,
    fontSize: 14,
    color: "#0f172a",
    outline: "none",
    boxSizing: "border-box",
    transition: "border .15s, box-shadow .15s",
  },
  errorBox: {
    padding: "10px 12px",
    background: "#fee2e2",
    color: "#991b1b",
    border: "1px solid #fecaca",
    borderRadius: 8,
    fontSize: 13,
  },
  verClaveBtn: {
    position: "absolute",
    right: 8,
    top: "50%",
    transform: "translateY(-50%)",
    background: "transparent",
    border: "none",
    color: "#94a3b8",
    cursor: "pointer",
    padding: 6,
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
  },
  linkRecuperar: {
    background: "transparent",
    border: "none",
    color: TEAL,
    fontSize: 13,
    fontWeight: 600,
    cursor: "pointer",
    marginTop: 2,
    padding: 4,
    alignSelf: "center",
  },
  solicitarAcceso: {
    marginTop: 16,
    paddingTop: 14,
    borderTop: "1px solid #f1f5f9",
    fontSize: 13.5,
    color: "#475569",
    position: "relative",
  },
  solicitarAccesoLink: { color: TEAL, fontWeight: 700, textDecoration: "underline", textUnderlineOffset: 3 },
  modalOverlay: {
    position: "fixed",
    inset: 0,
    background: "rgba(15,23,42,0.72)",
    backdropFilter: "blur(6px)",
    WebkitBackdropFilter: "blur(6px)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    padding: 16,
    zIndex: 1000,
  },
  modalRecuperar: {
    position: "relative",
    width: "100%",
    maxWidth: 440,
    maxHeight: "90vh",
    overflowY: "auto",
    scrollbarWidth: "thin",
    background: "#fff",
    borderRadius: 18,
    padding: "26px 24px 22px",
    boxShadow: "0 24px 60px rgba(15,23,42,0.28)",
    textAlign: "center",
  },
  modalCerrar: {
    position: "absolute",
    top: 14,
    right: 14,
    background: "#f1f5f9",
    border: "none",
    borderRadius: 9,
    width: 32,
    height: 32,
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    color: "#64748b",
    cursor: "pointer",
  },

  // Declaración
  declWrap: { display: "flex", flexDirection: "column", gap: 22 },

  // Hero card del cliente
  heroCard: {
    position: "relative",
    background:
      "linear-gradient(135deg, #ffffff 0%, #f0fdfa 60%, #ecfeff 100%)",
    borderRadius: 20,
    border: "1px solid rgba(15,118,110,0.10)",
    boxShadow:
      "0 18px 44px rgba(15,118,110,0.08), 0 2px 6px rgba(15,118,110,0.04)",
    padding: "22px 26px",
    overflow: "hidden",
    transition: "box-shadow .25s ease, transform .25s ease",
  },
  heroGlow: {
    position: "absolute",
    top: -140,
    right: -120,
    width: 340,
    height: 340,
    borderRadius: "50%",
    background:
      "radial-gradient(circle, rgba(37,183,189,0.18) 0%, transparent 65%)",
    pointerEvents: "none",
    filter: "blur(2px)",
  },
  heroTop: {
    position: "relative",
    zIndex: 1,
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 22,
  },
  heroLeft: { display: "flex", gap: 16, alignItems: "center", minWidth: 0, flex: 1 },
  avatarRing: {
    width: 64,
    height: 64,
    borderRadius: "50%",
    background: `linear-gradient(135deg, ${TEAL} 0%, ${TEAL_LIGHT} 100%)`,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
    boxShadow:
      "0 10px 24px rgba(15,118,110,0.22), inset 0 0 0 1px rgba(255,255,255,0.18)",
  },
  avatar: {
    width: "100%",
    height: "100%",
    borderRadius: "50%",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    fontSize: 20,
    fontWeight: 700,
    color: "#fff",
    letterSpacing: 0.5,
    textShadow: "0 1px 2px rgba(0,0,0,0.10)",
  },
  heroEyebrow: {
    fontSize: 10.5,
    color: "#64748b",
    textTransform: "uppercase",
    letterSpacing: 1.2,
    fontWeight: 700,
    marginBottom: 3,
  },
  heroNombre: {
    fontSize: 22,
    fontWeight: 700,
    color: "#0f172a",
    lineHeight: 1.15,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    textTransform: "capitalize",
    letterSpacing: -0.2,
  },
  heroMeta: {
    display: "flex",
    alignItems: "center",
    gap: 10,
    marginTop: 6,
    flexWrap: "wrap",
  },
  heroRut: {
    fontSize: 13,
    color: "#475569",
    fontWeight: 600,
    fontVariantNumeric: "tabular-nums",
  },
  heroDivider: {
    width: 3,
    height: 3,
    borderRadius: "50%",
    background: "#cbd5e1",
  },
  heroUltimaInline: { fontSize: 12, color: "#64748b" },

  // KPIs en el hero
  kpiRow: { display: "flex", gap: 8, flexWrap: "wrap" },
  metricCard: {
    position: "relative",
    minWidth: 76,
    padding: "10px 14px 9px",
    borderRadius: 12,
    textAlign: "center",
    backdropFilter: "blur(8px)",
    transition: "transform .2s ease, box-shadow .2s ease",
    cursor: "default",
  },
  metricIconoWrap: {
    position: "absolute",
    top: 8,
    right: 8,
    opacity: 0.55,
  },
  metricValor: {
    fontSize: 22,
    fontWeight: 800,
    lineHeight: 1,
    marginTop: 6,
    fontVariantNumeric: "tabular-nums",
  },
  metricLabel: {
    fontSize: 10,
    fontWeight: 700,
    textTransform: "uppercase",
    letterSpacing: 0.8,
    marginTop: 5,
    opacity: 0.8,
  },

  declCard: {
    background: "#fff",
    borderRadius: 18,
    border: "1px solid #e2e8f0",
    boxShadow: "0 10px 30px rgba(15,23,42,0.05)",
    overflow: "hidden",
  },
  declCardHeader: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    padding: "18px 22px",
    borderBottom: "1px solid #f1f5f9",
    gap: 12,
    flexWrap: "wrap",
  },
  declTitulo: { fontSize: 16, fontWeight: 700, color: "#0f172a" },
  declSub: { fontSize: 12, color: "#64748b", marginTop: 2 },

  tablaWrap: { overflowX: "auto" },
  tabla: { width: "100%", borderCollapse: "collapse", minWidth: 720 },
  th: {
    textAlign: "left",
    padding: "10px 8px",
    fontSize: 10,
    fontWeight: 700,
    color: "#64748b",
    textTransform: "uppercase",
    letterSpacing: 0.4,
    background: "linear-gradient(180deg, #f8fafc 0%, #f1f5f9 100%)",
    borderBottom: "1px solid #e2e8f0",
  },
  tr: {
    transition: "background .15s ease, transform .15s ease",
  },
  td: {
    padding: "9px 8px",
    borderBottom: "1px solid #f1f5f9",
    fontSize: 13,
    color: "#0f172a",
    verticalAlign: "middle",
  },
  cellInput: {
    width: "100%",
    border: "1px solid transparent",
    background: "transparent",
    padding: "6px 7px",
    fontSize: 13,
    color: "#0f172a",
    borderRadius: 8,
    outline: "none",
    transition: "background .15s ease, border-color .15s ease, box-shadow .15s ease",
  },

  declFooter: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    padding: "16px 22px",
    background: "#f8fafc",
    borderTop: "1px solid #e2e8f0",
    gap: 16,
    flexWrap: "wrap",
  },
  declLeyenda: {
    display: "flex",
    flexWrap: "wrap",
    gap: 14,
    fontSize: 12,
    fontWeight: 500,
  },
  leyendaItem: { display: "inline-flex", alignItems: "center", gap: 6 },
  dot: { width: 10, height: 10, borderRadius: "50%", display: "inline-block" },

  histToggle: {
    width: "100%",
    display: "flex",
    alignItems: "center",
    gap: 10,
    padding: "16px 22px",
    background: "transparent",
    border: "none",
    cursor: "pointer",
    color: "#0f172a",
    fontSize: 14,
    fontWeight: 600,
  },

  toast: {
    position: "fixed",
    bottom: 24,
    right: 24,
    background: "#ffffff",
    borderRadius: 14,
    boxShadow: "0 20px 50px rgba(15,23,42,0.18), 0 2px 8px rgba(15,23,42,0.06)",
    border: "1px solid #e2e8f0",
    minWidth: 320,
    maxWidth: 420,
    zIndex: 9999,
    display: "flex",
    alignItems: "stretch",
    overflow: "hidden",
    padding: "14px 14px 14px 12px",
    gap: 12,
  },
  toastBarra: {
    position: "absolute",
    top: 0,
    bottom: 0,
    left: 0,
    width: 4,
  },
  toastIcono: {
    width: 38,
    height: 38,
    borderRadius: 10,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
    marginLeft: 4,
  },
  toastTitulo: {
    fontSize: 13.5,
    fontWeight: 700,
    color: "#0f172a",
    lineHeight: 1.3,
  },
  toastMensaje: {
    fontSize: 12.5,
    color: "#475569",
    lineHeight: 1.45,
    marginTop: 3,
  },
  toastCerrar: {
    border: "none",
    background: "transparent",
    color: "#94a3b8",
    fontSize: 22,
    lineHeight: 1,
    cursor: "pointer",
    padding: "0 4px",
    marginLeft: 4,
    alignSelf: "flex-start",
    transition: "color .15s ease",
  },
};

function Estilos() {
  return (
    <style>{`
      .anim-fade-up {
        animation: stockFadeUp .5s cubic-bezier(.4, 0, .2, 1);
      }
      @keyframes stockFadeUp {
        from { opacity: 0; transform: translateY(14px); }
        to   { opacity: 1; transform: translateY(0); }
      }

      @keyframes stockPing {
        0%, 100% { transform: scale(1); opacity: .9; }
        50%      { transform: scale(1.6); opacity: .35; }
      }

      .hero-card:hover {
        transform: translateY(-2px);
        box-shadow: 0 26px 60px rgba(15,118,110,0.14), 0 4px 10px rgba(15,118,110,0.06);
      }

      .metric-pulse {
        animation: metricPulseRed 2.2s ease-in-out infinite;
      }
      @keyframes metricPulseRed {
        0%, 100% { box-shadow: 0 0 0 0 rgba(239,68,68,.0), inset 0 0 0 1px rgba(239,68,68,.0); }
        50%      { box-shadow: 0 0 0 6px rgba(239,68,68,.10), inset 0 0 0 1px rgba(239,68,68,.20); }
      }

      .metric-pulse,
      [class*="metricCard"]:hover {
        transform: translateY(-1px);
      }

      .badge-pulse {
        animation: badgePulse 1.8s ease-in-out infinite;
      }
      @keyframes badgePulse {
        0%, 100% { box-shadow: 0 0 0 0 rgba(239,68,68,0); }
        50%      { box-shadow: 0 0 0 6px rgba(239,68,68,.18); }
      }

      .row-hover {
        transition: filter .18s ease;
      }
      .row-hover:hover {
        filter: brightness(.985);
      }
      .row-hover:hover input {
        background: rgba(255,255,255,0.55);
      }
      .row-hover:hover .btn-eliminar {
        opacity: 1;
      }
      .row-hover input:hover:not(:focus) {
        background: rgba(255,255,255,0.85);
        border-color: #e2e8f0 !important;
      }
      .btn-eliminar {
        opacity: .35;
        transition: opacity .15s ease, color .15s ease, background .15s ease;
      }
      .btn-eliminar:hover {
        opacity: 1;
        color: #dc2626 !important;
        background: #fee2e2 !important;
      }

      .btn-hover {
        transition: transform .15s ease, box-shadow .15s ease, background .15s ease;
      }
      .btn-hover:hover {
        transform: translateY(-1px);
        box-shadow: 0 6px 18px rgba(15,118,110,.30);
      }

      /* «Solicitar demo gratis»: resalta con fondo propio y un brillo cada 6 s, sin competir con «Ingresar». */
      .login-demo-btn {
        position: relative;
        overflow: hidden;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 12px;
        margin-top: 12px;
        padding: 9px 12px;
        border: 1.5px solid ${TEAL};
        border-radius: 12px;
        background: linear-gradient(135deg, #ccfbf1, #e6fbfb);
        box-shadow: 0 0 0 4px rgba(37,183,189,.16);
        color: #0f5f59;
        font-size: 14.5px;
        font-weight: 700;
        line-height: 1.3;
        text-align: left;
        text-decoration: none;
        transition: transform .15s ease, box-shadow .25s ease;
      }
      .login-demo-icono {
        display: grid;
        place-items: center;
        flex-shrink: 0;
        width: 36px;
        height: 36px;
        border-radius: 9px;
        background: linear-gradient(135deg, ${TEAL}, ${TEAL_LIGHT});
        color: #fff;
      }
      .login-demo-btn > * { position: relative; z-index: 1; } /* el brillo pasa por detrás */
      .login-demo-texto { min-width: 0; }
      .login-demo-texto small { display: block; margin-top: 1px; font-size: 12px; font-weight: 500; }
      .login-demo-flecha { flex-shrink: 0; margin-left: 4px; transition: transform .2s ease; }
      .login-demo-btn::after {
        content: '';
        position: absolute;
        inset: 0 auto 0 0;
        width: 45%;
        background: linear-gradient(110deg, transparent, rgba(255,255,255,.85), transparent);
        transform: translateX(-120%);
        animation: login-demo-brillo 6s ease-in-out 1.5s infinite;
        pointer-events: none;
      }
      @keyframes login-demo-brillo {
        0% { transform: translateX(-120%); }
        22%, 100% { transform: translateX(260%); }
      }
      .login-demo-btn:hover { transform: translateY(-1px); box-shadow: 0 0 0 4px rgba(37,183,189,.28), 0 10px 22px rgba(15,118,110,.2); }
      .login-demo-btn:hover .login-demo-flecha { transform: translateX(4px); }
      .login-demo-btn:focus-visible { outline: 3px solid ${TEAL}; outline-offset: 3px; }
      @media (prefers-reduced-motion: reduce) {
        .login-demo-btn, .login-demo-flecha { transition: none; }
        .login-demo-btn::after { animation: none; }
      }

      .btn-guardar-shine {
        position: relative;
        overflow: hidden;
        transition: transform .15s ease, box-shadow .25s ease;
      }
      .btn-guardar-shine::before {
        content: '';
        position: absolute;
        top: 0;
        left: -120%;
        width: 60%;
        height: 100%;
        background: linear-gradient(120deg, transparent 0%, rgba(255,255,255,.35) 50%, transparent 100%);
        transition: left .6s cubic-bezier(.4, 0, .2, 1);
        pointer-events: none;
      }
      .btn-guardar-shine:hover {
        transform: translateY(-1px);
        box-shadow: 0 16px 32px rgba(15,118,110,.38);
      }
      .btn-guardar-shine:hover::before {
        left: 130%;
      }
      .btn-guardar-shine:disabled {
        opacity: .7;
        cursor: progress;
      }

      input:focus {
        border-color: ${TEAL_LIGHT} !important;
        box-shadow: 0 0 0 3px rgba(37,183,189,0.18);
      }

      @media (max-width: 900px) {
        [data-portal-grid] {
          grid-template-columns: 1fr !important;
          gap: 28px !important;
        }
        [data-portal-footer] {
          justify-content: center;
          gap: 10px !important;
          text-align: center;
        }
      }

      @media (max-width: 640px) {
        [data-portal-header] { padding: 12px 16px !important; }
        [data-portal-main] { padding: 18px 14px 44px !important; }
      }

      a[data-social]:hover {
        transform: translateY(-2px);
        box-shadow: 0 8px 16px rgba(15,118,110,0.18) !important;
      }

      /* ── Orbes decorativos flotantes ───────────────────────────── */
      /* Los orbes se colocan a propósito fuera de la rejilla (right: -100px);
         sin recortar aquí ensanchaban la página y el portal se desplazaba
         de lado en cualquier pantalla. */
      [data-portal-grid] { position: relative; overflow: hidden; }
      .login-orb {
        position: absolute;
        border-radius: 50%;
        pointer-events: none;
        filter: blur(60px);
        z-index: 0;
      }
      .login-orb-a {
        top: -80px;
        right: -100px;
        width: 380px;
        height: 380px;
        background: radial-gradient(circle, rgba(37,183,189,.85) 0%, rgba(37,183,189,.10) 60%, transparent 80%);
        animation: orbFloatA 14s ease-in-out infinite;
      }
      .login-orb-b {
        bottom: -120px;
        left: -80px;
        width: 340px;
        height: 340px;
        background: radial-gradient(circle, rgba(45,212,191,.70) 0%, rgba(45,212,191,.10) 60%, transparent 80%);
        animation: orbFloatB 18s ease-in-out infinite;
      }
      .login-orb-c {
        top: 35%;
        left: 38%;
        width: 240px;
        height: 240px;
        background: radial-gradient(circle, rgba(15,118,110,.50) 0%, rgba(15,118,110,.06) 60%, transparent 80%);
        animation: orbPulse 8s ease-in-out infinite;
      }
      @keyframes orbFloatA {
        0%, 100% { transform: translate(0, 0) scale(1); }
        50%      { transform: translate(-30px, 30px) scale(1.08); }
      }
      @keyframes orbFloatB {
        0%, 100% { transform: translate(0, 0) scale(1); }
        50%      { transform: translate(40px, -20px) scale(1.12); }
      }
      @keyframes orbPulse {
        0%, 100% { transform: scale(1); opacity: .25; }
        50%      { transform: scale(1.18); opacity: .45; }
      }

      /* Aseguramos que el contenido quede por encima de los orbes */
      .login-orb ~ section { position: relative; z-index: 1; }

      /* ── Feature items: aparecen en cascada y hacen lift al hover ── */
      .feature-item {
        opacity: 0;
        transform: translateX(-12px);
        animation: featureSlideIn .55s cubic-bezier(.4, 0, .2, 1) forwards;
        transition: transform .25s ease;
        /* El margen negativo hacía que el área de hover sobresaliera 4px de la
           lista y dejaba a la página desbordada de forma permanente. Con solo
           el relleno el resaltado se ve igual y nada se sale. */
        padding: 4px;
        border-radius: 10px;
      }
      .feature-item:hover {
        transform: translateX(4px);
      }
      @keyframes featureSlideIn {
        from { opacity: 0; transform: translateX(-12px); }
        to   { opacity: 1; transform: translateX(0); }
      }

      /* ── Chip y caja de ayuda: aparecen con leve delay ── */
      .anim-chip {
        animation: chipPop .5s cubic-bezier(.4, 0, .2, 1);
      }
      @keyframes chipPop {
        from { opacity: 0; transform: scale(.92); }
        to   { opacity: 1; transform: scale(1); }
      }
      .anim-ayuda {
        opacity: 0;
        animation: fadeUp .5s cubic-bezier(.4, 0, .2, 1) forwards;
        animation-delay: 400ms;
      }
      @keyframes fadeUp {
        from { opacity: 0; transform: translateY(8px); }
        to   { opacity: 1; transform: translateY(0); }
      }

      /* ── Card del login: flotación sutil + entrada con bounce ── */
      .login-card-float {
        animation: cardEnter .65s cubic-bezier(.34, 1.56, .64, 1),
                   cardFloat 6s ease-in-out 1s infinite;
      }
      @keyframes cardEnter {
        from { opacity: 0; transform: translateY(20px) scale(.96); }
        to   { opacity: 1; transform: translateY(0) scale(1); }
      }
      @keyframes cardFloat {
        0%, 100% { transform: translateY(0); }
        50%      { transform: translateY(-6px); }
      }

      /* ── Brand (logo arriba del login): fade-down al cargar ── */
      .anim-brand {
        animation: brandFadeDown .55s cubic-bezier(.4, 0, .2, 1);
      }
      @keyframes brandFadeDown {
        from { opacity: 0; transform: translateY(-12px); }
        to   { opacity: 1; transform: translateY(0); }
      }

      /* ── Icono del candado: pop al cargar ── */
      .anim-icon-pop {
        animation: iconPop .7s cubic-bezier(.34, 1.56, .64, 1) .3s both;
      }
      @keyframes iconPop {
        from { opacity: 0; transform: scale(.4) rotate(-15deg); }
        to   { opacity: 1; transform: scale(1) rotate(0); }
      }

      /* ── Shine sobre "al día" ──
         El stop "highlight" del medio usa un cian luminoso (no blanco) para
         que nunca se confunda con el fondo claro y el texto siga siendo
         legible mientras la onda pasa. */
      .hero-shine {
        display: inline-block;
        background: linear-gradient(
          110deg,
          ${TEAL} 0%,
          ${TEAL_LIGHT} 30%,
          #5eead4 50%,
          ${TEAL_LIGHT} 70%,
          ${TEAL} 100%
        );
        background-size: 220% 100%;
        background-clip: text;
        -webkit-background-clip: text;
        -webkit-text-fill-color: transparent;
        color: ${TEAL};
        animation: heroShine 5s linear infinite;
      }
      @keyframes heroShine {
        0%   { background-position: 200% 0; }
        100% { background-position: -100% 0; }
      }


      .anim-toast {
        animation: toastSlideIn .35s cubic-bezier(.4, 0, .2, 1);
      }
      @keyframes toastSlideIn {
        from { opacity: 0; transform: translateY(20px) scale(.96); }
        to   { opacity: 1; transform: translateY(0) scale(1); }
      }
    `}</style>
  );
}
