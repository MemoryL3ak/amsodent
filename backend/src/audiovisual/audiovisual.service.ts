import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { MonitorService } from '../monitor/monitor.service';
import { SupabaseService } from '../supabase/supabase.service';
import {
  FilaActividad,
  MAX_ARCHIVOS_DIA,
  MAX_MINIATURA_BYTES,
  MAX_OBSERVACIONES,
  MAX_PAUTA_DIA,
  MIGRACION_AUDIOVISUAL,
  MIGRACION_TIPOS,
  diasEntre,
  diasQueSeMueven,
  esImagenVisible,
  fechaValida,
  horaValida,
  leerActividad,
  leerEnlace,
  leerPauta,
  moverObservaciones,
  ordenarPauta,
  resumenPorDia,
  sinTabla,
  sumarDias,
  tipoSinMigrar,
  validarArchivo,
} from './audiovisual.reglas';

/* ============================================================================
   Audiovisual / RRSS — 2026-12-22
   ----------------------------------------------------------------------------
   Calendario de grabaciones, eventos y publicaciones. Una actividad dura un día
   o un rango. Aparte, cada DÍA tiene su detalle: la pauta de grabación (punto
   por punto, con su marca de «listo»), observaciones, y las imágenes, archivos
   y enlaces. El detalle es del día, no de la actividad: si dos actividades caen
   el mismo día comparten la pauta, y borrar una actividad no borra lo anotado.

   Los archivos van al bucket PRIVADO `audiovisual` y se entregan con URL
   firmada. Tablas: migración 20261222_audiovisual.sql. Reglas puras en
   audiovisual.reglas.ts.
============================================================================ */

const T_ACT = 'audiovisual_actividades';
const T_DIAS = 'audiovisual_dias';
const T_PAUTA = 'audiovisual_pauta';
const T_ARCH = 'audiovisual_archivos';
const BUCKET = 'audiovisual';
const SEGUNDOS_VISTA = 3600;

export type UsuarioAv = { email: string; nombre: string };
type Archivo = Express.Multer.File | undefined;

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
  return nombre.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').trim().slice(-160) || 'archivo';
}

@Injectable()
export class AudiovisualService {
  private readonly logger = new Logger(AudiovisualService.name);

  constructor(
    private supabase: SupabaseService,
    @Optional() private monitor?: MonitorService,
  ) {}

  private get db() {
    return this.supabase.getClient();
  }

  private fallo(error: any): BadRequestException {
    return new BadRequestException(sinTabla(error) ? MIGRACION_AUDIOVISUAL : tipoSinMigrar(error) ? MIGRACION_TIPOS : error?.message || 'No se pudo completar la operación.');
  }

  private fecha(v: any): string {
    const f = fechaValida(v);
    if (!f) throw new BadRequestException('La fecha no es válida.');
    return f;
  }

  async usuario(req: any): Promise<UsuarioAv> {
    const u = req?.user;
    const { data } = await this.db.from('profiles').select('email, nombre').eq('id', u?.id).maybeSingle();
    const email = String(u?.email || (data as any)?.email || '').trim().toLowerCase();
    return { email, nombre: String((data as any)?.nombre || '').trim() || email };
  }

  /* Trae todas las filas de un rango de días (Supabase entrega de a 1.000). */
  private async delRango(tabla: string, columnas: string, desde: string, hasta: string): Promise<any[]> {
    const filas: any[] = [];
    for (let i = 0; i < 10; i++) {
      const { data, error } = await this.db.from(tabla).select(columnas).gte('fecha', desde).lte('fecha', hasta).order('fecha', { ascending: true }).range(i * 1000, i * 1000 + 999);
      if (error) throw this.fallo(error);
      filas.push(...((data || []) as any[]));
      if ((data || []).length < 1000) break;
    }
    return filas;
  }

  private actividad(a: any) {
    return {
      id: Number(a.id),
      titulo: String(a.titulo || ''),
      tipo: String(a.tipo),
      estado: String(a.estado),
      fecha_inicio: String(a.fecha_inicio).slice(0, 10),
      fecha_fin: String(a.fecha_fin).slice(0, 10),
      hora_inicio: horaValida(a.hora_inicio),
      hora_fin: horaValida(a.hora_fin),
      lugar: a.lugar || null,
      responsable_email: a.responsable_email || null,
      participantes: a.participantes || null,
      detalle: a.detalle || null,
      creada_por: a.creada_por || null,
      created_at: a.created_at || null,
    };
  }

