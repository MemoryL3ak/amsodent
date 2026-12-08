import { Cambio, ContactoFlujo, EntradaHistorial, Paso, PASOS_OMISION, ReglasCampana, mensajeWhatsapp, nombrePaso, siguienteDe, telefonoWhatsapp } from './campanas-flujo';

/* ── Flujo de campaña: envío AUTOMÁTICO del WhatsApp (2026-12-03) ────────────
   Ariel eligió que el paso WhatsApp lo envíe la plataforma con un número
   APARTE (no el del Chat Grupal), conectado por Green API, y que la respuesta
   marque «Respondió» sola.

   Green API conecta un teléfono común como WhatsApp Web: escribir a muchas
   personas que no tienen guardado el número puede hacer que WhatsApp lo
   bloquee. Por eso el ritmo sigue la guía oficial de Green API («How to make
   mailings without the risk of blocking»): no más de 1 mensaje por minuto,
   no más de 8 horas al día, no más de 200 personas al día y no más de 3 días
   seguidos. Lo que sigue es configurable, con valores por omisión prudentes:
     WHATSAPP_CAMPANAS_INSTANCE / _TOKEN  instancia de Green API (plan Business:
                                          el gratis solo deja escribir a 3 chats)
     WHATSAPP_CAMPANAS_URL                https://api.green-api.com
     WHATSAPP_CAMPANAS_WEBHOOK_SECRET     secreto de la URL del webhook
                                          (si falta, WHATSAPP_WEBHOOK_SECRET)
     WHATSAPP_CAMPANAS_TOPE_DIARIO        60   (máx. 200)
     WHATSAPP_CAMPANAS_HORARIO            10-18 (hora de Chile; máx. 8 horas)
     WHATSAPP_CAMPANAS_DIAS               1-5  (lunes a viernes; 0 = domingo)
     WHATSAPP_CAMPANAS_PAUSA_SEG          75-120 (al azar entre ambos; mín. 60)
     WHATSAPP_CAMPANAS_DIAS_SEGUIDOS      3

   Aquí está la lógica sin red ni base de datos, para poder probarla. */

export const MIGRACION_WHATSAPP =
  'Falta aplicar la migración 20261203_campanas_flujo_whatsapp.sql en Supabase: sin ella el WhatsApp del flujo se escribe a mano.';

export const NO_CONFIGURADO =
  'El envío automático de WhatsApp no está configurado: faltan WHATSAPP_CAMPANAS_INSTANCE y WHATSAPP_CAMPANAS_TOKEN (la instancia de Green API del número de campañas). Mientras tanto se escribe a mano con el botón «WhatsApp».';

export const TOPE_MAXIMO = 200;
export const PAUSA_MINIMA_SEG = 60;
export const RESPUESTA_MAX = 500;
export const INTENTOS_MAX = 3;
const HORAS_MAX = 8;

export interface ConfigWhatsapp {
  configurado: boolean;
  instancia: string;
  token: string;
  url: string;
  secreto: string;
  topeDiario: number;
  horaDesde: number;
  horaHasta: number;
  /** Días de la semana en que se envía: 0 = domingo … 6 = sábado. */
  dias: number[];
  pausaMinSeg: number;
  pausaMaxSeg: number;
  diasSeguidos: number;
}

const entero = (v: any, omision: number, min: number, max: number) => {
  const n = Number(String(v ?? '').trim());
  if (!String(v ?? '').trim() || !Number.isFinite(n)) return omision;
  return Math.min(max, Math.max(min, Math.round(n)));
};

/** «a-b» → [a, b] (enteros); null si no se entiende. */
function rango(v: any): [number, number] | null {
  const m = /^\s*(\d{1,3})\s*-\s*(\d{1,3})\s*$/.exec(String(v ?? ''));
  return m ? [Number(m[1]), Number(m[2])] : null;
}

/** «1-5», «1,2,3,4,5,6» o «1-6» → días de la semana (0-6). */
function diasDeSemana(v: any): number[] | null {
  const t = String(v ?? '').trim();
  if (!t) return null;
  const r = rango(t);
  if (r) {
    const [a, b] = r;
    if (a > 6 || b > 6 || a > b) return null;
    return Array.from({ length: b - a + 1 }, (_, i) => a + i);
  }
  const lista = t.split(/[,;\s]+/).filter(Boolean).map(Number);
  if (!lista.length || lista.some((n) => !Number.isInteger(n) || n < 0 || n > 6)) return null;
  return [...new Set(lista)].sort((x, y) => x - y);
}

