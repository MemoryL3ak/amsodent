/* ── Cambios de precio → cotizaciones abiertas (2026-12-10) ─────────────────
   Pedido de Ariel (punto 16 del lote del 2026-12-10): «en actualización de
   precios, cuando se modifique un precio momentáneo o definitivo, debe
   actualizar el precio de las cotizaciones asociadas».

   Regla (decidida sin consultar; ver el informe del lote):
   · Solo cotizaciones ABIERTAS: «En espera», «Pendiente Aprobación» y
     «Pendiente Aprobación Peso» (las mismas que se pueden editar en el
     detalle). Adjudicadas, perdidas, desiertas, descartadas y canceladas no
     se tocan: su precio es el que se ofreció o se vendió.
   · Se excluyen las que ya tienen documentos (orden de compra, guía, factura,
     comprobante…): el negocio está en curso con ese precio.
   · Se excluyen las de Mercado Público cuyo cierre ya pasó: la oferta ya se
     presentó con el precio anterior.
   · Por línea (calce por SKU):
       precio → solo si el precio de la línea (sin el flete prorrateado) es el
                de la lista de la cotización ANTES del cambio (±$1). Un precio
                puesto a mano, con descuento o de campaña no se toca.
       costo  → solo si la línea tenía el costo anterior del catálogo (±$0,5)
                o no tenía costo. Un costo escrito a mano no se toca.
   · Si cambia algún precio se recalculan el total de la línea y los totales
     de la cotización (neto, IVA y total), igual que al guardarla en el detalle.
   · Si el margen general cae bajo el 20 % (y no estaba aprobado) la
     cotización se muestra con alerta y NO viene marcada: el estado no se
     cambia solo; quien aplica decide.
   Funciones puras (sin base de datos) para poder probarlas.

   (2026-12-18) Pedido de Ariel, para el alza MOMENTÁNEA y la DEFINITIVA:
   «mostrar las cotizaciones adjudicadas con un máximo de 30 días retroactivo
   y dar la opción de seleccionarlas todas o algunas; permitir asociar
   manualmente otra cotización que no se haya encontrado; cuando se
   seleccione, modificar el costo de los productos asociados y por ende el
   valor general de la cotización». Tres grupos:
   · abierta    → la regla de arriba, sin cambios.
   · adjudicada → adjudicadas en los últimos 30 días. SOLO el costo: el precio
                  ya se vendió y no se toca (tampoco los totales), tengan o no
                  documentos. El costo se cambia aunque la línea tuviera otro
                  (la persona las elige una a una); vienen SIN marcar.
   · manual     → la que la persona agrega por su número. Si sigue abierta y
                  editable vale la regla de las abiertas, pero con el costo
                  forzado; si no (adjudicada antigua, con documentos, cerrada)
                  se trata como adjudicada: solo el costo. Una línea sin SKU
                  se calza por el nombre exacto del producto.
   El «valor general» que cambia es el margen: sale del costo de las líneas,
   no hay un total de costo guardado en la cotización.

   (2026-12-18, corrección) Ariel: «te dije que solo me trajeras en ambos casos,
   definitiva y momentánea, las adjudicadas de 30 días atrás y además siempre
   me permitieras asociar cotizaciones». Un cambio que viene de resolver un
   alza de costo (`soloAdjudicadas`) NO va a las abiertas —ni En espera ni
   Pendiente Aprobación— y nunca cambia un precio: solo el costo, en las
   adjudicadas de los últimos 30 días y en las que se asocien a mano. Los
   cambios guardados desde la grilla de precios siguen con la regla de arriba.

   (2026-12-22) Costo 1 y Costo 2: a cada cotización le toca el costo de SU
   lista (la 1 → costo 1; la 2 y la 3 → costo 2). Ver costos.ts. */

import { costoDeLista } from './costos';

