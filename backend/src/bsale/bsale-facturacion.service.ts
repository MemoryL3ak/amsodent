import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  Optional,
} from '@nestjs/common';
import { createHash } from 'crypto';
import { SupabaseService } from '../supabase/supabase.service';
import { CorreosService } from '../correos/correos.service';
import { LicitacionesService } from '../licitaciones/licitaciones.service';
import { permisosEfectivos } from '../auth/permisos';
import { ACTIVITY_MAX, girosEnActividad, leerGiros, mismoGiro, textoDeGiros, variantesRutFicha } from './bsale-giros';
import { bajarPdfBsale } from './pdf-bsale';

/* ── Emisión de facturas en Bsale desde el sistema (2026-10-02) ──────────────
   La factura se arma A PARTIR DE LA GUÍA DE DESPACHO que ya existe en Bsale,
   igual que la hacen hoy a mano: mismas líneas (por `detailId`, que es lo que
   deja la factura amarrada a la guía y evita descontar el stock dos veces),
   mismo cliente, y con referencia a la orden de compra (801) y a la guía (52).

   Emitir es un documento tributario real: una vez enviado al SII solo se
   deshace con una nota de crédito. Por eso:
   · `preparar` no escribe nada: arma el borrador y dice qué lo bloquea.
   · `emitir` vuelve a armar el borrador en el servidor (nunca confía en las
     líneas que mande el navegador) y exige que no haya cambiado.
   · La ventana ofrece dos botones: SIMULAR (devuelve lo que se enviaría y
     no llama a Bsale ni escribe nada) y EMITIR. `BSALE_EMISION=off` apaga la
     emisión real en el servidor y deja solo la simulación.
   · Cada emisión lleva un `salesId` propio; Bsale lo usa para no duplicar: si
     la respuesta se pierde y se reintenta, devuelve la misma factura.
   · Todo queda en `bsale_emisiones` (quién, cuándo, qué se envió, qué volvió). */

const IVA = 0.19;
const IVA_ID = 1; // impuesto IVA 19 % en Bsale (el mismo que usa bsale-libre.service)
/* (2026-10-24) Observación por línea (campo `comment` del detalle en Bsale) y
   SKU: mismas reglas que bsale-despachos.service. No se importan de ahí porque
   ese servicio ya importa este y sería un ciclo. */
const OBSERVACION_MAX = 250;
const limpiarObservacion = (v: any) => String(v ?? '').replace(/\s+/g, ' ').trim();
const normSku = (v: any) => String(v ?? '').replace(/\s+/g, '').toUpperCase();
const DTE_OC = 801; // código SII de "orden de compra" en una referencia
const DTE_GUIA = 52; // guía de despacho electrónica
const DTE_FACTURA = 33; // factura electrónica
/* (2026-10-27) Tipos de traslado de la guía (indicador del SII) que no
   constituyen venta: 4 entrega gratuita, 5 traslado interno, 6 otros
   traslados no venta, 7 guía de devolución, 8 traslado para exportación.
   Bsale no deja facturar enlazando sus líneas: el detailId responde
   "Invalid quantity" aunque ninguna factura las haya usado (guía 918, tipo 6:
   intentos del 23-10 y 27-10). Las facturas enlazadas que sí salieron venían
   todas de guías tipo 1 (venta) o 2 (ventas por efectuar). */
const TRASLADOS_NO_VENTA = new Set([4, 5, 6, 7, 8]);

type Problema = { codigo: string; mensaje: string };
/* (2026-10-24) Lo que la persona puede cambiar de la factura antes de emitir:
   de cada línea de la guía, la cantidad (hasta la de la guía), la observación,
   el precio neto y el SKU (otro producto, 2026-11-02); las que no vienen en
   `lineas` se quitan. `extras` son productos agregados que no están en la
   guía (van como líneas libres). Qué rebaja stock lo decide decidirDespacho. */
type EdicionLinea = { detalle_id: number; cantidad?: number; nota?: string | null; neto_unitario?: number; sku?: string; producto?: string };
type LineaExtra = { sku: string; producto?: string; cantidad: number; neto_unitario: number; nota?: string | null };
// (2026-11-19) Comentario interno de un documento: solo plataforma, no va a Bsale.
type ComentarioDocumento = { comentario: string | null; comentario_at: string | null; comentario_por: string | null };
const SIN_COMENTARIO: ComentarioDocumento = { comentario: null, comentario_at: null, comentario_por: null };

function hoyEnChile(ahora = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Santiago',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(ahora);
}

// Bsale maneja las fechas como el instante 00:00 UTC del día ("no se debe
// aplicar zona horaria, solo considerar la fecha").
export function fechaAEpoch(iso: string): number {
  const [y, m, d] = String(iso || '').slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return NaN;
  return Math.floor(Date.UTC(y, m - 1, d) / 1000);
}

export function epochAFecha(seg: any): string | null {
  const n = Number(seg);
  if (!Number.isFinite(n) || n <= 0) return null;
  return new Date(n * 1000).toISOString().slice(0, 10);
}

export function sumarDias(iso: string, dias: number): string {
  const e = fechaAEpoch(iso);
  if (!Number.isFinite(e)) return '';
  return epochAFecha(e + Math.round(Number(dias) || 0) * 86400) || '';
}

// "30 días" → 30 · "Contado" → 0 · sin dato → 30 (igual que Seguimiento de Pagos).
export function plazoDias(condicionVenta: any): number {
  const c = String(condicionVenta || '').toLowerCase();
  const m = c.match(/(\d+)/);
  if (m) return Number(m[1]);
  if (c.includes('contado')) return 0;
  return 30;
}

export const soloDigitos = (v: any) => String(v ?? '').replace(/\D/g, '').replace(/^0+/, '');
/* Folio de una guía a partir de lo que se digitó en el sistema. El campo trae
   texto libre ("709 - 2da entrega", "GD-810", "838 - ENTREGADA, FACTURAR"):
   juntar todos los dígitos daría OTRA guía ("7092"). Vale solo el número con
   que parte el texto (con prefijo GD / G / N° opcional); si parte con otra
   cosa ("FACTURA 263", "Enviado por Factura 175") no es una guía. */
