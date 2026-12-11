import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { BsaleFacturacionService, EMISOR, epochAFecha } from './bsale-facturacion.service';
import { SupabaseService } from '../supabase/supabase.service';

/* ── Impresión en formato carta (2026-10-07) ─────────────────────────────────
   Pedido de Ariel: "revisar formato de impresión de guías, facturas, boletas y
   notas de crédito: por defecto trae un formato de impresión térmica, pero la
   idea es tener también la opción en formato normal".
   En la cuenta de Bsale el formato va por TIPO de documento: «BOLETA
   ELECTRÓNICA T» y «NOTA DE DÉBITO ELECTRÓNICA T» salen en rollo térmico de
   80 mm; factura, guía y nota de crédito ya salen en hoja (~200×270 mm). Bsale
   no tiene parámetro para cambiar el formato del PDF (probado 2026-10-07).
   Por eso se arma aquí una representación impresa en CARTA con los datos del
   documento en Bsale y su timbre electrónico (urlTimbre, la imagen PDF417 que
   exige el SII), y el front la dibuja en PDF. Datos fijos del emisor:
   EMISOR, resolución SII y dónde verificar, tal como los imprime Bsale. */

const NOMBRE_DTE: Record<number, string> = {
  33: 'Factura electrónica', 34: 'Factura exenta electrónica', 39: 'Boleta electrónica', 41: 'Boleta exenta electrónica',
  52: 'Guía de despacho electrónica', 56: 'Nota de débito electrónica', 61: 'Nota de crédito electrónica',
  801: 'Orden de compra', 802: 'Nota de pedido', 803: 'Contrato', 804: 'Resolución', 805: 'Proceso ChileCompra', HES: 'HES',
} as any;

