/* (2026-12-03) «Recepción Conforme» de los despachos internos.
   Pedido de Ariel: «en trazabilidad, para los que corresponden a despachos
   internos (p. ej. la guía 719), agregar un botón para agregar el documento
   llamado "Recepción Conforme"».

   Es un documento de la cotización (tipo 'recepcion_conforme') que cuelga de
   la guía que repartió Amsodent. La regla vive aquí, sin base de datos, para
   poder probarla: la pantalla solo muestra el botón en esas guías, pero quien
   decide es el servidor. */

export const TIPO_RECEPCION_CONFORME = 'recepcion_conforme';

/** Documentos de despacho de los que puede colgar una recepción conforme. */
const TIPOS_DESPACHO = ['guia_despacho', 'info_despacho'];

export function esDespachoInterno(empresa: any): boolean {
  return String(empresa ?? '').trim().toLowerCase() === 'despacho interno';
}

export interface GuiaParaRecepcion {
  id?: any;
  licitacion_id?: any;
  tipo?: any;
  numero?: any;
  empresa_despacho?: any;
}

/** Por qué NO se puede cargar la recepción conforme; null si corresponde. */
export function motivoRecepcionNoValida(
  recepcion: { licitacion_id?: any; deriva_de_id?: any },
  guia: GuiaParaRecepcion | null | undefined,
): string | null {
  if (!(Number(recepcion?.licitacion_id) > 0)) return 'Falta la cotización de la recepción conforme.';
  if (!(Number(recepcion?.deriva_de_id) > 0)) return 'Indica la guía de despacho a la que corresponde la recepción conforme.';
  if (!guia) return 'La guía de despacho de la recepción conforme ya no existe.';
  if (Number(guia.licitacion_id) !== Number(recepcion.licitacion_id)) return 'La guía de despacho es de otra cotización.';
  if (!TIPOS_DESPACHO.includes(String(guia.tipo || ''))) return 'La recepción conforme va asociada a una guía de despacho.';
  if (!esDespachoInterno(guia.empresa_despacho)) {
    return 'La recepción conforme es solo para los despachos internos (guías con transporte «Despacho interno»).';
  }
  return null;
}

/** Texto para el historial de acciones: «la recepción conforme de la guía N° 719». */
export function nombreRecepcionConforme(guia: GuiaParaRecepcion | null | undefined): string {
  const num = String(guia?.numero ?? '').trim();
  const deQue = String(guia?.tipo || '') === 'info_despacho' ? 'del despacho' : 'de la guía';
  return `la recepción conforme ${deQue}${num ? ` N° ${num.slice(0, 40)}` : ''}`;
}
