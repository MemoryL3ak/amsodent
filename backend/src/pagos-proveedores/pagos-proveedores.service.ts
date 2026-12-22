import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { MonitorService } from '../monitor/monitor.service';
import { SupabaseService } from '../supabase/supabase.service';
import { esRolAdmin, permisosDeUsuario } from '../auth/permisos';
import {
  ArchivoActividad,
  ESTADOS,
  Estado,
  EventoEstado,
  MEDIOS_PAGO,
  MIGRACION_PAGOS,
  PRIORIDADES,
  RESULTADOS,
  TIPOS_DOCUMENTO,
  TIPO_AVISO_ESTADO,
  TIPO_AVISO_SOLICITUD,
  TipoActividad,
  UsuarioPp,
  archivosDeActividad,
  correoValido,
  destinatariosComentario,
  destinatariosEstado,
  destinatariosNueva,
  detallePago,
  esAbierta,
  esGestor,
  fechaCorta,
  gestoresPagos,
  mensajeAvisoComentario,
  mensajeAvisoEstado,
  mensajeAvisoNueva,
  nombreActividad,
  nombreEstado,
  nombreMedioPago,
  nombreResultado,
  nombreTipoDocumento,
  puedeEliminarActividad,
  puedeEliminarPago,
  formatearMonto,
  puedeTransicionar,
  puedeVer,
  sinTabla,
  validarArchivo,
  validarComentario,
  validarNueva,
  validarPago,
  validarRechazo,
} from './pagos-proveedores.reglas';

/* ============================================================================
   Pagos a proveedores — 2026-12-03
   ----------------------------------------------------------------------------
   Pedido de Ariel: «Módulo para generar pago a proveedores. Esto debe estar en
   el módulo de “Abastecimiento”. La notificación debe llegarle a Ruth y
   Damaris. El modelo debe seguir un timeline de actividades con las columnas:
   Solicitudes/Pendientes, En gestión, Resueltas».

   Cualquiera con el módulo pide un pago (proveedor, concepto, monto, documento,
   vencimiento, respaldo opcional): nace «pendiente» y les llega el aviso a los
   gestores (Ruth y Damaris; ver gestoresPagos). Un gestor la toma («en
   gestión») y la resuelve: «pagada» (fecha, medio, comprobante) o «rechazada»
   (motivo). Una resuelta se puede reabrir. Cada paso deja su actividad en el
   timeline, donde además se comenta y se adjuntan archivos.

   Quién ve qué: los gestores (y los administradores) ven todas las solicitudes
   y son los únicos que las mueven; el resto ve solo las que solicitó y puede
   comentar en ellas.

   Acá NO se paga nada: el pago se hace en el banco y en la solicitud queda el
   registro. Los adjuntos van al bucket PRIVADO `pagos-proveedores` y se
   entregan con URL firmada. Los avisos son filas de `notificaciones` y nunca
   hacen fallar la operación.

   Tablas: pagos_proveedores y pagos_proveedores_actividades (migración
   20261203_pagos_proveedores.sql; 20261222_pagos_proveedores_archivos.sql suma
   los archivos extra de una actividad). Reglas puras en
   pagos-proveedores.reglas.ts.
============================================================================ */

const T_PAGOS = 'pagos_proveedores';
const T_ACT = 'pagos_proveedores_actividades';
const BUCKET = 'pagos-proveedores';
const SOLO_GESTORES = 'Solo quienes gestionan los pagos (Ruth, Damaris o administración) pueden hacer esto.';

export type UsuarioCtx = UsuarioPp & { nombre: string; permisos: string[] };
type Archivo = Express.Multer.File | undefined;
type Adjunto = ArchivoActividad;
type ResumenActividades = { n: number; adjuntos: number; ultima: any | null };

const soloLetras = (v: any) => String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const rutLimpio = (v: any) => String(v ?? '').toLowerCase().replace(/[^0-9k]/g, '');

/* El nombre del archivo llega de multer en latin1: se pasa a UTF-8 cuando corresponde. */
function nombreArchivo(original: any): string {
  const crudo = String(original || 'archivo');
  let nombre = crudo;
  try {
    const utf8 = Buffer.from(crudo, 'latin1').toString('utf8');
    if (!utf8.includes('�')) nombre = utf8;
  } catch {
    /* se deja como vino */
  }
  return nombre.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').trim().slice(0, 160) || 'archivo';
}

@Injectable()
export class PagosProveedoresService {
  private readonly logger = new Logger(PagosProveedoresService.name);

  constructor(
    private supabase: SupabaseService,
    @Optional() private monitor?: MonitorService,
  ) {}

  private get db() {
    return this.supabase.getClient();
  }

  /* Error de una consulta a las tablas del módulo: si falta la migración, lo dice. */
  private fallo(error: any): BadRequestException {
    return new BadRequestException(sinTabla(error) ? MIGRACION_PAGOS : error?.message || 'No se pudo completar la operación.');
  }

