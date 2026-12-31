import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';
import { MailingsService } from '../mailings/mailings.service';
import { plantillaQuiebreStock } from '../correos/correos.templates';
import { esRolAdmin, permisosEfectivos } from '../auth/permisos';
import { DecisionesGuardadas } from './reparto-stock';
import type { EnCotizacion } from './consolidado';

/* ============================================================================
   Gestión de compras: proveedores por producto y quiebres de stock (2026-11-06)
   ----------------------------------------------------------------------------
   Pedidos de Ariel:
   · "Añadimos el listado de proveedores y se puede ir seleccionando por
     producto más de un proveedor. Luego esta selección la llevamos a una nueva
     pestaña en este mismo módulo llamada «Consolidado Compras»."
   · "Agregar un botón para declaración de quiebre de stock: se debe
     seleccionar el producto y adjuntar el documento de respaldo (opcional).
     Una vez se declare, se debe notificar al vendedor mediante alerta y popup.
     Adicionalmente esto se debe ir a una pestaña con los productos con quiebre
     de stock y, cuando se despache, se elimine de ese repositorio."

   PROVEEDORES POR PRODUCTO (gestion_compras_proveedores): por cada producto de
   «Por comprar» —identificado por su `clave`, la misma con que el resumen
   agrupa— los proveedores elegidos. El «Consolidado Compras» lo arma la
   pantalla agrupando esos productos por proveedor.

   QUIEBRES DE STOCK (quiebres_stock): al declarar se guardan las cotizaciones
   que tienen ese producto por despachar y se avisa a su vendedor (tipo
   `quiebre_stock`: campana + ventana flotante). El quiebre desaparece de la
   pestaña cuando ninguna de esas cotizaciones tiene ya unidades por despachar
   de ese producto (se despachó, se cerró, le quitaron el producto o se
   canceló; NO mientras está «En espera» porque la editan, ver quiebres.ts);
   también se puede quitar a mano. Esa revisión la hace el resumen cada vez que se
   calcula COMPLETO (sin filtro de fecha), para no dar por despachado lo que
   solo quedó fuera del filtro.

   El respaldo (opcional) va al bucket PRIVADO `quiebres-stock` y se entrega
   con URL firmada. Tablas y bucket: migración
   20261106_gestion_compras_proveedores_quiebres.

   (2026-11-09) Pedido de Ariel: «que le llegue por correo y notificación y en
   ambas que le permita descargar el archivo de respaldo». Además de la
   campana, cada vendedor avisado recibe UN correo con todas sus cotizaciones
   afectadas y el respaldo adjunto; el aviso de la campana lleva
   `tiene_respaldo`/`file_name` y el vendedor lo baja por
   GET /quiebres-stock/:id/respaldo (sin el módulo Gestión de compras: basta
   ser vendedor o dueño de una cotización afectada).
============================================================================ */

const MIGRACION = 'Falta aplicar la migración 20261106_gestion_compras_proveedores_quiebres.sql en Supabase.';
const BUCKET = 'quiebres-stock';
export const MAX_BYTES_RESPALDO = 15 * 1024 * 1024;
const EXTENSIONES = ['pdf', 'png', 'jpg', 'jpeg', 'webp', 'doc', 'docx', 'xls', 'xlsx', 'msg', 'eml'];
const RE_FECHA = /^\d{4}-\d{2}-\d{2}$/;
const RE_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const TIPO_QUIEBRE = 'quiebre_stock';

const texto = (v: any, max: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const correo = (v: any) => String(v ?? '').trim().toLowerCase();
const fechaCorta = (iso: any) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
  return m ? `${m[3]}-${m[2]}-${m[1]}` : '';
};

/* El nombre del archivo llega de multer en latin1: se pasa a UTF-8 cuando corresponde. */
function nombreArchivo(original: any): string {
  const crudo = String(original || 'respaldo');
  let nombre = crudo;
  try {
    const utf8 = Buffer.from(crudo, 'latin1').toString('utf8');
    if (!utf8.includes('�')) nombre = utf8;
  } catch { /* se deja como vino */ }
  return nombre.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').trim().slice(0, 160) || 'respaldo';
}

/* (2026-12-14) Pedido del consolidado (cotización × producto) tal como quedó registrado. */
export type PedidoRegistrado = {
  licitacion_id: number;
  clave: string;
  sku: string | null;
  producto: string | null;
  cantidad: number | null;
  proveedor_id: number | null; // con el que se marcó gestionado
  proveedor_ids: number[]; // los elegidos en «Por comprar» al registrarlo
  estado: 'pendiente' | 'gestionado';
  usuario_email: string | null;
  created_at: string | null;
  gestionado_at: string | null;
  numero_pedido: number | null; // (2026-12-17) N° correlativo del cierre («Pedido Gestionado»)
  // (2026-12-30) Edición de la línea en el Consolidado (migración 20261230_gestion_compras_edicion).
  cantidad_compra: number | null; // lo que se decidió comprar; null = lo que falta (`cantidad`)
  cantidad_compra_por: string | null;
  cantidad_compra_at: string | null;
  eliminado_at: string | null; // se quitó del Consolidado; null = vigente
  eliminado_por: string | null;
  // Cómo está hoy en su cotización (consolidado.ts); lo pone el resumen.
  en_cotizacion?: EnCotizacion;
};
const SIN_EDICION = { cantidad_compra: null, cantidad_compra_por: null, cantidad_compra_at: null, eliminado_at: null, eliminado_por: null };
const COLUMNAS_EDICION = 'cantidad_compra, cantidad_compra_por, cantidad_compra_at, eliminado_at, eliminado_por';
const MIGRACION_EDICION = 'Falta aplicar la migración 20261230_gestion_compras_edicion.sql en Supabase (editar y eliminar líneas del Consolidado).';
export type PedidoVivo = { licitacion_id: number; clave: string; sku: string; producto: string; cantidad: number; proveedor_ids: number[] };

export type CotizacionAfectada = {
  id: number;
  codigo: string | null;
  cliente: string;
  vendedor: string;
  vendedor_correo: string;
  pendiente: number;
};

@Injectable()
export class GestionComprasExtrasService {
  private readonly logger = new Logger(GestionComprasExtrasService.name);

  constructor(
    private supabase: SupabaseService,
    private mailings: MailingsService,
  ) {}

  private get db() {
    return this.supabase.getClient();
  }

  private sinTabla(error: any): boolean {
    return /(schema cache|does not exist|not find|PGRST205|42P01)/i.test(`${error?.code} ${error?.message}`);
  }

  private fallo(error: any): never {
    if (this.sinTabla(error)) throw new BadRequestException(MIGRACION);
    throw new BadRequestException(String(error?.message || 'No se pudo guardar.'));
  }

  /* ------------------------------------------------------------ proveedores */