const rutConPuntos = (rut: any) => {
  const limpio = String(rut || '').replace(/[^0-9kK]/g, '').toUpperCase();
  if (limpio.length < 2) return String(rut || '');
  const cuerpo = limpio.slice(0, -1).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${cuerpo}-${limpio.slice(-1)}`;
};

const normDir = (s: any) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/gi, '').toLowerCase();

@Injectable()
export class BsaleImpresionService {
  constructor(private facturacion: BsaleFacturacionService, private supabase: SupabaseService) {}

  /* Dirección de despacho guardada en Bsale para una guía (su /shippings). */
  private async despachoDeGuia(guiaBsaleId: number) {
    const r = await this.facturacion.apiGet(`/shippings.json?documentid=${guiaBsaleId}&limit=1`);
    const s = (r?.items || [])[0];
    if (!String(s?.address || '').trim()) return null;
    return {
      direccion: String(s.address || '').trim(),
      comuna: String(s.municipality || '').trim(),
      ciudad: String(s.city || '').trim(),
      destinatario: String(s.recipient || '').replace(/\s+/g, ' ').trim() || null,
    };
  }

  /* (2026-12-11) Pedido de Ariel: «venta directa: al poner dirección de
     despacho y emitir la factura no respeta la dirección y repite la de
     facturación». La factura/boleta en Bsale solo lleva la dirección del
     cliente; la de entrega quedó en la GUÍA que se emitió con ella (venta
     directa, o la guía que se facturó). Se busca esa guía por el registro del
     documento (licitacion_documentos.guias_ids) y se imprime su despacho. */
  private async despachoDeGuiaEnlazada(bsaleId: number) {
    const db = this.supabase.getClient();
    const { data: doc } = await db.from('licitacion_documentos').select('guias_ids').eq('bsale_id', bsaleId).not('guias_ids', 'is', null).limit(1).maybeSingle();
    const ids = ((doc as any)?.guias_ids || []).map(Number).filter(Boolean);
    if (!ids.length) return null;
    const { data: guias } = await db.from('licitacion_documentos').select('bsale_id').in('id', ids.slice(0, 5)).not('bsale_id', 'is', null);
    for (const g of (guias || []) as any[]) {
      const d = await this.despachoDeGuia(Number(g.bsale_id));
      if (d) return d;
    }
    return null;
  }

  get resolucion(): string {
    return process.env.BSALE_RESOLUCION_SII || 'Res. 80 del 22-08-2014';
  }

  async datos(bsaleId: number) {
    const id = Number(bsaleId);
    if (!id) throw new BadRequestException('Falta el documento.');
    if (!this.facturacion.configurado) throw new BadRequestException('La integración con Bsale no está configurada.');
    const d = await this.facturacion.apiGet(`/documents/${id}.json?expand=[references,payments,client,document_type,sellers]`);
    if (!d?.id) throw new NotFoundException('El documento no está en Bsale.');
    const detalles = await this.facturacion.todos(`/documents/${id}/details.json`, '&expand=[variant,product]');
    const { dte } = await this.facturacion.listas();
    // (2026-10-09) Atributos adicionales del documento («Observación», «Patente»…): salen en el formato carta.
    let atributos: { nombre: string; valor: string }[] = [];
    try {
      const r = await this.facturacion.apiGet(`/documents/${id}/attributes.json`);
      atributos = ((r?.items || []) as any[])
        .map((a) => ({ nombre: String(a?.name || '').trim(), valor: String(a?.value || '').replace(/\s+/g, ' ').trim() }))
        .filter((a) => a.nombre && a.valor);
    } catch { /* sin atributos: el documento igual se imprime */ }

    const tipoNombre = String(d.document_type?.name || '').trim();
    const codigoSii = Number(d.document_type?.codeSii) || 0;
    const esBoleta = codigoSii === 39 || codigoSii === 41;
    // Las boletas muestran precios con IVA (así las imprime Bsale); el resto, netos.
    const conIva = esBoleta;

    let timbre: string | null = null;
    if (d.urlTimbre) {
      try {
        const r = await fetch(String(d.urlTimbre), { signal: AbortSignal.timeout(12000) });
        if (r.ok) timbre = `data:${(r.headers.get('content-type') || 'image/png').split(';')[0]};base64,${Buffer.from(await r.arrayBuffer()).toString('base64')}`;
      } catch { /* sin timbre: el PDF lo avisa */ }
    }

    const c = d.client || {};
    const nombreCliente = String(c.company || `${c.firstName || ''} ${c.lastName || ''}`).trim();
    /* (2026-11-04) Dirección de despacho de la GUÍA. En Bsale el documento
       (address/municipality/city) lleva siempre la dirección del cliente, aunque
       la guía se haya emitido con otra de entrega: esa queda en el despacho
       (/shippings, con el destinatario). Caso guía 958: se envió «Las Violetas
       805» y el formato carta imprimía «Las Delicias N° 355» dos veces. */
    let despacho: { direccion: string; comuna: string; ciudad: string; destinatario: string | null } | null = d.address
      ? { direccion: String(d.address || '').trim(), comuna: String(d.municipality || '').trim(), ciudad: String(d.city || '').trim(), destinatario: null }
      : null;
    if (codigoSii === 52) {
      try {
        despacho = (await this.despachoDeGuia(id)) || despacho;
      } catch { /* sin el despacho se imprime la dirección del documento, como antes */ }
    } else {
      // Factura, boleta, notas: el despacho es el de su guía; sin guía, solo si no es la misma dirección del cliente.
      let deGuia: typeof despacho = null;
      try { deGuia = await this.despachoDeGuiaEnlazada(id); } catch { /* sin la guía: lo del documento */ }
      if (deGuia) despacho = deGuia;
      else if (despacho && normDir(`${despacho.direccion}${despacho.comuna}`) === normDir(`${c.address}${c.municipality}`)) despacho = null;
    }
    return {
      emisor: { ...EMISOR, rut: EMISOR.rut },
      resolucion: this.resolucion,
      verificacion: esBoleta ? 'Verifique documentos en: http://tuboleta.bsale.cl' : 'Verifique documento: www.sii.cl',
      tipo: (NOMBRE_DTE[codigoSii] || tipoNombre.replace(/\s+T$/i, '')).toUpperCase(),
      codigo_sii: codigoSii,
      numero: String(d.number ?? ''),
      fecha: epochAFecha(d.emissionDate),
      vencimiento: epochAFecha(d.expirationDate),
      formato_bsale: /\sT$/i.test(tipoNombre) ? 'termica' : 'carta',
      url_pdf: d.urlPdf || null,
      cliente: {
        rut: rutConPuntos(c.code),
        razon_social: nombreCliente || 'Consumidor final',
        giro: String(c.activity || '').trim(),
        direccion: String(c.address || '').trim(),
        comuna: String(c.municipality || '').trim(),
        ciudad: String(c.city || '').trim(),
        email: String(c.email || '').trim(),
      },
      despacho,
      forma_pago: ((d.payments?.items || d.payments || []) as any[]).map((p) => p?.name).filter(Boolean).join(', ') || null,
      vendedor: ((d.sellers?.items || []) as any[]).map((s) => `${s.firstName || ''} ${s.lastName || ''}`.replace(/\s+/g, ' ').trim()).filter(Boolean).join(', ') || null,
      lineas: detalles.map((x: any) => {
        const nombre = [String(x.product?.name || '').trim(), String(x.variant?.description || '').trim()].filter(Boolean).join(' · ') || String(x.note || x.comment || '').trim();
        return {
          codigo: String(x.variant?.code || '').trim(),
          descripcion: nombre || 'Detalle',
          // Nota de la línea (la observación del producto en la guía).
          nota: nombre ? String(x.note || x.comment || '').replace(/\s+/g, ' ').trim() || null : null,
          cantidad: Number(x.quantity) || 0,
          precio_unitario: Math.round(Number(conIva ? x.totalUnitValue : x.netUnitValue) || 0),
          descuento_pct: Number(x.discountPercentage) || 0,
          total: Math.round(Number(conIva ? x.totalAmount : x.netAmount) || 0),
        };
      }),
      precios_con_iva: conIva,
      observaciones: atributos,
      referencias: ((d.references?.items || []) as any[]).map((r) => {
        const cod = dte.get(Number(r?.dte_code?.id)) || 0;
        return { tipo: NOMBRE_DTE[cod] || `Documento ${cod || ''}`.trim(), folio: String(r.number || ''), fecha: epochAFecha(r.referenceDate), razon: String(r.reason || '') };
      }),
      totales: {
        neto: Math.round(Number(d.netAmount) || 0),
        exento: Math.round(Number(d.exemptAmount) || 0),
        iva: Math.round(Number(d.taxAmount) || 0),
        total: Math.round(Number(d.totalAmount) || 0),
      },
      timbre,
    };
  }
}
