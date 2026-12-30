import { esSoloCalendario } from './solo-calendario';

// Catálogo de módulos permisionables y los permisos por rol por defecto.
// Si un usuario tiene un perfil de permisos asignado, se usan sus `permisos`;
// si no, se derivan del rol con ROLE_DEFAULTS (comportamiento retrocompatible).

export const MODULOS: string[] = [
  'cotizaciones',
  'crear_cotizacion',
  'clientes',
  'mis_clientes',
  'bitacora',
  'productos',
  'campanas',
  'trazabilidad',
  'seguimiento_pagos',
  'cobranza',
  'factoring',
  // Facturación (2026-10-02): emitir en Bsale la factura de una guía.
  'facturacion',
  // Monitoreo de alertas (2026-10-07): alertas por vendedor y su cumplimiento.
  'monitoreo_alertas',
  // Venta directa (2026-10-07): listado de ventas directas y sus documentos.
  // Emite quien tiene rol admin, contabilidad o jefe de ventas especial, o
  // quien tiene este módulo o «facturacion» entre sus permisos efectivos.
  'venta_directa',
  'mi_correo',
  'chat',
  'metas',
  // 'resumen_canales' se fusionó dentro de 'metas' (2026-09); los perfiles
  // antiguos que aún lo tengan siguen accediendo a /metas (frontend).
  'panel_indicadores',
  'resumen_comercial',
  'cotizaciones_vendedor',
  'sorteo',
  'eventos',
  'comunidad',
  'marcaje',
  'despachos_choferes',
  'tracking_choferes',
  'costeo_fletes',
  'monitoreo_stock',
  'portal_accesos',
  // (2026-10-14) Inventario (antes solo admin; los vendedores lo ven sin KPIs)
  // y ver TODAS las cotizaciones (un vendedor ve solo las suyas): asignables
  // por perfil. (2026-10-22) 'inventario_kpis' dejó de existir: las tarjetas
  // KPI del Inventario son SOLO admin (pedido de Ariel); si un perfil viejo
  // aún trae la clave, se ignora.
  'inventario',
  // (2026-11-02) Traslados de stock entre sucursales propias (crear, recibir
  // y anular) sin ser admin. Asignable por perfil; el mantenedor de
  // sucursales y el resto de los movimientos siguen siendo solo admin.
  'inventario_traslados',
  // (2026-10-20) Ver el costo de los productos (solo lectura) sin ser admin: en
  // la cotización y en la ficha del producto. Asignable por perfil (Francisco).
  'ver_costos',
  // (2026-10-23) Crear productos con el formulario completo, SKU incluido, sin
  // ser admin (pedido de Ariel para Francisco). Asignable por perfil.
  'crear_productos',
  // (2026-10-27) Editar productos del catálogo con el formulario completo
  // (precios, costo, medidas, SKU), como un admin, salvo aprobar los
  // pendientes. Pedido de Ariel para Francisco. Asignable por perfil.
  'editar_productos',
  // (2026-11-26) Productos en SOLO LECTURA: ver el catálogo (listado, precios
  // de lista, fichas técnicas) sin crear, editar, cargar ni eliminar. Pedido
  // de Ariel para el usuario de la sala de ventas. Es un permiso positivo: lo
  // de «solo ver» vale cuando el perfil NO trae además 'productos' ni los de
  // crear/editar (ver soloVeProductos).
  'productos_ver',
  // (2026-11-12) Actualización de precios: cambiar costo y listas de precios
  // desde su pantalla y manejar el envío al Google Sheet «Lista de Precios»
  // (nivelar, reintentar). Asignable por perfil; el costo exige además 'ver_costos'.
  'actualizar_precios',
  // (2026-10-16) Gestión de compras: adjudicadas vs. stock; asignable por perfil.
  'gestion_compras',
  // (2026-12-08) Pedido de Ariel: «expandir Gestión de compras al rol vendedor,
  // solo la sección Cotizaciones y solo sus cotizaciones». Lo traen por rol
  // ventas y ventas_especial (y se puede dar por perfil).
  'gestion_compras_propias',
  // (2026-11-03) Proveedores y Órdenes de Compra a proveedores por perfil
  // (pedido de Ariel: «habilitar módulo de abastecimiento a Francisco»).
  // Antes eran solo admin por el menú y el backend no los restringía.
  'proveedores',
  'ordenes_compra',
  'cotizaciones_todas',
  'usuarios',
  'monitoreo_usuarios',
  'monitoreo_asistencia',
  // Reportería (2026-09-24): reportes a medida sin SQL sobre vistas de
  // negocio. Asignable por perfil; no va en ningún ROLE_DEFAULTS.
  'reporteria',
  // (2026-11-06) El Repositorio de documentos ya no tiene permiso por perfil:
  // lo ve y descarga cualquier usuario con sesión; subir, editar y eliminar es
  // solo de administradores (AdminGuard en repositorio.controller).
  // (2026-11-06) Recepción de stock (la de Bsale): cargar stock con guía,
  // factura, despacho interno o sin documento. Asignable por perfil.
  'recepcion_stock',
  // (2026-11-05) Apertura y cierre de caja de la sala de ventas. Además de
  // quien lo tenga en su perfil, lo recibe siempre el usuario de la tienda
  // (ver permisosDeUsuario): la caja asocia solo sus ventas.
  'caja',
  // (2026-11-26) Postventa: reclamos de los clientes y su gestión (nota de
  // crédito, otra factura, guía). Por defecto lo tienen ventas, jefaturas y
  // contabilidad; qué solicitudes ve cada uno lo decide postventa.service
  // (responsable o quien la registró; todas con 'cotizaciones_todas').
  'postventa',
  // (2026-12-03) Pagos a proveedores (Abastecimiento): pedir un pago y seguirlo.
  // Entran también quienes ya trabajan las compras ('gestion_compras',
  // 'ordenes_compra': ver el guard del controlador). Cada persona ve lo que
  // pidió; todo lo ven y lo mueven los gestores (Ruth, Damaris, administración).
  'pagos_proveedores',
  // (2026-12-14) Pedido de Ariel para Lisbeth: cargar en la cotización de un
  // cliente particular un comprobante de transferencia o un pago con tarjeta
  // SIN boleta ni factura todavía (pago anticipado). Lo tienen los
  // administradores y quien lo traiga en su perfil; el resto sigue obligado a
  // asociar el pago a su boleta o factura (regla de la pantalla).
  'pago_sin_factura',
  // (2026-12-17) Conectar Claude con la plataforma (solo lectura). Es aparte de
  // los demás permisos porque los datos salen hacia un servicio externo: lo
  // tienen los administradores y quien lo traiga en su perfil. Lo que Claude
  // puede consultar lo siguen decidiendo los otros permisos (mcp/mcp.acceso.ts).
  'conector_claude',
  // (2026-12-22) Audiovisual/RRSS: calendario de grabaciones y eventos con el
  // detalle de cada día. Lo tienen los administradores y quien lo traiga en su
  // perfil; quien entra puede agregar, corregir y eliminar.
  'audiovisual',
];

