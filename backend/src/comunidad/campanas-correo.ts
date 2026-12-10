import { Cambio, ContactoFlujo, EntradaHistorial, Paso } from './campanas-flujo';

/* ── Respuestas por correo de las campañas (2026-12-10) ──────────────────────
   Pedido de Ariel: «Los correos llegan desde contacto pero cuando le doy a
   responder me aparece mi propio email. Y después, al ver el estado, no se ve
   como respondido en la campaña.»

   · El mailing de Comunidad sale desde contacto@ (remitenteCampanas) y ahora
     también responde a contacto@ (antes el «Responder a» era quien enviaba).
   · La plataforma lee ese buzón con la cuenta de servicio de Google (DWD, la
     misma de Mi Correo) y marca «Respondió» al contacto en curso que escribió
     DESPUÉS de que le llegó el correo (o de que lo reabrieron). También mira
     el buzón de quien envió el mailing: ahí cayeron las respuestas de los
     envíos anteriores a este cambio.
   · No cuentan las respuestas automáticas (fuera de oficina, acuse de
     vacaciones): esas no son una respuesta de la persona.

   Aquí está la lógica sin Gmail ni base de datos, para poder probarla. El
   servicio está en campanas-correo.service.ts. */

/** Un correo recibido en el buzón, ya leído de Gmail. */
export interface CorreoRecibido {
  id: string;
  /** Correo del remitente (sin nombre), en minúsculas. */
  de: string;
  asunto: string;
  /** Cuándo llegó (ISO). */
  fecha: string;
  extracto: string;
  /** Respuesta automática (fuera de oficina, vacaciones…): no cuenta. */
  automatica: boolean;
  /** Buzón donde estaba. */
  buzon: string;
}

/** El correo de una cabecera From («Nombre <correo>» o el correo solo), en minúsculas. */
export function correoDeCabecera(valor: any): string {
  const s = String(valor ?? '').trim();
  const m = s.match(/<([^<>\s]+@[^<>\s]+)>/);
  const crudo = (m ? m[1] : s).replace(/^["']|["']$/g, '').trim().toLowerCase();
  return /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(crudo) ? crudo : '';
}

const ASUNTO_AUTOMATICO = /^\s*(respuesta autom[aá]tica|auto(matic)?[ -]?reply|autoreply|out of (the )?office|fuera de (la )?oficina|ausente|ausencia|vacaciones|on vacation|automatische antwort|r[ée]ponse automatique)\b/i;

/**
 * ¿Es una respuesta automática? Se reconoce por las cabeceras que ponen los
 * servidores (Auto-Submitted, X-Autoreply, Precedence) o por el asunto.
 */
export function esRespuestaAutomatica(cabeceras: Record<string, any>, asunto: any): boolean {
  const h = (k: string) => String(cabeceras?.[k.toLowerCase()] ?? '').trim().toLowerCase();
  const auto = h('auto-submitted');
  if (auto && auto !== 'no') return true;
  if (h('x-autoreply') || h('x-autorespond') || h('x-autoresponse')) return true;
  if (/^(auto_reply|auto-reply|bulk|junk)$/.test(h('precedence'))) return true;
  return ASUNTO_AUTOMATICO.test(String(asunto ?? '').replace(/^\s*(re|rv|fw|fwd)\s*:\s*/i, ''));
}

/**
 * Desde cuándo cuenta una respuesta de este contacto: desde que le llegó el
 * correo y, si lo reabrieron, desde la última vez que lo reabrieron (lo que
 * respondió antes ya se gestionó).
 */
export function respuestaCuentaDesde(c: Pick<ContactoFlujo, 'historial'>, enviadoAt: string | null | undefined): number | null {
  const envio = enviadoAt ? new Date(enviadoAt).getTime() : NaN;
  if (!Number.isFinite(envio)) return null;
  let desde = envio;
  for (const h of Array.isArray(c.historial) ? c.historial : []) {
    if (h?.accion !== 'reabrir') continue;
    const t = new Date(h.fecha).getTime();
    if (Number.isFinite(t) && t > desde) desde = t;
  }
  return desde;
}

/** La primera respuesta válida del contacto desde `desde` (la más antigua), o null. */
export function primeraRespuesta(correos: CorreoRecibido[], email: string, desde: number | null): CorreoRecibido | null {
  if (desde == null) return null;
  const quien = String(email || '').trim().toLowerCase();
  let mejor: CorreoRecibido | null = null;
  for (const m of correos) {
    if (m.automatica || m.de !== quien) continue;
    const t = new Date(m.fecha).getTime();
    if (!Number.isFinite(t) || t <= desde) continue;
    if (!mejor || t < new Date(mejor.fecha).getTime()) mejor = m;
  }
  return mejor;
}

const EXTRACTO_MAX = 140;

/** El contacto en curso respondió el correo: sale del flujo como respondido. */
export function cambioRespuestaCorreo(c: ContactoFlujo, m: CorreoRecibido, pasos: Paso[]): Cambio | null {
  if (c.estado !== 'en_curso') return null;
  const corto = String(m.extracto || '').replace(/\s+/g, ' ').trim();
  const cita = corto.length > EXTRACTO_MAX ? `${corto.slice(0, EXTRACTO_MAX - 1)}…` : corto;
  // La respuesta es al correo: cuenta en el paso Mailing si la campaña lo tiene.
  const en: Paso = pasos.includes('mailing') ? 'mailing' : c.paso;
  const ahora = new Date().toISOString();
  const entrada: EntradaHistorial = {
    fecha: ahora,
    usuario: null,
    accion: 'respuesta_correo',
    detalle: `Respondió el correo${cita ? `: «${cita}»` : ''} (llegó a ${m.buzon} el ${fechaCorta(m.fecha)}).`,
  };
  return { cambios: { estado: 'respondio', resultado: null, respondio_at: m.fecha, respondio_en: en }, entrada };
}

function fechaCorta(iso: string): string {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return iso;
  return d.toLocaleString('es-CL', { timeZone: 'America/Santiago', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/**
 * Búsquedas de Gmail para traer lo que escribieron estos correos desde una
 * fecha: de a `porConsulta` remitentes para no pasar el largo que acepta Gmail.
 */
export function consultasGmail(correos: string[], desde: Date, porConsulta = 25): string[] {
  const unicos = [...new Set(correos.map((e) => String(e || '').trim().toLowerCase()).filter((e) => /^[^\s@()"]+@[^\s@()"]+\.[^\s@()"]+$/.test(e)))];
  // Gmail entiende `after:` en segundos desde 1970; un día antes por las dudas de zona horaria (el filtro fino es por fecha exacta).
  const despues = Math.max(0, Math.floor(desde.getTime() / 1000) - 86_400);
  const salida: string[] = [];
  for (let i = 0; i < unicos.length; i += porConsulta) {
    const grupo = unicos.slice(i, i + porConsulta);
    salida.push(`from:(${grupo.join(' OR ')}) after:${despues} -in:sent -in:drafts`);
  }
  return salida;
}