/** La configuración del envío automático leída de las variables de entorno (con topes de seguridad). */
export function configWhatsapp(env: Record<string, string | undefined> = process.env): ConfigWhatsapp {
  const instancia = String(env.WHATSAPP_CAMPANAS_INSTANCE || '').trim();
  const token = String(env.WHATSAPP_CAMPANAS_TOKEN || '').trim();
  let [horaDesde, horaHasta] = rango(env.WHATSAPP_CAMPANAS_HORARIO) || [10, 18];
  if (horaDesde > 23 || horaHasta > 24 || horaHasta <= horaDesde) [horaDesde, horaHasta] = [10, 18];
  // Nunca más de 8 horas al día (guía de Green API).
  if (horaHasta - horaDesde > HORAS_MAX) horaHasta = horaDesde + HORAS_MAX;
  let [pausaMinSeg, pausaMaxSeg] = rango(env.WHATSAPP_CAMPANAS_PAUSA_SEG) || [75, 120];
  pausaMinSeg = Math.max(PAUSA_MINIMA_SEG, pausaMinSeg);
  pausaMaxSeg = Math.max(pausaMinSeg, pausaMaxSeg);
  return {
    configurado: !!(instancia && token),
    instancia,
    token,
    url: String(env.WHATSAPP_CAMPANAS_URL || 'https://api.green-api.com').trim().replace(/\/+$/, ''),
    secreto: String(env.WHATSAPP_CAMPANAS_WEBHOOK_SECRET || env.WHATSAPP_WEBHOOK_SECRET || '').trim(),
    topeDiario: entero(env.WHATSAPP_CAMPANAS_TOPE_DIARIO, 60, 1, TOPE_MAXIMO),
    horaDesde,
    horaHasta,
    dias: diasDeSemana(env.WHATSAPP_CAMPANAS_DIAS) || [1, 2, 3, 4, 5],
    pausaMinSeg,
    pausaMaxSeg,
    diasSeguidos: entero(env.WHATSAPP_CAMPANAS_DIAS_SEGUIDOS, 3, 1, 7),
  };
}

const NOMBRES_DIA = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

/** «lunes a viernes, de 10:00 a 18:00» */
export function textoHorario(cfg: Pick<ConfigWhatsapp, 'dias' | 'horaDesde' | 'horaHasta'>): string {
  const d = cfg.dias;
  const seguidos = d.length > 1 && d.every((x, i) => i === 0 || x === d[i - 1] + 1);
  const dias = d.length === 7 ? 'todos los días' : seguidos ? `${NOMBRES_DIA[d[0]]} a ${NOMBRES_DIA[d[d.length - 1]]}` : d.map((x) => NOMBRES_DIA[x]).join(', ');
  const h = (n: number) => `${String(n).padStart(2, '0')}:00`;
  return `${dias}, de ${h(cfg.horaDesde)} a ${h(cfg.horaHasta)}`;
}

/* ── Hora de Chile ───────────────────────────────────────────────────────── */

export interface PartesChile {
  /** AAAA-MM-DD en Chile. */
  fecha: string;
  /** Hora con decimales (14.5 = 14:30). */
  hora: number;
  /** 0 = domingo … 6 = sábado. */
  dia: number;
}

export function partesChile(d: Date): PartesChile {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short' });
  const p: Record<string, string> = {};
  for (const x of f.formatToParts(d)) p[x.type] = x.value;
  const dias: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return { fecha: `${p.year}-${p.month}-${p.day}`, hora: Number(p.hour) + Number(p.minute) / 60, dia: dias[p.weekday] ?? 0 };
}

/** El día anterior de una fecha AAAA-MM-DD. */
export function diaAnterior(fecha: string, n = 1): string {
  const [a, m, d] = fecha.split('-').map(Number);
  const x = new Date(Date.UTC(a, m - 1, d - n));
  return x.toISOString().slice(0, 10);
}

/* ── ¿Puede salir un mensaje ahora? ──────────────────────────────────────── */

export interface SituacionEnvio {
  ahora: Date;
  /** Cuántos salieron hoy (día de Chile). */
  enviadosHoy: number;
  /** Cuándo salió el último (cualquier día). */
  ultimoEnvio: Date | null;
  /** Pausa elegida tras el último envío, en segundos. */
  pausaSeg: number;
  /** Días de Chile (AAAA-MM-DD) en que salió algo, de los últimos días. */
  diasConEnvio: Iterable<string>;
}

