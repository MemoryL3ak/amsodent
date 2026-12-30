import { esSoloCalendario } from "../lib/soloCalendario";

// Catálogo de módulos permisionables (clave → etiqueta + grupo) para la UI de
// perfiles, y un fallback de permisos por rol por si el backend no entrega
// `permisos` (compatibilidad). El backend es la fuente principal.

export const MODULOS = [
  { key: "cotizaciones", label: "Cotizaciones", grupo: "Comercial" },
  { key: "crear_cotizacion", label: "Nueva Cotización", grupo: "Comercial" },
  { key: "clientes", label: "Clientes", grupo: "Comercial" },
  { key: "mis_clientes", label: "Mis clientes", grupo: "Comercial" },
  { key: "bitacora", label: "Bitácora actividades", grupo: "Comercial" },
  { key: "productos", label: "Productos", grupo: "Comercial" },
  // (2026-11-26) Solo lectura: ve el catálogo, sin crear ni editar. Marcar SIN «Productos».
  { key: "productos_ver", label: "Productos: solo ver el catálogo (sin crear ni editar)", grupo: "Comercial" },
  // (2026-10-23) Crear productos con el formulario completo (SKU incluido) sin ser admin.
  { key: "crear_productos", label: "Crear productos con SKU (formulario completo)", grupo: "Comercial" },
  // (2026-10-27) Editar productos del catálogo como un admin (menos aprobar pendientes).
  { key: "editar_productos", label: "Editar productos (formulario completo)", grupo: "Comercial" },
  // (2026-11-12) Pantalla «Actualización de precios» y envío al Google Sheet «Lista de Precios».
  { key: "actualizar_precios", label: "Actualización de precios (y envío al Google Sheet)", grupo: "Comercial" },
  // (2026-10-14) Campañas: solo admin y quien lo tenga en su perfil.
  // (2026-11-05) Un solo módulo: Campañas de margen (plataforma y portal del cliente).
  { key: "campanas", label: "Campañas de margen (plataforma y portal)", grupo: "Comercial" },
  // (2026-10-14) Un vendedor ve solo sus cotizaciones; con esto ve todas.
  { key: "cotizaciones_todas", label: "Ver todas las cotizaciones (no solo las propias)", grupo: "Comercial" },
  // (2026-11-05) Apertura y cierre de caja de la sala de ventas (el usuario de la tienda lo tiene siempre).
  { key: "caja", label: "Caja (apertura y cierre de la sala de ventas)", grupo: "Comercial" },
  // Venta directa (2026-10-07): listado y documentos de las ventas directas.
  // Emite quien tiene rol admin, contabilidad o jefe de ventas especial, o
  // este módulo o «Facturación» entre sus permisos (perfil o rol).
  { key: "venta_directa", label: "Venta directa", grupo: "Comercial" },
  { key: "trazabilidad", label: "Trazabilidad", grupo: "Post-venta" },
  { key: "seguimiento_pagos", label: "Seguimiento de Pagos", grupo: "Post-venta" },
  { key: "cobranza", label: "Cobranza", grupo: "Post-venta" },
  { key: "factoring", label: "Factoring", grupo: "Post-venta" },
  // Facturación (2026-10-02): emitir en Bsale la factura de una guía. Además
  // del módulo, el backend exige rol administración, contabilidad o jefe de
  // ventas especial.
  { key: "facturacion", label: "Facturación (emitir en Bsale)", grupo: "Post-venta" },
  // (2026-11-26) Postventa: reclamos de clientes y su gestión (NC, otra factura,
  // guía). Cada uno ve los suyos; con «Ver todas las cotizaciones», todos.
  { key: "postventa", label: "Postventa (reclamos de clientes y su gestión)", grupo: "Post-venta" },
  // (2026-12-14) Cargar en la cotización un comprobante de pago sin boleta ni
  // factura todavía (pago anticipado de un cliente particular).
  { key: "pago_sin_factura", label: "Cargar comprobantes de pago sin boleta o factura (pago anticipado)", grupo: "Post-venta" },
  { key: "mi_correo", label: "Mi Correo", grupo: "Comunicación" },
  { key: "chat", label: "Chat Grupal", grupo: "Comunicación" },
  // "Resumen canales" se fusionó dentro de Definición de metas (2026-09):
  // la clave resumen_canales ya no es asignable; los perfiles antiguos que
  // la tengan siguen accediendo a /metas (ver SidebarLayout).
  { key: "metas", label: "Definición de metas", grupo: "Metas" },
  { key: "panel_indicadores", label: "Panel de Indicadores", grupo: "Reportes" },
  { key: "resumen_comercial", label: "Resumen Comercial (incluido en Panel de Ejecutivos)", grupo: "Reportes" },
  { key: "cotizaciones_vendedor", label: "Panel de Ejecutivos", grupo: "Reportes" },
  // Reportería (2026-09-24): reportes a medida sin SQL sobre vistas de
  // negocio. Costo y margen solo los ven admin y jefaturas de ventas; las
  // tablas crudas y el SQL libre siguen siendo solo admin.
  { key: "reporteria", label: "Reportería (reportes a medida)", grupo: "Reportes" },
  // (2026-11-06) El Repositorio de documentos NO es asignable por perfil: lo ve
  // cualquier usuario; subir, editar y eliminar es solo admin.
  // "Análisis Mercado Público" NO es asignable por perfil: es solo admin
  // (RequireRole en la ruta + AdminGuard en el backend).
  { key: "sorteo", label: "Sorteo", grupo: "Herramientas" },
  { key: "eventos", label: "Evento (inscripciones)", grupo: "Herramientas" },
  { key: "comunidad", label: "Comunidad Amsodent", grupo: "Herramientas" },
  // (2026-12-22) Calendario de grabaciones, eventos y publicaciones, con el detalle de cada día.
  { key: "audiovisual", label: "Audiovisual/RRSS (calendario de grabaciones y eventos)", grupo: "Herramientas" },
  // (2026-12-17) Conectar Claude (solo lectura). Ve lo mismo que la persona.
  { key: "conector_claude", label: "Conectar con Claude (consultar la plataforma desde Claude)", grupo: "Herramientas" },
  { key: "marcaje", label: "Marcar Asistencia", grupo: "Herramientas" },
  { key: "despachos_choferes", label: "Despachos y Choferes", grupo: "Logística" },
  { key: "tracking_choferes", label: "Tracking en Vivo", grupo: "Logística" },
  { key: "costeo_fletes", label: "Fletes", grupo: "Logística" },
  // (2026-10-14) Inventario (ver el stock; mover stock sigue siendo solo admin).
  // (2026-10-22) "inventario_kpis" ya no es asignable: las tarjetas KPI son
  // solo admin; las columnas Costo/Valorización van con "ver_costos".
  { key: "inventario", label: "Inventario (ver stock) — ya lo ven todos", grupo: "Abastecimiento" },
  // (2026-11-02) Traslados de stock entre sucursales propias sin ser admin
  // (crear, recibir y anular). El mantenedor de sucursales sigue siendo solo admin.
  { key: "inventario_traslados", label: "Inventario: traslados entre sucursales (crear, recibir y anular)", grupo: "Abastecimiento" },
  { key: "ver_costos", label: "Ver el costo de los productos (solo lectura)", grupo: "Comercial" },
  { key: "gestion_compras", label: "Gestión de compras y movimiento diario de productos", grupo: "Abastecimiento" },
  // (2026-12-08) Vendedor: Gestión de compras con solo la sección Cotizaciones y sus cotizaciones.
  { key: "gestion_compras_propias", label: "Gestión de compras: solo sus cotizaciones (vendedor)", grupo: "Abastecimiento" },
  // (2026-11-06) Recepción de stock (la de Bsale): cargar stock con guía,
  // factura, despacho interno o sin documento.
  { key: "recepcion_stock", label: "Recepción de stock (cargar stock en Bsale y en el inventario)", grupo: "Abastecimiento" },
  // (2026-11-03) Proveedores y Órdenes de Compra a proveedores, asignables por
  // perfil (antes solo admin). El backend exige el mismo permiso.
  { key: "proveedores", label: "Proveedores (catálogo de a quién le compramos)", grupo: "Abastecimiento" },
  { key: "ordenes_compra", label: "Órdenes de Compra a proveedores", grupo: "Abastecimiento" },
  // (2026-12-03) Pagos a proveedores. También entra quien tiene «gestion_compras»
  // u «ordenes_compra» (ver MODULOS_PAGOS_PROVEEDORES).
  { key: "pagos_proveedores", label: "Pagos a proveedores (solicitar pagos y seguirlos)", grupo: "Abastecimiento" },
  { key: "monitoreo_stock", label: "Monitoreo Stock Clientes", grupo: "Portal del Cliente" },
  { key: "portal_accesos", label: "Acceso Portal Clientes", grupo: "Portal del Cliente" },
  // "Recursos Humanos" NO es asignable por perfil: es solo admin (sueldos,
  // fichas y evaluaciones son datos sensibles). El portal del trabajador
  // ("Mi Ficha", /mi-ficha) sí está disponible para todo el equipo.
  { key: "usuarios", label: "Usuarios", grupo: "Administración" },
  { key: "monitoreo_usuarios", label: "Monitoreo de Usuarios", grupo: "Administración" },
  { key: "monitoreo_asistencia", label: "Monitoreo de Asistencia", grupo: "Administración" },
  // Monitoreo de alertas (2026-10-07): alertas de cada vendedor y su cumplimiento.
  { key: "monitoreo_alertas", label: "Monitoreo de Alertas", grupo: "Administración" },
];

