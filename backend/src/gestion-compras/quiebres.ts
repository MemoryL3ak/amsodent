/* ── Cuándo sale solo un quiebre de stock (2026-12-30) ───────────────────────
   Reclamo de Ariel: «como que se elimina». Un quiebre se cierra solo cuando
   ninguna de sus cotizaciones tiene ya el producto por despachar, pero una
   cotización que no venía en el resumen se contaba como despachada. Para
   editar una adjudicada el equipo la pasa un momento a «En espera» (o vuelve a
   «Pendiente Aprobación») y después otra vez a «Adjudicada»: si en ese rato
   alguien abría Gestión de compras, el quiebre se cerraba para siempre. Le pasó
   a PH00031 y SEP039 el 18-12 (#7516, en espera de 10:50 a 10:52, guía recién a
   las 13:15) y a RO00234 el 30-12 (#7868).

   Regla: solo cuenta como resuelto lo que se sabe. Si la cotización no está en
   el resumen se mira su estado, y mientras no sea uno definitivo (o no se haya
   podido leer) conserva lo que tenía pendiente. Función pura. */

const ESTADOS_DEFINITIVOS = new Set(['cancelada', 'perdida', 'descartada', 'desierta']);

/* despachada     · la cotización tiene el producto y ya salió completo
   ya_no_lo_pide  · le quitaron o cambiaron el producto, cierre forzado, o se canceló
   en_pausa       · no está adjudicada en este momento (la están editando):
                    conserva lo pendiente
   pendiente      · le falta despachar, o no viene en el resumen y sigue
                    adjudicada (filtro de fecha) o no se pudo leer su estado */
export type SituacionQuiebre = 'pendiente' | 'despachada' | 'ya_no_lo_pide' | 'en_pausa';

type ProductoResumen = { por_despachar: number };
type CotizacionResumen<P> = { cerrada: boolean; productos: P[] };

/* `cot` = la cotización en el resumen, si viene. `estado` = su estado en la
   base, solo para las que no vienen. `guardado` = lo pendiente al declarar. */
export function situacionEnQuiebre<P extends ProductoResumen>(
  guardado: number,
  cot: CotizacionResumen<P> | undefined,
  estado: string | undefined,
  esDelQuiebre: (p: NoInfer<P>) => boolean,
): { pendiente: number; situacion: SituacionQuiebre } {
  // Sin ninguna línea no es que se haya despachado: no se alcanzó a leer o la están rehaciendo.
  if (!cot || (!cot.cerrada && !cot.productos.length)) {
    const e = cot ? '' : String(estado || '').trim().toLowerCase();
    if (ESTADOS_DEFINITIVOS.has(e)) return { pendiente: 0, situacion: 'ya_no_lo_pide' };
    return { pendiente: Math.max(0, Number(guardado) || 0), situacion: e && e !== 'adjudicada' ? 'en_pausa' : 'pendiente' };
  }
  const suyos = cot.productos.filter(esDelQuiebre);
  if (cot.cerrada || !suyos.length) return { pendiente: 0, situacion: 'ya_no_lo_pide' };
  const pendiente = suyos.reduce((a, p) => a + (Number(p.por_despachar) || 0), 0);
  return pendiente > 0 ? { pendiente, situacion: 'pendiente' } : { pendiente: 0, situacion: 'despachada' };
}
