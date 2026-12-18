import { FilaComunidad } from './comunidad-categorias';
import { nombreParaSaludo, personalizar } from './comunidad-mailing';

/* ── Flujo de campaña: Mailing → WhatsApp → Llamada (2026-12-03) ─────────────
   Pedido de Ariel: «Generar flujo de campaña tomando como punto de partida el
   "Mailing". En el caso de que no exista una respuesta, ellos deban pasar al
   siguiente step de "WhatsApp", luego si no existe interacción, pasar al
   siguiente step de "Llamada".»

   Sobre un mailing ya enviado desde Comunidad se arma una campaña de
   seguimiento, con un contacto por destinatario:
     · Mailing   → se espera la respuesta del correo `dias_mailing` días (desde
                   que salió el correo). Sin respuesta, pasa a WhatsApp; si no
                   tiene un teléfono utilizable, queda cerrado «sin teléfono».
     · WhatsApp  → alguien del equipo le escribe (enlace wa.me con el mensaje
                   de la campaña) y marca «WhatsApp enviado». Desde ahí se
                   esperan `dias_whatsapp` días; sin interacción, pasa a
                   Llamada. Mientras no se le haya escrito NO avanza solo.
     · Llamada   → se le llama y se registra el resultado, que cierra el
                   contacto («interesado» cuenta como que respondió).
   En cualquier paso se puede marcar «Respondió / interactuó» o pasarlo a mano
   al paso siguiente. La plataforma no llama: registra cada gestión en el
   historial del contacto. El WhatsApp se escribe a mano (enlace wa.me con el
   mensaje listo) o, desde el 2026-12-03, lo envía la plataforma con un número
   aparte conectado por Green API (campanas-whatsapp.ts), que además reconoce
   la respuesta.

   El avance no usa tareas programadas: `avanzar` es una función pura que el
   servicio aplica cada vez que se abre la campaña.

   Aquí está la lógica sin base de datos, para poder probarla. Las tablas
   vienen de la migración 20261203_campanas_flujo.sql. */

export const MIGRACION_CAMPANAS =
  'Falta aplicar la migración 20261203_campanas_flujo.sql en Supabase: sin ella no se pueden crear ni ver los flujos de campaña (Mailing → WhatsApp → Llamada).';

/** ¿El error de la base es porque la tabla (o una columna) del flujo no existe? */
export function sinTabla(error: any): boolean {
  return /(schema cache|does not exist|could not find|PGRST205|PGRST204|42P01|42703)/i.test(`${error?.code} ${error?.message}`);
}

export const PASOS = [
  { clave: 'mailing', nombre: 'Mailing' },
  { clave: 'whatsapp', nombre: 'WhatsApp' },
  { clave: 'llamada', nombre: 'Llamada' },
] as const;
export type Paso = (typeof PASOS)[number]['clave'];
export type EstadoContacto = 'en_curso' | 'respondio' | 'cerrado';
export type EstadoCampana = 'activa' | 'cerrada';

export const nombrePaso = (p: any) => PASOS.find((x) => x.clave === p)?.nombre || String(p || '');

/* ── Ruta de la campaña (2026-12-08) ─────────────────────────────────────────
   Pedido de Ariel: «las rutas de campañas pueden tener distintos flujos, no
   solo Mailing → WhatsApp → Llamadas». Cada campaña guarda en `pasos` qué
   pasos usa y en qué orden (migración 20261208_campanas_flujo_pasos.sql):
     · Mailing, si está, va primero: es el correo que ya salió.
     · WhatsApp y Llamada, en el orden que se quiera (o solo uno).
   Sin Mailing, los contactos parten en el primer paso desde que se crea la
   campaña (el mailing sirve solo como lista de destinatarios). El último paso
   cierra: en WhatsApp, sin interacción en el plazo queda «sin respuesta». */
export const PASOS_OMISION: Paso[] = ['mailing', 'whatsapp', 'llamada'];
const esPasoValido = (p: any): p is Paso => p === 'mailing' || p === 'whatsapp' || p === 'llamada';
/** WhatsApp y Llamada necesitan un teléfono utilizable; el Mailing no. */
export const pideTelefono = (p: any) => p === 'whatsapp' || p === 'llamada';

/** La ruta pedida, revisada; null si no sirve (vacía, repetida, con un paso que no existe o con Mailing que no va primero). */
export function leerPasos(v: any): Paso[] | null {
  const lista = Array.isArray(v) ? v.map((x) => String(x ?? '').trim().toLowerCase()) : typeof v === 'string' ? v.split(/[\s,>→]+/).filter(Boolean).map((x) => x.toLowerCase()) : null;
  if (!lista || !lista.length || lista.length > PASOS.length) return null;
  if (!lista.every(esPasoValido) || new Set(lista).size !== lista.length) return null;
  if (lista.includes('mailing') && lista[0] !== 'mailing') return null;
  return lista as Paso[];
}

/** La ruta de una campaña (sin la columna o con un valor raro, la de siempre). */
export function pasosDe(campana: { pasos?: any } | null | undefined): Paso[] {
  return leerPasos(campana?.pasos) || [...PASOS_OMISION];
}

/** «Mailing → WhatsApp → Llamada». */
export const nombreRuta = (pasos: Paso[]) => pasos.map(nombrePaso).join(' → ');

