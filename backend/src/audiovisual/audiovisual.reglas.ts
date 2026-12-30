/* ============================================================================
   Audiovisual / RRSS — reglas puras (2026-12-22)
   ----------------------------------------------------------------------------
   Pedido de Ariel: «Generar módulo de "Audiovisual/RRSS"… visualizar el
   calendario de grabación y eventos. Agregar actividades/eventos por día
   (rango). Debe permitir abrir el día y agregar detalles por cada día, pauta de
   grabación, observaciones, imágenes, etc.».

   Sin base de datos ni red: validaciones, fechas y lo que se mueve al cambiar
   una actividad de fecha. Espejo de tipos y estados en src/lib/audiovisual.js.
============================================================================ */

export const MIGRACION_AUDIOVISUAL = 'Falta aplicar la migración 20261222_audiovisual.sql en Supabase (módulo Audiovisual/RRSS).';
export const MIGRACION_TIPOS = 'Falta aplicar la migración 20261230_audiovisual_tipo_grabacion_rebeca.sql en Supabase: sin ella no se puede guardar el tipo «Grabación Rebeca».';

export const TIPOS = ['grabacion', 'grabacion_rebeca', 'evento', 'fotos', 'publicacion', 'otro'];
export const ESTADOS = ['planificada', 'realizada', 'cancelada'];

/* Tope de un rango: evita el error de tipeo de un año por otro. */
export const MAX_DIAS_RANGO = 92;
export const MAX_ARCHIVO_BYTES = 20 * 1024 * 1024;
export const MAX_MINIATURA_BYTES = 400 * 1024;
export const MAX_ARCHIVOS_DIA = 80;
export const MAX_PAUTA_DIA = 100;
export const MAX_OBSERVACIONES = 8000;

/* Extensión → tipo con que se guarda. El del navegador no se usa: así un
   archivo disfrazado nunca se abre como página. */
export const TIPO_POR_EXTENSION: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif',
  heic: 'image/heic', heif: 'image/heif',
  pdf: 'application/pdf',
  doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  txt: 'text/plain; charset=utf-8',
  mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav',
  mp4: 'video/mp4', mov: 'video/quicktime',
};
/* Las que el navegador sabe mostrar (HEIC se guarda, pero se descarga). */
const IMAGENES_VISIBLES = ['jpg', 'jpeg', 'png', 'webp', 'gif'];

export const extensionDe = (nombre: any): string => {
  const s = String(nombre || '');
  return s.includes('.') ? (s.split('.').pop() || '').toLowerCase() : '';
};
export const esImagenVisible = (nombre: any): boolean => IMAGENES_VISIBLES.includes(extensionDe(nombre));

export function sinTabla(error: any): boolean {
  return /(schema cache|does not exist|not find|PGRST205|PGRST204|42P01|42703)/i.test(`${error?.code} ${error?.message}`);
}

/* La base todavía no acepta un tipo que el servidor ya conoce. */
export function tipoSinMigrar(error: any): boolean {
  return /audiovisual_actividades_tipo_check/.test(String(error?.message || ''));
}

