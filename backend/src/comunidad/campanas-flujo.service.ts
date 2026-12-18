import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';
import { MailingsService } from '../mailings/mailings.service';
import { ComunidadService } from './comunidad.service';
import { ComunidadMailingService } from './comunidad-mailing.service';
import { CampanasCorreoService } from './campanas-correo.service';
import {
  ContactoFlujo,
  DestinatarioEnvio,
  MAX_IDS_ACCION,
  MIGRACION_CAMPANAS,
  PASOS_OMISION,
  ReglasCampana,
  aplicarAccion,
  avanzar,
  conCambio,
  contactosIniciales,
  embudo,
  esAccion,
  esAccionTrasCiclo,
  sinCamposWhatsapp,
  sinTabla,
  nombreRuta,
  pasosDe,
  validarCampana,
  vistaContacto,
} from './campanas-flujo';
import { Aviso, Ejecutivo, MIGRACION_ASIGNACION, avisoAsignacion, avisoCicloTerminado, ejecutivosDe, resultados, vistaAsignado } from './campanas-asignacion';

/* ── Flujo de campaña: Mailing → WhatsApp → Llamada (2026-12-03) ─────────────
   Ver campanas-flujo.ts (las reglas). Este servicio pone la base de datos:
     · listar     → las campañas con su embudo (calculado, sin escribir nada).
     · crear      → una campaña sobre un mailing de Comunidad ya enviado: un
                    contacto por destinatario, con nombre y teléfono de la
                    lista unida de Comunidad.
     · detalle    → la campaña con sus contactos. Al leerla se aplica el avance
                    automático (quien venció su plazo pasa al paso siguiente):
                    no hay tareas programadas.
     · accion     → una gestión a mano sobre una o varias filas (respondió,
                    WhatsApp enviado, resultado de la llamada, pasar al
                    siguiente, reabrir, corregir el teléfono, nota).
     · (2026-12-17) al terminar el ciclo: asignar los contactos a un
                    ejecutivo (acción `asignar`, con aviso en su campana), el
                    seguimiento que anota el ejecutivo, el aviso de «ciclo
                    terminado» a quien lleva la campaña y el embudo de
                    resultados (reglas en campanas-asignacion.ts).
   No envía WhatsApp ni correos: solo registra lo que hace el equipo (el envío
   automático del WhatsApp está en campanas-whatsapp.service.ts).
   Tablas: campanas_flujo y campanas_flujo_contactos (migración
   20261203_campanas_flujo.sql); sin ella las lecturas responden `listo: false`
   con el aviso y las escrituras fallan con el mismo mensaje. */

const T_CAMP = 'campanas_flujo';
const T_CONT = 'campanas_flujo_contactos';
const LOTE = 500;
const COLS_EMBUDO = 'id, campana_id, email, telefono, paso, estado, resultado, respondio_en, paso_desde, whatsapp_enviado_at';
// (2026-12-17) Con la migración de la asignación, el embudo cuenta además los asignados.
const COLS_EMBUDO_ASIGNACION = `${COLS_EMBUDO}, asignado_a`;

@Injectable()
export class CampanasFlujoService {
  private readonly logger = new Logger(CampanasFlujoService.name);

  constructor(
    private supabase: SupabaseService,
    private mailings: MailingsService,
    private comunidad: ComunidadService,
    private mailing: ComunidadMailingService,
    private respuestasCorreo: CampanasCorreoService,
  ) {}

  private get db() {
    return this.supabase.getClient();
  }

  /* Error de una consulta a las tablas del flujo: si falta la migración, lo dice. */
  private fallo(error: any, migracion = MIGRACION_CAMPANAS): BadRequestException {
    return new BadRequestException(sinTabla(error) ? migracion : error?.message || 'No se pudo completar la operación.');
  }

  private reglas(camp: any): ReglasCampana {
    return {
      dias_mailing: Number(camp.dias_mailing),
      dias_whatsapp: Number(camp.dias_whatsapp),
      estado: camp.estado === 'cerrada' ? 'cerrada' : 'activa',
      mensaje_whatsapp: camp.mensaje_whatsapp || null,
      // (2026-12-08) Ruta configurable (sin la columna, la de siempre).
      pasos: pasosDe(camp),
    };
  }