/** El paso que sigue en la ruta; null si es el último (o si el paso no está en la ruta). */
export function siguienteDe(p: Paso, pasos: Paso[] = PASOS_OMISION): Paso | null {
  const i = pasos.indexOf(p);
  return i >= 0 && i < pasos.length - 1 ? pasos[i + 1] : null;
}

/** Resultados que se pueden registrar al llamar. «interesado» cuenta como que respondió. */
export const RESULTADOS_LLAMADA = [
  { clave: 'interesado', nombre: 'Interesado' },
  { clave: 'no_interesado', nombre: 'No le interesa' },
  { clave: 'no_contesta', nombre: 'No contesta' },
  { clave: 'numero_equivocado', nombre: 'Número equivocado' },
] as const;
export type ResultadoLlamada = (typeof RESULTADOS_LLAMADA)[number]['clave'];

/** Todos los motivos con que puede quedar un contacto (los de la llamada y los que pone el sistema). */
export const RESULTADOS: Record<string, string> = {
  ...Object.fromEntries(RESULTADOS_LLAMADA.map((r) => [r.clave, r.nombre])),
  sin_telefono: 'Sin teléfono',
  baja: 'Se dio de baja',
  correo_fallido: 'Correo no entregado',
  // (2026-12-03) Contestó «BAJA» al WhatsApp automático.
  baja_whatsapp: 'Pidió no recibir más WhatsApp',
  // (2026-12-08) Terminó la ruta sin respuesta (el último paso no era Llamada).
  sin_respuesta: 'Sin respuesta',
};
export const nombreResultado = (r: any) => RESULTADOS[String(r || '')] || '';

export const DIAS_MAX = 60;
export const NOMBRE_MAX = 120;
export const MENSAJE_MAX = 1000;
export const NOTA_MAX = 1000;
export const HISTORIAL_MAX = 80;
export const MAX_IDS_ACCION = 5000;
const DIA_MS = 24 * 60 * 60 * 1000;

export interface EntradaHistorial {
  fecha: string;
  /** Correo de quien hizo la gestión; null = lo hizo el sistema. */
  usuario: string | null;
  accion: string;
  detalle: string;
}

export interface ReglasCampana {
  dias_mailing: number;
  dias_whatsapp: number;
  estado: EstadoCampana;
  mensaje_whatsapp?: string | null;
  /** (2026-12-08) Ruta de la campaña; sin ella, Mailing → WhatsApp → Llamada. */
  pasos?: Paso[];
}

export interface ContactoFlujo {
  id?: number;
  campana_id?: number;
  email: string;
  nombre: string | null;
  saludo: string | null;
  telefono: string | null;
  paso: Paso;
  estado: EstadoContacto;
  resultado: string | null;
  paso_desde: string;
  whatsapp_enviado_at: string | null;
  whatsapp_enviado_por: string | null;
  llamada_at: string | null;
  respondio_at: string | null;
  respondio_en: string | null;
  nota: string | null;
  historial: EntradaHistorial[];
  updated_at?: string;
  /* (2026-12-03) Envío automático del WhatsApp (migración
     20261203_campanas_flujo_whatsapp.sql): los escribe solo
     CampanasWhatsappService, nunca las gestiones a mano. */
  whatsapp_estado?: 'en_cola' | 'enviando' | 'enviado' | 'error' | null;
  whatsapp_cola_at?: string | null;
  whatsapp_intentos?: number;
  whatsapp_error?: string | null;
  whatsapp_mensaje_id?: string | null;
  whatsapp_destino?: string | null;
  whatsapp_respuesta?: string | null;
  whatsapp_respuesta_at?: string | null;
  /* (2026-12-17) Asignación a un ejecutivo al terminar el ciclo y su
     seguimiento (migración 20261218_campanas_flujo_asignacion.sql). */
  asignado_a?: string | null;
  asignado_nombre?: string | null;
  asignado_at?: string | null;
  asignado_por?: string | null;
  seguimiento?: string | null;
  seguimiento_at?: string | null;
  seguimiento_nota?: string | null;
  seguimiento_por?: string | null;
}

/* ── Asignación a ejecutivo (2026-12-17) ─────────────────────────────────────
   Pedido de Ariel: «Cuando finaliza el ciclo de campaña (Mailing, wsp,
   llamada, etc), debe dar la opción de asignar a ejecutivo. Debe levantar una
   alerta/notificación.» Un contacto que ya salió del flujo (respondió o se
   cerró) se puede asignar a un ejecutivo, que después anota en qué quedó:
   eso alimenta el embudo de resultados (campanas-asignacion.ts). */
export const SEGUIMIENTOS = [
  { clave: 'contactado', nombre: 'Contactado' },
  { clave: 'cotizo', nombre: 'Cotizó' },
  { clave: 'compro', nombre: 'Compró' },
  { clave: 'descartado', nombre: 'Descartado' },
] as const;
export type Seguimiento = (typeof SEGUIMIENTOS)[number]['clave'];
export const nombreSeguimiento = (s: any) => SEGUIMIENTOS.find((x) => x.clave === s)?.nombre || '';
/** Gestiones que valen también con la campaña cerrada: el ciclo ya terminó y el ejecutivo sigue trabajando. */
export const ACCIONES_TRAS_CICLO = ['asignar', 'quitar_asignacion', 'seguimiento'] as const;
export const esAccionTrasCiclo = (v: any) => (ACCIONES_TRAS_CICLO as readonly string[]).includes(String(v ?? ''));

