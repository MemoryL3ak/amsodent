import { BadRequestException, Injectable, Logger, OnModuleDestroy, OnModuleInit, UnauthorizedException } from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';
import { correTareasDeFondo, MOTIVO_SIN_FONDO } from '../rol-proceso';
import { CampanasFlujoService } from './campanas-flujo.service';
import { Cambio, ContactoFlujo, MAX_IDS_ACCION, ReglasCampana, conCambio, embudo, pasosDe, sinTabla, telefonoWhatsapp, vistaContacto } from './campanas-flujo';
import {
  ConfigWhatsapp,
  FalloEnvio,
  MIGRACION_WHATSAPP,
  NO_CONFIGURADO,
  avisoRespuesta,
  cambioAtascado,
  cambioEncolado,
  cambioEntrega,
  cambioEnviado,
  cambioFallo,
  cambioFueraDeCola,
  cambioRespuesta,
  cambioSinWhatsapp,
  clasificarFallo,
  configWhatsapp,
  decidirEnvio,
  deOtraInstancia,
  diasParaCola,
  leerWebhook,
  mensajePara,
  motivoNoAutomatico,
  motivoNoEncolable,
  partesChile,
  pausaAlAzar,
  textoEstadoInstancia,
  textoHorario,
} from './campanas-whatsapp';

/* ── Flujo de campaña: envío AUTOMÁTICO del WhatsApp (2026-12-03) ────────────
   Las reglas están en campanas-whatsapp.ts. Este servicio:
     · encola      → los contactos marcados (o, con la campaña en «envío
                     automático», todos los que llegan al paso WhatsApp) quedan
                     «en cola» en su propia fila de campanas_flujo_contactos.
     · tick        → cada 20 s, SOLO en el proceso de fondo (APP_ROL worker o
                     todo): si el ritmo lo permite (horario, tope diario, pausa
                     al azar, días seguidos) y el número está conectado, toma
                     el siguiente de la cola, comprueba que tenga WhatsApp y le
                     envía el mensaje. Uno por vez: nunca ráfagas.
     · barrido     → cada 5 min: avanza las campañas automáticas (quien venció
                     su plazo de Mailing pasa a WhatsApp) y encola a quien
                     corresponda; marca con error lo que quedó «enviando» por
                     un reinicio (no se reintenta: podría haber salido).
     · entrante    → webhook de Green API de la instancia de campañas: la
                     respuesta marca «Respondió» (o «BAJA» cierra el contacto) y
                     avisa a quien creó la campaña; los estados de entrega
                     anotan «no tiene WhatsApp», «no se entregó» o «leyó».
   Sin WHATSAPP_CAMPANAS_INSTANCE/_TOKEN nada de esto corre y el WhatsApp del
   flujo se escribe a mano (botón que abre el chat con el mensaje escrito). */

const T_CAMP = 'campanas_flujo';
const T_CONT = 'campanas_flujo_contactos';
const TICK_MS = 20_000;
const BARRIDO_MS = 5 * 60_000;
const ATASCADO_MIN = 10;
const ESTADO_CACHE_MS = 60_000;
const AVISO_NUMERO_MS = 6 * 60 * 60_000;
const DIA_MS = 24 * 60 * 60_000;
const LOTE = 500;

type Instancia = { estado: string | null; error: string | null; at: number };
type RespuestaGreen = { ok: boolean; status: number; datos: any; ambiguo: boolean };