  private contacto(f: any): ContactoFlujo {
    return { ...f, id: Number(f.id), campana_id: Number(f.campana_id), email: String(f.email || '').toLowerCase(), historial: Array.isArray(f.historial) ? f.historial : [] };
  }

  private vistaCampana(camp: any, envio: any | null) {
    return {
      id: Number(camp.id),
      nombre: String(camp.nombre || ''),
      envio_id: Number(camp.envio_id),
      mensaje_whatsapp: camp.mensaje_whatsapp || '',
      dias_mailing: Number(camp.dias_mailing),
      dias_whatsapp: Number(camp.dias_whatsapp),
      estado: camp.estado === 'cerrada' ? 'cerrada' : 'activa',
      pasos: pasosDe(camp),
      ruta: nombreRuta(pasosDe(camp)),
      creado_por: camp.creado_por || null,
      created_at: camp.created_at || null,
      updated_at: camp.updated_at || null,
      // (2026-12-03) Envío automático del WhatsApp (sin la migración, false).
      whatsapp_auto: camp.whatsapp_auto === true,
      whatsapp_auto_at: camp.whatsapp_auto_at || null,
      whatsapp_auto_por: camp.whatsapp_auto_por || null,
      // (2026-12-17) Cuándo se avisó que el ciclo terminó (sin la migración, null).
      ciclo_fin_at: camp.ciclo_fin_at || null,
      envio: envio ? { id: Number(envio.id), asunto: String(envio.asunto || ''), total: Number(envio.total) || 0, creado_at: envio.creado_at || null } : null,
    };
  }

  /* La campaña, para las escrituras: si no existe (o falta la migración) lo dice. */
  private async cargar(id: number): Promise<any> {
    const { data, error } = await this.db.from(T_CAMP).select('*').eq('id', Number(id)).maybeSingle();
    if (error) throw this.fallo(error);
    if (!data) throw new NotFoundException('Esa campaña no existe.');
    return data;
  }

  /* Todos los contactos de una o más campañas, de a 1.000 (el tope por consulta de la API). */
  private async contactosDe(campanaIds: number[], columnas = '*'): Promise<any[]> {
    const r = await this.leerContactos(campanaIds, columnas);
    if (r.error) throw this.fallo(r.error);
    return r.filas;
  }

  private async leerContactos(campanaIds: number[], columnas: string): Promise<{ filas: any[]; error: any }> {
    const filas: any[] = [];
    if (!campanaIds.length) return { filas, error: null };
    for (let desde = 0; desde < 80000; desde += 1000) {
      const { data, error } = await this.db.from(T_CONT).select(columnas).in('campana_id', campanaIds).order('id', { ascending: true }).range(desde, desde + 999);
      if (error) return { filas: [], error };
      filas.push(...((data || []) as any[]));
      if (!data || data.length < 1000) break;
    }
    return { filas, error: null };
  }

  /* Lo justo para el embudo de la lista. Con la migración de la asignación
     trae además quién tiene a cargo cada contacto; sin ella, lo de siempre. */
  private async contactosEmbudo(campanaIds: number[]): Promise<any[]> {
    const r = await this.leerContactos(campanaIds, COLS_EMBUDO_ASIGNACION);
    if (!r.error) return r.filas;
    if (!sinTabla(r.error)) throw this.fallo(r.error);
    return this.contactosDe(campanaIds, COLS_EMBUDO);
  }

  /* Correos dados de baja de los mailings: a esas personas no se les sigue contactando. */
  async bajas(): Promise<Set<string>> {
    try {
      const r = await this.mailing.bajas();
      return new Set((r.bajas || []).map((b) => String(b.correo || '').trim().toLowerCase()));
    } catch (e: any) {
      this.logger.warn(`Flujo de campaña: no se leyeron las bajas: ${e?.message || e}`);
      return new Set();
    }
  }