export const ESTADOS_ABIERTOS = ['En espera', 'Pendiente Aprobación', 'Pendiente Aprobación Peso'];
export const ESTADO_ADJUDICADA = 'Adjudicada';
export const DIAS_ADJUDICADAS = 30;
export type Grupo = 'abierta' | 'adjudicada' | 'manual';
export const MARGEN_MINIMO = 20;
const FACTOR_LISTA_3 = 1.08;

export type Valores = { costo?: number | null; costo2?: number | null; lista1?: number | null; lista2?: number | null; lista3?: number | null };
export interface CambioCatalogo {
  producto_id: number;
  sku: string;
  nombre?: string | null;
  antes: Valores;
  ahora: Valores;
  /** Viene de un alza de costo (momentánea o definitiva): solo adjudicadas y asociadas a mano, y solo el costo. */
  soloAdjudicadas?: boolean;
}
export interface CotizacionAbierta {
  id: number;
  id_licitacion?: string | null;
  nombre?: string | null;
  nombre_entidad?: string | null;
  estado?: string | null;
  tipo_cliente?: string | null;
  tipo_compra?: string | null;
  lista_precios?: number | string | null;
  flete_estimado?: number | null;
  fecha_hora_cierre?: string | null;
  created_at?: string | null;
  margen_aprobado?: boolean | null;
  vendedor_nombre?: string | null;
  vendedor_correo?: string | null;
  creado_por?: string | null;
  fecha_adjudicada?: string | null;
}
export interface ItemCotizacion {
  id: number;
  licitacion_id: number;
  sku?: string | null;
  producto?: string | null;
  cantidad?: number | null;
  valor_unitario?: number | null;
  costo?: number | null;
  total?: number | null;
  campana_margen_id?: number | null;
}
export interface LineaPlan {
  item_id: number;
  sku: string;
  producto: string;
  cantidad: number;
  precio_antes: number;
  precio_despues: number | null; // null = el precio no cambia
  costo_antes: number | null;
  costo_despues: number | null; // null = el costo no cambia
  nota: string | null; // por qué una parte no se cambió
}
export interface CotizacionPlan {
  id: number;
  codigo: string;
  nombre: string;
  cliente: string;
  estado: string;
  tipo: 'particular' | 'publica';
  lista: number | null;
  vendedor: string;
  creada: string | null;
  cierre: string | null;
  lineas: LineaPlan[];
  omitidas: { sku: string; producto: string; motivo: string }[];
  neto_antes: number;
  neto_despues: number;
  margen_antes: number | null;
  margen_despues: number | null;
  alerta: string | null;
  sugerida: boolean;
  /** De dónde salió: abierta, adjudicada en los últimos 30 días o agregada a mano. */
  grupo: Grupo;
  /** Solo se le cambia el costo (el precio y los totales quedan como están). */
  solo_costo: boolean;
  adjudicada: string | null;
  /** Lo que se escribe al aplicar. */
  escrituras: { items: { id: number; valor_unitario?: number; total?: number; costo?: number }[]; totales: { total_sin_iva: number; total_iva: number; total_con_iva: number } | null };
}
export interface CotizacionExcluida {
  id: number;
  codigo: string;
  cliente: string;
  estado: string;
  motivo: string;
  skus: string[];
}

/* Redondeo de la cotización (DetalleLicitacion.jsx): ,5 hacia arriba. */
export function redondear(valor: number): number {
  const entero = Math.floor(valor);
  return valor - entero >= 0.5 ? entero + 1 : entero;
}