export const MODULO_KEYS = MODULOS.map((m) => m.key);

// (2026-10-14) "campanas" salió de la base: solo admin y por perfil.
const BASE = ["cotizaciones", "crear_cotizacion", "clientes", "mis_clientes", "bitacora", "productos", "mi_correo", "chat"];

// Fallback por rol (debe reflejar backend/src/auth/permisos.ts).
const ROLE_DEFAULTS = {
  // (2026-11-26) "postventa" para ventas, jefaturas y contabilidad.
  jefe_ventas: [...BASE, "trazabilidad", "metas", "panel_indicadores", "resumen_comercial", "cotizaciones_vendedor", "monitoreo_alertas", "inventario", "postventa"],
  jefe_ventas_especial: [...BASE, "trazabilidad", "seguimiento_pagos", "cobranza", "factoring", "facturacion", "venta_directa", "metas", "panel_indicadores", "resumen_comercial", "cotizaciones_vendedor", "monitoreo_alertas", "inventario", "postventa", "pagos_proveedores"],
  // (2026-10-23) Venta directa para todos los vendedores.
  // (2026-12-08) "gestion_compras_propias": Gestión de compras con solo sus cotizaciones.
  ventas: [...BASE, "metas", "inventario", "venta_directa", "postventa", "gestion_compras_propias"],
  ventas_especial: [...BASE, "metas", "sorteo", "monitoreo_stock", "inventario", "venta_directa", "postventa", "gestion_compras_propias"],
  contabilidad: ["mi_correo", "chat", "seguimiento_pagos", "cobranza", "facturacion", "venta_directa", "metas", "postventa", "pagos_proveedores"],
};

