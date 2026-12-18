import { ContactoFlujo, Embudo, PASOS, Paso, SEGUIMIENTOS, nombrePaso, nombreResultado, nombreSeguimiento, telefonoWhatsapp } from './campanas-flujo';

/* ── Fin del ciclo de una campaña: asignar a ejecutivo y embudo de resultados
   (2026-12-17) ──────────────────────────────────────────────────────────────
   Pedido de Ariel: «Cuando finaliza el ciclo de campaña (Mailing, wsp,
   llamada, etc), debe dar la opción de asignar a ejecutivo. Debe levantar una
   alerta/notificación. Generar propuesta de embudo de campaña/resultados.»

   Tres cosas, todas sin base de datos para poder probarlas:
     · quiénes son los ejecutivos a los que se puede asignar (el equipo
       comercial por rol, la misma regla que el embudo comercial);
     · los avisos: al ejecutivo cuando le asignan contactos y a quien creó la
       campaña cuando ya no queda nadie en curso;
     · el embudo de resultados: de los contactos de la campaña, a cuántos les
       llegó el correo, cuántos respondieron, cuántos quedaron a cargo de un
       ejecutivo y en qué terminaron (contactado → cotizó → compró).
   Las columnas vienen de la migración 20261218_campanas_flujo_asignacion.sql. */

export const MIGRACION_ASIGNACION =
  'Falta aplicar la migración 20261218_campanas_flujo_asignacion.sql en Supabase: sin ella no se pueden asignar contactos a un ejecutivo ni registrar su seguimiento.';

export const TIPO_ASIGNADA = 'campana_asignada';
export const TIPO_CICLO = 'campana_ciclo_terminado';

/* ── Ejecutivos ──────────────────────────────────────────────────────────── */

/** Roles del equipo comercial (espejo de ROLES_VENTA en src/components/panel/useEmbudoComercial.js). */
export const ROLES_EJECUTIVO = ['ventas', 'ventas_especial', 'jefe_ventas', 'jefe_ventas_especial'];
/** Venden aunque su rol no sea de venta (espejo de src/constants/vendedores.js). */
export const EJECUTIVOS_SIEMPRE = ['diego.cruz@bvan.cl'];

export interface Ejecutivo {
  email: string;
  nombre: string;
}

const correo = (v: any) => String(v ?? '').trim().toLowerCase();
const RE_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** El equipo comercial, por nombre: perfiles con rol de venta (más las excepciones), con correo y sin desactivar. */
export function ejecutivosDe(perfiles: any[], siempre: string[] = EJECUTIVOS_SIEMPRE): Ejecutivo[] {
  const fijos = new Set(siempre.map(correo));
  const vistos = new Set<string>();
  const lista: Ejecutivo[] = [];
  for (const p of perfiles || []) {
    const email = correo(p?.email);
    if (!RE_EMAIL.test(email) || vistos.has(email)) continue;
    if (p?.activo === false || p?.deshabilitado === true) continue;
    const rol = String(p?.rol || '').trim().toLowerCase();
    if (!ROLES_EJECUTIVO.includes(rol) && !fijos.has(email)) continue;
    vistos.add(email);
    lista.push({ email, nombre: String(p?.nombre || '').replace(/\s+/g, ' ').trim() || email });
  }
  return lista.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
}

/* ── Cómo terminó un contacto ────────────────────────────────────────────── */

/** «Respondió por WhatsApp», «Interesado (llamada)», «Sin respuesta»… para el aviso y la pantalla del ejecutivo. */
export function comoTermino(c: Pick<ContactoFlujo, 'estado' | 'resultado' | 'respondio_en' | 'paso'>): string {
  if (c.estado === 'respondio') {
    if (c.resultado === 'interesado') return 'Interesado (llamada)';
    const en = nombrePaso(c.respondio_en || c.paso);
    return en ? `Respondió por ${en}` : 'Respondió';
  }
  if (c.estado === 'cerrado') return nombreResultado(c.resultado) || 'Cerrado sin respuesta';
  return `En curso (${nombrePaso(c.paso)})`;
}