export interface Decision {
  puede: boolean;
  /** Por qué no (para la pantalla). */
  motivo: string | null;
  /** Desde cuándo podría (si se sabe). */
  desde: Date | null;
}

/**
 * Si este momento admite un envío: dentro del horario y de los días, bajo el
 * tope diario, sin pasar de los días seguidos permitidos y con la pausa desde
 * el último mensaje ya cumplida.
 */
export function decidirEnvio(s: SituacionEnvio, cfg: ConfigWhatsapp): Decision {
  const hoy = partesChile(s.ahora);
  if (!cfg.dias.includes(hoy.dia)) return { puede: false, motivo: `Hoy no se envía: solo ${textoHorario(cfg)}.`, desde: null };
  if (hoy.hora < cfg.horaDesde || hoy.hora >= cfg.horaHasta) return { puede: false, motivo: `Fuera del horario de envío (${textoHorario(cfg)}).`, desde: null };
  if (s.enviadosHoy >= cfg.topeDiario) return { puede: false, motivo: `Ya salieron los ${cfg.topeDiario} WhatsApp de hoy (tope diario): sigue el próximo día de envío.`, desde: null };
  const con = new Set(s.diasConEnvio);
  if (!con.has(hoy.fecha)) {
    // Hoy todavía no sale nada: ¿los N días anteriores tuvieron envíos?
    let seguidos = 0;
    for (let i = 1; i <= cfg.diasSeguidos; i++) if (con.has(diaAnterior(hoy.fecha, i))) seguidos++;
    if (seguidos >= cfg.diasSeguidos) return { puede: false, motivo: `Ya se envió ${cfg.diasSeguidos} días seguidos: hoy descansa el número para que WhatsApp no lo bloquee.`, desde: null };
  }
  if (s.ultimoEnvio) {
    const listo = new Date(s.ultimoEnvio.getTime() + s.pausaSeg * 1000);
    if (listo.getTime() > s.ahora.getTime()) return { puede: false, motivo: 'Esperando la pausa entre mensajes.', desde: listo };
  }
  return { puede: true, motivo: null, desde: null };
}

/** Pausa al azar entre un mensaje y el siguiente, en segundos. */
export function pausaAlAzar(cfg: Pick<ConfigWhatsapp, 'pausaMinSeg' | 'pausaMaxSeg'>, azar: () => number = Math.random): number {
  return Math.round(cfg.pausaMinSeg + (cfg.pausaMaxSeg - cfg.pausaMinSeg) * Math.min(1, Math.max(0, azar())));
}

/* ── Quién entra a la cola ───────────────────────────────────────────────── */

/** Por qué un contacto NO puede ir a la cola del envío automático; null = puede. */
export function motivoNoEncolable(c: ContactoFlujo, campana: ReglasCampana, ctx: { deBaja?: boolean } = {}): string | null {
  if (campana.estado === 'cerrada') return 'La campaña está cerrada.';
  if (!String(campana.mensaje_whatsapp || '').trim()) return 'La campaña no tiene mensaje de WhatsApp: escríbelo en «Editar».';
  if (c.estado !== 'en_curso') return c.estado === 'respondio' ? 'Ya respondió.' : 'Está cerrado.';
  if (c.paso !== 'whatsapp') return `Está en el paso ${nombrePaso(c.paso)}, no en WhatsApp.`;
  if (ctx.deBaja) return 'Se dio de baja de los correos de Amsodent.';
  if (c.whatsapp_enviado_at) return 'Ya se le escribió por WhatsApp.';
  if (c.whatsapp_estado === 'en_cola' || c.whatsapp_estado === 'enviando') return 'Ya está en la cola.';
  if (!telefonoWhatsapp(c.telefono)) return 'No tiene un teléfono utilizable.';
  return null;
}

/** Cuántos días tarda en salir una cola de `n` mensajes al ritmo configurado. */
export function diasParaCola(n: number, cfg: Pick<ConfigWhatsapp, 'topeDiario' | 'horaDesde' | 'horaHasta' | 'pausaMinSeg' | 'pausaMaxSeg'>): number {
  if (n <= 0) return 0;
  const porHorario = Math.floor(((cfg.horaHasta - cfg.horaDesde) * 3600) / ((cfg.pausaMinSeg + cfg.pausaMaxSeg) / 2));
  const porDia = Math.max(1, Math.min(cfg.topeDiario, porHorario));
  return Math.ceil(n / porDia);
}