  /* ── Usuario interno: correo, nombre y permisos efectivos ─────────────── */
  async usuario(req: any): Promise<UsuarioCtx> {
    const u = req?.user;
    if (!u?.id) throw new ForbiddenException('Sesión inválida.');
    const { data: perfil } = await this.db.from('profiles').select('email, nombre, rol, permission_profile_id').eq('id', u.id).maybeSingle();
    const rol = String((perfil as any)?.rol || '').trim().toLowerCase();
    let permisosPerfil: any = null;
    if ((perfil as any)?.permission_profile_id) {
      const { data: asignado } = await this.db.from('permission_profiles').select('permisos').eq('id', (perfil as any).permission_profile_id).maybeSingle();
      permisosPerfil = (asignado as any)?.permisos ?? null;
    }
    const email = String(u.email || (perfil as any)?.email || '').trim().toLowerCase();
    return {
      email,
      nombre: String((perfil as any)?.nombre || '').trim() || email,
      esAdmin: esRolAdmin(rol),
      permisos: permisosDeUsuario(rol, permisosPerfil, email),
    };
  }

  private exigirGestor(u: UsuarioCtx) {
    if (!esGestor(u)) throw new ForbiddenException(SOLO_GESTORES);
  }

  /* ── Presentación ─────────────────────────────────────────────────────── */
  private fila(p: any, extra: { actividades?: ResumenActividades | null; nombres?: Map<string, string>; ocs?: Map<number, number> } = {}) {
    const responsable = correoValido(p.responsable_email);
    const ocId = p.orden_compra_id != null ? Number(p.orden_compra_id) : null;
    const ultima = extra.actividades?.ultima || null;
    return {
      id: Number(p.id),
      created_at: p.created_at || null,
      updated_at: p.updated_at || null,
      proveedor_id: p.proveedor_id != null ? Number(p.proveedor_id) : null,
      proveedor_nombre: String(p.proveedor_nombre || ''),
      proveedor_rut: p.proveedor_rut || null,
      concepto: String(p.concepto || ''),
      monto: Number(p.monto) || 0,
      documento_tipo: p.documento_tipo || null,
      documento_tipo_nombre: p.documento_tipo ? nombreTipoDocumento(p.documento_tipo) : null,
      documento_numero: p.documento_numero || null,
      fecha_vencimiento: p.fecha_vencimiento ? String(p.fecha_vencimiento).slice(0, 10) : null,
      orden_compra_id: ocId,
      orden_compra_numero: ocId != null ? extra.ocs?.get(ocId) ?? null : null,
      prioridad: p.prioridad === 'urgente' ? 'urgente' : 'normal',
      estado: String(p.estado),
      estado_nombre: nombreEstado(p.estado),
      resultado: p.resultado || null,
      resultado_nombre: p.resultado ? nombreResultado(p.resultado) : null,
      solicitada_por: p.solicitada_por || null,
      solicitada_por_nombre: p.solicitada_por_nombre || null,
      responsable_email: responsable,
      responsable_nombre: responsable ? extra.nombres?.get(responsable) || null : null,
      tomada_at: p.tomada_at || null,
      fecha_pago: p.fecha_pago ? String(p.fecha_pago).slice(0, 10) : null,
      medio_pago: p.medio_pago || null,
      medio_pago_nombre: p.medio_pago ? nombreMedioPago(p.medio_pago) : null,
      comprobante_numero: p.comprobante_numero || null,
      resolucion: p.resolucion || null,
      resuelta_at: p.resuelta_at || null,
      resuelta_por: p.resuelta_por || null,
      resuelta_por_nombre: correoValido(p.resuelta_por) ? extra.nombres?.get(correoValido(p.resuelta_por) as string) || null : null,
      n_actividades: extra.actividades?.n ?? 0,
      n_adjuntos: extra.actividades?.adjuntos ?? 0,
      ultima_actividad: ultima
        ? {
            tipo: String(ultima.tipo),
            tipo_nombre: nombreActividad(ultima.tipo),
            detalle: ultima.detalle ? String(ultima.detalle).slice(0, 140) : null,
            usuario_nombre: ultima.usuario_nombre || ultima.usuario_email || null,
            created_at: ultima.created_at || null,
          }
        : null,
    };
  }

  private actividad(a: any) {
    return {
      id: Number(a.id),
      pago_id: Number(a.pago_id),
      tipo: String(a.tipo),
      tipo_nombre: nombreActividad(a.tipo),
      detalle: a.detalle || null,
      archivos: archivosDeActividad(a).map((x) => x.archivo_nombre),
      usuario_email: a.usuario_email || null,
      usuario_nombre: a.usuario_nombre || null,
      created_at: a.created_at || null,
    };
  }

  /* Nombre de cada correo interno (para mostrar al responsable por su nombre). */
  private async nombresDe(correos: (string | null | undefined)[]): Promise<Map<string, string>> {
    const mapa = new Map<string, string>();
    const lista = [...new Set(correos.map((c) => correoValido(c)).filter((c): c is string => !!c))];
    if (!lista.length) return mapa;
    try {
      const { data } = await this.db.from('profiles').select('email, nombre').in('email', lista);
      for (const p of (data || []) as any[]) {
        const email = correoValido(p?.email);
        const nombre = String(p?.nombre || '').trim();
        if (email && nombre) mapa.set(email, nombre);
      }
    } catch {
      /* sin nombres: se muestra el correo */
    }
    return mapa;
  }

