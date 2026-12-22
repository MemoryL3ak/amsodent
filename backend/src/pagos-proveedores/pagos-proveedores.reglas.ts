/* ── Pagos a proveedores: reglas puras (2026-12-03) ──────────────────────────
   Pedido de Ariel: «Módulo para generar pago a proveedores. Esto debe estar en
   el módulo de “Abastecimiento”. La notificación debe llegarle a Ruth y
   Damaris. El modelo debe seguir un timeline de actividades con las columnas:
   Solicitudes/Pendientes, En gestión, Resueltas».

   Acá va lo que no necesita base de datos, para poder probarlo: estados y
   catálogos, quiénes gestionan los pagos, qué transición se permite, quién ve
   qué, cómo se limpia lo que llega de la pantalla, a quién se avisa y con qué
   texto. */

export const MIGRACION_PAGOS =
  'Falta aplicar la migración 20261203_pagos_proveedores.sql en Supabase (módulo Pagos a proveedores).';

/* Las tres columnas del tablero, en su orden. La clave es lo que se guarda. */
export const ESTADOS = [
  { clave: 'pendiente', nombre: 'Pendiente' },
  { clave: 'en_gestion', nombre: 'En gestión' },
  { clave: 'resuelta', nombre: 'Resuelta' },
] as const;

/* Cómo terminó una solicitud resuelta. */
export const RESULTADOS = [
  { clave: 'pagada', nombre: 'Pagada' },
  { clave: 'rechazada', nombre: 'Rechazada' },
] as const;

export const TIPOS_DOCUMENTO = [
  { clave: 'factura', nombre: 'Factura' },
  { clave: 'boleta', nombre: 'Boleta' },
  { clave: 'orden_compra', nombre: 'Orden de compra' },
  { clave: 'otro', nombre: 'Otro' },
] as const;

export const MEDIOS_PAGO = [
  { clave: 'transferencia', nombre: 'Transferencia' },
  { clave: 'cheque', nombre: 'Cheque' },
  { clave: 'efectivo', nombre: 'Efectivo' },
  { clave: 'tarjeta', nombre: 'Tarjeta' },
  { clave: 'otro', nombre: 'Otro' },
] as const;

export const PRIORIDADES = [
  { clave: 'normal', nombre: 'Normal' },
  { clave: 'urgente', nombre: 'Urgente' },
] as const;

/* Lo que puede aparecer en el timeline de una solicitud. */
export const TIPOS_ACTIVIDAD = [
  { clave: 'creada', nombre: 'Solicitud creada' },
  { clave: 'comentario', nombre: 'Comentario' },
  { clave: 'tomada', nombre: 'Tomada: en gestión' },
  { clave: 'pago', nombre: 'Pago registrado' },
  { clave: 'rechazo', nombre: 'Solicitud rechazada' },
  { clave: 'reapertura', nombre: 'Solicitud reabierta' },
] as const;

export type Estado = (typeof ESTADOS)[number]['clave'];
export type Resultado = (typeof RESULTADOS)[number]['clave'];
export type TipoDocumento = (typeof TIPOS_DOCUMENTO)[number]['clave'];
export type MedioPago = (typeof MEDIOS_PAGO)[number]['clave'];
export type Prioridad = (typeof PRIORIDADES)[number]['clave'];
export type TipoActividad = (typeof TIPOS_ACTIVIDAD)[number]['clave'];

export const CONCEPTO_MIN = 3;
export const CONCEPTO_MAX = 500;
export const DETALLE_MAX = 1500;
export const PROVEEDOR_MAX = 160;
/* Tope de un pago: 9.999.999.999 pesos (un cero de más no pasa inadvertido). */
export const MONTO_MAX = 9_999_999_999;
export const ARCHIVO_MAX_BYTES = 10 * 1024 * 1024;
/* (2026-12-22) Archivos de respaldo que admite una solicitud nueva. */
export const RESPALDOS_MAX = 10;
/* PDF, imagen o Excel. */
export const EXTENSIONES_ARCHIVO = ['pdf', 'png', 'jpg', 'jpeg', 'webp', 'xls', 'xlsx'];