/* ── Avisos ──────────────────────────────────────────────────────────────── */

export interface Aviso {
  destinos: string[];
  tipo: string;
  mensaje: string;
  link: string;
  metadata: Record<string, any>;
}

const quienEs = (c: Pick<ContactoFlujo, 'nombre' | 'email'>) => (c.nombre ? `${c.nombre} (${c.email})` : c.email);

/**
 * Aviso al ejecutivo al que le asignaron contactos (uno por asignación, no uno
 * por contacto). null si se los asignó a sí mismo: no necesita que le avisen.
 */
export function avisoAsignacion(
  camp: { id: number; nombre: string },
  ejecutivo: Ejecutivo,
  contactos: ContactoFlujo[],
  por: { email: string | null; nombre?: string | null },
  nota?: string | null,
): Aviso | null {
  const destino = correo(ejecutivo.email);
  if (!destino || !contactos.length || destino === correo(por.email)) return null;
  const quien = String(por.nombre || '').trim() || correo(por.email);
  const primero = contactos[0];
  const de = quien ? `${quien} te asignó` : 'Te asignaron';
  const mensaje =
    contactos.length === 1
      ? `${de} un contacto de la campaña «${camp.nombre}»: ${quienEs(primero)} · ${comoTermino(primero)}.`
      : `${de} ${contactos.length} contactos de la campaña «${camp.nombre}» (entre ellos ${quienEs(primero)}).`;
  return {
    destinos: [destino],
    tipo: TIPO_ASIGNADA,
    mensaje: mensaje.slice(0, 400),
    link: `/contactos-campana?campana=${Number(camp.id)}`,
    metadata: {
      campana_id: Number(camp.id),
      campana: camp.nombre,
      total: contactos.length,
      contacto: primero.nombre || primero.email,
      telefono: primero.telefono || null,
      como_termino: contactos.length === 1 ? comoTermino(primero) : null,
      contactos: contactos.map((c) => Number(c.id)).slice(0, 50),
      por: correo(por.email) || null,
      por_nombre: quien || null,
      nota: String(nota || '').trim().slice(0, 300) || null,
    },
  };
}

/** Aviso a quien lleva la campaña: ya no queda nadie en curso, toca asignar. */
export function avisoCicloTerminado(camp: { id: number; nombre: string; creado_por?: string | null; whatsapp_auto_por?: string | null }, e: Embudo): Aviso | null {
  const destinos = [...new Set([camp.creado_por, camp.whatsapp_auto_por].map(correo).filter((x) => RE_EMAIL.test(x)))];
  if (!destinos.length || !e.terminado) return null;
  const partes = [`${e.respondieron} respondi${e.respondieron === 1 ? 'ó' : 'eron'}${e.tasa_respuesta == null ? '' : ` (${e.tasa_respuesta} %)`}`, `${e.cerrados} sin respuesta`];
  const falta = e.respondieron_sin_asignar;
  const cierre = falta > 0 ? ` Asigna ${falta === 1 ? 'el contacto que respondió' : `los ${falta} que respondieron`} a un ejecutivo.` : e.respondieron > 0 ? ' Los que respondieron ya tienen ejecutivo.' : '';
  return {
    destinos,
    tipo: TIPO_CICLO,
    mensaje: `La campaña «${camp.nombre}» terminó su ciclo: ${partes.join(' y ')} de ${e.total} contacto${e.total === 1 ? '' : 's'}.${cierre}`,
    link: `/comunidad-registros?vista=flujo&campana=${Number(camp.id)}`,
    metadata: { campana_id: Number(camp.id), campana: camp.nombre, total: e.total, respondieron: e.respondieron, cerrados: e.cerrados, sin_asignar: falta, tasa_respuesta: e.tasa_respuesta },
  };
}

/* ── Embudo de resultados ────────────────────────────────────────────────── */