  private punto(p: any) {
    return { id: Number(p.id), fecha: String(p.fecha).slice(0, 10), hora: horaValida(p.hora), titulo: String(p.titulo || ''), detalle: p.detalle || null, listo: p.listo === true };
  }

  /* ── Calendario ───────────────────────────────────────────────────────── */
  async calendario(desdeCrudo: any, hastaCrudo: any) {
    const desde = this.fecha(desdeCrudo);
    const hasta = this.fecha(hastaCrudo);
    const n = diasEntre(desde, hasta);
    if (n < 0 || n > 120) throw new BadRequestException('El rango de fechas no es válido.');
    const { data, error } = await this.db.from(T_ACT).select('*').lte('fecha_inicio', hasta).gte('fecha_fin', desde).order('fecha_inicio', { ascending: true }).order('id', { ascending: true }).limit(1000);
    if (error) {
      if (sinTabla(error)) return { listo: false, mensaje: MIGRACION_AUDIOVISUAL, actividades: [], dias: {} };
      throw new BadRequestException(error.message);
    }
    const [pauta, archivos, dias] = await Promise.all([
      this.delRango(T_PAUTA, 'fecha, listo', desde, hasta),
      this.delRango(T_ARCH, 'fecha', desde, hasta),
      this.delRango(T_DIAS, 'fecha, observaciones', desde, hasta),
    ]);
    return { listo: true, mensaje: null, actividades: ((data || []) as any[]).map((a) => this.actividad(a)), dias: resumenPorDia(pauta, archivos, dias) };
  }

  /* Equipo para elegir al responsable (lo mínimo: no exige el módulo Usuarios). */
  async equipo() {
    const { data, error } = await this.db.from('profiles').select('email, nombre, bloqueado').order('nombre', { ascending: true }).limit(500);
    if (error) throw new BadRequestException(error.message);
    return ((data || []) as any[])
      .filter((p) => p?.bloqueado !== true && String(p?.email || '').includes('@'))
      .map((p) => ({ email: String(p.email).trim().toLowerCase(), nombre: String(p.nombre || '').trim() || String(p.email) }));
  }

  /* ── Actividades ──────────────────────────────────────────────────────── */
  private async cargarActividad(id: number) {
    const { data, error } = await this.db.from(T_ACT).select('*').eq('id', id).maybeSingle();
    if (error) throw this.fallo(error);
    if (!data) throw new NotFoundException('Esa actividad ya no existe: actualiza el calendario.');
    return data as any;
  }

  private leer(body: any): FilaActividad {
    const r = leerActividad(body);
    if ('error' in r) throw new BadRequestException(r.error);
    return r.fila;
  }

  async crearActividad(u: UsuarioAv, body: any) {
    const { data, error } = await this.db.from(T_ACT).insert({ ...this.leer(body), creada_por: u.email }).select('*').single();
    if (error) throw this.fallo(error);
    return { actividad: this.actividad(data) };
  }

  /* `mover_detalle`: si cambió la fecha de inicio, la pauta, las observaciones y
     las imágenes de sus días se corren lo mismo (menos las de los días que
     comparte con otra actividad). */
  async editarActividad(id: number, u: UsuarioAv, body: any) {
    const fila = this.leer(body);
    const antes = await this.cargarActividad(id);
    const { data, error } = await this.db.from(T_ACT).update({ ...fila, actualizada_por: u.email, updated_at: new Date().toISOString() }).eq('id', id).select('*').single();
    if (error) throw this.fallo(error);
    let aviso: string | null = null;
    if (body?.mover_detalle === true) {
      try {
        aviso = await this.moverDetalle(id, antes, fila.fecha_inicio, u);
      } catch (e: any) {
        this.logger.warn(`Audiovisual: no se pudo mover el detalle de la actividad ${id}: ${e?.message}`);
        aviso = 'La actividad cambió de fecha, pero no se pudo mover todo lo anotado en sus días: revísalos.';
      }
    }
    return { actividad: this.actividad(data), aviso };
  }