/* (2026-12-30) Lo único que tiene un usuario «solo calendario», sea cual sea el
   perfil de permisos que le quede asignado (ver auth/solo-calendario.ts). */
export const PERMISOS_SOLO_CALENDARIO = ['audiovisual'];

// Módulos visibles para todos los roles autenticados (base comercial + comunicación).
const BASE = [
  'cotizaciones',
  'crear_cotizacion',
  'clientes',
  'mis_clientes',
  'bitacora',
  'productos',
  // (2026-10-14) Campañas y Campañas de margen ya no son de todos: solo admin
  // y quien las tenga en su perfil de permisos (pedido de Ariel).
  'mi_correo',
  'chat',
];

function normRol(rol?: string): string {
  return String(rol || '').trim().toLowerCase();
}

/* (2026-12-08) Roles de vendedor: entran a Gestión de compras con solo sus
   cotizaciones aunque tengan un perfil de permisos asignado. */
export const ROLES_VENDEDOR = ['ventas', 'ventas_especial'];

export function esRolAdmin(rol?: string): boolean {
  const r = normRol(rol);
  return r === 'admin' || r === 'administrador';
}

// Acceso por rol según la matriz vigente (ver SidebarLayout/RequireRole).
export const ROLE_DEFAULTS: Record<string, string[]> = {
  // (2026-10-14) 'inventario' para ventas y jefaturas: ven el stock, sin las
  // tarjetas KPI (solo admin desde 2026-10-22) y sin mover stock.
  // (2026-11-26) 'postventa' para ventas, jefaturas y contabilidad.
  // (2026-12-03) 'pagos_proveedores' para quien paga: jefatura especial (Ruth) y contabilidad.
  jefe_ventas: [...BASE, 'trazabilidad', 'metas', 'panel_indicadores', 'resumen_comercial', 'cotizaciones_vendedor', 'monitoreo_alertas', 'inventario', 'postventa'],
  jefe_ventas_especial: [...BASE, 'trazabilidad', 'seguimiento_pagos', 'cobranza', 'factoring', 'facturacion', 'venta_directa', 'metas', 'panel_indicadores', 'resumen_comercial', 'cotizaciones_vendedor', 'monitoreo_alertas', 'inventario', 'postventa', 'pagos_proveedores'],
  // (2026-10-23) Venta directa para todos los vendedores (pedido de Ariel): el
  // módulo y la emisión (puedeEmitir usa estos permisos efectivos).
  // (2026-12-08) 'gestion_compras_propias': Gestión de compras con solo sus cotizaciones.
  ventas: [...BASE, 'metas', 'inventario', 'venta_directa', 'postventa', 'gestion_compras_propias'],
  ventas_especial: [...BASE, 'metas', 'sorteo', 'monitoreo_stock', 'inventario', 'venta_directa', 'postventa', 'gestion_compras_propias'],
  contabilidad: ['mi_correo', 'chat', 'seguimiento_pagos', 'cobranza', 'facturacion', 'venta_directa', 'metas', 'postventa', 'pagos_proveedores'],
};