  /* Guarda contactos completos (los que cambiaron), de a 500. Sin las columnas
     del envío automático de WhatsApp: esas las escribe solo
     CampanasWhatsappService, y una gestión leída antes no debe pisar la cola. */
  private async guardar(contactos: ContactoFlujo[], migracion = MIGRACION_CAMPANAS) {
    for (let i = 0; i < contactos.length; i += LOTE) {
      const { error } = await this.db.from(T_CONT).upsert(contactos.slice(i, i + LOTE).map((c) => sinCamposWhatsapp(c)) as any[], { onConflict: 'id' });
      if (error) throw this.fallo(error, migracion);
    }
  }

  private async envios(ids: number[]): Promise<Map<number, any>> {
    const mapa = new Map<number, any>();
    for (let i = 0; i < ids.length; i += 200) {
      const { data, error } = await this.db.from('mailings_envios').select('id, asunto, total, creado_at').in('id', ids.slice(i, i + 200));
      if (error) break;
      for (const e of (data || []) as any[]) mapa.set(Number(e.id), e);
    }
    return mapa;
  }

  /* Qué pasó con el correo de cada destinatario del envío (enviado, abierto, cuántas veces). */
  private async correosDe(envioId: number): Promise<Map<string, any>> {
    const mapa = new Map<string, any>();
    // Con la migración 20261126 viene además cuántas veces lo abrió cada persona y la última vez.
    let conContador = true;
    for (let desde = 0; desde < 20000; desde += 1000) {
      const columnas = `email, enviado_at, abierto_at, fallo${conContador ? ', aperturas, ultima_apertura_at' : ''}`;
      const { data, error } = await this.db.from('mailings_destinatarios').select(columnas).eq('envio_id', envioId).order('id', { ascending: true }).range(desde, desde + 999);
      if (error && conContador && sinTabla(error)) {
        conContador = false;
        desde -= 1000; // la misma página, sin las columnas nuevas
        continue;
      }
      if (error) {
        this.logger.warn(`Flujo de campaña: no se leyeron los correos del envío ${envioId}: ${error.message}`);
        break;
      }
      for (const d of (data || []) as any[]) mapa.set(String(d.email || '').trim().toLowerCase(), d);
      if (!data || data.length < 1000) break;
    }
    return mapa;
  }

  /* ── Lista ────────────────────────────────────────────────────────────── */

  /** Las campañas, de la más nueva a la más vieja, con su embudo al día (sin escribir nada). */
  async listar() {
    const { data, error } = await this.db.from(T_CAMP).select('*').order('id', { ascending: false }).limit(60);
    if (error) {
      if (sinTabla(error)) return { listo: false, mensaje: MIGRACION_CAMPANAS, campanas: [] };
      throw new BadRequestException(error.message);
    }
    const campanas = (data || []) as any[];
    if (!campanas.length) return { listo: true, mensaje: null, campanas: [] };
    const [envios, contactos, bajas] = await Promise.all([
      this.envios([...new Set(campanas.map((c) => Number(c.envio_id)))]),
      this.contactosEmbudo(campanas.map((c) => Number(c.id))),
      this.bajas(),
    ]);
    const porCampana = new Map<number, any[]>();
    for (const c of contactos) {
      const k = Number(c.campana_id);
      const lista = porCampana.get(k);
      if (lista) lista.push(c);
      else porCampana.set(k, [c]);
    }
    const ahora = new Date();
    return {
      listo: true,
      mensaje: null,
      campanas: campanas.map((camp) => {
        const reglas = this.reglas(camp);
        // El embudo se muestra como quedará al abrir la campaña: con el avance automático ya aplicado.
        const alDia = (porCampana.get(Number(camp.id)) || []).map((c) => {
          const cambio = avanzar(c as ContactoFlujo, reglas, ahora, { deBaja: bajas.has(String(c.email || '').toLowerCase()) });
          return cambio ? { ...c, ...cambio.cambios } : c;
        });
        return { ...this.vistaCampana(camp, envios.get(Number(camp.envio_id)) || null), embudo: embudo(alDia) };
      }),
    };
  }

