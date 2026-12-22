import { Link, useLocation, Outlet } from "react-router-dom";
import { supabase } from "../lib/supabase";
import { api } from "../lib/api";
import { useEffect, useState } from "react";
import { useUnsavedChanges } from "../context/UnsavedChangesContext";
import SessionTracker from "./SessionTracker";
import SesionBloqueada from "./SesionBloqueada";
import { marcarSalidaVoluntaria } from "../lib/bloqueoSesion";
import PresenceTracker from "./PresenceTracker";
import AvisoCredenciales from "./AvisoCredenciales";
import Avatar from "./Avatar";
import { permisosFallback, MODULOS_PAGOS_PROVEEDORES, veGestionCompras } from "../constants/modulos";
import {
  FilePlus,
  ClipboardList,
  FileText,
  FolderOpen,
  Vault,
  Package,
  Boxes,
  Users,
  ShoppingCart,
  Target,
  BarChart2,
  Activity,
  UserCog,
  UserCheck,
  LogOut,
  CreditCard,
  Gift,
  MessagesSquare,
  Mail,
  ChevronLeft,
  ChevronDown,
  Clock,
  MapPin,
  Trophy,
  BarChart3,
  Briefcase,
  Truck,
  Headphones,
  Wrench,
  Shield,
  PackageSearch,
  PackagePlus,
  CalendarRange,
  Wallet,
  KeyRound,
  Landmark,
  Receipt,
  LayoutDashboard,
  Scale,
  FilePieChart,
  CalendarDays,
  Inbox,
  Percent,
  Building2,
  Banknote,
  CalendarCheck,
  Gauge,
  UserCircle2,
  LifeBuoy,
  Plug,
  HeartHandshake,
  Clapperboard,
  UserPlus,
  Store,
  HandCoins,
  BellRing,
  Tags,
  MessageSquareWarning,
} from "lucide-react";
import NotificacionesMenu from "./NotificacionesMenu";
import RecordatoriosCorreo from "./RecordatoriosCorreo";
import RecordatoriosCierre from "./RecordatoriosCierre";
import RecordatoriosSeguimiento from "./RecordatoriosSeguimiento";
import GoogleAuthSync from "./GoogleAuthSync";
import DamarIAWidget from "./DamarIAWidget";
import Notas from "./notas/Notas";
import useChatNoLeidos from "../hooks/useChatNoLeidos";
import AvisoMensajeChat from "./AvisoMensajeChat";
import AvisoOcCargada from "./AvisoOcCargada";
// (2026-12-03) Adornos navideños: se muestran solos del 1 de diciembre al 6 de enero.
import {
  GorroNavidad, GuirnaldaLuces, NieveNavidad, PaisajeNavidad, RamaNavidad, TarjetaNavidad, TrineoNavidad,
} from "./navidad/Navidad";
import useNavidad, { atributosNavidad } from "../hooks/useNavidad";

const ROLE_LABELS = {
  admin:                "Administrador",
  jefe_ventas:          "Jefe de Ventas",
  jefe_ventas_especial: "Jefe de Ventas Especial",
  ventas:               "Ventas",
  ventas_especial:      "Ventas Especial",
  contabilidad:         "Contabilidad",
};

function labelRol(rol) {
  if (!rol) return "Usuario";
  const key = String(rol).trim();
  return ROLE_LABELS[key] || key;
}

/* Número de la marca de un módulo del menú: se pide al entrar, cada 3 minutos y
   cuando la pantalla del módulo avisa con su evento que algo cambió. */
function useMarcaModulo(activo, ruta, evento) {
  const [total, setTotal] = useState(0);
  useEffect(() => {
    if (!activo) return undefined;
    let vivo = true;
    const pedir = () => api.get(ruta).then((r) => vivo && setTotal(Number(r?.total) || 0)).catch(() => {});
    pedir();
    const id = setInterval(pedir, 3 * 60 * 1000);
    let espera = null;
    const alCambiar = () => { clearTimeout(espera); espera = setTimeout(pedir, 800); };
    window.addEventListener(evento, alCambiar);
    return () => { vivo = false; clearInterval(id); clearTimeout(espera); window.removeEventListener(evento, alCambiar); };
  }, [activo, ruta, evento]);
  return total;
}

