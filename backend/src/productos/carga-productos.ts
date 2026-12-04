/* (2026-12-02) Revisión de cada fila de la carga masiva de productos.

   Nace de la carga de la marca Adicarex: una planilla con las columnas en
   otro orden que sus títulos dejó el estado de 228 productos con un precio
   («2643») y los precios corridos, y otra que traía productos nuevos sin
   nombre hizo fallar el lote entero con un error de la base de datos. El
   navegador ya avisa antes de importar (src/lib/cargaProductos.js); esto es el
   resguardo del servidor, por si la fila llega igual. */

export const ESTADOS_PRODUCTO = ['Activo', 'Inactivo', 'Transitorio', 'Temporal', 'Pendiente Aprobación'];

const plano = (s: any) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

/* El estado con su forma oficial («activo» → «Activo»), o null si no existe. */
export function estadoProductoCanonico(valor: any): string | null {
  const k = plano(valor);
  return ESTADOS_PRODUCTO.find((e) => plano(e) === k) || null;
}

/* Por qué la fila NO se puede cargar (null = se puede). `existe`: el SKU ya
   está en el catálogo. Si el estado es válido, deja en la fila su forma oficial. */
export function motivoFilaNoCargable(fila: Record<string, any>, existe: boolean): string | null {
  const sku = String(fila?.sku ?? '').trim();
  if ('estado' in fila) {
    const canon = estadoProductoCanonico(fila.estado);
    if (!canon) {
      return `${sku}: «${String(fila.estado).trim()}» no es un estado de producto (¿columnas en otro orden?). La fila no se cargó.`;
    }
    fila.estado = canon;
  }
  if (!existe && !String(fila?.nombre ?? '').trim()) {
    return `${sku}: no existe en el catálogo y la fila no trae nombre. No se creó.`;
  }
  return null;
}