const num = (v: any): number | null => (v === undefined || v === null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const clp = (n: number) => `$${Math.round(n).toLocaleString('es-CL')}`;
const claveSku = (s: any) => String(s ?? '').trim().toUpperCase();
const claveNombre = (s: any) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toUpperCase();

/* Precio neto de una lista como lo toma la cotización: la lista 3 vacía es la lista 2 × 1,08.
   null = no se sabe (el dato no vino). */
export function precioDeLista(v: Valores, lista: number): number | null {
  if (lista === 1) return num(v.lista1);
  if (lista === 2) return num(v.lista2);
  if (lista === 3) {
    const l3 = num(v.lista3);
    if (l3 != null && l3 > 0) return l3;
    const l2 = num(v.lista2);
    if (l2 == null) return l3 == null ? null : 0;
    return l2 > 0 ? Math.round(l2 * FACTOR_LISTA_3) : 0;
  }
  return null;
}

/* Costo de antes y de ahora para una cotización de esa lista (null = no cambia o
   no se sabe). Si el «antes» no trae el costo 2, se entiende que no cambió. */
export function cambioDeCosto(cambio: Pick<CambioCatalogo, 'antes' | 'ahora'>, lista: number | null): { antes: number; ahora: number } | null {
  let a = num(cambio.antes.costo);
  let b = num(cambio.ahora.costo);
  if (lista != null && lista >= 2) {
    const dos = { antes: num(cambio.antes.costo2) ?? num(cambio.ahora.costo2), ahora: num(cambio.ahora.costo2) ?? num(cambio.antes.costo2) };
    if (a == null && !(Number(dos.antes) > 0)) return null;
    if (b == null && !(Number(dos.ahora) > 0)) return null;
    a = costoDeLista({ costo: a, costo2: dos.antes }, lista);
    b = costoDeLista({ costo: b, costo2: dos.ahora }, lista);
  }
  return a != null && b != null && Math.abs(a - b) > 0.005 ? { antes: a, ahora: b } : null;
}
/** ¿El cambio trae un costo nuevo para alguna lista? */
export const traeCosto = (cambio: Pick<CambioCatalogo, 'antes' | 'ahora'>) => cambioDeCosto(cambio, 1) != null || cambioDeCosto(cambio, 2) != null;

export function esParticular(c: CotizacionAbierta): boolean {
  return /particular/i.test(String(c.tipo_cliente || '')) || c.tipo_compra === 'Cliente particular';
}

const fechaCorta = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : new Intl.DateTimeFormat('es-CL', { timeZone: 'America/Santiago', day: '2-digit', month: '2-digit', year: 'numeric' }).format(d);
};

const NOMBRE_DOC: Record<string, string> = {
  orden_compra: 'orden de compra', guia_despacho: 'guía de despacho', factura: 'factura', factura_boleta: 'factura o boleta',
  comprobante_pago: 'comprobante de pago', webpay: 'pago Webpay', efectivo: 'pago en efectivo', info_despacho: 'información de despacho',
  nota_credito: 'nota de crédito', nota_debito: 'nota de débito',
};

/* Por qué una cotización NO se actualiza (null = se puede). */
export function motivoExclusion(c: CotizacionAbierta, documentos: string[], ahora: Date): string | null {
  const estado = String(c.estado || '');
  if (!ESTADOS_ABIERTOS.includes(estado)) return `Estado «${estado || 'sin estado'}»: solo se actualizan las cotizaciones abiertas.`;
  if (documentos.length) {
    const nombres = [...new Set(documentos.map((t) => NOMBRE_DOC[t] || t.replace(/_/g, ' ')))];
    return `Ya tiene ${nombres.join(', ')}: el negocio va con el precio cotizado.`;
  }
  if (!esParticular(c) && c.fecha_hora_cierre) {
    const cierre = new Date(c.fecha_hora_cierre);
    if (!Number.isNaN(cierre.getTime()) && cierre.getTime() < ahora.getTime()) {
      return `Mercado Público: cerró el ${fechaCorta(c.fecha_hora_cierre)}; la oferta ya se presentó con el precio anterior.`;
    }
  }
  return null;
}

/* Qué cambiaría en cada cotización abierta que tiene alguno de los productos.
   `documentos`: tipos de documento de cada cotización. Sin `verCostos` el
   costo no se mira ni se cambia. */
