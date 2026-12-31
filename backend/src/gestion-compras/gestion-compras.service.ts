import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';
import { BsaleService } from '../bsale/bsale.service';
import { CotizacionAfectada, GestionComprasExtrasService, PedidoVivo } from './gestion-compras-extras.service';
import { Demanda, decisionesVigentes, repartirStock } from './reparto-stock';
import { clavesDeLineas, clavesDeProveedores, situacionDeLinea } from './consolidado';
import { situacionEnQuiebre } from './quiebres';

/* ── Gestión de compras (2026-10-16) ─────────────────────────────────────────
   Pedido de Ariel: "traer todas las cotizaciones adjudicadas (desde ahora en
   adelante) y gestionar el stock de los productos que debemos despachar:
   cantidad a despachar vs. la que tenemos en inventario y el porcentaje que
   tenemos (incluyendo cantidad) vs. lo que deberíamos tener para despachar al
   100 % la cotización".
   · Cotizaciones: estado Adjudicada con fecha_adjudicada desde INICIO (el día
     que nace el módulo; las anteriores no entran).
   · Por despachar: lo cotizado menos lo despachado en las guías registradas
     (leídas de Bsale: BsaleService.pendientePorProducto, el mismo cruce que el
     reporte de Trazabilidad).
   · Stock: productos.stock (el que se sincroniza desde Bsale).
   · (2026-12-30, pedido de Ariel) El stock se asigna SOLO a mano: `asignado` es
     lo que el usuario ingresó y `stock_libre` lo que queda del producto después
     de todas las asignaciones; `falta` = por despachar − asignado. Lo que hay
     que comprar (`por_comprar`, pestaña «Por comprar» y Consolidado) descuenta
     además el stock que sigue libre, por orden de adjudicación: no se manda a
     comprar lo que está en bodega. Ver reparto-stock.ts.
   · Sin SKU (transitorios) no hay stock que mirar: cuentan como por comprar.
   · Costo por producto (2026-10-23, pedido de Ariel): cada producto del
     detalle lleva el costo neto del catálogo (productos.costo, el mismo que
     usa «Por comprar»). Es el costo del PRODUCTO, no el que quedó guardado
     en la cotización: lo que no está en el catálogo sale sin costo.
   · producto_id (2026-10-23): el id del producto en el catálogo, para que el
     nombre abra Editar Producto en otra pestaña; null si no está en el catálogo.
   · Cruce con el catálogo (2026-10-23): por SKU y, para los ítems sin SKU, por
     nombre (el mismo criterio de la cotización). Un transitorio vive en el
     catálogo sin SKU y su ítem se guarda con SKU nulo: antes nunca calzaba y
     salía «sin costo» y sin enlace aunque estuviera en el catálogo (#5942).
     Si el nombre calza con un producto que sí tiene SKU, la fila toma ese SKU
     (stock y lista de compras por SKU). Dos productos con el mismo nombre: gana
     el que tiene SKU, luego el que tiene stock, luego el que tiene costo.
   · Cierre forzado (licitaciones.ciclo_cerrado, 2026-10-22): lo que quedó sin
     despachar ya no se despacha ni se compra. La cotización no toma stock, no
     entra en «Por comprar» y sale con estado «cerrada» (en la pantalla solo con
     el filtro Todas / Cierre forzado), con lo que quedó sin despachar y el
     monto con que se cerró (monto_forzado).
   · (2026-11-06, pedidos de Ariel) Cada cotización trae su N° de orden de
     compra (`oc`) y el filtro pública / particular vale también en «Por
     comprar»: cada producto lleva el desglose `por_tipo`. Cada fila lleva la
     `clave` del producto (la de «Por comprar»): con ella se guardan los
     proveedores elegidos (pestaña «Consolidado Compras») y los quiebres de
     stock declarados (pestaña «Quiebres de stock»); ver
     gestion-compras-extras.service.ts.
   · (2026-12-10, pedido de Ariel) «Por comprar» ya no lleva nada de las
     cotizaciones de tipo Particular (ni el consolidado ni los KPIs de compra):
     solo lo que falta para las entidades públicas. Las particulares siguen
     tomando stock en el reparto (es mercadería que sí sale) y se ven en
     Trazabilidad. Se retiró el desglose `por_tipo` y el filtro «Entidad». */

