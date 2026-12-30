/* ── El Consolidado sigue a la cotización (2026-12-30) ───────────────────────
   Pedido de Ariel: «cuando se actualiza una fila o se elimina una de la
   cotización correspondiente, esta debe actualizarse en gestión de compra».

   Las pestañas «Cotizaciones» y «Por comprar» se calculan en vivo, pero el
   Consolidado guarda un registro propio por línea (cotización × producto) y los
   proveedores elegidos por producto, los dos bajo la `clave` del producto. Con
   eso quedaban desfases que aquí se corrigen, sin tocar la base (funciones
   puras; quien guarda es GestionComprasExtrasService):
     · un transitorio cotizado que después recibe su SKU cambia de clave
       («#id:9113» → «IMP00068»): perdía los proveedores elegidos y su registro;
     · una línea eliminada de la cotización, o de una cotización que ya no está
       adjudicada, seguía pendiente de comprar;
     · si la cotización ahora pide menos, seguía la cantidad antigua. */

const norm = (s: any) => String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

type ProductoResumen = { clave: string; sku: string; producto: string; producto_id: number | null; cotizado: number };
type CotizacionResumen = { id: number; productos: ProductoResumen[] };
type Registrado = { licitacion_id: number; clave: string; cantidad: number | null; estado: 'pendiente' | 'gestionado' };

/* ¿Este producto de la cotización es el que se guardó con esa clave provisoria
   (sin SKU: «#id:N» del catálogo o «#nombre»)? */
function esElDe(clave: string, p: ProductoResumen): boolean {
  const id = clave.match(/^#id:(\d+)$/);
  if (id) return Number(p.producto_id) === Number(id[1]);
  return clave.startsWith('#') && norm(p.producto) === norm(clave.slice(1));
}

/* Claves provisorias de los proveedores elegidos que hoy son otra: clave
   guardada → clave actual. Si la actual ya tiene sus propios proveedores no se
   toca: manda lo elegido después. */
export function clavesDeProveedores(guardadas: Iterable<string>, cotizaciones: CotizacionResumen[]): Map<string, { clave: string; sku: string }> {
  const todas = new Set(guardadas);
  const cambios = new Map<string, { clave: string; sku: string }>();
  const provisorias = [...todas].filter((c) => c.startsWith('#'));
  if (!provisorias.length) return cambios;
  const porId = new Map<number, ProductoResumen>();
  const porNombre = new Map<string, ProductoResumen>();
  for (const c of cotizaciones) for (const p of c.productos) {
    if (p.producto_id != null) porId.set(Number(p.producto_id), p);
    porNombre.set(norm(p.producto), p);
  }
  for (const vieja of provisorias) {
    const id = vieja.match(/^#id:(\d+)$/);
    const p = id ? porId.get(Number(id[1])) : porNombre.get(norm(vieja.slice(1)));
    if (!p || p.clave === vieja || todas.has(p.clave)) continue;
    cambios.set(vieja, { clave: p.clave, sku: p.sku });
    todas.add(p.clave);
  }
  return cambios;
}

/* Lo mismo para las líneas registradas, mirando solo los productos de SU
   cotización y sin pisar una línea que ya exista con la clave actual. */
export function clavesDeLineas<T extends Registrado>(registradas: T[], porId: Map<number, CotizacionResumen>): { linea: T; clave: string; sku: string }[] {
  const ocupadas = new Set(registradas.map((r) => `${r.licitacion_id}|${r.clave}`));
  const cambios: { linea: T; clave: string; sku: string }[] = [];
  for (const r of registradas) {
    if (!r.clave.startsWith('#')) continue;
    const p = porId.get(r.licitacion_id)?.productos.find((x) => esElDe(r.clave, x));
    if (!p || p.clave === r.clave || ocupadas.has(`${r.licitacion_id}|${p.clave}`)) continue;
    ocupadas.add(`${r.licitacion_id}|${p.clave}`);
    cambios.push({ linea: r, clave: p.clave, sku: p.sku });
  }
  return cambios;
}

export type EnCotizacion = 'si' | 'sin_linea' | 'no_adjudicada';

/* Cómo está hoy cada línea en su cotización. `estados` = estado de las
   cotizaciones que no vienen en el resumen (las que faltan ahí por el filtro de
   fecha siguen «Adjudicada» y no se juzgan).
     · en_cotizacion: 'sin_linea' = eliminaron o cambiaron el producto;
       'no_adjudicada' = la cotización ya no está adjudicada (cancelada…).
     · tope: lo que pide hoy la cotización, si es menos que lo registrado en una
       línea pendiente.
   Una línea cuyo producto llegó o se despachó sigue siendo 'si': esa sale solo
   con «Pedido Gestionado» (pedido del 14-12-2026). */
export function situacionDeLinea(r: Registrado, porId: Map<number, CotizacionResumen>, estados: Map<number, string>): { en_cotizacion: EnCotizacion; tope: number | null } {
  const cot = porId.get(r.licitacion_id);
  if (!cot) {
    const estado = estados.get(r.licitacion_id);
    return { en_cotizacion: estado !== undefined && estado !== 'Adjudicada' ? 'no_adjudicada' : 'si', tope: null };
  }
  const suyas = cot.productos.filter((p) => p.clave === r.clave);
  if (!suyas.length) return { en_cotizacion: 'sin_linea', tope: null };
  const pide = suyas.reduce((a, p) => a + (Number(p.cotizado) || 0), 0);
  return { en_cotizacion: 'si', tope: r.estado === 'pendiente' && r.cantidad != null && pide > 0 && pide < r.cantidad ? pide : null };
}