/** Columnas del envío automático: las gestiones a mano no las tocan (las guarda solo el servicio de WhatsApp). */
export const CAMPOS_WHATSAPP_AUTO = [
  'whatsapp_estado',
  'whatsapp_cola_at',
  'whatsapp_intentos',
  'whatsapp_error',
  'whatsapp_mensaje_id',
  'whatsapp_destino',
  'whatsapp_respuesta',
  'whatsapp_respuesta_at',
] as const;

/** El contacto sin las columnas del envío automático (para guardar una gestión sin pisar la cola). */
export function sinCamposWhatsapp<T extends Record<string, any>>(c: T): T {
  const copia: Record<string, any> = { ...c };
  for (const k of CAMPOS_WHATSAPP_AUTO) delete copia[k];
  return copia as T;
}

/** Lo que cambia en un contacto y la línea que deja en su historial. */
export interface Cambio {
  cambios: Partial<ContactoFlujo>;
  entrada: EntradaHistorial;
}

/* ── Teléfono y enlace de WhatsApp ───────────────────────────────────────── */

/**
 * El teléfono como lo pide wa.me (solo dígitos, con código de país). Un celular
 * chileno de 9 dígitos («9 1234 5678») recibe el 56; lo que ya trae el código
 * queda igual; otros largos se dejan como vienen. Menos de 8 dígitos (o más de
 * 15, que no existe como número) = sin teléfono utilizable.
 */
export function telefonoWhatsapp(v: any): string | null {
  const d = String(v ?? '').replace(/\D/g, '');
  if (d.length < 8 || d.length > 15) return null;
  if (d.length === 9 && d.startsWith('9')) return `56${d}`;
  return d;
}

/** El mensaje de WhatsApp de una persona: {nombre} reemplazado; sin nombre no deja «Hola ,». */
export function mensajeWhatsapp(plantilla: any, nombre: any): string {
  return personalizar(String(plantilla ?? ''), String(nombre ?? '')).trim();
}

/** Enlace que abre el chat de WhatsApp con el mensaje ya escrito; null si no hay teléfono utilizable. */
export function enlaceWhatsapp(telefono: any, plantilla?: any, nombre?: any): string | null {
  const numero = telefonoWhatsapp(telefono);
  if (!numero) return null;
  const texto = mensajeWhatsapp(plantilla, nombre);
  return `https://wa.me/${numero}${texto ? `?text=${encodeURIComponent(texto)}` : ''}`;
}

/* ── Validación de la campaña ────────────────────────────────────────────── */

export interface DatosCampana {
  envio_id: number;
  nombre: string;
  mensaje_whatsapp: string | null;
  dias_mailing: number;
  dias_whatsapp: number;
  estado: EstadoCampana;
  pasos: Paso[];
}