export interface EtapaResultado {
  clave: string;
  nombre: string;
  n: number;
  /** Qué cuenta la etapa, en palabras corrientes. */
  ayuda: string;
  /**
   * Etapa contra la que se mide su conversión (null en la primera). No siempre
   * es la anterior: «Respondieron» se compara con los correos entregados, no
   * con las aperturas, que son aproximadas (se puede responder sin «abrir»).
   */
  de: string | null;
}

export interface FilaEjecutivo {
  email: string;
  nombre: string;
  asignados: number;
  sin_gestion: number;
  contactados: number;
  cotizaron: number;
  compraron: number;
  descartados: number;
}

export interface Resultados {
  etapas: EtapaResultado[];
  /** Respondieron, según el paso en que lo hicieron. */
  por_canal: { clave: Paso; nombre: string; n: number }[];
  /** Lo que hizo el equipo: a cuántos se les escribió por WhatsApp y a cuántos se les llamó. */
  gestiones: { whatsapp: number; llamadas: number };
  /** Cerrados sin respuesta, por motivo (de más a menos). */
  cierres: { clave: string; nombre: string; n: number }[];
  por_ejecutivo: FilaEjecutivo[];
}

export interface CorreoDe {
  abierto_at?: string | null;
  fallo?: string | null;
}

type ContactoResultado = Pick<
  ContactoFlujo,
  'email' | 'paso' | 'estado' | 'resultado' | 'respondio_en' | 'whatsapp_enviado_at' | 'llamada_at' | 'asignado_a' | 'asignado_nombre' | 'seguimiento'
>;

/**
 * El embudo de resultados de una campaña. Cada etapa cuenta contactos:
 *   contactos → correo entregado → abrieron (aprox.) → respondieron →
 *   asignados a ejecutivo → gestionados por el ejecutivo → cotizaron → compraron.
 * Las dos etapas del correo solo van si la ruta parte en Mailing. «Cotizaron»
 * incluye a los que compraron, y «gestionados» a todos los que tienen
 * seguimiento (también los descartados).
 */
