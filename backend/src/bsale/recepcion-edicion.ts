import { fechaValida, normLote } from '../inventario/lotes.service';

/* ============================================================================
   Corregir una línea de una recepción YA registrada (2026-12-03)
   ----------------------------------------------------------------------------
   Pedido de Ariel: «En nueva recepción de stock, permitir editar las filas»
   (aclaró que también las de una recepción ya registrada).

   De una línea registrada se puede corregir el LOTE, la FECHA DE VENCIMIENTO y
   el COSTO neto unitario. La cantidad y el producto no: esas unidades ya
   entraron a Bsale y al inventario, y eso se arregla con un ajuste de stock.

   · Lote / vencimiento: la línea deja su lote anterior y se enlaza al nuevo
     (se crea si no existe). Solo se rechaza cuando el lote anterior ya tiene
     guías que despacharon más unidades de las que le quedarían sin esta línea.
   · Costo: cambia el de la línea y el total de la recepción; el costo del
     producto no se toca (sigue la regla de «Costos por confirmar»). La
     recepción de Bsale conserva el costo con que se registró.

   Cada corrección queda escrita en la misma línea (`ediciones`: quién, cuándo,
   qué había y qué quedó). Acá van solo las reglas, sin base de datos.
============================================================================ */

export const MIGRACION_EDICION_RECEPCION =
  'Falta aplicar la migración 20261203_recepcion_ediciones.sql en Supabase (corrección de líneas de recepción).';

export type LineaRegistrada = { lote: string | null; vencimiento: string | null; costo_unitario: number };
export type ValoresLinea = { lote: string; vencimiento: string | null; costo_unitario: number };
export type Correccion = { antes: ValoresLinea; despues: ValoresLinea; cambiaLote: boolean; cambiaCosto: boolean };

const numero = (v: any) => {
  const n = Number(String(v ?? '').replace(',', '.'));
  return Number.isFinite(n) ? n : NaN;
};
const redondo = (n: number) => Math.round(n * 100) / 100;

/** Compara lo pedido con lo que tiene la línea. Lo que no viene en el pedido se conserva. */
export function prepararCorreccion(actual: LineaRegistrada, body: any): { correccion?: Correccion; error?: string } {
  const antes: ValoresLinea = {
    lote: normLote(actual.lote),
    vencimiento: actual.vencimiento ? String(actual.vencimiento).slice(0, 10) : null,
    costo_unitario: redondo(Number(actual.costo_unitario) || 0),
  };
  const despues: ValoresLinea = { ...antes };
  if (body && 'lote' in body) despues.lote = normLote(body.lote);
  if (body && 'vencimiento' in body) {
    const escrito = String(body.vencimiento ?? '').trim();
    const fecha = fechaValida(escrito);
    if (escrito && !fecha) return { error: 'La fecha de vencimiento no es una fecha válida.' };
    despues.vencimiento = fecha;
  }
  if (body && 'costo_unitario' in body && body.costo_unitario !== '' && body.costo_unitario != null) {
    const costo = numero(body.costo_unitario);
    if (!(costo >= 0)) return { error: 'El costo neto unitario no es válido.' };
    despues.costo_unitario = redondo(costo);
  }
  const cambiaLote = despues.lote !== antes.lote || (despues.vencimiento || '') !== (antes.vencimiento || '');
  const cambiaCosto = despues.costo_unitario !== antes.costo_unitario;
  if (!cambiaLote && !cambiaCosto) return { error: 'No hay cambios que guardar en esta línea.' };
  return { correccion: { antes, despues, cambiaLote, cambiaCosto } };
}

/**
 * ¿La línea puede dejar su lote? Sin ella, al lote le queda `recibido −
 * cantidad`; no puede ser menos que lo que las guías ya despacharon de él.
 */
export function puedeDejarLote(p: { recibidoLote: number; despachadoLote: number; cantidadLinea: number }): boolean {
  return redondo((Number(p.recibidoLote) || 0) - (Number(p.cantidadLinea) || 0)) >= redondo(Number(p.despachadoLote) || 0) - 1e-9;
}

/** Total de la recepción a costo neto, como lo guarda la cabecera (entero). */
export const totalCosto = (lineas: { cantidad: any; costo_unitario: any }[]) =>
  Math.round(lineas.reduce((a, l) => a + (Number(l.cantidad) || 0) * (Number(l.costo_unitario) || 0), 0));

/** Una corrección como se guarda en `ediciones` de la línea. */
export const registroEdicion = (c: Correccion, por: string, at: string) => ({ at, por: por || null, antes: c.antes, despues: c.despues });

/** Las correcciones guardadas, saneadas para la pantalla (las más antiguas primero). */
export function edicionesDe(v: any): { at: string; por: string; antes: ValoresLinea; despues: ValoresLinea }[] {
  if (!Array.isArray(v)) return [];
  const valores = (x: any): ValoresLinea => ({ lote: String(x?.lote || ''), vencimiento: x?.vencimiento ? String(x.vencimiento).slice(0, 10) : null, costo_unitario: Number(x?.costo_unitario) || 0 });
  return v.filter((e) => e && typeof e === 'object').map((e) => ({ at: String(e.at || ''), por: String(e.por || ''), antes: valores(e.antes), despues: valores(e.despues) }));
}