  /* ── Avance automático sin abrir la pantalla (2026-12-03) ─────────────────
     Lo usa el barrido del envío automático de WhatsApp: con la campaña en
     «envío automático», quien vence su plazo de Mailing pasa a WhatsApp sin
     esperar a que alguien abra la campaña. Devuelve los contactos al día. */
  async avanzarCampana(id: number): Promise<{ camp: any; reglas: ReglasCampana; contactos: ContactoFlujo[]; bajas: Set<string>; avanzados: number }> {
    const camp = await this.cargar(id);
    const reglas = this.reglas(camp);
    const [filas, bajas] = await Promise.all([this.contactosDe([Number(camp.id)]), this.bajas()]);
    const ahora = new Date();
    const cambiados: ContactoFlujo[] = [];
    const contactos = filas.map((f) => {
      const c = this.contacto(f);
      const cambio = avanzar(c, reglas, ahora, { deBaja: bajas.has(c.email) });
      if (!cambio) return c;
      const nuevo = conCambio(c, cambio);
      cambiados.push(nuevo);
      return nuevo;
    });
    if (cambiados.length) {
      await this.guardar(cambiados);
      this.logger.log(`Flujo de campaña ${camp.id}: ${cambiados.length} contacto(s) avanzaron solos (barrido del envío automático)`);
    }
    await this.finDeCiclo(camp, contactos);
    return { camp, reglas, contactos, bajas, avanzados: cambiados.length };
  }

  /* ── Detalle (aplica el avance automático) ────────────────────────────── */

  async detalle(id: number) {
    const { data: camp, error } = await this.db.from(T_CAMP).select('*').eq('id', Number(id)).maybeSingle();
    if (error) {
      if (sinTabla(error)) return { listo: false, mensaje: MIGRACION_CAMPANAS };
      throw new BadRequestException(error.message);
    }
    if (!camp) throw new NotFoundException('Esa campaña no existe.');
    // (2026-12-10) Antes de leer los contactos, quien respondió el correo en contacto@ queda «Respondió».
    if (camp.estado !== 'cerrada') await this.respuestasCorreo.alAbrir(Number(camp.id));
    const reglas = this.reglas(camp);
    const [filas, bajas, envios, correos] = await Promise.all([
      this.contactosDe([Number(camp.id)]),
      this.bajas(),
      this.envios([Number(camp.envio_id)]),
      this.correosDe(Number(camp.envio_id)),
    ]);

    // Avance automático: quien venció su plazo pasa al paso siguiente (o se cierra).
    const ahora = new Date();
    const cambiados: ContactoFlujo[] = [];
    const contactos = filas.map((f) => {
      const c = this.contacto(f);
      const cambio = avanzar(c, reglas, ahora, { deBaja: bajas.has(c.email) });
      if (!cambio) return c;
      const nuevo = conCambio(c, cambio);
      cambiados.push(nuevo);
      return nuevo;
    });
    if (cambiados.length) {
      try {
        await this.guardar(cambiados);
        this.logger.log(`Flujo de campaña ${camp.id}: ${cambiados.length} contacto(s) avanzaron solos`);
      } catch (e: any) {
        // La pantalla muestra igual el estado calculado; la próxima lectura lo vuelve a intentar.
        this.logger.warn(`Flujo de campaña ${camp.id}: no se guardó el avance automático: ${e?.message || e}`);
      }
    }
    // (2026-12-17) Si ya no queda nadie en curso, se avisa (una vez) que toca asignar.
    const cicloFin = await this.finDeCiclo(camp, contactos);

    return {
      listo: true,
      mensaje: null,
      campana: { ...this.vistaCampana(camp, envios.get(Number(camp.envio_id)) || null), ciclo_fin_at: cicloFin },
      avanzados: cambiados.length,
      embudo: embudo(contactos),
      resultados: resultados(contactos, reglas.pasos || [...PASOS_OMISION], correos),
      // Sin la migración de la asignación la pantalla no ofrece asignar.
      asignacion_lista: 'ciclo_fin_at' in camp,
      contactos: contactos.map((c) => {
        const correo = correos.get(c.email);
        return {
          ...vistaContacto(c, reglas),
          enviado_at: correo?.enviado_at || null,
          abierto_at: correo?.abierto_at || null,
          aperturas: correo?.abierto_at ? Math.max(1, Number(correo?.aperturas) || 0) : 0,
          ultima_apertura_at: correo?.ultima_apertura_at || correo?.abierto_at || null,
          fallo: correo?.fallo || null,
        };
      }),
    };
  }

