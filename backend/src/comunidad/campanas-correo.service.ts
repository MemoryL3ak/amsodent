import { Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';
import { GmailApiService } from '../correos/gmail-api.service';
import { remitenteCampanas } from '../mailings/mailings.service';
import { correTareasDeFondo, MOTIVO_SIN_FONDO, rolProceso } from '../rol-proceso';
import { MonitorService } from '../monitor/monitor.service';
import { ContactoFlujo, conCambio, pasosDe, sinTabla } from './campanas-flujo';
import { cambioRespuestaCorreo, consultasGmail, correoDeCabecera, CorreoRecibido, esRespuestaAutomatica, primeraRespuesta, respuestaCuentaDesde } from './campanas-correo';
import { buscarRecibidosImap, credImapPara } from './campanas-imap';

/* ── Respuestas por correo de las campañas (2026-12-10) ──────────────────────
   Lee el buzón de contacto@ (y el de quien envió cada mailing) con la cuenta
   de servicio de Google y marca «Respondió» a los contactos en curso que
   escribieron después de recibir el correo. La lógica está en
   campanas-correo.ts.

   Cuándo corre:
     · cada 10 minutos en el proceso de fondo (worker o todo), con las
       campañas activas;
     · al abrir una campaña (como mucho una vez cada 2 minutos por campaña,
       y sin hacer esperar la pantalla más de unos segundos);
     · con el botón «Revisar respuestas» de la campaña, que además cuenta qué
       buzones pudo leer (si contacto@ no se puede leer, ahí se ve por qué).
   Lee con la cuenta de servicio de Google (GOOGLE_SERVICE_ACCOUNT_JSON +
   GOOGLE_WORKSPACE_DOMAIN) o, si no está, lee contacto@ por IMAP con la clave
   SMTP del servidor (campanas-imap.ts; así funciona en producción desde el
   10-12-2026). Sin ninguna de las dos no lee nada y el «Respondió» se marca a mano. CAMPANAS_RESPUESTAS_AUTO=off apaga el
   barrido de fondo (el botón sigue funcionando). */

const T_CAMP = 'campanas_flujo';
const T_CONT = 'campanas_flujo_contactos';
const BARRIDO_MS = 10 * 60_000;
const ESPERA_ENTRE_REVISIONES_MS = 2 * 60_000;
const MAX_POR_CONSULTA = 200;
const REPETIR_FALLA_MS = 60 * 60_000;

export interface BuzonRevisado {
  email: string;
  ok: boolean;
  correos: number;
  error: string | null;
}

export interface ResultadoRevision {
  configurado: boolean;
  mensaje: string | null;
  campanas: number;
  en_curso: number;
  buzones: BuzonRevisado[];
  marcados: { campana_id: number; contacto_id: number; email: string; fecha: string }[];
}

/** Lo que Google responde cuando el buzón no se puede leer, en palabras corrientes. */
function motivoBuzon(email: string, e: any, modo: 'dwd' | 'imap' = 'dwd'): string {
  if (modo === 'imap') {
    if (e?.authenticationFailed || /AUTHENTICATIONFAILED|Invalid credentials|Application-specific password/i.test(`${e?.responseText || ''} ${e?.message || ''}`)) {
      return `La clave de ${email} (SMTP_PASS en el servidor) no sirve para leer el buzón por IMAP: revisa que sea una clave de aplicación vigente.`;
    }
    return `No se pudo leer ${email} por IMAP: ${String(e?.responseText || e?.message || e).slice(0, 200)}`;
  }
  const txt = `${e?.response?.data?.error_description || ''} ${e?.response?.data?.error?.message || ''} ${e?.message || e}`.trim();
  if (/unauthorized_client|not authorized|Client is unauthorized/i.test(txt)) {
    return `Google no autoriza a la plataforma a leer ${email}: en la consola de Google Workspace, la delegación de la cuenta de servicio debe incluir el permiso gmail.modify.`;
  }
  if (/invalid_grant|Invalid email or User ID|user not found|Delegation denied|failedPrecondition|Mail service not enabled/i.test(txt)) {
    return `${email} no es un buzón de Google Workspace que se pueda leer (¿es un alias o un grupo?). Las respuestas llegan a quien lo recibe en Gmail.`;
  }
  return `No se pudo leer ${email}: ${txt.slice(0, 200)}`;
}

@Injectable()
export class CampanasCorreoService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(CampanasCorreoService.name);
  private timer: NodeJS.Timeout | null = null;
  private corriendo = false;
  private ultimaPorCampana = new Map<number, number>();
  private ultimaFalla = { texto: '', en: 0 };

  constructor(
    private supabase: SupabaseService,
    private gmail: GmailApiService,
    @Optional() private monitor?: MonitorService,
  ) {}

  /* (2026-12-10) Lo que pasa en el proceso de fondo queda también en el monitor
     (monitor_logs / panel Monitoreo): sin eso solo se veía en los logs de Railway. */
  private registrar(nivel: 'info' | 'warn', mensaje: string, metadata?: Record<string, any>) {
    try {
      this.monitor?.registrar({ nivel, tipo: 'correo', mensaje: `Respuestas de campañas (${rolProceso()}): ${mensaje}`, metadata });
    } catch {
      /* el monitor nunca debe romper la revisión */
    }
  }

  private get db() {
    return this.supabase.getClient();
  }

  /** Con la cuenta de servicio de Google, o al menos con la clave IMAP de contacto@. */
  configurado(): boolean {
    return this.gmail.configuradoDWD() || !!credImapPara(remitenteCampanas());
  }

  onModuleInit() {
    if (!this.configurado()) {
      this.logger.log('Respuestas por correo de campañas: sin cuenta de servicio de Google ni clave SMTP de contacto@ para leer por IMAP, el «Respondió» se marca a mano.');
      if (correTareasDeFondo()) this.registrar('warn', `el barrido no corre: sin cuenta de servicio de Google ni clave SMTP de ${remitenteCampanas()} (SMTP_USER / SMTP_PASS) en este proceso.`);
      return;
    }
    if (!correTareasDeFondo()) {
      this.logger.log(`Respuestas por correo de campañas: el barrido no corre en este proceso (${MOTIVO_SIN_FONDO}).`);
      return;
    }
    if (String(process.env.CAMPANAS_RESPUESTAS_AUTO || '').toLowerCase() === 'off') {
      this.logger.log('Respuestas por correo de campañas: barrido DESACTIVADO (CAMPANAS_RESPUESTAS_AUTO=off).');
      return;
    }
    const via = this.gmail.configuradoDWD() ? 'cuenta de servicio de Google' : 'IMAP con la clave SMTP';
    this.logger.log(`Respuestas por correo de campañas: barrido cada 10 min (${via}).`);
    this.registrar('info', `barrido activo cada 10 min (lee ${remitenteCampanas()} con ${via}${this.gmail.configuradoDWD() && credImapPara(remitenteCampanas()) ? '; si falla, por IMAP' : ''}).`);
    this.timer = setInterval(() => void this.barrer(), BARRIDO_MS);
    this.timer.unref?.();
    setTimeout(() => void this.barrer(), 90_000).unref?.();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  private async barrer() {
    if (this.corriendo) return;
    this.corriendo = true;
    try {
      const r = await this.revisar();
      if (r.marcados.length) {
        this.logger.log(`Respuestas por correo de campañas: ${r.marcados.length} contacto(s) marcados como que respondieron.`);
        this.registrar('info', `${r.marcados.length} contacto(s) marcados como «Respondió».`, { marcados: r.marcados.slice(0, 50) });
      }
      const fallas = r.buzones.filter((b) => !b.ok).map((b) => b.error || b.email);
      for (const f of fallas) this.logger.warn(`Respuestas por correo de campañas: ${f}`);
      if (fallas.length) this.avisarFalla(fallas.join(' · '));
    } catch (e: any) {
      this.logger.warn(`Respuestas por correo de campañas: el barrido falló: ${e?.message || e}`);
      this.avisarFalla(`el barrido falló: ${String(e?.message || e).slice(0, 300)}`);
    } finally {
      this.corriendo = false;
    }
  }

  /* La misma falla, como mucho una vez por hora en el monitor. */
  private avisarFalla(texto: string) {
    const ahora = Date.now();
    if (texto === this.ultimaFalla.texto && ahora - this.ultimaFalla.en < REPETIR_FALLA_MS) return;
    this.ultimaFalla = { texto, en: ahora };
    this.registrar('warn', texto);
  }

  /**
   * Al abrir una campaña: revisa sus respuestas si no se hizo hace poco, sin
   * hacer esperar la pantalla más de `esperaMs` (lo que falte sigue de fondo).
   */
  async alAbrir(campanaId: number, esperaMs = 6_000): Promise<void> {
    if (!this.configurado()) return;
    const id = Number(campanaId);
    const ultima = this.ultimaPorCampana.get(id) || 0;
    if (Date.now() - ultima < ESPERA_ENTRE_REVISIONES_MS) return;
    this.ultimaPorCampana.set(id, Date.now());
    const trabajo = this.revisar({ campanaId: id }).catch((e) => {
      this.logger.warn(`Respuestas por correo de la campaña ${id}: ${e?.message || e}`);
    });
    await Promise.race([trabajo, new Promise((ok) => setTimeout(ok, esperaMs))]);
  }

  /** Revisa los buzones y marca a quienes respondieron (una campaña o todas las activas). */
  async revisar(opts: { campanaId?: number } = {}): Promise<ResultadoRevision> {
    const resultado: ResultadoRevision = { configurado: this.configurado(), mensaje: null, campanas: 0, en_curso: 0, buzones: [], marcados: [] };
    if (!resultado.configurado) {
      resultado.mensaje = `El servidor no puede leer ${remitenteCampanas()}: no tiene la cuenta de servicio de Google (GOOGLE_SERVICE_ACCOUNT_JSON y GOOGLE_WORKSPACE_DOMAIN) ni la clave SMTP de esa casilla (SMTP_USER / SMTP_PASS) para leerla por IMAP. Mientras tanto, marca «Respondió» a mano.`;
      return resultado;
    }

    let q = this.db.from(T_CAMP).select('*');
    q = opts.campanaId ? q.eq('id', Number(opts.campanaId)) : q.eq('estado', 'activa').order('id', { ascending: false }).limit(60);
    const { data: camps, error } = await q;
    if (error) {
      if (sinTabla(error)) return { ...resultado, mensaje: 'Faltan las tablas de campañas en la base de datos.' };
      throw error;
    }
    if (opts.campanaId && !(camps || []).length) throw new NotFoundException('Esa campaña no existe.');
    const campanas = ((camps || []) as any[]).filter((c) => c.estado !== 'cerrada');
    resultado.campanas = campanas.length;
    if (!campanas.length) {
      resultado.mensaje = opts.campanaId ? 'La campaña está cerrada: no se revisan sus respuestas.' : null;
      return resultado;
    }

    // Contactos en curso de cada campaña y cuándo les llegó el correo.
    const envioIds = [...new Set(campanas.map((c) => Number(c.envio_id)).filter((n) => n > 0))];
    const envios = new Map<number, any>();
    if (envioIds.length) {
      const { data } = await this.db.from('mailings_envios').select('id, creado_por').in('id', envioIds);
      for (const e of (data || []) as any[]) envios.set(Number(e.id), e);
    }
    const porCampana = new Map<number, { contactos: ContactoFlujo[]; enviado: Map<string, string> }>();
    for (const camp of campanas) {
      const contactos = await this.enCurso(Number(camp.id));
      if (!contactos.length) continue;
      const enviado = await this.enviados(Number(camp.envio_id));
      porCampana.set(Number(camp.id), { contactos, enviado });
      resultado.en_curso += contactos.length;
    }
    if (!porCampana.size) return resultado;

    // Buzones: contacto@ para todas; el de quien envió el mailing, para las suyas
    // (antes del 2026-12-10 el «Responder a» era quien enviaba).
    // Sin cuenta de servicio, contacto@ se lee por IMAP con la clave SMTP (el
    // buzón de quien envió solo se puede leer con la cuenta de servicio).
    const contacto = remitenteCampanas();
    const imapContacto = credImapPara(contacto);
    const modoDe = (b: string): 'dwd' | 'imap' | null => (this.gmail.puedeImpersonar(b) ? 'dwd' : b === contacto && imapContacto ? 'imap' : null);
    const buzones = new Map<string, Set<number>>();
    for (const camp of campanas) {
      if (!porCampana.has(Number(camp.id))) continue;
      const creador = String(envios.get(Number(camp.envio_id))?.creado_por || '').trim().toLowerCase();
      for (const b of [contacto, creador]) {
        if (!b || !modoDe(b)) continue;
        if (!buzones.has(b)) buzones.set(b, new Set());
        buzones.get(b)!.add(Number(camp.id));
      }
    }
    if (!modoDe(contacto)) {
      resultado.buzones.push({ email: contacto, ok: false, correos: 0, error: `${contacto} no es del dominio de Google Workspace configurado (${this.gmail.dominioWorkspace() || 'sin dominio'}) ni es la casilla SMTP del servidor.` });
    }

    const recibidos: CorreoRecibido[] = [];
    for (const [buzon, ids] of buzones) {
      const correos: string[] = [];
      let desde = Infinity;
      for (const id of ids) {
        const pc = porCampana.get(id)!;
        for (const c of pc.contactos) {
          const t = respuestaCuentaDesde(c, pc.enviado.get(c.email));
          if (t == null) continue;
          correos.push(c.email);
          if (t < desde) desde = t;
        }
      }
      if (!correos.length) continue;
      const info: BuzonRevisado = { email: buzon, ok: true, correos: 0, error: null };
      const modo = modoDe(buzon)!;
      const anotar = (lista: { id: string; from: string; asunto: string; fecha: string; snippet: string; cabeceras: Record<string, string> }[]) => {
        for (const m of lista) {
          recibidos.push({ id: m.id, de: correoDeCabecera(m.from), asunto: m.asunto, fecha: m.fecha, extracto: m.snippet, automatica: esRespuestaAutomatica(m.cabeceras, m.asunto), buzon });
        }
        info.correos += lista.length;
      };
      const porImap = async () => anotar(await buscarRecibidosImap(imapContacto!, correos, new Date(desde), MAX_POR_CONSULTA));
      try {
        if (modo === 'imap') {
          await porImap();
        } else {
          try {
            for (const consulta of consultasGmail(correos, new Date(desde))) {
              anotar(await this.gmail.buscarRecibidos({ modo: 'dwd', email: buzon }, consulta, MAX_POR_CONSULTA));
            }
          } catch (e: any) {
            // contacto@ sin delegación (o sin buzón en Workspace): se lee por IMAP con la clave SMTP.
            if (buzon !== contacto || !imapContacto) throw e;
            this.logger.warn(`Respuestas por correo de campañas: ${motivoBuzon(buzon, e, 'dwd')} Se lee por IMAP.`);
            info.correos = 0;
            await porImap();
          }
        }
      } catch (e: any) {
        info.ok = false;
        info.error = motivoBuzon(buzon, e, modo === 'dwd' && buzon === contacto && imapContacto ? 'imap' : modo);
      }
      resultado.buzones.push(info);
    }

    // Marca a quien respondió, campaña por campaña.
    const ahora = new Date().toISOString();
    for (const camp of campanas) {
      const pc = porCampana.get(Number(camp.id));
      if (!pc) continue;
      const pasos = pasosDe(camp);
      const marcadosCamp: { contacto: ContactoFlujo; fecha: string; extracto: string }[] = [];
      for (const c of pc.contactos) {
        const m = primeraRespuesta(recibidos, c.email, respuestaCuentaDesde(c, pc.enviado.get(c.email)));
        if (!m) continue;
        const cambio = cambioRespuestaCorreo(c, m, pasos);
        if (!cambio) continue;
        const nuevo = conCambio(c, cambio);
        // Solo si sigue en curso: una gestión a mano hecha mientras tanto manda.
        const { data, error: errUpd } = await this.db
          .from(T_CONT)
          .update({ ...cambio.cambios, historial: nuevo.historial, updated_at: nuevo.updated_at } as any)
          .eq('id', Number(c.id))
          .eq('estado', 'en_curso')
          .select('id');
        if (errUpd) {
          this.logger.warn(`Respuestas por correo: no se marcó el contacto ${c.id}: ${errUpd.message}`);
          continue;
        }
        if (!((data || []) as any[]).length) continue;
        resultado.marcados.push({ campana_id: Number(camp.id), contacto_id: Number(c.id), email: c.email, fecha: m.fecha });
        marcadosCamp.push({ contacto: c, fecha: m.fecha, extracto: m.extracto });
      }
      if (marcadosCamp.length) {
        await this.db.from(T_CAMP).update({ updated_at: ahora }).eq('id', Number(camp.id));
        await this.avisar(camp, marcadosCamp);
      }
    }
    return resultado;
  }

  /* Contactos en curso de la campaña, de a 1.000. */
  private async enCurso(campanaId: number): Promise<ContactoFlujo[]> {
    const salida: ContactoFlujo[] = [];
    for (let desde = 0; desde < 20000; desde += 1000) {
      const { data, error } = await this.db
        .from(T_CONT)
        .select('id, campana_id, email, nombre, paso, estado, historial')
        .eq('campana_id', campanaId)
        .eq('estado', 'en_curso')
        .order('id', { ascending: true })
        .range(desde, desde + 999);
      if (error) throw error;
      for (const f of (data || []) as any[]) {
        salida.push({ ...f, id: Number(f.id), campana_id: Number(f.campana_id), email: String(f.email || '').trim().toLowerCase(), historial: Array.isArray(f.historial) ? f.historial : [] } as ContactoFlujo);
      }
      if (!data || data.length < 1000) break;
    }
    return salida;
  }

  /* Cuándo le llegó el correo del mailing a cada destinatario. */
  private async enviados(envioId: number): Promise<Map<string, string>> {
    const mapa = new Map<string, string>();
    if (!envioId) return mapa;
    for (let desde = 0; desde < 20000; desde += 1000) {
      const { data, error } = await this.db
        .from('mailings_destinatarios')
        .select('email, enviado_at')
        .eq('envio_id', envioId)
        .order('id', { ascending: true })
        .range(desde, desde + 999);
      if (error) break;
      for (const d of (data || []) as any[]) if (d.enviado_at) mapa.set(String(d.email || '').trim().toLowerCase(), String(d.enviado_at));
      if (!data || data.length < 1000) break;
    }
    return mapa;
  }

  /* Aviso en la campana a quien creó la campaña (uno por revisión, no uno por contacto). */
  private async avisar(camp: any, marcados: { contacto: ContactoFlujo; fecha: string; extracto: string }[]) {
    const destino = String(camp.creado_por || '').trim().toLowerCase();
    if (!destino) return;
    const primero = marcados[0].contacto;
    const quien = primero.nombre ? `${primero.nombre} (${primero.email})` : primero.email;
    const mensaje =
      marcados.length === 1
        ? `${quien} respondió el correo de la campaña «${camp.nombre}».`
        : `${marcados.length} contactos respondieron el correo de la campaña «${camp.nombre}» (entre ellos ${quien}).`;
    const { error } = await this.db.from('notificaciones').insert([
      {
        user_email: destino,
        tipo: 'campana_correo_respuesta',
        mensaje,
        link: `/comunidad-registros?vista=flujo&campana=${Number(camp.id)}`,
        metadata: { campana_id: Number(camp.id), contactos: marcados.map((m) => Number(m.contacto.id)).slice(0, 50) },
      },
    ]);
    if (error) this.logger.warn(`Respuestas por correo: no se guardó el aviso: ${error.message}`);
  }
}