  /* Listado de proveedores para elegir (lo mínimo: Gestión de compras no exige el módulo Proveedores). */
  // (2026-12-08) Con contacto, correo, teléfono y dirección: van en el PDF de
  // la solicitud de compra del Consolidado.
  async proveedores(): Promise<{ id: number; razon_social: string; rut: string; marcas: string[]; contacto: string; correo: string; telefono: string; direccion: string }[]> {
    const { data, error } = await this.db.from('proveedores').select('*').order('razon_social', { ascending: true }).range(0, 1999);
    if (error) {
      this.logger.warn(`Gestión de compras: no se pudieron leer los proveedores: ${error.message}`);
      return [];
    }
    return ((data || []) as any[]).map((p) => ({
      id: Number(p.id),
      razon_social: String(p.razon_social || ''),
      rut: String(p.rut || ''),
      marcas: Array.isArray(p.marcas) ? p.marcas.map((m: any) => String(m)) : [],
      contacto: String(p.contacto || '').trim(),
      correo: String(p.correo || p.email || '').trim(),
      telefono: String(p.telefono || '').trim(),
      direccion: [p.direccion, p.comuna, p.ciudad].map((x: any) => String(x || '').trim()).filter(Boolean).join(', '),
    }));
  }

  /* Proveedores elegidos por producto: clave → ids. `listo: false` = falta la migración. */
  async asignaciones(): Promise<{ listo: boolean; porClave: Map<string, number[]> }> {
    const porClave = new Map<string, number[]>();
    const { data, error } = await this.db.from('gestion_compras_proveedores').select('clave, proveedor_id').order('id', { ascending: true }).range(0, 9999);
    if (error) {
      if (!this.sinTabla(error)) this.logger.warn(`Gestión de compras: no se pudieron leer los proveedores por producto: ${error.message}`);
      return { listo: false, porClave };
    }
    for (const f of (data || []) as any[]) {
      const k = String(f.clave || '');
      porClave.set(k, [...(porClave.get(k) || []), Number(f.proveedor_id)]);
    }
    return { listo: true, porClave };
  }

  /* Deja EXACTAMENTE estos proveedores para el producto (los que sobran se quitan). */
  async asignar(body: any, email: string) {
    const clave = texto(body?.clave, 300);
    if (!clave) throw new BadRequestException('Falta el producto.');
    const pedidos: number[] = [...new Set<number>((Array.isArray(body?.proveedor_ids) ? body.proveedor_ids : []).map((n: any) => Number(n)).filter((n: number) => Number.isInteger(n) && n > 0))];
    if (pedidos.length > 30) throw new BadRequestException('Son demasiados proveedores para un producto (máximo 30).');
    if (pedidos.length) {
      const { data: existen, error: e0 } = await this.db.from('proveedores').select('id').in('id', pedidos);
      if (e0) throw new BadRequestException(e0.message);
      const validos = new Set(((existen || []) as any[]).map((p) => Number(p.id)));
      const faltan = pedidos.filter((id) => !validos.has(id));
      if (faltan.length) throw new BadRequestException('Uno de los proveedores elegidos ya no existe: actualiza la página.');
    }
    const { data: actuales, error } = await this.db.from('gestion_compras_proveedores').select('id, proveedor_id').eq('clave', clave);
    if (error) this.fallo(error);
    const ya = new Map<number, number>(((actuales || []) as any[]).map((f) => [Number(f.proveedor_id), Number(f.id)]));
    const quitar = [...ya.entries()].filter(([prov]) => !pedidos.includes(prov)).map(([, id]) => id);
    const agregar = pedidos.filter((prov) => !ya.has(prov));
    if (quitar.length) {
      const { error: e1 } = await this.db.from('gestion_compras_proveedores').delete().in('id', quitar);
      if (e1) this.fallo(e1);
    }
    if (agregar.length) {
      const productoId = Number(body?.producto_id) > 0 ? Number(body.producto_id) : null;
      const filas = agregar.map((proveedor_id) => ({ clave, sku: texto(body?.sku, 80) || null, producto: texto(body?.producto, 300) || null, producto_id: productoId, proveedor_id, usuario_email: email || null }));
      const { error: e2 } = await this.db.from('gestion_compras_proveedores').insert(filas);
      if (e2) this.fallo(e2);
    }
    return { clave, proveedor_ids: pedidos };
  }

  /* ------------------------------------------------- pedidos gestionados */
  /* (2026-12-10) Consolidado con una fila por pedido (cotización × producto) y
     el botón «Pedido Gestionado». `listo: false` = falta la migración
     20261210_gestion_compras_pedidos_gestionados.sql. */
  /* (2026-12-14) `registro: true` = la migración 20261214 está aplicada: cada
     pedido queda registrado al aparecer («pendiente») y sale del consolidado
     solo con «Pedido Gestionado». Sin ella, el consolidado sigue en vivo. */
  /* (2026-12-17) `numerado: true` = la migración 20261217_gestion_compras_numero_pedido
     está aplicada: cada cierre lleva su N° correlativo de pedido. */
  /* (2026-12-30) `edicion: true` = la migración 20261230_gestion_compras_edicion
     está aplicada: la cantidad de una línea se edita y la línea se elimina. */
  async pedidosGestionados(): Promise<{ listo: boolean; registro: boolean; numerado: boolean; edicion: boolean; pedidos: PedidoRegistrado[] }> {
    const leer = (columnas: string) => this.db.from('gestion_compras_pedidos_gestionados').select(columnas).order('id', { ascending: true }).range(0, 9999);
    let registro = true;
    let numerado = true;
    let edicion = true;
    const BASE = 'licitacion_id, clave, sku, producto, cantidad, proveedor_id, proveedor_ids, estado, usuario_email, created_at, gestionado_at, numero_pedido';
    let { data, error } = await leer(`${BASE}, ${COLUMNAS_EDICION}`);
    if (error && /cantidad_compra|eliminado_/i.test(String(error.message))) {
      edicion = false;
      ({ data, error } = await leer(BASE));
    }
    if (error && /numero_pedido/i.test(String(error.message))) {
      numerado = false;
      ({ data, error } = await leer('licitacion_id, clave, sku, producto, cantidad, proveedor_id, proveedor_ids, estado, usuario_email, created_at, gestionado_at'));
    }
    if (error && /column|estado|proveedor_ids|gestionado_at/i.test(String(error.message)) && !this.sinTabla(error)) {
      registro = false;
      numerado = false;
      ({ data, error } = await leer('licitacion_id, clave, sku, producto, cantidad, proveedor_id, usuario_email, created_at'));
    }
    if (error) {
      if (!this.sinTabla(error)) this.logger.warn(`Gestión de compras: no se pudieron leer los pedidos gestionados: ${error.message}`);
      return { listo: false, registro: false, numerado: false, edicion: false, pedidos: [] };
    }
    return {
      listo: true,
      registro,
      numerado,
      edicion: edicion && registro,
      pedidos: ((data || []) as any[]).map((f) => ({
        licitacion_id: Number(f.licitacion_id),
        clave: String(f.clave || ''),
        sku: f.sku || null,
        producto: f.producto || null,
        cantidad: f.cantidad != null ? Number(f.cantidad) : null,
        proveedor_id: f.proveedor_id != null ? Number(f.proveedor_id) : null,
        proveedor_ids: Array.isArray(f.proveedor_ids) ? f.proveedor_ids.map(Number) : [],
        estado: f.estado === 'pendiente' ? 'pendiente' : 'gestionado',
        usuario_email: f.usuario_email || null,
        created_at: f.created_at || null,
        gestionado_at: f.gestionado_at || (f.estado === 'pendiente' ? null : f.created_at || null),
        numero_pedido: f.numero_pedido != null ? Number(f.numero_pedido) : null,
        cantidad_compra: f.cantidad_compra != null ? Number(f.cantidad_compra) : null,
        cantidad_compra_por: f.cantidad_compra_por || null,
        cantidad_compra_at: f.cantidad_compra_at || null,
        eliminado_at: f.eliminado_at || null,
        eliminado_por: f.eliminado_por || null,
      })),
    };
  }