  /* Número de cada orden de compra enlazada (id → numero). */
  private async numerosOc(ids: (number | null | undefined)[]): Promise<Map<number, number>> {
    const mapa = new Map<number, number>();
    const lista = [...new Set(ids.map((n) => Number(n)).filter((n) => Number.isInteger(n) && n > 0))];
    if (!lista.length) return mapa;
    try {
      const { data } = await this.db.from('ordenes_compra').select('id, numero').in('id', lista);
      for (const o of (data || []) as any[]) mapa.set(Number(o.id), Number(o.numero));
    } catch {
      /* sin órdenes de compra: queda solo el id */
    }
    return mapa;
  }

  /* ── Contexto de la pantalla ──────────────────────────────────────────── */
  async contexto(u: UsuarioCtx) {
    let listo = true;
    for (const tabla of [T_PAGOS, T_ACT]) {
      const { error } = await this.db.from(tabla).select('id').limit(1);
      if (error) {
        if (!sinTabla(error)) throw new BadRequestException(error.message);
        listo = false;
      }
    }
    const gestores = gestoresPagos();
    const nombres = await this.nombresDe(gestores);
    return {
      listo,
      mensaje: listo ? null : MIGRACION_PAGOS,
      es_gestor: esGestor(u, gestores),
      es_admin: u.esAdmin,
      usuario_email: u.email,
      usuario_nombre: u.nombre,
      gestores: gestores.map((email) => ({ email, nombre: nombres.get(email) || email })),
      estados: ESTADOS.map((e) => ({ clave: e.clave, nombre: e.nombre })),
      resultados: RESULTADOS.map((e) => ({ clave: e.clave, nombre: e.nombre })),
      medios_pago: MEDIOS_PAGO.map((e) => ({ clave: e.clave, nombre: e.nombre })),
      tipos_documento: TIPOS_DOCUMENTO.map((e) => ({ clave: e.clave, nombre: e.nombre })),
      prioridades: PRIORIDADES.map((e) => ({ clave: e.clave, nombre: e.nombre })),
      proveedores: await this.proveedores(),
    };
  }

  /* Catálogo de proveedores para elegir (lo mínimo: no exige el módulo Proveedores). */
  private async proveedores(): Promise<{ id: number; razon_social: string; rut: string }[]> {
    const { data, error } = await this.db.from('proveedores').select('id, razon_social, rut').order('razon_social', { ascending: true }).range(0, 1999);
    if (error) {
      this.logger.warn(`Pagos a proveedores: no se pudieron leer los proveedores: ${error.message}`);
      return [];
    }
    return ((data || []) as any[]).map((p) => ({ id: Number(p.id), razon_social: String(p.razon_social || '').trim(), rut: String(p.rut || '').trim() })).filter((p) => p.razon_social);
  }

  /* Órdenes de compra emitidas a un proveedor del catálogo, para enlazar una a
     la solicitud. La orden guarda la razón social y el RUT escritos (no el id
     del proveedor): calza por RUT o, si falta, por nombre. */
  async ordenesCompraDe(proveedorId: number) {
    if (!Number.isInteger(proveedorId) || proveedorId <= 0) return [];
    const { data: prov } = await this.db.from('proveedores').select('id, razon_social, rut').eq('id', proveedorId).maybeSingle();
    if (!prov) return [];
    const rut = rutLimpio((prov as any).rut);
    const nombre = soloLetras((prov as any).razon_social);
    const { data, error } = await this.db
      .from('ordenes_compra')
      .select('id, numero, fecha_emision, proveedor_razon_social, proveedor_rut, total')
      .order('numero', { ascending: false })
      .limit(400);
    if (error) return [];
    return ((data || []) as any[])
      .filter((o) => (rut.length >= 7 && rutLimpio(o.proveedor_rut) === rut) || (!!nombre && soloLetras(o.proveedor_razon_social) === nombre))
      .slice(0, 60)
      .map((o) => ({ id: Number(o.id), numero: Number(o.numero), fecha_emision: o.fecha_emision ? String(o.fecha_emision).slice(0, 10) : null, total: Number(o.total) || 0 }));
  }

  /* (2026-12-17) Pedido de Ariel: «cuando existan nuevas solicitudes de pago a
     proveedores, mostrar una marca en la sidebar del módulo». Nueva = pendiente,
     nadie la ha tomado todavía: la marca baja al tomarla, resolverla o
     eliminarla. Es solo para quienes las gestionan; quien solo pide pagos no
     tiene nada que tomar. Nunca falla: sin datos, no hay marca. */
  async marcas(u: UsuarioCtx): Promise<{ total: number; urgentes: number }> {
    if (!esGestor(u)) return { total: 0, urgentes: 0 };
    const { data, error } = await this.db.from(T_PAGOS).select('id, prioridad').eq('estado', 'pendiente').limit(500);
    if (error) return { total: 0, urgentes: 0 };
    const filas = (data || []) as any[];
    return { total: filas.length, urgentes: filas.filter((p) => p.prioridad === 'urgente').length };
  }