/* ── Cambios en el contacto ──────────────────────────────────────────────── */

const entradaSistema = (iso: string, accion: string, detalle: string): EntradaHistorial => ({ fecha: iso, usuario: null, accion, detalle });

export function cambioEncolado(c: ContactoFlujo, usuario: string | null, ahora: Date): Cambio {
  const iso = ahora.toISOString();
  return {
    cambios: { whatsapp_estado: 'en_cola', whatsapp_cola_at: iso, whatsapp_intentos: 0, whatsapp_error: null },
    entrada: { fecha: iso, usuario, accion: 'whatsapp_cola', detalle: usuario ? 'Quedó en la cola del envío automático de WhatsApp.' : 'Entró a la cola del envío automático de WhatsApp.' },
  };
}

export function cambioEnviado(c: ContactoFlujo, d: { numero: string; idMensaje: string | null; ahora: Date }): Cambio {
  const iso = d.ahora.toISOString();
  return {
    cambios: { whatsapp_enviado_at: iso, whatsapp_enviado_por: null, whatsapp_estado: 'enviado', whatsapp_mensaje_id: d.idMensaje, whatsapp_destino: d.numero, whatsapp_error: null, whatsapp_cola_at: null },
    entrada: entradaSistema(iso, 'whatsapp_auto', `Se le envió el WhatsApp automáticamente al +${d.numero}.`),
  };
}

/** El número no tiene WhatsApp: no se le puede escribir, así que pasa al paso
    siguiente de la ruta (2026-12-08; la de siempre: Llamada). Si WhatsApp era
    el último paso, queda cerrado «sin teléfono». */
export function cambioSinWhatsapp(c: ContactoFlujo, numero: string, ahora: Date, pasos: Paso[] = PASOS_OMISION): Cambio {
  const iso = ahora.toISOString();
  const sig = siguienteDe('whatsapp', pasos);
  const error = { whatsapp_estado: 'error' as const, whatsapp_error: `El +${numero} no tiene WhatsApp.`, whatsapp_cola_at: null };
  if (!sig) {
    return { cambios: { ...error, estado: 'cerrado', resultado: 'sin_telefono' }, entrada: entradaSistema(iso, 'whatsapp_sin_cuenta', `El +${numero} no tiene WhatsApp y era el último paso: queda cerrado.`) };
  }
  return {
    cambios: { ...error, paso: sig, paso_desde: iso },
    entrada: entradaSistema(iso, 'whatsapp_sin_cuenta', `El +${numero} no tiene WhatsApp: pasa a ${nombrePaso(sig)}.`),
  };
}

/** Un fallo al enviar: se reintenta más tarde o queda con error (a mano). */
export function cambioFallo(c: ContactoFlujo, fallo: FalloEnvio, ahora: Date): Cambio | null {
  const iso = ahora.toISOString();
  const intentos = Number(c.whatsapp_intentos || 0) + (fallo.cuentaIntento ? 1 : 0);
  if (fallo.reintentar && intentos < INTENTOS_MAX) {
    const luego = new Date(ahora.getTime() + fallo.reintentoMin * 60_000).toISOString();
    return { cambios: { whatsapp_estado: 'en_cola', whatsapp_cola_at: luego, whatsapp_intentos: intentos, whatsapp_error: fallo.mensaje }, entrada: entradaSistema(iso, 'whatsapp_error', `No salió el WhatsApp (${fallo.mensaje}): se reintenta.`) };
  }
  return { cambios: { whatsapp_estado: 'error', whatsapp_cola_at: null, whatsapp_intentos: intentos, whatsapp_error: fallo.mensaje }, entrada: entradaSistema(iso, 'whatsapp_error', `No salió el WhatsApp: ${fallo.mensaje} Escríbele con el botón «WhatsApp».`) };
}

/**
 * Sale de la cola sin enviarse:
 *   · 'sistema' → ya no corresponde (respondió, cambió de paso, se cerró…);
 *   · 'quitado' → alguien lo sacó a mano: el envío automático no lo vuelve a encolar;
 *   · 'pausa'   → se pausó el envío automático de la campaña (al reanudarlo, vuelve).
 */