  /* (2026-12-14) Registra los pedidos que hoy están en el consolidado: los
     nuevos quedan «pendiente»; de los pendientes se actualizan la cantidad
     (la última que faltaba) y los proveedores. Los gestionados no se tocan.
     (2026-12-30) Si lo que falta alcanza la cantidad editada a mano, la edición
     ya no agrega nada y se quita: vuelve a mandar lo que falta. */
  async registrarPedidos(vivos: PedidoVivo[], existentes: PedidoRegistrado[]): Promise<PedidoRegistrado[]> {
    const porClave = new Map(existentes.map((p) => [`${p.licitacion_id}|${p.clave}`, p]));
    const nuevos: any[] = [];
    const ahora = new Date().toISOString();
    for (const v of vivos) {
      const previo = porClave.get(`${v.licitacion_id}|${v.clave}`);
      if (!previo) {
        nuevos.push({ licitacion_id: v.licitacion_id, clave: v.clave, sku: texto(v.sku, 80) || null, producto: texto(v.producto, 300) || null, cantidad: v.cantidad, proveedor_ids: v.proveedor_ids, estado: 'pendiente', actualizado_at: ahora });
        continue;
      }
      if (previo.estado !== 'pendiente') continue;
      const mismosProv = [...v.proveedor_ids].sort().join(',') === [...previo.proveedor_ids].sort().join(',');
      const edicionAlcanzada = previo.cantidad_compra != null && v.cantidad >= previo.cantidad_compra;
      if (previo.cantidad === v.cantidad && mismosProv && !edicionAlcanzada) continue;
      const sinEdicion = edicionAlcanzada ? { cantidad_compra: null, cantidad_compra_por: null, cantidad_compra_at: null } : {};
      const { error } = await this.db
        .from('gestion_compras_pedidos_gestionados')
        .update({ cantidad: v.cantidad, proveedor_ids: v.proveedor_ids, ...sinEdicion, actualizado_at: ahora })
        .eq('licitacion_id', v.licitacion_id)
        .eq('clave', v.clave)
        .eq('estado', 'pendiente');
      if (error) this.logger.warn(`Gestión de compras: no se pudo actualizar el pedido ${v.licitacion_id}/${v.clave}: ${error.message}`);
      else Object.assign(previo, { cantidad: v.cantidad, proveedor_ids: v.proveedor_ids, ...sinEdicion });
    }
    if (!nuevos.length) return existentes;
    // ignoreDuplicates: si dos pantallas registran a la vez, gana la primera y nada se pisa.
    const { data, error } = await this.db
      .from('gestion_compras_pedidos_gestionados')
      .upsert(nuevos, { onConflict: 'licitacion_id,clave', ignoreDuplicates: true })
      .select('licitacion_id, clave, sku, producto, cantidad, proveedor_ids, created_at');
    if (error) {
      this.logger.warn(`Gestión de compras: no se pudieron registrar ${nuevos.length} pedidos del consolidado: ${error.message}`);
      return existentes;
    }
    const agregados: PedidoRegistrado[] = ((data || []) as any[]).map((f) => ({
      licitacion_id: Number(f.licitacion_id), clave: String(f.clave), sku: f.sku || null, producto: f.producto || null,
      cantidad: f.cantidad != null ? Number(f.cantidad) : null, proveedor_id: null,
      proveedor_ids: Array.isArray(f.proveedor_ids) ? f.proveedor_ids.map(Number) : [], estado: 'pendiente',
      usuario_email: null, created_at: f.created_at || ahora, gestionado_at: null, numero_pedido: null, ...SIN_EDICION,
    }));
    return [...existentes, ...agregados];
  }

  /* (2026-12-30) Un producto cotizado sin SKU que después lo recibió cambia de
     clave (ver consolidado.ts): los proveedores elegidos y las líneas ya
     registradas pasan a la clave nueva. Devuelven si se guardó; si no, todo
     sigue como estaba y se reintenta en la próxima carga. */
  async cambiarClaveProveedores(de: string, a: { clave: string; sku: string }): Promise<boolean> {
    const { error } = await this.db.from('gestion_compras_proveedores').update({ clave: a.clave, sku: texto(a.sku, 80) || null }).eq('clave', de);
    if (error) this.logger.warn(`Gestión de compras: los proveedores de ${de} no pasaron a ${a.clave}: ${error.message}`);
    return !error;
  }
  async cambiarClaveLinea(licitacionId: number, de: string, a: { clave: string; sku: string }): Promise<boolean> {
    const { error } = await this.db.from('gestion_compras_pedidos_gestionados').update({ clave: a.clave, sku: texto(a.sku, 80) || null }).eq('licitacion_id', licitacionId).eq('clave', de);
    if (error) this.logger.warn(`Gestión de compras: la línea ${licitacionId}/${de} no pasó a ${a.clave}: ${error.message}`);
    return !error;
  }

  /* La cotización ahora pide menos que lo registrado en una línea pendiente. */
  async bajarCantidadLinea(licitacionId: number, clave: string, cantidad: number): Promise<boolean> {
    const { error } = await this.db.from('gestion_compras_pedidos_gestionados').update({ cantidad, actualizado_at: new Date().toISOString() }).eq('licitacion_id', licitacionId).eq('clave', clave).eq('estado', 'pendiente');
    if (error) this.logger.warn(`Gestión de compras: no se pudo ajustar la cantidad de ${licitacionId}/${clave}: ${error.message}`);
    return !error;
  }

  /* Estado de unas cotizaciones (para las líneas cuya cotización no viene en el resumen). */
  async estadosDeCotizaciones(ids: number[]): Promise<Map<number, string>> {
    const estados = new Map<number, string>();
    for (let i = 0; i < ids.length; i += 150) {
      const { data, error } = await this.db.from('licitaciones').select('id, estado').in('id', ids.slice(i, i + 150));
      if (error) { this.logger.warn(`Gestión de compras: no se pudo leer el estado de las cotizaciones: ${error.message}`); break; }
      for (const l of (data || []) as any[]) estados.set(Number(l.id), String(l.estado || ''));
    }
    return estados;
  }