  /* ── Tablero ──────────────────────────────────────────────────────────── */
  async listar(u: UsuarioCtx) {
    let q = this.db.from(T_PAGOS).select('*').order('id', { ascending: false }).limit(500);
    if (!esGestor(u)) {
      const yo = correoValido(u.email);
      if (!yo) return { listo: true, mensaje: null, pagos: [] };
      q = q.eq('solicitada_por', yo);
    }
    const { data, error } = await q;
    if (error) {
      if (sinTabla(error)) return { listo: false, mensaje: MIGRACION_PAGOS, pagos: [] };
      throw new BadRequestException(error.message);
    }
    const filas = (data || []) as any[];
    const [actividades, nombres, ocs] = await Promise.all([
      this.resumenActividades(filas.map((p) => Number(p.id))),
      this.nombresDe(filas.flatMap((p) => [p.responsable_email, p.resuelta_por])),
      this.numerosOc(filas.map((p) => p.orden_compra_id)),
    ]);
    return { listo: true, mensaje: null, pagos: filas.map((p) => this.fila(p, { actividades: actividades.get(Number(p.id)) || null, nombres, ocs })) };
  }

  /* Cuántas actividades tiene cada solicitud, cuántas con adjunto y cuál es la
     última. Se lee por tandas: PostgREST corta cada respuesta en 1.000 filas. */
  private async resumenActividades(ids: number[]): Promise<Map<number, ResumenActividades>> {
    const mapa = new Map<number, ResumenActividades>();
    const PAGINA = 1000;
    for (let i = 0; i < ids.length; i += 100) {
      const tanda = ids.slice(i, i + 100);
      for (let desde = 0; desde < 20 * PAGINA; desde += PAGINA) {
        const { data, error } = await this.db
          .from(T_ACT)
          .select('*')
          .in('pago_id', tanda)
          .order('id', { ascending: true })
          .range(desde, desde + PAGINA - 1);
        if (error) return mapa;
        const filas = (data || []) as any[];
        for (const a of filas) {
          const k = Number(a.pago_id);
          const r = mapa.get(k) || { n: 0, adjuntos: 0, ultima: null };
          r.n += 1;
          r.adjuntos += archivosDeActividad(a).length;
          r.ultima = a;
          mapa.set(k, r);
        }
        if (filas.length < PAGINA) break;
      }
    }
    return mapa;
  }

  /* La solicitud, si existe y el usuario puede verla. */
  private async cargar(id: number, u: UsuarioCtx): Promise<any> {
    const { data, error } = await this.db.from(T_PAGOS).select('*').eq('id', Number(id)).maybeSingle();
    if (error) throw this.fallo(error);
    if (!data) throw new NotFoundException('Esa solicitud de pago no existe.');
    if (!puedeVer(data as any, u)) throw new ForbiddenException('Esa solicitud de pago la pidió otra persona: solo la ven quien la solicitó y quienes gestionan los pagos.');
    return data;
  }

  private async actividadesDe(pagoId: number): Promise<any[]> {
    const { data, error } = await this.db.from(T_ACT).select('*').eq('pago_id', pagoId).order('id', { ascending: true }).limit(1000);
    if (error) throw this.fallo(error);
    return (data || []) as any[];
  }

  async detalle(id: number, u: UsuarioCtx) {
    return this.detalleDe(await this.cargar(id, u));
  }

  private async detalleDe(pago: any) {
    const [actividades, nombres, ocs] = await Promise.all([
      this.actividadesDe(Number(pago.id)),
      this.nombresDe([pago.responsable_email, pago.resuelta_por]),
      this.numerosOc([pago.orden_compra_id]),
    ]);
    const resumen: ResumenActividades = {
      n: actividades.length,
      adjuntos: actividades.reduce((s, a) => s + archivosDeActividad(a).length, 0),
      ultima: actividades.length ? actividades[actividades.length - 1] : null,
    };
    return { pago: this.fila(pago, { actividades: resumen, nombres, ocs }), actividades: actividades.map((a) => this.actividad(a)) };
  }

  /* ── Adjuntos ─────────────────────────────────────────────────────────── */

  /* Valida y sube el archivo (si vino). Se sube ANTES de escribir en la base:
     si después algo falla, se borra con `descartar`. */
  private async subir(file: Archivo): Promise<Adjunto | null> {
    if (!file || (!file.buffer?.length && !file.size)) return null;
    const nombre = nombreArchivo(file.originalname);
    const v = validarArchivo({ nombre, bytes: file.buffer?.length || file.size });
    if ('error' in v) throw new BadRequestException(v.error);
    const ruta = `${new Date().toISOString().slice(0, 7)}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${v.extension}`;
    const { error } = await this.db.storage.from(BUCKET).upload(ruta, file.buffer, { contentType: file.mimetype || 'application/octet-stream', upsert: false });
    if (error) throw new BadRequestException(/bucket/i.test(String(error.message)) ? MIGRACION_PAGOS : `No se pudo subir el archivo: ${error.message}`);
    return { archivo_path: ruta, archivo_nombre: nombre };
  }