export function cambioFueraDeCola(c: ContactoFlujo, motivo: string | null, ahora: Date, usuario: string | null = null, como: 'sistema' | 'quitado' | 'pausa' = 'sistema'): Cambio {
  const iso = ahora.toISOString();
  const detalle =
    como === 'quitado'
      ? 'Se quitó de la cola del envío automático de WhatsApp: no se le enviará solo.'
      : como === 'pausa'
        ? 'Se pausó el envío automático de WhatsApp de la campaña: sale de la cola.'
        : `Salió de la cola del WhatsApp automático sin enviarse: ${motivo || 'ya no corresponde.'}`;
  return {
    cambios: { whatsapp_estado: null, whatsapp_cola_at: null, whatsapp_error: null },
    entrada: { fecha: iso, usuario, accion: como === 'quitado' ? 'whatsapp_quitado' : 'whatsapp_cola', detalle },
  };
}

/**
 * Lo que además impide que el envío AUTOMÁTICO encole a alguien (a mano, marcándolo, sí se puede):
 * ya falló antes (no se reintenta en bucle) o alguien lo sacó de la cola a propósito.
 */
export function motivoNoAutomatico(c: Pick<ContactoFlujo, 'whatsapp_estado' | 'whatsapp_error' | 'historial'>): string | null {
  if (c.whatsapp_estado === 'error') {
    const error = String(c.whatsapp_error || '').replace(/[.\s]+$/, '');
    return `No salió antes${error ? ` (${error})` : ''}: márcalo y envíalo a mano si corresponde.`;
  }
  if ((c.historial || []).some((h) => h?.accion === 'whatsapp_quitado')) return 'Lo sacaron de la cola a mano.';
  return null;
}

export const ERROR_CORTADO = 'Se cortó el envío y no se sabe si el WhatsApp salió: revisa el chat antes de escribirle de nuevo.';

/** Quedó «enviando» demasiado rato (se reinició el servidor a mitad de camino): no se reintenta para no escribirle dos veces. */
export function cambioAtascado(c: ContactoFlujo, ahora: Date): Cambio {
  const iso = ahora.toISOString();
  return {
    cambios: { whatsapp_estado: 'error', whatsapp_cola_at: null, whatsapp_error: ERROR_CORTADO },
    entrada: entradaSistema(iso, 'whatsapp_error', ERROR_CORTADO),
  };
}

/**
 * El estado de entrega que avisa Green API de un mensaje ya enviado. Solo
 * interesan: «noAccount» (el número no tiene WhatsApp → pasa a Llamada),
 * «failed» (no se entregó → queda con error para escribirle a mano) y «read»
 * (lo leyó: se anota una vez, le sirve a quien llama). El resto, null.
 */
export function cambioEntrega(c: ContactoFlujo, estado: string, descripcion: string | null, ahora: Date, pasos: Paso[] = PASOS_OMISION): Cambio | null {
  const iso = ahora.toISOString();
  const numero = c.whatsapp_destino || telefonoWhatsapp(c.telefono) || '';
  if (estado === 'noAccount') {
    if (c.estado === 'en_curso' && c.paso === 'whatsapp') return cambioSinWhatsapp(c, numero, ahora, pasos);
    return { cambios: { whatsapp_estado: 'error', whatsapp_error: `El +${numero} no tiene WhatsApp.` }, entrada: entradaSistema(iso, 'whatsapp_sin_cuenta', `El +${numero} no tiene WhatsApp.`) };
  }
  if (estado === 'failed') {
    const motivo = `WhatsApp no entregó el mensaje${descripcion ? ` (${String(descripcion).slice(0, 120)})` : ''}.`;
    return { cambios: { whatsapp_estado: 'error', whatsapp_error: motivo }, entrada: entradaSistema(iso, 'whatsapp_error', `${motivo} Escríbele con el botón «WhatsApp».`) };
  }
  if (estado === 'read') {
    if ((c.historial || []).some((h) => h?.accion === 'whatsapp_leido')) return null;
    return { cambios: {}, entrada: entradaSistema(iso, 'whatsapp_leido', 'Leyó el WhatsApp.') };
  }
  return null;
}

/** Contestó «BAJA» (o «stop»): no se le sigue escribiendo. */
export function esPedidoDeBaja(texto: any): boolean {
  return /^\s*(baja|stop|detener|desuscribir(me)?|no\s+(me\s+)?escriban\s+m[aá]s)\s*[.!¡]*\s*$/i.test(String(texto ?? ''));
}