  /* (2026-12-30) Pedido de Ariel: en el Consolidado, «editar la columna "Falta
     comprar" para aumentar el valor y además eliminar una línea de producto».
     Vale para las líneas pendientes y para las de un pedido ya gestionado.
       · { cantidad }: lo que se va a comprar. En una pendiente no puede ser
         menos de lo que falta; en una gestionada se corrige libremente (el
         pedido al proveedor ya se hizo). `cantidad: null` vuelve a lo que falta.
       · { eliminado: true | false }: quita la línea o la restaura. No cambia la
         cotización: si el producto sigue faltando, sigue en «Por comprar».
     `registro` = los datos de la línea, por si todavía no está registrada (se
     le acaba de elegir proveedor y el resumen no se ha vuelto a pedir). */
  async ajustarLinea(body: any, email: string) {
    const licId = Number(body?.licitacion_id);
    const clave = texto(body?.clave, 300);
    if (!Number.isInteger(licId) || licId <= 0 || !clave) throw new BadRequestException('Falta la línea (cotización y producto).');
    const { listo, edicion, pedidos: guardados } = await this.pedidosGestionados();
    if (!listo || !edicion) throw new BadRequestException(MIGRACION_EDICION);
    const esta = (p: PedidoRegistrado) => p.licitacion_id === licId && p.clave === clave;
    let linea = guardados.find(esta);
    if (!linea && Number(body?.registro?.cantidad) > 0) {
      const proveedores = (Array.isArray(body.registro.proveedor_ids) ? body.registro.proveedor_ids : []).map(Number).filter((n: number) => Number.isInteger(n) && n > 0);
      linea = (await this.registrarPedidos([{ licitacion_id: licId, clave, sku: texto(body.registro.sku, 80), producto: texto(body.registro.producto, 300), cantidad: Number(body.registro.cantidad), proveedor_ids: proveedores }], guardados)).find(esta);
    }
    if (!linea) throw new BadRequestException('Esa línea ya no está en el Consolidado: actualiza la página.');
    const ahora = new Date().toISOString();
    let cambios: Partial<PedidoRegistrado>;
    if (typeof body?.eliminado === 'boolean') {
      cambios = body.eliminado ? { eliminado_at: ahora, eliminado_por: email || null } : { eliminado_at: null, eliminado_por: null };
    } else {
      if (linea.eliminado_at) throw new BadRequestException('Esa línea fue eliminada del Consolidado: restáurala antes de cambiar su cantidad.');
      const falta = Number(linea.cantidad) || 0;
      let cantidad: number | null = null;
      if (body?.cantidad != null && body.cantidad !== '') {
        cantidad = Number(body.cantidad);
        if (!Number.isFinite(cantidad) || cantidad <= 0 || cantidad > 1_000_000) throw new BadRequestException('Escribe una cantidad mayor que cero.');
        if (linea.estado === 'pendiente' && cantidad < falta) throw new BadRequestException(`A la cotización #${licId} le faltan ${falta.toLocaleString('es-CL')} de este producto: la cantidad a comprar no puede ser menor.`);
        if (linea.estado === 'pendiente' && cantidad === falta) cantidad = null;
      }
      cambios = { cantidad_compra: cantidad, cantidad_compra_por: cantidad == null ? null : email || null, cantidad_compra_at: cantidad == null ? null : ahora };
    }
    const { error } = await this.db.from('gestion_compras_pedidos_gestionados').update({ ...cambios, actualizado_at: ahora }).eq('licitacion_id', licId).eq('clave', clave);
    if (error) throw new BadRequestException(String(error.message || 'No se pudo guardar el cambio.'));
    return { licitacion_id: licId, clave, ...cambios };
  }

  /* Marca (o desmarca) un pedido como gestionado. */
  async marcarPedidoGestionado(body: any, email: string) {
    const licId = Number(body?.licitacion_id);
    const clave = texto(body?.clave, 300);
    if (!Number.isInteger(licId) || licId <= 0 || !clave) throw new BadRequestException('Falta el pedido (cotización y producto).');
    const gestionado = body?.gestionado !== false;
    const tabla = this.db.from('gestion_compras_pedidos_gestionados');
    const sinMigracion = (error: any) => {
      if (this.sinTabla(error)) throw new BadRequestException('Falta aplicar la migración 20261210_gestion_compras_pedidos_gestionados.sql en Supabase.');
      throw new BadRequestException(String(error?.message || 'No se pudo guardar.'));
    };
    const { registro } = await this.pedidosGestionados();
    if (!gestionado) {
      // (2026-12-14) Con el registro, «Deshacer» lo devuelve a pendiente: sigue en el consolidado.
      const { error } = registro
        ? await tabla.update({ estado: 'pendiente', gestionado_at: null, usuario_email: null, proveedor_id: null, actualizado_at: new Date().toISOString() }).eq('licitacion_id', licId).eq('clave', clave)
        : await tabla.delete().eq('licitacion_id', licId).eq('clave', clave);
      if (error) sinMigracion(error);
      return { licitacion_id: licId, clave, gestionado: false };
    }
    const proveedorId = Number(body?.proveedor_id) > 0 ? Number(body.proveedor_id) : null;
    const cantidad = Number(body?.cantidad);
    const ahora = new Date().toISOString();
    const fila: Record<string, any> = {
      licitacion_id: licId,
      clave,
      sku: texto(body?.sku, 80) || null,
      producto: texto(body?.producto, 300) || null,
      proveedor_id: proveedorId,
      cantidad: Number.isFinite(cantidad) && cantidad > 0 ? cantidad : null,
      usuario_email: email || null,
      ...(registro ? { estado: 'gestionado', gestionado_at: ahora, actualizado_at: ahora } : {}),
    };
    // La cantidad registrada se conserva si la pantalla no manda una (pedido ya sin faltante).
    if (fila.cantidad == null) delete fila.cantidad;
    const { data, error } = await this.db
      .from('gestion_compras_pedidos_gestionados')
      .upsert(fila, { onConflict: 'licitacion_id,clave' })
      .select(registro ? 'licitacion_id, clave, proveedor_id, usuario_email, created_at, gestionado_at' : 'licitacion_id, clave, proveedor_id, usuario_email, created_at')
      .single();
    if (error) sinMigracion(error);
    return { ...(data as any), gestionado_at: (data as any)?.gestionado_at || (data as any)?.created_at || ahora, gestionado: true };
  }