  private async moverDetalle(id: number, antes: any, inicioNuevo: string, u: UsuarioAv): Promise<string | null> {
    const { data: otras, error } = await this.db.from(T_ACT).select('fecha_inicio, fecha_fin').neq('id', id).lte('fecha_inicio', antes.fecha_fin).gte('fecha_fin', antes.fecha_inicio).limit(1000);
    if (error) throw this.fallo(error);
    const { dias, quedan, delta } = diasQueSeMueven(antes, inicioNuevo, (otras || []) as any[]);
    if (!delta) return null;
    if (dias.length) {
      // Se leen todos los ids antes de mover: con rangos que se pisan, un día ya movido no se mueve dos veces.
      for (const tabla of [T_PAUTA, T_ARCH]) {
        const { data, error: eL } = await this.db.from(tabla).select('id, fecha').in('fecha', dias).limit(1000);
        if (eL) throw this.fallo(eL);
        const porDia = new Map<string, number[]>();
        for (const f of (data || []) as any[]) {
          const d = String(f.fecha).slice(0, 10);
          porDia.set(d, [...(porDia.get(d) || []), Number(f.id)]);
        }
        for (const [d, ids] of porDia) {
          const { error: eM } = await this.db.from(tabla).update({ fecha: sumarDias(d, delta) }).in('id', ids);
          if (eM) throw this.fallo(eM);
        }
      }
      const fechas = [...new Set([...dias, ...dias.map((d) => sumarDias(d, delta))])];
      const { data: obs, error: eO } = await this.db.from(T_DIAS).select('fecha, observaciones').in('fecha', fechas);
      if (eO) throw this.fallo(eO);
      const cambios = moverObservaciones((obs || []) as any[], dias, delta);
      if (cambios.length) {
        const ahora = new Date().toISOString();
        const { error: eU } = await this.db.from(T_DIAS).upsert(cambios.map((c) => ({ ...c, actualizado_por: u.email, updated_at: ahora })), { onConflict: 'fecha' });
        if (eU) throw this.fallo(eU);
      }
    }
    if (!quedan.length) return null;
    const lista = quedan.map((d) => `${d.slice(8)}-${d.slice(5, 7)}`).join(', ');
    return `Lo anotado el ${lista} se quedó en su día, porque hay otra actividad en esa fecha.`;
  }

  async eliminarActividad(id: number, u: UsuarioAv) {
    const a = await this.cargarActividad(id);
    const { error } = await this.db.from(T_ACT).delete().eq('id', id);
    if (error) throw this.fallo(error);
    this.constancia(u, `eliminó la actividad «${a.titulo}» (${a.fecha_inicio} a ${a.fecha_fin})`);
    return { ok: true };
  }

  /* ── Un día ───────────────────────────────────────────────────────────── */
  async dia(fechaCruda: any) {
    const fecha = this.fecha(fechaCruda);
    const [act, dia, pauta, arch] = await Promise.all([
      this.db.from(T_ACT).select('*').lte('fecha_inicio', fecha).gte('fecha_fin', fecha).order('id', { ascending: true }).limit(200),
      this.db.from(T_DIAS).select('*').eq('fecha', fecha).maybeSingle(),
      this.db.from(T_PAUTA).select('*').eq('fecha', fecha).limit(500),
      this.db.from(T_ARCH).select('*').eq('fecha', fecha).order('id', { ascending: true }).limit(500),
    ]);
    const error = act.error || dia.error || pauta.error || arch.error;
    if (error) throw this.fallo(error);
    const actividades = ((act.data || []) as any[]).map((a) => this.actividad(a)).sort((a, b) => String(a.hora_inicio || '').localeCompare(String(b.hora_inicio || '')) || a.id - b.id);
    return {
      fecha,
      actividades,
      observaciones: (dia.data as any)?.observaciones || '',
      observaciones_version: (dia.data as any)?.updated_at || null,
      observaciones_por: (dia.data as any)?.actualizado_por || null,
      pauta: ordenarPauta((pauta.data || []) as any[]).map((p) => this.punto(p)),
      archivos: await this.conVista((arch.data || []) as any[]),
    };
  }

  /* `version`: la que tenía la pantalla al abrir el día. Si otra persona guardó
     entremedio, no se pisa lo suyo. */
  async guardarObservaciones(fechaCruda: any, u: UsuarioAv, body: any) {
    const fecha = this.fecha(fechaCruda);
    const observaciones = String(body?.observaciones ?? '').replace(/\r\n/g, '\n').trim();
    if (observaciones.length > MAX_OBSERVACIONES) throw new BadRequestException(`Las observaciones admiten hasta ${MAX_OBSERVACIONES.toLocaleString('es-CL')} caracteres.`);
    const { data: actual, error } = await this.db.from(T_DIAS).select('*').eq('fecha', fecha).maybeSingle();
    if (error) throw this.fallo(error);
    if (String((actual as any)?.updated_at || '') !== String(body?.version || '')) {
      throw new ConflictException(`${(actual as any)?.actualizado_por || 'Otra persona'} guardó observaciones en este día mientras escribías. Copia tu texto, vuelve a abrir el día y agrégalo.`);
    }
    const fila = { fecha, observaciones: observaciones || null, actualizado_por: u.email, updated_at: new Date().toISOString() };
    const { data, error: eG } = await this.db.from(T_DIAS).upsert(fila, { onConflict: 'fecha' }).select('*').single();
    if (eG) throw this.fallo(eG);
    return { observaciones: (data as any).observaciones || '', observaciones_version: (data as any).updated_at, observaciones_por: (data as any).actualizado_por };
  }