  /* ── Crear ────────────────────────────────────────────────────────────── */

  async crear(body: any, usuarioEmail: string | null) {
    const v = validarCampana(body);
    if (v.problemas.length) throw new BadRequestException(v.problemas.join(' '));
    const envioId = Number(v.datos.envio_id);

    const { data: envio, error: eEnvio } = await this.db.from('mailings_envios').select('id, asunto, total, creado_at, origen').eq('id', envioId).maybeSingle();
    if (eEnvio) throw new BadRequestException(sinTabla(eEnvio) ? 'Falta aplicar la migración 20261119_comunidad_mailing.sql en Supabase: sin ella no hay historial de los mailings de Comunidad.' : eEnvio.message);
    if (!envio || (envio as any).origen !== 'comunidad') throw new BadRequestException('Ese mailing no es de Comunidad.');
    if (this.mailings.envioEnCurso(envioId)) throw new BadRequestException('Ese mailing todavía se está enviando: espera a que termine para armar su flujo de campaña.');

    const { data: ya, error: eYa } = await this.db.from(T_CAMP).select('id').eq('envio_id', envioId).limit(1);
    if (eYa) throw this.fallo(eYa);
    if (((ya || []) as any[]).length) throw new ConflictException('Ese mailing ya tiene su flujo de campaña.');

    const destinatarios: DestinatarioEnvio[] = [];
    for (let desde = 0; desde < 20000; desde += 1000) {
      const { data, error } = await this.db.from('mailings_destinatarios').select('email, enviado_at, fallo').eq('envio_id', envioId).order('id', { ascending: true }).range(desde, desde + 999);
      if (error) throw new BadRequestException(error.message);
      destinatarios.push(...((data || []) as any[]));
      if (!data || data.length < 1000) break;
    }
    const [filas, bajas] = await Promise.all([this.comunidad.listar(), this.bajas()]);
    const pasos = v.datos.pasos || [...PASOS_OMISION];
    const { contactos, resumen } = contactosIniciales(destinatarios, filas, bajas, new Date(), pasos);
    // (2026-12-08) La ruta de siempre no se escribe: así crear sigue andando
    // aunque falte la migración 20261208_campanas_flujo_pasos.sql.
    const rutaPropia = pasos.join(',') !== PASOS_OMISION.join(',');
    if (!resumen.enviados) throw new BadRequestException('Ese mailing no tiene correos enviados a quienes hacerles seguimiento.');

    const { data: camp, error } = await this.db
      .from(T_CAMP)
      .insert({
        nombre: v.datos.nombre,
        envio_id: envioId,
        mensaje_whatsapp: v.datos.mensaje_whatsapp ?? null,
        dias_mailing: v.datos.dias_mailing,
        dias_whatsapp: v.datos.dias_whatsapp,
        ...(rutaPropia ? { pasos } : {}),
        creado_por: usuarioEmail || null,
      })
      .select('*')
      .single();
    if (error) {
      if (String((error as any).code) === '23505') throw new ConflictException('Ese mailing ya tiene su flujo de campaña.');
      if (rutaPropia && sinTabla(error)) throw new BadRequestException('Falta aplicar la migración 20261208_campanas_flujo_pasos.sql en Supabase: sin ella solo se puede usar la ruta Mailing → WhatsApp → Llamada.');
      throw this.fallo(error);
    }
    const campanaId = Number((camp as any).id);
    for (let i = 0; i < contactos.length; i += LOTE) {
      const { error: eCont } = await this.db.from(T_CONT).insert(contactos.slice(i, i + LOTE).map((c) => ({ ...c, campana_id: campanaId })));
      if (eCont) {
        // Una campaña a medias no sirve: se deshace (sus contactos caen en cascada).
        await this.db.from(T_CAMP).delete().eq('id', campanaId);
        throw this.fallo(eCont);
      }
    }
    this.logger.log(`Flujo de campaña ${campanaId} «${(camp as any).nombre}» creado por ${usuarioEmail} sobre el envío ${envioId}: ${resumen.enviados} contacto(s), ${resumen.fallidos} con correo fallido`);
    return { ...(await this.detalle(campanaId)), resumen };
  }