  /* (2026-12-17) Pedido de Ariel: el Consolidado se agrupa por proveedor y
     «Pedido Gestionado» CIERRA LA FILA: todos sus pedidos quedan gestionados
     con ese proveedor y con el MISMO `gestionado_at`. Ese momento compartido
     es lo que identifica el cierre: la pantalla agrupa los gestionados por
     proveedor + momento, y lo que entre después forma una fila nueva.
     Con `gestionado: false` devuelve a pendientes los pedidos indicados.
     (2026-12-17) «Se debe generar un número correlativo de pedido»: cada
     cierre toma el siguiente número de la secuencia y lo comparten todos sus
     pedidos. «Deshacer» lo quita; el número no se reutiliza. */
  async marcarPedidosGestionados(body: any, email: string) {
    const vistos = new Set<string>();
    const pedidos: { licitacion_id: number; clave: string; sku: string | null; producto: string | null; cantidad: number | null }[] = [];
    for (const p of Array.isArray(body?.pedidos) ? body.pedidos : []) {
      const licId = Number(p?.licitacion_id);
      const clave = texto(p?.clave, 300);
      if (!Number.isInteger(licId) || licId <= 0 || !clave || vistos.has(`${licId}|${clave}`)) continue;
      vistos.add(`${licId}|${clave}`);
      const cantidad = Number(p?.cantidad);
      pedidos.push({ licitacion_id: licId, clave, sku: texto(p?.sku, 80) || null, producto: texto(p?.producto, 300) || null, cantidad: Number.isFinite(cantidad) && cantidad > 0 ? cantidad : null });
    }
    if (!pedidos.length) throw new BadRequestException('Faltan los pedidos de la fila (cotización y producto).');
    if (pedidos.length > 500) throw new BadRequestException('Son demasiados pedidos para un solo cierre (máximo 500).');
    const gestionado = body?.gestionado !== false;
    const sinMigracion = (error: any) => {
      if (this.sinTabla(error)) throw new BadRequestException('Falta aplicar la migración 20261210_gestion_compras_pedidos_gestionados.sql en Supabase.');
      throw new BadRequestException(String(error?.message || 'No se pudo guardar.'));
    };
    const { registro, numerado, edicion, pedidos: guardados } = await this.pedidosGestionados();
    const ahora = new Date().toISOString();
    if (!gestionado) {
      // (2026-12-30) Las líneas eliminadas de ese mismo cierre también vuelven a
      // pendientes (siguen eliminadas): si se restauran, no reviven un pedido deshecho.
      const cierres = [...new Set(guardados.filter((g) => g.estado === 'gestionado' && g.gestionado_at && vistos.has(`${g.licitacion_id}|${g.clave}`)).map((g) => String(g.gestionado_at)))];
      for (let i = 0; i < pedidos.length; i += 10) {
        const resultados = await Promise.all(
          pedidos.slice(i, i + 10).map((p) => {
            const tabla = this.db.from('gestion_compras_pedidos_gestionados');
            return registro
              ? tabla.update({ estado: 'pendiente', gestionado_at: null, usuario_email: null, proveedor_id: null, actualizado_at: ahora, ...(numerado ? { numero_pedido: null } : {}) }).eq('licitacion_id', p.licitacion_id).eq('clave', p.clave)
              : tabla.delete().eq('licitacion_id', p.licitacion_id).eq('clave', p.clave);
          }),
        );
        const fallo = resultados.find((r: any) => r?.error);
        if (fallo) sinMigracion((fallo as any).error);
      }
      if (edicion && cierres.length) {
        const { error } = await this.db
          .from('gestion_compras_pedidos_gestionados')
          .update({ estado: 'pendiente', gestionado_at: null, usuario_email: null, proveedor_id: null, actualizado_at: ahora, ...(numerado ? { numero_pedido: null } : {}) })
          .in('gestionado_at', cierres)
          .not('eliminado_at', 'is', null);
        if (error) this.logger.warn(`Gestión de compras: las líneas eliminadas del pedido deshecho no quedaron pendientes: ${error.message}`);
      }
      return { gestionado: false, pedidos: pedidos.length };
    }
    const proveedorId = Number(body?.proveedor_id) > 0 ? Number(body.proveedor_id) : null;
    if (!proveedorId) throw new BadRequestException('Falta el proveedor con que se gestionó el pedido.');
    // N° correlativo del cierre. Si la secuencia falla, el cierre se guarda igual, sin número.
    let numero: number | null = null;
    if (numerado) {
      const { data: siguiente, error: eNumero } = await this.db.rpc('gestion_compras_siguiente_pedido');
      if (eNumero) this.logger.warn(`Gestión de compras: no se pudo tomar el N° de pedido: ${eNumero.message}`);
      else if (Number(siguiente) > 0) numero = Number(siguiente);
    }
    const base = (p: (typeof pedidos)[number]) => ({
      licitacion_id: p.licitacion_id,
      clave: p.clave,
      sku: p.sku,
      producto: p.producto,
      proveedor_id: proveedorId,
      usuario_email: email || null,
      ...(registro ? { estado: 'gestionado', gestionado_at: ahora, actualizado_at: ahora } : {}),
      ...(numerado ? { numero_pedido: numero } : {}),
    });
    // Dos tandas: en una subida por lote todas las filas deben traer las mismas
    // columnas, y a un pedido ya sin faltante no se le manda cantidad para que
    // conserve la registrada (mandarla vacía la borraría).
    const conCantidad = pedidos.filter((p) => p.cantidad != null).map((p) => ({ ...base(p), cantidad: p.cantidad }));
    const sinCantidad = pedidos.filter((p) => p.cantidad == null).map((p) => base(p));
    for (const tanda of [conCantidad, sinCantidad]) {
      if (!tanda.length) continue;
      const { error } = await this.db.from('gestion_compras_pedidos_gestionados').upsert(tanda, { onConflict: 'licitacion_id,clave' });
      if (error) sinMigracion(error);
    }
    return { gestionado: true, pedidos: pedidos.length, proveedor_id: proveedorId, usuario_email: email || null, gestionado_at: ahora, numero_pedido: numero };
  }

  /* (2026-12-17) Pedido de Ariel: «cuando se genera un nuevo retiro, se debe
     permitir asignar a uno de los pedidos que se crea en consolidado de
     compra». Los retiros (Despachos y choferes) asignados a cada pedido
     numerado, para mostrarlos en su fila: N° de pedido → retiros no
     cancelados. Sin la migración 20261218_viajes_pedido_compra.sql, ninguno.
     (2026-12-18) Un retiro puede llevar más de un pedido: sale en cada uno. */
  async retirosDePedidos(): Promise<Record<number, { estado: string; chofer_nombre: string | null; ruta_fecha: string | null }[]>> {
    const porPedido: Record<number, { estado: string; chofer_nombre: string | null; ruta_fecha: string | null }[]> = {};
    const { data, error } = await this.db
      .from('viajes')
      .select('estado, chofer_id, ruta_fecha, pedido_compra_numeros')
      .neq('pedido_compra_numeros', '{}')
      .neq('estado', 'Cancelado')
      .order('created_at', { ascending: true })
      .limit(2000);
    if (error || !data?.length) return porPedido;
    const choferIds = [...new Set((data as any[]).map((v) => v.chofer_id).filter(Boolean))];
    const nombres = new Map<string, string>();
    if (choferIds.length) {
      const { data: choferes } = await this.db.from('choferes').select('id, nombre').in('id', choferIds);
      for (const c of (choferes || []) as any[]) nombres.set(String(c.id), String(c.nombre || ''));
    }
    for (const v of data as any[]) {
      for (const x of Array.isArray(v.pedido_compra_numeros) ? v.pedido_compra_numeros : []) {
        const n = Number(x);
        if (!n) continue;
        (porPedido[n] ||= []).push({ estado: String(v.estado || ''), chofer_nombre: nombres.get(String(v.chofer_id)) || null, ruta_fecha: v.ruta_fecha || null });
      }
    }
    return porPedido;
  }