  /* ── Pauta de grabación ───────────────────────────────────────────────── */
  private async cuantos(tabla: string, fecha: string): Promise<number> {
    const { data, error } = await this.db.from(tabla).select('id').eq('fecha', fecha).limit(500);
    if (error) throw this.fallo(error);
    return (data || []).length;
  }

  async crearPunto(fechaCruda: any, u: UsuarioAv, body: any) {
    const fecha = this.fecha(fechaCruda);
    const r = leerPauta(body);
    if ('error' in r) throw new BadRequestException(r.error);
    if ((await this.cuantos(T_PAUTA, fecha)) >= MAX_PAUTA_DIA) throw new BadRequestException(`La pauta de un día admite hasta ${MAX_PAUTA_DIA} puntos.`);
    const { data, error } = await this.db.from(T_PAUTA).insert({ ...r.fila, fecha, creado_por: u.email }).select('*').single();
    if (error) throw this.fallo(error);
    return { punto: this.punto(data) };
  }

  /* Con solo `listo` marca o desmarca; con el resto, corrige el punto. */
  async editarPunto(id: number, body: any) {
    const cambios: any = { updated_at: new Date().toISOString() };
    if (typeof body?.listo === 'boolean') cambios.listo = body.listo;
    if (body?.titulo !== undefined) {
      const r = leerPauta(body);
      if ('error' in r) throw new BadRequestException(r.error);
      Object.assign(cambios, r.fila);
    }
    const { data, error } = await this.db.from(T_PAUTA).update(cambios).eq('id', id).select('*').maybeSingle();
    if (error) throw this.fallo(error);
    if (!data) throw new NotFoundException('Ese punto de la pauta ya no existe: vuelve a abrir el día.');
    return { punto: this.punto(data) };
  }

  async eliminarPunto(id: number) {
    const { error } = await this.db.from(T_PAUTA).delete().eq('id', id);
    if (error) throw this.fallo(error);
    return { ok: true };
  }

  /* ── Imágenes, archivos y enlaces ─────────────────────────────────────── */
  /* Cada imagen sale con el enlace firmado de su miniatura (o de la imagen, si
     no tiene). El archivo completo se pide aparte, al abrirlo. */
  private async conVista(filas: any[]) {
    const rutaVista = (a: any): string | null => a.miniatura_path || (a.path && esImagenVisible(a.path) ? a.path : null);
    const rutas = filas.map(rutaVista).filter((r): r is string => !!r);
    const firmadas = new Map<string, string>();
    if (rutas.length) {
      const { data, error } = await this.db.storage.from(BUCKET).createSignedUrls(rutas, SEGUNDOS_VISTA);
      if (error) this.logger.warn(`Audiovisual: no se pudieron firmar las imágenes: ${error.message}`);
      for (const f of data || []) if (f.path && f.signedUrl) firmadas.set(f.path, f.signedUrl);
    }
    return filas.map((a) => {
      const vista = rutaVista(a);
      return {
        id: Number(a.id),
        nombre: String(a.nombre || ''),
        clase: a.url ? 'enlace' : esImagenVisible(a.path) ? 'imagen' : 'archivo',
        url: a.url || null,
        vista: (vista && firmadas.get(vista)) || null,
        bytes: a.bytes != null ? Number(a.bytes) : null,
        subido_por: a.subido_por_nombre || a.subido_por || null,
        created_at: a.created_at || null,
      };
    });
  }

  private async borrarDelBucket(rutas: (string | null | undefined)[]) {
    const lista = rutas.filter((r): r is string => !!r);
    if (!lista.length) return;
    const { error } = await this.db.storage.from(BUCKET).remove(lista);
    if (error) this.logger.warn(`Audiovisual: no se pudieron borrar archivos del bucket: ${error.message}`);
  }