export function planificarCotizaciones(
  cotizaciones: CotizacionAbierta[],
  items: ItemCotizacion[],
  cambios: CambioCatalogo[],
  opciones: { ahora: Date; documentos: Map<number, string[]>; verCostos: boolean; grupos?: Map<number, Grupo> },
): { cotizaciones: CotizacionPlan[]; excluidas: CotizacionExcluida[] } {
  const porSku = new Map<string, CambioCatalogo>();
  const porNombre = new Map<string, CambioCatalogo>();
  for (const c of cambios || []) {
    if (!claveSku(c.sku)) continue;
    porSku.set(claveSku(c.sku), c);
    if (claveNombre(c.nombre)) porNombre.set(claveNombre(c.nombre), c);
  }
  const itemsPorCot = new Map<number, ItemCotizacion[]>();
  for (const it of items || []) {
    const id = Number(it.licitacion_id);
    if (!itemsPorCot.has(id)) itemsPorCot.set(id, []);
    itemsPorCot.get(id)!.push(it);
  }

  const salida: CotizacionPlan[] = [];
  const excluidas: CotizacionExcluida[] = [];
  for (const c of cotizaciones || []) {
    const todos = itemsPorCot.get(Number(c.id)) || [];
    const lista = [1, 2, 3].includes(Number(c.lista_precios)) ? Number(c.lista_precios) : null;
    const cantidadTotal = todos.reduce((a, it) => a + (Number(it.cantidad) || 0), 0);
    const fpu = cantidadTotal > 0 ? redondear((Number(c.flete_estimado) || 0) / cantidadTotal) : 0;

    // De qué grupo es: de eso depende qué se le puede cambiar.
    const grupo: Grupo = opciones.grupos?.get(Number(c.id)) ?? 'abierta';
    const motivo = motivoExclusion(c, opciones.documentos.get(Number(c.id)) || [], opciones.ahora);
    const soloCosto = grupo === 'adjudicada' || (grupo === 'manual' && motivo != null);
    const forzarCosto = grupo !== 'abierta';

    // Líneas de la cotización a las que de verdad les toca algún cambio.
    type Toque = { it: ItemCotizacion; cambio: CambioCatalogo; precio: { antes: number; ahora: number } | null; costo: { antes: number; ahora: number } | null; sinLista: boolean };
    const toques: Toque[] = [];
    let tieneProducto = false;
    for (const it of todos) {
      // La agregada a mano calza además por nombre exacto cuando la línea no trae SKU.
      const cambio = porSku.get(claveSku(it.sku)) || (grupo === 'manual' && !claveSku(it.sku) ? porNombre.get(claveNombre(it.producto)) : undefined);
      if (!cambio) continue;
      // El alza de costo no va a las abiertas: para ellas es como si no tuvieran el producto.
      if (grupo === 'abierta' && cambio.soloAdjudicadas) continue;
      tieneProducto = true;
      let precio: Toque['precio'] = null;
      let sinLista = false;
      const algunaLista = (['lista1', 'lista2', 'lista3'] as const).some((k) => num(cambio.antes[k]) != null && num(cambio.ahora[k]) != null && num(cambio.antes[k]) !== num(cambio.ahora[k]));
      if (soloCosto || cambio.soloAdjudicadas) {
        // El precio ya se vendió (o el negocio está en curso), o el cambio es un alza de costo: no se mira.
      } else if (lista) {
        const a = precioDeLista(cambio.antes, lista);
        const b = precioDeLista(cambio.ahora, lista);
        if (a != null && b != null && a !== b && b > 0) precio = { antes: a, ahora: b };
      } else if (algunaLista) {
        sinLista = true;
      }
      // El costo de la lista de esta cotización (sin lista, el costo 1).
      const costo: Toque['costo'] = opciones.verCostos ? cambioDeCosto(cambio, lista) : null;
      if (precio || costo || sinLista) toques.push({ it, cambio, precio, costo, sinLista });
    }
    const codigo = String(c.id_licitacion || c.id);
    const cliente = String(c.nombre_entidad || '');
    const estado = String(c.estado || '');
    if (!toques.length) {
      // Solo la que la persona agregó a mano merece explicación; las demás simplemente no aplican.
      if (grupo === 'manual') {
        excluidas.push({
          id: Number(c.id), codigo, cliente, estado, skus: [],
          motivo: !tieneProducto
            ? `No tiene ${(cambios || []).length === 1 ? 'el producto' : 'ninguno de estos productos'} (se busca por SKU, o por el nombre exacto si la línea no tiene SKU).`
            : soloCosto
              ? `Está «${estado || 'sin estado'}»${motivo && ESTADOS_ABIERTOS.includes(estado) ? ' y ya no se puede editar' : ''}: solo se le puede cambiar el costo, y este cambio no trae un costo nuevo${opciones.verCostos ? '' : ' (o tu perfil no ve costos)'}.`
              : 'Tiene el producto, pero el cambio no le toca ninguna línea.',
        });
      }
      continue;
    }
    const skus = [...new Set(toques.map((t) => String(t.it.sku || '').trim()))];
    if (motivo && grupo === 'abierta') {
      excluidas.push({ id: Number(c.id), codigo, cliente, estado, motivo, skus });
      continue;
    }

    const lineas: LineaPlan[] = [];
    const omitidas: CotizacionPlan['omitidas'] = [];
    const nuevo = new Map<number, { valor_unitario?: number; total?: number; costo?: number }>();
    for (const t of toques) {
      const it = t.it;
      const cantidad = Math.max(1, Number(it.cantidad) || 1);
      const base = Math.max(0, (Number(it.valor_unitario) || 0) - fpu);
      const notas: string[] = [];
      let precioNuevo: number | null = null;
      let costoNuevo: number | null = null;
      if (t.sinLista) notas.push('la cotización no tiene lista de precios: el precio no se toca');
      if (t.precio) {
        if (it.campana_margen_id) notas.push('precio de campaña: no se toca');
        else if (Math.abs(base - t.precio.antes) <= 1) precioNuevo = t.precio.ahora;
        else notas.push(`precio ${clp(base)} distinto al de la lista ${lista} (${clp(t.precio.antes)}): puesto a mano o con descuento, no se toca`);
      }
      const costoLinea = num(it.costo);
      if (t.costo) {
        if (forzarCosto) {
          // Adjudicada o agregada a mano: la persona la eligió, el costo se cambia aunque fuera otro.
          if (costoLinea != null && Math.abs(costoLinea - t.costo.ahora) <= 0.5) notas.push('ya tiene ese costo');
          else costoNuevo = t.costo.ahora;
        } else if (costoLinea == null || costoLinea === 0 || Math.abs(costoLinea - t.costo.antes) <= 0.5) costoNuevo = t.costo.ahora;
        else notas.push(`costo de la línea escrito a mano (${clp(costoLinea)}): no se toca`);
      }
      const sku = String(it.sku || '').trim();
      const producto = String(it.producto || t.cambio.nombre || '');
      if (precioNuevo == null && costoNuevo == null) {
        omitidas.push({ sku, producto, motivo: notas.join('; ') || 'sin cambios' });
        continue;
      }
      const escritura: { valor_unitario?: number; total?: number; costo?: number } = {};
      if (precioNuevo != null) {
        escritura.valor_unitario = precioNuevo + fpu;
        escritura.total = redondear(cantidad * (precioNuevo + fpu));
      }
      if (costoNuevo != null) escritura.costo = costoNuevo;
      nuevo.set(Number(it.id), escritura);
      lineas.push({
        item_id: Number(it.id), sku, producto, cantidad,
        precio_antes: base, precio_despues: precioNuevo,
        costo_antes: costoLinea, costo_despues: costoNuevo,
        nota: notas.length ? notas.join('; ') : null,
      });
    }
    if (!lineas.length) {
      excluidas.push({ id: Number(c.id), codigo, cliente, estado, motivo: `No cambia ninguna línea: ${[...new Set(omitidas.map((o) => o.motivo))].join('; ')}.`, skus });
      continue;
    }

    // Totales y margen, antes y después (como los calcula el detalle de la cotización).
    let netoAntes = 0;
    let netoDespues = 0;
    let ventaAntes = 0;
    let ventaDespues = 0;
    let costoAntes = 0;
    let costoDespues = 0;
    for (const it of todos) {
      const cantidad = Math.max(1, Number(it.cantidad) || 1);
      const totalGuardado = num(it.total) ?? redondear(cantidad * (Number(it.valor_unitario) || 0));
      const base = Math.max(0, (Number(it.valor_unitario) || 0) - fpu);
      const e = nuevo.get(Number(it.id));
      netoAntes += totalGuardado;
      netoDespues += e?.total ?? totalGuardado;
      ventaAntes += base * cantidad;
      ventaDespues += (e?.valor_unitario != null ? e.valor_unitario - fpu : base) * cantidad;
      costoAntes += (Number(it.costo) || 0) * cantidad;
      costoDespues += (e?.costo ?? (Number(it.costo) || 0)) * cantidad;
    }
    const margen = (venta: number, costo: number) => (venta > 0 ? Math.round(((venta - costo) / venta) * 1000) / 10 : null);
    const margenAntes = opciones.verCostos ? margen(ventaAntes, costoAntes) : null;
    const margenDespues = opciones.verCostos ? margen(ventaDespues, costoDespues) : null;
    const bajaDelMinimo = margenDespues != null && margenDespues < MARGEN_MINIMO && !(margenAntes != null && margenAntes < MARGEN_MINIMO);
    const soloCostoPlan = soloCosto || toques.every((t) => !!t.cambio.soloAdjudicadas);
    const alerta = !bajaDelMinimo
      ? null
      : soloCostoPlan
        ? `El margen general quedaría en ${margenDespues!.toLocaleString('es-CL')} % (bajo el ${MARGEN_MINIMO} %). El precio ya está comprometido: solo cambia el costo.`
        : c.margen_aprobado !== true
          ? `El margen general quedaría en ${margenDespues!.toLocaleString('es-CL')} % (bajo el ${MARGEN_MINIMO} %): necesitaría aprobación. El estado no se cambia solo.`
          : null;
    const cambiaPrecio = lineas.some((l) => l.precio_despues != null);
    const iva = Math.round(netoDespues * 0.19);
    salida.push({
      id: Number(c.id),
      codigo,
      nombre: String(c.nombre || ''),
      cliente,
      estado,
      tipo: esParticular(c) ? 'particular' : 'publica',
      lista,
      vendedor: String(c.vendedor_nombre || c.vendedor_correo || c.creado_por || ''),
      creada: c.created_at || null,
      cierre: c.fecha_hora_cierre || null,
      lineas,
      omitidas,
      neto_antes: netoAntes,
      neto_despues: netoDespues,
      margen_antes: margenAntes,
      margen_despues: margenDespues,
      alerta,
      // Las adjudicadas vienen sin marcar (se eligen todas o algunas); la agregada a mano ya fue elegida.
      sugerida: grupo === 'adjudicada' ? false : grupo === 'manual' ? true : !alerta,
      grupo,
      solo_costo: soloCostoPlan,
      adjudicada: c.fecha_adjudicada || null,
      escrituras: {
        items: [...nuevo.entries()].map(([id, e]) => ({ id, ...e })),
        totales: cambiaPrecio ? { total_sin_iva: netoDespues, total_iva: iva, total_con_iva: netoDespues + iva } : null,
      },
    });
  }
  // La más reciente primero.
  salida.sort((a, b) => b.id - a.id);
  excluidas.sort((a, b) => b.id - a.id);
  return { cotizaciones: salida, excluidas };
}