  private async descartar(adjuntos: Adjunto[]) {
    if (!adjuntos.length) return;
    await this.db.storage.from(BUCKET).remove(adjuntos.map((a) => a.archivo_path)).then(() => undefined, () => undefined);
  }

  /* (2026-12-22) Los respaldos de una solicitud: todos o ninguno. */
  private async subirVarios(files: Express.Multer.File[]): Promise<Adjunto[]> {
    const subidos: Adjunto[] = [];
    try {
      for (const f of files) {
        const a = await this.subir(f);
        if (a) subidos.push(a);
      }
    } catch (e) {
      await this.descartar(subidos);
      throw e;
    }
    return subidos;
  }

  /* URL firmada (10 min) de un archivo de una actividad, para quien puede ver ese pago. */
  async urlArchivo(actividadId: number, u: UsuarioCtx, n = 0) {
    const { data: act, error } = await this.db.from(T_ACT).select('*').eq('id', Number(actividadId)).maybeSingle();
    if (error) throw this.fallo(error);
    if (!act) throw new NotFoundException('Esa actividad no existe.');
    await this.cargar(Number((act as any).pago_id), u);
    const archivo = archivosDeActividad(act)[n];
    if (!archivo) throw new NotFoundException('Esa actividad no tiene ese archivo adjunto.');
    const firmada = await this.db.storage.from(BUCKET).createSignedUrl(archivo.archivo_path, 600, { download: archivo.archivo_nombre });
    if (firmada.error || !firmada.data?.signedUrl) throw new BadRequestException('No se pudo generar el enlace del archivo.');
    return { url: firmada.data.signedUrl, file_name: archivo.archivo_nombre };
  }

  /* (2026-12-10) Elimina una actividad del timeline (y su archivo). No cambia
     el estado de la solicitud. Queda constancia en el monitor (quién, qué). */
  async eliminarActividad(actividadId: number, u: UsuarioCtx) {
    const { data: act, error } = await this.db.from(T_ACT).select('*').eq('id', Number(actividadId)).maybeSingle();
    if (error) throw this.fallo(error);
    if (!act) throw new NotFoundException('Esa actividad ya no existe: recarga la solicitud.');
    const pago = await this.cargar(Number((act as any).pago_id), u);
    if (!puedeEliminarActividad(act as any, u)) {
      throw new ForbiddenException('Solo puedes eliminar tus propios comentarios; las demás actividades las eliminan quienes gestionan los pagos.');
    }
    const { error: eD } = await this.db.from(T_ACT).delete().eq('id', Number((act as any).id));
    if (eD) throw this.fallo(eD);
    await this.descartar(archivosDeActividad(act));
    const resumen = `${nombreActividad((act as any).tipo)}${(act as any).detalle ? `: «${String((act as any).detalle).slice(0, 120)}»` : ''}`;
    this.logger.log(`Pago ${pago.id}: ${u.email} eliminó la actividad ${(act as any).id} (${resumen})`);
    try {
      this.monitor?.registrar({
        nivel: 'info',
        tipo: 'sistema',
        mensaje: `Pagos a proveedores: ${u.email} eliminó del timeline de la solicitud N° ${pago.id} la actividad «${resumen}».`.slice(0, 600),
        usuario_email: u.email || undefined,
        metadata: { pago_id: Number(pago.id), actividad: act },
      } as any);
    } catch {
      /* el monitor nunca rompe la acción */
    }
    return this.detalleDe(pago);
  }

  /* (2026-12-10) Elimina la solicitud COMPLETA: la fila, su timeline (cae en
     cascada) y los archivos del bucket. Queda rastro en el monitor. */
  async eliminarPago(id: number, u: UsuarioCtx) {
    const pago = await this.cargar(id, u);
    if (!puedeEliminarPago(pago as any, u)) {
      throw new ForbiddenException('Solo quienes gestionan los pagos eliminan una solicitud; quien la pidió puede eliminarla mientras siga «Pendiente».');
    }
    const { data: acts, error: eA } = await this.db.from(T_ACT).select('*').eq('pago_id', Number(pago.id)).limit(1000);
    if (eA) throw this.fallo(eA);
    const archivos = ((acts || []) as any[]).flatMap((a) => archivosDeActividad(a));
    const { error: eD } = await this.db.from(T_PAGOS).delete().eq('id', Number(pago.id));
    if (eD) throw this.fallo(eD);
    await this.descartar(archivos);
    const resumen = `N° ${pago.id} a ${pago.proveedor_nombre || 'proveedor'} por ${formatearMonto(pago.monto)} (${nombreEstado(pago.estado)})`;
    this.logger.log(`Pago ${pago.id}: ${u.email} eliminó la solicitud completa (${resumen}; ${archivos.length} archivo(s))`);
    try {
      this.monitor?.registrar({
        nivel: 'info',
        tipo: 'sistema',
        mensaje: `Pagos a proveedores: ${u.email} eliminó la solicitud de pago ${resumen}.`.slice(0, 600),
        usuario_email: u.email || undefined,
        metadata: { pago, archivos: archivos.length },
      } as any);
    } catch {
      /* el monitor nunca rompe la acción */
    }
    return { ok: true, id: Number(pago.id) };
  }