  /* ------------------------------------------------------ reparto de stock */
  /* (2026-12-17) Pedido de Ariel: «el stock se debe asignar según lo decidido
     por el usuario», no a la primera cotización que llega. Aquí se guardan y
     se leen esas decisiones (producto → cotización → unidades); cómo se
     aplican está en reparto-stock.ts. `listo: false` = falta la migración
     20261217_gestion_compras_reparto_stock.sql (no se puede asignar).
     (2026-12-30) `despachado_base` = lo que llevaba despachado al asignar; sin
     la migración 20261230_gestion_compras_edicion.sql no se conoce. */
  async repartos(): Promise<{ listo: boolean; porClave: DecisionesGuardadas }> {
    const porClave: DecisionesGuardadas = new Map();
    const leer = (columnas: string) => this.db.from('gestion_compras_reparto_stock').select(columnas).order('id', { ascending: true }).range(0, 9999);
    let { data, error } = await leer('clave, licitacion_id, cantidad, despachado_base');
    if (error && /despachado_base/i.test(String(error.message))) ({ data, error } = await leer('clave, licitacion_id, cantidad'));
    if (error) {
      if (!this.sinTabla(error)) this.logger.warn(`Gestión de compras: no se pudo leer el reparto de stock: ${error.message}`);
      return { listo: false, porClave };
    }
    for (const f of (data || []) as any[]) {
      const clave = String(f.clave || '');
      const licId = Number(f.licitacion_id);
      if (!clave || !licId) continue;
      if (!porClave.has(clave)) porClave.set(clave, new Map());
      porClave.get(clave)!.set(licId, { cantidad: Math.max(0, Number(f.cantidad) || 0), base: f.despachado_base != null ? Number(f.despachado_base) : null });
    }
    return { listo: true, porClave };
  }

  /* Guarda las asignaciones de UN producto: las de todas sus cotizaciones
     («Repartir stock») o la de una sola (columna «Asignado» de Cotizaciones,
     2026-12-30). `automatico: true` las borra todas. Solo se escriben las
     cotizaciones que vienen: las que no están en pantalla (por el filtro de
     fecha) conservan lo que tenían. */
  async guardarReparto(body: any, email: string) {
    const clave = texto(body?.clave, 300);
    if (!clave) throw new BadRequestException('Falta el producto.');
    const sinMigracion = (error: any): never => {
      if (this.sinTabla(error)) throw new BadRequestException('Falta aplicar la migración 20261217_gestion_compras_reparto_stock.sql en Supabase.');
      throw new BadRequestException(String(error?.message || 'No se pudo guardar el reparto.'));
    };
    if (body?.automatico === true) {
      const { error } = await this.db.from('gestion_compras_reparto_stock').delete().eq('clave', clave);
      if (error) sinMigracion(error);
      return { clave, automatico: true, asignaciones: [] };
    }
    const ahora = new Date().toISOString();
    const porLic = new Map<number, { cantidad: number; base: number | null }>();
    for (const a of Array.isArray(body?.asignaciones) ? body.asignaciones : []) {
      const licId = Number(a?.licitacion_id);
      const cantidad = Number(a?.cantidad);
      if (!Number.isInteger(licId) || licId <= 0) continue;
      if (!Number.isFinite(cantidad) || cantidad < 0) throw new BadRequestException(`La cantidad para la cotización #${licId} no es válida.`);
      const base = Number(a?.despachado);
      porLic.set(licId, { cantidad, base: a?.despachado != null && Number.isFinite(base) && base >= 0 ? base : null });
    }
    if (!porLic.size) throw new BadRequestException('Indica cuántas unidades van a cada cotización.');
    if (porLic.size > 500) throw new BadRequestException('Son demasiadas cotizaciones para un solo reparto (máximo 500).');
    const filas = [...porLic].map(([licitacion_id, a]) => ({ clave, licitacion_id, cantidad: a.cantidad, despachado_base: a.base, usuario_email: email || null, updated_at: ahora }));
    const guardar = (f: any[]) => this.db.from('gestion_compras_reparto_stock').upsert(f, { onConflict: 'clave,licitacion_id' });
    let { error } = await guardar(filas);
    if (error && /despachado_base/i.test(String(error.message))) ({ error } = await guardar(filas.map(({ despachado_base: _sin, ...f }) => f)));
    if (error) sinMigracion(error);
    return { clave, automatico: false, asignaciones: filas.map((f) => ({ licitacion_id: f.licitacion_id, cantidad: f.cantidad })) };
  }

  /* Alta rápida de un proveedor desde Gestión de compras (solo lo esencial; el resto se completa en Proveedores). */
  async crearProveedor(body: any, email: string) {
    const razon = texto(body?.razon_social, 160);
    if (razon.length < 2) throw new BadRequestException('Escribe la razón social del proveedor.');
    const { data: repetidos } = await this.db.from('proveedores').select('id, razon_social').ilike('razon_social', razon.replace(/[%_\\]/g, (c) => `\\${c}`)).limit(1);
    const repetido = ((repetidos || []) as any[])[0];
    if (repetido) return { id: Number(repetido.id), razon_social: String(repetido.razon_social || ''), rut: '', marcas: [], existia: true };
    const { data, error } = await this.db.from('proveedores').insert({ razon_social: razon, rut: texto(body?.rut, 20) || null, creado_por: email || null }).select('id, razon_social, rut').single();
    if (error) throw new BadRequestException(error.message);
    return { id: Number(data.id), razon_social: String(data.razon_social || ''), rut: String(data.rut || ''), marcas: [], existia: false };
  }

  /* --------------------------------------------------------------- quiebres */

  private vistaQuiebre(q: any) {
    return {
      id: Number(q.id),
      clave: String(q.clave || ''),
      sku: q.sku || '',
      producto: q.producto || '',
      producto_id: q.producto_id == null ? null : Number(q.producto_id),
      motivo: q.motivo || '',
      fecha_estimada: q.fecha_estimada ? String(q.fecha_estimada).slice(0, 10) : null,
      cotizaciones: (Array.isArray(q.cotizaciones) ? q.cotizaciones : []) as CotizacionAfectada[],
      tiene_respaldo: !!q.storage_path,
      file_name: q.file_name || null,
      declarado_por: q.declarado_por || '',
      created_at: q.created_at,
    };
  }

  /* Quiebres activos, del más nuevo al más antiguo. `listo: false` = falta la migración. */
  async quiebresActivos(): Promise<{ listo: boolean; quiebres: ReturnType<GestionComprasExtrasService['vistaQuiebre']>[] }> {
    const { data, error } = await this.db.from('quiebres_stock').select('*').eq('estado', 'activo').order('id', { ascending: false }).range(0, 999);
    if (error) {
      if (!this.sinTabla(error)) this.logger.warn(`Gestión de compras: no se pudieron leer los quiebres de stock: ${error.message}`);
      return { listo: false, quiebres: [] };
    }
    return { listo: true, quiebres: ((data || []) as any[]).map((q) => this.vistaQuiebre(q)) };
  }