export default function SidebarLayout() {
  const location = useLocation();
  const [perfil, setPerfil] = useState(null);
  const [colapsada, setColapsada] = useState(() => {
    try {
      const stored = localStorage.getItem("sidebar_collapsed");
      if (stored !== null) return stored === "1";
      // Sin preferencia guardada: cerrado en mobile (drawer), abierto en desktop.
      if (typeof window !== "undefined" && window.matchMedia) {
        return window.matchMedia("(max-width: 1100px)").matches;
      }
      return false;
    } catch {
      return false;
    }
  });
  const { requestNavigation } = useUnsavedChanges();
  const navidad = atributosNavidad(useNavidad());

  function toggleSidebar() {
    setColapsada((v) => {
      const nuevo = !v;
      try {
        localStorage.setItem("sidebar_collapsed", nuevo ? "1" : "0");
      } catch {
        // ignore
      }
      return nuevo;
    });
  }

  const isActive = (path) =>
    location.pathname === path || location.pathname.startsWith(`${path}/`);

  function onNavClick(e, to) {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    requestNavigation(to);
  }

  useEffect(() => {
    async function cargarPerfil() {
      let perfilDB;
      try {
        perfilDB = await api.get("/auth/profile");
      } catch {
        return;
      }
      if (!perfilDB) return;

      const nombre = perfilDB?.nombre || perfilDB?.email;
      const rolDB = perfilDB?.rol || "usuario";

      setPerfil({
        id: perfilDB?.id || "",
        nombre,
        rol: rolDB,
        rolLabel: labelRol(rolDB),
        email: perfilDB?.email || "",
        avatarUrl: perfilDB?.avatar_url || "",
        permisos: Array.isArray(perfilDB?.permisos) ? perfilDB.permisos : null,
      });
    }

    cargarPerfil();
  }, []);

  async function subirMiFoto(file) {
    if (!perfil?.id) return;
    try {
      const fd = new FormData();
      fd.append("file", file);
      const r = await api.putForm(`/usuarios/profiles/${perfil.id}/avatar`, fd);
      setPerfil((p) => ({ ...p, avatarUrl: r?.avatar_url || p.avatarUrl }));
    } catch (e) {
      console.error("No se pudo subir la foto:", e?.message);
    }
  }

  async function cerrarSesion() {
    try {
      const ch = window.__presenceChannel;
      if (ch) {
        await ch.untrack();
        supabase.removeChannel(ch);
      }
    } catch {
      // best effort
    }
    marcarSalidaVoluntaria(); // a propósito: va al login, no al bloqueo de sesión
    await supabase.auth.signOut();
    window.location.href = "/login";
  }

  const {
    total: chatNoLeidos,
    aviso: avisoChat,
    cerrarAviso: cerrarAvisoChat,
  } = useChatNoLeidos(perfil?.email);

  function abrirChatGrupal() {
    cerrarAvisoChat();
    requestNavigation("/bitacora-cotizaciones");
  }

  // Click en una notificación del sistema (mensaje de chat con la pestaña
  // oculta) → useChatNoLeidos enfoca la ventana y emite este evento.
  useEffect(() => {
    const abrir = () => requestNavigation("/bitacora-cotizaciones");
    window.addEventListener("chat:abrir", abrir);
    return () => window.removeEventListener("chat:abrir", abrir);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const rolNorm = (perfil?.rol || "").toString().trim().toLowerCase();
  const esAdmin = rolNorm === "admin" || rolNorm === "administrador";

  /* (2026-12-10) Marca en «Postventa»: solicitudes abiertas con un comentario
     nuevo o algo que espera a la persona (tomarla o responder). */
  // Permisos efectivos (perfil de permisos o, en su defecto, por rol). El
  // backend (/auth/profile) los entrega; si no, se usa el fallback por rol.
  const permisos = Array.isArray(perfil?.permisos) ? perfil.permisos : permisosFallback(perfil?.rol);
  const puede = (m) => esAdmin || permisos.includes(m);
  const postventaMarcas = useMarcaModulo(!!perfil && (puede("postventa") || puede("gestion_compras")), "/postventa/marcas", "postventa:marcas");
  /* (2026-12-17) Marca en «Pagos a proveedores»: solicitudes nuevas que nadie ha
     tomado. El servidor la entrega solo a quienes gestionan los pagos. */
  const pagosMarcas = useMarcaModulo(!!perfil && MODULOS_PAGOS_PROVEEDORES.some((m) => puede(m)), "/pagos-proveedores/marcas", "pagos-proveedores:marcas");

  // Comercial = solo VENTA: cotizar, clientes y catálogo. Lo relacionado con
  // COMPRAR (proveedores, OC, inventario) se movió al grupo Abastecimiento
  // para no inflar este menú (llegó a tener 11 ítems).
  const comercialNav = [
    puede("cotizaciones") && { to: "/listar",      icon: ClipboardList, label: "Cotizaciones" },
    puede("crear_cotizacion") && { to: "/crear",       icon: FilePlus,      label: "Nueva Cotización" },
    // (2026-10-07) Boletas y facturas al instante, con su listado y sus notas.
    // Quien tiene Facturación también la ve: emitir exige el mismo rol.
    (puede("venta_directa") || puede("facturacion")) && { to: "/venta-directa", icon: HandCoins, label: "Venta directa" },
    // (2026-11-05) Apertura y cierre de caja de la sala de ventas (solo las ventas del usuario de la tienda).
    puede("caja") && { to: "/caja", icon: Vault, label: "Caja" },
    // Antes vivía como pestaña del Chat Grupal; conserva el mismo permiso para
    // que la vean exactamente quienes ya la veían ahí.
    puede("chat") && { to: "/licitaciones-disponibles", icon: Inbox, label: "Mercado Público" },
    puede("clientes") && { to: "/clientes",    icon: Users,         label: "Clientes" },
    puede("mis_clientes") && { to: "/mis-clientes", icon: UserCheck,    label: "Mis clientes" },
    // (2026-10-01) Reparto de clientes entre vendedores, en masa. Solo admin,
    // igual que reasignar el vendedor desde la ficha.
    esAdmin && { to: "/asignacion-cartera", icon: Briefcase, label: "Asignación de cartera" },
    puede("bitacora") && { to: "/bitacora-actividades", icon: CalendarDays, label: "Bitácora actividades" },
    // (2026-11-17) «Actualización de precios» pasó a ser una sección de Productos: cuelga de
    // ese ítem del menú. Sigue yendo por permiso de perfil (el admin siempre).
    // (2026-11-26) También quien solo puede ver el catálogo («productos_ver»).
    (puede("productos") || puede("productos_ver")) && {
      to: "/productos", icon: Package, label: "Productos",
      ...(puede("actualizar_precios") ? { children: [{ to: "/productos/actualizacion-precios", icon: Tags, label: "Actualización de precios" }] } : {}),
    },
    // Quien actualiza precios sin tener el módulo Productos la ve suelta.
    !puede("productos") && !puede("productos_ver") && puede("actualizar_precios") && { to: "/productos/actualizacion-precios", icon: Tags, label: "Actualización de precios" },
    // (2026-10-09) Explorador de productos: en Comercial y para todos los roles (antes «Explorador de Precios», solo admin, en Reportes).
    { to: "/explorador-precios", icon: Store, label: "Explorador de Productos" },
    // (2026-10-01) Margen por marca / categoría sobre una lista, con vigencia.
    // (2026-11-05) Único módulo de campañas: «Campañas» (precio fijo por SKU) y
    // «Ofertas del Portal» se eliminaron; las del portal son un canal de estas.
    puede("campanas") && { to: "/campanas-margen", icon: Percent, label: "Campañas de margen" },
  ].filter(Boolean);

  // Abastecimiento: el lado de la COMPRA — a quién le compramos, las órdenes
  // de compra emitidas y el stock valorizado. (2026-11-03) Proveedores y
  // Órdenes de Compra ya no son solo admin: van por permiso de perfil.
  const abastecimientoNav = [
    puede("proveedores") && { to: "/proveedores", icon: Building2, label: "Proveedores" },
    puede("ordenes_compra") && { to: "/ordenes-compra", icon: FileText, label: "Órdenes de Compra" },
    // (2026-12-03) Pagos a proveedores: solicitar un pago y seguirlo (lo gestionan Ruth y Damaris).
    MODULOS_PAGOS_PROVEEDORES.some((m) => puede(m)) && { to: "/pagos-proveedores", icon: Banknote, label: "Pagos a proveedores", badge: pagosMarcas, badgeTexto: pagosMarcas === 1 ? "1 solicitud nueva por tomar" : `${pagosMarcas} solicitudes nuevas por tomar` },
    // Inventario mueve stock y valorización a costo: solo administración.
    // (2026-10-14) Inventario por permiso (ventas lo ve sin KPIs ni acciones), no solo admin.
    puede("inventario") && { to: "/inventario", icon: Boxes, label: "Inventario" },
    // (2026-10-16) Adjudicadas vs. stock y lo que falta comprar.
    // (2026-12-08) También el vendedor, con solo sus cotizaciones.
    veGestionCompras(puede, perfil?.rol) && { to: "/gestion-compras", icon: ShoppingCart, label: "Gestión de compras" },
    // (2026-11-06) Recepción de stock (la de Bsale) y movimiento diario según las guías emitidas.
    puede("recepcion_stock") && { to: "/recepcion-stock", icon: PackagePlus, label: "Recepción de stock" },
    puede("gestion_compras") && { to: "/movimiento-productos", icon: CalendarRange, label: "Movimiento diario" },
  ].filter(Boolean);

  const postVentaNav = [
    puede("trazabilidad") && { to: "/trazabilidad",      icon: FileText,   label: "Trazabilidad" },
    puede("seguimiento_pagos") && { to: "/seguimiento-pagos", icon: CreditCard, label: "Seguimiento de Pagos" },
    puede("cobranza") && { to: "/cobranza", icon: Wallet, label: "Cobranza" },
    puede("facturacion") && { to: "/facturacion", icon: Receipt, label: "Facturación" },
    puede("factoring") && { to: "/factoring", icon: Landmark, label: "Factoring" },
    // (2026-11-26) Reclamos de clientes y su gestión (NC, otra factura, guía).
    puede("postventa") && { to: "/postventa", icon: MessageSquareWarning, label: "Postventa", badge: postventaMarcas },
  ].filter(Boolean);

  const comunicacionNav = [
    puede("mi_correo") && { to: "/buzon",                 icon: Mail,          label: "Mi Correo" },
    puede("chat") && { to: "/bitacora-cotizaciones", icon: MessagesSquare, label: "Chat Grupal", badge: chatNoLeidos },
  ].filter(Boolean);

  const metasNav = [
    // "Resumen canales" se fusionó dentro de Definición de metas (la asignación
    // de canal y el consolidado por canal viven ahí). El permiso antiguo
    // resumen_canales sigue dando acceso a la página fusionada.
    (puede("metas") || puede("resumen_canales")) && { to: "/metas", icon: Target, label: "Definición de metas" },
    (esAdmin || rolNorm === "jefe_ventas") && { to: "/comisiones", icon: Percent, label: "Comisiones" },
  ].filter(Boolean);

  const reportesNav = [
    puede("panel_indicadores") && {
      to: "/panel-indicadores", icon: LayoutDashboard, label: "Panel de Indicadores",
      children: [
        { to: "/panel-particular", icon: Users, label: "Cliente Particular" },
        { to: "/panel-publica", icon: Landmark, label: "Entidad Pública" },
      ],
    },
    esAdmin && { to: "/analisis-mercado-publico", icon: Scale, label: "Análisis Mercado Público" },
    puede("reporteria") && { to: "/reporteria", icon: FilePieChart, label: "Reportería" },
    (puede("cotizaciones_vendedor") || puede("resumen_comercial")) && { to: "/cotizaciones-vendedor", icon: BarChart3, label: "Panel de Ejecutivos" },
  ].filter(Boolean);

  const herramientasNav = [
    puede("sorteo") && { to: "/sorteo-registros", icon: Gift, label: "Sorteo" },
    puede("eventos") && { to: "/evento-inscripciones", icon: CalendarCheck, label: "Evento" },
    puede("comunidad") && { to: "/comunidad-registros", icon: HeartHandshake, label: "Comunidad" },
    // (2026-12-22) Calendario de grabaciones, eventos y publicaciones.
    puede("audiovisual") && { to: "/audiovisual", icon: Clapperboard, label: "Audiovisual/RRSS" },
    // (2026-12-17) Contactos que quedan a cargo de un ejecutivo al terminar una campaña: el equipo comercial y quien lleva Comunidad.
    (esAdmin || puede("comunidad") || ["ventas", "ventas_especial", "jefe_ventas", "jefe_ventas_especial"].includes(rolNorm)) && { to: "/contactos-campana", icon: UserPlus, label: "Contactos de campaña" },
    puede("marcaje") && { to: "/marcaje", icon: Clock, label: "Marcar Asistencia" },
    // Portal del trabajador: visible para todo el equipo (cada uno ve lo suyo).
    { to: "/mi-ficha", icon: UserCircle2, label: "Mi Ficha" },
    // (2026-11-05) Patente, estatutos, cartas de garantía… con su vigencia. Para todos (subir es por permiso).
    { to: "/repositorio-documentos", icon: FolderOpen, label: "Repositorio de documentos" },
    puede("conector_claude") && { to: "/conector-claude", icon: Plug, label: "Conectar con Claude" },
    // Centro de Ayuda: manual de la plataforma + DamarIA guía, para todos.
    { to: "/ayuda", icon: LifeBuoy, label: "Centro de Ayuda" },
  ].filter(Boolean);

  const logisticaNav = [
    puede("despachos_choferes") && { to: "/despachos-choferes", icon: Truck, label: "Despachos y Choferes" },
    puede("tracking_choferes") && { to: "/tracking-choferes", icon: MapPin, label: "Tracking en Vivo" },
    puede("costeo_fletes") && { to: "/costeo-fletes", icon: Banknote, label: "Fletes" },
  ].filter(Boolean);

  const portalClienteNav = [
    puede("monitoreo_stock") && { to: "/monitoreo-stock", icon: PackageSearch, label: "Monitoreo Stock Clientes" },
    puede("monitoreo_stock") && { to: "/pedidos-portal", icon: ShoppingCart, label: "Pedidos del Portal" },
    puede("portal_accesos") && { to: "/portal-accesos", icon: KeyRound, label: "Acceso Portal Clientes" },
  ].filter(Boolean);

  const adminNav = [
    // RR.HH.: solo admin (fichas, sueldos y evaluaciones son datos sensibles).
    esAdmin && { to: "/recursos-humanos", icon: Users, label: "Recursos Humanos" },
    puede("usuarios") && { to: "/usuarios",          icon: UserCog,  label: "Usuarios" },
    puede("monitoreo_usuarios") && { to: "/monitoreo",         icon: Activity, label: "Monitoreo de Usuarios" },
    // (2026-10-07) Alertas de cada vendedor y su cumplimiento.
    puede("monitoreo_alertas") && { to: "/monitoreo-alertas", icon: BellRing, label: "Monitoreo de Alertas" },
    // (2026-10-09) Pedido de Ariel: módulo de alertas pendientes por vendedor.
    puede("monitoreo_alertas") && { to: "/alertas-pendientes", icon: BellRing, label: "Alertas pendientes" },
    puede("monitoreo_asistencia") && { to: "/monitoreo-marcajes", icon: MapPin,   label: "Monitoreo de Asistencia" },
    esAdmin && { to: "/monitoreo-sistema", icon: Gauge, label: "Monitoreo del Sistema" },
  ].filter(Boolean);

  // Nombre de cada pantalla según el menú: las notas adhesivas lo usan para
  // rotular la pantalla a la que queda anclada una nota.
  const pantallasMenu = [comercialNav, abastecimientoNav, logisticaNav, postVentaNav, portalClienteNav, metasNav, reportesNav, comunicacionNav, herramientasNav, adminNav]
    .flat()
    .flatMap((it) => [it, ...(it.children || [])])
    .map((it) => ({ to: it.to, label: it.label }));

  // Ítem hoja del menú (o hijo anidado si `nested`).
  function NavLeaf({ item, nested }) {
    const { to, icon: Icon, label: itemLabel, badge, badgeTexto } = item;
    return (
      <Link
        to={to}
        onClick={(e) => onNavClick(e, to)}
        className={`nav-item ${nested ? "nav-item-child" : ""} ${isActive(to) ? "is-active" : ""}`}
        data-label={itemLabel}
        title={badge > 0 && badgeTexto ? `${itemLabel}: ${badgeTexto}` : itemLabel}
      >
        <Icon size={nested ? 15 : 16} className="nav-icon" />
        <span className="nav-item-label">{itemLabel}</span>
        {badge > 0 && <span className="nav-item-badge">{badge > 99 ? "99+" : badge}</span>}
      </Link>
    );
  }

  // Ítem padre con submódulos anidados (ej. Panel de Indicadores → sub-paneles).
  function NavParent({ item }) {
    const { to, icon: Icon, label: itemLabel, children } = item;
    const childActive = children.some((c) => isActive(c.to));
    // (2026-11-17) Un hijo puede vivir bajo la ruta del padre (/productos/actualizacion-precios):
    // con el hijo abierto, el resaltado es del hijo, no de los dos.
    const selfActive = isActive(to) && !childActive;
    const [open, setOpen] = useState(() => {
      try {
        const s = localStorage.getItem(`subnav_${to}`);
        return s === null ? (selfActive || childActive) : s === "1";
      } catch { return true; }
    });
    function toggle(e) {
      e.preventDefault();
      e.stopPropagation();
      const next = !open;
      setOpen(next);
      try { localStorage.setItem(`subnav_${to}`, next ? "1" : "0"); } catch {}
    }
    return (
      <div className={`nav-parent ${open ? "is-open" : ""}`}>
        <div className="nav-parent-row">
          <Link
            to={to}
            onClick={(e) => onNavClick(e, to)}
            className={`nav-item nav-parent-link ${selfActive ? "is-active" : ""}`}
            data-label={itemLabel}
            title={itemLabel}
          >
            <Icon size={16} className="nav-icon" />
            <span className="nav-item-label">{itemLabel}</span>
            {childActive && !open && <span className="nav-group-active-dot" aria-hidden />}
          </Link>
          <button type="button" className="nav-parent-toggle" onClick={toggle} aria-label={open ? "Contraer" : "Expandir"}>
            <ChevronDown size={13} strokeWidth={2.6} className="nav-parent-chevron" />
          </button>
        </div>
        <div className="nav-children">
          {children.map((c) => <NavLeaf key={c.to} item={c} nested />)}
        </div>
      </div>
    );
  }

  function NavGroup({ label, items, collapsible, icon: GroupIcon, storageKey }) {
    if (items.length === 0) return null;

    const algunActivo = items.some((it) => isActive(it.to) || (it.children || []).some((c) => isActive(c.to)));

    // Estado persistido en localStorage. Default abierto.
    const [open, setOpen] = useState(() => {
      if (!collapsible || !storageKey) return true;
      try {
        const stored = localStorage.getItem(storageKey);
        return stored === null ? true : stored === "1";
      } catch {
        return true;
      }
    });

    // `open` es la única fuente de verdad cuando es colapsable — respeta
    // siempre el click del usuario. Si querés feedback visual cuando hay un
    // hijo activo y el grupo está cerrado, lo damos con la clase
    // `has-active-child` en el toggle (ver CSS).
    const isOpen = !collapsible || open;

    function toggle() {
      if (!collapsible) return;
      const next = !open;
      setOpen(next);
      if (storageKey) {
        try { localStorage.setItem(storageKey, next ? "1" : "0"); } catch {}
      }
    }

    const items_node = items.map((it) =>
      it.children ? <NavParent key={it.to} item={it} /> : <NavLeaf key={it.to} item={it} />
    );

    const badgeTotal = items.reduce((acc, it) => acc + (it.badge || 0), 0);

    if (!collapsible) {
      return (
        <div className="nav-group">
          {label && <div className="nav-group-label">{label}</div>}
          {items_node}
        </div>
      );
    }

    return (
      <div className={`nav-group nav-group-collapsible ${isOpen ? "is-open" : ""}`}>
        <button
          type="button"
          className={`nav-group-toggle ${algunActivo && !isOpen ? "has-active-child" : ""}`}
          onClick={toggle}
          title={isOpen ? "Contraer" : "Expandir"}
        >
          {GroupIcon && <GroupIcon size={13} className="nav-group-toggle-icon" />}
          <span className="nav-group-toggle-label">{label}</span>
          {!isOpen && badgeTotal > 0 && (
            <span className="nav-group-unread-badge">{badgeTotal > 99 ? "99+" : badgeTotal}</span>
          )}
          {algunActivo && <span className="nav-group-active-dot" aria-hidden />}
          <ChevronDown size={12} strokeWidth={2.8} className="nav-group-chevron" />
        </button>
        <div className="nav-group-items">
          <div className="nav-group-items-inner">{items_node}</div>
        </div>
      </div>
    );
  }

  return (
    <div className={`app-shell ${colapsada ? "is-collapsed" : ""} ${navidad.clase}`} {...navidad.datos}>
      {/* (2026-12-03) Nieve, guirnalda y trineo: decorativos, no reciben clics. */}
      <NieveNavidad />
      <GuirnaldaLuces />
      <TrineoNavidad />
      <SessionTracker />
      <SesionBloqueada />
      <PresenceTracker />
      <GoogleAuthSync />
      <RecordatoriosCorreo />
      <RecordatoriosCierre />
      {/* (2026-10-07) Guías sin N° de seguimiento: insiste hasta completarlas. */}
      <RecordatoriosSeguimiento />
      {/* (2026-11-04) Otra persona cargó una OC en una cotización mía: ventana flotante. */}
      <AvisoOcCargada />
      {esAdmin && <DamarIAWidget />}
      {/* (2026-11-27) Notas adhesivas personales: pestaña en el borde derecho (Alt + N). */}
      {perfil && <Notas pantallas={pantallasMenu} />}
      <AvisoMensajeChat
        aviso={avisoChat}
        onAbrir={abrirChatGrupal}
        onCerrar={cerrarAvisoChat}
      />

      <button
        type="button"
        className="sidebar-toggle"
        onClick={toggleSidebar}
        title={colapsada ? "Expandir menú" : "Colapsar menú"}
        aria-label={colapsada ? "Expandir menú" : "Colapsar menú"}
      >
        <ChevronLeft size={16} strokeWidth={2.5} />
      </button>

      <aside className="sidebar">
        {/* Brand */}
        <div className="brand">
          <div className="brand-logo-wrap">
            <div className="brand-logo-caja">
              <img
                className="brand-logo"
                src="/logo-amsodent.png"
                alt="Amsodent"
              />
              <GorroNavidad className="nvd-gorro-logo" />
            </div>
          </div>
          <RamaNavidad />
        </div>

        {/* (2026-12-03) Cuenta regresiva de Navidad y ajuste de los adornos. */}
        <TarjetaNavidad nombre={perfil?.nombre} contraido={colapsada} />

        {/* Navigation — todos los grupos son colapsables con persistencia */}
        {/* Orden por flujo real del negocio: se VENDE (Comercial), se DESPACHA
            (Logística), se COBRA (Post-Venta), el cliente hace seguimiento
            (Portal del Cliente); luego la gestión: se PLANIFICA (Metas) y se
            CONTROLA (Reportes); al final lo transversal (Comunicación,
            Herramientas) y Administración. */}
        <NavGroup
          label="Comercial"
          items={comercialNav}
          collapsible
          icon={Briefcase}
          storageKey="sidebar_group_comercial"
        />
        {abastecimientoNav.length > 0 && (
          <NavGroup
            label="Abastecimiento"
            items={abastecimientoNav}
            collapsible
            icon={ShoppingCart}
            storageKey="sidebar_group_abastecimiento"
          />
        )}
        {logisticaNav.length > 0 && (
          <NavGroup
            label="Logística"
            items={logisticaNav}
            collapsible
            icon={Truck}
            storageKey="sidebar_group_logistica"
          />
        )}
        {postVentaNav.length > 0 && (
          <NavGroup
            label="Post-Venta"
            items={postVentaNav}
            collapsible
            icon={Truck}
            storageKey="sidebar_group_postventa"
          />
        )}
        {portalClienteNav.length > 0 && (
          <NavGroup
            label="Portal del Cliente"
            items={portalClienteNav}
            collapsible
            icon={PackageSearch}
            storageKey="sidebar_group_portal_cliente"
          />
        )}
        {metasNav.length > 0 && (
          <NavGroup
            label="Metas"
            items={metasNav}
            collapsible
            icon={Trophy}
            storageKey="sidebar_group_metas"
          />
        )}
        {reportesNav.length > 0 && (
          <NavGroup
            label="Reportes"
            items={reportesNav}
            collapsible
            icon={BarChart3}
            storageKey="sidebar_group_reportes"
          />
        )}
        {comunicacionNav.length > 0 && (
          <NavGroup
            label="Comunicación"
            items={comunicacionNav}
            collapsible
            icon={Headphones}
            storageKey="sidebar_group_comunicacion"
          />
        )}
        {herramientasNav.length > 0 && (
          <NavGroup
            label="Herramientas"
            items={herramientasNav}
            collapsible
            icon={Wrench}
            storageKey="sidebar_group_herramientas"
          />
        )}
        {adminNav.length > 0 && (
          <NavGroup
            label="Administración"
            items={adminNav}
            collapsible
            icon={Shield}
            storageKey="sidebar_group_admin"
          />
        )}

        {/* User section */}
        {perfil && (
          <div className="sidebar-user">
            <div className="nvd-avatar-caja">
              <Avatar src={perfil.avatarUrl} nombre={perfil.nombre} size={36} editable onUpload={subirMiFoto} title="Mi foto" />
              <GorroNavidad className="nvd-gorro-avatar" />
            </div>
            <div className="user-info">
              <div className="user-name">{perfil.nombre}</div>
              <div className="user-role">{perfil.rolLabel}</div>
            </div>
            <NotificacionesMenu />
            <button
              className="logout-btn"
              onClick={cerrarSesion}
              title="Cerrar sesión"
            >
              <LogOut size={14} />
            </button>
          </div>
        )}
      </aside>

      <main className="content">
        {/* (2026-10-23) Credenciales rechazadas (SMTP, Bsale, MP…): el admin
            lo ve en cualquier pantalla, no solo si entra a Monitoreo. */}
        {esAdmin && <AvisoCredenciales />}
        <Outlet />
        {/* (2026-12-03) Paisaje nevado al pie de cada pantalla. */}
        <PaisajeNavidad />
      </main>
    </div>
  );
}