  /* ── Editar y eliminar ────────────────────────────────────────────────── */

  async actualizar(id: number, body: any) {
    const camp = await this.cargar(id);
    const v = validarCampana(body, { parcial: true });
    if (v.problemas.length) throw new BadRequestException(v.problemas.join(' '));
    if (!Object.keys(v.datos).length) throw new BadRequestException('No hay nada que cambiar.');
    const { error } = await this.db.from(T_CAMP).update({ ...v.datos, updated_at: new Date().toISOString() }).eq('id', Number(camp.id));
    if (error) throw this.fallo(error);
    return this.detalle(Number(camp.id));
  }

  async eliminar(id: number, usuarioEmail: string | null) {
    const camp = await this.cargar(id);
    const { error } = await this.db.from(T_CAMP).delete().eq('id', Number(camp.id));
    if (error) throw this.fallo(error);
    this.logger.log(`Flujo de campaña ${camp.id} «${camp.nombre}» eliminado por ${usuarioEmail}`);
    return { ok: true };
  }

  /* ── Gestiones a mano (una fila o varias marcadas) ────────────────────── */

  async accion(id: number, body: any, usuarioEmail: string | null) {
    const camp = await this.cargar(id);
    const accion = body?.accion;
    if (!esAccion(accion)) throw new BadRequestException('Esa acción no existe.');
    // (2026-12-17) Asignar y el seguimiento del ejecutivo valen también con la campaña cerrada: el ciclo ya terminó.
    const trasCiclo = esAccionTrasCiclo(accion);
    if (camp.estado === 'cerrada' && !trasCiclo) throw new BadRequestException('La campaña está cerrada: reábrela para seguir gestionando sus contactos.');
    const ids = new Set<number>((Array.isArray(body?.ids) ? body.ids : []).map((x: any) => Number(x)).filter((n: number) => Number.isInteger(n) && n > 0).slice(0, MAX_IDS_ACCION));
    if (!ids.size) throw new BadRequestException('Indica a qué contactos aplicar la acción.');
    if (accion === 'telefono' && ids.size !== 1) throw new BadRequestException('El teléfono se corrige de a un contacto.');

    // El ejecutivo se elige de la lista del equipo comercial (no vale cualquier correo).
    let ejecutivo: Ejecutivo | null = null;
    let quienAsigna: string | null = null;
    if (accion === 'asignar') {
      const { ejecutivos, nombres } = await this.equipo();
      const pedido = String(body?.ejecutivo ?? '').trim().toLowerCase();
      ejecutivo = ejecutivos.find((e) => e.email === pedido) || null;
      if (!ejecutivo) throw new BadRequestException('Elige un ejecutivo de la lista del equipo comercial.');
      quienAsigna = nombres.get(String(usuarioEmail || '').toLowerCase()) || null;
    }

    const reglas = this.reglas(camp);
    const [filas, bajas] = await Promise.all([this.contactosDe([Number(camp.id)]), this.bajas()]);
    const ahora = new Date();
    const cambiados: ContactoFlujo[] = [];
    const omitidos: { id: number; email: string; motivo: string }[] = [];
    const todos = filas.map((f) => {
      const c = this.contacto(f);
      if (!ids.has(Number(c.id))) return c;
      const r = aplicarAccion(
        c,
        accion,
        { resultado: body?.resultado, nota: body?.nota, telefono: body?.telefono, ejecutivo, seguimiento: body?.seguimiento },
        { ahora, usuario: usuarioEmail, deBaja: bajas.has(c.email), pasos: reglas.pasos },
      );
      if ('error' in r) {
        omitidos.push({ id: Number(c.id), email: c.email, motivo: r.error });
        return c;
      }
      const nuevo = conCambio(c, r);
      cambiados.push(nuevo);
      return nuevo;
    });
    if (!cambiados.length) throw new BadRequestException(omitidos[0]?.motivo || 'Esos contactos no son de esta campaña.');
    await this.guardar(cambiados, trasCiclo ? MIGRACION_ASIGNACION : MIGRACION_CAMPANAS);
    await this.db.from(T_CAMP).update({ updated_at: ahora.toISOString() }).eq('id', Number(camp.id));

    // (2026-12-17) El ejecutivo se entera en su campana (y en la ventana emergente) de lo que le asignaron.
    if (ejecutivo) {
      await this.avisar(avisoAsignacion({ id: Number(camp.id), nombre: String(camp.nombre || '') }, ejecutivo, cambiados, { email: usuarioEmail, nombre: quienAsigna }, body?.nota));
      this.logger.log(`Flujo de campaña ${camp.id}: ${cambiados.length} contacto(s) asignados a ${ejecutivo.email} por ${usuarioEmail}`);
    }
    // Con esta gestión pudo salir el último que seguía en curso (o volver alguno al flujo).
    const cicloFin = await this.finDeCiclo(camp, todos);
    const correos = await this.correosDe(Number(camp.envio_id));

    return {
      ok: true,
      aplicados: cambiados.length,
      omitidos_total: omitidos.length,
      omitidos: omitidos.slice(0, 30),
      // Solo los contactos que cambiaron: la pantalla los mezcla con lo que ya tiene (las aperturas no cambian aquí).
      contactos: cambiados.map((c) => vistaContacto(c, reglas)),
      embudo: embudo(todos),
      resultados: resultados(todos, reglas.pasos || [...PASOS_OMISION], correos),
      ciclo_fin_at: cicloFin,
    };
  }