@Injectable()
export class CampanasWhatsappService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(CampanasWhatsappService.name);
  private tickTimer: NodeJS.Timeout | null = null;
  private barridoTimer: NodeJS.Timeout | null = null;
  private enviando = false;
  private barriendo = false;
  /** Pausa elegida al azar tras el último envío (al arrancar, la más larga: prudencia). */
  private pausaSeg = 0;
  /** Sin enviar nada hasta (problema de la instancia, no del contacto). */
  private pausaGeneralHasta = 0;
  private instancia: Instancia = { estado: null, error: null, at: 0 };
  private ultimoAvisoNumero = 0;

  constructor(
    private supabase: SupabaseService,
    private flujo: CampanasFlujoService,
  ) {}

  private get db() {
    return this.supabase.getClient();
  }

  private fallo(error: any): BadRequestException {
    return new BadRequestException(sinTabla(error) ? MIGRACION_WHATSAPP : error?.message || 'No se pudo completar la operación.');
  }

  /* ── Arranque ─────────────────────────────────────────────────────────── */

  onModuleInit() {
    const cfg = configWhatsapp();
    if (!cfg.configurado) {
      this.logger.log('WhatsApp de campañas: sin WHATSAPP_CAMPANAS_INSTANCE/_TOKEN, el paso WhatsApp del flujo se escribe a mano.');
      return;
    }
    if (!correTareasDeFondo()) {
      this.logger.log(`WhatsApp de campañas: el envío no corre en este proceso (${MOTIVO_SIN_FONDO}).`);
      return;
    }
    if (String(process.env.WHATSAPP_CAMPANAS_AUTO || '').toLowerCase() === 'off') {
      this.logger.log('WhatsApp de campañas: envío DESACTIVADO (WHATSAPP_CAMPANAS_AUTO=off).');
      return;
    }
    this.pausaSeg = cfg.pausaMaxSeg;
    this.logger.log(`WhatsApp de campañas activo: ${textoHorario(cfg)} (Chile), hasta ${cfg.topeDiario} al día, pausa de ${cfg.pausaMinSeg} a ${cfg.pausaMaxSeg} s, máx. ${cfg.diasSeguidos} días seguidos.`);
    this.tickTimer = setInterval(() => void this.tick(), TICK_MS);
    this.tickTimer.unref?.();
    this.barridoTimer = setInterval(() => void this.barrer(), BARRIDO_MS);
    this.barridoTimer.unref?.();
    // Primer barrido al minuto de arrancar (deja terminar el arranque).
    setTimeout(() => void this.barrer(), 60_000).unref?.();
  }

  onModuleDestroy() {
    if (this.tickTimer) clearInterval(this.tickTimer);
    if (this.barridoTimer) clearInterval(this.barridoTimer);
  }

  /* ── Green API ────────────────────────────────────────────────────────── */

  /* Una llamada a la instancia de campañas. Nunca se registra la URL: lleva el token. */
  private async green(cfg: ConfigWhatsapp, metodo: string, body?: any, timeoutMs = 20_000): Promise<RespuestaGreen> {
    const url = `${cfg.url}/waInstance${cfg.instancia}/${metodo}/${cfg.token}`;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await (globalThis as any).fetch(
        url,
        body === undefined
          ? { method: 'GET', signal: ctrl.signal }
          : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: ctrl.signal },
      );
      const texto = await res.text().catch(() => '');
      let datos: any = texto;
      try {
        datos = texto ? JSON.parse(texto) : null;
      } catch {
        /* queda como texto */
      }
      return { ok: !!res.ok, status: Number(res.status) || 0, datos, ambiguo: false };
    } catch (e: any) {
      // Sin respuesta a tiempo: el mensaje pudo haber salido igual.
      return { ok: false, status: 0, datos: String(e?.message || e), ambiguo: e?.name === 'AbortError' };
    } finally {
      clearTimeout(timer);
    }
  }

  /* Estado de la instancia (conectada, sin QR, bloqueada…), con caché de un minuto. */
  private async estadoInstancia(cfg: ConfigWhatsapp, fresco = false): Promise<Instancia> {
    if (!fresco && Date.now() - this.instancia.at < ESTADO_CACHE_MS) return this.instancia;
    const r = await this.green(cfg, 'getStateInstance', undefined, 10_000);
    const estado = r.ok && r.datos && typeof r.datos === 'object' ? String(r.datos.stateInstance || '') || null : null;
    const error = estado ? null : r.status === 401 || r.status === 403 ? 'Green API rechazó la instancia o el token del número de campañas.' : r.status === 466 ? clasificarFallo(466, r.datos).mensaje : `No se pudo consultar el número de campañas en Green API${r.status ? ` (${r.status})` : ''}.`;
    this.instancia = { estado, error, at: Date.now() };
    return this.instancia;
  }

  /* ── Lectura y escritura de contactos ─────────────────────────────────── */

  private contacto(f: any): ContactoFlujo {
    return { ...f, id: Number(f.id), campana_id: Number(f.campana_id), email: String(f.email || '').toLowerCase(), historial: Array.isArray(f.historial) ? f.historial : [] };
  }

  private reglas(camp: any): ReglasCampana {
    return {
      dias_mailing: Number(camp.dias_mailing),
      dias_whatsapp: Number(camp.dias_whatsapp),
      estado: camp.estado === 'cerrada' ? 'cerrada' : 'activa',
      mensaje_whatsapp: camp.mensaje_whatsapp || null,
      pasos: pasosDe(camp),
    };
  }

  /* Aplica un cambio a UN contacto (solo sus columnas + historial). Con
     `siEstado`, solo si la fila sigue en ese estado de la cola (otro proceso
     pudo haberla tomado). Devuelve el contacto nuevo, o null si no se tocó. */
  private async aplicar(c: ContactoFlujo, cambio: Cambio, siEstado?: string): Promise<ContactoFlujo | null> {
    const nuevo = conCambio(c, cambio);
    let q = this.db
      .from(T_CONT)
      .update({ ...cambio.cambios, historial: nuevo.historial, updated_at: nuevo.updated_at } as any)
      .eq('id', Number(c.id));
    if (siEstado) q = q.eq('whatsapp_estado', siEstado);
    const { data, error } = await q.select('id');
    if (error) throw this.fallo(error);
    return ((data || []) as any[]).length ? nuevo : null;
  }

  /* Contactos completos (recién leídos) con sus cambios, de a 500. */
  private async guardarCompletos(contactos: ContactoFlujo[]) {
    for (let i = 0; i < contactos.length; i += LOTE) {
      const { error } = await this.db.from(T_CONT).upsert(contactos.slice(i, i + LOTE) as any[], { onConflict: 'id' });
      if (error) throw this.fallo(error);
    }
  }

  /* Lo que salió por el número de campañas en los últimos días: para el ritmo y el tope. */
  private async situacion(ahora: Date) {
    const desde = new Date(ahora.getTime() - 9 * DIA_MS).toISOString();
    const { data, error } = await this.db
      .from(T_CONT)
      .select('whatsapp_enviado_at')
      .eq('whatsapp_estado', 'enviado')
      .gte('whatsapp_enviado_at', desde)
      .order('whatsapp_enviado_at', { ascending: false })
      .limit(2000);
    if (error) throw this.fallo(error);
    const hoy = partesChile(ahora).fecha;
    const dias = new Set<string>();
    let enviadosHoy = 0;
    let ultimoEnvio: Date | null = null;
    for (const f of (data || []) as any[]) {
      const d = new Date(f.whatsapp_enviado_at);
      if (Number.isNaN(d.getTime())) continue;
      if (!ultimoEnvio) ultimoEnvio = d;
      const fecha = partesChile(d).fecha;
      dias.add(fecha);
      if (fecha === hoy) enviadosHoy++;
    }
    return { enviadosHoy, ultimoEnvio, diasConEnvio: dias };
  }

  /* Cuántos esperan en la cola (de todas las campañas o de una). Sin «count»: se cuentan filas livianas. */
  private async enCola(campanaId?: number): Promise<number> {
    let q = this.db.from(T_CONT).select('id').in('whatsapp_estado', ['en_cola', 'enviando']).limit(5000);
    if (campanaId) q = q.eq('campana_id', campanaId);
    const { data, error } = await q;
    if (error) throw this.fallo(error);
    return ((data || []) as any[]).length;
  }

  /* ── Estado (para la pantalla) ────────────────────────────────────────── */

  async estado() {
    const cfg = configWhatsapp();
    const base = {
      configurado: cfg.configurado,
      horario: textoHorario(cfg),
      tope_diario: cfg.topeDiario,
      pausa_seg: [cfg.pausaMinSeg, cfg.pausaMaxSeg],
      dias_seguidos: cfg.diasSeguidos,
      webhook: !!cfg.secreto,
    };
    if (!cfg.configurado) return { ...base, listo: true, aviso: NO_CONFIGURADO };
    const ahora = new Date();
    let sit: Awaited<ReturnType<CampanasWhatsappService['situacion']>>;
    let cola = 0;
    try {
      [sit, cola] = await Promise.all([this.situacion(ahora), this.enCola()]);
    } catch (e: any) {
      return { ...base, listo: false, aviso: e?.message || MIGRACION_WHATSAPP };
    }
    const inst = await this.estadoInstancia(cfg);
    const conectado = inst.estado === 'authorized';
    const d = decidirEnvio({ ahora, ...sit, pausaSeg: cfg.pausaMinSeg }, cfg);
    return {
      ...base,
      listo: true,
      aviso: null,
      conexion: { estado: inst.estado, conectado, texto: textoEstadoInstancia(inst.estado, inst.error) },
      enviados_hoy: sit.enviadosHoy,
      ultimo_envio: sit.ultimoEnvio ? sit.ultimoEnvio.toISOString() : null,
      en_cola: cola,
      dias_estimados: diasParaCola(cola, cfg),
      // Por qué no está saliendo nada ahora (null = está enviando o puede enviar).
      // La pausa entre mensajes es el ritmo normal, no algo que avisar.
      espera: !conectado ? textoEstadoInstancia(inst.estado, inst.error) : d.puede || d.desde ? null : d.motivo,
    };
  }

  /* ── Simular, encolar, quitar y envío automático ──────────────────────── */

  private idsDe(body: any): Set<number> {
    return new Set<number>((Array.isArray(body?.ids) ? body.ids : []).map((x: any) => Number(x)).filter((n: number) => Number.isInteger(n) && n > 0).slice(0, MAX_IDS_ACCION));
  }

  /* Quién entraría a la cola: los marcados (`ids`) o, sin ids, todos los de la campaña. */
  private elegibles(contactos: ContactoFlujo[], reglas: ReglasCampana, bajas: Set<string>, ids: Set<number> | null) {
    const si: ContactoFlujo[] = [];
    const no: { id: number; email: string; motivo: string }[] = [];
    for (const c of contactos) {
      if (ids && !ids.has(Number(c.id))) continue;
      const motivo = motivoNoEncolable(c, reglas, { deBaja: bajas.has(c.email) }) || (ids ? null : motivoNoAutomatico(c));
      if (!motivo) si.push(c);
      // En modo automático solo interesan los que están en WhatsApp y no pueden (sin teléfono, ya escritos…).
      else if (ids || (c.paso === 'whatsapp' && c.estado === 'en_curso')) no.push({ id: Number(c.id), email: c.email, motivo });
    }
    return { si, no };
  }

  private agrupar(no: { motivo: string }[]) {
    const m = new Map<string, number>();
    for (const x of no) m.set(x.motivo, (m.get(x.motivo) || 0) + 1);
    return [...m.entries()].map(([motivo, cantidad]) => ({ motivo, cantidad })).sort((a, b) => b.cantidad - a.cantidad);
  }

  /** Lo que pasaría al encolar (sin enviar ni encolar nada). body: { ids?: number[] } — sin ids, el modo automático. */
  async simular(id: number, body: any) {
    const cfg = configWhatsapp();
    const ids = this.idsDe(body);
    const automatico = !ids.size;
    const r = await this.flujo.avanzarCampana(id);
    const { si, no } = this.elegibles(r.contactos, r.reglas, r.bajas, automatico ? null : ids);
    let colaAntes = 0;
    let conexion: any = null;
    if (cfg.configurado) {
      try {
        colaAntes = await this.enCola();
      } catch (e: any) {
        return { configurado: true, listo: false, aviso: e?.message || MIGRACION_WHATSAPP };
      }
      const inst = await this.estadoInstancia(cfg);
      conexion = { estado: inst.estado, conectado: inst.estado === 'authorized', texto: textoEstadoInstancia(inst.estado, inst.error) };
    }
    return {
      configurado: cfg.configurado,
      listo: true,
      aviso: cfg.configurado ? null : NO_CONFIGURADO,
      modo: automatico ? 'automatico' : 'marcados',
      conexion,
      encolables: si.length,
      omitidos: this.agrupar(no),
      omitidos_total: no.length,
      // Así le llega a cada uno (los primeros tres).
      ejemplos: si.slice(0, 3).map((c) => ({ nombre: c.nombre || c.email, numero: `+${telefonoWhatsapp(c.telefono)}`, mensaje: mensajePara(c, r.reglas) })),
      ya_en_cola: colaAntes,
      dias_estimados: diasParaCola(colaAntes + si.length, cfg),
      horario: textoHorario(cfg),
      tope_diario: cfg.topeDiario,
      pausa_seg: [cfg.pausaMinSeg, cfg.pausaMaxSeg],
    };
  }

  private exigirConfigurado(): ConfigWhatsapp {
    const cfg = configWhatsapp();
    if (!cfg.configurado) throw new BadRequestException(NO_CONFIGURADO);
    return cfg;
  }

  /* Encola a los elegibles ya calculados y devuelve los contactos nuevos. */
  private async encolarLista(si: ContactoFlujo[], usuario: string | null, ahora: Date): Promise<ContactoFlujo[]> {
    const nuevos = si.map((c) => conCambio(c, cambioEncolado(c, usuario, ahora)));
    if (nuevos.length) await this.guardarCompletos(nuevos);
    return nuevos;
  }

  /* La respuesta de las escrituras: los contactos que cambiaron y el embudo al día. */
  private respuesta(r: { reglas: ReglasCampana; contactos: ContactoFlujo[] }, cambiados: ContactoFlujo[], extra: Record<string, any>) {
    const porId = new Map(cambiados.map((c) => [Number(c.id), c]));
    const todos = r.contactos.map((c) => porId.get(Number(c.id)) || c);
    return { ok: true, ...extra, contactos: cambiados.map((c) => vistaContacto(c, r.reglas)), embudo: embudo(todos) };
  }

  /** Pone en la cola a los contactos marcados. body: { ids: number[] } */
  async encolar(id: number, body: any, usuario: string | null) {
    this.exigirConfigurado();
    const ids = this.idsDe(body);
    if (!ids.size) throw new BadRequestException('Marca a quiénes enviarles el WhatsApp.');
    const r = await this.flujo.avanzarCampana(id);
    if (r.camp.estado === 'cerrada') throw new BadRequestException('La campaña está cerrada: reábrela para enviar WhatsApp.');
    const { si, no } = this.elegibles(r.contactos, r.reglas, r.bajas, ids);
    if (!si.length) throw new BadRequestException(no[0]?.motivo || 'Ninguno de los marcados puede recibir el WhatsApp.');
    const nuevos = await this.encolarLista(si, usuario, new Date());
    this.logger.log(`Flujo de campaña ${r.camp.id}: ${nuevos.length} contacto(s) a la cola de WhatsApp por ${usuario}`);
    return this.respuesta(r, nuevos, { encolados: nuevos.length, omitidos_total: no.length, omitidos: this.agrupar(no) });
  }

  /** Saca de la cola a los marcados (los que todavía no salen). body: { ids: number[] } */
  async quitarDeCola(id: number, body: any, usuario: string | null) {
    const ids = this.idsDe(body);
    if (!ids.size) throw new BadRequestException('Marca a quiénes sacar de la cola.');
    const r = await this.flujo.avanzarCampana(id);
    const ahora = new Date();
    const cambiados: ContactoFlujo[] = [];
    for (const c of r.contactos) {
      if (!ids.has(Number(c.id)) || c.whatsapp_estado !== 'en_cola') continue;
      const nuevo = await this.aplicar(c, cambioFueraDeCola(c, null, ahora, usuario, 'quitado'), 'en_cola');
      if (nuevo) cambiados.push(nuevo);
    }
    if (!cambiados.length) throw new BadRequestException('Ninguno de los marcados está esperando en la cola (los que ya se están enviando no se pueden detener).');
    return this.respuesta(r, cambiados, { quitados: cambiados.length });
  }

  /** Activa o pausa el envío automático de la campaña. body: { activo: boolean } */
  async automatico(id: number, body: any, usuario: string | null) {
    const activo = body?.activo === true;
    if (activo) this.exigirConfigurado();
    const r = await this.flujo.avanzarCampana(id);
    if (activo && r.camp.estado === 'cerrada') throw new BadRequestException('La campaña está cerrada: reábrela para activar el envío automático.');
    if (activo && !String(r.reglas.mensaje_whatsapp || '').trim()) throw new BadRequestException('La campaña no tiene mensaje de WhatsApp: escríbelo en «Editar» antes de activar el envío automático.');
    const ahora = new Date();
    const { error } = await this.db
      .from(T_CAMP)
      .update({ whatsapp_auto: activo, whatsapp_auto_at: ahora.toISOString(), whatsapp_auto_por: usuario || null, updated_at: ahora.toISOString() })
      .eq('id', Number(r.camp.id));
    if (error) throw this.fallo(error);
    let nuevos: ContactoFlujo[] = [];
    if (activo) {
      const { si } = this.elegibles(r.contactos, r.reglas, r.bajas, null);
      nuevos = await this.encolarLista(si, usuario, ahora);
    } else {
      // Pausar: lo que esperaba en la cola vuelve a quedar para escribir a mano.
      for (const c of r.contactos) {
        if (c.whatsapp_estado !== 'en_cola') continue;
        const nuevo = await this.aplicar(c, cambioFueraDeCola(c, null, ahora, usuario, 'pausa'), 'en_cola');
        if (nuevo) nuevos.push(nuevo);
      }
    }
    this.logger.log(`Flujo de campaña ${r.camp.id}: envío automático de WhatsApp ${activo ? 'ACTIVADO' : 'pausado'} por ${usuario} (${nuevos.length} contacto(s) ${activo ? 'a la cola' : 'fuera de la cola'})`);
    return this.respuesta(r, nuevos, { whatsapp_auto: activo, encolados: activo ? nuevos.length : 0, quitados: activo ? 0 : nuevos.length });
  }

  /* ── El envío (proceso de fondo) ──────────────────────────────────────── */

  private async tick() {
    if (this.enviando || Date.now() < this.pausaGeneralHasta) return;
    const cfg = configWhatsapp();
    if (!cfg.configurado) return;
    this.enviando = true;
    try {
      await this.enviarSiguiente(cfg);
    } catch (e: any) {
      this.logger.warn(`WhatsApp de campañas: falló una vuelta del envío: ${e?.message || e}`);
    } finally {
      this.enviando = false;
    }
  }

  private async enviarSiguiente(cfg: ConfigWhatsapp) {
    const ahora = new Date();
    const { data: cola, error } = await this.db
      .from(T_CONT)
      .select('*')
      .eq('whatsapp_estado', 'en_cola')
      .lte('whatsapp_cola_at', ahora.toISOString())
      .order('whatsapp_cola_at', { ascending: true })
      .limit(5);
    if (error) {
      if (!sinTabla(error)) this.logger.warn(`WhatsApp de campañas: no se leyó la cola: ${error.message}`);
      return;
    }
    if (!cola?.length) return;
    const sit = await this.situacion(ahora);
    if (!decidirEnvio({ ahora, ...sit, pausaSeg: this.pausaSeg }, cfg).puede) return;
    const inst = await this.estadoInstancia(cfg);
    if (inst.estado !== 'authorized') return;

    const campanas = new Map<number, any>();
    const bajas = await this.flujo.bajas();
    for (const fila of cola as any[]) {
      const c = this.contacto(fila);
      let camp = campanas.get(c.campana_id!);
      if (!camp) {
        const { data } = await this.db.from(T_CAMP).select('*').eq('id', c.campana_id!).maybeSingle();
        camp = data;
        if (camp) campanas.set(c.campana_id!, camp);
      }
      if (!camp) continue;
      const reglas = this.reglas(camp);
      // Lo que pasó desde que entró a la cola (respondió, lo cerraron, cambió de paso…).
      const motivo = motivoNoEncolable({ ...c, whatsapp_estado: null }, reglas, { deBaja: bajas.has(c.email) });
      if (motivo) {
        await this.aplicar(c, cambioFueraDeCola(c, motivo, ahora), 'en_cola');
        continue;
      }
      // Tomarlo: si otro proceso ya lo tomó, no se envía dos veces.
      const { data: tomado, error: eTomar } = await this.db
        .from(T_CONT)
        .update({ whatsapp_estado: 'enviando', whatsapp_cola_at: ahora.toISOString() })
        .eq('id', c.id!)
        .eq('whatsapp_estado', 'en_cola')
        .select('id');
      if (eTomar || !tomado?.length) continue;
      const enCurso: ContactoFlujo = { ...c, whatsapp_estado: 'enviando' };
      const enviado = await this.enviarA(cfg, enCurso, reglas);
      if (enviado) return; // uno por vuelta: el siguiente espera su pausa
    }
  }

  /* Envía a un contacto ya tomado («enviando»). true = salió un mensaje (corre la pausa). */
  private async enviarA(cfg: ConfigWhatsapp, c: ContactoFlujo, reglas: ReglasCampana): Promise<boolean> {
    const numero = telefonoWhatsapp(c.telefono)!;
    const chatId = `${numero}@c.us`;
    const ahora = () => new Date();

    // ¿Ese número tiene WhatsApp? (Escribir a números sin cuenta es una de las señales de spam.)
    const chk = await this.green(cfg, 'checkWhatsapp', { chatId });
    if (!chk.ok) return this.registrarFallo(c, clasificarFallo(chk.status, chk.datos));
    if (chk.datos && chk.datos.existsWhatsapp === false) {
      await this.aplicar(c, cambioSinWhatsapp(c, numero, ahora(), reglas.pasos), 'enviando');
      this.logger.log(`WhatsApp de campañas: contacto ${c.id} (+${numero}) no tiene WhatsApp → paso siguiente`);
      return false;
    }

    const texto = mensajePara(c, reglas);
    const res = await this.green(cfg, 'sendMessage', { chatId, message: texto }, 30_000);
    if (res.ok) {
      const idMensaje = res.datos && typeof res.datos === 'object' && res.datos.idMessage ? String(res.datos.idMessage) : null;
      const momento = ahora();
      await this.aplicar(c, cambioEnviado(c, { numero, idMensaje, ahora: momento }), 'enviando');
      this.pausaSeg = pausaAlAzar(cfg);
      this.logger.log(`WhatsApp de campañas: enviado al contacto ${c.id} de la campaña ${c.campana_id} (próximo en ≥ ${this.pausaSeg} s)`);
      return true;
    }
    if (res.ambiguo) {
      // No respondió a tiempo: pudo haber salido. No se reintenta (sería escribirle dos veces).
      await this.aplicar(c, cambioAtascado(c, ahora()), 'enviando');
      this.pausaSeg = pausaAlAzar(cfg);
      return true;
    }
    return this.registrarFallo(c, clasificarFallo(res.status, res.datos));
  }

  private async registrarFallo(c: ContactoFlujo, fallo: FalloEnvio): Promise<boolean> {
    const cambio = cambioFallo(c, fallo, new Date());
    if (cambio) await this.aplicar(c, cambio, 'enviando');
    if (fallo.pausaGeneralMin > 0) {
      this.pausaGeneralHasta = Date.now() + fallo.pausaGeneralMin * 60_000;
      this.instancia.at = 0; // la próxima vez se vuelve a consultar el número
    }
    this.logger.warn(`WhatsApp de campañas: no salió al contacto ${c.id}: ${fallo.mensaje}${fallo.pausaGeneralMin ? ` (pausa general de ${fallo.pausaGeneralMin} min)` : ''}`);
    // Un fallo de la instancia corta la vuelta; uno del contacto deja seguir con el siguiente.
    return fallo.pausaGeneralMin > 0;
  }

  /* ── Barrido cada 5 minutos (proceso de fondo) ────────────────────────── */

  private async barrer() {
    if (this.barriendo) return;
    const cfg = configWhatsapp();
    if (!cfg.configurado) return;
    this.barriendo = true;
    try {
      await this.destrabar();
      const auto = await this.campanasAutomaticas();
      for (const camp of auto) {
        try {
          const r = await this.flujo.avanzarCampana(Number(camp.id));
          const { si } = this.elegibles(r.contactos, r.reglas, r.bajas, null);
          if (si.length) {
            await this.encolarLista(si, null, new Date());
            this.logger.log(`Flujo de campaña ${camp.id}: ${si.length} contacto(s) entraron a la cola de WhatsApp (envío automático)`);
          }
        } catch (e: any) {
          this.logger.warn(`Flujo de campaña ${camp.id}: el barrido del WhatsApp falló: ${e?.message || e}`);
        }
      }
      await this.vigilarNumero(cfg, auto);
    } catch (e: any) {
      if (!sinTabla(e)) this.logger.warn(`WhatsApp de campañas: el barrido falló: ${e?.message || e}`);
    } finally {
      this.barriendo = false;
    }
  }

  private async campanasAutomaticas(): Promise<any[]> {
    const { data, error } = await this.db.from(T_CAMP).select('id, nombre, creado_por, whatsapp_auto_por').eq('whatsapp_auto', true).eq('estado', 'activa').limit(50);
    if (error) throw error;
    return (data || []) as any[];
  }

  /* Lo que quedó «enviando» por un reinicio: con error (no se reintenta, pudo haber salido). */
  private async destrabar() {
    const limite = new Date(Date.now() - ATASCADO_MIN * 60_000).toISOString();
    const { data, error } = await this.db.from(T_CONT).select('*').eq('whatsapp_estado', 'enviando').lt('whatsapp_cola_at', limite).limit(50);
    if (error) throw error;
    for (const f of (data || []) as any[]) {
      if (this.enviando) break;
      const c = this.contacto(f);
      await this.aplicar(c, cambioAtascado(c, new Date()), 'enviando');
      this.logger.warn(`WhatsApp de campañas: el contacto ${c.id} quedó «enviando» más de ${ATASCADO_MIN} min: queda con error`);
    }
  }

  /* Si hay campañas automáticas o cola y el número se desconectó o lo bloquearon, avisa (cada 6 h como mucho). */
  private async vigilarNumero(cfg: ConfigWhatsapp, auto: any[]) {
    if (!auto.length && !(await this.enCola())) return;
    const inst = await this.estadoInstancia(cfg, true);
    if (inst.estado === 'authorized' || inst.estado === 'starting') return;
    if (Date.now() - this.ultimoAvisoNumero < AVISO_NUMERO_MS) return;
    const destinos = [...new Set(auto.flatMap((c) => [c.creado_por, c.whatsapp_auto_por]).map((x) => String(x || '').trim().toLowerCase()).filter(Boolean))];
    if (!destinos.length) return;
    this.ultimoAvisoNumero = Date.now();
    const mensaje = `WhatsApp de campañas detenido: ${textoEstadoInstancia(inst.estado, inst.error)}`;
    await this.avisar(destinos, 'campana_whatsapp_numero', mensaje, '/comunidad-registros?vista=flujo', { estado: inst.estado });
    this.logger.warn(mensaje);
  }

  private async avisar(destinos: string[], tipo: string, mensaje: string, link: string, metadata: Record<string, any>) {
    if (!destinos.length) return;
    const { error } = await this.db.from('notificaciones').insert(destinos.map((user_email) => ({ user_email, tipo, mensaje, link, metadata })));
    if (error) this.logger.warn(`WhatsApp de campañas: no se guardó el aviso «${tipo}»: ${error.message}`);
  }

  /* ── Webhook de Green API (instancia de campañas) ─────────────────────── */

  /** Valida el secreto de la URL. Sin secreto configurado el webhook no existe. */
  validarSecreto(secreto: string) {
    const cfg = configWhatsapp();
    if (!cfg.secreto) throw new UnauthorizedException('El webhook del WhatsApp de campañas no está habilitado en el servidor.');
    if (String(secreto || '') !== cfg.secreto) throw new UnauthorizedException('Secreto inválido.');
  }

  async entrante(body: any) {
    const cfg = configWhatsapp();
    if (deOtraInstancia(body, cfg.instancia)) return { ok: true, ignorado: 'otra instancia' };
    const e = leerWebhook(body);
    if (!e) return { ok: true, ignorado: 'no interesa' };
    const ahora = new Date();

    if (e.tipo === 'estado') {
      const { data } = await this.db.from(T_CONT).select('*').eq('whatsapp_mensaje_id', e.idMensaje).limit(1);
      const f = ((data || []) as any[])[0];
      if (!f) return { ok: true, ignorado: 'mensaje desconocido' };
      const c = this.contacto(f);
      // (2026-12-08) La ruta de su campaña decide a qué paso pasa si no tiene WhatsApp.
      const { data: campRuta } = await this.db.from(T_CAMP).select('*').eq('id', c.campana_id!).maybeSingle();
      const cambio = cambioEntrega(c, e.estado, e.descripcion, ahora, pasosDe(campRuta as any));
      if (!cambio) return { ok: true };
      await this.aplicar(c, cambio);
      return { ok: true, contacto: c.id, estado: e.estado };
    }

    // Respondió: al contacto al que se le escribió por última vez a ese número.
    const { data } = await this.db
      .from(T_CONT)
      .select('*')
      .eq('whatsapp_destino', e.telefono)
      .order('whatsapp_enviado_at', { ascending: false, nullsFirst: false })
      .limit(1);
    const f = ((data || []) as any[])[0];
    if (!f) return { ok: true, ignorado: 'no es de una campaña' };
    const c = this.contacto(f);
    // Green API reintenta si no le respondemos a tiempo: la misma respuesta recién guardada no se repite.
    const recien = c.whatsapp_respuesta_at && ahora.getTime() - new Date(c.whatsapp_respuesta_at).getTime() < 3 * 60_000;
    if (recien && String(c.whatsapp_respuesta || '') === e.texto.replace(/\s+/g, ' ').trim().slice(0, 500)) return { ok: true, ignorado: 'repetido' };
    const nuevo = await this.aplicar(c, cambioRespuesta(c, e.texto, ahora));
    if (nuevo) {
      const { data: camp } = await this.db.from(T_CAMP).select('id, nombre, creado_por, whatsapp_auto_por').eq('id', c.campana_id!).maybeSingle();
      if (camp) {
        const destinos = [...new Set([(camp as any).creado_por, (camp as any).whatsapp_auto_por].map((x) => String(x || '').trim().toLowerCase()).filter(Boolean))];
        await this.avisar(destinos, 'campana_whatsapp_respuesta', avisoRespuesta(c, camp as any, e.texto), `/comunidad-registros?vista=flujo&campana=${(camp as any).id}`, {
          campana_id: Number((camp as any).id),
          contacto_id: Number(c.id),
        });
      }
      this.logger.log(`WhatsApp de campañas: respondió el contacto ${c.id} de la campaña ${c.campana_id}`);
    }
    return { ok: true, contacto: c.id };
  }
}