const leerDias = (v: any): number | null => {
  if (v === '' || v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 && n <= DIAS_MAX ? n : null;
};

/**
 * Lo que se puede guardar de una campaña. Al crear se exige el envío y el
 * nombre (los días tienen su valor por omisión: 3 y 2). `parcial` = edición:
 * solo se revisa lo que viene.
 */
export function validarCampana(b: any, opciones: { parcial?: boolean } = {}): { datos: Partial<DatosCampana>; problemas: string[] } {
  const parcial = opciones.parcial === true;
  const viene = (k: string) => b != null && b[k] !== undefined;
  const datos: Partial<DatosCampana> = {};
  const problemas: string[] = [];

  if (!parcial) {
    const envio = Number(b?.envio_id);
    if (Number.isInteger(envio) && envio > 0) datos.envio_id = envio;
    else problemas.push('Elige el mailing del que parte la campaña.');
  }
  if (!parcial || viene('nombre')) {
    const nombre = String(b?.nombre ?? '').replace(/\s+/g, ' ').trim().slice(0, NOMBRE_MAX);
    if (nombre.length < 3) problemas.push('Escribe el nombre de la campaña.');
    else datos.nombre = nombre;
  }
  if (!parcial || viene('mensaje_whatsapp')) {
    const mensaje = String(b?.mensaje_whatsapp ?? '').replace(/\r/g, '').trim();
    if (mensaje.length > MENSAJE_MAX) problemas.push(`El mensaje de WhatsApp no puede pasar de ${MENSAJE_MAX} caracteres.`);
    else datos.mensaje_whatsapp = mensaje || null;
  }
  for (const [campo, que, omision] of [['dias_mailing', 'la respuesta del correo', 3], ['dias_whatsapp', 'la respuesta del WhatsApp', 2]] as const) {
    if (parcial && !viene(campo)) continue;
    if (!parcial && (b?.[campo] === undefined || b?.[campo] === null || b?.[campo] === '')) { datos[campo] = omision; continue; }
    const n = leerDias(b?.[campo]);
    if (n === null) problemas.push(`Los días de espera de ${que} deben ser un número entre 0 y ${DIAS_MAX}.`);
    else datos[campo] = n;
  }
  // (2026-12-08) La ruta: al crear, sin ella va la de siempre. No se cambia
  // después (los contactos ya van en sus pasos).
  if (!parcial) {
    if (b?.pasos === undefined || b?.pasos === null || (Array.isArray(b.pasos) && !b.pasos.length)) datos.pasos = [...PASOS_OMISION];
    else {
      const pasos = leerPasos(b.pasos);
      if (!pasos) problemas.push('La ruta debe tener al menos un paso, sin repetir, y el Mailing (si está) va primero.');
      else datos.pasos = pasos;
    }
  } else if (viene('pasos')) problemas.push('La ruta no se puede cambiar después de crear la campaña.');
  if (parcial && viene('estado')) {
    if (b.estado === 'activa' || b.estado === 'cerrada') datos.estado = b.estado;
    else problemas.push('El estado de la campaña es «activa» o «cerrada».');
  }
  return { datos, problemas };
}

/* ── Contactos al crear la campaña ───────────────────────────────────────── */

export interface DestinatarioEnvio {
  email: string;
  enviado_at?: string | null;
  fallo?: string | null;
}

export type FilaParaContacto = Pick<FilaComunidad, 'correo' | 'nombre' | 'apellido' | 'telefono' | 'whatsapp' | 'fuente' | 'perfil'>;

export interface ResumenInicial {
  /** Correos que salieron: parten «en curso» en el paso Mailing. */
  enviados: number;
  /** Correos que no se pudieron entregar: quedan cerrados como «correo no entregado». */
  fallidos: number;
  /** Destinatarios a los que el correo nunca salió (envío interrumpido): no entran. */
  sin_enviar: number;
  /** Se dieron de baja después del envío: no entran. */
  de_baja: number;
  /** De los que entran, cuántos no tienen un teléfono utilizable. */
  sin_telefono: number;
}

/**
 * Los contactos con que parte una campaña, a partir de los destinatarios del
 * envío: uno por correo ENVIADO, con el nombre y el teléfono de la lista unida
 * de Comunidad. Los correos que fallaron entran cerrados («correo no
 * entregado», se pueden reabrir para escribirles por WhatsApp); los que nunca
 * salieron y los dados de baja no entran. El plazo del paso Mailing corre
 * desde que salió el correo de cada persona.
 */
export function contactosIniciales(
  destinatarios: DestinatarioEnvio[],
  filas: FilaParaContacto[],
  bajas: Iterable<string>,
  ahora: Date,
  pasos: Paso[] = PASOS_OMISION,
): { contactos: ContactoFlujo[]; resumen: ResumenInicial } {
  const primero = pasos[0] || 'mailing';
  const conMailing = primero === 'mailing';
  const deBaja = new Set([...bajas].map((c) => String(c || '').trim().toLowerCase()));
  // Las personas antes que las clínicas rastreadas (igual que el mailing): si comparten correo, el saludo es para la persona.
  const orden = [...(filas || [])].sort((a, b) => Number(a.fuente === 'rastreo') - Number(b.fuente === 'rastreo'));
  const porCorreo = new Map<string, { fila: FilaParaContacto; telefono: string }>();
  const telefonoDe = (f: FilaParaContacto) => [f.whatsapp, f.telefono].map((t) => String(t || '').trim()).find((t) => telefonoWhatsapp(t)) || '';
  for (const f of orden) {
    const correo = String(f.correo || '').trim().toLowerCase();
    if (!correo) continue;
    const ya = porCorreo.get(correo);
    if (!ya) porCorreo.set(correo, { fila: f, telefono: telefonoDe(f) });
    // Si la fila elegida no trae teléfono, sirve el de otra fila con el mismo correo.
    else if (!ya.telefono) ya.telefono = telefonoDe(f);
  }

  const resumen: ResumenInicial = { enviados: 0, fallidos: 0, sin_enviar: 0, de_baja: 0, sin_telefono: 0 };
  const contactos: ContactoFlujo[] = [];
  const vistos = new Set<string>();
  const iso = ahora.toISOString();
  for (const d of destinatarios || []) {
    const email = String(d?.email || '').trim().toLowerCase();
    if (!email || vistos.has(email)) continue;
    vistos.add(email);
    const fallo = String(d.fallo || '').trim();
    if (!fallo && !d.enviado_at) { resumen.sin_enviar++; continue; }
    if (deBaja.has(email)) { resumen.de_baja++; continue; }
    const origen = porCorreo.get(email);
    const nombre = origen ? [origen.fila.nombre, origen.fila.apellido].map((x) => String(x || '').trim()).filter(Boolean).join(' ') : '';
    const base: ContactoFlujo = {
      email,
      nombre: nombre || null,
      saludo: (origen && nombreParaSaludo(origen.fila)) || null,
      telefono: origen?.telefono || null,
      paso: 'mailing',
      estado: 'en_curso',
      resultado: null,
      paso_desde: iso,
      whatsapp_enviado_at: null,
      whatsapp_enviado_por: null,
      llamada_at: null,
      respondio_at: null,
      respondio_en: null,
      nota: null,
      historial: [],
    };
    if (!telefonoWhatsapp(base.telefono)) resumen.sin_telefono++;
    // (2026-12-08) Ruta sin Mailing: parten ya en su primer paso (WhatsApp o
    // Llamada), aunque el correo no les haya llegado; sin teléfono, cerrados.
    if (!conMailing) {
      if (fallo) resumen.fallidos++;
      else resumen.enviados++;
      const detalle = `La campaña parte en ${nombrePaso(primero)}.`;
      if (!telefonoWhatsapp(base.telefono)) {
        contactos.push({ ...base, paso: primero, estado: 'cerrado', resultado: 'sin_telefono', historial: [{ fecha: iso, usuario: null, accion: 'cierre', detalle: `${detalle} No tiene un teléfono para contactarlo.` }] });
      } else {
        contactos.push({ ...base, paso: primero, historial: [{ fecha: iso, usuario: null, accion: 'inicio', detalle }] });
      }
      continue;
    }
    if (fallo) {
      resumen.fallidos++;
      contactos.push({ ...base, estado: 'cerrado', resultado: 'correo_fallido', historial: [{ fecha: iso, usuario: null, accion: 'correo_fallido', detalle: `El correo no se pudo entregar: ${fallo.slice(0, 200)}` }] });
    } else {
      resumen.enviados++;
      const enviado = new Date(String(d.enviado_at));
      const desde = Number.isNaN(enviado.getTime()) ? iso : enviado.toISOString();
      contactos.push({ ...base, paso_desde: desde, historial: [{ fecha: desde, usuario: null, accion: 'mailing', detalle: 'Se le envió el correo.' }] });
    }
  }
  return { contactos, resumen };
}

/* ── Avance automático ───────────────────────────────────────────────────── */

const fecha = (v: any): Date | null => {
  if (!v) return null;
  const d = new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d;
};
const dias = (n: number) => `${n} día${n === 1 ? '' : 's'}`;

/**
 * Cuándo pasa solo al paso siguiente un contacto en curso; null = no avanza
 * solo (está en Llamada, o en WhatsApp y todavía no se le ha escrito).
 * En WhatsApp el plazo corre desde que se le escribió (o desde que se reabrió,
 * si eso fue después).
 */
export function venceEn(c: Pick<ContactoFlujo, 'paso' | 'estado' | 'paso_desde' | 'whatsapp_enviado_at'>, campana: ReglasCampana): Date | null {
  if (c.estado !== 'en_curso' || campana.estado === 'cerrada') return null;
  const desde = fecha(c.paso_desde);
  if (c.paso === 'mailing') return desde ? new Date(desde.getTime() + Number(campana.dias_mailing) * DIA_MS) : null;
  if (c.paso === 'whatsapp') {
    const escrito = fecha(c.whatsapp_enviado_at);
    if (!escrito) return null;
    const base = desde && desde.getTime() > escrito.getTime() ? desde : escrito;
    return new Date(base.getTime() + Number(campana.dias_whatsapp) * DIA_MS);
  }
  return null;
}

/**
 * El avance automático de un contacto, o null si no le toca moverse:
 *   · en Mailing con el plazo vencido → WhatsApp (sin teléfono utilizable → cerrado «sin teléfono»);
 *   · en WhatsApp, ya escrito y con el plazo vencido → Llamada;
 *   · quien se dio de baja de los correos queda cerrado («baja»): no se le sigue contactando.
 * Una campaña cerrada no avanza. El paso nuevo cuenta desde que venció el plazo.
 */
export function avanzar(c: ContactoFlujo, campana: ReglasCampana, ahora: Date, opciones: { deBaja?: boolean } = {}): Cambio | null {
  if (c.estado !== 'en_curso' || campana.estado === 'cerrada') return null;
  const iso = ahora.toISOString();
  if (opciones.deBaja) {
    return { cambios: { estado: 'cerrado', resultado: 'baja' }, entrada: { fecha: iso, usuario: null, accion: 'cierre', detalle: 'Se dio de baja de los correos de Amsodent: no se le sigue contactando.' } };
  }
  const vence = venceEn(c, campana);
  if (!vence || vence.getTime() > ahora.getTime()) return null;
  // (2026-12-08) El paso siguiente sale de la ruta de la campaña.
  const sig = siguienteDe(c.paso, pasosDe(campana));
  const motivo = c.paso === 'mailing' ? `Sin respuesta al correo en ${dias(campana.dias_mailing)}` : c.paso === 'whatsapp' ? `Sin interacción por WhatsApp en ${dias(campana.dias_whatsapp)}` : '';
  if (!motivo) return null;
  if (!sig) {
    return { cambios: { estado: 'cerrado', resultado: 'sin_respuesta' }, entrada: { fecha: iso, usuario: null, accion: 'cierre', detalle: `${motivo}: era el último paso de la campaña, queda sin respuesta.` } };
  }
  if (pideTelefono(sig) && !telefonoWhatsapp(c.telefono)) {
    return { cambios: { estado: 'cerrado', resultado: 'sin_telefono' }, entrada: { fecha: iso, usuario: null, accion: 'cierre', detalle: `${motivo} y sin un teléfono para seguir por ${nombrePaso(sig)}.` } };
  }
  return { cambios: { paso: sig, paso_desde: vence.toISOString() }, entrada: { fecha: iso, usuario: null, accion: 'avance', detalle: `${motivo}: pasa a ${nombrePaso(sig)}.` } };
}

/** El contacto con el cambio aplicado y su línea en el historial (se guardan las últimas). */
export function conCambio(c: ContactoFlujo, cambio: Cambio): ContactoFlujo {
  const historial = [...(Array.isArray(c.historial) ? c.historial : []), cambio.entrada].slice(-HISTORIAL_MAX);
  return { ...c, ...cambio.cambios, historial, updated_at: cambio.entrada.fecha };
}

/* ── Acciones a mano ─────────────────────────────────────────────────────── */

export const ACCIONES = ['respondio', 'siguiente', 'whatsapp_enviado', 'llamada', 'reabrir', 'telefono', 'nota', 'asignar', 'quitar_asignacion', 'seguimiento'] as const;
export type Accion = (typeof ACCIONES)[number];
export const esAccion = (v: any): v is Accion => (ACCIONES as readonly string[]).includes(String(v ?? ''));

const limpiarNota = (v: any) => String(v ?? '').replace(/\r/g, '').trim().slice(0, NOTA_MAX);

/**
 * Una gestión hecha por una persona sobre un contacto. Devuelve el cambio o
 * `{ error }` con el motivo por el que no aplica (para saltarlo en un lote).
 *   · respondio        → en curso, cualquier paso: queda «respondió» en ese paso.
 *   · siguiente        → en curso: pasa ya al paso siguiente (sin teléfono, se cierra).
 *   · whatsapp_enviado → en curso en WhatsApp: marca que se le escribió (ahí parte su plazo).
 *   · llamada          → en curso en Llamada: registra el resultado y cierra («interesado» = respondió).
 *   · reabrir          → cerrado o respondido: vuelve a «en curso» en su paso, con el plazo desde ahora.
 *   · telefono         → corrige el teléfono (a quien se cerró por no tener, lo pasa a WhatsApp).
 *   · nota             → agrega una nota sin cambiar nada más.
 *   · asignar          → (2026-12-17) fuera del flujo (respondió o cerrado): queda a cargo de un ejecutivo.
 *   · quitar_asignacion→ deja de estar a cargo de un ejecutivo (se borra también su seguimiento).
 *   · seguimiento      → asignado: en qué quedó con el ejecutivo (contactado, cotizó, compró, descartado).
 */
export function aplicarAccion(
  c: ContactoFlujo,
  accion: Accion,
  datos: { resultado?: any; nota?: any; telefono?: any; ejecutivo?: { email?: any; nombre?: any } | null; seguimiento?: any },
  ctx: { ahora: Date; usuario: string | null; deBaja?: boolean; pasos?: Paso[] },
): Cambio | { error: string } {
  const iso = ctx.ahora.toISOString();
  const pasos = ctx.pasos && ctx.pasos.length ? ctx.pasos : PASOS_OMISION;
  const nota = limpiarNota(datos?.nota);
  const entrada = (detalle: string): EntradaHistorial => ({ fecha: iso, usuario: ctx.usuario || null, accion, detalle: nota ? `${detalle} Nota: ${nota}` : detalle });
  const conNota = (cambios: Partial<ContactoFlujo>) => (nota ? { ...cambios, nota } : cambios);
  const enCurso = c.estado === 'en_curso';
  const NO_EN_CURSO = c.estado === 'respondio' ? 'Ya está marcado como que respondió: reábrelo para seguir gestionándolo.' : 'Está cerrado: reábrelo para seguir gestionándolo.';

  switch (accion) {
    case 'respondio':
      if (!enCurso) return { error: NO_EN_CURSO };
      return { cambios: conNota({ estado: 'respondio', resultado: null, respondio_at: iso, respondio_en: c.paso }), entrada: entrada(`Respondió o interactuó en el paso ${nombrePaso(c.paso)}.`) };

    case 'siguiente': {
      if (!enCurso) return { error: NO_EN_CURSO };
      const sig = siguienteDe(c.paso, pasos);
      if (!sig) return { error: c.paso === 'llamada' ? 'Ya está en el último paso (Llamada): registra el resultado de la llamada.' : `${nombrePaso(c.paso)} es el último paso de esta campaña: márcalo como que respondió o espera que se cierre.` };
      if (pideTelefono(sig) && !telefonoWhatsapp(c.telefono)) {
        return { cambios: conNota({ estado: 'cerrado', resultado: 'sin_telefono' }), entrada: entrada(`No tiene un teléfono para seguir por ${nombrePaso(sig)}: queda cerrado.`) };
      }
      return { cambios: conNota({ paso: sig, paso_desde: iso }), entrada: entrada(`Pasa a ${nombrePaso(sig)} (adelantado a mano).`) };
    }

    case 'whatsapp_enviado':
      if (!enCurso) return { error: NO_EN_CURSO };
      if (c.paso !== 'whatsapp') return { error: `Está en el paso ${nombrePaso(c.paso)}, no en WhatsApp.` };
      return { cambios: conNota({ whatsapp_enviado_at: iso, whatsapp_enviado_por: ctx.usuario || null }), entrada: entrada(c.whatsapp_enviado_at ? 'Se le volvió a escribir por WhatsApp.' : 'Se le escribió por WhatsApp.') };

    case 'llamada': {
      if (!enCurso) return { error: NO_EN_CURSO };
      if (c.paso !== 'llamada') return { error: `Está en el paso ${nombrePaso(c.paso)}, no en Llamada.` };
      const r = RESULTADOS_LLAMADA.find((x) => x.clave === datos?.resultado);
      if (!r) return { error: 'Elige el resultado de la llamada.' };
      const interesado = r.clave === 'interesado';
      // (2026-12-08) Si la ruta sigue después de la llamada (p. ej. Llamada →
      // WhatsApp), quien no contesta pasa al paso siguiente en vez de cerrarse.
      const sigLlamada = siguienteDe('llamada', pasos);
      if (r.clave === 'no_contesta' && sigLlamada) {
        return { cambios: conNota({ llamada_at: iso, resultado: null, paso: sigLlamada, paso_desde: iso }), entrada: entrada(`Llamada: no contesta. Pasa a ${nombrePaso(sigLlamada)}.`) };
      }
      return {
        cambios: conNota({ estado: interesado ? 'respondio' : 'cerrado', resultado: r.clave, llamada_at: iso, ...(interesado ? { respondio_at: iso, respondio_en: 'llamada' } : {}) }),
        entrada: entrada(`Llamada: ${r.nombre.toLowerCase()}.`),
      };
    }

    case 'reabrir':
      if (enCurso) return { error: 'Ya está en curso.' };
      if (ctx.deBaja) return { error: 'Se dio de baja de los correos: reactívalo en Mailing → «Dados de baja» antes de reabrirlo.' };
      return { cambios: conNota({ estado: 'en_curso', resultado: null, respondio_at: null, respondio_en: null, paso_desde: iso }), entrada: entrada(`Se reabrió en el paso ${nombrePaso(c.paso)}.`) };

    case 'telefono': {
      const telefono = String(datos?.telefono ?? '').replace(/\s+/g, ' ').trim().slice(0, 30);
      if (!telefonoWhatsapp(telefono)) return { error: 'Ese teléfono no sirve: debe tener entre 8 y 15 dígitos.' };
      // A quien se cerró por no tener teléfono, el número nuevo lo deja listo para escribirle.
      // (2026-12-08) Pasa al paso con teléfono que le tocaba según la ruta.
      const destino: Paso | undefined = pideTelefono(c.paso) && pasos.includes(c.paso)
        ? c.paso
        : pasos.slice(pasos.indexOf(c.paso) + 1).find(pideTelefono) || pasos.find(pideTelefono);
      const destrabado = c.estado === 'cerrado' && c.resultado === 'sin_telefono' && !ctx.deBaja && !!destino;
      return {
        cambios: conNota({ telefono, ...(destrabado ? { estado: 'en_curso' as const, resultado: null, paso: destino as Paso, paso_desde: iso } : {}) }),
        entrada: entrada(`Teléfono: ${c.telefono || 'sin teléfono'} → ${telefono}.${destrabado ? ` Pasa a ${nombrePaso(destino)}.` : ''}`),
      };
    }

    case 'nota':
      if (!nota) return { error: 'Escribe la nota.' };
      return { cambios: { nota }, entrada: { fecha: iso, usuario: ctx.usuario || null, accion, detalle: nota } };

    case 'asignar': {
      if (enCurso) return { error: `Sigue en curso en el paso ${nombrePaso(c.paso)}: se asigna cuando responde o termina su ruta.` };
      const email = String(datos?.ejecutivo?.email ?? '').trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: 'Elige el ejecutivo.' };
      const nombreEjecutivo = String(datos?.ejecutivo?.nombre ?? '').replace(/\s+/g, ' ').trim().slice(0, 120) || email;
      const antes = String(c.asignado_a || '').trim().toLowerCase();
      if (antes === email) return { error: `Ya está asignado a ${c.asignado_nombre || email}.` };
      return {
        cambios: conNota({ asignado_a: email, asignado_nombre: nombreEjecutivo, asignado_at: iso, asignado_por: ctx.usuario || null }),
        entrada: entrada(antes ? `Reasignado de ${c.asignado_nombre || antes} a ${nombreEjecutivo}.` : `Asignado a ${nombreEjecutivo}.`),
      };
    }

    case 'quitar_asignacion':
      if (!c.asignado_a) return { error: 'No está asignado a ningún ejecutivo.' };
      return {
        cambios: conNota({ asignado_a: null, asignado_nombre: null, asignado_at: null, asignado_por: null, seguimiento: null, seguimiento_at: null, seguimiento_nota: null, seguimiento_por: null }),
        entrada: entrada(`Se le quitó la asignación a ${c.asignado_nombre || c.asignado_a}.`),
      };

    case 'seguimiento': {
      if (!c.asignado_a) return { error: 'Primero asígnalo a un ejecutivo.' };
      const s = SEGUIMIENTOS.find((x) => x.clave === datos?.seguimiento);
      if (!s) return { error: 'Elige en qué quedó el contacto.' };
      // La nota del seguimiento va aparte: no pisa la nota de la campaña.
      return {
        cambios: { seguimiento: s.clave, seguimiento_at: iso, seguimiento_nota: nota || null, seguimiento_por: ctx.usuario || null },
        entrada: entrada(`Seguimiento del ejecutivo: ${s.nombre.toLowerCase()}.`),
      };
    }

    default:
      return { error: 'Esa acción no existe.' };
  }
}