/* ── Aviso ANTES de guardar (2026-12-17) ────────────────────────────────────
   Pedido de Ariel: «antes de realizar la modificación, el warning nos debe
   primero indicar: "Esta modificación afectará el margen de las siguientes
   cotizaciones…"». Aquí el cambio todavía no existe: «antes» es el catálogo
   de hoy y «ahora» lo que la persona está por guardar (o el costo de la
   recepción, en el alza definitiva o momentánea). Con eso se arma el mismo
   plan de siempre, así el aviso nombra exactamente las cotizaciones que
   después se ofrecen para actualizar. */
export interface ProductoCatalogo { id: number; sku?: string | null; nombre?: string | null; costo?: any; costo2?: any; lista1?: any; lista2?: any; lista3?: any }
export function cambiosPropuestos(
  productos: ProductoCatalogo[],
  propuestos: { producto_id: number; ahora: Valores }[],
  verCostos: boolean,
): { cambios: CambioCatalogo[]; sinSku: number } {
  const porId = new Map<number, ProductoCatalogo>();
  for (const p of productos || []) porId.set(Number(p.id), p);
  const listas: (keyof Valores)[] = ['lista1', 'lista2', 'lista3'];
  const cambios: CambioCatalogo[] = [];
  let sinSku = 0;
  for (const pr of propuestos || []) {
    const p = porId.get(Number(pr?.producto_id));
    if (!p) continue;
    const antes: Valores = {};
    const ahora: Valores = {};
    let cambia = false;
    // El costo 2 solo entra si el catálogo lo trae (con la migración 20261222).
    const costos: (keyof Valores)[] = !verCostos ? [] : 'costo2' in p ? ['costo', 'costo2'] : ['costo'];
    for (const k of [...costos, ...listas]) {
      const a = num((p as any)[k]) ?? 0;
      const propuesto = num(pr?.ahora?.[k]);
      const b = propuesto != null && propuesto >= 0 ? propuesto : a;
      antes[k] = a;
      ahora[k] = b;
      if (Math.abs(a - b) > 0.005) cambia = true;
    }
    if (!cambia) continue;
    if (!claveSku(p.sku)) { sinSku++; continue; }
    cambios.push({ producto_id: Number(p.id), sku: String(p.sku).trim(), nombre: p.nombre || null, antes, ahora });
  }
  return { cambios, sinSku };
}

