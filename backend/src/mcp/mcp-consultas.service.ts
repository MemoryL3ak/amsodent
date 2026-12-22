import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';
import { LicitacionesService } from '../licitaciones/licitaciones.service';
import { ReporteriaService } from '../reporteria/reporteria.service';
import type { ConfigConstructor } from '../reporteria/reporteria.service';
import { VISTAS, VISTAS_POR_ID, columnasVisibles } from '../reporteria/vistas';
import { columnasCosto, costoDeLista } from '../productos/costos';
import { variantesRutFicha } from '../bsale/bsale-giros';
import { Acceso, soloClientesDe, soloCotizacionesDe, soloFacturasDe, verCostos } from './mcp.acceso';
import { TIPOS_CUENTA, TIPOS_FACTURA, cuentasDeCotizacion, estadoDeFactura } from './cuentas-facturas';
import { urlPlataforma } from './mcp.config';

/* ============================================================================
   Conector de Claude · consultas (2026-12-17)
   ----------------------------------------------------------------------------
   SOLO LECTURA: en este archivo no hay ni debe haber un insert, update, upsert
   o delete. Cada consulta recibe el acceso de la persona y lo aplica en la
   base, no después.
============================================================================ */

export type Pagina = { pagina?: number; limite?: number };

const COLS_COTIZACION =
  'id, id_licitacion, nombre, fecha, estado, nombre_entidad, rut_entidad, tipo_cliente, tipo_compra, comuna, region, total_sin_iva, total_con_iva, vendedor_nombre, creado_por, fecha_adjudicada, estado_entrega';