export const TIPO_AVISO_SOLICITUD = 'pago_proveedor_solicitud';
export const TIPO_AVISO_ESTADO = 'pago_proveedor_estado';

const RE_EMAIL = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/;
const RE_FECHA = /^(\d{4})-(\d{2})-(\d{2})$/;

const nombreDe = (lista: readonly { clave: string; nombre: string }[], v: any) =>
  lista.find((x) => x.clave === v)?.nombre || String(v || '');

export const esEstado = (v: any): v is Estado => ESTADOS.some((e) => e.clave === v);
export const esResultado = (v: any): v is Resultado => RESULTADOS.some((e) => e.clave === v);
export const esTipoDocumento = (v: any): v is TipoDocumento => TIPOS_DOCUMENTO.some((e) => e.clave === v);
export const esMedioPago = (v: any): v is MedioPago => MEDIOS_PAGO.some((e) => e.clave === v);
export const nombreEstado = (v: any) => nombreDe(ESTADOS, v);
export const nombreResultado = (v: any) => nombreDe(RESULTADOS, v);
export const nombreTipoDocumento = (v: any) => nombreDe(TIPOS_DOCUMENTO, v);
export const nombreMedioPago = (v: any) => nombreDe(MEDIOS_PAGO, v);
export const nombreActividad = (v: any) => nombreDe(TIPOS_ACTIVIDAD, v);

/* Correo en minúsculas si tiene forma de correo; si no, null. */
export function correoValido(v: any): string | null {
  const c = String(v ?? '').trim().toLowerCase();
  return RE_EMAIL.test(c) ? c : null;
}

/* ── Gestores ───────────────────────────────────────────────────────────────
   Quienes gestionan los pagos y reciben los avisos: Ruth Fernández y Damaris
   Alarcón. Se pueden cambiar con PAGOS_PROVEEDORES_GESTORES (correos separados
   por coma) sin tocar el código, igual que CAJA_USUARIO. */
export const GESTORES_POR_DEFECTO = ['admin@amsodentmedical.cl', 'damarisalarcon39@gmail.com'];

export function gestoresPagos(crudo: any = process.env.PAGOS_PROVEEDORES_GESTORES): string[] {
  const deVariable = String(crudo ?? '')
    .split(/[,;\s]+/)
    .map((c) => correoValido(c))
    .filter((c): c is string => !!c);
  return [...new Set(deVariable.length ? deVariable : GESTORES_POR_DEFECTO)];
}

export type UsuarioPp = { email: string; esAdmin: boolean };

/* Gestor = está en la lista de gestores, o es administrador. */
export function esGestor(u: UsuarioPp, gestores: string[] = gestoresPagos()): boolean {
  if (u?.esAdmin) return true;
  const yo = correoValido(u?.email);
  return !!yo && gestores.includes(yo);
}

/* ── Quién ve qué ───────────────────────────────────────────────────────────
   El gestor ve todas las solicitudes; el resto, solo las que solicitó. */
export function puedeVer(pago: { solicitada_por?: string | null }, u: UsuarioPp, gestores: string[] = gestoresPagos()): boolean {
  if (esGestor(u, gestores)) return true;
  const yo = correoValido(u?.email);
  return !!yo && yo === correoValido(pago?.solicitada_por);
}

/* ── Eliminar una actividad del timeline (2026-12-10) ──────────────────────
   Pedido de Ariel: «en pago a proveedores agrega un botón en cada actividad
   para eliminar». Quienes gestionan los pagos (Ruth, Damaris, administración)
   eliminan cualquiera; el resto, solo sus propios comentarios. Eliminar una
   actividad de estado (tomada, pago, rechazo…) solo la quita del timeline:
   el estado de la solicitud no cambia. */
