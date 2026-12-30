import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { createHash } from 'crypto';
import { SupabaseService } from '../supabase/supabase.service';
import { InventarioService, Sucursal } from '../inventario/inventario.service';
import { BsaleFacturacionService } from './bsale-facturacion.service';
import { BsaleDespachosService } from './bsale-despachos.service';
import { LotesService, MIGRACION_LOTES, fechaCorta, fechaValida, normLote } from '../inventario/lotes.service';
import { esRolAdmin, permisosEfectivos } from '../auth/permisos';
// Solo la regla (sin dependencias): ProductosModule ya importa a BsaleModule, no al revés.
import { columnasCosto } from '../productos/costos';
import { filtroExacto, filtroParecido, skuMarcaUtil, unirPorCalce } from '../productos/sku-marca';
import { costoMayor, mensajeCostoMayor } from '../productos/costos-recepcion';
import { MIGRACION_EDICION_RECEPCION, edicionesDe, prepararCorreccion, puedeDejarLote, registroEdicion, totalCosto } from './recepcion-edicion';

/* ============================================================================
   Recepción de stock (la de Bsale) — 2026-11-06
   ----------------------------------------------------------------------------
   Pedido de Ariel: "módulo recepción de Bsale" (antes: «crear módulo
   Recepción, el cual sirve para cargar stock. El stock se carga según Guía,
   Factura, Despacho interno o sin documentos asociados»).

   Es la «Recepción de stock» de Bsale hecha desde la plataforma: se elige la
   sucursal, con qué documento llegó la mercadería (guía, factura, despacho
   interno o sin documento) y las líneas (producto, cantidad, costo neto
   unitario). Bsale es la verdad del stock, así que la recepción se crea ALLÁ
   (POST /v1/stocks/receptions.json) y, cuando Bsale la acepta, las unidades
   se suman al inventario de la sucursal (movimiento «entrada» del libro, con
   el costo): la próxima sincronización no encuentra diferencias.

   Dos pasos, como el resto de las escrituras en Bsale: SIMULAR (vista previa:
   lo que se enviaría y cómo queda el stock; no escribe nada) y REGISTRAR. Lo
   que se registra es exactamente lo simulado (huella).

   Requisitos para registrar: la sucursal debe estar asociada a una de Bsale
   (bsale_office_id) y cada producto debe existir en Bsale (por su variante
   enlazada o, si no, buscándolo por SKU).

   Si Bsale rechaza la recepción no se toca el inventario. Si Bsale la acepta
   pero algún movimiento local falla, la recepción queda registrada con el
   aviso: la sincronización de stock trae la diferencia.

   NUNCA se ha registrado una recepción real desde acá: la primera debe
   supervisarse en Bsale (Inventario → Recepciones).

   (2026-11-09) LOTE Y VENCIMIENTO por línea, obligatorios (pedido de Ariel:
   «se debe ingresar el lote y fecha de vencimiento por producto»; van
   asociados). Un mismo producto puede llegar en varios lotes: una línea por
   lote. Bsale no recibe lotes por API, así que a Bsale va una línea por
   variante y costo (como antes) y el lote queda acá: al aceptarla Bsale, cada
   línea crea o reutiliza su lote (LotesService.enlazarRecepcion) y las guías
   lo ofrecen después. Migración 20261109_lotes_vencimiento.
   Tablas: recepciones_stock y recepcion_stock_lineas (migración
   20261106_recepciones_stock). Para recibir un traslado ENTRE sucursales
   propias sigue estando Inventario → Traslados.
============================================================================ */

const MIGRACION = 'Falta aplicar la migración 20261106_recepciones_stock.sql en Supabase.';
const MIGRACION_DOCUMENTO_RECEPCION = 'Falta aplicar la migración 20261208_recepcion_documento_ediciones.sql en Supabase (corrección del documento de la recepción).';
const RE_FECHA = /^\d{4}-\d{2}-\d{2}$/;
const MAX_LINEAS = 200;

/* Tipos de documento: lo que se guarda → cómo lo llama Bsale en la recepción.
   `document` es texto libre en Bsale; las recepciones hechas en su pantalla
   sin documento quedan como «Sin Documento» (visto en la cuenta, 2026-11-06). */
export const TIPOS_DOCUMENTO: { clave: string; nombre: string; bsale: string; conNumero: boolean }[] = [
  { clave: 'guia', nombre: 'Guía de despacho', bsale: 'Guía', conNumero: true },
  { clave: 'factura', nombre: 'Factura', bsale: 'Factura', conNumero: true },
  { clave: 'despacho_interno', nombre: 'Despacho interno', bsale: 'Despacho Interno', conNumero: true },
  { clave: 'sin_documento', nombre: 'Sin documento', bsale: 'Sin Documento', conNumero: false },
];

