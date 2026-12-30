/* ── Buscar productos por SKU y por SKU Marca (2026-12-30) ───────────────────
   Pedido de Ariel: el campo que busca por SKU busca también por SKU Marca (el
   código del fabricante, `productos.sku_marca`). La usan Venta directa y los
   documentos libres de Bsale, la Recepción de stock y la lectura con pistola.
   La misma regla vive en las pantallas: src/lib/skuProducto.js. */

const SIN_CODIGO = new Set(['NA', 'ND', 'NOAPLICA', 'PENDIENTE', 'SINSKU', 'SINCODIGO']);
const sinEspacios = (v: any) => String(v ?? '').replace(/\s+/g, '').toUpperCase();

/* El SKU Marca, o '' si lo guardado no es un código («-», «N/D», «N/A»…). */
export function skuMarcaUtil(v: any): string {
  const clave = String(v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return !clave || SIN_CODIGO.has(clave) ? '' : String(v).trim();
}

/* Texto escrito por la persona, listo para ir entre comillas dentro de un filtro
   de PostgREST: lo que ahí es comodín o corta el filtro pasa a «un carácter
   cualquiera». */
export const literalFiltro = (t: string) => t.replace(/[%_*"\\]/g, '_');

/* Filtro `or` del calce exacto: código de barras, SKU o SKU Marca. Va en una
   consulta aparte de la de parecidos: esa trae un número fijo de filas y, con un
   código corto, el producto buscado podía quedar fuera del corte. */
export function filtroExacto(t: string): string {
  const l = literalFiltro(t);
  return [`sku.ilike."${l}"`, `codigo_barra.eq."${l}"`, ...(skuMarcaUtil(t) ? [`sku_marca.ilike."${l}"`] : [])].join(',');
}

/* Filtro `or` de los parecidos: el texto dentro del SKU, del SKU Marca o del
   nombre. Con `porPalabras`, los espacios admiten cualquier cosa entre medio. */
export function filtroParecido(t: string, porPalabras = false): string {
  const l = literalFiltro(t);
  const patron = `%${porPalabras ? l.replace(/\s+/g, '%') : l}%`;
  return ['sku', 'nombre', ...(skuMarcaUtil(t) ? ['sku_marca'] : [])].map((c) => `${c}.ilike."${patron}"`).join(',');
}

/* Une las dos consultas sin repetir productos y deja primero lo más directo:
   código de barras, SKU, SKU Marca y después el resto en el orden que traía. */
export function unirPorCalce(t: string, exactos: any[] | null, parecidos: any[] | null): any[] {
  const c = sinEspacios(t);
  const vistos = new Map<number, any>();
  for (const p of [...(exactos || []), ...(parecidos || [])]) if (!vistos.has(Number(p.id))) vistos.set(Number(p.id), p);
  const rango = (p: any) =>
    sinEspacios(p.codigo_barra) === c ? 0 : sinEspacios(p.sku) === c ? 1 : sinEspacios(skuMarcaUtil(p.sku_marca)) === c ? 2 : 3;
  return [...vistos.values()].map((p) => ({ p, r: rango(p) })).sort((a, b) => a.r - b.r).map((x) => x.p);
}