  /* (2026-12-18) Productos con quiebre vigente para el resto del equipo: la
     ventana «Nueva solicitud» de Postventa (asunto «Quiebre de stock») y el
     aviso por línea al crear una cotización. Va sin las cotizaciones afectadas
     ni el respaldo: solo qué producto, por qué y hasta cuándo. Si falta la
     tabla o falla la lectura devuelve la lista vacía (nadie se queda sin
     cotizar por esto). */
  async quiebresVigentes() {
    const { data, error } = await this.db
      .from('quiebres_stock')
      .select('id, sku, producto, producto_id, motivo, fecha_estimada, created_at')
      .eq('estado', 'activo')
      .order('id', { ascending: false })
      .range(0, 999);
    if (error) {
      if (!this.sinTabla(error)) this.logger.warn(`No se pudieron leer los quiebres de stock vigentes: ${error.message}`);
      return { quiebres: [] };
    }
    return {
      quiebres: ((data || []) as any[]).map((q) => ({
        id: Number(q.id),
        sku: String(q.sku || '').trim(),
        producto: String(q.producto || '').trim(),
        producto_id: q.producto_id == null ? null : Number(q.producto_id),
        motivo: String(q.motivo || '').trim(),
        fecha_estimada: q.fecha_estimada ? String(q.fecha_estimada).slice(0, 10) : null,
        desde: q.created_at || null,
      })),
    };
  }