  /* ── Timeline y avisos ────────────────────────────────────────────────── */
  private async anotar(pago: any, u: UsuarioCtx, a: { tipo: TipoActividad; detalle?: string | null; adjuntos?: Adjunto[] }) {
    const [principal, ...extra] = a.adjuntos || [];
    const { data, error } = await this.db
      .from(T_ACT)
      .insert({
        pago_id: Number(pago.id),
        tipo: a.tipo,
        detalle: a.detalle ? String(a.detalle).slice(0, 2000) : null,
        archivo_path: principal?.archivo_path ?? null,
        archivo_nombre: principal?.archivo_nombre ?? null,
        // Solo si hay más de uno: así todo lo demás funciona sin la migración 20261222.
        ...(extra.length ? { archivos_extra: extra.map((x) => ({ path: x.archivo_path, nombre: x.archivo_nombre })) } : {}),
        usuario_email: u.email || null,
        usuario_nombre: u.nombre || null,
      })
      .select('*')
      .single();
    if (error) throw this.fallo(error);
    return data;
  }

  /* La creación, con todos sus respaldos en la misma actividad. Mientras falte
     la migración 20261222 (columna archivos_extra), los respaldos del segundo en
     adelante quedan cada uno como un comentario: ninguno se pierde. */
  private async anotarCreacion(pago: any, u: UsuarioCtx, adjuntos: Adjunto[]) {
    try {
      await this.anotar(pago, u, { tipo: 'creada', adjuntos });
      return;
    } catch (e) {
      if (adjuntos.length < 2) throw e;
      this.logger.warn(`Pago a proveedor ${pago.id}: sin archivos_extra (falta 20261222_pagos_proveedores_archivos.sql), los respaldos van en comentarios`);
    }
    const [principal, ...extra] = adjuntos;
    await this.anotar(pago, u, { tipo: 'creada', adjuntos: [principal] });
    for (const [i, a] of extra.entries()) {
      try {
        await this.anotar(pago, u, { tipo: 'comentario', detalle: `Respaldo ${i + 2} de ${adjuntos.length}`, adjuntos: [a] });
      } catch (e: any) {
        this.logger.warn(`Pago a proveedor ${pago.id}: no se pudo guardar el respaldo «${a.archivo_nombre}»: ${e?.message || e}`);
        await this.descartar([a]);
      }
    }
  }

  /* Campana (y ventana flotante) de cada destinatario. Nunca lanza. */
  private async campana(destinos: string[], tipo: string, pago: any, mensaje: string, metadata: Record<string, any>) {
    if (!destinos.length) return;
    try {
      const { error } = await this.db.from('notificaciones').insert(
        destinos.map((user_email) => ({ user_email, tipo, mensaje, link: `/pagos-proveedores?pago=${pago.id}`, metadata })),
      );
      if (error) throw new Error(error.message);
    } catch (e: any) {
      this.logger.warn(`Pago a proveedor ${pago?.id}: sin aviso (${tipo}) para ${destinos.join(', ')}: ${e?.message || e}`);
    }
  }

  private metadataSolicitud(pago: any, evento: 'nueva' | 'comentario') {
    return {
      pago_id: Number(pago.id),
      proveedor: pago.proveedor_nombre || null,
      monto: Number(pago.monto) || 0,
      fecha_vencimiento: pago.fecha_vencimiento ? String(pago.fecha_vencimiento).slice(0, 10) : null,
      solicitada_por_nombre: pago.solicitada_por_nombre || pago.solicitada_por || null,
      prioridad: pago.prioridad === 'urgente' ? 'urgente' : 'normal',
      evento,
    };
  }

  private metadataEstado(pago: any, evento: EventoEstado | 'comentario') {
    return {
      pago_id: Number(pago.id),
      proveedor: pago.proveedor_nombre || null,
      monto: Number(pago.monto) || 0,
      estado: String(pago.estado),
      resultado: pago.resultado || null,
      evento,
    };
  }

  /* Tomar, pagar, rechazar o reabrir: aviso a quien la solicitó. */
  private async avisarEstado(pago: any, u: UsuarioCtx, evento: EventoEstado, detalle?: string | null) {
    await this.campana(
      destinatariosEstado(pago, u.email),
      TIPO_AVISO_ESTADO,
      pago,
      mensajeAvisoEstado({ id: Number(pago.id), proveedor_nombre: pago.proveedor_nombre, monto: pago.monto }, { evento, actorNombre: u.nombre, detalle }),
      this.metadataEstado(pago, evento),
    );
  }