export function puedeEliminarActividad(
  act: { tipo?: string | null; usuario_email?: string | null },
  u: UsuarioPp,
  gestores: string[] = gestoresPagos(),
): boolean {
  if (esGestor(u, gestores)) return true;
  const yo = correoValido(u?.email);
  return !!yo && act?.tipo === 'comentario' && yo === correoValido(act?.usuario_email);
}

/* (2026-12-10) Eliminar la solicitud completa (con su timeline y archivos):
   quien gestiona los pagos (y administración) cualquiera; quien la pidió, la
   suya mientras siga «Pendiente» (nadie la ha tomado). */
export function puedeEliminarPago(
  pago: { estado?: string | null; solicitada_por?: string | null },
  u: UsuarioPp,
  gestores: string[] = gestoresPagos(),
): boolean {
  if (esGestor(u, gestores)) return true;
  const yo = correoValido(u?.email);
  return !!yo && pago?.estado === 'pendiente' && yo === correoValido(pago?.solicitada_por);
}

/* ── Estados ────────────────────────────────────────────────────────────────
   pendiente → en_gestion (un gestor la toma) → resuelta (pagada | rechazada).
   Se puede resolver sin haberla tomado y una resuelta se puede reabrir: vuelve
   a «en gestión». Nada vuelve a «pendiente». */
export const TRANSICIONES: Record<Estado, Estado[]> = {
  pendiente: ['en_gestion', 'resuelta'],
  en_gestion: ['resuelta'],
  resuelta: ['en_gestion'],
};

export function puedeTransicionar(desde: any, hasta: any): boolean {
  return esEstado(desde) && esEstado(hasta) && TRANSICIONES[desde].includes(hasta);
}

export const esAbierta = (estado: any) => estado === 'pendiente' || estado === 'en_gestion';

/* ── Fechas y montos ──────────────────────────────────────────────────────── */

/* «2026-12-10» si es una fecha de calendario real; si no, null. */
export function fechaValida(v: any): string | null {
  const s = String(v ?? '').trim().slice(0, 10);
  const m = RE_FECHA.exec(s);
  if (!m) return null;
  const [a, mes, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const f = new Date(Date.UTC(a, mes - 1, d));
  return f.getUTCFullYear() === a && f.getUTCMonth() === mes - 1 && f.getUTCDate() === d && a >= 2000 && a <= 2100 ? s : null;
}

/* 2026-12-10 → 10-12-2026 (para mostrar). */
export function fechaCorta(iso: any): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
  return m ? `${m[3]}-${m[2]}-${m[1]}` : '';
}

/* La fecha de hoy en Chile (AAAA-MM-DD): el servidor corre en UTC. */
export function hoyChile(ahora: Date = new Date()): string {
  const partes = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(ahora);
  const de = (t: string) => partes.find((p) => p.type === t)?.value || '';
  return `${de('year')}-${de('month')}-${de('day')}`;
}

/* Monto en pesos: acepta 1234567, «1234567» o «$1.234.567» (los puntos son
   separador de miles). Devuelve el entero, o null si no es un monto mayor que
   cero dentro del tope. */
export function limpiarMonto(v: any): number | null {
  if (typeof v === 'number') return Number.isFinite(v) && v >= 1 && v <= MONTO_MAX ? Math.round(v) : null;
  const s = String(v ?? '').trim();
  if (!s || !/^\$?\s*\d[\d.\s]*(,\d+)?$/.test(s)) return null;
  const [entero, decimal = ''] = s.replace(/[$\s.]/g, '').split(',');
  const n = Math.round(Number(`${entero}.${decimal || '0'}`));
  return Number.isFinite(n) && n >= 1 && n <= MONTO_MAX ? n : null;
}