export function folioGuia(v: any): string {
  const m = String(v ?? '').match(/^\s*(?:GD|G|N[°º.]?)?\s*[-.]?\s*0*(\d{1,9})(?=$|[\s\-–—.,;:(/])/i);
  return m ? m[1] : '';
}
// Folio de una orden de compra, como se escribe en una referencia: sin
// espacios y en mayúsculas ("1057448-254-ag26" → "1057448-254-AG26").
export const normOc = (v: any) => String(v ?? '').replace(/\s+/g, '').toUpperCase();
// El SII admite hasta 18 caracteres en el folio de una referencia.
const MAX_FOLIO_REF = 18;

/* El emisor tal como Bsale lo imprime en los documentos (leído de la guía
   N° 881, 2026-10-03). Solo se usa para la vista previa: el documento real
   lo arma Bsale con los datos de la cuenta. */
export const EMISOR = {
  razon_social: 'AMSODENT MEDICAL SPA',
  rut: '78.087.954-8',
  giro: 'VENTA DE PRODUCTOS DENTALES, MEDICOS E INSUMOS',
  direccion: '1 MAYO 45',
  comuna: 'SAN BERNARDO',
  ciudad: 'SAN BERNARDO',
  ciudad_sii: 'SAN BERNARDO',
};

/* Cómo van las referencias a Bsale (regla de Ariel, 2026-10-03, tras la
   primera guía real, y lo que muestran los documentos hechos a mano):
   - GUÍA (desde 2026-10-16, pedido de Ariel): en la referencia a la ORDEN DE
     COMPRA el FOLIO es el número de la orden de compra y la RAZÓN el ID de la
     licitación (su código de Mercado Público o, si no tiene, el número interno
     de la cotización). Hasta esa fecha iba al revés: `ocDeReferencia` lee las dos.
     (2026-10-19) ENTIDAD PÚBLICA: FOLIO y RAZÓN llevan los dos el N° de la OC
     (pedido de Ariel con la foto de una guía con el COT en el folio); la regla
     de arriba queda para el cliente particular.
   - NOTA DE VENTA (orden en Bsale): sigue con la regla anterior — FOLIO la
     cotización y RAZÓN el número de la orden de compra.
   - FACTURA: el número de la orden de compra va en el FOLIO (Mercado Público
     cruza la factura con la OC por ese campo; así están las 76 facturas reales
     con OC) y también en la razón.
   - Referencia a una GUÍA (52) en una factura: el folio es el N° de la guía
     y la razón el N° de la orden de compra (regla de Ariel, 2026-10-03).
   `numero` es siempre el N° de la OC (o de la guía), para comparar y avisar. */
export type Referencia = { codigo_sii: number; folio: string; numero: string; razon: string; fecha: string | null };

export function referenciaOcGuia(folioCotizacion: string, numeroOc: string, fecha: string | null, publica = false): Referencia {
  const oc = normOc(numeroOc);
  return { codigo_sii: 801, folio: oc, numero: oc, razon: publica ? oc : normOc(folioCotizacion) || oc, fecha };
}

// ¿La cotización es de una entidad pública? (todo lo que no es cliente particular)
export const esCotizacionPublica = (lic: any) => !!lic && !/particular/i.test(String(lic?.tipo_cliente || ''));

export function referenciaOcOrden(folioCotizacion: string, numeroOc: string, fecha: string | null): Referencia {
  return { codigo_sii: 801, folio: normOc(folioCotizacion) || normOc(numeroOc), numero: normOc(numeroOc), razon: normOc(numeroOc), fecha };
}

export function referenciaOcFactura(numeroOc: string, fecha: string | null): Referencia {
  return { codigo_sii: 801, folio: normOc(numeroOc), numero: normOc(numeroOc), razon: normOc(numeroOc), fecha };
}

export function referenciaGuia(numeroGuia: string, fecha: string | null, numeroOc?: string | null): Referencia {
  return { codigo_sii: 52, folio: String(numeroGuia).trim(), numero: String(numeroGuia).trim(), razon: normOc(numeroOc) || 'Guía de despacho', fecha };
}

export function referenciaParaBsale(r: Referencia, emision: number) {
  return { number: r.folio, referenceDate: r.fecha ? fechaAEpoch(r.fecha) : emision, reason: r.razon, codeSii: r.codigo_sii };
}

// Folio con que se identifica una cotización en una referencia.
export const folioCotizacion = (lic: any) => normOc(lic?.id_licitacion) || String(lic?.id || '').trim();

/* La orden de compra que trae una referencia leída de Bsale. En las guías del
   sistema hasta 2026-10-16 va en la razón (el folio es la cotización) y desde
   entonces en el folio (la razón es el ID de la licitación); en las hechas a
   mano va en los dos campos, o en el folio con una razón libre ("HES
   1026670275", "DISPOSITO MEDICO") o un rótulo ("Orden de compra").
   Primero se descarta el lado que tiene forma de ID de licitación de Mercado
   Público (…-COT26, …-LE26, …-LR26, …-L126: compra ágil y licitaciones;
   las OC terminan en AG, SE, CM…). Después se prefiere lo que tenga forma de
   OC (1234-56-AG26); si nada la tiene, la razón solo vale cuando trae dígitos. */
const ES_OC_MP = /^\d+-\d+-[A-Z]{2}\d{2}$/;
const ES_LICITACION_MP = /^\d+-\d+-(COT|LE|LP|LR|LQ|LS|L1|E2|CO|B2|H2|I2)\d{2}(-\d+)?$/;
export function ocDeReferencia(r: any, folioCot?: string | null): string {
  const folio = normOc(r?.number);
  const razon = normOc(r?.reason);
  if (!razon || razon === folio) return folio;
  // Si se sabe el folio de la cotización (ID de la licitación), la OC es el otro lado.
  const cot = normOc(folioCot);
  if (cot && folio === cot) return razon;
  if (cot && razon === cot) return folio;
  const licFolio = ES_LICITACION_MP.test(folio);
  const licRazon = ES_LICITACION_MP.test(razon);
  if (licFolio && !licRazon) return razon;
  if (licRazon && !licFolio) return folio;
  if (ES_OC_MP.test(razon)) return razon;
  if (ES_OC_MP.test(folio)) return folio;
  return /\d/.test(razon) ? razon : folio;
}

export const referenciaVista = (r: Referencia) => ({ tipo: r.codigo_sii === 801 ? 'Orden de compra' : 'Guía de despacho electrónica', folio: r.folio, razon: r.razon, fecha: r.fecha });
export const normRut = (v: any) => String(v ?? '').replace(/[^0-9kK]/g, '').toUpperCase();

/* Totales como los calcula el SII para una factura afecta: el IVA es el 19 %
   del neto TOTAL redondeado, no la suma de los IVA de cada línea. */
export function totalesDe(lineas: { neto: number }[]) {
  const neto = Math.round(lineas.reduce((a, l) => a + (Number(l.neto) || 0), 0));
  const iva = Math.round(neto * IVA);
  return { neto, iva, total: neto + iva };
}

/* Observación que viaja a Bsale en la línea. En una línea enlazada a la guía
   (detailId) Bsale copia solo la nota de la guía: se manda únicamente si la
   persona la cambió. En una línea copiada o agregada va siempre que exista.
   En una glosa la observación va dentro de su texto (glosaDe). */
export function comentarioDe(l: { nota?: string | null; nota_guia?: string | null; enlazada?: boolean; extra?: boolean; glosa?: boolean }): string {
  if (l?.glosa) return '';
  const nota = limpiarObservacion(l?.nota);
  if (!nota) return '';
  if (l?.enlazada !== false && !l?.extra && nota === limpiarObservacion(l?.nota_guia)) return '';
  return nota;
}

/* (2026-10-27, pedido de Ariel) Línea de la guía con otro precio. Bsale no
   deja cambiarlo en una línea enlazada (detailId copia el de la guía), y
   pasarla a libre con su variante volvería a reservar o rebajar el stock que
   la guía ya rebajó. Va como glosa: texto + cantidad + precio, sin producto
   (la API Chile la describe para «solo declarar documentos en el SII»), así
   que no toca stock. El texto lleva SKU, nombre y la observación si la hay. */
export function glosaDe(l: { sku?: string; producto?: string; nota?: string | null }): string {
  const base = [String(l?.sku || '').trim(), limpiarObservacion(l?.producto)].filter(Boolean).join(' - ');
  const nota = limpiarObservacion(l?.nota);
  return (nota ? `${base} · ${nota}` : base).slice(0, OBSERVACION_MAX);
}

/* (2026-10-24) ¿La factura va con `dispatch: 1`? Comprobado en Bsale real:
   · línea enlazada a la guía (detailId): no toca el stock (factura 917);
   · línea libre SIN dispatch: Bsale la deja RESERVADA como pendiente de
     despacho (factura 918: reservó justo sus 7 líneas; el físico no bajó);
   · con `dispatch: 1` el documento se despacha completo y rebaja el stock
     físico (API Chile, documentos: «despacha y rebaja el stock»).
   Las líneas libres son las copiadas (una factura anulada consumió la línea
   de la guía y su nota de crédito repuso el stock) y los productos agregados.
   Se despacha solo si TODAS las líneas son libres; si hay alguna enlazada (su
   stock ya lo rebajó la guía) no se despacha y las libres quedan reservadas.
   Por lo mismo, una línea enlazada nunca se pasa a libre con su variante:
   Bsale volvería a reservar o rebajar un stock que ya rebajó. Si le cambian
   el precio va como glosa (glosaDe), que no tiene producto: no cuenta para
   decidir el despacho. */
type LineaStock = { extra?: boolean; enlazada?: boolean; consumida_por?: string | null; glosa?: boolean };
export const rebajaStock = (l: LineaStock) => !l?.glosa && (!!l?.extra || (l?.enlazada === false && !!l?.consumida_por));
export function decidirDespacho<T extends LineaStock>(lineas: T[]) {
  const conProducto = (lineas || []).filter((l) => !l?.glosa);
  const rebajar = conProducto.filter((l) => rebajaStock(l));
  const yaRebajadas = conProducto.filter((l) => !rebajaStock(l));
  return { despacha: rebajar.length > 0 && yaRebajadas.length === 0, rebajar, yaRebajadas };
}

/* (2026-10-27) Stock que exige Bsale al despachar. La marca «permite stock
   negativo» de la variante NO sirve: la emisión #91 (guía 813, cotización
   4130) cayó con "insufficient stock" por FP00231, que tenía 48 y la factura
   rebajaba 50, con allowNegativeStock=1 (los productos que crea el sistema
   llevan esa marca). Solo el stock ilimitado se salta la revisión. Bajo el
   físico, Bsale rechaza; entre el disponible y el físico (unidades reservadas
   por otros documentos) no está comprobado: se avisa. */
export type StockBsale = { fisico: number; disponible: number; reservado: number; ilimitado: boolean };
export function revisarStock(st: StockBsale | null, cantidad: number): 'ok' | 'falta' | 'reservado' {
  if (!st || st.ilimitado) return 'ok';
  if (st.fisico < cantidad) return 'falta';
  if (st.disponible < cantidad) return 'reservado';
  return 'ok';
}
export function mensajeStock(sku: string, st: StockBsale, cantidad: number, estado: 'falta' | 'reservado', trasNc: boolean) {
  const n = (x: number) => x.toLocaleString('es-CL');
  const tiene = st.reservado > 0 ? `tiene ${n(st.fisico)} (${n(st.disponible)} disponibles, ${n(st.reservado)} reservadas por otros documentos)` : `tiene ${n(st.fisico)}`;
  const ajuste = trasNc
    ? `Ajusta su stock en Bsale: esas unidades ya salieron con la guía y la nota de crédito las devolvió, así que déjalo en el conteo físico + ${n(cantidad)}.`
    : 'Ingresa stock en Bsale.';
  return estado === 'falta'
    ? `Bsale rechazaría la factura por ${sku}: ${tiene} y la factura, al despacharse, rebaja ${n(cantidad)}. Al despachar Bsale exige stock aunque el producto permita stock negativo. ${ajuste}`
    : `Ojo con ${sku}: ${tiene} y la factura, al despacharse, rebaja ${n(cantidad)}. Si Bsale descuenta las reservadas, la rechazará («insufficient stock»). ${ajuste}`;
}

/* Suma por variante lo que rebajan las líneas (una variante puede venir en
   varias líneas) para revisarlo contra el stock de Bsale una sola vez. */
function porVariante<T extends { variante_id?: number | null; cantidad: number }>(lineas: T[]) {
  const out = new Map<number, { lineas: T[]; cantidad: number }>();
  for (const l of lineas) {
    const v = Number(l.variante_id) || 0;
    if (!v) continue;
    const e = out.get(v) || { lineas: [], cantidad: 0 };
    e.lineas.push(l);
    e.cantidad += Number(l.cantidad) || 0;
    out.set(v, e);
  }
  return out;
}

/* (2026-12-03) Líneas de la guía que una factura VIGENTE ya usó en Bsale.
   Caso real, cotización 2657: la guía 719 (SOLV2004 × 10 y FP00307 × 10) se
   facturó a mano en julio como factura 600, solo con SOLV2004 y referenciando
   la orden de compra, no la guía. El sistema busca las facturas por su
   referencia a la guía, no la vio, mandó las dos líneas enlazadas y Bsale
   respondió «Invalid quantity». Aquí se descuenta lo ya facturado, línea por
   línea (el detalle de la factura apunta al de la guía en `relatedDetailId`):
   la línea usada por completo no va y la usada en parte va por lo que queda.
   Lo que queda NO se puede enlazar (ver glosaTrasFacturaPrevia). */
export type UsoLinea = { detalle_id: number; cantidad: number; factura_id: number; numero: string; fecha: string | null };
export function descontarFacturado<T extends { detalle_id: number; cantidad: number; neto: number; neto_unitario?: number; neto_unitario_raw?: number }>(
  lineas: T[],
  usos: UsoLinea[],
) {
  const porLinea = new Map<number, UsoLinea[]>();
  for (const u of usos || []) {
    if (!(Number(u?.cantidad) > 0)) continue;
    const lista = porLinea.get(Number(u.detalle_id)) || [];
    lista.push(u);
    porLinea.set(Number(u.detalle_id), lista);
  }
  const quedan: T[] = [];
  const completas: Array<{ linea: T; usos: UsoLinea[] }> = [];
  const parciales: Array<{ linea: T; usos: UsoLinea[]; cantidad_guia: number }> = [];
  for (const l of lineas || []) {
    const de = porLinea.get(Number(l.detalle_id));
    if (!de) {
      quedan.push(l);
      continue;
    }
    const usado = de.reduce((a, u) => a + Number(u.cantidad), 0);
    const resto = Math.round((Number(l.cantidad) - usado) * 1e6) / 1e6;
    if (resto <= 0) {
      completas.push({ linea: l, usos: de });
      continue;
    }
    const cantidadGuia = Number(l.cantidad);
    const precio = Number(l.neto_unitario_raw) || Number(l.neto_unitario) || 0;
    const nueva = { ...l, cantidad: resto, neto: Math.round(resto * precio), cantidad_guia: cantidadGuia };
    quedan.push(nueva);
    parciales.push({ linea: nueva, usos: de, cantidad_guia: cantidadGuia });
  }
  return { quedan, completas, parciales };
}

/* (2026-12-03) Bsale da por consumida la guía ENTERA en cuanto una factura
   enlaza alguna de sus líneas: con la 600 enlazando solo SOLV2004, la
   factura con FP00307 (detailId 2443, que nadie había usado) también
   respondió «Invalid quantity» (emisión #394, segundo intento). En el
   historial de la cuenta (350 guías facturadas enlazando líneas) ninguna se
   facturó en dos documentos. Lo que queda de una guía así va como glosa
   (glosaDe, probada en la factura 922): sin producto, así que no vuelve a
   tocar el stock que la guía ya sacó. Las copiadas tras una nota de crédito
   siguen copiadas (su stock lo devolvió la nota). */
export function glosaTrasFacturaPrevia<T extends { guia: string; enlazada?: boolean; glosa?: boolean }>(
  lineas: T[],
  facturasPorGuia: Map<string, string>,
): T[] {
  return (lineas || []).map((l) => {
    const facturas = facturasPorGuia.get(String(l.guia));
    if (!facturas || l.glosa || l.enlazada === false) return l;
    return { ...l, glosa: true, enlazada: false, guia_ya_facturada: facturas };
  });
}

/* Lo que se le manda a Bsale. Función pura: recibe el borrador ya validado y
   las tres decisiones del usuario (fecha, plazo, forma de pago). */
export function armarSolicitud(
  b: {
    tipo_documento_id: number;
    sucursal_id: number | null;
    cliente: { id: number };
    lineas: { detalle_id: number; cantidad: number; enlazada?: boolean; variante_id?: number | null; sku?: string; producto?: string; neto_unitario?: number; neto_unitario_raw?: number; nota?: string | null; nota_guia?: string | null; extra?: boolean; glosa?: boolean }[];
    referencias: Referencia[];
    totales: { total: number };
    despacha?: boolean;
  },
  o: { fecha_emision: string; dias_vencimiento: number; forma_pago_id: number; sales_id: string },
) {
  const emision = fechaAEpoch(o.fecha_emision);
  const solicitud: Record<string, any> = {
    documentTypeId: b.tipo_documento_id,
    emissionDate: emision,
    expirationDate: fechaAEpoch(sumarDias(o.fecha_emision, o.dias_vencimiento)),
    declareSii: 1,
    clientId: b.cliente.id,
    /* Línea enlazada a la guía (detailId: Bsale copia el precio) o libre:
       variante + cantidad + precio neto, cuando Bsale ya usó la línea en una
       factura anulada (2026-10-23) o cuando es un producto agregado
       (2026-10-24). O glosa, sin producto, cuando a una línea de la guía le
       cambiaron el precio o la guía no es de venta (2026-10-27, glosaDe y
       TRASLADOS_NO_VENTA). Qué pasa con el stock: ver decidirDespacho. */
    details: b.lineas.map((l) => ({
      ...(l.glosa
        ? { comment: glosaDe(l), quantity: l.cantidad, netUnitValue: l.neto_unitario_raw || l.neto_unitario || 0, taxId: `[${IVA_ID}]` }
        : l.enlazada === false
        ? {
            ...(l.variante_id ? { variantId: l.variante_id } : { code: l.sku }),
            quantity: l.cantidad,
            netUnitValue: l.neto_unitario_raw || l.neto_unitario || 0,
            taxId: `[${IVA_ID}]`,
          }
        : { detailId: l.detalle_id, quantity: l.cantidad }),
      // Observación de la línea (2026-10-24); ver comentarioDe.
      ...(comentarioDe(l) ? { comment: comentarioDe(l) } : {}),
    })),
    payments: [{ paymentTypeId: o.forma_pago_id, amount: b.totales.total, recordDate: emision }],
    references: b.referencias.map((r) => referenciaParaBsale(r, emision)),
    salesId: o.sales_id,
  };
  if (b.sucursal_id) solicitud.officeId = b.sucursal_id;
  // Sin `dispatch`, las líneas libres quedan reservadas como pendientes de despacho.
  if (b.despacha) solicitud.dispatch = 1;
  return solicitud;
}

@Injectable()
export class BsaleFacturacionService {
  private readonly logger = new Logger(BsaleFacturacionService.name);

  constructor(
    private supabase: SupabaseService,
    // (2026-10-08) Al registrar la factura queda el aviso que abre la ventana de correo. Opcionales para las pruebas.
    @Optional() private correos?: CorreosService,
    @Optional() private licitaciones?: LicitacionesService,
  ) {}

  // ── Configuración ───────────────────────────────────────────────────────

  private get token(): string {
    return (process.env.BSALE_ACCESS_TOKEN || '').trim();
  }

  private get base(): string {
    return (process.env.BSALE_URL || 'https://api.bsale.io').replace(/\/+$/, '');
  }

  // La emisión real está activa salvo que se apague con BSALE_EMISION=off
  // (interruptor de emergencia: deja solo la simulación).
  // ¿Hay token de Bsale? (para lecturas que no exigen rol, como los estados)
  get configurado(): boolean {
    return !!this.token;
  }

  get emisionActiva(): boolean {
    return (process.env.BSALE_EMISION || '').trim().toLowerCase() !== 'off';
  }

  // Roles que pueden emitir (BSALE_EMISION_ROLES, separados por coma).
  get rolesPermitidos(): string[] {
    const crudo = (process.env.BSALE_EMISION_ROLES || 'admin,contabilidad,jefe_ventas_especial').toLowerCase();
    return crudo.split(',').map((r) => r.trim()).filter(Boolean);
  }

  async rolDe(userId: string): Promise<string> {
    const { data } = await this.supabase.getClient().from('profiles').select('rol').eq('id', userId).maybeSingle();
    const rol = String((data as any)?.rol || '').trim().toLowerCase();
    return rol === 'administrador' ? 'admin' : rol;
  }

  async exigirRol(userId: string) {
    if (!(await this.puedeEmitir(userId))) {
      throw new ForbiddenException('Tu perfil no puede emitir facturas en Bsale.');
    }
  }

  /* (2026-10-15) Guía de despacho desde la cotización: la emite CUALQUIER
     usuario autenticado (pedido de Ariel: "todos pueden emitir guía de
     despacho desde la cotización"). Facturas, boletas, venta directa y
     registrar la orden siguen con exigirRol. Queda como método (y no como
     ausencia de chequeo) para poder acotarlo en un solo lugar más adelante. */
  async exigirRolGuia(_userId: string): Promise<void> {
    return;
  }

  /* (2026-10-14) Emite quien tiene un rol de la lista (BSALE_EMISION_ROLES) o
     quien tiene «Venta directa» o «Facturación» en su perfil de permisos
     (pedido de Ariel: Laura y Sandy con venta directa sin cambiarles el rol). */
  async puedeEmitir(userId: string): Promise<boolean> {
    const rol = await this.rolDe(userId);
    if (this.rolesPermitidos.includes(rol)) return true;
    try {
      const db = this.supabase.getClient();
      const { data: p } = await db.from('profiles').select('permission_profile_id').eq('id', userId).maybeSingle();
      const pid = (p as any)?.permission_profile_id;
      let permisosPerfil: string[] | undefined;
      if (pid) {
        const { data: perfil } = await db.from('permission_profiles').select('permisos').eq('id', pid).maybeSingle();
        permisosPerfil = Array.isArray((perfil as any)?.permisos) ? (perfil as any).permisos : undefined;
      }
      // (2026-10-23) Permisos efectivos, igual que /auth/profile: con perfil, los
      // del perfil; sin perfil, los del rol. Así «Venta directa» en los permisos
      // por defecto de ventas (pedido de Ariel: todos los vendedores) también
      // habilita emitir, no solo ver el módulo.
      const permisos = permisosEfectivos(rol, permisosPerfil);
      return permisos.includes('venta_directa') || permisos.includes('facturacion');
    } catch {
      return false;
    }
  }

  private async tablaLista(): Promise<boolean> {
    const { error } = await this.supabase.getClient().from('bsale_emisiones').select('id').limit(1);
    return !error;
  }

  async estado(userId: string) {
    const configurada = !!this.token;
    const tabla = await this.tablaLista();
    return {
      configurada,
      // La pantalla solo ofrece el botón a quien puede usarlo (rol o perfil de permisos).
      puede: configurada && (await this.puedeEmitir(userId)),
      // (2026-10-15) La guía de despacho desde la cotización: todos.
      puede_guia: configurada,
      modo: this.emisionActiva ? 'activa' : 'simulacion',
      // Sin la tabla de registro no se emite: no habría cómo evitar duplicados.
      registro_listo: tabla,
    };
  }

  // ── Llamadas a Bsale ────────────────────────────────────────────────────

  async apiGet(path: string, reintentos = 3): Promise<any> {
    for (let intento = 0; ; intento++) {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 30000);
      let res: Response;
      try {
        res = await fetch(`${this.base}/v1${path}`, {
          headers: { access_token: this.token, Accept: 'application/json' },
          signal: ctrl.signal,
        });
      } finally {
        clearTimeout(t);
      }
      if (res.ok) return res.json();
      if ((res.status === 429 || res.status >= 500) && intento < reintentos) {
        const retry = Number(res.headers.get('retry-after')) || 0;
        await new Promise((r) => setTimeout(r, Math.min(Math.max(retry * 1000, 1500 * 2 ** intento), 20000)));
        continue;
      }
      const cuerpo = (await res.text().catch(() => '')).slice(0, 300);
      throw new BadGatewayException(`Bsale respondió ${res.status}: ${cuerpo || res.statusText}`);
    }
  }

  async todos(recurso: string, extra = ''): Promise<any[]> {
    const out: any[] = [];
    for (let offset = 0; offset < 5000; offset += 50) {
      const r = await this.apiGet(`${recurso}?limit=50&offset=${offset}${extra}`);
      const items: any[] = r?.items || [];
      out.push(...items);
      if (!r?.next || items.length === 0) break;
    }
    return out;
  }

  /* ── Vendedor del documento en Bsale (2026-10-16) ─────────────────────────
     Sin `sellerId`, Bsale pone como vendedor al dueño del token (BENJAMIN
     ALARCON) en todo lo que emite el sistema, aunque la cotización sea de
     Eva o la emita Ruth. En factura, boleta, nota de débito y orden el
     vendedor es el de la cotización (sin cotización, quien emite); en la guía,
     quien la emite en la plataforma (pedido de Ariel: así sale cuando se emite
     desde Bsale web). Su usuario de Bsale se busca por correo (también el
     alterno) y, si no calza, por nombre (Camila y Jonathan tienen otro correo
     en Bsale). POST /documents.json documenta sellerId; /shippings.json no,
     pero acepta campos no documentados (references, salesId) y los procesa:
     se manda igual y `avisoVendedor` confirma después si Bsale lo tomó. Las
     notas de crédito (/returns.json) no lo llevan. Nunca lanza: sin vendedor,
     el documento sale igual con el de siempre y se avisa. */
  private cacheUsuariosBsale: { ts: number; items: any[] } | null = null;

  private async usuariosBsale(): Promise<any[]> {
    if (this.cacheUsuariosBsale && Date.now() - this.cacheUsuariosBsale.ts < 30 * 60 * 1000) return this.cacheUsuariosBsale.items;
    const items = await this.todos('/users.json');
    this.cacheUsuariosBsale = { ts: Date.now(), items };
    return items;
  }

  async vendedorBsale(licitacionId: number | null, emailEmisor: string): Promise<{ id: number | null; nombre: string | null; aviso: string | null }> {
    const db = this.supabase.getClient();
    let email = String(emailEmisor || '').trim().toLowerCase();
    let nombre = '';
    try {
      if (licitacionId) {
        const { data: lic } = await db.from('licitaciones').select('vendedor_correo, vendedor_nombre, creado_por').eq('id', licitacionId).maybeSingle();
        const correo = String((lic as any)?.vendedor_correo || (lic as any)?.creado_por || '').trim().toLowerCase();
        if (correo) {
          email = correo;
          nombre = String((lic as any)?.vendedor_nombre || '').trim();
        }
      }
      const correos = new Set([email].filter(Boolean));
      if (email) {
        let r: any = await db.from('profiles').select('email, nombre, email_alterno').ilike('email', email).limit(1);
        if (r.error) r = await db.from('profiles').select('email, nombre').ilike('email', email).limit(1); // email_alterno sin migrar
        else if (!(r.data || []).length) r = await db.from('profiles').select('email, nombre, email_alterno').ilike('email_alterno', email).limit(1);
        const p = (r.data || [])[0];
        if (p) {
          if (p.nombre) nombre = String(p.nombre).trim();
          for (const e of [p.email, p.email_alterno]) if (e) correos.add(String(e).trim().toLowerCase());
        }
      }
      const nombreDe = (u: any) => `${u?.firstName || ''} ${u?.lastName || ''}`.replace(/\s+/g, ' ').trim();
      const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
      const activos = (await this.usuariosBsale()).filter((u) => Number(u?.state) === 0);
      let u = activos.find((x) => correos.has(String(x?.email || '').trim().toLowerCase()));
      if (!u && nombre) {
        const mismos = activos.filter((x) => norm(nombreDe(x)) === norm(nombre));
        if (mismos.length === 1) u = mismos[0];
      }
      if (u) return { id: Number(u.id), nombre: nombreDe(u), aviso: null };
      return { id: null, nombre: null, aviso: `${nombre || email || 'El vendedor'} no tiene usuario activo en Bsale: el documento queda con el vendedor por defecto de Bsale (el dueño del token).` };
    } catch (e: any) {
      this.logger.warn(`Vendedor en Bsale para ${email || 'sin correo'}: ${e?.message || e}`);
      return { id: null, nombre: null, aviso: 'No se pudo consultar el vendedor en Bsale: el documento queda con el vendedor por defecto de Bsale.' };
    }
  }

  // Después de emitir: ¿quedó el vendedor pedido? null = sí (o no se pudo leer: no frena nada).
  async avisoVendedor(docId: number, numero: any, sellerId: number): Promise<string | null> {
    try {
      const r = await this.apiGet(`/documents/${Number(docId)}/sellers.json`);
      const items: any[] = r?.items || [];
      if (!items.length || items.some((s) => Number(s?.id) === Number(sellerId))) return null;
      const quien = items.map((s) => `${s?.firstName || ''} ${s?.lastName || ''}`.replace(/\s+/g, ' ').trim()).join(', ');
      return `El documento ${numero} quedó en Bsale con el vendedor ${quien}: Bsale no tomó el vendedor elegido.`;
    } catch {
      return null;
    }
  }

  // Deja el vendedor en la solicitud (sellerId) y en la vista previa.
  async ponerVendedor(solicitud: Record<string, any>, vista: any, licitacionId: number | null, emailEmisor: string) {
    const v = await this.vendedorBsale(licitacionId, emailEmisor);
    if (v.id) solicitud.sellerId = v.id;
    if (vista) {
      if (v.nombre) vista.vendedor = v.nombre;
      if (v.aviso) vista.notas = [...(vista.notas || []), v.aviso];
    }
    return v;
  }

  private cacheListas: { ts: number; tipoFactura: any; formas: any[]; dte: Map<number, number> } | null = null;

  /* Tipo de documento "factura electrónica", formas de pago activas y la tabla
     de códigos tributarios (una referencia trae el id interno de Bsale, no el
     código SII: p. ej. id 20 = 801 orden de compra, id 16 = 52 guía). */
  async listas() {
    if (this.cacheListas && Date.now() - this.cacheListas.ts < 10 * 60 * 1000) return this.cacheListas;
    const [tipos, formas, codigos] = await Promise.all([
      this.todos('/document_types.json', '&state=0'),
      this.todos('/payment_types.json', '&state=0'),
      this.todos('/dte_codes.json'),
    ]);
    const dte = new Map<number, number>(codigos.map((c) => [Number(c.id), Number(c.codeSii)] as [number, number]));
    const tipoFactura =
      tipos.find((t) => String(t.codeSii) === String(DTE_FACTURA) && Number(t.isElectronicDocument) === 1) || null;
    this.cacheListas = {
      ts: Date.now(),
      dte,
      tipoFactura,
      // Una nota de crédito no es una forma de pagar una factura nueva.
      formas: formas
        .filter((f) => !Number(f.isCreditNote))
        .map((f) => ({ id: Number(f.id), nombre: String(f.name || '').trim() }))
        .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')),
    };
    return this.cacheListas;
  }

  // Guía electrónica por número, con TODAS sus líneas (el expand trae 25).
  private async guiaEnBsale(numero: string) {
    const num = folioGuia(numero);
    if (!num) return null;
    const r = await this.apiGet(
      `/documents.json?codesii=${DTE_GUIA}&number=${num}&expand=[details,references,client,office]&limit=10`,
    );
    const candidatos: any[] = r?.items || [];
    const doc = candidatos.find((d) => Number(d?.state) !== 1) || candidatos[0];
    if (!doc) return null;
    let detalles: any[] = doc?.details?.items || [];
    if (Number(doc?.details?.count || 0) > detalles.length) {
      detalles = await this.todos(`/documents/${doc.id}/details.json`);
    }
    const { dte } = await this.listas();
    const referencias = ((doc?.references?.items || []) as any[]).map((r) => ({
      ...r,
      codigo_sii: dte.get(Number(r?.dte_code?.id)) || 0,
    }));
    // Tipo de traslado, del envío de la guía. Sin dato queda null y se enlaza como siempre.
    let traslado: { codigo: number; nombre: string } | null = null;
    try {
      const s = await this.apiGet(`/shippings.json?documentid=${doc.id}&expand=[shipping_type]&limit=5`);
      const t = ((s?.items || []) as any[])[0]?.shipping_type;
      if (Number(t?.codeSii)) traslado = { codigo: Number(t.codeSii), nombre: String(t?.name || '').trim() };
    } catch (e: any) {
      this.logger.warn(`No se pudo leer el tipo de traslado de la guía ${doc.number} en Bsale: ${String(e?.message || e).slice(0, 120)}`);
    }
    return { doc, detalles, referencias, traslado };
  }

  /* ¿Ya hay en Bsale una factura que referencie esta guía? La guía no lo dice;
     se buscan las facturas emitidas desde la fecha de la guía. */
  async facturasQueReferencian(numerosGuia: string[], desdeEpoch: number) {
    const hasta = Math.floor(Date.now() / 1000) + 86400;
    const facturas = await this.todos(
      '/documents.json',
      `&codesii=${DTE_FACTURA}&emissiondaterange=[${desdeEpoch},${hasta}]&expand=[references]`,
    );
    const { dte } = await this.listas();
    const buscadas = new Set(numerosGuia.map(soloDigitos));
    const halladas = new Map<string, { numero: string; fecha: string | null }>();
    /* (2026-10-16) Una factura anulada con nota de crédito sigue en Bsale con
       state 0 (solo cambia a 1 si se anula sin NC): hay que mirar las
       devoluciones. Caso real, guía 804: facturada tres veces a mano en Bsale
       (749, 867, 868) y las tres anuladas (NC 141, 165, 179); el sistema veía
       la 749 "vigente" y no dejaba facturarla. Las anuladas se devuelven
       aparte para avisar el historial sin bloquear. */
    const anuladas = new Map<string, Array<{ id: number; numero: string; fecha: string | null; notas: string[]; devoluciones: number[] }>>();
    const anuladasPorNc = await this.facturasAnuladasPorNc(facturas);
    for (const f of facturas) {
      if (Number(f?.state) === 1) continue;
      const nc = anuladasPorNc.get(Number(f?.id));
      for (const ref of f?.references?.items || []) {
        // Solo referencias a una GUÍA: el folio de una orden de compra puede
        // coincidir con el de una guía y no significa que esté facturada.
        if (dte.get(Number(ref?.dte_code?.id)) !== DTE_GUIA) continue;
        const n = soloDigitos(ref?.number);
        if (!buscadas.has(n)) continue;
        if (nc) {
          if (!anuladas.has(n)) anuladas.set(n, []);
          anuladas.get(n)!.push({ id: Number(f.id), numero: String(f.number), fecha: epochAFecha(f.emissionDate), notas: nc.notas, devoluciones: nc.devoluciones });
          continue;
        }
        if (!halladas.has(n)) halladas.set(n, { numero: String(f.number), fecha: epochAFecha(f.emissionDate) });
      }
    }
    return { halladas, anuladas, anuladasPorNc };
  }

  /* (2026-12-03) Facturas del cliente que usaron líneas de la guía, lleven o
     no la referencia a la guía (ver descontarFacturado). Se miran solo las del
     mismo cliente desde la fecha de la guía: una factura hecha desde la guía
     es siempre del cliente de la guía. Nunca lanza: sin dato se sigue como
     antes y, si la línea estaba usada, Bsale la rechaza al emitir. */
  private async usosDeLineas(clienteId: number, desdeEpoch: number, detallesGuia: Set<number>): Promise<UsoLinea[]> {
    const out: UsoLinea[] = [];
    if (!clienteId || !detallesGuia.size) return out;
    try {
      const hasta = Math.floor(Date.now() / 1000) + 86400;
      const facturas = await this.todos(
        '/documents.json',
        `&codesii=${DTE_FACTURA}&clientid=${clienteId}&emissiondaterange=[${desdeEpoch},${hasta}]&expand=[details]`,
      );
      for (const f of facturas) {
        if (Number(f?.state) === 1) continue; // anulada sin nota de crédito
        let detalles: any[] = f?.details?.items || [];
        // El expand trae hasta 25 líneas.
        if (Number(f?.details?.count || 0) > detalles.length) detalles = await this.todos(`/documents/${f.id}/details.json`);
        for (const d of detalles) {
          const rel = Number(d?.relatedDetailId) || 0;
          if (!rel || !detallesGuia.has(rel)) continue;
          out.push({ detalle_id: rel, cantidad: Number(d?.quantity) || 0, factura_id: Number(f.id), numero: String(f.number), fecha: epochAFecha(f.emissionDate) });
        }
      }
    } catch (e: any) {
      this.logger.warn(`No se pudieron leer las facturas del cliente ${clienteId} en Bsale: ${String(e?.message || e).slice(0, 120)}`);
      return [];
    }
    return out;
  }

  /* (2026-10-23) Qué líneas de la guía ya usó en Bsale una factura (anulada) y
     cuántas unidades devolvió al stock la nota de crédito que la anuló. El
     detalle de una factura hecha desde la guía apunta a la línea de la guía en
     `relatedDetailId`; el detalle de la devolución apunta al de la factura en
     `documentDetailId` y trae lo repuesto en `quantityDevStock`. */
  private async lineasConsumidas(detallesGuia: Set<number>, facturas: Array<{ id: number; numero: string; devoluciones: number[] }>) {
    const out = new Map<number, { factura: string; repuesto: number }>();
    for (const f of facturas) {
      let detalles: any[] = [];
      try {
        detalles = await this.todos(`/documents/${f.id}/details.json`);
      } catch (e: any) {
        this.logger.warn(`No se pudieron leer las líneas de la factura ${f.numero} en Bsale: ${String(e?.message || e).slice(0, 120)}`);
        continue;
      }
      const lineaDeGuia = new Map<number, number>(); // detalle de la factura → línea de la guía
      for (const d of detalles) {
        const rel = Number(d?.relatedDetailId) || 0;
        if (rel && detallesGuia.has(rel)) lineaDeGuia.set(Number(d.id), rel);
      }
      if (!lineaDeGuia.size) continue;
      const repuesto = new Map<number, number>();
      for (const rid of f.devoluciones || []) {
        const dets: any[] = await this.todos(`/returns/${rid}/details.json`).catch(() => [] as any[]);
        for (const d of dets) {
          const rel = lineaDeGuia.get(Number(d?.documentDetailId));
          if (rel) repuesto.set(rel, (repuesto.get(rel) || 0) + (Number(d?.quantityDevStock) || 0));
        }
      }
      for (const rel of lineaDeGuia.values()) {
        const previo = out.get(rel);
        out.set(rel, { factura: previo ? `${previo.factura} y ${f.numero}` : f.numero, repuesto: (previo?.repuesto || 0) + (repuesto.get(rel) || 0) });
      }
    }
    return out;
  }

  /* Stock de una variante en Bsale (en la sucursal de la guía, si hay una) y
     si el producto admite quedar en negativo. Nunca lanza: sin dato, null. */
  private async stockVariante(varianteId: number, oficinaId: number | null): Promise<StockBsale | null> {
    try {
      const [v, s] = await Promise.all([
        this.apiGet(`/variants/${varianteId}.json`),
        this.apiGet(`/stocks.json?variantid=${varianteId}${oficinaId ? `&officeid=${oficinaId}` : ''}&limit=50`),
      ]);
      const items: any[] = s?.items || [];
      const suma = (f: (x: any) => unknown) => items.reduce((a, x) => a + (Number(f(x)) || 0), 0);
      return {
        fisico: suma((x) => x?.quantity),
        disponible: suma((x) => x?.quantityAvailable ?? x?.quantity),
        reservado: suma((x) => x?.quantityReserved),
        // allowNegativeStock no cuenta: Bsale igual exige stock al despachar (revisarStock).
        ilimitado: Number(v?.unlimitedStock) === 1,
      };
    } catch (e: any) {
      this.logger.warn(`No se pudo leer el stock de la variante ${varianteId} en Bsale: ${String(e?.message || e).slice(0, 120)}`);
      return null;
    }
  }

  /* (2026-10-16) Lo mismo con lo registrado en el SISTEMA: una factura cuyas
     notas de crédito (hijas por deriva_de_id, en BRUTO) suman al menos su total
     (neto × 1,19) está anulada y no cuenta como factura de la guía. Sin monto
     en la factura no se puede saber: se sigue contando (bloquea). */
  private facturasAnuladasEnSistema(docs: any[]): Map<number, { notas: string[] }> {
    const out = new Map<number, { notas: string[] }>();
    const ncPorFactura = new Map<number, { total: number; notas: string[] }>();
    for (const d of docs) {
      if (d?.tipo !== 'nota_credito' || !d?.deriva_de_id) continue;
      const e = ncPorFactura.get(Number(d.deriva_de_id)) || { total: 0, notas: [] };
      e.total += Number(d.monto) || 0;
      e.notas.push(String(d.numero || 's/n'));
      ncPorFactura.set(Number(d.deriva_de_id), e);
    }
    for (const f of docs) {
      if (f?.tipo !== 'factura' && f?.tipo !== 'factura_boleta') continue;
      const neto = Number(f?.monto) || 0;
      const e = ncPorFactura.get(Number(f.id));
      if (neto > 0 && e && e.total >= Math.round(neto * 1.19) - 2) out.set(Number(f.id), { notas: e.notas });
    }
    return out;
  }

  /* Facturas anuladas por completo con nota(s) de crédito: las devoluciones de
     Bsale cuyo documento de referencia es la factura suman al menos su total. */
  private async facturasAnuladasPorNc(facturas: any[]): Promise<Map<number, { notas: string[]; monto: number; devoluciones: number[] }>> {
    const out = new Map<number, { notas: string[]; monto: number; devoluciones: number[] }>();
    if (!facturas.length) return out;
    let devoluciones: any[] = [];
    try {
      devoluciones = await this.todos('/returns.json', '&expand=[reference_document,credit_note]');
    } catch (e: any) {
      // Sin las devoluciones se sigue con el criterio de siempre (bloquear): mejor un bloqueo de más que una factura duplicada.
      this.logger.warn(`No se pudieron leer las devoluciones de Bsale: ${String(e?.message || e).slice(0, 120)}`);
      return out;
    }
    const porFactura = new Map<number, { notas: string[]; monto: number; devoluciones: number[] }>();
    for (const r of devoluciones) {
      const id = Number(r?.reference_document?.id);
      if (!Number.isFinite(id)) continue;
      const e = porFactura.get(id) || { notas: [], monto: 0, devoluciones: [] };
      e.monto += Number(r?.amount ?? r?.credit_note?.totalAmount ?? 0) || 0;
      if (r?.credit_note?.number != null) e.notas.push(String(r.credit_note.number));
      if (Number(r?.id)) e.devoluciones.push(Number(r.id));
      porFactura.set(id, e);
    }
    for (const f of facturas) {
      const e = porFactura.get(Number(f?.id));
      if (e && e.monto >= (Number(f?.totalAmount) || 0) - 1) out.set(Number(f.id), e);
    }
    return out;
  }

  // ── Listas del módulo Facturación ───────────────────────────────────────

  /* Guías de despacho que todavía no tienen factura, de cotizaciones
     adjudicadas. Sale solo de la base (no consulta Bsale): la revisión contra
     Bsale se hace al abrir el borrador de cada una. */
  async pendientes(userId: string) {
    await this.exigirRol(userId);
    const db = this.supabase.getClient();
    const docs: any[] = [];
    for (let desde = 0; ; desde += 1000) {
      const { data, error } = await db
        .from('licitacion_documentos')
        .select('id, licitacion_id, tipo, numero, monto, fecha_oc, deriva_de_id, guias_ids, created_at')
        .in('tipo', ['orden_compra', 'guia_despacho', 'factura', 'factura_boleta', 'nota_credito'])
        .order('id', { ascending: true })
        .range(desde, desde + 999);
      if (error) throw new BadRequestException(error.message);
      docs.push(...(data || []));
      if (!data || data.length < 1000) break;
    }
    // (2026-10-16) Una factura anulada con nota de crédito deja la guía otra vez por facturar.
    const anuladasSistema = this.facturasAnuladasEnSistema(docs);
    const facturadas = new Set<number>();
    for (const f of docs) {
      if (f.tipo !== 'factura' && f.tipo !== 'factura_boleta') continue;
      if (anuladasSistema.has(Number(f.id))) continue;
      if (f.deriva_de_id) facturadas.add(Number(f.deriva_de_id));
      if (Array.isArray(f.guias_ids)) for (const g of f.guias_ids) facturadas.add(Number(g));
    }
    const ocPorId = new Map<number, any>(docs.filter((d) => d.tipo === 'orden_compra').map((d) => [d.id, d] as [number, any]));
    const sinFactura = docs.filter((d) => d.tipo === 'guia_despacho' && !facturadas.has(d.id));

    const licIds = [...new Set(sinFactura.map((g) => Number(g.licitacion_id)))];
    const lics = new Map<number, any>();
    for (let i = 0; i < licIds.length; i += 200) {
      const { data, error } = await db
        .from('licitaciones')
        .select('id, id_licitacion, nombre_entidad, rut_entidad, condicion_venta, estado')
        .in('id', licIds.slice(i, i + 200));
      if (error) throw new BadRequestException(error.message);
      for (const l of data || []) lics.set(Number((l as any).id), l);
    }

    const hoy = fechaAEpoch(hoyEnChile());
    const filas = sinFactura
      .map((g) => {
        const lic = lics.get(Number(g.licitacion_id));
        if (!lic || lic.estado !== 'Adjudicada') return null;
        const fecha = String(g.fecha_oc || g.created_at || '').slice(0, 10) || null;
        const oc = ocPorId.get(Number(g.deriva_de_id));
        return {
          guia_id: g.id,
          guia_numero: String(g.numero || '').trim() || null,
          guia_fecha: fecha,
          dias: fecha && Number.isFinite(fechaAEpoch(fecha)) ? Math.max(0, Math.round((hoy - fechaAEpoch(fecha)) / 86400)) : null,
          licitacion_id: lic.id,
          codigo: lic.id_licitacion || null,
          cliente: lic.nombre_entidad || '',
          rut: lic.rut_entidad || '',
          oc_numero: oc?.numero ? String(oc.numero) : null,
          oc_neto: Number(oc?.monto) || null,
          guia_neto: Number(g.monto) || null,
          guia_folio: folioGuia(g.numero) || null,
          // Sin un folio reconocible no se puede buscar la guía en Bsale.
          emitible: !!folioGuia(g.numero),
        };
      })
      .filter(Boolean) as any[];
    // Las más antiguas primero: son las que urge facturar.
    filas.sort((a, b) => String(a.guia_fecha || '9999').localeCompare(String(b.guia_fecha || '9999')) || a.guia_id - b.guia_id);
    return { filas };
  }

  /* (2026-11-19) Comentario interno de cada documento (solo plataforma, no va
     a Bsale), por id de documento. En consulta aparte y tolerante: si la
     migración 20261119_documentos_comentario no está aplicada, las listas
     siguen funcionando, sin comentarios. */
  private async comentariosDe(ids: number[]): Promise<Map<number, ComentarioDocumento>> {
    const out = new Map<number, ComentarioDocumento>();
    const unicos = [...new Set(ids.filter((id) => id > 0))];
    const db = this.supabase.getClient();
    for (let i = 0; i < unicos.length; i += 300) {
      const { data, error } = await db
        .from('licitacion_documentos')
        .select('id, comentario, comentario_at, comentario_por')
        .in('id', unicos.slice(i, i + 300))
        .not('comentario', 'is', null);
      if (error) return out;
      for (const d of (data || []) as any[]) {
        out.set(Number(d.id), { comentario: d.comentario || null, comentario_at: d.comentario_at || null, comentario_por: d.comentario_por || null });
      }
    }
    return out;
  }

  /* Historial de lo emitido (y de los intentos que no resultaron) desde el
     sistema. Si la migración no está aplicada, devuelve la lista vacía. */
  async emitidas(userId: string, limite = 300) {
    await this.exigirRol(userId);
    const db = this.supabase.getClient();
    const tope = Math.min(Math.max(Number(limite) || 300, 1), 1000);
    let r: any = await db
      .from('bsale_emisiones')
      .select('id, clave, tipo, origen_doc_id, estado, numero, neto, total, fecha_emision, url_pdf, bsale_id, licitacion_id, documento_id, guias_doc_ids, usuario, error, created_at, updated_at')
      .order('id', { ascending: false })
      .limit(tope);
    if (r.error && /tipo|origen_doc_id/.test(String(r.error.message)) && /column|schema cache/i.test(String(r.error.message))) {
      r = await db
        .from('bsale_emisiones')
        .select('id, estado, numero, neto, total, fecha_emision, url_pdf, licitacion_id, guias_doc_ids, usuario, error, created_at, updated_at')
        .order('id', { ascending: false })
        .limit(tope);
    }
    if (r.error) return { registro_listo: false, filas: [] };
    const emisiones: any[] = r.data || [];

    /* Emisiones sin cotización pero con su documento registrado (las ventas
       directas anteriores al 2026-10-07 quedaron así): la cotización sale del
       documento, para que aparezcan asociadas en «Venta directa». */
    const sinLic = emisiones.filter((e) => !e.licitacion_id && e.documento_id).map((e) => Number(e.documento_id));
    if (sinLic.length) {
      const { data: ds } = await db.from('licitacion_documentos').select('id, licitacion_id').in('id', sinLic);
      const licDe = new Map((ds || []).map((d: any) => [Number(d.id), Number(d.licitacion_id) || null]));
      for (const e of emisiones) if (!e.licitacion_id && e.documento_id) e.licitacion_id = licDe.get(Number(e.documento_id)) || null;
    }

    // Notas de crédito hechas desde el sistema: la clave es AMS-NC-<id en Bsale
    // del documento>. Desde 2026-10-07 hay NC parciales: el documento queda
    // «anulado» solo si sus NC suman el total; si no, «NC parcial». (Una NC sin
    // total registrado es de antes de las parciales: anulaba completo.)
    const ncPor = new Map<number, { total: number; numeros: string[]; sinTotal: boolean }>();
    for (const e of emisiones) {
      const m = String(e.clave || '').match(/^AMS-NC-(\d+)$/);
      if (e.tipo !== 'nota_credito' || e.estado !== 'emitida' || !m) continue;
      const x = ncPor.get(Number(m[1])) || { total: 0, numeros: [], sinTotal: false };
      x.total += Number(e.total) || 0;
      if (!(Number(e.total) > 0)) x.sinTotal = true;
      if (e.numero) x.numeros.push(String(e.numero));
      ncPor.set(Number(m[1]), x);
    }
    const ncDe = (e: any) => {
      const nc = e.bsale_id ? ncPor.get(Number(e.bsale_id)) : null;
      if (!nc) return { anulada_por: null, nc_parcial: null };
      const completa = nc.sinTotal || !(Number(e.total) > 0) || nc.total >= Number(e.total) - 2;
      return completa
        ? { anulada_por: nc.numeros.join(', ') || 'NC', nc_parcial: null }
        : { anulada_por: null, nc_parcial: { total: nc.total, numeros: nc.numeros } };
    };

    const licIds = [...new Set(emisiones.map((e) => Number(e.licitacion_id)).filter((id) => id > 0))];
    const guiaIds = [...new Set(emisiones.flatMap((e) => (e.guias_doc_ids || []).map(Number)))];
    const lics = new Map<number, any>();
    const guias = new Map<number, string>();
    if (licIds.length) {
      const { data: l } = await db.from('licitaciones').select('id, id_licitacion, nombre_entidad').in('id', licIds);
      for (const x of l || []) lics.set(Number((x as any).id), x);
    }
    if (guiaIds.length) {
      const { data: g } = await db.from('licitacion_documentos').select('id, numero').in('id', guiaIds);
      for (const x of g || []) guias.set(Number((x as any).id), String((x as any).numero || ''));
    }
    const comentarios = await this.comentariosDe(emisiones.map((e) => Number(e.documento_id)));
    return {
      registro_listo: true,
      filas: emisiones.map((e) => ({
        id: e.id,
        ...(comentarios.get(Number(e.documento_id)) || SIN_COMENTARIO),
        tipo: e.tipo || 'factura',
        // Venta directa (boleta o factura que crea su propia cotización).
        venta_directa: String(e.clave || '').startsWith('AMS-V-'),
        bsale_id: Number(e.bsale_id) || null,
        ...ncDe(e),
        documento_id: e.documento_id || null,
        origen_doc_id: e.origen_doc_id || null,
        estado: e.estado,
        numero: e.numero || null,
        neto: Number(e.neto) || null,
        total: Number(e.total) || null,
        fecha: e.fecha_emision || String(e.updated_at || e.created_at || '').slice(0, 10) || null,
        url_pdf: e.url_pdf || null,
        licitacion_id: e.licitacion_id,
        codigo: lics.get(Number(e.licitacion_id))?.id_licitacion || null,
        cliente: lics.get(Number(e.licitacion_id))?.nombre_entidad || '',
        guias: (e.guias_doc_ids || []).map((id: any) => guias.get(Number(id)) || '').filter(Boolean),
        guia_ids: (e.guias_doc_ids || []).map(Number),
        usuario: e.usuario || null,
        error: e.estado === 'emitida' ? null : e.error || null,
      })),
    };
  }

  /* ── Módulo Venta directa (2026-10-07) ─────────────────────────────────
     Pedido de Ariel: "crear el módulo comercial de Venta directa. Acá se debe
     visualizar el listado de venta directa y creación de documentos
     correspondientes". TODAS las ventas directas (clave AMS-V-…, no solo las
     últimas 300 emisiones de Facturación), cada una con su cotización, si está
     pagada, y lo que tiene registrado: notas de crédito y débito (en BRUTO),
     guías y comprobantes de pago. Las NC hechas a mano en Bsale las suma el
     front con el estado en Bsale. */
  async ventasDirectas(userId: string) {
    await this.exigirRol(userId);
    const db = this.supabase.getClient();
    // (2026-10-09) Cada vendedor ve solo sus ventas; administración ve todas.
    const { data: perfil } = await db.from('profiles').select('rol, email').eq('id', userId).maybeSingle();
    const rol = String((perfil as any)?.rol || '').trim().toLowerCase();
    const soloMias = !(rol === 'admin' || rol === 'administrador');
    const miEmail = String((perfil as any)?.email || '').trim().toLowerCase();
    const ventas: any[] = [];
    for (let desde = 0; desde < 20000; desde += 1000) {
      const r: any = await db
        .from('bsale_emisiones')
        .select('id, clave, tipo, estado, numero, neto, total, fecha_emision, url_pdf, bsale_id, licitacion_id, documento_id, usuario, error, created_at, updated_at')
        .like('clave', 'AMS-V-%')
        .order('id', { ascending: false })
        .range(desde, desde + 999);
      if (r.error) return { registro_listo: false, solo_mias: soloMias, filas: [] };
      ventas.push(...(r.data || []));
      if (!r.data || r.data.length < 1000) break;
    }
    // (2026-10-09) La guía que la venta directa emite después de la boleta/factura
    // (clave …-G, tipo guia) no es otra venta: salía listada como una boleta
    // más. Queda solo como guía de su venta (`guias`).
    let lista = ventas.filter((e) => e.tipo === 'boleta' || e.tipo === 'factura');
    if (soloMias) lista = lista.filter((e) => String(e.usuario || '').trim().toLowerCase() === miEmail);
    ventas.length = 0;
    ventas.push(...lista);

    // Documentos y cotizaciones de esas ventas (de a 300 ids por consulta).
    const porLotes = async (ids: number[], fn: (lote: number[]) => Promise<any[]>) => {
      const out: any[] = [];
      for (let i = 0; i < ids.length; i += 300) out.push(...(await fn(ids.slice(i, i + 300))));
      return out;
    };
    const sinLic = [...new Set(ventas.filter((e) => !e.licitacion_id && e.documento_id).map((e) => Number(e.documento_id)))];
    if (sinLic.length) {
      const ds = await porLotes(sinLic, async (l) => (await db.from('licitacion_documentos').select('id, licitacion_id').in('id', l)).data || []);
      const licDe = new Map(ds.map((d: any) => [Number(d.id), Number(d.licitacion_id) || null]));
      for (const e of ventas) if (!e.licitacion_id && e.documento_id) e.licitacion_id = licDe.get(Number(e.documento_id)) || null;
    }
    const licIds = [...new Set(ventas.map((e) => Number(e.licitacion_id)).filter((id) => id > 0))];
    const lics = new Map<number, any>();
    for (const l of await porLotes(licIds, async (lote) => (await db.from('licitaciones').select('id, id_licitacion, nombre_entidad, rut_entidad, condicion_venta').in('id', lote)).data || [])) {
      lics.set(Number(l.id), l);
    }
    const docs = await porLotes(licIds, async (lote) =>
      (await db.from('licitacion_documentos').select('id, licitacion_id, tipo, numero, monto, pagada, fecha_pago, forma_pago, deriva_de_id, fecha_oc, created_at, descripcion').in('licitacion_id', lote)).data || []);
    const docsDe = new Map<number, any[]>();
    for (const d of docs) {
      const k = Number(d.licitacion_id);
      if (!docsDe.has(k)) docsDe.set(k, []);
      (docsDe.get(k) as any[]).push(d);
    }

    const sumar = (lista: any[]) => (lista.length ? { total: lista.reduce((a, d) => a + (Number(d.monto) || 0), 0), numeros: lista.map((d) => String(d.numero || '')).filter(Boolean) } : null);
    // El documento de cada venta (el mismo criterio que usa la fila, más abajo).
    const docDe = (e: any) => {
      const dl = docsDe.get(Number(e.licitacion_id)) || [];
      return dl.find((d) => Number(d.id) === Number(e.documento_id))
        || dl.find((d) => d.tipo === 'factura_boleta' && String(d.numero) === String(e.numero)) || null;
    };
    const comentarios = await this.comentariosDe(ventas.map((e) => Number(docDe(e)?.id ?? e.documento_id)));
    return {
      registro_listo: true,
      solo_mias: soloMias,
      filas: ventas.map((e) => {
        const lic = lics.get(Number(e.licitacion_id)) || null;
        const dl = docsDe.get(Number(e.licitacion_id)) || [];
        const doc = docDe(e);
        const hijos = (tipo: string) => (doc ? dl.filter((d) => d.tipo === tipo && Number(d.deriva_de_id) === Number(doc.id)) : []);
        // Las NC que solo corrigen texto no acreditan nada: Bsale las informa aparte (nc_texto).
        const nc = sumar(hijos('nota_credito').filter((d) => !/^Corrige texto/.test(String(d.descripcion || ''))));
        const total = Number(e.total) || null;
        return {
          id: e.id,
          tipo: e.tipo === 'factura' ? 'factura' : 'boleta',
          estado: e.estado,
          error: e.estado === 'emitida' ? null : e.error || null,
          numero: e.numero || null,
          fecha: e.fecha_emision || String(e.updated_at || e.created_at || '').slice(0, 10) || null,
          neto: Number(e.neto) || null,
          total,
          url_pdf: e.url_pdf || null,
          bsale_id: Number(e.bsale_id) || null,
          documento_id: doc ? Number(doc.id) : Number(e.documento_id) || null,
          ...(comentarios.get(Number(doc?.id ?? e.documento_id)) || SIN_COMENTARIO),
          licitacion_id: Number(e.licitacion_id) || null,
          codigo: lic?.id_licitacion || null,
          cliente: lic?.nombre_entidad || '',
          rut: lic?.rut_entidad || null,
          credito: /cr[eé]dito/i.test(String(lic?.condicion_venta || '')),
          condicion: lic?.condicion_venta || null,
          pagada: !!doc?.pagada,
          fecha_pago: doc?.fecha_pago || null,
          forma_pago: doc?.forma_pago || null,
          nc,
          nd: sumar(hijos('nota_debito')),
          anulada: !!nc && !!total && nc.total >= total - 2,
          guias: dl.filter((d) => d.tipo === 'guia_despacho').map((d) => ({ id: Number(d.id), numero: String(d.numero || '') })),
          comprobantes: hijos('comprobante_pago').map((d) => ({ numero: String(d.numero || ''), monto: Number(d.monto) || null, forma_pago: d.forma_pago || null })),
          usuario: e.usuario || null,
        };
      }),
    };
  }

  // ── Borrador ────────────────────────────────────────────────────────────

  async preparar(userId: string, licitacionId: number, guiaDocIdsIn: number[]) {
    await this.exigirRol(userId);
    if (!this.token) throw new BadRequestException('La integración con Bsale no está configurada (falta el token).');
    const { _recuperar, ...borrador } = await this.armarBorrador(licitacionId, guiaDocIdsIn);
    return borrador;
  }

  private async armarBorrador(licitacionId: number, guiaDocIdsIn: number[]) {
    const licId = Number(licitacionId);
    const guiaDocIds = [...new Set((guiaDocIdsIn || []).map(Number).filter((n) => Number.isFinite(n) && n > 0))].sort(
      (a, b) => a - b,
    );
    if (!licId) throw new BadRequestException('Falta la cotización.');
    if (!guiaDocIds.length) throw new BadRequestException('Selecciona al menos una guía de despacho.');

    const db = this.supabase.getClient();
    const { data: lic, error: errLic } = await db
      .from('licitaciones')
      .select('id, id_licitacion, nombre_entidad, rut_entidad, condicion_venta, estado')
      .eq('id', licId)
      .maybeSingle();
    if (errLic || !lic) throw new BadRequestException('No se encontró la cotización.');
    const folioCot = folioCotizacion(lic); // para leer la OC de las referencias de la guía

    const { data: docsData, error: errDocs } = await db
      .from('licitacion_documentos')
      .select('id, tipo, numero, monto, fecha_oc, fecha_factura, deriva_de_id, guias_ids, bsale_id, created_at')
      .eq('licitacion_id', licId)
      .in('tipo', ['orden_compra', 'guia_despacho', 'factura', 'factura_boleta', 'nota_credito']);
    if (errDocs) throw new BadRequestException(errDocs.message);
    const docs: any[] = docsData || [];
    const ocs = docs.filter((d) => d.tipo === 'orden_compra');
    const guiasSistema = docs.filter((d) => d.tipo === 'guia_despacho');
    // (2026-10-16) Una factura anulada con nota de crédito en el sistema no cuenta: la guía se puede volver a facturar.
    const anuladasSistema = this.facturasAnuladasEnSistema(docs);
    const todasFacturas = docs.filter((d) => d.tipo === 'factura' || d.tipo === 'factura_boleta');
    const facturas = todasFacturas.filter((f) => !anuladasSistema.has(Number(f.id)));
    const esDeGuia = (f: any, g: any) => f.deriva_de_id === g.id || (Array.isArray(f.guias_ids) && f.guias_ids.map(Number).includes(g.id));
    const facturaDe = (g: any) => facturas.find((f) => esDeGuia(f, g));
    const anuladasDe = (g: any) => todasFacturas.filter((f) => anuladasSistema.has(Number(f.id)) && esDeGuia(f, g));

    const problemas: Problema[] = [];
    const avisos: Problema[] = [];
    const elegidas: any[] = [];
    for (const id of guiaDocIds) {
      const g = guiasSistema.find((d) => d.id === id);
      if (!g) throw new BadRequestException('Una de las guías no pertenece a esta cotización.');
      elegidas.push(g);
      const f = facturaDe(g);
      if (f) problemas.push({ codigo: 'ya_facturada_sistema', mensaje: `La guía ${g.numero || 's/n'} ya tiene la factura ${f.numero || 's/n'} registrada en el sistema.` });
      const previas = anuladasDe(g);
      if (previas.length) {
        avisos.push({
          codigo: 'facturas_anuladas_sistema',
          mensaje: `La guía ${g.numero || 's/n'} ya tuvo en el sistema ${previas.length === 1 ? 'una factura anulada' : `${previas.length} facturas anuladas`} con nota de crédito: ${previas.map((p) => `factura ${p.numero || 's/n'} → NC ${anuladasSistema.get(Number(p.id))!.notas.join(', ')}`).join('; ')}. Se puede emitir de nuevo.`,
        });
      }
      if (!folioGuia(g.numero)) problemas.push({ codigo: 'guia_sin_numero', mensaje: `La guía «${g.numero || 'sin número'}» no tiene un número de guía reconocible: no se puede buscar en Bsale. Corrige el número en Trazabilidad.` });
    }

    // Las guías en Bsale
    const { tipoFactura, formas } = await this.listas();
    if (!tipoFactura) problemas.push({ codigo: 'sin_tipo_factura', mensaje: 'La cuenta de Bsale no tiene activa la factura electrónica.' });

    const guias: any[] = [];
    const lineas: any[] = [];
    const referencias: Referencia[] = [];
    const clientes = new Map<number, any>();
    const sucursales = new Set<number>();
    // Guías que el sistema emitió DESDE esta cotización: su id en Bsale es el que quedó registrado.
    let todasEmitidasAqui = elegidas.length > 0;
    const ocsSistema: string[] = []; // OC del sistema que no coinciden con la de la guía
    let primeraEmision = Infinity;
    for (const g of elegidas) {
      if (!folioGuia(g.numero)) continue;
      const enBsale = await this.guiaEnBsale(g.numero);
      if (!enBsale) {
        problemas.push({ codigo: 'guia_no_esta', mensaje: `Bsale no tiene una guía de despacho electrónica con el N° ${folioGuia(g.numero)}. Solo se puede facturar desde una guía emitida en Bsale.` });
        continue;
      }
      const { doc, detalles } = enBsale;
      if (!(Number(g.bsale_id) > 0 && Number(g.bsale_id) === Number(doc.id))) todasEmitidasAqui = false;
      if (Number(doc.state) === 1) {
        problemas.push({ codigo: 'guia_anulada', mensaje: `La guía ${doc.number} está anulada en Bsale.` });
      }
      if (doc.client?.id) clientes.set(Number(doc.client.id), doc.client);
      else problemas.push({ codigo: 'guia_sin_cliente', mensaje: `La guía ${doc.number} no tiene cliente en Bsale.` });
      if (doc.office?.id) sucursales.add(Number(doc.office.id));
      const emision = Number(doc.emissionDate) || 0;
      if (emision) primeraEmision = Math.min(primeraEmision, emision);

      /* (2026-10-27) Guía de un traslado que no es venta (la 918, «Otros
         traslados no venta», reponía un producto mal enviado en la 874): Bsale
         no deja enlazar sus líneas (TRASLADOS_NO_VENTA). Van como glosa
         (glosaDe): sin producto, así que no tocan el stock que la guía sacó. */
      const t = enBsale.traslado;
      const noVenta = t && TRASLADOS_NO_VENTA.has(t.codigo) ? t.nombre || `traslado tipo ${t.codigo}` : null;

      const lineasGuia = detalles.map((d: any) => ({
        detalle_id: Number(d.id),
        variante_id: Number(d?.variant?.id) || null,
        guia: String(doc.number),
        sku: String(d?.variant?.code || '').trim(),
        producto: [d?.product?.name, d?.variant?.description].map((x) => String(x || '').trim()).filter(Boolean).join(' · '),
        nota: String(d?.note || '').trim(),
        // La nota tal como está en la guía; `nota` es la que irá en la factura (editable).
        nota_guia: String(d?.note || '').trim(),
        extra: false,
        cantidad: Number(d.quantity || 0),
        neto_unitario: Number(d.netUnitValue || 0),
        // Precio sin redondear: una línea copiada debe dar el mismo neto que en la guía.
        neto_unitario_raw: Number(d.netUnitValueRaw ?? d.netUnitValue) || 0,
        neto: Number(d.netAmount ?? Number(d.quantity || 0) * Number(d.netUnitValue || 0)) || 0,
        // (2026-10-23) false cuando Bsale ya usó la línea en una factura anulada: va copiada, no enlazada.
        // (2026-10-27) Tampoco se enlaza la de una guía que no es venta: va como glosa.
        enlazada: !noVenta,
        glosa: !!noVenta,
        traslado_no_venta: noVenta,
        consumida_por: null as string | null,
        repuesto: null as number | null,
        stock_bsale: null as number | null,
        stock_fisico: null as number | null,
      }));
      if (!lineasGuia.length) problemas.push({ codigo: 'guia_sin_lineas', mensaje: `La guía ${doc.number} no tiene productos en Bsale.` });
      if (lineasGuia.some((l) => !(l.cantidad > 0) || !l.detalle_id)) {
        problemas.push({ codigo: 'linea_invalida', mensaje: `La guía ${doc.number} tiene una línea sin cantidad.` });
      }
      if (noVenta && lineasGuia.length) {
        const una = lineasGuia.length === 1;
        avisos.push({
          codigo: 'guia_no_venta',
          mensaje: `La guía ${doc.number} se emitió en Bsale como «${noVenta}»: no es de venta, y Bsale no deja facturar sus líneas enlazadas (responde «Invalid quantity»). ${una ? 'Su línea va' : `Sus ${lineasGuia.length} líneas van`} como glosa: texto con SKU y nombre, con cantidad y precio, sin producto de Bsale. No mueve stock (la guía ya lo sacó) y la factura igual referencia la guía.`,
        });
      }
      lineas.push(...lineasGuia);

      guias.push({
        doc_id: g.id,
        // Lo digitado en el sistema puede traer una nota ("767 - NO FACTURAR
        // HASTA…"): se muestra tal cual junto al folio.
        nota: String(g.numero || '').trim() !== String(doc.number) ? String(g.numero || '').trim() : null,
        numero: String(doc.number),
        fecha: epochAFecha(doc.emissionDate),
        neto: Number(doc.netAmount || 0),
        total: Number(doc.totalAmount || 0),
        lineas: lineasGuia.length,
        url: doc.urlPublicView || doc.urlPdf || null,
      });

      // Referencia a la orden de compra: la que trae la guía en Bsale; si no
      // trae, la OC del sistema de la que deriva la guía.
      const refsOc = (enBsale.referencias || []).filter((r: any) => r.codigo_sii === DTE_OC);
      const ocSistema = ocs.find((o) => o.id === g.deriva_de_id);
      if (refsOc.length) {
        for (const r of refsOc) {
          const numero = ocDeReferencia(r, folioCot);
          if (numero && !referencias.some((x) => x.codigo_sii === DTE_OC && x.numero === numero)) {
            referencias.push(referenciaOcFactura(numero, epochAFecha(r.referenceDate)));
          }
        }
        // La guía se digitó en Bsale y la OC en el sistema: si no dicen lo
        // mismo, una de las dos tiene un error de tipeo y hay que mirarlo.
        const delSistema = normOc(ocSistema?.numero);
        if (delSistema && !refsOc.some((r: any) => ocDeReferencia(r, folioCot) === delSistema)) {
          avisos.push({
            codigo: 'oc_distinta',
            mensaje: `La guía ${doc.number} referencia en Bsale la orden de compra ${ocDeReferencia(refsOc[0], folioCot)}, pero en el sistema está cargada como ${delSistema}. Revisa cuál es la correcta: puedes corregirla antes de emitir.`,
          });
          if (!ocsSistema.includes(delSistema)) ocsSistema.push(delSistema);
        }
      } else if (ocSistema?.numero) {
        const numero = normOc(ocSistema.numero);
        if (!referencias.some((x) => x.codigo_sii === DTE_OC && x.numero === numero)) {
          referencias.push(referenciaOcFactura(numero, String(ocSistema.fecha_oc || '').slice(0, 10) || null));
        }
      }
      // La fila de la guía lleva su folio y, como razón, el N° de la orden de compra.
      const ocDeLaGuia = refsOc.length ? ocDeReferencia(refsOc[0], folioCot) : normOc(ocSistema?.numero);
      referencias.push(referenciaGuia(String(doc.number), epochAFecha(doc.emissionDate), ocDeLaGuia));

      // Cuadre con la orden de compra del sistema (aviso, no bloquea: una OC
      // puede despacharse en varias guías).
      if (ocSistema && Number(ocSistema.monto) > 0 && Math.abs(Number(ocSistema.monto) - Number(doc.netAmount || 0)) > 2) {
        avisos.push({
          codigo: 'neto_distinto_oc',
          mensaje: `La guía ${doc.number} suma $${Number(doc.netAmount || 0).toLocaleString('es-CL')} neto y su orden de compra $${Number(ocSistema.monto).toLocaleString('es-CL')}. Es normal si la orden se despacha en varias guías.`,
        });
      }
    }
    // OC primero y guías después, como las facturas hechas a mano.
    referencias.sort((a, b) => (a.codigo_sii === b.codigo_sii ? 0 : a.codigo_sii === DTE_OC ? -1 : 1));
    if (!referencias.some((r) => r.codigo_sii === DTE_OC) && guias.length) {
      avisos.push({ codigo: 'sin_oc', mensaje: 'No se encontró la orden de compra: la factura saldría sin esa referencia.' });
    }
    for (const r of referencias) {
      if (r.folio.length > MAX_FOLIO_REF) {
        avisos.push({ codigo: 'folio_largo', mensaje: `El folio de referencia ${r.folio} tiene más de ${MAX_FOLIO_REF} caracteres, que es el máximo que acepta el SII.` });
      }
    }

    if (clientes.size > 1) problemas.push({ codigo: 'clientes_distintos', mensaje: 'Las guías elegidas son de clientes distintos en Bsale: no pueden ir en una misma factura.' });
    const cliente = [...clientes.values()][0] || null;
    if (cliente && Number(cliente.state) === 1) problemas.push({ codigo: 'cliente_inactivo', mensaje: 'El cliente está inactivo en Bsale.' });
    /* La guía se busca en Bsale solo por su número. Si su cliente no es el de
       la cotización, el número digitado apunta a OTRA guía: facturarla sería
       facturar los productos de otro cliente. (En las guías reales revisadas
       el RUT coincide siempre.)
       (2026-12-11) Excepción: la guía que el sistema emitió desde ESTA
       cotización (su id en Bsale es el registrado aquí) no es un número mal
       digitado. Pasa en Mercado Público cuando la OC la emite otra unidad
       compradora: cotización a CENTRO MEDICO MILITAR RANCAGUA (65705920-k), OC
       5336-39-AG26 de EJÉRCITO DE CHILE - COMANDO DE APOYO A LA FUERZA
       (61101017-6) y guía 1068 a ese RUT. Se factura al cliente de la guía,
       con un aviso. */
    if (cliente && normRut(lic.rut_entidad) && normRut(lic.rut_entidad) !== normRut(cliente.code) && todasEmitidasAqui) {
      avisos.push({
        codigo: 'cliente_de_la_guia',
        mensaje: `La guía ${guias.map((g) => g.numero).join(', ')} se emitió desde esta cotización a nombre de ${String(cliente.company || '').trim() || 'otro cliente'} (RUT ${cliente.code}), que no es el RUT de la cotización (${lic.nombre_entidad || 'sin nombre'}, ${lic.rut_entidad}). La factura sale a nombre de ${String(cliente.company || '').trim() || 'ese cliente'}, igual que la guía. Es normal si la orden de compra la emitió otra unidad compradora.`,
      });
    } else if (cliente && normRut(lic.rut_entidad) && normRut(lic.rut_entidad) !== normRut(cliente.code)) {
      problemas.push({
        codigo: 'cliente_distinto',
        mensaje: `La guía ${guias.map((g) => g.numero).join(', ')} en Bsale es de ${String(cliente.company || '').trim() || 'otro cliente'} (RUT ${cliente.code || 'sin RUT'}), y esta cotización es de ${lic.nombre_entidad || 'otro cliente'} (RUT ${lic.rut_entidad}). Revisa el número de la guía en Trazabilidad.`,
      });
    } else if (cliente && !normRut(lic.rut_entidad)) {
      avisos.push({ codigo: 'cotizacion_sin_rut', mensaje: `La cotización no tiene RUT cargado: no se pudo comprobar que la guía sea de este cliente (${cliente.code}).` });
    }

    /* (2026-11-05) Pedido de Ariel: "al emitir una factura de un cliente que
       tiene más de un giro registrado, seleccionar qué giro queremos para la
       factura". Bsale guarda UN giro por cliente y el documento sale con el
       que tenga al emitir, así que el elegido se le pone al cliente justo
       antes (ver ponerGiroCliente). Solo se ofrece cuando la ficha tiene más
       de uno; por defecto, los que Bsale ya tiene si son de la ficha, y si no,
       el principal (el primero de la ficha).
       (2026-11-06) «Elegir más de un giro al facturar»: se pueden marcar
       varios; a Bsale van unidos con « / » en el orden de la ficha, igual que
       cuando se guarda la ficha del cliente, y deben caber en ACTIVITY_MAX. */
    const giroBsale = String(cliente?.activity || '').replace(/\s+/g, ' ').trim();
    const girosFicha = cliente ? await this.girosDeFicha(cliente.code || lic.rut_entidad) : [];
    const giros = girosFicha.length > 1 ? girosFicha : [];
    const enBsale = girosEnActividad(giros, giroBsale);
    const girosElegidos = enBsale.length ? enBsale : giros.slice(0, 1);

    // ¿Alguna ya está facturada en Bsale?
    let recuperar: { emision_id: number; numero: string; doc: any } | null = null;
    let descontado = false; // alguna línea de la guía ya estaba facturada: el total no es el de la guía
    if (guias.length && Number.isFinite(primeraEmision)) {
      const { halladas: ya, anuladas, anuladasPorNc } = await this.facturasQueReferencian(guias.map((g) => g.numero), primeraEmision);
      // (2026-12-03) Facturas que usaron líneas de la guía aunque no la referencien.
      const usos = cliente && clientes.size === 1 ? await this.usosDeLineas(Number(cliente.id), primeraEmision, new Set(lineas.map((l) => l.detalle_id))) : [];
      // Historial: facturas de esta guía que ya se anularon con nota de crédito (no bloquean).
      for (const g of guias) {
        const previas = anuladas.get(soloDigitos(g.numero)) || [];
        if (previas.length) {
          avisos.push({
            codigo: 'facturas_anuladas',
            mensaje: `La guía ${g.numero} ya se facturó en Bsale ${previas.length === 1 ? 'una vez' : `${previas.length} veces`} y se anuló con nota de crédito: ${previas.map((p) => `factura ${p.numero}${p.fecha ? ` (${p.fecha})` : ''} → NC ${p.notas.join(', ') || 's/n'}`).join('; ')}. Se puede emitir de nuevo.`,
          });
        }
      }
      /* (2026-10-23) Bsale NO libera las líneas de una guía cuando la factura
         hecha desde ella se anula con nota de crédito: mandarlas otra vez con
         `detailId` responde "Invalid quantity" (guía 836 → factura 855 → NC
         169). Esas líneas van copiadas (SKU, cantidad y precio), igual que las
         facturas 867 y 868 que el equipo hizo a mano para la guía 804.
         (2026-10-24) Stock: ver decidirDespacho. La NC repuso ese stock, así
         que despacharla lo deja cuadrado; sin despacho queda reservado. */
      const facturasAnuladas = [...new Map(guias.flatMap((g) => anuladas.get(soloDigitos(g.numero)) || []).map((f) => [f.id, f])).values()];
      // Una anulada que usó las líneas sin referenciar la guía tampoco las libera.
      for (const u of usos) {
        const nc = anuladasPorNc.get(u.factura_id);
        if (nc && !facturasAnuladas.some((f) => f.id === u.factura_id)) {
          facturasAnuladas.push({ id: u.factura_id, numero: u.numero, fecha: u.fecha, notas: nc.notas, devoluciones: nc.devoluciones });
        }
      }
      if (facturasAnuladas.length && lineas.length) {
        const consumidas = await this.lineasConsumidas(new Set(lineas.map((l) => l.detalle_id)), facturasAnuladas);
        for (const l of lineas) {
          const c = consumidas.get(l.detalle_id);
          if (!c) continue;
          l.enlazada = false;
          l.consumida_por = c.factura;
          l.repuesto = c.repuesto;
        }
        const { despacha } = decidirDespacho(lineas);
        /* Al despacharse, Bsale exige stock en la sucursal (ver revisarStock).
           Mejor decirlo aquí, con el número. Es aviso, no bloqueo: la persona
           puede quitar la línea o bajar la cantidad; al simular o emitir se
           revisa de nuevo con lo editado (aplicarEdiciones) y ahí sí se
           detiene. Sin despacho no se revisa: solo reserva. */
        if (despacha) {
          const oficina = sucursales.size === 1 ? [...sucursales][0] : null;
          for (const [variante, e] of porVariante(lineas.filter((x) => !x.enlazada && !x.glosa))) {
            const st = await this.stockVariante(variante, oficina);
            if (!st) continue;
            for (const l of e.lineas) {
              l.stock_bsale = st.disponible;
              l.stock_fisico = st.fisico;
            }
            const estado = revisarStock(st, e.cantidad);
            if (estado !== 'ok') {
              const l = e.lineas[0];
              avisos.push({ codigo: estado === 'falta' ? 'stock_insuficiente' : 'stock_reservado', mensaje: mensajeStock(l.sku || l.producto, st, e.cantidad, estado, true) });
            }
          }
        }
        for (const g of guias) {
          const deLaGuia = lineas.filter((l) => l.guia === g.numero);
          const libres = deLaGuia.filter((l) => !l.enlazada && !l.glosa);
          if (!libres.length) continue;
          const unidades = libres.reduce((a, l) => a + l.cantidad, 0);
          const repuestas = libres.reduce((a, l) => a + (l.repuesto || 0), 0);
          const porFactura = [...new Set(libres.map((l) => l.consumida_por))].join(', ');
          const stock = despacha
            ? repuestas >= unidades
              ? `La factura se despacha en Bsale y rebaja ese stock, que la nota de crédito había repuesto (${unidades.toLocaleString('es-CL')} unidades): queda cuadrado.`
              : `La factura se despacha en Bsale y rebaja ${unidades.toLocaleString('es-CL')} unidades, pero la nota de crédito repuso solo ${repuestas.toLocaleString('es-CL')}: revisa el stock en Bsale después de emitir.`
            : `Como la factura también lleva líneas enlazadas a la guía, Bsale no la despacha: las copiadas quedan reservadas como pendientes de despacho. El stock disponible queda bien, porque la nota de crédito había repuesto esas ${repuestas.toLocaleString('es-CL')} unidades, pero Bsale mostrará la factura con productos por despachar.`;
          avisos.push({
            codigo: 'lineas_copiadas',
            mensaje: `Bsale no deja volver a enlazar ${libres.length === deLaGuia.length ? 'las líneas' : `${libres.length} de las ${deLaGuia.length} líneas`} de la guía ${g.numero}: ya las usó la factura ${porFactura}, anulada, y la anulación no las libera. Van copiadas (mismo SKU, cantidad y precio) con las referencias a la orden de compra y a la guía, como las facturas hechas a mano. ${stock}`,
          });
        }
      }

      /* (2026-12-03) Líneas que una factura vigente ya usó sin referenciar la
         guía (guía 719 → factura 600): ver descontarFacturado. Las facturas
         que SÍ referencian la guía siguen por el camino de siempre (bloquean
         o se recuperan más abajo). */
      const numerosYa = new Set([...ya.values()].map((x) => x.numero));
      const usosVigentes = usos.filter((u) => !anuladasPorNc.has(u.factura_id) && !numerosYa.has(u.numero));
      if (usosVigentes.length) {
        const n = (x: number) => Number(x).toLocaleString('es-CL');
        const { quedan, completas, parciales } = descontarFacturado(lineas, usosVigentes);
        const deFacturas = (us: UsoLinea[]) => [...new Set(us.map((u) => `factura ${u.numero}${u.fecha ? ` del ${u.fecha}` : ''}`))].join(', ');
        const facturasPorGuia = new Map<string, string>(); // guía → «600, …»: lo que queda va como glosa
        for (const g of guias) {
          const comp = completas.filter((c) => c.linea.guia === g.numero);
          const parc = parciales.filter((p) => p.linea.guia === g.numero);
          if (!comp.length && !parc.length) continue;
          const resto = quedan.filter((l) => l.guia === g.numero);
          const facturasGuia = deFacturas([...comp, ...parc].flatMap((x) => x.usos));
          if (!resto.length) {
            problemas.push({
              codigo: 'ya_facturada_bsale',
              mensaje: `La guía ${g.numero} ya está facturada en Bsale: todas sus líneas las usó la ${facturasGuia}, que no lleva la referencia a la guía. No queda nada por facturar de ella; asocia esa factura a la guía en el sistema en vez de emitir otra.`,
            });
            continue;
          }
          const partes = [
            ...comp.map((c) => `${c.linea.sku || c.linea.producto} × ${n(c.linea.cantidad)} (${deFacturas(c.usos)})`),
            ...parc.map((p) => `${p.linea.sku || p.linea.producto}: ${n(p.cantidad_guia - p.linea.cantidad)} de ${n(p.cantidad_guia)} (${deFacturas(p.usos)})`),
          ];
          const netoResto = resto.reduce((a, l) => a + (Number(l.neto) || 0), 0);
          facturasPorGuia.set(g.numero, [...new Set([...comp, ...parc].flatMap((x) => x.usos).map((u) => u.numero))].join(', '));
          const enGlosa = resto.some((l) => l.enlazada !== false && !l.glosa);
          avisos.push({
            codigo: 'lineas_ya_facturadas',
            mensaje: `La guía ${g.numero} ya tiene una parte facturada en Bsale, en una factura que no lleva la referencia a la guía: ${partes.join('; ')}. Eso no se incluye. Esta factura sale solo por lo que queda de la guía: ${resto.map((l) => `${l.sku || l.producto} × ${n(l.cantidad)}`).join(', ')} ($${n(netoResto)} neto).${enGlosa ? ' Bsale da la guía por facturada desde que esa factura usó una de sus líneas, y no deja enlazar las demás («Invalid quantity»): van como glosa (texto con SKU y nombre, sin producto de Bsale). No mueven stock, porque la guía ya lo sacó, y la factura igual referencia la guía y la orden de compra.' : ''}`,
          });
        }
        lineas.splice(0, lineas.length, ...glosaTrasFacturaPrevia(quedan, facturasPorGuia));
        descontado = true;
      }

      /* Si la respuesta de una emisión se perdió, la factura existe en Bsale
         pero no en el sistema. Se reconoce como propia por su `salesId` y, en
         vez de bloquear, se ofrece terminar de registrarla. */
      if (ya.size) {
        const pendiente = await this.emisionSinConfirmar(`AMS-${licId}-${guiaDocIds.join('.')}`);
        if (pendiente) {
          for (const f of new Set([...ya.values()].map((x) => x.numero))) {
            const doc = await this.facturaPorNumero(f);
            if (doc && String(doc.salesId || '') === String(pendiente.sales_id)) {
              recuperar = { emision_id: Number(pendiente.id), numero: String(doc.number), doc };
            }
          }
        }
      }
      if (!recuperar) {
        for (const g of guias) {
          const f = ya.get(soloDigitos(g.numero));
          if (f) problemas.push({ codigo: 'ya_facturada_bsale', mensaje: `La guía ${g.numero} ya está facturada en Bsale: factura ${f.numero}${f.fecha ? ` del ${f.fecha}` : ''}. Súbela al sistema en vez de emitir otra.` });
        }
      }
    }

    const totales = totalesDe(lineas);
    if (!descontado && guias.length === 1 && guias[0].total > 0 && Math.abs(guias[0].total - totales.total) > 1) {
      avisos.push({ codigo: 'total_distinto', mensaje: `El total calculado ($${totales.total.toLocaleString('es-CL')}) difiere del de la guía ($${guias[0].total.toLocaleString('es-CL')}).` });
    }
    if (lineas.length && !(totales.neto > 0)) problemas.push({ codigo: 'sin_monto', mensaje: 'La guía no tiene montos: no se puede facturar.' });

    const hoy = hoyEnChile();
    const fechaMinima = guias.map((g) => g.fecha).filter(Boolean).sort().pop() || hoy; // la guía más nueva
    const formaCliente = Number(cliente?.payment_type?.id) || 0;
    const formaPorDefecto = formas.find((f) => f.id === formaCliente)?.id || formas.find((f) => /^cr[eé]dito$/i.test(f.nombre))?.id || formas[0]?.id || null;
    if (!formaPorDefecto) problemas.push({ codigo: 'sin_forma_pago', mensaje: 'La cuenta de Bsale no tiene formas de pago activas.' });

    // Otras guías de la cotización que aún no tienen factura (para sumarlas).
    const disponibles = guiasSistema
      .filter((g) => !facturaDe(g) && folioGuia(g.numero))
      .map((g) => ({
        doc_id: g.id,
        numero: folioGuia(g.numero),
        nota: String(g.numero || '').trim() !== folioGuia(g.numero) ? String(g.numero || '').trim() : null,
        fecha: String(g.fecha_oc || g.created_at || '').slice(0, 10) || null,
      }))
      .sort((a, b) => a.doc_id - b.doc_id);

    const borrador = {
      modo: this.emisionActiva ? 'activa' : 'simulacion',
      cotizacion: { id: lic.id, codigo: lic.id_licitacion || null, cliente: lic.nombre_entidad || '', condicion_venta: lic.condicion_venta || '' },
      tipo_documento_id: Number(tipoFactura?.id) || 0,
      tipo_documento: String(tipoFactura?.name || 'Factura electrónica'),
      sucursal_id: sucursales.size === 1 ? [...sucursales][0] : null,
      cliente: cliente
        ? {
            id: Number(cliente.id),
            razon_social: String(cliente.company || `${cliente.firstName || ''} ${cliente.lastName || ''}`).trim(),
            rut: String(cliente.code || ''),
            giro: String(cliente.activity || ''),
            direccion: String(cliente.address || ''),
            comuna: String(cliente.municipality || ''),
            ciudad: String(cliente.city || ''),
          }
        : null,
      // Giros de la ficha para elegir con cuál sale la factura ([] = no se elige).
      giros,
      giros_elegidos: girosElegidos,
      giro_max: ACTIVITY_MAX,
      guias,
      guias_disponibles: disponibles,
      lineas,
      totales,
      referencias,
      // Solo se puede corregir el folio de la OC cuando la factura lleva una.
      oc_editable: referencias.filter((r) => r.codigo_sii === DTE_OC).length === 1,
      oc_del_sistema: ocsSistema[0] || null,
      formas_pago: formas,
      observacion_max: OBSERVACION_MAX,
      // Con las líneas tal como vienen (sin editar): ¿se despacha? Ver decidirDespacho.
      despacha: decidirDespacho(lineas).despacha,
      forma_pago_id: formaPorDefecto,
      fecha_emision: hoy,
      fecha_minima: fechaMinima,
      fecha_maxima: hoy,
      dias_vencimiento: plazoDias(lic.condicion_venta),
      // Factura que este sistema ya emitió y falta registrar en la cotización.
      recuperar: recuperar ? { numero: recuperar.numero } : null,
      problemas,
      avisos,
    };
    return { ...borrador, huella: this.huellaDe(borrador), _recuperar: recuperar };
  }

  // Emisión de la misma combinación de guías que quedó sin confirmar.
  private async emisionSinConfirmar(clave: string) {
    const { data, error } = await this.supabase
      .getClient()
      .from('bsale_emisiones')
      .select('*')
      .eq('clave', clave)
      .in('estado', ['incierta', 'enviando'])
      .order('id', { ascending: false })
      .limit(1);
    if (error) return null;
    return (data as any[])?.[0] || null;
  }

  private async facturaPorNumero(numero: string) {
    const r = await this.apiGet(`/documents.json?codesii=${DTE_FACTURA}&number=${soloDigitos(numero)}&limit=5`);
    const items: any[] = r?.items || [];
    return items.find((d) => Number(d?.state) !== 1) || items[0] || null;
  }

  /* (2026-11-05) Giros de la ficha del cliente en el sistema (clientes.giros).
     [] si no hay ficha, si el RUT no calza o si la columna no está migrada. */
  async girosDeFicha(rut: any): Promise<string[]> {
    const variantes = variantesRutFicha(rut);
    if (!variantes.length) return [];
    const { data, error } = await this.supabase.getClient().from('clientes').select('id, giros').in('rut', variantes).order('id', { ascending: true }).limit(1);
    if (error) return [];
    return leerGiros((data || [])[0]);
  }

  /* Deja en Bsale el giro elegido para la factura. Se repiten los datos que
     Bsale ya tiene para que el PUT no los borre (igual que al guardar la
     ficha, BsaleClientesService.sincronizarGiros). Si falla, no se emite. */
  /* (2026-11-17) También lo usa la guía de despacho (bsale-despachos): `documento`
     es de qué documento se habla en el mensaje si Bsale no toma el giro. */
  async ponerGiroCliente(clienteId: number, giro: string, documento: { nombre: string; noEmitido: string } = { nombre: 'la factura', noEmitido: 'La factura no se emitió' }) {
    try {
      const c = await this.apiGet(`/clients/${clienteId}.json`);
      const solicitud: Record<string, any> = { id: clienteId, activity: giro.slice(0, ACTIVITY_MAX) };
      for (const k of ['firstName', 'lastName', 'company', 'email', 'phone', 'address', 'city', 'municipality', 'note', 'facebook', 'twitter', 'hasCredit', 'maxCredit', 'accumulatePoints']) {
        if (c?.[k] !== undefined && c[k] !== null) solicitud[k] = c[k];
      }
      const r = await this.apiEnviar('PUT', `/clients/${clienteId}.json`, solicitud);
      const quedo = String(r?.activity ?? '').replace(/\s+/g, ' ').trim();
      if (quedo && !mismoGiro(quedo, solicitud.activity)) throw new Error(`Bsale guardó «${quedo}»`);
      this.logger.log(`Giro del cliente ${clienteId} en Bsale: «${solicitud.activity}» (elegido para ${documento.nombre})`);
    } catch (e: any) {
      throw new BadRequestException(`No se pudo dejar en Bsale el giro elegido («${giro}»): ${String(e?.message || e).slice(0, 200)}. ${documento.noEmitido}.`);
    }
  }

  // Resume lo que define la factura; si cambia entre revisar y emitir, se frena.
  huellaDe(b: any): string {
    const base = JSON.stringify({
      c: b.cliente?.id || 0,
      t: b.tipo_documento_id,
      l: (b.lineas || []).map((l: any) => [l.detalle_id, l.cantidad, l.neto, ...(l.enlazada === false ? ['copiada'] : []), ...(l.glosa ? ['glosa'] : [])]),
      r: (b.referencias || []).map((r: any) => [r.codigo_sii, r.folio, r.numero]),
      n: b.totales?.total || 0,
    });
    return createHash('sha256').update(base).digest('hex').slice(0, 24);
  }

  // ── Emisión ─────────────────────────────────────────────────────────────

  async emitir(
    usuario: { id: string; email: string },
    body: {
      licitacion_id: number;
      guia_ids: number[];
      fecha_emision?: string;
      dias_vencimiento?: number;
      forma_pago_id?: number;
      oc_numero?: string;
      huella?: string;
      simular?: boolean;
      lineas?: EdicionLinea[];
      extras?: LineaExtra[];
      // (2026-11-05) Giro con el que sale la factura (uno de los de la ficha).
      giro?: string;
      // (2026-11-06) Varios giros de la ficha: a Bsale van unidos con « / ».
      giros?: string[];
    },
  ) {
    await this.exigirRol(usuario.id);
    if (!this.token) throw new BadRequestException('La integración con Bsale no está configurada (falta el token).');

    const licId = Number(body?.licitacion_id);
    const guiaIds = [...new Set((body?.guia_ids || []).map(Number).filter((n) => n > 0))].sort((a, b) => a - b);
    const clave = `AMS-${licId}-${guiaIds.join('.')}`;
    const db = this.supabase.getClient();
    // Botón "Simular" (o emisión apagada en el servidor): se arma y se valida
    // todo igual, pero no se llama a Bsale ni se escribe nada.
    const real = this.emisionActiva && body?.simular !== true;

    // Una emisión que sí salió pero no alcanzó a registrarse en el sistema se
    // completa aquí, sin volver a llamar a Bsale.
    if (real) {
      const pendiente = await this.emisionSinRegistrar(clave);
      if (pendiente) return this.registrarEnSistema(pendiente, usuario.email);
    }

    const b = await this.armarBorrador(licId, guiaIds);
    if (real && b._recuperar && !b.problemas.length) {
      const doc = b._recuperar.doc;
      const datos = {
        estado: 'emitida',
        respuesta: doc,
        bsale_id: Number(doc?.id) || null,
        numero: String(doc?.number ?? ''),
        neto: Number(doc?.netAmount) || null,
        total: Number(doc?.totalAmount) || null,
        url_pdf: doc?.urlPdf || doc?.urlPublicView || null,
        fecha_emision: epochAFecha(doc?.emissionDate) || hoyEnChile(),
        error: null,
        updated_at: new Date().toISOString(),
      };
      await db.from('bsale_emisiones').update(datos).eq('id', b._recuperar.emision_id);
      this.logger.log(`Factura ${datos.numero} recuperada desde Bsale (cotización ${licId}) por ${usuario.email}`);
      return this.registrarEnSistema({ id: b._recuperar.emision_id, licitacion_id: licId, guias_doc_ids: guiaIds, ...datos }, usuario.email);
    }
    if (b.problemas.length) {
      throw new BadRequestException(`No se puede emitir: ${b.problemas.map((p) => p.mensaje).join(' ')}`);
    }
    if (!body?.huella || body.huella !== b.huella) {
      throw new ConflictException('La guía cambió en Bsale desde que revisaste el borrador. Vuelve a abrirlo y revísalo otra vez.');
    }

    const fecha = String(body?.fecha_emision || b.fecha_emision).slice(0, 10);
    if (!Number.isFinite(fechaAEpoch(fecha))) throw new BadRequestException('La fecha de emisión no es válida.');
    if (fecha > b.fecha_maxima) throw new BadRequestException('La fecha de emisión no puede ser futura.');
    if (fecha < b.fecha_minima) throw new BadRequestException(`La fecha de emisión no puede ser anterior a la de la guía (${b.fecha_minima}).`);
    const dias = Math.round(Number(body?.dias_vencimiento ?? b.dias_vencimiento));
    if (!Number.isFinite(dias) || dias < 0 || dias > 365) throw new BadRequestException('El plazo de vencimiento debe estar entre 0 y 365 días.');
    const forma = Number(body?.forma_pago_id ?? b.forma_pago_id);
    if (!b.formas_pago.some((f) => f.id === forma)) throw new BadRequestException('La forma de pago no existe en Bsale.');

    // Corrección del folio de la orden de compra (la guía puede traerlo mal tipeado).
    const ocNueva = normOc(body?.oc_numero);
    if (ocNueva) {
      if (!b.oc_editable) throw new BadRequestException('Esta factura no lleva una única orden de compra que corregir.');
      if (ocNueva.length > MAX_FOLIO_REF) throw new BadRequestException(`El N° de orden de compra no puede tener más de ${MAX_FOLIO_REF} caracteres.`);
      b.referencias = b.referencias.map((r) =>
        r.codigo_sii === DTE_OC ? referenciaOcFactura(ocNueva, r.fecha) : r.codigo_sii === DTE_GUIA ? { ...r, razon: ocNueva } : r,
      );
    }

    // (2026-10-24) Líneas editadas por la persona: cantidades menores, líneas
    // quitadas, observaciones y productos agregados. Se validan contra el
    // borrador del servidor y los totales se recalculan aquí.
    const edicion = await this.aplicarEdiciones(b as any, body);
    b.lineas = edicion.lineas;
    b.totales = edicion.totales;
    (b as any).despacha = edicion.despacha;

    const opciones = { fecha_emision: fecha, dias_vencimiento: dias, forma_pago_id: forma };

    // (2026-11-05) Giro elegido: debe ser de los de la ficha. Si no es el que
    // Bsale tiene hoy, se le pone al cliente antes de emitir.
    // (2026-11-06) Pueden ser varios (`giros`); `giro` (uno solo) sigue valiendo.
    const limpio = (v: any) => String(v ?? '').replace(/\s+/g, ' ').trim();
    const pedidos: string[] = (Array.isArray(body?.giros) ? body.giros : [body?.giro]).map(limpio).filter(Boolean);
    const fuera = pedidos.filter((p) => !b.giros.some((g) => mismoGiro(g, p)));
    if (fuera.length) throw new BadRequestException(`El giro «${fuera[0]}» no está entre los de la ficha del cliente. Vuelve a abrir el borrador.`);
    // En el orden de la ficha, sin repetidos.
    const elegidos = b.giros.filter((g) => pedidos.some((p) => mismoGiro(g, p)));
    const giroFactura = elegidos.length ? textoDeGiros(elegidos) : null;
    if (giroFactura && giroFactura.length > ACTIVITY_MAX) {
      throw new BadRequestException(`Los giros elegidos suman ${giroFactura.length} caracteres y Bsale admite ${ACTIVITY_MAX}: elige menos giros para esta factura.`);
    }
    const giroAntes = String(b.cliente?.giro || '');
    const cambiaGiro = !!giroFactura && !mismoGiro(giroFactura, giroAntes);
    const avisoGiro = cambiaGiro
      ? `La factura sale con el giro «${giroFactura}»: el cliente queda con ese giro en Bsale (hoy tiene «${giroAntes || '—'}»).`
      : '';

    if (!real) {
      const solicitud = armarSolicitud(b as any, { ...opciones, sales_id: `${clave}-0` });
      const vendedor = await this.ponerVendedor(solicitud, null, licId, usuario.email);
      const formaPago = b.formas_pago.find((f) => f.id === forma);
      const copiadas = b.lineas.filter((l) => l.enlazada === false && l.consumida_por && !l.extra && !l.glosa);
      const agregadas = b.lineas.filter((l) => l.extra);
      const noVenta = b.lineas.filter((l) => l.traslado_no_venta);
      const despacha = !!(b as any).despacha;
      return {
        simulacion: true,
        // Se pidió emitir pero el servidor tiene la emisión apagada.
        emision_apagada: body?.simular !== true,
        solicitud,
        totales: b.totales,
        fecha_vencimiento: sumarDias(fecha, dias),
        // Lo que verá la persona: el documento como quedaría, en palabras.
        vista: {
          correo: this.correos ? await this.correos.destinatarioDocumento(licId) : null,
          tipo: 'Factura electrónica',
          sii: true,
          descuenta_stock: despacha || copiadas.length + agregadas.length > 0,
          stock_texto: despacha ? 'Se despacha: rebaja el stock' : copiadas.length + agregadas.length ? 'Reserva stock (pendiente de despacho)' : 'No mueve stock',
          emisor: EMISOR,
          cliente: cambiaGiro && b.cliente ? { ...b.cliente, giro: giroFactura } : b.cliente,
          // Una glosa se muestra como irá: su texto, sin SKU de Bsale.
          lineas: b.lineas.map((l) => ({ sku: l.glosa ? '' : l.sku, producto: l.glosa ? glosaDe(l) : l.producto, cantidad: l.cantidad, neto_unitario: l.neto_unitario, neto: l.neto, guia: l.guia || null, enlazada: l.enlazada !== false, extra: !!l.extra, glosa: !!l.glosa, observacion: l.glosa ? null : l.nota || null, sku_guia: l.sku_guia || null })),
          totales: b.totales,
          referencias: b.referencias.map(referenciaVista),
          forma_pago: formaPago?.nombre || null,
          fecha_emision: fecha,
          vencimiento: sumarDias(fecha, dias),
          vendedor: vendedor.nombre,
          notas: [
            copiadas.length
              ? `${copiadas.length === b.lineas.length ? 'Las líneas' : `${copiadas.length} líneas`} van copiadas de la guía, no enlazadas: Bsale ya las usó en la factura ${[...new Set(copiadas.map((l) => l.consumida_por))].join(', ')}, que está anulada.`
              : '',
            noVenta.length
              ? `${noVenta.length === 1 ? 'La línea' : `${noVenta.length} líneas`} de la guía ${[...new Set(noVenta.map((l) => l.guia))].join(', ')} ${noVenta.length === 1 ? 'va' : 'van'} como glosa: la guía es «${noVenta[0].traslado_no_venta}», no de venta, y Bsale no deja enlazarla.`
              : '',
            // Aviso general de stock, salvo que la edición ya traiga el suyo.
            edicion.avisos.some((a) => /^La factura (no )?se despacha/.test(a))
              ? ''
              : despacha
              ? `La factura se despacha en Bsale: rebaja el stock de sus líneas${b.lineas.some((l) => l.glosa) ? ' con producto (las glosas no lo tocan)' : ''}.`
              : copiadas.length || agregadas.length
                ? 'La factura no se despacha en Bsale: las líneas enlazadas a la guía no mueven stock y las copiadas o agregadas quedan reservadas como pendientes de despacho.'
                : b.lineas.some((l) => l.glosa)
                  ? 'La factura no mueve stock: la guía ya lo rebajó.'
                  : 'Las líneas quedan enlazadas a la guía: el stock no se descuenta otra vez.',
            ...edicion.avisos,
            ...(vendedor.aviso ? [vendedor.aviso] : []),
            avisoGiro,
          ].filter(Boolean),
        },
      };
    }

    // ── A partir de aquí es emisión real ──
    const { count: previas, error: errCuenta } = await db
      .from('bsale_emisiones')
      .select('id', { count: 'exact', head: true })
      .eq('clave', clave)
      .eq('estado', 'emitida');
    if (errCuenta) {
      throw new BadRequestException('Falta aplicar la migración de emisiones de Bsale (tabla bsale_emisiones). Sin ese registro no se emite.');
    }
    // Mismo `salesId` mientras el intento no se confirme: si la respuesta se
    // pierde, Bsale devuelve la factura ya creada en vez de hacer otra.
    const salesId = `${clave}-${previas || 0}`;
    const solicitud = armarSolicitud(b as any, { ...opciones, sales_id: salesId });
    await this.ponerVendedor(solicitud, null, licId, usuario.email);
    // Antes de registrar el intento: si Bsale no toma el giro, no se emite.
    if (cambiaGiro && b.cliente) await this.ponerGiroCliente(Number(b.cliente.id), giroFactura as string);

    const fila = {
      sales_id: salesId,
      clave,
      tipo: 'factura',
      licitacion_id: licId,
      guias_doc_ids: guiaIds,
      estado: 'enviando',
      solicitud,
      usuario: usuario.email || null,
      error: null,
      updated_at: new Date().toISOString(),
    };
    const { data: previa } = await db.from('bsale_emisiones').select('id, estado, updated_at').eq('sales_id', salesId).maybeSingle();
    let emisionId: number;
    if (previa) {
      const reciente = Date.now() - new Date((previa as any).updated_at).getTime() < 90 * 1000;
      if ((previa as any).estado === 'enviando' && reciente) {
        throw new ConflictException('Ya hay una emisión en curso para esta guía. Espera un momento y revisa si la factura quedó registrada.');
      }
      const { error } = await db.from('bsale_emisiones').update(fila).eq('id', (previa as any).id);
      if (error) throw new BadRequestException(error.message);
      emisionId = (previa as any).id;
    } else {
      let { data, error } = await db.from('bsale_emisiones').insert([fila]).select('id').single();
      // Migración 20261004 (columna tipo) sin aplicar: la factura se registra igual.
      if (error && /tipo/.test(String(error.message)) && /column|schema cache/i.test(String(error.message))) {
        const { tipo: _t, ...sinTipo } = fila;
        ({ data, error } = await db.from('bsale_emisiones').insert([sinTipo]).select('id').single());
      }
      // La restricción única sobre sales_id corta dos clics simultáneos.
      if (error) throw new ConflictException('Ya hay una emisión en curso para esta guía.');
      emisionId = (data as any).id;
    }

    let doc: any = null;
    try {
      doc = await this.apiPostDocumento(solicitud);
    } catch (e: any) {
      const incierta = e?.incierta === true;
      await db
        .from('bsale_emisiones')
        .update({ estado: incierta ? 'incierta' : 'error', error: String(e?.message || e).slice(0, 1000), updated_at: new Date().toISOString() })
        .eq('id', emisionId);
      if (incierta) {
        throw new BadGatewayException('Bsale no respondió y no se sabe si la factura se emitió. Vuelve a intentarlo: lleva el mismo identificador, así que no se duplicará.');
      }
      const motivo = String(e?.message || e).slice(0, 400);
      /* "Invalid quantity": a una línea enlazada de la guía no le queda cantidad
         por facturar en Bsale. Las guías que no son de venta ya van como glosa
         (TRASLADOS_NO_VENTA), las líneas usadas por facturas anuladas, como
         copia, y las usadas por facturas vigentes del cliente se descuentan
         (descontarFacturado): si aún pasa, la usó un documento que el sistema
         no reconoce (una boleta, una factura a otro cliente). */
      if (/invalid quantity/i.test(motivo)) {
        throw new BadRequestException(
          `Bsale rechazó la factura (${motivo}): a alguna línea enlazada de la guía no le queda cantidad por facturar en Bsale. Pasa cuando otro documento ya la usó (anularlo no la libera) o cuando la guía no es de venta. El sistema descuenta lo que ya facturaron las facturas de este cliente: revisa en Bsale qué otro documento usó esas líneas y el tipo de traslado de la guía.`,
        );
      }
      throw new BadRequestException(`Bsale rechazó la factura: ${motivo}`);
    }

    const emitida = {
      estado: 'emitida',
      respuesta: doc,
      bsale_id: Number(doc?.id) || null,
      numero: doc?.number != null ? String(doc.number) : null,
      neto: Number(doc?.netAmount ?? b.totales.neto) || null,
      total: Number(doc?.totalAmount ?? b.totales.total) || null,
      url_pdf: doc?.urlPdf || doc?.urlPublicView || null,
      fecha_emision: fecha,
      updated_at: new Date().toISOString(),
    };
    const { error: errEmitida } = await db.from('bsale_emisiones').update(emitida).eq('id', emisionId);
    if (errEmitida) this.logger.error(`Factura ${emitida.numero} emitida en Bsale pero no se pudo marcar en bsale_emisiones: ${errEmitida.message}`);
    this.logger.log(`Factura ${emitida.numero} emitida en Bsale (cotización ${licId}, guías ${guiaIds.join(',')}) por ${usuario.email}`);

    // Bsale calcula los montos por su cuenta: si no dan lo del borrador, se dice.
    const avisosEmision: string[] = [];
    if (Number.isFinite(Number(doc?.totalAmount)) && Math.abs(Number(doc.totalAmount) - b.totales.total) > 1) {
      avisosEmision.push(
        `Bsale emitió la factura por $${Number(doc.totalAmount).toLocaleString('es-CL')} y el borrador decía $${b.totales.total.toLocaleString('es-CL')}. Revisa la factura en Bsale.`,
      );
      this.logger.warn(`Factura ${emitida.numero}: total de Bsale ${doc.totalAmount} ≠ borrador ${b.totales.total}`);
    }
    if (solicitud.sellerId && emitida.bsale_id) {
      const sinVendedor = await this.avisoVendedor(emitida.bsale_id, emitida.numero, Number(solicitud.sellerId));
      if (sinVendedor) avisosEmision.push(sinVendedor);
    }
    // (2026-10-24) ¿Bsale tomó las observaciones que se mandaron en las líneas?
    const conObservacion = b.lineas.filter((l) => comentarioDe(l));
    if (conObservacion.length && emitida.bsale_id) {
      const faltan = await this.observacionesSinTomar(emitida.bsale_id, conObservacion);
      if (faltan.length) avisosEmision.push(`Bsale no tomó la observación de ${faltan.join(', ')}: revísala en el documento en Bsale.`);
    }
    avisosEmision.push(...edicion.avisos);
    if (avisoGiro) avisosEmision.push(`La factura salió con el giro «${giroFactura}»: el cliente quedó con ese giro en Bsale (antes «${giroAntes || '—'}»).`);

    return this.registrarEnSistema({ id: emisionId, ...fila, ...emitida }, usuario.email, avisosEmision);
  }

  /* (2026-10-24) Aplica lo que la persona editó sobre el borrador del servidor.
     De las líneas de la guía acepta una cantidad menor o igual, la
     observación, otro precio neto, otro SKU (2026-11-02) o quitarlas (una
     enlazada con otro precio o SKU va como glosa, ver glosaDe). La guía sale
     siempre del borrador del servidor; el producto también, salvo que se
     cambie el SKU, que se resuelve en Bsale.
     Los productos agregados se resuelven en Bsale por SKU y van como líneas
     libres con el precio neto que se indique. El stock lo decide
     decidirDespacho. */
  private async aplicarEdiciones(
    b: { lineas: any[]; totales: { neto: number; iva: number; total: number }; sucursal_id: number | null },
    body: { lineas?: EdicionLinea[]; extras?: LineaExtra[] },
  ): Promise<{ lineas: any[]; totales: { neto: number; iva: number; total: number }; avisos: string[]; despacha: boolean }> {
    const base: any[] = b.lineas || [];
    const avisos: string[] = [];
    let lineas: any[] = base;
    if (Array.isArray(body?.lineas)) {
      const porId = new Map<number, EdicionLinea>();
      for (const e of body.lineas) if (Number(e?.detalle_id) > 0) porId.set(Number(e.detalle_id), e);
      lineas = [];
      let menos = 0;
      let precioCambiado = 0;
      const glosas: string[] = [];
      const skus: string[] = []; // "viejo → nuevo" de cada línea con otro SKU
      const glosasSku: string[] = [];
      for (const l of base) {
        const e = porId.get(Number(l.detalle_id));
        if (!e) continue; // quitada
        const cantidad = e.cantidad == null || e.cantidad === ('' as any) ? Number(l.cantidad) : Number(e.cantidad);
        const nombre = l.sku || l.producto || `la línea ${l.detalle_id}`;
        if (!Number.isFinite(cantidad) || cantidad <= 0) throw new BadRequestException(`${nombre}: la cantidad debe ser mayor que 0.`);
        if (cantidad > Number(l.cantidad) + 1e-9) {
          throw new BadRequestException(`${nombre}: la guía ${l.guia} trae ${Number(l.cantidad).toLocaleString('es-CL')}; no se puede facturar más que eso. Para más unidades agrega el producto como línea nueva.`);
        }
        const nota = limpiarObservacion(e.nota ?? l.nota);
        if (nota.length > OBSERVACION_MAX) throw new BadRequestException(`${nombre}: la observación tiene ${nota.length} caracteres; en Bsale caben hasta ${OBSERVACION_MAX}.`);
        // (2026-10-24) Precio: una línea enlazada (detailId) toma SIEMPRE el
        // precio de la guía, y pasarla a libre volvería a reservar o rebajar
        // su stock. Las copiadas (ya libres) admiten otro precio; una enlazada
        // con otro precio va como glosa, sin producto (2026-10-27, glosaDe).
        const precioGuia = Number(l.neto_unitario_raw) || Number(l.neto_unitario) || 0;
        let precio = precioGuia;
        if (e.neto_unitario != null && (e.neto_unitario as any) !== '') {
          precio = Number(e.neto_unitario);
          if (!Number.isFinite(precio) || precio <= 0) throw new BadRequestException(`${nombre}: el precio neto unitario debe ser mayor que 0.`);
        }
        const cambioPrecio = Math.abs(precio - precioGuia) > 0.005;
        /* (2026-11-02, pedido de Ariel) Otro SKU: al refacturar tras una nota
           de crédito la guía puede traer el producto equivocado. Se resuelve
           en Bsale por SKU. Una línea copiada (ya libre) sale con la variante
           nueva, y es esa la que rebaja o reserva stock (el SKU de la guía lo
           devolvió la nota de crédito). Una enlazada no puede cambiar de
           producto (detailId copia el de la guía) y pasarla a libre con otra
           variante movería un stock que la guía no sacó: va como glosa, igual
           que con otro precio. */
        const skuNuevo = normSku(e.sku);
        const cambioSku = !!skuNuevo && skuNuevo !== normSku(l.sku);
        let otroSku: Record<string, any> = {};
        if (cambioSku) {
          const variante = await this.variantePorSku(skuNuevo);
          if (!variante) throw new BadRequestException(`${nombre}: el SKU ${skuNuevo} no está en Bsale; no se puede facturar con él.`);
          const nombreBsale = [variante?.product?.name, variante?.description].map((x: any) => String(x || '').trim()).filter(Boolean).join(' · ');
          otroSku = {
            sku: skuNuevo,
            variante_id: Number(variante.id) || null,
            producto: String(e.producto || '').trim().slice(0, 160) || nombreBsale || skuNuevo,
            sku_guia: l.sku,
            producto_guia: l.producto,
            sku_editado: true,
            // El stock que traía el borrador era del producto de la guía.
            stock_bsale: null,
            stock_fisico: null,
          };
          skus.push(`${l.sku || l.detalle_id} → ${skuNuevo}`);
        }
        const glosa = (cambioPrecio || cambioSku) && l.enlazada !== false;
        if (cambioPrecio) precioCambiado++;
        if (glosa && cambioPrecio) glosas.push(String(l.sku || l.producto || l.detalle_id));
        if (glosa && cambioSku) glosasSku.push(`${l.sku || l.detalle_id} → ${skuNuevo}`);
        if (cantidad < Number(l.cantidad)) menos++;
        lineas.push({
          ...l,
          cantidad,
          nota,
          ...(cambioPrecio ? { neto_unitario: precio, neto_unitario_raw: precio, precio_guia: precioGuia, precio_editado: true } : {}),
          ...otroSku,
          ...(glosa ? { glosa: true, enlazada: false } : {}),
          neto: Math.round(cantidad * precio),
        });
      }
      const quitadas = base.length - lineas.length;
      if (quitadas || menos) {
        const partes = [quitadas ? `${quitadas} ${quitadas === 1 ? 'línea quitada' : 'líneas quitadas'}` : '', menos ? `${menos} con menos cantidad que la guía` : ''].filter(Boolean);
        avisos.push(
          `Factura parcial (${partes.join(' y ')}): lo que no se factura ahora no se podrá facturar desde el sistema después, porque la guía quedará con factura. Si falta algo, habrá que hacerlo a mano en Bsale.`,
        );
      }
      if (precioCambiado) {
        avisos.push(`Cambiaste el precio de ${precioCambiado} ${precioCambiado === 1 ? 'línea' : 'líneas'} respecto de la guía: la factura no cuadrará con la guía ni, quizás, con la orden de compra.`);
      }
      if (glosas.length) {
        const una = glosas.length === 1;
        avisos.push(
          `${una ? 'La línea' : 'Las líneas'} con otro precio (${glosas.slice(0, 6).join(', ')}${glosas.length > 6 ? '…' : ''}) ${una ? 'va' : 'van'} como glosa: texto con el SKU y el nombre, sin producto de Bsale, porque Bsale no deja cambiar el precio de una línea enlazada a la guía. No mueve stock (ya lo rebajó la guía), pero en Bsale no suma a las ventas del producto y esa línea de la guía queda sin enlazar a la factura.`,
        );
      }
      if (skus.length) {
        const una = skus.length === 1;
        avisos.push(
          `Cambiaste el SKU de ${una ? 'una línea' : `${skus.length} líneas`} respecto de la guía (${skus.slice(0, 6).join(', ')}${skus.length > 6 ? '…' : ''}): la factura no cuadrará con la guía ni, quizás, con la orden de compra.`,
        );
      }
      if (glosasSku.length) {
        const una = glosasSku.length === 1;
        avisos.push(
          `${una ? 'La línea' : 'Las líneas'} con otro SKU (${glosasSku.slice(0, 6).join(', ')}${glosasSku.length > 6 ? '…' : ''}) ${una ? 'va' : 'van'} como glosa: texto con el SKU y el nombre nuevos, sin producto de Bsale, porque Bsale no deja cambiar el producto de una línea enlazada a la guía. No mueve stock: la guía sigue con el SKU anterior y ya lo rebajó; si lo que salió fue el otro producto, corrige el stock en Bsale a mano. Para que la factura lleve el producto de verdad habría que anular la guía y emitirla de nuevo.`,
        );
      }
    }

    const extras: any[] = [];
    const vistos = new Set<string>();
    for (const x of Array.isArray(body?.extras) ? body.extras : []) {
      const sku = normSku(x?.sku);
      if (!sku) throw new BadRequestException('Una línea agregada no tiene SKU.');
      if (vistos.has(sku)) throw new BadRequestException(`El SKU ${sku} está agregado dos veces: júntalo en una línea.`);
      vistos.add(sku);
      const cantidad = Number(x?.cantidad);
      const neto = Number(x?.neto_unitario);
      if (!Number.isFinite(cantidad) || cantidad <= 0) throw new BadRequestException(`${sku}: la cantidad debe ser mayor que 0.`);
      if (!Number.isFinite(neto) || neto <= 0) throw new BadRequestException(`${sku}: indica el precio neto unitario.`);
      const nota = limpiarObservacion(x?.nota);
      if (nota.length > OBSERVACION_MAX) throw new BadRequestException(`${sku}: la observación tiene ${nota.length} caracteres; en Bsale caben hasta ${OBSERVACION_MAX}.`);
      const variante = await this.variantePorSku(sku);
      if (!variante) throw new BadRequestException(`El SKU ${sku} no está en Bsale: no se puede agregar a la factura.`);
      extras.push({
        detalle_id: 0,
        variante_id: Number(variante.id) || null,
        guia: '',
        sku,
        producto: String(x?.producto || '').trim().slice(0, 160) || String(variante?.product?.name || sku),
        nota,
        nota_guia: '',
        extra: true,
        cantidad,
        neto_unitario: neto,
        neto_unitario_raw: neto,
        neto: Math.round(cantidad * neto),
        enlazada: false,
        consumida_por: null,
        repuesto: null,
        stock_bsale: null,
        stock_fisico: null,
      });
    }

    const todas = [...lineas, ...extras];
    if (!todas.length) throw new BadRequestException('La factura no puede ir sin líneas.');
    if (!(totalesDe(todas).neto > 0)) throw new BadRequestException('La factura no puede ir con neto cero.');

    // Stock: solo se mueve si la factura se despacha (decidirDespacho).
    const { despacha, rebajar, yaRebajadas } = decidirDespacho(todas);
    const copiadasOtroSku = lineas.filter((l) => l.sku_editado && !l.glosa && !l.extra);
    if (copiadasOtroSku.length) {
      const una = copiadasOtroSku.length === 1;
      avisos.push(
        `${una ? 'La línea copiada' : `${copiadasOtroSku.length} líneas copiadas`} ${una ? 'sale' : 'salen'} con el producto nuevo (${copiadasOtroSku.map((l) => l.sku).slice(0, 6).join(', ')}${copiadasOtroSku.length > 6 ? '…' : ''}): la nota de crédito había devuelto el stock del SKU de la guía y la factura ${despacha ? 'rebaja' : 'reserva'} el del SKU nuevo.`,
      );
    }
    if (despacha) {
      // Con lo editado (cantidades, quitadas, agregadas). Ver revisarStock.
      const faltan: string[] = [];
      for (const [variante, e] of porVariante(rebajar)) {
        const st = await this.stockVariante(variante, b.sucursal_id);
        if (!st) continue;
        for (const l of e.lineas) {
          l.stock_bsale = st.disponible;
          l.stock_fisico = st.fisico;
        }
        const estado = revisarStock(st, e.cantidad);
        if (estado === 'ok') continue;
        const l = e.lineas[0];
        const msg = mensajeStock(l.sku || l.producto, st, e.cantidad, estado, e.lineas.some((x: any) => !x.extra));
        if (estado === 'falta') faltan.push(msg);
        else avisos.push(msg);
      }
      if (faltan.length) throw new BadRequestException(faltan.join(' '));
      if (extras.length) {
        avisos.push(`La factura se despacha en Bsale: rebaja el stock de ${extras.length === 1 ? 'la línea agregada' : `las ${extras.length} líneas agregadas`}${rebajar.length > extras.length ? ' y de las copiadas' : ''}.`);
      }
    } else if (extras.length) {
      // Las copiadas ya tienen su aviso en el borrador; aquí, los productos agregados.
      const nombres = extras.map((l) => l.sku).slice(0, 6).join(', ');
      avisos.push(
        `La factura no se despacha en Bsale, porque Bsale despacha el documento completo y ${yaRebajadas.length === 1 ? 'una línea ya la rebajó' : `${yaRebajadas.length} líneas ya las rebajó`} la guía. ${extras.length === 1 ? 'El producto agregado' : 'Los productos agregados'} (${nombres}${extras.length > 6 ? '…' : ''}) ${extras.length === 1 ? 'queda reservado' : 'quedan reservados'} como pendiente de despacho: emite la guía desde la factura cuando ${extras.length === 1 ? 'salga' : 'salgan'}.`,
      );
    }
    return { lineas: todas, totales: totalesDe(todas), avisos, despacha };
  }

  // Variante de Bsale por SKU (misma regla que bsale-despachos.service: activa primero).
  private cacheVariantes = new Map<string, { ts: number; variante: any }>();
  // Pública desde 2026-11-03: el buscador de productos de bsale-libre la usa para resolver un SKU que no está en el catálogo.
  async variantePorSku(sku: string): Promise<any | null> {
    const k = normSku(sku);
    if (!k) return null;
    const hit = this.cacheVariantes.get(k);
    if (hit && Date.now() - hit.ts < 60 * 60 * 1000) return hit.variante;
    const r = await this.apiGet(`/variants.json?code=${encodeURIComponent(k)}&expand=[product]&limit=5`);
    const items: any[] = r?.items || [];
    const variante = items.find((v) => normSku(v?.code) === k && Number(v?.state) === 0) || items.find((v) => normSku(v?.code) === k) || null;
    this.cacheVariantes.set(k, { ts: Date.now(), variante });
    return variante;
  }

  // Líneas cuya observación no aparece en el documento emitido (Bsale no la tomó).
  private async observacionesSinTomar(bsaleId: number, lineas: any[]): Promise<string[]> {
    try {
      const dets: any[] = await this.todos(`/documents/${bsaleId}/details.json`);
      const notas = new Set(dets.map((d) => limpiarObservacion(d?.note)));
      return lineas.filter((l) => !notas.has(comentarioDe(l))).map((l) => String(l.sku || l.producto || 'una línea'));
    } catch {
      return [];
    }
  }

  private async emisionSinRegistrar(clave: string) {
    const { data } = await this.supabase
      .getClient()
      .from('bsale_emisiones')
      .select('*')
      .eq('clave', clave)
      .eq('estado', 'emitida')
      .is('documento_id', null)
      .order('id', { ascending: false })
      .limit(1);
    return (data as any[])?.[0] || null;
  }

  /* POST del documento. Un rechazo con respuesta (4xx) es un error claro; si
     no hay respuesta o es 5xx, NO se sabe si Bsale alcanzó a emitir: se marca
     `incierta` y no se reintenta solo. */
  private apiPostDocumento(solicitud: Record<string, any>): Promise<any> {
    return this.apiPost('/documents.json', solicitud);
  }

  async apiPost(ruta: string, solicitud: Record<string, any>): Promise<any> {
    return this.apiEnviar('POST', ruta, solicitud);
  }

  /* POST, PUT o DELETE a Bsale. Un 5xx o una respuesta perdida queda
     "incierta" (no se sabe si Bsale lo hizo); un 4xx trae el motivo del rechazo.
     DELETE (anular una guía, 2026-10-16) va sin cuerpo. */
  async apiEnviar(metodo: 'POST' | 'PUT' | 'DELETE', ruta: string, solicitud: Record<string, any> | null): Promise<any> {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 60000);
    let res: Response;
    try {
      res = await fetch(`${this.base}/v1${ruta}`, {
        method: metodo,
        headers: { access_token: this.token, Accept: 'application/json', ...(solicitud ? { 'Content-Type': 'application/json' } : {}) },
        ...(solicitud ? { body: JSON.stringify(solicitud) } : {}),
        signal: ctrl.signal,
      });
    } catch (e: any) {
      throw Object.assign(new Error(`sin respuesta de Bsale (${e?.name || 'error de red'})`), { incierta: true });
    } finally {
      clearTimeout(t);
    }
    const texto = await res.text().catch(() => '');
    if (res.status >= 500) throw Object.assign(new Error(`Bsale ${res.status}: ${texto.slice(0, 300)}`), { incierta: true });
    if (!res.ok) {
      // Bsale explica el rechazo en `error` (o `message`): se muestra eso, no el JSON.
      let motivo = texto.slice(0, 600);
      try {
        const cuerpo = JSON.parse(texto);
        motivo = String(cuerpo?.error || cuerpo?.message || motivo).slice(0, 600);
      } catch {
        /* no era JSON */
      }
      throw new Error(motivo || `código ${res.status}`);
    }
    try {
      return JSON.parse(texto);
    } catch {
      throw Object.assign(new Error('Bsale respondió algo que no se pudo leer'), { incierta: true });
    }
  }

  /* Deja la factura emitida como documento de la cotización, igual que si la
     hubieran subido a mano: número, neto, fecha, guías y el PDF guardado. */
  private async registrarEnSistema(emision: any, email: string, avisosPrevios: string[] = []) {
    const db = this.supabase.getClient();
    const licId = Number(emision.licitacion_id);
    const guiaIds: number[] = (emision.guias_doc_ids || []).map(Number);
    const numero = String(emision.numero || '');
    const avisos: string[] = [...avisosPrevios];

    // PDF: Bsale puede tardar unos segundos en tenerlo listo.
    let archivo: { path: string; size: number } | null = null;
    // (2026-12-09) Puede llegar 200 con el cuerpo vacío: bajarPdfBsale exige un PDF real.
    const buf = await bajarPdfBsale(emision.url_pdf);
    if (buf) {
      const path = `${licId}/${Date.now()}-bsale-factura-${numero || emision.bsale_id}.pdf`;
      const { error } = await db.storage.from('factura').upload(path, buf, { contentType: 'application/pdf', upsert: false });
      if (!error) archivo = { path, size: buf.length };
    }
    if (!archivo) avisos.push('No se pudo guardar el PDF en el sistema; se puede ver desde Bsale.');

    const documento: Record<string, any> = {
      licitacion_id: licId,
      tipo: 'factura',
      numero: numero || null,
      monto: Number(emision.neto) || null, // NETO, como todos los documentos
      fecha_oc: null,
      fecha_factura: emision.fecha_emision || hoyEnChile(),
      deriva_de_id: guiaIds[0] || null,
      guias_ids: guiaIds.length ? guiaIds : null,
      bucket: archivo ? 'factura' : null,
      storage_path: archivo?.path || null,
      file_name: archivo ? `Factura ${numero}.pdf` : null,
      mime_type: archivo ? 'application/pdf' : null,
      size_bytes: archivo?.size || null,
      bsale_id: Number(emision.bsale_id) || null,
      bsale_url: emision.url_pdf || null,
    };
    let { data: creado, error } = await db.from('licitacion_documentos').insert([documento]).select('id').single();
    if (error && /bsale_id|bsale_url/.test(String(error.message))) {
      const { bsale_id: _a, bsale_url: _b, ...sinBsale } = documento;
      ({ data: creado, error } = await db.from('licitacion_documentos').insert([sinBsale]).select('id').single());
    }
    if (error) {
      this.logger.error(`Factura ${numero} emitida en Bsale pero NO registrada en el sistema: ${error.message}`);
      return {
        emitida: true,
        registrada: false,
        numero,
        neto: emision.neto,
        total: emision.total,
        url_pdf: emision.url_pdf,
        avisos: [...avisosPrevios, `La factura ${numero} se emitió en Bsale pero no quedó registrada en la cotización (${error.message}). Presiona «Emitir» otra vez para registrarla: no se emitirá de nuevo.`],
      };
    }
    await db
      .from('bsale_emisiones')
      .update({ documento_id: (creado as any).id, updated_at: new Date().toISOString() })
      .eq('id', emision.id);
    // (2026-10-08) Nunca se envía sola: queda el aviso que abre la ventana de
    // correo con la factura prellenada, y la persona revisa y envía.
    let correo: any = null;
    if (this.licitaciones) {
      await this.licitaciones.avisarCorreoDocumento(Number((creado as any).id), { tipo: 'factura', licitacion_id: licId, numero }, email);
      const dest = this.correos ? await this.correos.destinatarioDocumento(licId) : null;
      correo = { ventana: true, para: dest?.para || null };
    }
    return {
      emitida: true,
      registrada: true,
      numero,
      neto: emision.neto,
      total: emision.total,
      url_pdf: emision.url_pdf,
      bsale_id: Number(emision.bsale_id) || null,
      documento_id: (creado as any).id,
      emitida_por: email,
      avisos,
      correo,
    };
  }
}