  /* Declara el quiebre de un producto y avisa a los vendedores de las cotizaciones afectadas. */
  async declarar(
    body: any,
    file: Express.Multer.File | undefined,
    email: string,
    afectadas: CotizacionAfectada[],
    producto: { clave: string; sku: string; producto: string; producto_id: number | null },
  ) {
    if (!afectadas.length) throw new BadRequestException('Ese producto no tiene unidades por despachar en ninguna cotización adjudicada: no hay a quién avisar.');
    const { data: previos, error: e0 } = await this.db.from('quiebres_stock').select('id').eq('estado', 'activo').eq('clave', producto.clave).limit(1);
    if (e0) this.fallo(e0);
    if ((previos || []).length) throw new BadRequestException('Ese producto ya tiene un quiebre de stock declarado. Quítalo primero si quieres declararlo de nuevo.');

    const fecha = RE_FECHA.test(String(body?.fecha_estimada || '')) ? String(body.fecha_estimada) : null;
    const motivo = texto(body?.motivo, 400);
    let respaldo: Record<string, any> = {};
    if (file?.buffer?.length) {
      if (file.size > MAX_BYTES_RESPALDO) throw new BadRequestException('El respaldo supera los 15 MB.');
      const nombre = nombreArchivo(file.originalname);
      const ext = (nombre.split('.').pop() || '').toLowerCase();
      if (!EXTENSIONES.includes(ext)) throw new BadRequestException(`El respaldo debe ser PDF, imagen, Word, Excel o correo (${EXTENSIONES.join(', ')}).`);
      const ruta = `${new Date().toISOString().slice(0, 7)}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
      const { error: eSubida } = await this.db.storage.from(BUCKET).upload(ruta, file.buffer, { contentType: file.mimetype || 'application/octet-stream', upsert: false });
      if (eSubida) throw new BadRequestException(/bucket/i.test(String(eSubida.message)) ? MIGRACION : `No se pudo subir el respaldo: ${eSubida.message}`);
      respaldo = { bucket: BUCKET, storage_path: ruta, file_name: nombre, mime_type: file.mimetype || null, size_bytes: file.size };
    }
    const { data, error } = await this.db
      .from('quiebres_stock')
      .insert({ clave: producto.clave, sku: producto.sku || null, producto: producto.producto, producto_id: producto.producto_id, motivo: motivo || null, fecha_estimada: fecha, cotizaciones: afectadas, declarado_por: email || null, ...respaldo })
      .select('*')
      .single();
    if (error) {
      if (respaldo.storage_path) await this.db.storage.from(BUCKET).remove([respaldo.storage_path]).then(() => undefined, () => undefined);
      this.fallo(error);
    }
    const vista = this.vistaQuiebre(data);
    const avisados = await this.avisar(vista, email);
    const adjunto = respaldo.storage_path && file?.buffer?.length
      ? { filename: String(respaldo.file_name), content: file.buffer, contentType: file.mimetype || undefined }
      : null;
    const correos = await this.avisarPorCorreo(vista, email, adjunto);
    this.logger.log(
      `Quiebre de stock declarado por ${email}: ${producto.sku || producto.producto} · ${afectadas.length} cotización(es) · ` +
        `${avisados} aviso(s) · ${correos.enviados} correo(s)${correos.fallidos ? ` (${correos.fallidos} no salieron)` : ''}`,
    );
    return { quiebre: vista, avisados, correos: correos.enviados, correos_fallidos: correos.fallidos };
  }

  /* Vendedores a avisar: correo válido y distinto de quien declara (no se avisa a sí mismo). */
  private destinatarios(q: ReturnType<GestionComprasExtrasService['vistaQuiebre']>, declaradoPor: string) {
    return q.cotizaciones.filter((c) => RE_EMAIL.test(correo(c.vendedor_correo)) && correo(c.vendedor_correo) !== correo(declaradoPor));
  }

  /* (2026-11-09) UN correo por vendedor con todas sus cotizaciones afectadas y
     el respaldo adjunto. Se envían en paralelo (cada uno con su propio tope de
     tiempo en el SMTP). Nunca lanza: si un correo no sale, la campana ya quedó. */
  private async avisarPorCorreo(
    q: ReturnType<GestionComprasExtrasService['vistaQuiebre']>,
    declaradoPor: string,
    adjunto: { filename: string; content: Buffer; contentType?: string } | null,
  ): Promise<{ enviados: number; fallidos: number }> {
    const porVendedor = new Map<string, { nombre: string; cotizaciones: CotizacionAfectada[] }>();
    for (const c of this.destinatarios(q, declaradoPor)) {
      const para = correo(c.vendedor_correo);
      const e = porVendedor.get(para) || { nombre: '', cotizaciones: [] };
      // `vendedor` cae al correo cuando no hay nombre: en ese caso el saludo va sin nombre.
      if (!e.nombre && c.vendedor && !RE_EMAIL.test(c.vendedor)) e.nombre = String(c.vendedor).trim();
      e.cotizaciones.push(c);
      porVendedor.set(para, e);
    }
    if (!porVendedor.size) return { enviados: 0, fallidos: 0 };

    const quien = correo(declaradoPor);
    let quienNombre = '';
    if (quien) {
      try {
        const { data: p } = await this.db.from('profiles').select('nombre').ilike('email', quien).maybeSingle();
        quienNombre = String((p as any)?.nombre || '').trim();
      } catch { /* sin nombre: va el correo */ }
    }
    const base = String(process.env.APP_PUBLIC_URL || process.env.PUBLIC_APP_URL || process.env.FRONTEND_URL || '')
      .trim()
      .replace(/\/+$/, '');

    const resultados = await Promise.allSettled(
      [...porVendedor.entries()].map(([para, v]) => {
        const plantilla = plantillaQuiebreStock({
          vendedorNombre: v.nombre || null,
          producto: q.producto,
          sku: q.sku || null,
          motivo: q.motivo || null,
          fechaEstimada: q.fecha_estimada ? fechaCorta(q.fecha_estimada) : null,
          declaradoPorNombre: quienNombre || quien || 'Compras',
          declaradoPorCorreo: quienNombre && quien ? quien : null,
          cotizaciones: v.cotizaciones.map((c) => ({ id: c.id, codigo: c.codigo, cliente: c.cliente, pendiente: c.pendiente, enlace: base ? `${base}/detalle/${c.id}` : null })),
          respaldoNombre: adjunto?.filename || null,
        });
        return this.mailings
          .enviarUno({
            para,
            asunto: plantilla.asunto,
            cuerpoHtml: plantilla.html,
            // Si el vendedor responde, le llega a quien declaró el quiebre.
            replyTo: RE_EMAIL.test(quien) ? quien : undefined,
            attachments: adjunto ? [adjunto] : undefined,
          })
          .catch((e: any) => {
            this.logger.warn(`Quiebre de stock ${q.id}: el correo a ${para} no salió (la campana sí quedó): ${e?.message || e}`);
            throw e;
          });
      }),
    );
    const enviados = resultados.filter((r) => r.status === 'fulfilled').length;
    return { enviados, fallidos: resultados.length - enviados };
  }

  /* Un aviso por (vendedor, cotización). Quien declara no se avisa a sí mismo. Nunca lanza. */
  private async avisar(q: ReturnType<GestionComprasExtrasService['vistaQuiebre']>, declaradoPor: string): Promise<number> {
    try {
      const filas = this.destinatarios(q, declaradoPor)
        .map((c) => ({
          user_email: correo(c.vendedor_correo),
          tipo: TIPO_QUIEBRE,
          mensaje:
            `Quiebre de stock: «${q.producto}»${q.sku ? ` (${q.sku})` : ''} no está disponible. Afecta tu cotización #${c.id}${c.cliente ? ` de ${c.cliente}` : ''}: ` +
            `${Number(c.pendiente).toLocaleString('es-CL')} unidad${Number(c.pendiente) === 1 ? '' : 'es'} por despachar.` +
            (q.fecha_estimada ? ` Reposición estimada: ${fechaCorta(q.fecha_estimada)}.` : '') +
            (q.motivo ? ` ${q.motivo}` : ''),
          link: `/detalle/${c.id}`,
          metadata: {
            licitacion_id: c.id, id_licitacion: c.codigo, quiebre_id: q.id, sku: q.sku || null, producto: q.producto, pendiente: c.pendiente,
            fecha_estimada: q.fecha_estimada, cliente: c.cliente, declarado_por: declaradoPor,
            // (2026-11-09) La campana y la ventana flotante muestran «Descargar respaldo».
            tiene_respaldo: q.tiene_respaldo, file_name: q.file_name,
          },
        }));
      if (!filas.length) return 0;
      const { error } = await this.db.from('notificaciones').insert(filas);
      if (error) throw new Error(error.message);
      return filas.length;
    } catch (e: any) {
      this.logger.warn(`No se pudo avisar el quiebre de stock ${q.id}: ${e?.message || e}`);
      return 0;
    }
  }

  /* URL firmada (10 min) del respaldo de un quiebre. */
  async urlRespaldo(id: number) {
    const { data, error } = await this.db.from('quiebres_stock').select('id, bucket, storage_path, file_name').eq('id', id).maybeSingle();
    if (error) this.fallo(error);
    if (!data?.storage_path) throw new NotFoundException('Ese quiebre no tiene documento de respaldo.');
    const firmada = await this.db.storage.from(data.bucket || BUCKET).createSignedUrl(String(data.storage_path), 600, { download: data.file_name || true });
    if (firmada.error || !firmada.data?.signedUrl) throw new BadRequestException('No se pudo generar el enlace del respaldo.');
    return { url: firmada.data.signedUrl, file_name: data.file_name || null };
  }

  /* (2026-11-09) El mismo respaldo, para quien recibió el aviso (campana o
     ventana flotante) sin tener el módulo Gestión de compras. Puede bajarlo:
     el vendedor avisado de una cotización afectada, el dueño ACTUAL de alguna
     de ellas (si se reasignó después), un admin o quien tenga `gestion_compras`. */
  async urlRespaldoAvisado(id: number, user: { id?: string; email?: string } | null | undefined) {
    const { data, error } = await this.db.from('quiebres_stock').select('id, cotizaciones').eq('id', id).maybeSingle();
    if (error) this.fallo(error);
    if (!data) throw new NotFoundException('Ese quiebre de stock ya no existe.');
    const yo = correo(user?.email);
    const cots = (Array.isArray(data.cotizaciones) ? data.cotizaciones : []) as CotizacionAfectada[];
    let puede = !!yo && cots.some((c) => correo(c?.vendedor_correo) === yo);
    if (!puede && yo) {
      const ids = cots.map((c) => Number(c?.id)).filter((n) => Number.isInteger(n) && n > 0);
      if (ids.length) {
        const { data: lics } = await this.db.from('licitaciones').select('vendedor_correo, creado_por').in('id', ids);
        puede = ((lics || []) as any[]).some((l) => (correo(l.vendedor_correo) || correo(l.creado_por)) === yo);
      }
    }
    if (!puede) puede = await this.tieneGestionCompras(user?.id);
    if (!puede) throw new ForbiddenException('El respaldo de este quiebre de stock es para los vendedores de las cotizaciones afectadas.');
    return this.urlRespaldo(id);
  }

  /* Mismo cálculo que GestionComprasGuard: admin o módulo `gestion_compras` en los permisos efectivos. */
  private async tieneGestionCompras(userId?: string): Promise<boolean> {
    if (!userId) return false;
    const { data: perfil } = await this.db.from('profiles').select('rol, permission_profile_id').eq('id', userId).maybeSingle();
    const rol = String(perfil?.rol || '').trim().toLowerCase();
    if (esRolAdmin(rol)) return true;
    let permisosPerfil: any = null;
    if (perfil?.permission_profile_id) {
      const { data: asignado } = await this.db.from('permission_profiles').select('permisos').eq('id', perfil.permission_profile_id).maybeSingle();
      permisosPerfil = asignado?.permisos ?? null;
    }
    return permisosEfectivos(rol, permisosPerfil).includes('gestion_compras');
  }

  /* Saca el quiebre de la pestaña. `resolucion`: 'despachado' (automático) o 'manual'. */
  async resolver(ids: number[], resolucion: 'despachado' | 'manual', email: string | null): Promise<number> {
    const lista = [...new Set(ids.map(Number).filter((n) => n > 0))];
    if (!lista.length) return 0;
    const { data, error } = await this.db
      .from('quiebres_stock')
      .update({ estado: 'resuelto', resuelto_at: new Date().toISOString(), resuelto_por: email, resolucion })
      .in('id', lista)
      .eq('estado', 'activo')
      .select('id');
    if (error) {
      if (resolucion === 'manual') this.fallo(error);
      this.logger.warn(`No se pudieron cerrar los quiebres despachados: ${error.message}`);
      return 0;
    }
    return (data || []).length;
  }
}