/** Texto seguro para un filtro `or` de PostgREST, donde , ( ) " \ y * son sintaxis. */
export function textoFiltro(v: unknown): string {
  return String(v ?? '').replace(/[,()"\\*%]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
}

/** Coincidencia exacta sin distinguir mayúsculas: sin comodines. */
const exacto = (v: string) => v.replace(/[\\%_]/g, '\\$&');

const hoyChile = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago' }).format(new Date());
const dia = (v: any) => (v ? String(v).slice(0, 10) : null);
const plata = (v: any) => (v == null || v === '' ? null : Math.round(Number(v)));

@Injectable()
export class McpConsultasService {
  private readonly logger = new Logger('ConectorClaude');

  constructor(
    private supabase: SupabaseService,
    private licitaciones: LicitacionesService,
    private reporteria: ReporteriaService,
  ) {}

  private get db() {
    return this.supabase.getClient();
  }

  private revisar(error: any) {
    if (!error) return;
    // El detalle de la base queda en nuestro registro; a Claude no le sirve.
    this.logger.error(`Consulta: ${error.message}`);
    throw new ServiceUnavailableException('La plataforma no pudo completar la consulta. Intenta de nuevo en un momento.');
  }

  /** Pide una fila de más para saber si hay otra página sin contar la tabla. */
  private rango({ pagina = 1, limite = 20 }: Pagina) {
    const desde = (pagina - 1) * limite;
    return { desde, hasta: desde + limite, limite, pagina };
  }

  private paginar<T>(filas: T[], r: { limite: number; pagina: number }) {
    const hayMas = filas.length > r.limite;
    return { resultados: filas.slice(0, r.limite), pagina: r.pagina, hay_mas: hayMas };
  }

  /* ── Cotizaciones ─────────────────────────────────────────────────────── */

  private cotizacion(l: any) {
    return {
      id: l.id,
      n_cotizacion: l.id_licitacion,
      nombre: l.nombre,
      fecha: dia(l.fecha),
      estado: l.estado,
      cliente: l.nombre_entidad,
      rut: l.rut_entidad,
      tipo_cliente: l.tipo_cliente,
      tipo_compra: l.tipo_compra,
      comuna: l.comuna,
      region: l.region,
      total_neto: plata(l.total_sin_iva),
      total_con_iva: plata(l.total_con_iva),
      vendedor: l.vendedor_nombre || l.creado_por,
      vendedor_correo: l.creado_por,
      fecha_adjudicada: dia(l.fecha_adjudicada),
      estado_entrega: l.estado_entrega,
      enlace: `${urlPlataforma()}/detalle/${l.id}`,
    };
  }

  async buscarCotizaciones(
    a: Acceso,
    f: Pagina & { texto?: string; rut?: string; estado?: string; vendedor?: string; desde?: string; hasta?: string },
  ) {
    const r = this.rango(f);
    let q = this.db.from('licitaciones').select(COLS_COTIZACION);
    const propio = soloCotizacionesDe(a);
    if (propio) q = q.ilike('creado_por', exacto(propio));
    const texto = textoFiltro(f.texto);
    if (texto) {
      const campos = ['nombre', 'nombre_entidad', 'id_licitacion'].map((c) => `${c}.ilike.%${texto}%`);
      if (/^\d{1,9}$/.test(texto)) campos.push(`id.eq.${texto}`);
      q = q.or(campos.join(','));
    }
    if (f.rut) q = q.in('rut_entidad', this.ruts(f.rut));
    if (f.estado) q = q.ilike('estado', exacto(f.estado.trim()));
    const vendedor = textoFiltro(f.vendedor);
    if (vendedor) q = q.or(`vendedor_nombre.ilike.%${vendedor}%,creado_por.ilike.%${vendedor}%`);
    if (f.desde) q = q.gte('fecha', f.desde);
    if (f.hasta) q = q.lte('fecha', f.hasta);
    const { data, error } = await q.order('id', { ascending: false }).range(r.desde, r.hasta);
    this.revisar(error);
    return {
      ...(propio ? { alcance: 'Solo las cotizaciones de esta persona.' } : {}),
      ...this.paginar((data || []).map((l) => this.cotizacion(l)), r),
    };
  }

  private ruts(rut: string): string[] {
    const v = variantesRutFicha(rut);
    if (!v.length) throw new BadRequestException(`«${rut}» no es un RUT válido.`);
    return v;
  }

  async verCotizacion(a: Acceso, numero: string) {
    const clave = String(numero).trim().replace(/^#/, '');
    const buscar = async (columna: 'id' | 'id_licitacion', valor: string) => {
      let q = this.db
        .from('licitaciones')
        .select(`${COLS_COTIZACION}, condicion_venta, tiempo_entrega, contacto, email, telefono, direccion, observaciones, flete_estimado, flete_por_pagar, retiro_en_local, ciclo_cerrado, motivo_perdida, estado_envio`);
      q = columna === 'id' ? q.eq('id', valor) : q.ilike('id_licitacion', exacto(valor));
      const propio = soloCotizacionesDe(a);
      if (propio) q = q.ilike('creado_por', exacto(propio));
      const { data, error } = await q.order('id', { ascending: false }).limit(1);
      this.revisar(error);
      return (data?.[0] as any) || null;
    };
    const l = (/^\d{1,9}$/.test(clave) ? await buscar('id', clave) : null) || (await buscar('id_licitacion', clave));
    if (!l) throw new NotFoundException(`No hay una cotización «${clave}» entre las que puede ver esta persona.`);

    const costos = verCostos(a);
    const [items, docs] = await Promise.all([
      this.db
        .from('items_licitacion')
        .select(`orden, sku, producto, formato, categoria, cantidad, valor_unitario, total, observacion${costos ? ', costo' : ''}`)
        .eq('licitacion_id', l.id)
        .order('orden', { ascending: true })
        .limit(500),
      this.db
        .from('licitacion_documentos')
        .select('id, tipo, numero, monto, fecha_oc, fecha_factura, created_at, pagada, fecha_pago, empresa_despacho, n_seguimiento')
        .eq('licitacion_id', l.id)
        .order('id', { ascending: true })
        .limit(300),
    ]);
    this.revisar(items.error);
    this.revisar(docs.error);

    return {
      ...this.cotizacion(l),
      condicion_venta: l.condicion_venta,
      tiempo_entrega: l.tiempo_entrega,
      contacto: { nombre: l.contacto, correo: l.email, telefono: l.telefono, direccion: l.direccion },
      flete_neto: plata(l.flete_estimado),
      flete_por_pagar: Boolean(l.flete_por_pagar),
      retiro_en_local: Boolean(l.retiro_en_local),
      estado_envio: l.estado_envio,
      ciclo_cerrado: Boolean(l.ciclo_cerrado),
      motivo_perdida: l.motivo_perdida,
      observaciones: l.observaciones,
      productos: (items.data || []).map((i: any) => ({
        sku: i.sku,
        producto: i.producto,
        formato: i.formato,
        categoria: i.categoria,
        cantidad: Number(i.cantidad) || 0,
        precio_unitario_neto: plata(i.valor_unitario),
        total_neto: plata(i.total ?? Number(i.cantidad || 0) * Number(i.valor_unitario || 0)),
        ...(costos ? { costo_unitario_neto: plata(i.costo) } : {}),
        ...(i.observacion ? { observacion: i.observacion } : {}),
      })),
      documentos: (docs.data || []).map((d: any) => {
        // Notas y multas se guardan con IVA; el resto, neto.
        const conIva = ['nota_credito', 'nota_debito', 'multa'].includes(d.tipo);
        return {
          tipo: d.tipo,
          numero: d.numero,
          fecha: dia(d.fecha_factura || d.fecha_oc || d.created_at),
          ...(d.monto == null ? {} : conIva ? { monto_con_iva: plata(d.monto) } : { monto_neto: plata(d.monto), monto_con_iva: Math.round(Number(d.monto) * 1.19) }),
          ...(TIPOS_FACTURA.includes(d.tipo) ? { marcada_pagada: Boolean(d.pagada), fecha_pago: dia(d.fecha_pago) } : {}),
          ...(d.tipo === 'guia_despacho' ? { transporte: d.empresa_despacho, n_seguimiento: d.n_seguimiento } : {}),
        };
      }),
    };
  }

  /* ── Clientes ─────────────────────────────────────────────────────────── */

  private cliente(a: Acceso, c: any) {
    return {
      id: c.id,
      rut: c.rut,
      nombre: c.nombre,
      tipo_cliente: c.tipo_cliente,
      region: c.region,
      comuna: c.comuna,
      direccion: c.direccion,
      contacto: c.contacto,
      correo: c.email,
      telefono: c.telefono,
      condicion_venta: c.condiciones_venta,
      // En la plataforma, de quién es cada cliente solo lo ve administración.
      ...(a.esAdmin ? { vendedor_asignado: c.vendedor_asignado } : {}),
      enlace: `${urlPlataforma()}/clientes/${c.id}`,
    };
  }

  private consultaClientes(a: Acceso, extra = '') {
    const q = this.db
      .from('clientes')
      .select(`id, rut, nombre, tipo_cliente, region, comuna, direccion, contacto, email, telefono, condiciones_venta, vendedor_asignado${extra}`);
    const cartera = soloClientesDe(a);
    return cartera ? q.ilike('vendedor_asignado', exacto(cartera)) : q;
  }

  async buscarClientes(a: Acceso, f: Pagina & { texto?: string; rut?: string; comuna?: string }) {
    const r = this.rango(f);
    let q = this.consultaClientes(a);
    if (f.rut) q = q.in('rut', this.ruts(f.rut));
    const texto = textoFiltro(f.texto);
    if (texto) q = q.or(['nombre', 'contacto', 'email'].map((c) => `${c}.ilike.%${texto}%`).join(','));
    const comuna = textoFiltro(f.comuna);
    if (comuna) q = q.ilike('comuna', `%${comuna}%`);
    const { data, error } = await q.order('nombre', { ascending: true }).order('id', { ascending: true }).range(r.desde, r.hasta);
    this.revisar(error);
    return {
      ...(soloClientesDe(a) ? { alcance: 'Solo los clientes de la cartera de esta persona.' } : {}),
      ...this.paginar((data || []).map((c) => this.cliente(a, c)), r),
    };
  }

  async verCliente(a: Acceso, rut: string) {
    const { data, error } = await this.consultaClientes(a, ', giros, credito_habilitado, credito_monto, credito_dias, created_at')
      .in('rut', this.ruts(rut))
      .order('created_at', { ascending: true })
      .limit(1);
    this.revisar(error);
    const c = data?.[0] as any;
    if (!c) throw new NotFoundException(`No hay un cliente con RUT ${rut} entre los que puede ver esta persona.`);

    const propio = soloCotizacionesDe(a);
    let qCot = this.db.from('licitaciones').select(COLS_COTIZACION).in('rut_entidad', this.ruts(rut));
    if (propio) qCot = qCot.ilike('creado_por', exacto(propio));
    const [contactos, cotizaciones, mora] = await Promise.all([
      this.db.from('cliente_contactos').select('nombre, cargo, email, telefono').eq('cliente_id', c.id).order('orden', { ascending: true }).limit(50),
      qCot.order('id', { ascending: false }).limit(1000),
      this.licitaciones.estadoBloqueoCliente(c.rut, c.tipo_cliente),
    ]);
    this.revisar(contactos.error);
    this.revisar(cotizaciones.error);

    const porEstado: Record<string, { cantidad: number; total_con_iva: number }> = {};
    for (const l of (cotizaciones.data || []) as any[]) {
      const e = (porEstado[l.estado || 'Sin estado'] ||= { cantidad: 0, total_con_iva: 0 });
      e.cantidad += 1;
      e.total_con_iva += plata(l.total_con_iva) || 0;
    }
    return {
      ...this.cliente(a, c),
      giros: c.giros || [],
      credito: c.credito_habilitado ? { monto: plata(c.credito_monto), dias: c.credito_dias } : null,
      contactos: contactos.data || [],
      cobranza: {
        bloqueado_para_cotizar: mora.bloqueado,
        dias_de_atraso: mora.diasAtrasoMax,
        facturas_vencidas_neto: plata(mora.montoVencido),
      },
      cotizaciones: {
        ...(propio ? { alcance: 'Solo las cotizaciones de esta persona.' } : {}),
        por_estado: porEstado,
        ultimas: ((cotizaciones.data || []) as any[]).slice(0, 10).map((l) => this.cotizacion(l)),
      },
    };
  }

  /* ── Productos y stock ────────────────────────────────────────────────── */

  private filtrarProductos(q: any, f: { texto?: string; marca?: string; categoria?: string }) {
    // Cada palabra tiene que aparecer en alguna parte: «guante nitrilo m».
    for (const palabra of textoFiltro(f.texto).split(' ').filter(Boolean).slice(0, 6)) {
      q = q.or(['sku', 'nombre', 'marca', 'formato', 'codigo_barra'].map((c) => `${c}.ilike.%${palabra}%`).join(','));
    }
    const marca = textoFiltro(f.marca);
    if (marca) q = q.ilike('marca', `%${marca}%`);
    const categoria = textoFiltro(f.categoria);
    if (categoria) q = q.ilike('categoria', `%${categoria}%`);
    return q;
  }

  async buscarProductos(a: Acceso, f: Pagina & { texto?: string; marca?: string; categoria?: string }) {
    const r = this.rango(f);
    const costos = verCostos(a);
    const columnas = costos ? `, ${await columnasCosto(this.db)}` : '';
    const base = this.db
      .from('productos')
      .select(`id, sku, nombre, marca, categoria, formato, estado, lista1, lista2, lista3, stock, precio_actualizado_at${columnas}`);
    const { data, error } = await this.filtrarProductos(base, f).order('nombre', { ascending: true }).order('id', { ascending: true }).range(r.desde, r.hasta);
    this.revisar(error);
    return this.paginar(
      (data || []).map((p: any) => ({
        sku: p.sku,
        nombre: p.nombre,
        marca: p.marca,
        categoria: p.categoria,
        formato: p.formato,
        estado: p.estado,
        precios_netos: { lista_1: plata(p.lista1), lista_2: plata(p.lista2), lista_3: plata(p.lista3) },
        // Costo 1 = el de la lista 1; costo 2 = el de las listas 2 y 3 (sin uno propio, vale el 1).
        ...(costos ? { costo_neto: plata(p.costo), ...('costo2' in p ? { costo_2_neto: plata(costoDeLista(p, 2)) } : {}) } : {}),
        precio_actualizado: dia(p.precio_actualizado_at),
        stock_total: Number(p.stock) || 0,
      })),
      r,
    );
  }

  async consultarStock(f: Pagina & { texto?: string; marca?: string; categoria?: string; solo_bajo_minimo?: boolean }) {
    const r = this.rango(f);
    const base = () => this.db.from('productos').select('id, sku, nombre, marca, formato, stock, stock_minimo');
    let filas: any[];
    let nota: string | undefined;
    if (f.solo_bajo_minimo) {
      // PostgREST no compara dos columnas: se traen los que tienen mínimo y se filtra aquí.
      const conMinimo: any[] = [];
      for (let desde = 0; desde < 20_000; desde += 1000) {
        const { data, error } = await this.filtrarProductos(base(), f).gt('stock_minimo', 0).order('nombre', { ascending: true }).order('id', { ascending: true }).range(desde, desde + 999);
        this.revisar(error);
        conMinimo.push(...(data || []));
        if ((data || []).length < 1000) break;
      }
      // Sin mínimos definidos, «0 resultados» no significa que no falte nada.
      if (!conMinimo.length) nota = 'Ninguno de los productos consultados tiene stock mínimo definido en Inventario, así que no se puede saber cuáles están bajo el mínimo.';
      filas = conMinimo.filter((p: any) => Number(p.stock || 0) < Number(p.stock_minimo)).slice(r.desde, r.hasta + 1);
    } else {
      const { data, error } = await this.filtrarProductos(base(), f).order('stock', { ascending: false, nullsFirst: false }).order('id', { ascending: true }).range(r.desde, r.hasta);
      this.revisar(error);
      filas = data || [];
    }
    const { resultados, ...pagina } = this.paginar(filas, r);
    const porProducto = new Map<number, Record<string, number>>();
    if (resultados.length) {
      const [sucursales, stock] = await Promise.all([
        this.db.from('inventario_sucursales').select('id, nombre'),
        this.db.from('inventario_stock_sucursales').select('producto_id, sucursal_id, stock').in('producto_id', resultados.map((p) => p.id)),
      ]);
      this.revisar(sucursales.error);
      this.revisar(stock.error);
      const nombres = new Map((sucursales.data || []).map((s: any) => [Number(s.id), String(s.nombre)]));
      for (const s of (stock.data || []) as any[]) {
        const fila = porProducto.get(Number(s.producto_id)) || {};
        fila[nombres.get(Number(s.sucursal_id)) || `Sucursal ${s.sucursal_id}`] = Number(s.stock) || 0;
        porProducto.set(Number(s.producto_id), fila);
      }
    }
    return {
      ...pagina,
      ...(nota ? { nota } : {}),
      resultados: resultados.map((p: any) => ({
        sku: p.sku,
        nombre: p.nombre,
        marca: p.marca,
        formato: p.formato,
        stock_total: Number(p.stock) || 0,
        stock_minimo: p.stock_minimo == null ? null : Number(p.stock_minimo),
        por_sucursal: porProducto.get(Number(p.id)) || {},
      })),
    };
  }

  /* ── Facturas por cobrar ──────────────────────────────────────────────── */

  async facturasPorCobrar(a: Acceso, f: Pagina & { cliente?: string; rut?: string; situacion?: 'vencidas' | 'por_vencer' | 'todas' }) {
    const r = this.rango(f);
    const propio = soloFacturasDe(a);
    const cliente = textoFiltro(f.cliente);
    const lics: any[] = [];
    for (let desde = 0; desde < 20_000; desde += 1000) {
      let q = this.db
        .from('licitaciones')
        .select('id, id_licitacion, nombre_entidad, rut_entidad, total_con_iva, total_sin_iva, creado_por, vendedor_nombre, condicion_venta, tipo_cliente, ciclo_cerrado')
        .eq('estado', 'Adjudicada');
      if (propio) q = q.ilike('creado_por', exacto(propio));
      if (cliente) q = q.ilike('nombre_entidad', `%${cliente}%`);
      if (f.rut) q = q.in('rut_entidad', this.ruts(f.rut));
      const { data, error } = await q.order('id', { ascending: true }).range(desde, desde + 999);
      this.revisar(error);
      lics.push(...(data || []));
      if ((data || []).length < 1000) break;
    }

    const docsDe = new Map<number, any[]>();
    for (let i = 0; i < lics.length; i += 200) {
      const ids = lics.slice(i, i + 200).map((l) => l.id);
      for (let desde = 0; desde < 20_000; desde += 1000) {
        const { data, error } = await this.db
          .from('licitacion_documentos')
          .select('id, licitacion_id, tipo, numero, monto, deriva_de_id, fecha_factura, created_at, pagada, cuotas_total, comision_pago, bsale_id')
          .in('licitacion_id', ids)
          .in('tipo', TIPOS_CUENTA)
          .order('id', { ascending: true })
          .range(desde, desde + 999);
        this.revisar(error);
        for (const d of (data || []) as any[]) {
          const lista = docsDe.get(Number(d.licitacion_id));
          if (lista) lista.push(d);
          else docsDe.set(Number(d.licitacion_id), [d]);
        }
        if ((data || []).length < 1000) break;
      }
    }

    const hoy = hoyChile();
    const situacion = f.situacion || 'todas';
    const filas: any[] = [];
    for (const l of lics) {
      for (const { factura, cuenta } of cuentasDeCotizacion(l, docsDe.get(Number(l.id)) || []).values()) {
        const e = estadoDeFactura(factura, cuenta, l, hoy);
        if (e.saldo <= 0 || e.estado === 'Pagada' || e.estado.startsWith('Anulada')) continue;
        const atraso = e.dias_restantes != null && e.dias_restantes < 0 ? -e.dias_restantes : 0;
        if (situacion === 'vencidas' && !atraso) continue;
        if (situacion === 'por_vencer' && atraso) continue;
        filas.push({
          n_factura: factura.numero,
          cliente: l.nombre_entidad,
          rut: l.rut_entidad,
          n_cotizacion: l.id_licitacion,
          cotizacion_id: l.id,
          fecha_factura: dia(factura.fecha_factura),
          vencimiento: e.vencimiento,
          dias_de_atraso: atraso,
          estado: e.estado,
          total_con_iva: cuenta.base,
          saldo_con_iva: e.saldo,
          vendedor: l.vendedor_nombre || l.creado_por,
        });
      }
    }
    filas.sort((x, y) => y.dias_de_atraso - x.dias_de_atraso || y.saldo_con_iva - x.saldo_con_iva);
    const vencidas = filas.filter((x) => x.dias_de_atraso > 0);
    const suma = (xs: any[]) => xs.reduce((s, x) => s + x.saldo_con_iva, 0);
    return {
      ...(propio ? { alcance: 'Solo facturas de las cotizaciones de esta persona.' } : {}),
      al_dia: hoy,
      totales: {
        facturas: filas.length,
        saldo_con_iva: suma(filas),
        vencidas: vencidas.length,
        saldo_vencido_con_iva: suma(vencidas),
      },
      ...this.paginar(filas.slice(r.desde, r.hasta + 1), r),
    };
  }

  /* ── Mercado Público ──────────────────────────────────────────────────── */

  async procesosMercadoPublico(f: Pagina & { texto?: string; situacion?: 'disponibles' | 'tomados' | 'todos' }) {
    const r = this.rango(f);
    let q = this.db.from('licitaciones_disponibles').select('id_licitacion, nombre, datos, cargada, tomada_por, no_aplica, cerrada, created_at');
    const texto = textoFiltro(f.texto);
    if (texto) q = q.or(`id_licitacion.ilike.%${texto}%,nombre.ilike.%${texto}%,datos->>organismo.ilike.%${texto}%`);
    const situacion = f.situacion || 'disponibles';
    if (situacion !== 'todos') {
      q = q.not('cargada', 'is', true).not('no_aplica', 'is', true).not('cerrada', 'is', true);
      q = situacion === 'tomados' ? q.not('tomada_por', 'is', null) : q.is('tomada_por', null);
    }
    const { data, error } = await q.order('created_at', { ascending: false }).order('id', { ascending: false }).range(r.desde, r.hasta);
    this.revisar(error);
    return this.paginar(
      (data || []).map((p: any) => ({
        codigo: p.id_licitacion,
        nombre: p.nombre,
        organismo: p.datos?.organismo ?? null,
        tipo: p.datos?.tipo ?? null,
        region: p.datos?.region ?? null,
        monto: p.datos?.monto ?? null,
        cierre: p.datos?.cierre ?? null,
        tomado_por: p.tomada_por,
        ya_cotizado: Boolean(p.cargada),
        no_aplica: Boolean(p.no_aplica),
        cerrado: Boolean(p.cerrada),
        ficha: p.datos?.url_ficha ?? null,
      })),
      r,
    );
  }

  /* ── Reportería ───────────────────────────────────────────────────────── */

  catalogoReportes(a: Acceso) {
    return VISTAS.map((v) => ({
      origen: v.id,
      nombre: v.nombre,
      descripcion: v.descripcion,
      cada_fila_es: v.grano,
      columnas: columnasVisibles(v, a.rol).map((c) => ({ nombre: c.nombre, etiqueta: c.etiqueta, tipo: c.tipo, ...(c.descripcion ? { nota: c.descripcion } : {}) })),
    }));
  }

  async generarReporte(
    a: Acceso,
    f: {
      origen: string;
      columnas?: string[];
      filtros?: ConfigConstructor['filtros'];
      agrupar?: string[];
      agregaciones?: ConfigConstructor['agregaciones'];
      ordenar_por?: string;
      descendente?: boolean;
      limite?: number;
    },
  ) {
    // Solo vistas de negocio. Las tablas crudas (sueldos incluidos) y el SQL
    // libre de Reportería no salen por el conector, ni siquiera a administración.
    const vista = Object.hasOwn(VISTAS_POR_ID, f.origen) ? VISTAS_POR_ID[f.origen] : null;
    if (!vista) throw new BadRequestException('Ese origen no existe. Usa uno de catalogo_reportes.');
    if (f.ordenar_por) {
      const validas = new Set([
        ...columnasVisibles(vista, a.rol).map((c) => c.nombre),
        ...(f.agregaciones || []).map((x) => `${x.funcion}_${x.campo === '*' ? 'filas' : x.campo}`),
      ]);
      if (!validas.has(f.ordenar_por)) throw new ForbiddenException(`No se puede ordenar por «${f.ordenar_por}».`);
    }
    const limite = f.limite || 100;
    const res = await this.reporteria.ejecutarConstructor(
      {
        tabla: vista.id,
        columnas: f.columnas,
        filtros: f.filtros,
        agrupar: f.agrupar,
        agregaciones: f.agregaciones,
        ordenarPor: f.ordenar_por,
        ordenDesc: f.descendente,
        limite,
      },
      a.rol,
    );
    return { origen: vista.nombre, filas: res.filas, posiblemente_incompleto: res.filas.length >= limite };
  }
}