export function resultados(contactos: ContactoResultado[], pasos: Paso[], correos?: Map<string, CorreoDe> | null): Resultados {
  const lista = contactos || [];
  const conMailing = pasos.includes('mailing');
  let entregados = 0;
  let abrieron = 0;
  let respondieron = 0;
  let asignados = 0;
  let gestionados = 0;
  let cotizaron = 0;
  let compraron = 0;
  let whatsapp = 0;
  let llamadas = 0;
  const canal: Record<string, number> = {};
  const cierres: Record<string, number> = {};
  const ejecutivos = new Map<string, FilaEjecutivo>();

  for (const c of lista) {
    const mail = correos?.get(correo(c.email));
    if (c.resultado !== 'correo_fallido' && !mail?.fallo) entregados++;
    if (mail?.abierto_at) abrieron++;
    if (c.whatsapp_enviado_at) whatsapp++;
    if (c.llamada_at) llamadas++;
    if (c.estado === 'respondio') {
      respondieron++;
      const en = String(c.respondio_en || c.paso || '');
      canal[en] = (canal[en] || 0) + 1;
    } else if (c.estado === 'cerrado') {
      const motivo = String(c.resultado || 'sin_motivo');
      cierres[motivo] = (cierres[motivo] || 0) + 1;
    }
    const ejecutivo = correo(c.asignado_a);
    if (!ejecutivo || c.estado === 'en_curso') continue;
    asignados++;
    let fila = ejecutivos.get(ejecutivo);
    if (!fila) {
      fila = { email: ejecutivo, nombre: String(c.asignado_nombre || '').trim() || ejecutivo, asignados: 0, sin_gestion: 0, contactados: 0, cotizaron: 0, compraron: 0, descartados: 0 };
      ejecutivos.set(ejecutivo, fila);
    }
    fila.asignados++;
    const s = SEGUIMIENTOS.find((x) => x.clave === c.seguimiento)?.clave;
    if (!s) { fila.sin_gestion++; continue; }
    gestionados++;
    fila.contactados++;
    if (s === 'cotizo' || s === 'compro') { cotizaron++; fila.cotizaron++; }
    if (s === 'compro') { compraron++; fila.compraron++; }
    if (s === 'descartado') fila.descartados++;
  }

  const etapas: EtapaResultado[] = [{ clave: 'contactos', nombre: 'Contactos de la campaña', n: lista.length, ayuda: 'Todas las personas a las que apuntó la campaña.', de: null }];
  if (conMailing) {
    etapas.push({ clave: 'entregados', nombre: 'Correo entregado', n: entregados, ayuda: 'A quienes el correo sí les llegó (sin rebote).', de: 'contactos' });
    if (correos) etapas.push({ clave: 'abrieron', nombre: 'Abrieron el correo', n: abrieron, ayuda: 'Aproximado: algunos programas de correo abren las imágenes por su cuenta y otros las bloquean.', de: 'entregados' });
  }
  etapas.push(
    { clave: 'respondieron', nombre: 'Respondieron', n: respondieron, ayuda: 'Contestaron o interactuaron en algún paso (correo, WhatsApp o llamada).', de: conMailing ? 'entregados' : 'contactos' },
    { clave: 'asignados', nombre: 'Asignados a ejecutivo', n: asignados, ayuda: 'Ya tienen un ejecutivo a cargo (también cuentan los cerrados sin respuesta que se asignaron).', de: 'respondieron' },
    { clave: 'gestionados', nombre: 'Gestionados por el ejecutivo', n: gestionados, ayuda: `El ejecutivo ya anotó en qué quedó (${SEGUIMIENTOS.map((s) => s.nombre.toLowerCase()).join(', ')}).`, de: 'asignados' },
    { clave: 'cotizaron', nombre: 'Cotizaron', n: cotizaron, ayuda: 'El ejecutivo marcó «Cotizó» o «Compró».', de: 'gestionados' },
    { clave: 'compraron', nombre: 'Compraron', n: compraron, ayuda: 'El ejecutivo marcó «Compró».', de: 'cotizaron' },
  );

  return {
    etapas,
    por_canal: pasos.map((p) => ({ clave: p, nombre: PASOS.find((x) => x.clave === p)?.nombre || p, n: canal[p] || 0 })),
    gestiones: { whatsapp, llamadas },
    cierres: Object.entries(cierres)
      .map(([clave, n]) => ({ clave, nombre: nombreResultado(clave) || 'Sin motivo', n }))
      .sort((a, b) => b.n - a.n),
    por_ejecutivo: [...ejecutivos.values()].sort((a, b) => b.asignados - a.asignados || a.nombre.localeCompare(b.nombre, 'es')),
  };
}

/** El contacto como lo ve su ejecutivo: lo de la campaña que le sirve para gestionarlo. */
export function vistaAsignado(c: ContactoFlujo, camp: { id: number; nombre: string; estado?: string } | null) {
  return {
    id: Number(c.id),
    campana_id: Number(c.campana_id),
    campana: camp?.nombre || `Campaña ${c.campana_id}`,
    email: c.email,
    nombre: c.nombre || null,
    telefono: c.telefono || null,
    telefono_whatsapp: telefonoWhatsapp(c.telefono),
    estado: c.estado,
    resultado: c.resultado || null,
    como_termino: comoTermino(c),
    respondio_at: c.respondio_at || null,
    nota: c.nota || null,
    whatsapp_respuesta: c.whatsapp_respuesta || null,
    asignado_a: c.asignado_a || null,
    asignado_nombre: c.asignado_nombre || null,
    asignado_at: c.asignado_at || null,
    asignado_por: c.asignado_por || null,
    seguimiento: c.seguimiento || null,
    seguimiento_nombre: nombreSeguimiento(c.seguimiento) || null,
    seguimiento_at: c.seguimiento_at || null,
    seguimiento_nota: c.seguimiento_nota || null,
    historial: Array.isArray(c.historial) ? c.historial.slice(-30) : [],
  };
}