// (2026-10-16) Pedido de Ariel: "todos pueden ver el inventario" (las tarjetas
// KPI y la valorización son solo de los admin; el costo por fila, además, de
// quien tenga 'ver_costos' en su perfil).
export const PARA_TODOS = ['inventario'];

/* (2026-11-05) Usuario de la sala de ventas: el único cuyas ventas entran a la
   caja y el que siempre puede abrirla y cerrarla. Se puede cambiar con
   CAJA_USUARIO sin tocar el código. */
export function cajaUsuario(): string {
  return String(process.env.CAJA_USUARIO || 'ventas@amsodentmedical.cl').trim().toLowerCase();
}

/* Permisos efectivos de una persona concreta: los de su rol o perfil, más la
   caja si es el usuario de la tienda. */
export function permisosDeUsuario(rol: string | undefined, permisosPerfil: any, email?: string | null): string[] {
  const permisos = permisosEfectivos(rol, permisosPerfil);
  if (esSoloCalendario(rol)) return permisos;
  const correo = String(email || '').trim().toLowerCase();
  return correo && correo === cajaUsuario() && !permisos.includes('caja') ? [...permisos, 'caja'] : permisos;
}

/* (2026-11-26) ¿Esta persona solo puede VER el catálogo de productos? Tiene
   'productos_ver' y ninguno de los permisos que dejan trabajar el catálogo. El
   admin nunca (recibe todos los módulos). Espejo en src/lib/productosSoloVer.js. */
export function soloVeProductos(rol: string | undefined, permisos: string[]): boolean {
  if (esRolAdmin(rol)) return false;
  const p = Array.isArray(permisos) ? permisos : [];
  return p.includes('productos_ver') && !['productos', 'crear_productos', 'editar_productos'].some((k) => p.includes(k));
}

// Permisos efectivos de un usuario: perfil asignado o, en su defecto, por rol.
export function permisosEfectivos(rol: string | undefined, permisosPerfil?: any): string[] {
  if (esRolAdmin(rol)) return [...MODULOS]; // admin ve todo
  if (esSoloCalendario(rol)) return [...PERMISOS_SOLO_CALENDARIO];
  const propios = Array.isArray(permisosPerfil)
    ? permisosPerfil.filter((m) => typeof m === 'string')
    : ROLE_DEFAULTS[normRol(rol)] || [...BASE];
  return [...new Set([...propios, ...PARA_TODOS])];
}