/* Lo que el aviso muestra de cada cotización (sin el detalle por línea). */
export function resumenAfectada(c: CotizacionPlan) {
  return {
    id: c.id,
    codigo: c.codigo,
    cliente: c.cliente || c.nombre,
    estado: c.estado,
    grupo: c.grupo,
    tipo: c.tipo,
    vendedor: c.vendedor,
    lineas: c.lineas.length,
    productos: [...new Set(c.lineas.map((l) => l.sku || l.producto))],
    neto_antes: c.neto_antes,
    neto_despues: c.neto_despues,
    cambia_total: !!c.escrituras.totales,
    margen_antes: c.margen_antes,
    margen_despues: c.margen_despues,
    alerta: c.alerta,
  };
}

/* Texto para el historial de acciones de la cotización. */
export function detalleAccion(plan: CotizacionPlan, origen: string): string {
  const partes = plan.lineas.map((l) => {
    const cambios: string[] = [];
    if (l.precio_despues != null) cambios.push(`precio ${clp(l.precio_antes)} → ${clp(l.precio_despues)}`);
    if (l.costo_despues != null) cambios.push(`costo ${l.costo_antes == null ? 'vacío' : clp(l.costo_antes)} → ${clp(l.costo_despues)}`);
    return `${l.sku || l.producto}: ${cambios.join(', ')}`;
  });
  const total = plan.escrituras.totales ? ` Total neto ${clp(plan.neto_antes)} → ${clp(plan.neto_despues)}.` : '';
  return `Actualizó precios desde ${origen}: ${partes.join(' · ')}.${total}`;
}
