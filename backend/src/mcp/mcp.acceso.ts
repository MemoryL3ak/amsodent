import { ROLES_VENDEDOR, esRolAdmin, permisosDeUsuario } from '../auth/permisos';
import { MODULO_CONECTOR } from './mcp.config';

/* ============================================================================
   Conector de Claude · qué puede ver cada persona (2026-12-17)
   ----------------------------------------------------------------------------
   Claude nunca ve más que la persona que lo conectó. Las reglas son las de las
   pantallas, pero aquí se aplican en el servidor: en la web, «un vendedor ve
   solo sus cotizaciones» lo filtra el navegador.
============================================================================ */

export type Acceso = {
  usuarioId: string;
  email: string;
  nombre: string;
  rol: string;
  esAdmin: boolean;
  permisos: string[];
};

export type HerramientaMcp =
  | 'buscar_cotizaciones'
  | 'ver_cotizacion'
  | 'buscar_clientes'
  | 'ver_cliente'
  | 'buscar_productos'
  | 'consultar_stock'
  | 'facturas_por_cobrar'
  | 'procesos_mercado_publico'
  | 'catalogo_reportes'
  | 'generar_reporte';

/** Permiso (cualquiera de la lista) que pide cada consulta: el de su pantalla. */
export const PERMISOS_HERRAMIENTA: Record<HerramientaMcp, string[]> = {
  buscar_cotizaciones: ['cotizaciones', 'cotizaciones_todas'],
  ver_cotizacion: ['cotizaciones', 'cotizaciones_todas'],
  buscar_clientes: ['clientes', 'mis_clientes'],
  ver_cliente: ['clientes', 'mis_clientes'],
  buscar_productos: ['productos', 'productos_ver', 'crear_productos', 'editar_productos'],
  consultar_stock: ['inventario'],
  facturas_por_cobrar: ['seguimiento_pagos', 'cobranza', 'factoring'],
  // El menú muestra Mercado Público a quien tiene el chat (SidebarLayout).
  procesos_mercado_publico: ['chat'],
  catalogo_reportes: ['reporteria'],
  generar_reporte: ['reporteria'],
};

/** Lo que se le explica a la persona antes de autorizar. */
export const TEXTO_HERRAMIENTA: Partial<Record<HerramientaMcp, string>> = {
  buscar_cotizaciones: 'Cotizaciones, con sus productos y documentos',
  buscar_clientes: 'Clientes, sus contactos y su situación de cobranza',
  buscar_productos: 'Catálogo de productos y listas de precios',
  consultar_stock: 'Stock por sucursal',
  facturas_por_cobrar: 'Facturas por cobrar y vencidas',
  procesos_mercado_publico: 'Procesos de Mercado Público del listado',
  generar_reporte: 'Reportes de Reportería',
};

export function armarAcceso(perfil: any, permisosPerfil: any): Acceso {
  const rol = String(perfil?.rol || '').trim().toLowerCase();
  const email = String(perfil?.email || '').trim().toLowerCase();
  return {
    usuarioId: String(perfil?.id || ''),
    email,
    nombre: String(perfil?.nombre || '').trim() || email,
    rol,
    esAdmin: esRolAdmin(rol),
    permisos: permisosDeUsuario(rol, permisosPerfil, email),
  };
}

export const puedeConectar = (a: Acceso) => a.esAdmin || a.permisos.includes(MODULO_CONECTOR);

export function puedeUsar(a: Acceso, herramienta: HerramientaMcp): boolean {
  return a.esAdmin || PERMISOS_HERRAMIENTA[herramienta].some((p) => a.permisos.includes(p));
}

export function herramientasDe(a: Acceso): HerramientaMcp[] {
  return (Object.keys(PERMISOS_HERRAMIENTA) as HerramientaMcp[]).filter((h) => puedeUsar(a, h));
}

export const verCostos = (a: Acceso) => a.esAdmin || a.permisos.includes('ver_costos');

const esVendedor = (a: Acceso) => ROLES_VENDEDOR.includes(a.rol);

/** Correo al que se limitan las cotizaciones, o null si las ve todas (Listado). */
export function soloCotizacionesDe(a: Acceso): string | null {
  return esVendedor(a) && !a.permisos.includes('cotizaciones_todas') ? a.email : null;
}

/** En Seguimiento de Pagos un vendedor ve siempre solo lo suyo. */
export function soloFacturasDe(a: Acceso): string | null {
  return esVendedor(a) ? a.email : null;
}

/** Con «Mis clientes» y sin «Clientes», solo su cartera. */
export function soloClientesDe(a: Acceso): string | null {
  return a.esAdmin || a.permisos.includes('clientes') ? null : a.email;
}