/* 1234567 → $1.234.567 (sin depender del idioma del servidor). */
export function formatearMonto(n: any): string {
  const v = Math.round(Number(n) || 0);
  return `${v < 0 ? '-' : ''}$${String(Math.abs(v)).replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;
}

const texto = (v: any, max: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const parrafo = (v: any) => String(v ?? '').replace(/\r\n/g, '\n').trim();
const entero = (v: any): number | null => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
};

/* ── Validación de una solicitud nueva ──────────────────────────────────────
   Llega como formulario (multipart): todo son textos. El proveedor es uno del
   catálogo (proveedor_id; el servicio completa nombre y RUT) u «otro», escrito
   a mano. */
export type NuevaSolicitud = {
  proveedor_id: number | null;
  proveedor_nombre: string | null;
  proveedor_rut: string | null;
  concepto: string;
  monto: number;
  documento_tipo: TipoDocumento | null;
  documento_numero: string | null;
  fecha_vencimiento: string | null;
  prioridad: Prioridad;
  orden_compra_id: number | null;
};

export function validarNueva(body: any): { error: string } | { datos: NuevaSolicitud } {
  const proveedor_id = entero(body?.proveedor_id);
  const proveedor_nombre = texto(body?.proveedor_nombre, PROVEEDOR_MAX) || null;
  if (!proveedor_id && (!proveedor_nombre || proveedor_nombre.length < 2)) return { error: 'Elige el proveedor o escribe su nombre.' };
  const concepto = parrafo(body?.concepto);
  if (concepto.length < CONCEPTO_MIN) return { error: 'Escribe el concepto del pago (qué se paga).' };
  if (concepto.length > CONCEPTO_MAX) return { error: `El concepto no puede pasar de ${CONCEPTO_MAX} caracteres.` };
  const monto = limpiarMonto(body?.monto);
  if (!monto) return { error: 'Indica el monto a pagar, en pesos y mayor que cero.' };
  const tipoCrudo = String(body?.documento_tipo ?? '').trim();
  if (tipoCrudo && !esTipoDocumento(tipoCrudo)) return { error: 'El tipo de documento no es válido.' };
  const documento_numero = texto(body?.documento_numero, 40) || null;
  if (documento_numero && !tipoCrudo) return { error: 'Indica el tipo del documento (factura, boleta, orden de compra u otro).' };
  const vencimientoCrudo = String(body?.fecha_vencimiento ?? '').trim();
  const fecha_vencimiento = vencimientoCrudo ? fechaValida(vencimientoCrudo) : null;
  if (vencimientoCrudo && !fecha_vencimiento) return { error: 'La fecha de vencimiento no es válida.' };
  return {
    datos: {
      proveedor_id,
      proveedor_nombre,
      proveedor_rut: texto(body?.proveedor_rut, 20) || null,
      concepto,
      monto,
      documento_tipo: (tipoCrudo as TipoDocumento) || null,
      documento_numero,
      fecha_vencimiento,
      prioridad: body?.prioridad === 'urgente' ? 'urgente' : 'normal',
      orden_compra_id: entero(body?.orden_compra_id),
    },
  };
}

/* ── Resolver ───────────────────────────────────────────────────────────────
   Pagada: exige la fecha del pago (no puede ser futura) y el medio; el número
   de comprobante y el comentario son opcionales. */
export type DatosPago = { fecha_pago: string; medio_pago: MedioPago; comprobante_numero: string | null; comentario: string | null };

export function validarPago(body: any, hoy: string = hoyChile()): { error: string } | { datos: DatosPago } {
  const fecha_pago = fechaValida(body?.fecha_pago);
  if (!fecha_pago) return { error: 'Indica la fecha en que se hizo el pago.' };
  if (fecha_pago > hoy) return { error: 'La fecha del pago no puede ser futura: registra el pago cuando esté hecho.' };
  if (!esMedioPago(body?.medio_pago)) return { error: 'Elige el medio de pago.' };
  const comentario = parrafo(body?.comentario);
  if (comentario.length > DETALLE_MAX) return { error: `El comentario no puede pasar de ${DETALLE_MAX} caracteres.` };
  return { datos: { fecha_pago, medio_pago: body.medio_pago, comprobante_numero: texto(body?.comprobante_numero, 60) || null, comentario: comentario || null } };
}

/* Rechazada: exige el motivo. */
export function validarRechazo(body: any): { error: string } | { motivo: string } {
  const motivo = parrafo(body?.motivo);
  if (motivo.length < 3) return { error: 'Escribe el motivo del rechazo.' };
  if (motivo.length > DETALLE_MAX) return { error: `El motivo no puede pasar de ${DETALLE_MAX} caracteres.` };
  return { motivo };
}

/* Comentario del timeline: con texto, o solo con un archivo adjunto. */
export function validarComentario(body: any, conArchivo: boolean): { error: string } | { detalle: string | null } {
  const detalle = parrafo(body?.detalle);
  if (detalle.length > DETALLE_MAX) return { error: `El comentario no puede pasar de ${DETALLE_MAX} caracteres.` };
  if (detalle.length < 2 && !conArchivo) return { error: 'Escribe el comentario o adjunta un archivo.' };
  return { detalle: detalle || null };
}

/* Archivo adjunto (respaldo, comprobante o adjunto de un comentario). */
export function validarArchivo(a: { nombre: any; bytes: any }): { error: string } | { extension: string } {
  const nombre = String(a?.nombre || '');
  const extension = nombre.includes('.') ? (nombre.split('.').pop() || '').toLowerCase() : '';
  if (!EXTENSIONES_ARCHIVO.includes(extension)) return { error: `El archivo debe ser PDF, imagen o Excel (${EXTENSIONES_ARCHIVO.join(', ')}).` };
  const bytes = Number(a?.bytes) || 0;
  if (bytes <= 0) return { error: 'El archivo está vacío.' };
  if (bytes > ARCHIVO_MAX_BYTES) return { error: 'El archivo supera los 10 MB.' };
  return { extension };
}

/* (2026-12-22) Todos los archivos de una actividad, en orden: el principal
   (archivo_path) y los de `archivos_extra`. Su posición en esta lista es la que
   pide la pantalla al descargar. */
export type ArchivoActividad = { archivo_path: string; archivo_nombre: string };

export function archivosDeActividad(a: any): ArchivoActividad[] {
  const extra = Array.isArray(a?.archivos_extra) ? a.archivos_extra : [];
  return [{ path: a?.archivo_path, nombre: a?.archivo_nombre }, ...extra]
    .filter((x: any) => typeof x?.path === 'string' && x.path)
    .map((x: any) => ({ archivo_path: x.path, archivo_nombre: String(x.nombre || '').trim() || 'archivo' }));
}

/* Lo que queda escrito en el timeline al registrar el pago: los datos del pago
   se guardan también ahí, porque reabrir la solicitud los limpia de la ficha. */
export function detallePago(d: DatosPago): string {
  const base = `Pagada el ${fechaCorta(d.fecha_pago)} por ${nombreMedioPago(d.medio_pago).toLowerCase()}${d.comprobante_numero ? ` · comprobante N° ${d.comprobante_numero}` : ''}.`;
  return d.comentario ? `${base}\n${d.comentario}` : base;
}

/* ── A quién se avisa ─────────────────────────────────────────────────────── */

const sinMi = (correos: (string | null | undefined)[], actor: any): string[] => {
  const yo = correoValido(actor);
  return [...new Set(correos.map((c) => correoValido(c)).filter((c): c is string => !!c && c !== yo))];
};

/* Solicitud nueva: a todos los gestores, salvo quien la crea. */
export function destinatariosNueva(creador: any, gestores: string[] = gestoresPagos()): string[] {
  return sinMi(gestores, creador);
}

/* Tomar, pagar, rechazar o reabrir: a quien la solicitó, si no es quien lo hace. */
export function destinatariosEstado(pago: { solicitada_por?: string | null }, actor: any): string[] {
  return sinMi([pago?.solicitada_por], actor);
}

/* Comentario: si comenta quien la solicitó, a los gestores (o solo a su
   responsable si ya la tomaron); si comenta otra persona —un gestor—, a quien
   la solicitó. `tipo` es el tipo de aviso que corresponde. */
export function destinatariosComentario(
  pago: { solicitada_por?: string | null; responsable_email?: string | null },
  actor: any,
  gestores: string[] = gestoresPagos(),
): { tipo: typeof TIPO_AVISO_SOLICITUD | typeof TIPO_AVISO_ESTADO; destinos: string[] } {
  const yo = correoValido(actor);
  const solicitante = correoValido(pago?.solicitada_por);
  if (yo && yo === solicitante) {
    const responsable = correoValido(pago?.responsable_email);
    return { tipo: TIPO_AVISO_SOLICITUD, destinos: sinMi(responsable ? [responsable] : gestores, yo) };
  }
  return { tipo: TIPO_AVISO_ESTADO, destinos: sinMi([solicitante], yo) };
}

/* ── Textos de los avisos (máx. 300 caracteres) ───────────────────────────── */
type PagoAviso = { id: number; proveedor_nombre?: string | null; monto?: any; concepto?: string | null; fecha_vencimiento?: string | null; prioridad?: string | null };

const proveedorDe = (p: PagoAviso) => texto(p.proveedor_nombre, 80) || 'un proveedor';
const sinPuntoFinal = (s: any) => texto(s, 400).replace(/[.\s]+$/, '');
const recortar = (s: string) => (s.length > 300 ? `${s.slice(0, 299)}…` : s);

export function mensajeAvisoNueva(p: PagoAviso): string {
  const vence = p.fecha_vencimiento && fechaCorta(p.fecha_vencimiento) ? ` (vence el ${fechaCorta(p.fecha_vencimiento)})` : '';
  const urgente = p.prioridad === 'urgente' ? ' URGENTE' : '';
  return recortar(`Solicitud de pago${urgente} N° ${p.id} a ${proveedorDe(p)} por ${formatearMonto(p.monto)}${vence}: ${sinPuntoFinal(p.concepto)}.`);
}

export type EventoEstado = 'tomada' | 'pagada' | 'rechazada' | 'reabierta';

export function mensajeAvisoEstado(p: PagoAviso, a: { evento: EventoEstado; actorNombre?: string | null; detalle?: string | null }): string {
  const base = `solicitud de pago N° ${p.id} a ${proveedorDe(p)} por ${formatearMonto(p.monto)}`;
  const quien = texto(a.actorNombre, 60);
  const detalle = sinPuntoFinal(a.detalle);
  if (a.evento === 'tomada') return recortar(`${quien || 'Finanzas'} tomó tu ${base}: quedó en gestión.`);
  if (a.evento === 'pagada') return recortar(`Tu ${base} fue pagada${detalle ? ` (${detalle})` : ''}.`);
  if (a.evento === 'rechazada') return recortar(`Tu ${base} fue rechazada${detalle ? `: ${detalle}` : ''}.`);
  return recortar(`Tu ${base} se reabrió: volvió a «En gestión»${detalle ? ` (${detalle})` : ''}.`);
}

/* `paraSolicitante`: el comentario es de un gestor y lo lee quien la solicitó. */
export function mensajeAvisoComentario(p: PagoAviso, a: { actorNombre?: string | null; detalle?: string | null; paraSolicitante: boolean; conArchivo?: boolean }): string {
  const quien = texto(a.actorNombre, 60) || 'Alguien';
  const cual = a.paraSolicitante ? 'tu solicitud' : 'la solicitud';
  const dicho = sinPuntoFinal(a.detalle) || (a.conArchivo ? 'adjuntó un archivo' : '');
  return recortar(`${quien} comentó ${cual} de pago N° ${p.id} a ${proveedorDe(p)} (${formatearMonto(p.monto)})${dicho ? `: ${dicho}` : ''}.`);
}

/* ¿El error de Supabase es porque la tabla (o una columna) no existe todavía? */
export function sinTabla(error: any): boolean {
  return /(schema cache|does not exist|not find|PGRST205|PGRST204|42P01|42703)/i.test(`${error?.code} ${error?.message}`);
}