/* (2026-12-03) Quién entra a «Pagos a proveedores»: el permiso propio o
   cualquiera de los de compras. Espejo del guard de pagos-proveedores.controller.ts. */
export const MODULOS_PAGOS_PROVEEDORES = ["pagos_proveedores", "gestion_compras", "ordenes_compra"];

/* (2026-12-08) Gestión de compras para el rol vendedor (solo sus cotizaciones),
   aunque tenga un perfil de permisos asignado. Espejo de ROLES_VENDEDOR y del
   GestionComprasGuard del backend. */
export const ROLES_VENDEDOR = ["ventas", "ventas_especial"];
export function veGestionCompras(puede, rol) {
  return puede("gestion_compras") || puede("gestion_compras_propias") || ROLES_VENDEDOR.includes(String(rol || "").trim().toLowerCase());
}

export function esAdminRol(rol) {
  const r = String(rol || "").trim().toLowerCase();
  return r === "admin" || r === "administrador";
}

export function permisosFallback(rol) {
  if (esAdminRol(rol)) return [...MODULO_KEYS];
  if (esSoloCalendario(rol)) return ["audiovisual"]; // (2026-12-30)
  const r = String(rol || "").trim().toLowerCase();
  // (2026-10-16) El inventario lo ven todos (igual que permisosEfectivos en el backend).
  return [...new Set([...(ROLE_DEFAULTS[r] || BASE), "inventario"])];
}
