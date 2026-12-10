/* ── Direcciones del proveedor (2026-12-10) ─────────────────────────────────
   Pedido de Ariel (punto 11): «En el módulo proveedores, permitir agregar más
   de 1 dirección». Y (punto 10) en Despachos y Choferes, al crear un viaje
   libre o un retiro, elegir el proveedor y, si tiene varias direcciones, cuál.

   Se guardan en `proveedores.direcciones` (jsonb, migración
   20261210_despachos_proveedores_postventa.sql). La columna `direccion` de
   siempre conserva la PRINCIPAL, para que nada de lo que ya la lee cambie.
   Funciones puras: se prueban en proveedor-direcciones.spec.ts. */

export type DireccionProveedor = {
  etiqueta: string;
  direccion: string;
  comuna: string;
  lat: number | null;
  lng: number | null;
  principal: boolean;
};

export const MAX_DIRECCIONES = 20;

const texto = (v: any, max: number) => String(v ?? '').trim().slice(0, max);
const coord = (v: any, limite: number): number | null => {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && Math.abs(n) <= limite ? n : null;
};

/** Deja exactamente una principal (la primera marcada o, si no hay, la primera). */
function unaPrincipal(lista: DireccionProveedor[]): DireccionProveedor[] {
  let ya = false;
  const out = lista.map((d) => {
    const p = d.principal && !ya;
    if (p) ya = true;
    return { ...d, principal: p };
  });
  if (out.length && !ya) out[0] = { ...out[0], principal: true };
  return out;
}

/**
 * Limpia la lista que manda la pantalla. Acepta el formato nuevo
 * (`direcciones: [...]`) o el antiguo de un solo campo (`direccion`), para que
 * un cliente sin actualizar siga guardando bien. Quita las vacías y las
 * repetidas (misma dirección y comuna), acota a MAX_DIRECCIONES y deja una
 * sola principal.
 */
export function normalizarDirecciones(body: any): DireccionProveedor[] {
  const crudas: any[] = Array.isArray(body?.direcciones)
    ? body.direcciones
    : texto(body?.direccion, 300)
      ? [{ etiqueta: 'Principal', direccion: body.direccion, principal: true }]
      : [];
  const vistas = new Set<string>();
  const out: DireccionProveedor[] = [];
  for (const c of crudas) {
    const direccion = texto(typeof c === 'string' ? c : c?.direccion, 300);
    if (!direccion) continue;
    const comuna = texto(c?.comuna, 80);
    const clave = `${direccion.toLowerCase()}|${comuna.toLowerCase()}`;
    if (vistas.has(clave)) continue;
    vistas.add(clave);
    const lat = coord(c?.lat, 90);
    const lng = coord(c?.lng, 180);
    out.push({
      etiqueta: texto(c?.etiqueta, 60),
      direccion,
      comuna,
      lat: lat != null && lng != null ? lat : null,
      lng: lat != null && lng != null ? lng : null,
      principal: c?.principal === true,
    });
    if (out.length >= MAX_DIRECCIONES) break;
  }
  return unaPrincipal(out);
}

/** La dirección principal como texto, para la columna `direccion` de siempre. */
export function textoDireccion(d: Pick<DireccionProveedor, 'direccion' | 'comuna'> | null | undefined): string {
  if (!d?.direccion) return '';
  const comuna = String(d.comuna || '').trim();
  if (!comuna || d.direccion.toLowerCase().includes(comuna.toLowerCase())) return d.direccion;
  return `${d.direccion}, ${comuna}`;
}

export function direccionPrincipal(lista: DireccionProveedor[]): DireccionProveedor | null {
  return lista.find((d) => d.principal) || lista[0] || null;
}

/**
 * Direcciones de un proveedor leído de la base: la lista nueva si la tiene;
 * si no (guardado antes de la migración o sin aplicarla), su `direccion` de
 * siempre como única principal.
 */
export function direccionesDe(p: any): DireccionProveedor[] {
  if (Array.isArray(p?.direcciones) && p.direcciones.length) return normalizarDirecciones({ direcciones: p.direcciones });
  return normalizarDirecciones({ direccion: p?.direccion });
}