/** La persona contestó el WhatsApp. */
export function cambioRespuesta(c: ContactoFlujo, texto: string, ahora: Date): Cambio {
  const iso = ahora.toISOString();
  const corto = String(texto || '').replace(/\s+/g, ' ').trim().slice(0, RESPUESTA_MAX);
  const cita = corto.length > 140 ? `${corto.slice(0, 139)}…` : corto;
  const base = { whatsapp_respuesta: corto || null, whatsapp_respuesta_at: iso };
  if (esPedidoDeBaja(corto)) {
    const yaCerrado = c.estado === 'cerrado' && c.resultado === 'baja_whatsapp';
    return {
      cambios: { ...base, ...(yaCerrado ? {} : { estado: 'cerrado' as const, resultado: 'baja_whatsapp' }) },
      entrada: entradaSistema(iso, 'respuesta_whatsapp', `Respondió «${cita}» por WhatsApp: no se le sigue escribiendo.`),
    };
  }
  if (c.estado === 'en_curso') {
    return {
      cambios: { ...base, estado: 'respondio', resultado: null, respondio_at: iso, respondio_en: 'whatsapp' },
      entrada: entradaSistema(iso, 'respuesta_whatsapp', `Respondió por WhatsApp: «${cita}»`),
    };
  }
  return { cambios: base, entrada: entradaSistema(iso, 'respuesta_whatsapp', `Volvió a escribir por WhatsApp: «${cita}»`) };
}

/* ── Green API ───────────────────────────────────────────────────────────── */

export interface FalloEnvio {
  /** Volver a intentar este mismo contacto más tarde. */
  reintentar: boolean;
  reintentoMin: number;
  /** El intento cuenta para el tope de reintentos del contacto. */
  cuentaIntento: boolean;
  /** Minutos sin enviar NADA (problema de la instancia, no del contacto). 0 = ninguno. */
  pausaGeneralMin: number;
  mensaje: string;
}

/** Qué hacer ante una respuesta fallida de Green API (estado HTTP y cuerpo). */
export function clasificarFallo(status: number, cuerpo: any): FalloEnvio {
  const texto = typeof cuerpo === 'string' ? cuerpo : JSON.stringify(cuerpo ?? '');
  if (status === 466 || /QUOTE_EXCEEDED|CORRESPONDENTS_QUOTE|quotaExceeded|Monthly quota/i.test(texto)) {
    return { reintentar: true, reintentoMin: 60, cuentaIntento: false, pausaGeneralMin: 6 * 60, mensaje: 'Green API llegó al límite del plan (el plan gratis solo deja escribir a 3 chats): hay que pasar la instancia al plan Business.' };
  }
  if (status === 401 || status === 403) {
    return { reintentar: true, reintentoMin: 30, cuentaIntento: false, pausaGeneralMin: 30, mensaje: 'Green API rechazó la instancia o el token del número de campañas.' };
  }
  if (status === 429) return { reintentar: true, reintentoMin: 10, cuentaIntento: false, pausaGeneralMin: 10, mensaje: 'Green API pidió bajar el ritmo.' };
  if (status === 0 || status >= 500) return { reintentar: true, reintentoMin: 10, cuentaIntento: true, pausaGeneralMin: 5, mensaje: status ? `Green API no respondió bien (${status}).` : 'No hubo conexión con Green API.' };
  const detalle = texto.replace(/\s+/g, ' ').slice(0, 160);
  return { reintentar: false, reintentoMin: 0, cuentaIntento: true, pausaGeneralMin: 0, mensaje: `Green API rechazó el mensaje (${status})${detalle ? `: ${detalle}` : ''}.` };
}

/** «56912345678@c.us» → «56912345678»; null si no es un chat privado. */
export function telefonoDeChat(chatId: any): string | null {
  const m = /^(\d{8,15})@c\.us$/.exec(String(chatId ?? '').trim());
  return m ? m[1] : null;
}

const TIPOS_SIN_TEXTO: Record<string, string> = {
  imageMessage: '[imagen]',
  videoMessage: '[video]',
  audioMessage: '[audio]',
  documentMessage: '[documento]',
  stickerMessage: '[sticker]',
  locationMessage: '[ubicación]',
  contactMessage: '[contacto]',
  reactionMessage: '[reacción]',
};