/* ── Fechas: siempre «AAAA-MM-DD», sin horas ni zona ──────────────────────── */
export function fechaValida(v: any): string | null {
  const m = String(v ?? '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.toISOString().slice(0, 10) === m[0] && Number(m[1]) >= 2000 && Number(m[1]) <= 2100 ? m[0] : null;
}

export function sumarDias(fecha: string, dias: number): string {
  const d = new Date(`${fecha}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

export function diasEntre(desde: string, hasta: string): number {
  return Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 86_400_000);
}

export function diasDelRango(desde: string, hasta: string): string[] {
  const n = diasEntre(desde, hasta);
  return n < 0 ? [] : Array.from({ length: n + 1 }, (_, i) => sumarDias(desde, i));
}

export function horaValida(v: any): string | null {
  const m = String(v ?? '').trim().match(/^([01]\d|2[0-3]):([0-5]\d)(?::\d{2})?$/);
  return m ? `${m[1]}:${m[2]}` : null;
}

/* ── Lectura de lo que manda la pantalla ──────────────────────────────────── */
const texto = (v: any, max: number): string => String(v ?? '').replace(/\r\n/g, '\n').trim().slice(0, max);
const linea = (v: any, max: number): string => texto(v, max * 2).replace(/\s+/g, ' ').slice(0, max);
const RE_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type FilaActividad = {
  titulo: string; tipo: string; estado: string; fecha_inicio: string; fecha_fin: string;
  hora_inicio: string | null; hora_fin: string | null; lugar: string | null;
  responsable_email: string | null; participantes: string | null; detalle: string | null;
};

export function leerActividad(body: any): { error: string } | { fila: FilaActividad } {
  const titulo = linea(body?.titulo, 160);
  if (titulo.length < 3) return { error: 'Escribe el título de la actividad.' };
  const tipo = String(body?.tipo || 'grabacion');
  if (!TIPOS.includes(tipo)) return { error: 'Elige el tipo de actividad.' };
  const estado = String(body?.estado || 'planificada');
  if (!ESTADOS.includes(estado)) return { error: 'El estado de la actividad no es válido.' };

  const inicio = fechaValida(body?.fecha_inicio);
  if (!inicio) return { error: 'Falta la fecha de la actividad.' };
  const fin = body?.fecha_fin ? fechaValida(body.fecha_fin) : inicio;
  if (!fin) return { error: 'La fecha de término no es válida.' };
  if (fin < inicio) return { error: 'La fecha de término es anterior a la de inicio.' };
  if (diasEntre(inicio, fin) >= MAX_DIAS_RANGO) return { error: `Una actividad puede durar hasta ${MAX_DIAS_RANGO} días: revisa las fechas.` };

  const horaInicio = horaValida(body?.hora_inicio);
  const horaFin = horaValida(body?.hora_fin);
  if (body?.hora_inicio && !horaInicio) return { error: 'La hora de inicio no es válida.' };
  if (body?.hora_fin && !horaFin) return { error: 'La hora de término no es válida.' };
  if (horaFin && !horaInicio) return { error: 'Falta la hora de inicio.' };
  if (horaInicio && horaFin && horaFin <= horaInicio) return { error: 'La hora de término debe ser posterior a la de inicio.' };

  const responsable = String(body?.responsable_email || '').trim().toLowerCase();
  if (responsable && !RE_EMAIL.test(responsable)) return { error: 'El responsable no es válido.' };
  return {
    fila: {
      titulo, tipo, estado, fecha_inicio: inicio, fecha_fin: fin,
      hora_inicio: horaInicio, hora_fin: horaFin,
      lugar: linea(body?.lugar, 200) || null,
      responsable_email: responsable || null,
      participantes: linea(body?.participantes, 300) || null,
      detalle: texto(body?.detalle, 3000) || null,
    },
  };
}

export type FilaPauta = { hora: string | null; titulo: string; detalle: string | null };

export function leerPauta(body: any): { error: string } | { fila: FilaPauta } {
  const titulo = linea(body?.titulo, 200);
  if (!titulo) return { error: 'Escribe qué se graba en este punto de la pauta.' };
  const hora = horaValida(body?.hora);
  if (body?.hora && !hora) return { error: 'La hora no es válida.' };
  return { fila: { hora, titulo, detalle: texto(body?.detalle, 2000) || null } };
}

/* Primero lo que tiene hora, en orden; después el resto, como se fue anotando. */
export function ordenarPauta<T extends { id: any; hora?: any }>(filas: T[]): T[] {
  return [...(filas || [])].sort((a, b) => String(a.hora || '99').localeCompare(String(b.hora || '99')) || Number(a.id) - Number(b.id));
}

export function leerEnlace(body: any): { error: string } | { fila: { url: string; nombre: string } } {
  let crudo = String(body?.url || '').trim();
  if (crudo && !/^[a-z][a-z0-9+.-]*:/i.test(crudo)) crudo = `https://${crudo}`;
  let url: URL;
  try {
    url = new URL(crudo);
  } catch {
    return { error: 'El enlace no es válido.' };
  }
  if (!['http:', 'https:'].includes(url.protocol) || !url.hostname.includes('.') || url.href.length > 2000) return { error: 'El enlace no es válido.' };
  return { fila: { url: url.href, nombre: linea(body?.nombre, 160) || url.hostname.replace(/^www\./, '') } };
}

export function validarArchivo(a: { nombre: any; bytes: any }): { error: string } | { extension: string; tipo: string } {
  const extension = extensionDe(a?.nombre);
  const tipo = TIPO_POR_EXTENSION[extension];
  if (!tipo) return { error: 'Ese tipo de archivo no se puede subir: usa imágenes, PDF, Word, Excel, PowerPoint, audio o un video corto.' };
  const bytes = Number(a?.bytes) || 0;
  if (bytes <= 0) return { error: 'El archivo está vacío.' };
  if (bytes > MAX_ARCHIVO_BYTES) return { error: 'El archivo supera los 20 MB. Si es un video, súbelo a Drive y agrega el enlace.' };
  return { extension, tipo };
}

/* ── Resumen de cada día para el calendario ───────────────────────────────── */
export type ResumenDia = { pauta: number; pauta_lista: number; archivos: number; observaciones: boolean };

export function resumenPorDia(pauta: any[], archivos: any[], dias: any[]): Record<string, ResumenDia> {
  const r: Record<string, ResumenDia> = {};
  const de = (fecha: any) => (r[String(fecha).slice(0, 10)] ||= { pauta: 0, pauta_lista: 0, archivos: 0, observaciones: false });
  for (const p of pauta || []) {
    de(p.fecha).pauta += 1;
    if (p.listo) de(p.fecha).pauta_lista += 1;
  }
  for (const a of archivos || []) de(a.fecha).archivos += 1;
  for (const d of dias || []) if (String(d.observaciones || '').trim()) de(d.fecha).observaciones = true;
  return r;
}

/* ── Cambiar una actividad de fecha ───────────────────────────────────────────
   La pauta, las observaciones y las imágenes son del DÍA. Al correr una
   actividad se pueden llevar a la fecha nueva, menos las de los días que
   comparte con otra actividad: ahí no se sabe de cuál son, y se quedan. */
type Rango = { fecha_inicio: any; fecha_fin: any };
const corta = (v: any) => String(v).slice(0, 10);

export function diasQueSeMueven(antes: Rango, inicioNuevo: string, otras: Rango[]): { dias: string[]; quedan: string[]; delta: number } {
  const delta = diasEntre(corta(antes.fecha_inicio), inicioNuevo);
  if (!delta) return { dias: [], quedan: [], delta: 0 };
  const dias: string[] = [];
  const quedan: string[] = [];
  for (const d of diasDelRango(corta(antes.fecha_inicio), corta(antes.fecha_fin))) {
    const compartido = (otras || []).some((o) => corta(o.fecha_inicio) <= d && corta(o.fecha_fin) >= d);
    (compartido ? quedan : dias).push(d);
  }
  return { dias, quedan, delta };
}

/* Observaciones de cada fecha después del movimiento (solo las que cambian). Si
   el día de llegada ya tenía las suyas, se conservan y las otras van debajo. */
export function moverObservaciones(filas: { fecha: any; observaciones: any }[], dias: string[], delta: number): { fecha: string; observaciones: string | null }[] {
  const antes = new Map((filas || []).map((f) => [corta(f.fecha), String(f.observaciones || '').trim()]));
  const despues = new Map(antes);
  for (const d of dias) despues.set(d, '');
  for (const d of dias) {
    const llega = antes.get(d);
    if (!llega) continue;
    const destino = sumarDias(d, delta);
    const ya = despues.get(destino);
    despues.set(destino, ya ? `${ya}\n\n${llega}` : llega);
  }
  return [...despues.entries()]
    .filter(([f, o]) => (antes.get(f) || '') !== o)
    .map(([fecha, o]) => ({ fecha, observaciones: o || null }));
}