  /* Cambio de estado: valida la transición y no pisa el cambio de otra persona. */
  private async mover(pago: any, hasta: Estado, extra: Record<string, any>) {
    if (!puedeTransicionar(pago.estado, hasta)) {
      throw new BadRequestException(`Una solicitud «${nombreEstado(pago.estado)}» no puede pasar a «${nombreEstado(hasta)}».`);
    }
    const { data, error } = await this.db
      .from(T_PAGOS)
      .update({ ...extra, estado: hasta, updated_at: new Date().toISOString() })
      .eq('id', Number(pago.id))
      .eq('estado', pago.estado)
      .select('*');
    if (error) throw this.fallo(error);
    const nueva = ((data || []) as any[])[0];
    if (!nueva) throw new ConflictException('Otra persona cambió el estado de esta solicitud: actualiza la página.');
    return nueva;
  }

  /* Quien resuelve una solicitud que nadie tomó queda como su responsable. */
  private responsableDe(pago: any, u: UsuarioCtx) {
    return {
      responsable_email: correoValido(pago.responsable_email) || correoValido(u.email),
      tomada_at: pago.tomada_at || new Date().toISOString(),
    };
  }

  /* ── Crear ────────────────────────────────────────────────────────────── */
  async crear(u: UsuarioCtx, body: any, files: Express.Multer.File[]) {
    const v = validarNueva(body);
    if ('error' in v) throw new BadRequestException(v.error);
    const d = v.datos;

    let nombre = d.proveedor_nombre;
    let rut = d.proveedor_rut;
    if (d.proveedor_id) {
      const { data: prov, error } = await this.db.from('proveedores').select('id, razon_social, rut').eq('id', d.proveedor_id).maybeSingle();
      if (error) throw new BadRequestException(error.message);
      if (!prov) throw new BadRequestException('Ese proveedor ya no existe en el catálogo: actualiza la página.');
      nombre = String((prov as any).razon_social || '').trim() || nombre;
      rut = String((prov as any).rut || '').trim() || null;
    }
    if (!nombre) throw new BadRequestException('Elige el proveedor o escribe su nombre.');
    if (d.orden_compra_id) {
      const { data: oc, error } = await this.db.from('ordenes_compra').select('id').eq('id', d.orden_compra_id).maybeSingle();
      if (error) throw new BadRequestException(error.message);
      if (!oc) throw new BadRequestException('Esa orden de compra ya no existe: actualiza la página.');
    }

    const adjuntos = await this.subirVarios(files);
    const { data, error } = await this.db
      .from(T_PAGOS)
      .insert({
        proveedor_id: d.proveedor_id,
        proveedor_nombre: nombre,
        proveedor_rut: rut,
        concepto: d.concepto,
        monto: d.monto,
        documento_tipo: d.documento_tipo,
        documento_numero: d.documento_numero,
        fecha_vencimiento: d.fecha_vencimiento,
        orden_compra_id: d.orden_compra_id,
        prioridad: d.prioridad,
        solicitada_por: u.email || null,
        solicitada_por_nombre: u.nombre || null,
      })
      .select('*')
      .single();
    if (error) {
      await this.descartar(adjuntos);
      throw this.fallo(error);
    }
    this.logger.log(`Pagos a proveedores: solicitud ${data.id} a ${nombre} por ${d.monto} registrada por ${u.email}`);

    // La solicitud ya existe: si el timeline no se pudo escribir, se avisa pero no se pierde.
    let aviso: string | null = null;
    try {
      await this.anotarCreacion(data, u, adjuntos);
    } catch (e: any) {
      await this.descartar(adjuntos);
      this.logger.warn(`Pago a proveedor ${data.id}: no se pudo anotar la creación: ${e?.message || e}`);
      aviso = adjuntos.length ? 'La solicitud quedó registrada, pero el respaldo no se pudo guardar: adjúntalo en un comentario.' : null;
    }
    await this.campana(
      destinatariosNueva(u.email),
      TIPO_AVISO_SOLICITUD,
      data,
      mensajeAvisoNueva({ id: Number(data.id), proveedor_nombre: data.proveedor_nombre, monto: data.monto, concepto: data.concepto, fecha_vencimiento: data.fecha_vencimiento, prioridad: data.prioridad }),
      this.metadataSolicitud(data, 'nueva'),
    );
    return { ...(await this.detalleDe(data)), aviso };
  }

  /* ── Gestión ──────────────────────────────────────────────────────────── */
  async tomar(id: number, u: UsuarioCtx) {
    this.exigirGestor(u);
    const pago = await this.cargar(id, u);
    if (pago.estado !== 'pendiente') throw new BadRequestException(`Esta solicitud ya está «${nombreEstado(pago.estado)}».`);
    const nueva = await this.mover(pago, 'en_gestion', { responsable_email: correoValido(u.email), tomada_at: new Date().toISOString() });
    await this.anotar(nueva, u, { tipo: 'tomada' });
    await this.avisarEstado(nueva, u, 'tomada');
    return this.detalleDe(nueva);
  }