export const INICIO_GESTION_COMPRAS = '2026-10-16';

const clave = (sku: any, nombre: any) => String(sku || '').trim().toUpperCase() || `#${String(nombre || '').trim().toLowerCase()}`;
// Nombre normalizado para el cruce por nombre: sin espacios de más y sin distinguir mayúsculas.
const nombreNorm = (s: any) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
// Patrón para ilike(any): los caracteres que PostgREST usa como separadores pasan a comodín;
// el calce exacto se confirma después en memoria con nombreNorm.
const patronNombre = (s: string) => s.trim().replace(/[,{}"()\\]/g, '*');

type ProductoCatalogo = { id: number | null; sku: string; stock: number; costo: number; nombre: string };
// Clave del producto en el catálogo: el SKU o, si no tiene, su id.
const claveCatalogo = (p: ProductoCatalogo) => (p.sku ? p.sku.toUpperCase() : `#id:${p.id}`);
// Entre productos con el mismo nombre gana el que tiene SKU, luego el que tiene stock, luego el que tiene costo.
const mejorProducto = (a: ProductoCatalogo | undefined, b: ProductoCatalogo) => {
  if (!a) return b;
  const puntaje = (p: ProductoCatalogo) => (p.sku ? 4 : 0) + (p.stock > 0 ? 2 : 0) + (p.costo > 0 ? 1 : 0);
  return puntaje(b) > puntaje(a) ? b : a;
};
const hoyEnChile = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

@Injectable()
export class GestionComprasService {
  private readonly logger = new Logger(GestionComprasService.name);

  constructor(
    private supabase: SupabaseService,
    private bsale: BsaleService,
    private extras: GestionComprasExtrasService,
  ) {}

  async resumen(desdeIn?: string) {
    const db = this.supabase.getClient();
    const desdePedido = /^\d{4}-\d{2}-\d{2}$/.test(String(desdeIn || '')) ? String(desdeIn) : INICIO_GESTION_COMPRAS;
    const desde = desdePedido < INICIO_GESTION_COMPRAS ? INICIO_GESTION_COMPRAS : desdePedido;
    const avisos: string[] = [];

    // 1. Cotizaciones adjudicadas desde el inicio del módulo. (2026-12-30) Siempre
    // todas: el filtro «Adjudicadas desde» solo decide cuáles se devuelven. Si
    // no, el stock asignado a las que quedan fuera aparecería como libre.
    const { data: lics, error } = await db
      .from('licitaciones')
      .select('id, id_licitacion, nombre_entidad, rut_entidad, tipo_cliente, vendedor_nombre, vendedor_correo, creado_por, fecha_adjudicada, estado, total_sin_iva, ciclo_cerrado, monto_forzado')
      .eq('estado', 'Adjudicada')
      .gte('fecha_adjudicada', INICIO_GESTION_COMPRAS)
      .order('fecha_adjudicada', { ascending: true })
      .order('id', { ascending: true })
      .range(0, 5000);
    if (error) throw new BadRequestException(error.message);
    const cotizaciones = (lics || []) as any[];
    if (!cotizaciones.length) return this.conExtras(this.vacio(desde, avisos), desde);

    // 1b. N° de orden de compra de cada cotización (puede haber más de una).
    // (2026-11-09) Con su archivo: el ojo de la columna OC lo abre.
    const ocPorLic = new Map<number, string[]>();
    const ocDocsPorLic = new Map<number, { id: number; numero: string; bucket: string | null; path: string | null }[]>();
    const idsLic = cotizaciones.map((c) => Number(c.id));
    for (let i = 0; i < idsLic.length; i += 150) {
      const { data: ocs, error: eOc } = await db.from('licitacion_documentos').select('id, licitacion_id, numero, bucket, storage_path').eq('tipo', 'orden_compra').in('licitacion_id', idsLic.slice(i, i + 150)).order('id', { ascending: true }).range(0, 9999);
      if (eOc) { this.logger.warn(`Gestión de compras: no se pudieron leer las órdenes de compra: ${eOc.message}`); break; }
      for (const d of (ocs || []) as any[]) {
        const n = String(d.numero || '').trim();
        const docs = ocDocsPorLic.get(Number(d.licitacion_id)) || [];
        docs.push({ id: Number(d.id), numero: n, bucket: d.bucket || null, path: d.storage_path || null });
        ocDocsPorLic.set(Number(d.licitacion_id), docs);
        if (!n) continue;
        const l = ocPorLic.get(Number(d.licitacion_id)) || [];
        if (!l.includes(n)) l.push(n);
        ocPorLic.set(Number(d.licitacion_id), l);
      }
    }

    // 2. Cotizado vs. despachado por producto (guías leídas de Bsale).
    let filas: any[] = [];
    try {
      const r: any = await this.bsale.pendientePorProducto(cotizaciones.map((c) => Number(c.id)));
      if (r?.disponible === false) avisos.push(`No se pudo leer lo despachado en Bsale (${r.motivo}): se cuenta todo lo cotizado como por despachar.`);
      filas = r?.filas || [];
      if (r?.guias_no_encontradas?.length) avisos.push(`Guías que no se encontraron en Bsale o están anuladas (no descuentan lo despachado): ${r.guias_no_encontradas.slice(0, 15).join(', ')}${r.guias_no_encontradas.length > 15 ? '…' : ''}.`);
      if (r?.guias_omitidas) avisos.push(`Se omitieron ${r.guias_omitidas} guías por el tope de lectura: lo despachado puede estar incompleto.`);
    } catch (e: any) {
      this.logger.warn(`Gestión de compras: lo despachado no se pudo leer de Bsale: ${e?.message || e}`);
      avisos.push('No se pudo leer lo despachado en Bsale: se cuenta todo lo cotizado como por despachar.');
    }
    if (!filas.length) {
      // Sin Bsale: solo lo cotizado.
      const ids = cotizaciones.map((c) => Number(c.id));
      const { data: items } = await db.from('items_licitacion').select('licitacion_id, sku, producto, formato, cantidad').in('licitacion_id', ids).range(0, 50000);
      const porClave = new Map<string, any>();
      for (const it of (items || []) as any[]) {
        const k = `${it.licitacion_id}|${clave(it.sku, it.producto)}`;
        const f = porClave.get(k) || { licitacion_id: Number(it.licitacion_id), sku: String(it.sku || '').trim(), producto: String(it.producto || ''), formato: String(it.formato || ''), cotizada: 0, despachada: 0, en_cotizacion: true };
        f.cotizada += Number(it.cantidad || 0);
        porClave.set(k, f);
      }
      filas = [...porClave.values()].map((f) => ({ ...f, pendiente: f.cotizada }));
    }

    // 3. Stock y costo del catálogo: por SKU y, para los ítems sin SKU, por nombre.
    const aProducto = (p: any): ProductoCatalogo => ({ id: Number(p.id) || null, sku: String(p.sku || '').trim(), stock: Number(p.stock) || 0, costo: Number(p.costo) || 0, nombre: String(p.nombre || '') });
    const enCotizacion = filas.filter((f) => f.en_cotizacion !== false);
    const skus = [...new Set(enCotizacion.map((f) => String(f.sku || '').trim()).filter(Boolean))];
    const porSku = new Map<string, ProductoCatalogo>();
    for (let i = 0; i < skus.length; i += 200) {
      const { data, error: e2 } = await db.from('productos').select('id, sku, nombre, stock, costo').in('sku', skus.slice(i, i + 200));
      if (e2) throw new BadRequestException(e2.message);
      for (const p of (data || []) as any[]) {
        const k = String(p.sku || '').trim().toUpperCase();
        if (!porSku.has(k)) porSku.set(k, aProducto(p));
      }
    }
    const nombresSinSku = [...new Set(enCotizacion.filter((f) => !String(f.sku || '').trim()).map((f) => nombreNorm(f.producto)).filter(Boolean))];
    const porNombre = new Map<string, ProductoCatalogo>();
    for (let i = 0; i < nombresSinSku.length; i += 50) {
      const lote = nombresSinSku.slice(i, i + 50);
      const { data, error: e3 } = await db.from('productos').select('id, sku, nombre, stock, costo').ilikeAnyOf('nombre', lote.map(patronNombre));
      if (e3) throw new BadRequestException(e3.message);
      for (const p of (data || []) as any[]) {
        const n = nombreNorm(p.nombre);
        if (!lote.includes(n)) continue; // el comodín del patrón pudo traer de más: solo el calce exacto
        porNombre.set(n, mejorProducto(porNombre.get(n), aProducto(p)));
      }
    }
    const catalogoDe = (f: any): ProductoCatalogo | undefined => {
      const k = String(f.sku || '').trim().toUpperCase();
      return k ? porSku.get(k) : porNombre.get(nombreNorm(f.producto));
    };

    // 4. Reparto del stock: lo que asignó el usuario y, para saber qué comprar, el stock que sigue libre.
    const stockPorClave = new Map<string, number>();
    for (const p of [...porSku.values(), ...porNombre.values()]) stockPorClave.set(claveCatalogo(p), Math.max(0, p.stock));
    const repartos = await this.extras.repartos();
    const filasPorLic = new Map<number, any[]>();
    for (const f of enCotizacion) {
      const l = filasPorLic.get(Number(f.licitacion_id)) || [];
      l.push(f);
      filasPorLic.set(Number(f.licitacion_id), l);
    }
    const pendienteDe = (f: any) => Math.max(0, Number(f.pendiente ?? Number(f.cotizada || 0) - Number(f.despachada || 0)));
    const demandas: Demanda<any>[] = [];
    const despachado = new Map<string, number>(); // cotización|producto → unidades despachadas
    for (const c of cotizaciones) {
      if (c.ciclo_cerrado === true) continue; // cierre forzado: no toma stock
      for (const f of filasPorLic.get(Number(c.id)) || []) {
        const enCatalogo = catalogoDe(f);
        if (enCatalogo) {
          const llave = `${Number(c.id)}|${claveCatalogo(enCatalogo)}`;
          despachado.set(llave, (despachado.get(llave) || 0) + (Number(f.despachada) || 0));
        }
        if (enCatalogo && pendienteDe(f) > 0) demandas.push({ ref: f, licitacion_id: Number(c.id), clave: claveCatalogo(enCatalogo), pendiente: pendienteDe(f) });
      }
    }
    const reparto = repartirStock(demandas, stockPorClave, decisionesVigentes(repartos.porClave, despachado));
    const libre = new Map(stockPorClave);
    for (const d of demandas) libre.set(d.clave, Math.max(0, (libre.get(d.clave) || 0) - (reparto.get(d.ref)?.asignado || 0)));
    const conAsignacion = new Set(demandas.filter((d) => (reparto.get(d.ref)?.asignado || 0) > 0).map((d) => d.clave));
    const compras = new Map<string, any>();
    const claveCompraDe = new Map<any, string>(); // fila de salida → clave en «Por comprar»
    const salida: any[] = [];
    for (const c of cotizaciones) {
      if (String(c.fecha_adjudicada || '').slice(0, 10) < desde) continue; // fuera del filtro de fecha: ya tomó su stock
      const cerrada = c.ciclo_cerrado === true;
      const particular = /particular/i.test(String(c.tipo_cliente || ''));
      const productos = (filasPorLic.get(Number(c.id)) || []).map((f) => {
        const enCatalogo = catalogoDe(f);
        // Si calzó por nombre con un producto con SKU, la fila toma ese SKU.
        const sku = String(f.sku || '').trim() || enCatalogo?.sku || '';
        const k = enCatalogo ? claveCatalogo(enCatalogo) : '';
        const pendiente = pendienteDe(f);
        const asignado = reparto.get(f)?.asignado || 0;
        const falta = cerrada ? 0 : pendiente - asignado;
        const porComprar = cerrada ? 0 : pendiente - (reparto.get(f)?.cubierto || 0);
        const ck = k || clave('', f.producto);
        // (2026-12-10) Las cotizaciones de particulares no entran en «Por comprar» (sí toman stock).
        if (porComprar > 0 && !particular) {
          const e = compras.get(ck) || { sku, producto: enCatalogo?.nombre || String(f.producto || ''), producto_id: enCatalogo?.id ?? null, sin_sku: !sku, en_catalogo: !!enCatalogo, stock: enCatalogo ? enCatalogo.stock : null, costo: enCatalogo ? enCatalogo.costo : null, por_despachar: 0, falta: 0, cotizaciones: [] as number[], clave: ck, reparto_manual: !!k && conAsignacion.has(k) };
          e.falta += porComprar;
          if (!e.cotizaciones.includes(Number(c.id))) e.cotizaciones.push(Number(c.id));
          compras.set(ck, e);
        }
        const fila = {
          clave: ck,
          sku,
          producto: String(f.producto || '') || enCatalogo?.nombre || '',
          producto_id: enCatalogo?.id ?? null,
          formato: String(f.formato || ''),
          cotizado: Number(f.cotizada || 0),
          despachado: Number(f.despachada || 0),
          por_despachar: pendiente,
          stock: enCatalogo ? enCatalogo.stock : null,
          // (2026-12-30) Lo que queda del producto después de todas las asignaciones, y lo que el usuario asignó a esta cotización.
          stock_libre: enCatalogo ? libre.get(k) || 0 : null,
          asignado,
          falta, // por despachar que todavía no tiene stock asignado
          por_comprar: porComprar, // lo que ni lo asignado ni el stock libre alcanzan a cubrir
          costo: enCatalogo?.costo || null, // costo neto unitario del producto en el catálogo (el de «Por comprar»)
          sin_sku: !sku,
          en_catalogo: !!enCatalogo,
          cobertura: cerrada ? 0 : pendiente > 0 ? Math.round((asignado / pendiente) * 1000) / 10 : 100,
        };
        claveCompraDe.set(fila, ck);
        return fila;
      });
      const conPendiente = productos.filter((p) => p.por_despachar > 0);
      // Cerrada: lo que quedó sin despachar se informa, pero no cuenta como por despachar.
      const sinDespachar = conPendiente.reduce((a, p) => a + p.por_despachar, 0);
      const porDespachar = cerrada ? 0 : sinDespachar;
      const asignado = cerrada ? 0 : conPendiente.reduce((a, p) => a + p.asignado, 0);
      const cubiertos = cerrada ? 0 : conPendiente.filter((p) => p.falta <= 0).length;
      // Productos a los que les falta y tienen stock libre: esperan que alguien lo asigne.
      const porAsignar = cerrada ? 0 : conPendiente.filter((p) => p.falta > 0 && (p.stock_libre || 0) > 0).length;
      const cobertura = cerrada ? 0 : porDespachar > 0 ? Math.round((asignado / porDespachar) * 1000) / 10 : 100;
      const estado = !productos.length ? 'sin_items' : cerrada ? 'cerrada' : porDespachar === 0 ? 'despachada' : cobertura >= 100 ? 'lista' : asignado > 0 ? 'parcial' : porAsignar > 0 ? 'por_asignar' : 'sin_stock';
      salida.push({
        id: Number(c.id),
        codigo: c.id_licitacion || null,
        oc: (ocPorLic.get(Number(c.id)) || []).join(', '),
        ocs: ocDocsPorLic.get(Number(c.id)) || [],
        cliente: c.nombre_entidad || '',
        rut: c.rut_entidad || '',
        particular,
        vendedor: c.vendedor_nombre || c.vendedor_correo || c.creado_por || '',
        vendedor_correo: String(c.vendedor_correo || c.creado_por || '').trim().toLowerCase(),
        // (2026-12-10) Quien creó la cotización: el responsable del ticket de postventa levantado desde «Por comprar».
        creado_por: String(c.creado_por || '').trim().toLowerCase() || null,
        fecha_adjudicada: String(c.fecha_adjudicada || '').slice(0, 10),
        neto: Number(c.total_sin_iva) || 0,
        estado,
        cobertura,
        cerrada,
        monto_forzado: cerrada ? Number(c.monto_forzado) || 0 : null,
        unidades: { por_despachar: porDespachar, asignadas: asignado, faltan: porDespachar - asignado, sin_despachar: cerrada ? sinDespachar : 0 },
        productos_pendientes: cerrada ? 0 : conPendiente.length,
        productos_cubiertos: cubiertos,
        por_asignar: porAsignar,
        productos,
      });
    }
    // El total por despachar de cada SKU (en todas las cotizaciones) para la lista de compras.
    for (const cot of salida) for (const p of cot.productos) {
      if (cot.cerrada || cot.particular) continue; // lo que quedó sin despachar en una cerrada no se va a despachar; las particulares no van en «Por comprar»
      const e = compras.get(claveCompraDe.get(p) || clave(p.sku, p.producto));
      if (e) e.por_despachar += p.por_despachar;
    }
    const listaCompras = [...compras.values()]
      .map((e) => ({ ...e, valor_estimado: e.costo ? Math.round(e.costo * e.falta) : null }))
      .sort((a, b) => (b.valor_estimado || 0) - (a.valor_estimado || 0) || b.falta - a.falta);

    const enGestion = salida.filter((c) => c.estado !== 'despachada' && c.estado !== 'sin_items' && c.estado !== 'cerrada');
    const porDespacharTotal = enGestion.reduce((a, c) => a + c.unidades.por_despachar, 0);
    const asignadoTotal = enGestion.reduce((a, c) => a + c.unidades.asignadas, 0);
    return this.conExtras({
      inicio: INICIO_GESTION_COMPRAS,
      desde,
      actualizado_at: new Date().toISOString(),
      hoy: hoyEnChile(),
      kpis: {
        cotizaciones: enGestion.length,
        listas: enGestion.filter((c) => c.estado === 'lista').length,
        despachadas: salida.filter((c) => c.estado === 'despachada').length,
        cerradas: salida.filter((c) => c.estado === 'cerrada').length,
        cobertura: porDespacharTotal > 0 ? Math.round((asignadoTotal / porDespacharTotal) * 1000) / 10 : 100,
        unidades_por_despachar: porDespacharTotal,
        unidades_faltan: porDespacharTotal - asignadoTotal,
        unidades_por_comprar: listaCompras.reduce((a, e) => a + e.falta, 0),
        skus_por_comprar: listaCompras.length,
        valor_por_comprar: listaCompras.reduce((a, e) => a + (e.valor_estimado || 0), 0),
        sin_costo: listaCompras.filter((e) => !e.costo).length,
      },
      cotizaciones: salida.reverse(), // la más reciente arriba
      compras: listaCompras,
      avisos,
      // (2026-12-17) false = falta la migración 20261217_gestion_compras_reparto_stock.sql.
      reparto_listo: repartos.listo,
    }, desde);
  }

  /* (2026-12-08) Pedido de Ariel: el vendedor ve la sección Cotizaciones con
     SOLO sus cotizaciones (vendedor_correo, o creado_por si no hay). El stock
     libre descuenta lo asignado a todas las adjudicadas (la cobertura es la real);
     la lista de compras, los proveedores y los quiebres no van. */
  async resumenPropias(desdeIn: string | undefined, correo: string) {
    const r: any = await this.resumen(desdeIn);
    const yo = String(correo || '').trim().toLowerCase();
    const mias = yo ? (r.cotizaciones || []).filter((c: any) => String(c.vendedor_correo || '').trim().toLowerCase() === yo) : [];
    const enGestion = mias.filter((c: any) => c.estado !== 'despachada' && c.estado !== 'sin_items' && c.estado !== 'cerrada');
    const porDespachar = enGestion.reduce((a: number, c: any) => a + c.unidades.por_despachar, 0);
    const asignado = enGestion.reduce((a: number, c: any) => a + c.unidades.asignadas, 0);
    return {
      ...r,
      modo: 'propias',
      kpis: {
        ...r.kpis,
        cotizaciones: enGestion.length,
        listas: enGestion.filter((c: any) => c.estado === 'lista').length,
        despachadas: mias.filter((c: any) => c.estado === 'despachada').length,
        cerradas: mias.filter((c: any) => c.estado === 'cerrada').length,
        cobertura: porDespachar > 0 ? Math.round((asignado / porDespachar) * 1000) / 10 : 100,
        unidades_por_despachar: porDespachar,
        unidades_faltan: porDespachar - asignado,
        unidades_por_comprar: 0,
        skus_por_comprar: 0,
        valor_por_comprar: 0,
        sin_costo: 0,
      },
      cotizaciones: mias,
      compras: [],
      proveedores: [],
      quiebres: [],
    };
  }

  /* (2026-11-06) Suma al resumen los proveedores elegidos por producto y los
     quiebres de stock activos, con lo que cada uno tiene HOY por despachar.
     Un quiebre cuyas cotizaciones ya no tienen ese producto pendiente se
     cierra solo («cuando se despache, se elimine»); eso solo se decide con el
     resumen completo, para no confundir «despachado» con «fuera del filtro
     de fecha». (2026-12-30) Tampoco se cierra porque una cotización esté un
     momento «En espera» mientras la editan: ver quiebres.ts. */
  private async conExtras<T extends { cotizaciones: any[]; compras: any[] }>(r: T, desde: string) {
    const [proveedores, asignadas, activos, gestionados, retirosPedidos] = await Promise.all([this.extras.proveedores(), this.extras.asignaciones(), this.extras.quiebresActivos(), this.extras.pedidosGestionados(), this.extras.retirosDePedidos().catch(() => ({}))]);
    const porId = new Map<number, any>(r.cotizaciones.map((c) => [Number(c.id), c]));

    /* (2026-12-30) Un producto cotizado sin SKU que ya lo recibió: sus
       proveedores y sus líneas registradas lo siguen a la clave nueva. */
    for (const [vieja, nueva] of clavesDeProveedores(asignadas.porClave.keys(), r.cotizaciones)) {
      if (!(await this.extras.cambiarClaveProveedores(vieja, nueva))) continue;
      asignadas.porClave.set(nueva.clave, asignadas.porClave.get(vieja) || []);
      asignadas.porClave.delete(vieja);
    }
    for (const { linea, clave: nueva, sku } of clavesDeLineas(gestionados.pedidos, porId)) {
      if (await this.extras.cambiarClaveLinea(linea.licitacion_id, linea.clave, { clave: nueva, sku })) Object.assign(linea, { clave: nueva, sku: sku || null });
    }

    const idsProveedor = new Set(proveedores.map((p) => p.id));
    for (const e of r.compras) e.proveedores = (asignadas.porClave.get(e.clave) || []).filter((id) => idsProveedor.has(id));

    const completo = desde === INICIO_GESTION_COMPRAS;
    const esDelQuiebre = (q: { clave: string; sku: string; producto_id: number | null }, p: any) =>
      p.clave === q.clave || (!!q.sku && String(p.sku || '').toUpperCase() === q.sku.toUpperCase()) || (q.producto_id != null && p.producto_id === q.producto_id);
    const sinResumen = [...new Set(activos.quiebres.flatMap((q) => q.cotizaciones.map((c) => Number(c.id))).filter((id) => !porId.has(id)))];
    const estadosQuiebre = sinResumen.length ? await this.extras.estadosDeCotizaciones(sinResumen) : new Map<number, string>();
    const despachados: number[] = [];
    const quiebres: any[] = [];
    for (const q of activos.quiebres) {
      const cotizaciones = q.cotizaciones.map((c) => ({
        ...c,
        ...situacionEnQuiebre<any>(Number(c.pendiente) || 0, porId.get(Number(c.id)), estadosQuiebre.get(Number(c.id)), (p) => esDelQuiebre(q, p)),
      }));
      const pendiente = cotizaciones.reduce((a, c) => a + c.pendiente, 0);
      if (completo && pendiente <= 0) { despachados.push(q.id); continue; }
      quiebres.push({ ...q, cotizaciones, pendiente });
    }
    if (despachados.length) await this.extras.resolver(despachados, 'despachado', null);

    // Marca en el detalle y en «Por comprar» los productos con quiebre declarado.
    for (const c of r.cotizaciones) for (const p of c.productos) p.quiebre = quiebres.some((q) => esDelQuiebre(q, p));
    for (const e of r.compras) e.quiebre_id = quiebres.find((q) => esDelQuiebre(q, e))?.id ?? null;

    /* (2026-12-14) Reclamo de Ariel: «el consolidado se está separando
       inmediatamente sin que se dé el cierre por el botón». Cada pedido vivo
       (producto de «Por comprar» con proveedor × cotización a la que le falta)
       queda registrado; la pantalla muestra los registrados pendientes aunque
       ya no falte nada, y salen solo con «Pedido Gestionado». */
    let pedidos = gestionados.pedidos;
    if (gestionados.registro) {
      const vivos: PedidoVivo[] = [];
      for (const e of r.compras) {
        if (!e.proveedores?.length) continue;
        for (const cid of e.cotizaciones || []) {
          const p = porId.get(Number(cid))?.productos.find((x: any) => x.clave === e.clave);
          if (p && Number(p.por_comprar) > 0) vivos.push({ licitacion_id: Number(cid), clave: e.clave, sku: e.sku || '', producto: e.producto || '', cantidad: Number(p.por_comprar), proveedor_ids: [...e.proveedores] });
        }
      }
      pedidos = await this.extras.registrarPedidos(vivos, gestionados.pedidos).catch(() => gestionados.pedidos);
    }

    /* (2026-12-30) Pedido de Ariel: «cuando se actualiza una fila o se elimina
       una de la cotización, esta debe actualizarse en gestión de compra».
       · Pendiente y sin línea en la cotización (o cotización que ya no está
         adjudicada): no se muestra. El registro no se borra: si la línea vuelve
         a la cotización, vuelve al Consolidado.
       · Pendiente y la cotización ahora pide menos: baja a lo que pide.
       · Ya gestionada (el pedido al proveedor se hizo): se conserva y va
         marcada con `en_cotizacion`, para que la persona la corrija o la quite. */
    const fuera = [...new Set(pedidos.map((p) => p.licitacion_id).filter((id) => !porId.has(id)))];
    const estados = fuera.length ? await this.extras.estadosDeCotizaciones(fuera) : new Map<number, string>();
    const alDia: typeof pedidos = [];
    for (const p of pedidos) {
      const s = situacionDeLinea(p, porId, estados);
      if (p.estado === 'pendiente' && s.en_cotizacion !== 'si') continue;
      if (s.tope != null && (await this.extras.bajarCantidadLinea(p.licitacion_id, p.clave, s.tope))) p.cantidad = s.tope;
      alDia.push({ ...p, en_cotizacion: s.en_cotizacion });
    }
    pedidos = alDia;

    return {
      ...r, proveedores, proveedores_listo: asignadas.listo, quiebres, quiebres_listo: activos.listo,
      // Compatibilidad: solo los gestionados (pantallas abiertas con la versión anterior).
      pedidos_gestionados: pedidos.filter((p) => p.estado === 'gestionado' && !p.eliminado_at),
      pedidos_gestionados_listo: gestionados.listo,
      // (2026-12-14) Todos los registrados, pendientes y gestionados; `pedidos_registro` = la migración 20261214 está aplicada.
      pedidos,
      pedidos_registro: gestionados.registro,
      // (2026-12-30) false = falta la migración 20261230_gestion_compras_edicion.sql.
      pedidos_edicion: gestionados.edicion,
      // (2026-12-17) Retiros de Despachos y choferes asignados a cada pedido numerado (N° → retiros).
      retiros_pedidos: retirosPedidos,
    };
  }

  /* Declara el quiebre de stock de un producto: busca en el resumen completo
     las cotizaciones que lo tienen por despachar y avisa a sus vendedores. */
  async declararQuiebre(body: any, file: Express.Multer.File | undefined, email: string) {
    const claveProducto = String(body?.clave || '').trim();
    if (!claveProducto) throw new BadRequestException('Elige el producto con quiebre de stock.');
    const r = await this.resumen();
    const porCot = new Map<number, CotizacionAfectada>();
    let producto: { clave: string; sku: string; producto: string; producto_id: number | null } | null = null;
    for (const c of r.cotizaciones as any[]) {
      if (c.cerrada) continue;
      for (const p of c.productos) {
        if (p.clave !== claveProducto || !(p.por_despachar > 0)) continue;
        if (!producto) producto = { clave: p.clave, sku: p.sku || '', producto: p.producto || '', producto_id: p.producto_id ?? null };
        const previo = porCot.get(c.id);
        porCot.set(c.id, { id: c.id, codigo: c.codigo, cliente: c.cliente, vendedor: c.vendedor, vendedor_correo: c.vendedor_correo, pendiente: (previo?.pendiente || 0) + p.por_despachar });
      }
    }
    if (!producto) throw new BadRequestException('Ese producto ya no tiene unidades por despachar en las cotizaciones adjudicadas.');
    return this.extras.declarar(body, file, email, [...porCot.values()], producto);
  }

  private vacio(desde: string, avisos: string[]) {
    return {
      inicio: INICIO_GESTION_COMPRAS, desde, actualizado_at: new Date().toISOString(), hoy: hoyEnChile(),
      kpis: { cotizaciones: 0, listas: 0, despachadas: 0, cerradas: 0, cobertura: 100, unidades_por_despachar: 0, unidades_faltan: 0, unidades_por_comprar: 0, skus_por_comprar: 0, valor_por_comprar: 0, sin_costo: 0 },
      cotizaciones: [], compras: [], avisos,
    };
  }
}