  /* ── Fin del ciclo y asignación a ejecutivo (2026-12-17) ──────────────────
     Pedido de Ariel: «Cuando finaliza el ciclo de campaña (Mailing, wsp,
     llamada, etc), debe dar la opción de asignar a ejecutivo. Debe levantar
     una alerta/notificación.» */

  private async avisar(aviso: Aviso | null) {
    if (!aviso || !aviso.destinos.length) return;
    const { error } = await this.db.from('notificaciones').insert(aviso.destinos.map((user_email) => ({ user_email, tipo: aviso.tipo, mensaje: aviso.mensaje, link: aviso.link, metadata: aviso.metadata })));
    if (error) this.logger.warn(`Flujo de campaña: no se guardó el aviso «${aviso.tipo}»: ${error.message}`);
  }

  /* El equipo comercial (a quién se puede asignar) y el nombre de cada usuario por su correo. */
  private async equipo(): Promise<{ ejecutivos: Ejecutivo[]; nombres: Map<string, string> }> {
    const { data, error } = await this.db.from('profiles').select('*').order('nombre', { ascending: true });
    if (error) throw new BadRequestException(`No se pudo leer el equipo comercial: ${error.message}`);
    const perfiles = (data || []) as any[];
    const nombres = new Map<string, string>();
    for (const p of perfiles) {
      const email = String(p?.email || '').trim().toLowerCase();
      if (email && p?.nombre) nombres.set(email, String(p.nombre).trim());
    }
    return { ejecutivos: ejecutivosDe(perfiles), nombres };
  }

  /** A quién se le puede asignar un contacto: el equipo comercial. */
  async ejecutivos() {
    return { ejecutivos: (await this.equipo()).ejecutivos };
  }