  private async exigirCupo(fecha: string) {
    if ((await this.cuantos(T_ARCH, fecha)) >= MAX_ARCHIVOS_DIA) throw new BadRequestException(`Un día admite hasta ${MAX_ARCHIVOS_DIA} imágenes, archivos y enlaces.`);
  }

  async subirArchivo(fechaCruda: any, u: UsuarioAv, file: Archivo, miniatura: Archivo) {
    const fecha = this.fecha(fechaCruda);
    if (!file) throw new BadRequestException('Elige un archivo.');
    const nombre = nombreArchivo(file.originalname);
    const v = validarArchivo({ nombre, bytes: file.buffer?.length || file.size });
    if ('error' in v) throw new BadRequestException(v.error);
    await this.exigirCupo(fecha);

    const base = `${fecha.slice(0, 7)}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const path = `${base}.${v.extension}`;
    const subida = await this.db.storage.from(BUCKET).upload(path, file.buffer, { contentType: v.tipo, upsert: false });
    if (subida.error) throw new BadRequestException(/bucket/i.test(String(subida.error.message)) ? MIGRACION_AUDIOVISUAL : `No se pudo subir el archivo: ${subida.error.message}`);

    // La miniatura la arma el navegador: es un extra, sin ella se muestra la imagen completa.
    let miniaturaPath: string | null = null;
    if (miniatura?.buffer?.length && miniatura.buffer.length <= MAX_MINIATURA_BYTES && esImagenVisible(nombre)) {
      const m = await this.db.storage.from(BUCKET).upload(`${base}-mini.jpg`, miniatura.buffer, { contentType: 'image/jpeg', upsert: false });
      if (!m.error) miniaturaPath = `${base}-mini.jpg`;
    }
    const { data, error } = await this.db
      .from(T_ARCH)
      .insert({ fecha, nombre, path, miniatura_path: miniaturaPath, bytes: file.buffer.length, subido_por: u.email, subido_por_nombre: u.nombre })
      .select('*')
      .single();
    if (error) {
      await this.borrarDelBucket([path, miniaturaPath]);
      throw this.fallo(error);
    }
    return { archivo: (await this.conVista([data]))[0] };
  }

  async agregarEnlace(fechaCruda: any, u: UsuarioAv, body: any) {
    const fecha = this.fecha(fechaCruda);
    const r = leerEnlace(body);
    if ('error' in r) throw new BadRequestException(r.error);
    await this.exigirCupo(fecha);
    const { data, error } = await this.db.from(T_ARCH).insert({ fecha, ...r.fila, subido_por: u.email, subido_por_nombre: u.nombre }).select('*').single();
    if (error) throw this.fallo(error);
    return { archivo: (await this.conVista([data]))[0] };
  }

  /* `ver`: para mostrarla en pantalla; sin eso, el enlace descarga el archivo con su nombre. */
  async urlArchivo(id: number, ver: boolean) {
    const { data, error } = await this.db.from(T_ARCH).select('*').eq('id', id).maybeSingle();
    if (error) throw this.fallo(error);
    if (!(data as any)?.path) throw new NotFoundException('Ese archivo ya no existe: vuelve a abrir el día.');
    const a = data as any;
    const { data: f, error: eF } = await this.db.storage.from(BUCKET).createSignedUrl(a.path, 600, ver ? undefined : { download: a.nombre });
    if (eF || !f?.signedUrl) throw new BadRequestException('No se pudo generar el enlace del archivo.');
    return { url: f.signedUrl, nombre: a.nombre };
  }

  async eliminarArchivo(id: number, u: UsuarioAv) {
    const { data, error } = await this.db.from(T_ARCH).delete().eq('id', id).select('*').maybeSingle();
    if (error) throw this.fallo(error);
    if (data) {
      const a = data as any;
      await this.borrarDelBucket([a.path, a.miniatura_path]);
      this.constancia(u, `eliminó «${a.nombre}» del ${String(a.fecha).slice(0, 10)}`);
    }
    return { ok: true };
  }

  /* Queda rastro de lo que se elimina (Monitoreo del Sistema). Nunca rompe la acción. */
  private constancia(u: UsuarioAv, hecho: string) {
    this.logger.log(`Audiovisual: ${u.email} ${hecho}`);
    try {
      this.monitor?.registrar({ nivel: 'info', tipo: 'sistema', mensaje: `Audiovisual/RRSS: ${u.email} ${hecho}.`.slice(0, 600), usuario_email: u.email || undefined } as any);
    } catch {
      /* el monitor nunca rompe la acción */
    }
  }
}