/* ── Embudo ──────────────────────────────────────────────────────────────── */

export interface Embudo {
  total: number;
  en_curso: number;
  respondieron: number;
  cerrados: number;
  /** Por paso: cuántos siguen en curso ahí y cuántos respondieron en ese paso. */
  pasos: Record<Paso, { en_curso: number; respondieron: number }>;
  /** En WhatsApp y en curso, a cuántos todavía no se les ha escrito. */
  whatsapp_por_escribir: number;
  /** Cerrados (sin respuesta) por motivo. */
  por_resultado: Record<string, number>;
  /** % de contactos a los que les llegó el correo que respondieron en algún paso; null si no hay base. */
  tasa_respuesta: number | null;
  /** (2026-12-17) Ya fuera del flujo y a cargo de un ejecutivo. */
  asignados: number;
  /** Respondieron y todavía nadie los tiene a cargo. */
  respondieron_sin_asignar: number;
  /** El ciclo terminó: hay contactos y ninguno sigue en curso. */
  terminado: boolean;
}

/** Resumen de una campaña: dónde va cada contacto, cuántos respondieron y por qué se cerraron los demás. */
export function embudo(contactos: Pick<ContactoFlujo, 'paso' | 'estado' | 'resultado' | 'respondio_en' | 'whatsapp_enviado_at' | 'asignado_a'>[]): Embudo {
  const e: Embudo = {
    total: 0, en_curso: 0, respondieron: 0, cerrados: 0,
    pasos: { mailing: { en_curso: 0, respondieron: 0 }, whatsapp: { en_curso: 0, respondieron: 0 }, llamada: { en_curso: 0, respondieron: 0 } },
    whatsapp_por_escribir: 0, por_resultado: {}, tasa_respuesta: null,
    asignados: 0, respondieron_sin_asignar: 0, terminado: false,
  };
  const esPaso = (p: any): p is Paso => p === 'mailing' || p === 'whatsapp' || p === 'llamada';
  for (const c of contactos || []) {
    e.total++;
    const asignado = !!String(c.asignado_a || '').trim();
    if (asignado && c.estado !== 'en_curso') e.asignados++;
    if (c.estado === 'respondio' && !asignado) e.respondieron_sin_asignar++;
    if (c.estado === 'en_curso') {
      e.en_curso++;
      if (esPaso(c.paso)) e.pasos[c.paso].en_curso++;
      if (c.paso === 'whatsapp' && !c.whatsapp_enviado_at) e.whatsapp_por_escribir++;
    } else if (c.estado === 'respondio') {
      e.respondieron++;
      const en = esPaso(c.respondio_en) ? c.respondio_en : esPaso(c.paso) ? c.paso : null;
      if (en) e.pasos[en].respondieron++;
    } else {
      e.cerrados++;
      const motivo = String(c.resultado || 'sin_motivo');
      e.por_resultado[motivo] = (e.por_resultado[motivo] || 0) + 1;
    }
  }
  // A quien el correo no le llegó no se le puede pedir respuesta: no cuenta en la base.
  const base = e.total - (e.por_resultado.correo_fallido || 0);
  e.tasa_respuesta = base > 0 ? Math.round((e.respondieron / base) * 100) : null;
  e.terminado = e.total > 0 && e.en_curso === 0;
  return e;
}