  /* Si ya no queda nadie en curso, avisa UNA vez a quien lleva la campaña
     (`ciclo_fin_at` guarda cuándo; si alguien vuelve al flujo se borra y el
     aviso saldrá de nuevo al terminar). Devuelve la fecha vigente. Sin la
     migración 20261218 no hay dónde anotarlo: no avisa (se repetiría en cada
     lectura). Nunca falla: un aviso no puede botar la lectura de la campaña. */
  private async finDeCiclo(camp: any, contactos: ContactoFlujo[]): Promise<string | null> {
    try {
      if (!('ciclo_fin_at' in camp)) return null;
      const actual: string | null = camp.ciclo_fin_at || null;
      const e = embudo(contactos);
      if (!e.terminado) {
        if (actual) {
          await this.db.from(T_CAMP).update({ ciclo_fin_at: null }).eq('id', Number(camp.id));
          camp.ciclo_fin_at = null;
        }
        return null;
      }
      if (actual || camp.estado === 'cerrada') return actual;
      // Solo avisa quien logra anotar la fecha: la web y el proceso de fondo pueden llegar a la vez.
      const ahora = new Date().toISOString();
      const { data, error } = await this.db.from(T_CAMP).update({ ciclo_fin_at: ahora }).eq('id', Number(camp.id)).is('ciclo_fin_at', null).select('id');
      if (error) {
        this.logger.warn(`Flujo de campaña ${camp.id}: no se anotó el fin del ciclo: ${error.message}`);
        return null;
      }
      if (!((data || []) as any[]).length) return ahora;
      camp.ciclo_fin_at = ahora;
      await this.avisar(avisoCicloTerminado({ id: Number(camp.id), nombre: String(camp.nombre || ''), creado_por: camp.creado_por, whatsapp_auto_por: camp.whatsapp_auto_por }, e));
      this.logger.log(`Flujo de campaña ${camp.id} «${camp.nombre}»: terminó su ciclo (${e.respondieron} respondieron, ${e.cerrados} cerrados)`);
      return ahora;
    } catch (e: any) {
      this.logger.warn(`Flujo de campaña ${camp?.id}: falló la revisión del fin del ciclo: ${e?.message || e}`);
      return camp?.ciclo_fin_at || null;
    }
  }

  /**
   * Los contactos a cargo de un ejecutivo (o de todos, con `de` en null), del
   * más recién asignado al más antiguo, con el nombre de su campaña.
   */
  async asignados(de: string | null) {
    let q = this.db.from(T_CONT).select('*').not('asignado_a', 'is', null).order('asignado_at', { ascending: false }).limit(2000);
    const yo = String(de || '').trim().toLowerCase();
    if (de !== null) {
      if (!yo) return { listo: true, mensaje: null, contactos: [] };
      q = q.eq('asignado_a', yo);
    }
    const { data, error } = await q;
    if (error) {
      if (sinTabla(error)) return { listo: false, mensaje: MIGRACION_ASIGNACION, contactos: [] };
      throw new BadRequestException(error.message);
    }
    const filas = ((data || []) as any[]).map((f) => this.contacto(f)).filter((c) => c.estado !== 'en_curso');
    const campanas = new Map<number, any>();
    const ids = [...new Set(filas.map((c) => Number(c.campana_id)))];
    for (let i = 0; i < ids.length; i += 200) {
      const { data: camps, error: eCamp } = await this.db.from(T_CAMP).select('id, nombre, estado').in('id', ids.slice(i, i + 200));
      if (eCamp) break;
      for (const c of (camps || []) as any[]) campanas.set(Number(c.id), c);
    }
    return { listo: true, mensaje: null, contactos: filas.map((c) => vistaAsignado(c, campanas.get(Number(c.campana_id)) || null)) };
  }

  /** El ejecutivo anota en qué quedó un contacto que tiene a cargo (solo los suyos). */
  async seguimientoPropio(contactoId: number, body: any, usuarioEmail: string | null) {
    const yo = String(usuarioEmail || '').trim().toLowerCase();
    const { data, error } = await this.db.from(T_CONT).select('*').eq('id', Number(contactoId)).maybeSingle();
    if (error) throw this.fallo(error, MIGRACION_ASIGNACION);
    if (!data) throw new NotFoundException('Ese contacto no existe.');
    const c = this.contacto(data);
    if (!yo || String(c.asignado_a || '').toLowerCase() !== yo) throw new ForbiddenException('Ese contacto no está asignado a ti.');
    const r = aplicarAccion(c, 'seguimiento', { seguimiento: body?.seguimiento, nota: body?.nota }, { ahora: new Date(), usuario: yo });
    if ('error' in r) throw new BadRequestException(r.error);
    const nuevo = conCambio(c, r);
    await this.guardar([nuevo], MIGRACION_ASIGNACION);
    const { data: camp } = await this.db.from(T_CAMP).select('id, nombre, estado').eq('id', Number(c.campana_id)).maybeSingle();
    return { ok: true, contacto: vistaAsignado(nuevo, (camp as any) || null) };
  }
}
