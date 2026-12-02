/* Emisión que quedó «incierta» (2026-12-02).

   Bsale respondió 504 a una guía de Francisco (cotización 1626-187-COT26-1) y
   el intento quedó «incierta»: no se sabía si el documento se había emitido.
   Hasta hoy eso bloqueaba la orden para siempre —cada reintento chocaba con el
   mismo intento sin confirmar y solo se salía editando la base—.

   Ahora el servidor lo revisa en Bsale antes de reintentar: busca, entre los
   documentos de la fecha de emisión del intento, uno con su `salesId`.
   · No existe → el intento se libera y la emisión sigue.
   · Existe    → no se emite de nuevo; se informa el folio.

   Solo para los tipos en que se comprobó que Bsale conserva el `salesId`
   (guía, factura y boleta; revisado el 2026-12-02 contra documentos reales).
   La nota de crédito vuelve de Bsale con el `salesId` vacío: ahí no hay cómo
   reconocerla y se sigue pidiendo revisar a mano. */

export const TIPOS_CON_SALES_ID = ['guia', 'factura', 'boleta'];

/* Tiempo mínimo desde el intento: un 504 puede llegar con Bsale todavía
   procesando; se le da margen antes de dar el documento por no emitido. */
export const ESPERA_INCIERTA_MS = 3 * 60 * 1000;

export type PlanIncierta =
  | { accion: 'manual' } // no se puede comprobar: revisar en Bsale a mano
  | { accion: 'esperar'; segundos: number }
  | { accion: 'buscar'; desde: number; hasta: number }; // rango de emissionDate (epoch, segundos)

export function planIncierta(previa: { tipo?: any; solicitud?: any; updated_at?: any }, ahora: number = Date.now()): PlanIncierta {
  if (!TIPOS_CON_SALES_ID.includes(String(previa?.tipo || ''))) return { accion: 'manual' };
  const emision = Number(previa?.solicitud?.emissionDate);
  if (!Number.isFinite(emision) || emision <= 0) return { accion: 'manual' };
  const desdeIntento = previa?.updated_at ? ahora - new Date(previa.updated_at as any).getTime() : NaN;
  if (!Number.isFinite(desdeIntento)) return { accion: 'manual' };
  if (desdeIntento < ESPERA_INCIERTA_MS) return { accion: 'esperar', segundos: Math.ceil((ESPERA_INCIERTA_MS - desdeIntento) / 1000) };
  // Un día de margen a cada lado: la fecha de emisión va como medianoche UTC.
  return { accion: 'buscar', desde: emision - 86400, hasta: emision + 2 * 86400 };
}

/* El documento del intento entre los que devolvió Bsale (vigente antes que anulado). */
export function documentoDelIntento(documentos: any[], salesId: string): any | null {
  const id = String(salesId || '').trim();
  if (!id) return null;
  const propios = (documentos || []).filter((d) => String(d?.salesId || '').trim() === id);
  return propios.find((d) => Number(d?.state) !== 1) || propios[0] || null;
}