export type Entrante =
  | { tipo: 'mensaje'; telefono: string; texto: string; idMensaje: string | null }
  | { tipo: 'estado'; idMensaje: string; estado: string; descripcion: string | null };

/**
 * Lo que trae un webhook de Green API, o null si no interesa al flujo:
 *   · incomingMessageReceived de un chat PRIVADO → la persona escribió.
 *   · outgoingMessageStatus → estado de entrega de un mensaje enviado.
 * Los grupos, lo que se envía desde el propio número y el resto se ignoran.
 */
export function leerWebhook(p: any): Entrante | null {
  const tipo = String(p?.typeWebhook || '');
  if (tipo === 'incomingMessageReceived') {
    // Los grupos (…@g.us) no son respuestas a la campaña aunque el remitente sea una persona.
    const chat = String(p?.senderData?.chatId || '').trim();
    if (!/@(c\.us|lid)$/.test(chat)) return null;
    const telefono = telefonoDeChat(chat) || telefonoDeChat(p?.senderData?.sender);
    if (!telefono) return null;
    const md = p?.messageData || {};
    const t = String(md.typeMessage || '');
    let texto = '';
    if (t === 'textMessage') texto = String(md.textMessageData?.textMessage || '');
    else if (t === 'extendedTextMessage' || t === 'quotedMessage') texto = String(md.extendedTextMessageData?.text || '');
    else texto = String(md.fileMessageData?.caption || '').trim() ? `${TIPOS_SIN_TEXTO[t] || '[archivo]'} ${md.fileMessageData.caption}` : TIPOS_SIN_TEXTO[t] || (t ? `[${t}]` : '');
    return { tipo: 'mensaje', telefono, texto: texto.trim(), idMensaje: p?.idMessage ? String(p.idMessage) : null };
  }
  if (tipo === 'outgoingMessageStatus') {
    const id = String(p?.idMessage || '').trim();
    if (!id) return null;
    return { tipo: 'estado', idMensaje: id, estado: String(p?.status || ''), descripcion: p?.description ? String(p.description) : null };
  }
  return null;
}

/** El webhook es de OTRA instancia de Green API (por ejemplo, la del Chat Grupal mal apuntada): no se toca nada. */
export function deOtraInstancia(p: any, instancia: string): boolean {
  const id = String(p?.instanceData?.idInstance ?? '').trim();
  return !!id && !!instancia && id !== String(instancia).trim();
}

/** Qué significa el estado de la instancia (getStateInstance) para el envío. */
export const ESTADOS_INSTANCIA: Record<string, string> = {
  authorized: 'Conectado.',
  notAuthorized: 'El número de campañas no está conectado: escanea el código QR en la consola de Green API con ese teléfono.',
  blocked: 'WhatsApp bloqueó el número de campañas: el envío automático queda detenido.',
  sleepMode: 'El teléfono de campañas está apagado o sin internet.',
  starting: 'La instancia de Green API está arrancando: el envío sigue en unos minutos.',
  yellowCard: 'WhatsApp advirtió actividad sospechosa en el número de campañas: el envío queda en pausa hasta que se normalice.',
};

export function textoEstadoInstancia(estado: string | null, error?: string | null): string {
  if (!estado) return error || 'No se pudo consultar el estado del número de campañas en Green API.';
  return ESTADOS_INSTANCIA[estado] || `Green API informa el estado «${estado}» para el número de campañas.`;
}

/** El aviso (campana) a quien creó la campaña cuando alguien contesta. */
export function avisoRespuesta(c: Pick<ContactoFlujo, 'nombre' | 'email'>, campana: { nombre: string }, texto: string): string {
  const quien = String(c.nombre || '').trim() || c.email;
  const corto = String(texto || '').replace(/\s+/g, ' ').trim();
  const cita = corto.length > 120 ? `${corto.slice(0, 119)}…` : corto;
  if (esPedidoDeBaja(corto)) return `${quien} pidió no recibir más WhatsApp (campaña «${campana.nombre}»).`;
  return `${quien} respondió el WhatsApp de la campaña «${campana.nombre}»${cita ? `: «${cita}»` : '.'}`;
}

/** El mensaje que recibe cada persona (el de la campaña con su nombre). */
export function mensajePara(c: Pick<ContactoFlujo, 'saludo'>, campana: Pick<ReglasCampana, 'mensaje_whatsapp'>): string {
  return mensajeWhatsapp(campana.mensaje_whatsapp, c.saludo || '');
}