  async comentar(id: number, u: UsuarioCtx, body: any, file: Archivo) {
    const pago = await this.cargar(id, u);
    const conArchivo = !!(file && (file.buffer?.length || file.size));
    const v = validarComentario(body, conArchivo);
    if ('error' in v) throw new BadRequestException(v.error);
    const adjuntos = await this.subirVarios(file ? [file] : []);
    try {
      await this.anotar(pago, u, { tipo: 'comentario', detalle: v.detalle, adjuntos });
    } catch (e) {
      await this.descartar(adjuntos);
      throw e;
    }
    await this.db.from(T_PAGOS).update({ updated_at: new Date().toISOString() }).eq('id', Number(pago.id));

    const { tipo, destinos } = destinatariosComentario(pago, u.email);
    const paraSolicitante = tipo === TIPO_AVISO_ESTADO;
    await this.campana(
      destinos,
      tipo,
      pago,
      mensajeAvisoComentario({ id: Number(pago.id), proveedor_nombre: pago.proveedor_nombre, monto: pago.monto }, { actorNombre: u.nombre, detalle: v.detalle, paraSolicitante, conArchivo: adjuntos.length > 0 }),
      paraSolicitante ? this.metadataEstado(pago, 'comentario') : this.metadataSolicitud(pago, 'comentario'),
    );
    return this.detalleDe(pago);
  }

  /* Resuelta como pagada: fecha y medio obligatorios; comprobante opcional. */
  async pagar(id: number, u: UsuarioCtx, body: any, file: Archivo) {
    this.exigirGestor(u);
    const pago = await this.cargar(id, u);
    if (!esAbierta(pago.estado)) throw new BadRequestException('Esta solicitud ya está resuelta: reábrela para registrar otro pago.');
    const v = validarPago(body);
    if ('error' in v) throw new BadRequestException(v.error);
    const d = v.datos;
    const adjuntos = await this.subirVarios(file ? [file] : []);
    let nueva: any;
    try {
      nueva = await this.mover(pago, 'resuelta', {
        ...this.responsableDe(pago, u),
        resultado: 'pagada',
        fecha_pago: d.fecha_pago,
        medio_pago: d.medio_pago,
        comprobante_numero: d.comprobante_numero,
        resolucion: d.comentario,
        resuelta_at: new Date().toISOString(),
        resuelta_por: u.email || null,
      });
      await this.anotar(nueva, u, { tipo: 'pago', detalle: detallePago(d), adjuntos });
    } catch (e) {
      await this.descartar(adjuntos);
      throw e;
    }
    this.logger.log(`Pagos a proveedores: solicitud ${nueva.id} pagada (${d.medio_pago}, ${d.fecha_pago}) por ${u.email}`);
    const resumen = [fechaCorta(d.fecha_pago), nombreMedioPago(d.medio_pago).toLowerCase(), d.comprobante_numero ? `comprobante N° ${d.comprobante_numero}` : ''].filter(Boolean).join(' · ');
    await this.avisarEstado(nueva, u, 'pagada', resumen);
    return this.detalleDe(nueva);
  }

  /* Resuelta como rechazada: exige el motivo. */
  async rechazar(id: number, u: UsuarioCtx, body: any) {
    this.exigirGestor(u);
    const pago = await this.cargar(id, u);
    if (!esAbierta(pago.estado)) throw new BadRequestException('Esta solicitud ya está resuelta: reábrela si hay que cambiar el resultado.');
    const v = validarRechazo(body);
    if ('error' in v) throw new BadRequestException(v.error);
    const nueva = await this.mover(pago, 'resuelta', {
      ...this.responsableDe(pago, u),
      resultado: 'rechazada',
      fecha_pago: null,
      medio_pago: null,
      comprobante_numero: null,
      resolucion: v.motivo,
      resuelta_at: new Date().toISOString(),
      resuelta_por: u.email || null,
    });
    await this.anotar(nueva, u, { tipo: 'rechazo', detalle: v.motivo });
    this.logger.log(`Pagos a proveedores: solicitud ${nueva.id} rechazada por ${u.email}`);
    await this.avisarEstado(nueva, u, 'rechazada', v.motivo);
    return this.detalleDe(nueva);
  }

  /* Una resuelta vuelve a «en gestión»: se limpia el resultado (el pago o el
     rechazo anterior siguen en el timeline). */
  async reabrir(id: number, u: UsuarioCtx, body: any) {
    this.exigirGestor(u);
    const pago = await this.cargar(id, u);
    if (pago.estado !== 'resuelta') throw new BadRequestException('La solicitud ya está abierta.');
    const motivo = String(body?.motivo ?? '').trim().slice(0, 1500) || null;
    const nueva = await this.mover(pago, 'en_gestion', {
      ...this.responsableDe(pago, u),
      resultado: null,
      fecha_pago: null,
      medio_pago: null,
      comprobante_numero: null,
      resolucion: null,
      resuelta_at: null,
      resuelta_por: null,
    });
    await this.anotar(nueva, u, { tipo: 'reapertura', detalle: motivo });
    this.logger.log(`Pagos a proveedores: solicitud ${nueva.id} reabierta por ${u.email}`);
    await this.avisarEstado(nueva, u, 'reabierta', motivo);
    return this.detalleDe(nueva);
  }
}