const texto = (v: any, max: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const numero = (v: any) => {
  const n = Number(String(v ?? '').replace(',', '.'));
  return Number.isFinite(n) ? n : NaN;
};
const redondo = (n: number) => Math.round(n * 100) / 100;

type LineaLista = {
  producto_id: number;
  sku: string;
  nombre: string;
  lote: string;
  vencimiento: string;
  cantidad: number;
  costo_unitario: number;
  costo_catalogo: number;
  /* (2026-12-22) Costo 2 del producto (listas 2 y 3); 0 = no tiene uno propio. */
  costo2_catalogo: number;
  stock_total: number;
  stock_sucursal: number;
  variante_id: number | null;
};

@Injectable()
export class BsaleRecepcionesService {
  private readonly logger = new Logger(BsaleRecepcionesService.name);

  constructor(
    private supabase: SupabaseService,
    private inventario: InventarioService,
    private facturacion: BsaleFacturacionService,
    private despachos: BsaleDespachosService,
    private lotes: LotesService,
  ) {}

  private get db() {
    return this.supabase.getClient();
  }

  private sinTabla(error: any): boolean {
    return /(schema cache|does not exist|not find|PGRST205|42P01)/i.test(`${error?.code} ${error?.message}`);
  }

  /* Lo que la pantalla necesita para armar una recepción. */
  async contexto() {
    const { error } = await this.db.from('recepciones_stock').select('id').limit(1);
    const listo = !error;
    if (error && !this.sinTabla(error)) throw new BadRequestException(error.message);
    const conSucursales = await this.inventario.sucursalesListo();
    const sucursales = conSucursales ? (await this.inventario.listarSucursales()).filter((s) => s.activa) : [];
    const { data: provs } = await this.db.from('proveedores').select('id, razon_social, rut').order('razon_social', { ascending: true }).range(0, 1999);
    const lotesListo = listo ? await this.lotes.listo() : false;
    return {
      listo: listo && lotesListo,
      mensaje: !listo ? MIGRACION : !lotesListo ? MIGRACION_LOTES : null,
      tipos: TIPOS_DOCUMENTO.map(({ clave, nombre, conNumero }) => ({ clave, nombre, con_numero: conNumero })),
      sucursales: sucursales.map((s) => ({ id: s.id, nombre: s.nombre, es_principal: s.es_principal, bsale_office_id: s.bsale_office_id })),
      proveedores: ((provs || []) as any[]).map((p) => ({ id: Number(p.id), razon_social: String(p.razon_social || ''), rut: String(p.rut || '') })),
      bsale_configurado: !!this.facturacion.configurado,
      emision_activa: this.facturacion.emisionActiva,
    };
  }

  /* Productos del catálogo por SKU, SKU Marca (2026-12-30), nombre o código de
     barras (2026-11-26, lectura con pistola), para agregar líneas. Lo que calza
     exacto va primero; el resto, por nombre. */
  async buscarProductos(q: string) {
    const t = texto(q, 80);
    if (t.length < 2) return [];
    const buscar = (filtro: string) =>
      this.db
        .from('productos')
        .select('id, sku, sku_marca, nombre, marca, costo, stock, bsale_variant_id, codigo_barra')
        .or(filtro)
        .not('sku', 'is', null)
        .order('nombre', { ascending: true })
        .limit(25);
    const [exactos, parecidos] = await Promise.all([buscar(filtroExacto(t)), buscar(filtroParecido(t, true))]);
    const error = exactos.error || parecidos.error;
    if (error) throw new BadRequestException(error.message);
    return unirPorCalce(t, exactos.data, parecidos.data)
      .filter((p) => String(p.sku || '').trim())
      .slice(0, 25)
      .map((p) => ({ id: Number(p.id), sku: String(p.sku).trim(), sku_marca: skuMarcaUtil(p.sku_marca), nombre: String(p.nombre || ''), marca: String(p.marca || ''), costo: Number(p.costo) || 0, stock: Number(p.stock) || 0, en_bsale: !!p.bsale_variant_id, codigo_barra: String(p.codigo_barra || '').trim() }));
  }

  /* Valida la recepción y arma lo que se enviaría a Bsale. No escribe. */
  private async preparar(body: any) {
    const problemas: string[] = [];
    const tipo = TIPOS_DOCUMENTO.find((t) => t.clave === String(body?.tipo_documento || '')) || null;
    if (!tipo) throw new BadRequestException('Elige el tipo de documento: guía, factura, despacho interno o sin documento.');
    const documentoNumero = tipo.conNumero ? texto(body?.documento_numero, 40) : '';
    if (tipo.conNumero && !documentoNumero) problemas.push(`Escribe el número de la ${tipo.nombre.toLowerCase()}.`);
    const documentoFecha = RE_FECHA.test(String(body?.documento_fecha || '')) ? String(body.documento_fecha) : null;

    let sucursal: Sucursal | null = null;
    if (await this.inventario.sucursalesListo()) {
      sucursal = Number(body?.sucursal_id) > 0 ? await this.inventario.sucursalPorId(Number(body.sucursal_id)) : await this.inventario.principal();
      if (!sucursal) problemas.push('No hay ninguna sucursal definida en el Inventario.');
      else if (!sucursal.activa) problemas.push(`La sucursal «${sucursal.nombre}» está inactiva.`);
      else if (!sucursal.bsale_office_id) problemas.push(`La sucursal «${sucursal.nombre}» no está asociada a una sucursal de Bsale (Inventario → Sucursales → editar).`);
    } else {
      problemas.push('El Inventario todavía no tiene sucursales (migración 20261102): la recepción necesita saber a qué sucursal de Bsale entra el stock.');
    }
    if (!this.facturacion.configurado) problemas.push('La integración con Bsale no está configurada (falta el token).');

    // Proveedor (opcional): solo para dejar constancia.
    let proveedor: { id: number; razon_social: string } | null = null;
    if (Number(body?.proveedor_id) > 0) {
      const { data } = await this.db.from('proveedores').select('id, razon_social').eq('id', Number(body.proveedor_id)).maybeSingle();
      if (data) proveedor = { id: Number(data.id), razon_social: String(data.razon_social || '') };
    }

    // Líneas: producto + lote + vencimiento (las repetidas se suman), cantidad > 0 y costo ≥ 0.
    // (2026-11-09) Un mismo producto puede venir en varios lotes.
    // (2026-11-26) Lote y vencimiento dejaron de ser obligatorios (pedido de
    // Ariel): una línea sin ellos entra igual al stock; solo no queda como lote
    // para elegir en las guías (un lote necesita código Y fecha). Lo único que
    // se rechaza es una fecha escrita que no es una fecha.
    if (!(await this.lotes.listo())) problemas.push(MIGRACION_LOTES);
    const crudas: any[] = Array.isArray(body?.lineas) ? body.lineas : [];
    if (!crudas.length) throw new BadRequestException('Agrega al menos un producto a la recepción.');
    if (crudas.length > MAX_LINEAS) throw new BadRequestException(`Una recepción admite hasta ${MAX_LINEAS} líneas: sepárala en dos.`);
    const pedidas = new Map<string, { id: number; lote: string; vencimiento: string; cantidad: number; costo: number | null }>();
    for (const l of crudas) {
      const id = Number(l?.producto_id);
      const cantidad = numero(l?.cantidad);
      if (!(id > 0)) { problemas.push('Hay una línea sin producto.'); continue; }
      if (!(cantidad > 0)) { problemas.push('Hay una línea con cantidad 0 o inválida.'); continue; }
      const costoCrudo = l?.costo_unitario === '' || l?.costo_unitario == null ? null : numero(l.costo_unitario);
      if (costoCrudo != null && !(costoCrudo >= 0)) { problemas.push('Hay una línea con costo inválido.'); continue; }
      const lote = normLote(l?.lote);
      const vencimiento = fechaValida(l?.vencimiento);
      if (!vencimiento && String(l?.vencimiento || '').trim()) problemas.push('Hay una fecha de vencimiento inválida.');
      const clave = `${id}|${lote}|${vencimiento || ''}`;
      const previa = pedidas.get(clave);
      pedidas.set(clave, { id, lote, vencimiento: vencimiento || '', cantidad: redondo((previa?.cantidad || 0) + cantidad), costo: costoCrudo ?? previa?.costo ?? null });
    }
    const ids = [...new Set([...pedidas.values()].map((p) => p.id))];
    const productos = new Map<number, any>();
    const costos = await columnasCosto(this.db);
    for (let i = 0; i < ids.length; i += 200) {
      const { data, error } = await this.db.from('productos').select(`id, sku, nombre, ${costos}, stock, bsale_variant_id`).in('id', ids.slice(i, i + 200));
      if (error) throw new BadRequestException(error.message);
      for (const p of (data || []) as any[]) productos.set(Number(p.id), p);
    }
    const enSucursal = new Map<number, number>();
    if (sucursal) {
      for (let i = 0; i < ids.length; i += 200) {
        const { data } = await this.db.from('inventario_stock_sucursales').select('producto_id, stock').eq('sucursal_id', sucursal.id).in('producto_id', ids.slice(i, i + 200));
        for (const f of (data || []) as any[]) enSucursal.set(Number(f.producto_id), Number(f.stock) || 0);
      }
    }

    const lineas: LineaLista[] = [];
    // Un producto en varios lotes se consulta en Bsale una sola vez.
    const variantes = new Map<number, number | null>();
    for (const pedido of pedidas.values()) {
      const id = pedido.id;
      const p = productos.get(id);
      if (!p) { problemas.push(`El producto ${id} ya no existe en el catálogo.`); continue; }
      const sku = String(p.sku || '').trim();
      if (!sku) { problemas.push(`«${p.nombre}» no tiene SKU: no se puede recibir en Bsale.`); continue; }
      let varianteId: number | null = Number(p.bsale_variant_id) > 0 ? Number(p.bsale_variant_id) : null;
      if (!varianteId && variantes.has(id)) varianteId = variantes.get(id) ?? null;
      else if (!varianteId && this.facturacion.configurado) {
        try {
          const v = await this.despachos.variantePorSku(sku);
          varianteId = v ? Number(v.id) : null;
        } catch (e: any) {
          problemas.push(`No se pudo consultar el SKU ${sku} en Bsale: ${String(e?.message || e).slice(0, 120)}`);
        }
        if (!varianteId) problemas.push(`El SKU ${sku} («${p.nombre}») no está en Bsale: créalo allá o guarda el producto en el catálogo para que se enlace.`);
        variantes.set(id, varianteId);
      }
      const costoCatalogo = Number(p.costo) || 0;
      lineas.push({
        producto_id: id,
        sku,
        nombre: String(p.nombre || ''),
        lote: pedido.lote,
        vencimiento: pedido.vencimiento,
        cantidad: pedido.cantidad,
        costo_unitario: redondo(pedido.costo ?? costoCatalogo),
        costo_catalogo: costoCatalogo,
        costo2_catalogo: Number(p.costo2) || 0,
        stock_total: Number(p.stock) || 0,
        stock_sucursal: sucursal ? enSucursal.get(id) || 0 : Number(p.stock) || 0,
        variante_id: varianteId,
      });
    }

    const nota = texto(body?.nota, 300);
    const totales = {
      lineas: lineas.length,
      unidades: redondo(lineas.reduce((a, l) => a + l.cantidad, 0)),
      costo: Math.round(lineas.reduce((a, l) => a + l.cantidad * l.costo_unitario, 0)),
    };
    // Bsale no recibe lotes: una línea por variante y costo (varios lotes del mismo producto se suman).
    const paraBsale = new Map<string, { quantity: number; variantId: number | null; cost: number }>();
    for (const l of lineas) {
      const k = `${l.variante_id}|${l.costo_unitario}`;
      const previa = paraBsale.get(k);
      paraBsale.set(k, { quantity: redondo((previa?.quantity || 0) + l.cantidad), variantId: l.variante_id, cost: l.costo_unitario });
    }
    // Lo que recibe Bsale. El número va siempre: «Sin documento» lleva «0».
    const solicitud = {
      document: tipo.bsale,
      officeId: sucursal?.bsale_office_id != null ? String(sucursal.bsale_office_id) : null,
      documentNumber: documentoNumero || '0',
      note: [nota, proveedor ? `Proveedor: ${proveedor.razon_social}` : '', documentoFecha ? `Fecha del documento: ${documentoFecha.split('-').reverse().join('-')}` : ''].filter(Boolean).join(' · ').slice(0, 250) || 'Recepción registrada desde la plataforma Amsodent',
      details: [...paraBsale.values()],
    };
    const huella = createHash('sha1').update(JSON.stringify({ solicitud, lineas: lineas.map((l) => [l.producto_id, l.lote, l.vencimiento, l.cantidad, l.costo_unitario]) })).digest('hex');
    return { tipo, documentoNumero, documentoFecha, sucursal, proveedor, nota, lineas, totales, solicitud, huella, problemas: [...new Set(problemas)] };
  }

  /* Vista previa: lo que se enviaría a Bsale y cómo queda el stock. No escribe nada. */
  async simular(body: any) {
    const b = await this.preparar(body);
    let repetida: { id: number; fecha: string } | null = null;
    if (b.documentoNumero) {
      const { data } = await this.db.from('recepciones_stock').select('id, created_at').eq('estado', 'registrada').eq('tipo_documento', b.tipo.clave).eq('documento_numero', b.documentoNumero).order('id', { ascending: false }).limit(1);
      const r = ((data || []) as any[])[0];
      if (r) repetida = { id: Number(r.id), fecha: r.created_at };
    }
    // (2026-11-09) Lotes: vencidos al recibirlos, o el mismo código ya registrado con otra fecha.
    const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    let otros: { producto_id: number; lote: string; vencimiento: string; existente: string }[] = [];
    try {
      otros = await this.lotes.otrosVencimientos(b.lineas.filter((l) => l.lote && l.vencimiento).map((l) => ({ producto_id: l.producto_id, lote: l.lote, vencimiento: l.vencimiento })));
    } catch { /* solo es un aviso */ }
    return {
      simulacion: true,
      huella: b.huella,
      problemas: b.problemas,
      avisos: [
        ...b.lineas.filter((l) => l.vencimiento && l.vencimiento < hoy).map((l) => `«${l.nombre}»${l.lote ? `, lote ${l.lote}` : ''}: la fecha de vencimiento (${fechaCorta(l.vencimiento)}) ya pasó.`),
        // (2026-11-26) Sin lote o sin vencimiento la línea entra igual, pero no queda como lote elegible en las guías.
        ...this.avisoSinLote(b.lineas),
        ...otros.map((o) => `${b.lineas.find((l) => l.producto_id === o.producto_id)?.sku || 'Un producto'}: el lote ${o.lote} ya está registrado con vencimiento ${fechaCorta(o.existente)}; con ${fechaCorta(o.vencimiento)} quedará como otro lote. Revisa la fecha.`),
        ...(repetida ? [`Ya hay una recepción registrada con ${b.tipo.nombre.toLowerCase()} N° ${b.documentoNumero} (recepción #${repetida.id}): revisa que no sea la misma mercadería.`] : []),
        ...(!this.facturacion.emisionActiva ? ['Las escrituras en Bsale están apagadas en este servidor (BSALE_EMISION=off): solo se puede simular.'] : []),
        ...b.lineas.filter((l) => l.costo_unitario <= 0).map((l) => `«${l.nombre}» entra con costo $0.`),
        // (2026-11-17) Costo recibido mayor que el del producto: queda por confirmar en Actualización de precios.
        ...this.avisosCostoMayor(b.lineas),
      ],
      documento: { tipo: b.tipo.clave, nombre: b.tipo.nombre, numero: b.documentoNumero || null, fecha: b.documentoFecha },
      sucursal: b.sucursal ? { id: b.sucursal.id, nombre: b.sucursal.nombre, bsale_office_id: b.sucursal.bsale_office_id } : null,
      proveedor: b.proveedor,
      totales: b.totales,
      lineas: b.lineas.map((l) => ({
        producto_id: l.producto_id, sku: l.sku, nombre: l.nombre, lote: l.lote, vencimiento: l.vencimiento, cantidad: l.cantidad, costo_unitario: l.costo_unitario, costo_catalogo: l.costo_catalogo,
        subtotal: Math.round(l.cantidad * l.costo_unitario), stock_antes: l.stock_sucursal, stock_despues: redondo(l.stock_sucursal + l.cantidad), en_bsale: !!l.variante_id,
      })),
      solicitud: b.solicitud,
    };
  }

  /* Registra la recepción: primero en Bsale y, si la acepta, en el inventario. */
  async registrar(body: any, email: string) {
    const b = await this.preparar(body);
    if (b.problemas.length) throw new BadRequestException(b.problemas.join(' '));
    if (String(body?.huella || '') !== b.huella) throw new ConflictException('La recepción cambió desde la simulación (o cambió el catálogo): vuelve a simular antes de registrar.');
    if (!this.facturacion.emisionActiva) throw new BadRequestException('Las escrituras en Bsale están apagadas en este servidor (BSALE_EMISION=off): solo se puede simular.');
    const sucursal = b.sucursal as Sucursal;

    // 1. Cabecera y líneas «en proceso»: si algo se corta a medio camino, queda el rastro.
    const { data: cab, error: eCab } = await this.db
      .from('recepciones_stock')
      .insert({
        sucursal_id: sucursal.id, sucursal_nombre: sucursal.nombre, bsale_office_id: sucursal.bsale_office_id, tipo_documento: b.tipo.clave,
        documento_numero: b.documentoNumero || null, documento_fecha: b.documentoFecha, proveedor_id: b.proveedor?.id ?? null, proveedor_nombre: b.proveedor?.razon_social ?? null,
        nota: b.nota || null, total_lineas: b.totales.lineas, total_unidades: b.totales.unidades, total_costo: b.totales.costo, estado: 'en_proceso', usuario_email: email || null,
      })
      .select('*')
      .single();
    if (eCab) throw new BadRequestException(this.sinTabla(eCab) ? MIGRACION : eCab.message);
    const recepcionId = Number(cab.id);
    const filasNuevas = b.lineas.map((l) => ({ recepcion_id: recepcionId, producto_id: l.producto_id, sku: l.sku, nombre: l.nombre, lote: l.lote || null, vencimiento: l.vencimiento || null, cantidad: l.cantidad, costo_unitario: l.costo_unitario, bsale_variant_id: l.variante_id }));
    // (2026-11-17) Se guarda también el costo que tenía el producto al recibir (si la columna ya existe).
    let insercion: any = await this.db.from('recepcion_stock_lineas').insert(b.lineas.map((l, i) => ({ ...filasNuevas[i], costo_catalogo: l.costo_catalogo }))).select('id, producto_id, sku, lote, vencimiento');
    if (insercion.error && /costo_catalogo/i.test(String(insercion.error.message))) {
      insercion = await this.db.from('recepcion_stock_lineas').insert(filasNuevas).select('id, producto_id, sku, lote, vencimiento');
    }
    const { data: filasLin, error: eLin } = insercion;
    if (eLin) {
      await this.db.from('recepciones_stock').delete().eq('id', recepcionId);
      throw new BadRequestException(this.sinTabla(eLin) ? MIGRACION : eLin.message);
    }

    // 2. Bsale. Un rechazo (4xx) deja la recepción «fallida» y no toca el inventario.
    let respuesta: any;
    try {
      respuesta = await this.facturacion.apiPost('/stocks/receptions.json', b.solicitud);
    } catch (e: any) {
      const motivo = String(e?.message || e).slice(0, 400);
      await this.db.from('recepciones_stock').update({ estado: 'fallida', error: motivo }).eq('id', recepcionId);
      this.logger.warn(`Recepción ${recepcionId}: Bsale no la registró: ${motivo}`);
      throw new BadRequestException(
        e?.incierta
          ? `Bsale no respondió al registrar la recepción (${motivo}). Antes de reintentar revisa en Bsale → Inventario → Recepciones si quedó creada: el inventario del sistema no se tocó.`
          : `Bsale rechazó la recepción: ${motivo}. El inventario no se tocó.`,
      );
    }
    const bsaleId = Number(respuesta?.id) || null;

    // 3. Lotes (2026-11-09): Bsale la aceptó, así que cada línea crea o reutiliza su lote.
    const avisos: string[] = [];
    avisos.push(...(await this.lotes.enlazarRecepcion(((filasLin || []) as any[]).map((f) => ({ id: Number(f.id), producto_id: Number(f.producto_id), sku: String(f.sku || ''), lote: f.lote || null, vencimiento: f.vencimiento ? String(f.vencimiento).slice(0, 10) : null })))));

    // 4. Inventario: una entrada por línea, en la sucursal, con su costo.
    const etiqueta = b.documentoNumero ? `${b.tipo.nombre} N° ${b.documentoNumero}` : b.tipo.nombre;
    for (const l of b.lineas) {
      try {
        await this.inventario.registrarMovimiento(
          {
            productoId: l.producto_id, tipo: 'entrada', cantidad: l.cantidad, costoUnitario: l.costo_unitario, sucursalId: sucursal.id,
            motivo: `Recepción de stock${b.proveedor ? ` · ${b.proveedor.razon_social}` : ''}${l.lote ? ` · Lote ${l.lote}${l.vencimiento ? ` (venc. ${fechaCorta(l.vencimiento)})` : ''}` : l.vencimiento ? ` · Venc. ${fechaCorta(l.vencimiento)}` : ''}`,
            referencia: `Recepción #${recepcionId} · ${etiqueta}${bsaleId ? ` · Bsale ${bsaleId}` : ''}`,
          },
          email,
        );
      } catch (e: any) {
        avisos.push(`«${l.nombre}» (${l.sku}) quedó recibido en Bsale pero no se pudo sumar al inventario del sistema: ${String(e?.message || e).slice(0, 160)}. La sincronización de stock lo corrige.`);
      }
    }
    const { data: final } = await this.db
      .from('recepciones_stock')
      .update({ estado: 'registrada', bsale_reception_id: bsaleId, error: avisos.length ? avisos.join(' ').slice(0, 900) : null })
      .eq('id', recepcionId)
      .select('*')
      .single();
    this.logger.log(`Recepción ${recepcionId} registrada por ${email}: ${etiqueta}, ${b.totales.lineas} línea(s), ${b.totales.unidades} unidades, Bsale ${bsaleId ?? 's/id'}`);
    // (2026-11-17) Costo recibido mayor que el del producto: aviso a quien actualiza precios.
    const costoMayorDe = this.lineasConCostoMayor(b.lineas);
    if (costoMayorDe.length) {
      void this.notificarCostoMayor(recepcionId, costoMayorDe, email).catch((e) => this.logger.warn(`Recepción ${recepcionId}: no se pudo avisar el costo mayor: ${e?.message || e}`));
    }
    // Los avisos de costo van aparte: no son un problema de la recepción.
    return { ok: true, recepcion: this.vista(final || cab, b.lineas), bsale_reception_id: bsaleId, avisos, costos_por_confirmar: costoMayorDe.length, avisos_costo: this.avisosCostoMayor(b.lineas, true) };
  }

  /* ── Costo recibido mayor que el del producto (2026-11-17) ─────────────────
     Pedido de Ariel: «si se reconoce que en recepción de stock el último costo
     es superior, levantar alerta para confirmar si es modificación de costo
     definitiva o momentánea». La recepción NO cambia el costo del producto: lo
     deja por confirmar en Productos → Actualización de precios → «Costos por
     confirmar» (ver productos/costos-recepcion.ts) y avisa en la campana. */
  /* ¿Supera el costo 2 propio del producto? (el mismo criterio de alertasDeCosto) */
  private superaCosto2(l: LineaLista): boolean {
    return l.costo2_catalogo > 0 && costoMayor(l.costo_unitario, l.costo2_catalogo);
  }

  private lineasConCostoMayor(lineas: LineaLista[]): LineaLista[] {
    // Un producto puede venir en varias líneas (lotes): cuenta una vez, con su costo más alto.
    const porProducto = new Map<number, LineaLista>();
    for (const l of lineas) {
      if (!costoMayor(l.costo_unitario, l.costo_catalogo) && !this.superaCosto2(l)) continue;
      const previa = porProducto.get(l.producto_id);
      if (!previa || l.costo_unitario > previa.costo_unitario) porProducto.set(l.producto_id, l);
    }
    return [...porProducto.values()];
  }

  /* (2026-11-26) Lote y vencimiento son opcionales. Un lote solo existe para las
     guías cuando la línea trae código Y fecha: se avisa (sin frenar) cuántas
     líneas entran sin eso, para que no sea una sorpresa al despachar. */
  private avisoSinLote(lineas: LineaLista[]): string[] {
    const sin = lineas.filter((l) => !l.lote || !l.vencimiento);
    if (!sin.length) return [];
    const nombres = sin.slice(0, 4).map((l) => l.sku || `«${l.nombre}»`).join(', ');
    return [
      `${sin.length === 1 ? 'Una línea entra' : `${sin.length} líneas entran`} sin lote o sin fecha de vencimiento (${nombres}${sin.length > 4 ? '…' : ''}): el stock se suma igual, pero ${sin.length === 1 ? 'no quedará' : 'no quedarán'} como lote para elegir al emitir guías.`,
    ];
  }

  private avisosCostoMayor(lineas: LineaLista[], registrada = false): string[] {
    const clp = (n: number) => `$${Math.round(n).toLocaleString('es-CL')}`;
    return this.lineasConCostoMayor(lineas).map((l) => {
      // Con costo 2 propio y distinto se dice cuál se superó; si no, «el del producto», como siempre.
      const uno = costoMayor(l.costo_unitario, l.costo_catalogo);
      const dos = this.superaCosto2(l) && l.costo2_catalogo !== l.costo_catalogo;
      const referencia = uno ? l.costo_catalogo : l.costo2_catalogo;
      const alza = referencia > 0 ? ` (+${(Math.round(((l.costo_unitario - referencia) / referencia) * 1000) / 10).toLocaleString('es-CL')} %)` : '';
      const contra = uno && dos
        ? `el Costo 1 (${l.costo_catalogo > 0 ? clp(l.costo_catalogo) : 'sin costo'}) y el Costo 2 (${clp(l.costo2_catalogo)}) del producto`
        : uno
          ? `${l.costo2_catalogo > 0 && !this.superaCosto2(l) ? 'el Costo 1' : 'el'} del producto (${l.costo_catalogo > 0 ? clp(l.costo_catalogo) : 'sin costo'})`
          : `el Costo 2 del producto (${clp(l.costo2_catalogo)})`;
      const base = `${l.sku || `«${l.nombre}»`}: el costo de esta recepción (${clp(l.costo_unitario)}) es mayor que ${contra}${alza}.`;
      return registrada
        ? `${base} El costo del producto no cambió: quedó por confirmar en Productos → Actualización de precios si el alza es definitiva o momentánea.`
        : `${base} Al registrar, el costo del producto no cambia: queda por confirmar en Productos → Actualización de precios si el alza es definitiva o momentánea.`;
    });
  }

  /* Campana para quienes pueden cambiar costos: administradores y perfiles con
     «Actualización de precios» + «Ver el costo de los productos». Sin montos. */
  private async notificarCostoMayor(recepcionId: number, lineas: LineaLista[], autor: string) {
    const [{ data: perfiles }, { data: permisos }] = await Promise.all([
      this.db.from('profiles').select('email, rol, permission_profile_id'),
      this.db.from('permission_profiles').select('id, permisos'),
    ]);
    const porPerfil = new Map<any, any>(((permisos || []) as any[]).map((p) => [p.id, p.permisos]));
    const destinatarios = [...new Set(
      ((perfiles || []) as any[])
        .filter((p) => {
          const rol = String(p?.rol || '').trim().toLowerCase();
          if (esRolAdmin(rol)) return true;
          const efectivos = permisosEfectivos(rol, p?.permission_profile_id ? porPerfil.get(p.permission_profile_id) ?? null : null);
          return efectivos.includes('actualizar_precios') && efectivos.includes('ver_costos');
        })
        .map((p) => String(p?.email || '').trim().toLowerCase())
        .filter((e) => /^[^@\s]+@[^@\s]+$/.test(e)),
    )];
    if (!destinatarios.length) return;
    const mensaje = mensajeCostoMayor(recepcionId, lineas.map((l) => ({ sku: l.sku, nombre: l.nombre })));
    const metadata = { recepcion_id: recepcionId, por: autor || null, productos: lineas.slice(0, 40).map((l) => ({ id: l.producto_id, sku: l.sku, nombre: l.nombre })) };
    const { error } = await this.db.from('notificaciones').insert(destinatarios.map((user_email) => ({ user_email, tipo: 'costo_recepcion_mayor', mensaje, link: '/productos/actualizacion-precios?vista=costos', metadata })));
    if (error) throw new Error(error.message);
  }

  private vista(r: any, lineas: any[] = []) {
    return {
      id: Number(r.id),
      estado: r.estado,
      sucursal_id: r.sucursal_id == null ? null : Number(r.sucursal_id),
      sucursal: r.sucursal_nombre || '',
      tipo_documento: r.tipo_documento,
      tipo_nombre: TIPOS_DOCUMENTO.find((t) => t.clave === r.tipo_documento)?.nombre || r.tipo_documento,
      documento_numero: r.documento_numero || null,
      documento_fecha: r.documento_fecha ? String(r.documento_fecha).slice(0, 10) : null,
      proveedor: r.proveedor_nombre || '',
      nota: r.nota || '',
      total_lineas: Number(r.total_lineas) || 0,
      total_unidades: Number(r.total_unidades) || 0,
      total_costo: Number(r.total_costo) || 0,
      bsale_reception_id: r.bsale_reception_id == null ? null : Number(r.bsale_reception_id),
      error: r.error || null,
      usuario_email: r.usuario_email || '',
      created_at: r.created_at,
      // (2026-12-08) Rastro de las correcciones del documento (columna Documento).
      documento_ediciones: Array.isArray(r.documento_ediciones) ? r.documento_ediciones.slice(-20) : [],
      lineas: lineas.map((l) => ({
        // (2026-12-03) El id de la línea permite corregirla; `ediciones` es el rastro de sus correcciones.
        id: Number(l.id) > 0 ? Number(l.id) : null,
        producto_id: Number(l.producto_id), sku: l.sku || '', nombre: l.nombre || '', lote: l.lote || '', vencimiento: l.vencimiento ? String(l.vencimiento).slice(0, 10) : null,
        cantidad: Number(l.cantidad) || 0, costo_unitario: Number(l.costo_unitario) || 0,
        subtotal: Math.round((Number(l.cantidad) || 0) * (Number(l.costo_unitario) || 0)),
        ediciones: edicionesDe(l.ediciones),
      })),
    };
  }

  /* ── Corregir una línea de una recepción registrada (2026-12-03) ───────────
     Pedido de Ariel: «permitir editar las filas» de la recepción, también
     después de registrada. Se corrige lote, vencimiento y costo neto unitario;
     la cantidad y el producto no (ya entraron a Bsale y al inventario). Las
     reglas y el porqué están en recepcion-edicion.ts. */
  async corregirLinea(recepcionId: number, lineaId: number, body: any, email: string) {
    const { data: cab, error: eCab } = await this.db.from('recepciones_stock').select('id, estado').eq('id', recepcionId).maybeSingle();
    if (eCab) throw new BadRequestException(this.sinTabla(eCab) ? MIGRACION : eCab.message);
    if (!cab) throw new NotFoundException('Esa recepción no existe.');
    if (cab.estado !== 'registrada') throw new BadRequestException('Solo se corrigen las líneas de una recepción registrada: esta no llegó a entrar al stock.');
    const { data: linea, error: eLin } = await this.db.from('recepcion_stock_lineas').select('*').eq('id', lineaId).eq('recepcion_id', recepcionId).maybeSingle();
    if (eLin) throw new BadRequestException(eLin.message);
    if (!linea) throw new NotFoundException('Esa línea no es de esta recepción.');
    if (!('ediciones' in (linea as any))) throw new BadRequestException(MIGRACION_EDICION_RECEPCION);

    const { correccion, error } = prepararCorreccion({ lote: linea.lote, vencimiento: linea.vencimiento, costo_unitario: Number(linea.costo_unitario) || 0 }, body);
    if (!correccion) throw new BadRequestException(error || 'No se pudo leer la corrección.');
    const loteAnterior = Number(linea.lote_id) > 0 ? Number(linea.lote_id) : null;

    // El lote que deja no puede quedar con menos unidades recibidas que las que ya despacharon las guías.
    if (correccion.cambiaLote && loteAnterior) {
      const uso = await this.lotes.usoDeLote(loteAnterior);
      if (!puedeDejarLote({ recibidoLote: uso.recibido, despachadoLote: uso.despachado, cantidadLinea: Number(linea.cantidad) || 0 })) {
        throw new BadRequestException(
          `El lote ${correccion.antes.lote} ya tiene ${uso.despachado.toLocaleString('es-CL')} unidad(es) despachadas en guías y sin esta línea le quedarían ${Math.max(0, uso.recibido - (Number(linea.cantidad) || 0)).toLocaleString('es-CL')} recibidas: no se puede cambiar el lote ni el vencimiento de esta línea. El costo sí se puede corregir.`,
        );
      }
    }

    const cambios: any = {
      lote: correccion.despues.lote || null,
      vencimiento: correccion.despues.vencimiento,
      costo_unitario: correccion.despues.costo_unitario,
      ediciones: [...edicionesDe(linea.ediciones), registroEdicion(correccion, email, new Date().toISOString())].slice(-40),
    };
    if (correccion.cambiaLote) cambios.lote_id = null;
    const { error: eUp } = await this.db.from('recepcion_stock_lineas').update(cambios).eq('id', lineaId);
    if (eUp) throw new BadRequestException(/ediciones/i.test(String(eUp.message)) ? MIGRACION_EDICION_RECEPCION : eUp.message);

    const avisos: string[] = [];
    if (correccion.cambiaLote) {
      if (correccion.despues.lote && correccion.despues.vencimiento) {
        avisos.push(...(await this.lotes.enlazarRecepcion([{ id: lineaId, producto_id: Number(linea.producto_id), sku: String(linea.sku || ''), lote: correccion.despues.lote, vencimiento: correccion.despues.vencimiento }])));
        try {
          const otros = await this.lotes.otrosVencimientos([{ producto_id: Number(linea.producto_id), lote: correccion.despues.lote, vencimiento: correccion.despues.vencimiento }]);
          for (const o of otros) avisos.push(`El lote ${o.lote} también está registrado con vencimiento ${fechaCorta(o.existente)}: con ${fechaCorta(o.vencimiento)} es otro lote. Revisa la fecha.`);
        } catch { /* solo es un aviso */ }
      } else {
        avisos.push('La línea quedó sin lote o sin fecha de vencimiento: no aparecerá como lote al emitir guías.');
      }
      // El lote que dejó (p. ej. un código mal escrito) se borra si ya nadie lo usa.
      if (loteAnterior) await this.lotes.borrarSiSinUso(loteAnterior);
    }
    if (correccion.cambiaCosto) {
      const { data: todas } = await this.db.from('recepcion_stock_lineas').select('cantidad, costo_unitario').eq('recepcion_id', recepcionId).range(0, 999);
      const { error: eTot } = await this.db.from('recepciones_stock').update({ total_costo: totalCosto((todas || []) as any[]) }).eq('id', recepcionId);
      if (eTot) avisos.push(`La línea se corrigió, pero no se pudo actualizar el costo total de la recepción: ${eTot.message.slice(0, 120)}`);
    }
    this.logger.log(`Recepción ${recepcionId}, línea ${lineaId} corregida por ${email}: ${JSON.stringify(correccion.antes)} → ${JSON.stringify(correccion.despues)}`);
    return { ok: true, recepcion: await this.porId(recepcionId), avisos };
  }

  /* ── Corregir el documento de una recepción (2026-12-08) ──────────────────
     Pedido de Ariel: «permitir editar la columna Documento en la sección
     Recepción de stock». Se corrige el tipo, el número y la fecha del
     documento en la plataforma (Bsale no se toca: su recepción ya quedó con el
     texto que se mandó). Cada corrección queda en documento_ediciones. */
  async corregirDocumento(recepcionId: number, body: any, email: string) {
    const { data: cab, error: eCab } = await this.db.from('recepciones_stock').select('*').eq('id', recepcionId).maybeSingle();
    if (eCab) throw new BadRequestException(this.sinTabla(eCab) ? MIGRACION : eCab.message);
    if (!cab) throw new NotFoundException('Esa recepción no existe.');
    if (cab.estado === 'en_proceso') throw new BadRequestException('Esa recepción todavía se está registrando: espera a que termine.');
    if (!('documento_ediciones' in (cab as any))) throw new BadRequestException(MIGRACION_DOCUMENTO_RECEPCION);

    const tipo = TIPOS_DOCUMENTO.find((t) => t.clave === String(body?.tipo_documento || cab.tipo_documento || '')) || null;
    if (!tipo) throw new BadRequestException('Elige el tipo de documento: guía, factura, despacho interno o sin documento.');
    const numeroDoc = tipo.conNumero ? texto(body?.documento_numero, 40) : '';
    if (tipo.conNumero && !numeroDoc) throw new BadRequestException(`Escribe el número de la ${tipo.nombre.toLowerCase()}.`);
    const fechaCruda = String(body?.documento_fecha ?? '').trim();
    if (fechaCruda && !RE_FECHA.test(fechaCruda)) throw new BadRequestException('La fecha del documento no es válida.');
    const fecha = fechaCruda || null;

    const antes = { tipo_documento: cab.tipo_documento, documento_numero: cab.documento_numero || null, documento_fecha: cab.documento_fecha ? String(cab.documento_fecha).slice(0, 10) : null };
    const despues = { tipo_documento: tipo.clave, documento_numero: numeroDoc || null, documento_fecha: fecha };
    if (antes.tipo_documento === despues.tipo_documento && antes.documento_numero === despues.documento_numero && antes.documento_fecha === despues.documento_fecha) {
      return { ok: true, recepcion: await this.porId(recepcionId), avisos: ['No había cambios que guardar.'] };
    }
    const ediciones = [...(Array.isArray(cab.documento_ediciones) ? cab.documento_ediciones : []), { at: new Date().toISOString(), por: email || null, antes, despues }].slice(-40);
    const { error: eUp } = await this.db.from('recepciones_stock').update({ ...despues, documento_ediciones: ediciones }).eq('id', recepcionId);
    if (eUp) throw new BadRequestException(/documento_ediciones/i.test(String(eUp.message)) ? MIGRACION_DOCUMENTO_RECEPCION : eUp.message);

    const avisos: string[] = [];
    // Solo un aviso: otro registro con el mismo documento (puede ser una recepción en dos partes).
    if (despues.documento_numero) {
      const { data: otras } = await this.db.from('recepciones_stock').select('id').eq('tipo_documento', despues.tipo_documento).eq('documento_numero', despues.documento_numero).neq('id', recepcionId).neq('estado', 'en_proceso').limit(3);
      const ids = ((otras || []) as any[]).map((o) => `#${o.id}`);
      if (ids.length) avisos.push(`La ${tipo.nombre.toLowerCase()} N° ${despues.documento_numero} también está en la recepción ${ids.join(', ')}.`);
    }
    if (Number(cab.bsale_reception_id) > 0) avisos.push('En Bsale la recepción conserva el documento con que se registró: la corrección queda en la plataforma.');
    this.logger.log(`Recepción ${recepcionId}: documento corregido por ${email}: ${JSON.stringify(antes)} → ${JSON.stringify(despues)}`);
    return { ok: true, recepcion: await this.porId(recepcionId), avisos };
  }

  /* Recepciones (registradas y fallidas), de la más nueva a la más antigua, con sus líneas.
     (2026-12-30) Antes traía solo las últimas 300: con más que eso, el filtro por
     fechas y los totales de la pantalla dejarían fuera las antiguas sin avisar.
     Supabase entrega de a 1.000 filas, así que se pide por páginas (también las líneas). */
  async listar(limite = 5000) {
    const tope = Math.max(1, Math.min(Number(limite) || 5000, 5000));
    const filas: any[] = [];
    while (filas.length < tope) {
      const pide = Math.min(1000, tope - filas.length);
      const { data, error } = await this.db
        .from('recepciones_stock')
        .select('*')
        .neq('estado', 'en_proceso')
        .order('id', { ascending: false })
        .range(filas.length, filas.length + pide - 1);
      if (error) {
        if (this.sinTabla(error)) return { listo: false, mensaje: MIGRACION, recepciones: [] };
        throw new BadRequestException(error.message);
      }
      filas.push(...((data || []) as any[]));
      if ((data || []).length < pide) break;
    }
    const ids = filas.map((r) => Number(r.id));
    const porRecepcion = new Map<number, any[]>();
    for (let i = 0; i < ids.length; i += 150) {
      for (let d = 0; ; d += 1000) {
        const { data: lin, error: e2 } = await this.db.from('recepcion_stock_lineas').select('*').in('recepcion_id', ids.slice(i, i + 150)).order('id', { ascending: true }).range(d, d + 999);
        if (e2) throw new BadRequestException(e2.message);
        for (const l of (lin || []) as any[]) {
          const lista = porRecepcion.get(Number(l.recepcion_id));
          if (lista) lista.push(l);
          else porRecepcion.set(Number(l.recepcion_id), [l]);
        }
        if ((lin || []).length < 1000) break;
      }
    }
    return { listo: true, recepciones: filas.map((r) => this.vista(r, porRecepcion.get(Number(r.id)) || [])) };
  }

  async porId(id: number) {
    const { data, error } = await this.db.from('recepciones_stock').select('*').eq('id', id).maybeSingle();
    if (error) throw new BadRequestException(this.sinTabla(error) ? MIGRACION : error.message);
    if (!data) throw new NotFoundException('Esa recepción no existe.');
    const { data: lin } = await this.db.from('recepcion_stock_lineas').select('*').eq('recepcion_id', id).order('id', { ascending: true });
    return this.vista(data, (lin || []) as any[]);
  }
}