/* ── Presentación ────────────────────────────────────────────────────────── */

/** El contacto como lo ve la pantalla: con el teléfono normalizado, su enlace de WhatsApp y cuándo avanza solo. */
export function vistaContacto(c: ContactoFlujo, campana: ReglasCampana) {
  const vence = venceEn(c, campana);
  return {
    id: Number(c.id),
    email: c.email,
    nombre: c.nombre || null,
    saludo: c.saludo || null,
    telefono: c.telefono || null,
    telefono_whatsapp: telefonoWhatsapp(c.telefono),
    enlace_whatsapp: enlaceWhatsapp(c.telefono, campana.mensaje_whatsapp, c.saludo),
    paso: c.paso,
    estado: c.estado,
    resultado: c.resultado || null,
    resultado_nombre: nombreResultado(c.resultado) || null,
    paso_desde: c.paso_desde || null,
    avanza_at: vence ? vence.toISOString() : null,
    whatsapp_enviado_at: c.whatsapp_enviado_at || null,
    whatsapp_enviado_por: c.whatsapp_enviado_por || null,
    llamada_at: c.llamada_at || null,
    respondio_at: c.respondio_at || null,
    respondio_en: c.respondio_en || null,
    nota: c.nota || null,
    historial: Array.isArray(c.historial) ? c.historial : [],
    updated_at: c.updated_at || null,
    // (2026-12-03) Envío automático del WhatsApp.
    whatsapp_estado: c.whatsapp_estado || null,
    whatsapp_error: c.whatsapp_error || null,
    whatsapp_destino: c.whatsapp_destino || null,
    whatsapp_respuesta: c.whatsapp_respuesta || null,
    whatsapp_respuesta_at: c.whatsapp_respuesta_at || null,
    // (2026-12-17) Asignación a un ejecutivo y su seguimiento.
    asignado_a: c.asignado_a || null,
    asignado_nombre: c.asignado_nombre || null,
    asignado_at: c.asignado_at || null,
    asignado_por: c.asignado_por || null,
    seguimiento: c.seguimiento || null,
    seguimiento_nombre: nombreSeguimiento(c.seguimiento) || null,
    seguimiento_at: c.seguimiento_at || null,
    seguimiento_nota: c.seguimiento_nota || null,
  };
}
