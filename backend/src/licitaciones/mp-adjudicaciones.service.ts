import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';

/* ============================================================================
   Adjudicaciones por evidencia de Mercado Público (2026-10-15)
   ----------------------------------------------------------------------------
   Un solo lugar para cambiar el estado de una cotización cuando Mercado
   Público (o una orden de compra en la mano) ya resolvió el proceso:

     · aplicarEstado      → Adjudicada / Perdida / Descartada, con bitácora.
                            Al adjudicar, las VERSIONES hermanas del mismo
                            proceso que siguen abiertas pasan a "Descartada".
     · porOrdenCargada    → una OC cargada en la cotización = adjudicada.
     · descartarHermanas  → la regla de versiones, también por separado.
     · frenarPorHijas     → (2026-12-30) un proceso con cotizaciones hijas NO se
                            adjudica solo: se avisa al vendedor para que marque
                            cuál es la adjudicada oficial.

   Por qué la regla de versiones: un proceso de Compra Ágil tiene UNA ficha
   en Mercado Público, pero acá puede tener varias cotizaciones (la original
   y sus versiones -1, -2…). Cuando se gana, se gana con una de ellas; las
   demás quedaban "En espera" para siempre y parecía que el cambio automático
   no funcionaba (p. ej. 2129-92-COT26: la hija con la OC adjudicada y la
   madre abierta). Solo se tocan versiones "puras" (el código solo, o el
   código seguido de un número); una cotización con otro texto en el código
   («… - COTIZACION DIRECTA») es otra cosa y no se descarta sola.
============================================================================ */

export const ESTADOS_ABIERTOS = ['En espera', 'Pendiente Aprobación', 'Pendiente Aprobación Peso'];
const ESTADOS_APLICABLES = ['Adjudicada', 'Perdida', 'Descartada'];
const RE_BASE = /^\s*(\d{3,}-\d{1,6}-[A-Z]{2,3}\d{2})/i;

export type CambioEstadoMp = {
  id: number;
  estado: string;
  fecha?: string | null;
  motivo?: string | null;
  // (2026-12-08) Motivo de pérdida automático (lista de licitaciones.motivo_perdida).
  motivo_perdida?: string | null;
  motivo_perdida_otro?: string | null;
};

/* Valores aceptados por el CHECK de licitaciones.motivo_perdida
   (20260515_giro_motivo_perdida_cancelada.sql). */
export const MOTIVOS_PERDIDA = ['Precio', 'Especificación técnica', 'Documentación', 'Plazo de entrega', 'Otro'];
/* (2026-12-10) Opción de la lista de descarte de la ficha (ModalMotivoDescarte:
   «Presupuesto», «Quiebre stock», «Otro Motivo»). */
export const MOTIVO_DESCARTE_AUTO = 'Otro Motivo';

const clp = (n: number) => `$${Math.round(n).toLocaleString('es-CL')}`;

/* (2026-12-10) ¿Este monto es esta oferta? Tolerancia de 0,5 % (mínimo $5)
   por redondeos del IVA entre la cotización y lo que publica Mercado Público. */
export function mismoMonto(a: unknown, b: unknown): boolean {
  const x = Number(a);
  const y = Number(b);
  if (!(x > 0) || !(y > 0)) return false;
  return Math.abs(x - y) <= Math.max(5, y * 0.005);
}

/* (2026-12-10) Amsodent manda VARIAS ofertas a una misma Compra Ágil: cada
   versión de la cotización (código, -1, -3…) es una oferta distinta, con su
   propio monto (visto en 2735-1239-COT26: $253.994, $703.956 y $799.585). La
   oferta de ESTA cotización es la que calza con su total; si mandamos una sola,
   es esa aunque el total se haya movido unos pesos. */
export function montoDeEstaOferta(total: unknown, montosNuestros: unknown): number | null {
  const montos = (Array.isArray(montosNuestros) ? montosNuestros : []).map(Number).filter((n) => n > 0);
  const calza = montos.find((m) => mismoMonto(total, m));
  if (calza) return calza;
  return montos.length === 1 ? montos[0] : null;
}

/* (2026-12-08) Motivo de pérdida a partir de lo que publica Mercado Público:
   con los dos montos (Compra Ágil) y la oferta elegida más barata → «Precio»;
   en cualquier otro caso → «Otro», con a quién se adjudicó. Nunca inventa
   «Especificación técnica» ni «Plazo»: MP no lo dice.
   (2026-12-10) Si no se sabe cuál de nuestras ofertas es esta pero TODAS eran
   más caras que la elegida, también es «Precio». El texto de «Otro» va corto y
   sin montos (los montos quedan en el historial): el panel de Pública agrupa
   las pérdidas por ese texto y con montos cada pérdida era un grupo distinto. */
export function motivoPerdidaMp(info: { adjudicatario?: string | null; monto_nuestro?: number | null; monto_ganador?: number | null; postulamos?: boolean | null; montos_nuestros?: number[] | null }) {
  const quien = String(info?.adjudicatario || '').trim() || 'otro proveedor';
  const nuestro = Number(info?.monto_nuestro) || 0;
  const ganador = Number(info?.monto_ganador) || 0;
  const todos = (Array.isArray(info?.montos_nuestros) ? info!.montos_nuestros! : []).map(Number).filter((n) => n > 0);
  if (nuestro > 0 && ganador > 0 && ganador < nuestro) {
    return { motivo_perdida: 'Precio', motivo_perdida_otro: null as string | null, detalle_perdida: `Mercado Público eligió a ${quien} por ${clp(ganador)} frente a nuestra oferta de ${clp(nuestro)}.` };
  }
  if (!nuestro && ganador > 0 && todos.length && todos.every((m) => ganador < m)) {
    return { motivo_perdida: 'Precio', motivo_perdida_otro: null as string | null, detalle_perdida: `Mercado Público eligió a ${quien} por ${clp(ganador)}; nuestras ofertas eran más caras (desde ${clp(Math.min(...todos))}).` };
  }
  const montos = nuestro > 0 && ganador > 0 ? ` (oferta elegida ${clp(ganador)}; la nuestra ${clp(nuestro)})` : '';
  const sinOferta = info?.postulamos === false;
  const corto = sinOferta ? 'Sin oferta nuestra en Mercado Público' : `Adjudicada a ${quien} (Mercado Público)`;
  const texto = sinOferta
    ? `Adjudicada a ${quien} según Mercado Público; no figura nuestra oferta.`
    : `Adjudicada a ${quien} según Mercado Público${montos}.`;
  return { motivo_perdida: 'Otro', motivo_perdida_otro: corto.slice(0, 300), detalle_perdida: texto };
}

/* (2026-12-10) Lo que dice Mercado Público contra el estado de UNA cotización,
   y qué hacer. Antes vivía en licitaciones.service (compararEstadoMp) y no
   miraba de qué versión se trataba: con varias ofertas nuestras en la misma
   Compra Ágil, todas se habrían marcado «Adjudicada». Ahora:
     · ganamos y esta oferta es la elegida (por monto)  → Adjudicada
     · ganamos con OTRA de nuestras ofertas             → Descartada
     · ganamos y no se sabe cuál (sin montos)           → Adjudicada solo si es
       el código sin sufijo; una versión queda para revisar a mano
     · se adjudicó a otro                               → Perdida + motivo
     · desierta / revocada / cancelada                  → Descartada
   Solo hay discrepancia cuando Mercado Público es concluyente. */
export function compararEstadoMp(
  estadoActual: string,
  info: any,
  cot: { codigo?: string | null; total?: number | null } = {},
) {
  const actual = String(estadoActual || '');
  const nada = { discrepancia: false, sugerencia: null as string | null, motivo: null as string | null };
  if (!info) return nada;
  const base = baseDeCodigo(cot.codigo);
  const esVersion = !!base && String(cot.codigo || '').trim().toUpperCase() !== base;
  const montos = (Array.isArray(info.montos_nuestros) ? info.montos_nuestros : []).map(Number).filter((n: number) => n > 0);
  const esta = montoDeEstaOferta(cot.total, montos);

  if (info.estado_mp === 'Adjudicada' && info.adjudicada_a_nosotros === true) {
    if (actual === 'Adjudicada') return nada;
    const elegida = Number(info.monto_elegido_nuestro) || 0;
    const revisar = { ...nada, nota_decision: 'Ganamos el proceso, pero no se sabe con cuál de nuestras ofertas: revisar a mano.' };
    if (elegida > 0) {
      if (mismoMonto(cot.total, elegida)) {
        return { discrepancia: true, sugerencia: 'Adjudicada', motivo: `Mercado Público eligió nuestra oferta de ${clp(elegida)} (esta cotización) y acá figura como "${actual}".` };
      }
      if (montos.some((m: number) => mismoMonto(cot.total, m))) {
        return { discrepancia: true, sugerencia: 'Descartada', motivo: `Versión no adjudicada: Mercado Público eligió otra de nuestras ofertas (${clp(elegida)}).` };
      }
      // Una sola oferta nuestra y la cotización original: es esa, aunque el
      // total se haya movido después de enviarla.
      if (!esVersion && montos.length <= 1) {
        return { discrepancia: true, sugerencia: 'Adjudicada', motivo: `Mercado Público la adjudicó a Amsodent y acá figura como "${actual}".` };
      }
      return revisar;
    }
    // Sin montos (licitación por la API v1, orden de compra): la original se
    // adjudica como siempre y sus versiones caen solas como «Descartada»; una
    // versión no se adjudica a ciegas.
    if (esVersion) return revisar;
    return { discrepancia: true, sugerencia: 'Adjudicada', motivo: `Mercado Público la adjudicó a Amsodent y acá figura como "${actual}".` };
  }
  if (info.estado_mp === 'Adjudicada' && info.adjudicada_a_nosotros === false && !['Perdida', 'Descartada'].includes(actual)) {
    return {
      discrepancia: true,
      sugerencia: 'Perdida',
      motivo: `Se adjudicó a ${info.adjudicatario || 'otro proveedor'} y acá figura como "${actual}".`,
      ...motivoPerdidaMp({ ...info, monto_nuestro: esta ?? (montos.length ? null : info.monto_nuestro), montos_nuestros: montos }),
    };
  }
  if (['Desierta', 'Revocada', 'Cancelada'].includes(info.estado_mp) && !['Perdida', 'Descartada', 'Cancelada', 'Desierta'].includes(actual)) {
    return {
      discrepancia: true,
      sugerencia: 'Descartada',
      motivo: `El proceso quedó ${String(info.estado_mp).toLowerCase()} en Mercado Público.`,
    };
  }
  return nada;
}

/** Código base del proceso (sin sufijo de versión), en mayúsculas, o null. */
export function baseDeCodigo(codigo: unknown): string | null {
  const m = RE_BASE.exec(String(codigo || ''));
  return m ? m[1].toUpperCase() : null;
}

/** ¿El código es el proceso solo o una versión pura (-1, - 2, " 1")? */
/* (2026-12-10) También «--3» y un guion suelto al final («5610-395-COT26-»),
   que aparecen en la base y quedaban fuera de toda revisión. */
export function esVersionPura(codigo: unknown, base: string): boolean {
  const texto = String(codigo || '').trim();
  if (!texto.toUpperCase().startsWith(base.toUpperCase())) return false;
  const resto = texto.slice(base.length).trim();
  return resto === '' || /^[-–—]{0,2}\s*\d{0,2}$/.test(resto);
}

/* (2026-12-10) Código de Mercado Público que se consulta para una cotización:
   el del proceso, también para sus versiones («2146-356-COT26-1», «4506-118-COT26 1»).
   Antes solo entraban los códigos exactos y las versiones —749 de 968
   cotizaciones abiertas con código de MP al 2026-12-10— no se revisaban nunca:
   el proceso quedaba «Perdida» en la original y sus versiones «En espera». */
export function codigoMpParaConsultar(codigo: unknown): string | null {
  const base = baseDeCodigo(codigo);
  return base && esVersionPura(codigo, base) ? base : null;
}

/* ── Procesos con cotizaciones hijas (2026-12-30) ───────────────────────────
   Pedido de Ariel: «dentro de las cotizaciones adjudicadas, las cuales se
   cambian de estado automáticamente, tenemos casos que no debemos cambiar
   automáticamente sino avisar por notificación al vendedor creador. Son las
   que tienen cotizaciones hijas, porque por defecto siempre se toma la original
   pero puede ser que la hija sea la adjudicada oficial».
   Medido ese día: de 33 procesos con hijas que adjudicó la lectura de Mercado
   Público, en 29 quedó la original, y en una decena la orden de compra terminó
   cargada en la hija (las dos quedaron «Adjudicada»).

   Una hija es otra versión del mismo código (-1, -2…) o una cotización enlazada
   por madre_id (son pocas: casi todas se arman como versión del código). */
export type VersionProceso = {
  id: number;
  id_licitacion: string | null;
  estado: string | null;
  total_con_iva?: number | null;
  madre_id?: number | null;
  nombre_entidad?: string | null;
  vendedor_correo?: string | null;
  creado_por?: string | null;
};
export type EvidenciaAdjudicacion = { monto?: number | null; oc?: string | null; origen?: string };
export const TIPO_AVISO_ELEGIR = 'mp_elegir_adjudicada';

/** Las otras cotizaciones del mismo proceso (la original y sus hijas, sin `yo`), por id. */
export function familiaDelProceso(yo: VersionProceso, candidatas: VersionProceso[]): VersionProceso[] {
  const base = baseDeCodigo(yo.id_licitacion);
  const porCodigo = !!base && esVersionPura(yo.id_licitacion, base);
  const madre = Number(yo.madre_id) || Number(yo.id);
  const vistas = new Set<number>([Number(yo.id)]);
  const familia: VersionProceso[] = [];
  for (const c of candidatas || []) {
    const id = Number(c?.id);
    if (!id || vistas.has(id)) continue;
    const enlazada = id === madre || Number(c.madre_id) === madre;
    if (!enlazada && !(porCodigo && baseDeCodigo(c.id_licitacion) === base && esVersionPura(c.id_licitacion, base!))) continue;
    vistas.add(id);
    familia.push(c);
  }
  return familia.sort((a, b) => Number(a.id) - Number(b.id));
}

/* Las que todavía podrían ser la ganadora: una versión que alguien canceló o
   descartó ya no compite, así que no frena el cambio automático. */
export const versionesEnCompetencia = (familia: VersionProceso[]) =>
  (familia || []).filter((v) => !['Cancelada', 'Descartada'].includes(String(v.estado || '')));

/** Texto del aviso: qué pasó, entre cuáles hay que elegir y cuál calza por monto (si es una sola). */
export function avisoElegirAdjudicada(yo: VersionProceso, otras: VersionProceso[], ev: EvidenciaAdjudicacion = {}) {
  const todas = [yo, ...otras].sort((a, b) => Number(a.id) - Number(b.id));
  const codigo = baseDeCodigo(yo.id_licitacion) || String(todas[0].id_licitacion || `#${todas[0].id}`).trim();
  const monto = Number(ev.monto) || 0;
  const calzan = monto > 0 ? todas.filter((v) => mismoMonto(v.total_con_iva, monto)) : [];
  const calza = calzan.length === 1 ? calzan[0] : null;
  const nombre = (v: VersionProceso) => String(v.id_licitacion || '').trim() || `#${v.id}`;
  const lista = todas
    .map((v) => `${nombre(v)} (#${v.id}${Number(v.total_con_iva) > 0 ? `, ${clp(Number(v.total_con_iva))}` : ''}${v.estado === 'Adjudicada' ? ', ya Adjudicada' : ''})`)
    .join(' · ');
  const que = ev.oc
    ? `Mercado Público emitió la orden de compra ${ev.oc}${monto > 0 ? ` por ${clp(monto)} bruto` : ''}`
    : `Mercado Público adjudicó este proceso a Amsodent${monto > 0 ? ` por ${clp(monto)}` : ''}`;
  const mensaje =
    `${codigo} (${String(yo.nombre_entidad || '').trim() || 'cliente'}): ${que}. Tiene cotizaciones hijas, así que el estado no se cambió solo: ` +
    `marca «Adjudicada» en la que corresponde${ev.oc ? ' o carga ahí la orden de compra' : ''}. ${lista}.${calza ? ` Por el monto calza ${nombre(calza)}.` : ''}`;
  return { codigo, mensaje, calza: calza ? Number(calza.id) : null };
}

const hoyIso = () => new Date().toISOString().slice(0, 10);

@Injectable()
export class MpAdjudicacionesService {
  private readonly log = new Logger('MpAdjudicaciones');

  constructor(private supabase: SupabaseService) {}

  /* Aplica estados. `email` queda en la bitácora de cada cotización. Con
     `opciones.hermanas !== false`, cada "Adjudicada" descarta las versiones
     hermanas abiertas del mismo proceso. */
  async aplicarEstado(
    body: { cambios: CambioEstadoMp[] },
    email?: string,
    opciones: { hermanas?: boolean; comentario?: string } = {},
  ) {
    const cambios = (Array.isArray(body?.cambios) ? body.cambios : [])
      .map((c) => ({
        id: Number(c?.id),
        estado: String(c?.estado || '').trim(),
        // Fecha de adjudicación explícita (p. ej. la de la orden de compra);
        // sin ella se usa hoy, que es cuando se descubrió el desenlace.
        fecha: /^\d{4}-\d{2}-\d{2}$/.test(String(c?.fecha || '')) ? String(c.fecha) : null,
        motivo: String(c?.motivo || '').trim() || null,
        motivo_perdida: MOTIVOS_PERDIDA.includes(String(c?.motivo_perdida || '')) ? String(c.motivo_perdida) : null,
        motivo_perdida_otro: String(c?.motivo_perdida_otro || '').trim().slice(0, 300) || null,
      }))
      .filter((c) => Number.isFinite(c.id) && ESTADOS_APLICABLES.includes(c.estado));
    if (!cambios.length) throw new BadRequestException('No hay cambios válidos que aplicar.');

    const client = this.supabase.getClient();
    const aplicados: number[] = [];
    const errores: string[] = [];
    for (const c of cambios) {
      const { error } = await client
        .from('licitaciones')
        .update({
          estado: c.estado,
          ...(c.estado === 'Adjudicada' ? { fecha_adjudicada: c.fecha || hoyIso() } : {}),
          // El motivo del descarte se ve en la ficha de la cotización.
          // (2026-12-10) Con un motivo de la lista de la ficha («Otro Motivo») y el
          // detalle en el comentario: antes el texto largo iba en motivo_descarte,
          // la ficha no lo reconocía y el panel de Pública hacía un grupo por cada uno.
          ...(c.estado === 'Descartada' && c.motivo ? { motivo_descarte: MOTIVO_DESCARTE_AUTO, comentario_descarte: c.motivo.slice(0, 300) } : {}),
          // (2026-12-08) Perdida: el motivo de pérdida queda elegido solo. Sin uno
          // explícito (p. ej. desde el diagnóstico manual), «Otro» con el detalle.
          ...(c.estado === 'Perdida'
            ? c.motivo_perdida
              ? { motivo_perdida: c.motivo_perdida, motivo_perdida_otro: c.motivo_perdida === 'Otro' ? c.motivo_perdida_otro || c.motivo || 'Adjudicada a otro proveedor según Mercado Público.' : null }
              : { motivo_perdida: 'Otro', motivo_perdida_otro: (c.motivo_perdida_otro || c.motivo || 'Adjudicada a otro proveedor según Mercado Público.').slice(0, 300) }
            : {}),
        })
        .eq('id', c.id);
      if (error) {
        errores.push(`#${c.id}: ${error.message}`);
        continue;
      }
      aplicados.push(c.id);
      // Queda en el historial de la cotización (actividades_cliente).
      const { error: errAct } = await client.from('actividades_cliente').insert({
        licitacion_id: c.id,
        user_email: email || 'sistema',
        titulo: `Estado actualizado a "${c.estado}" según Mercado Público`,
        tipo: 'otro',
        motivo: 'Gestión Administrativa',
        comentario: c.motivo || opciones.comentario || 'Cambio aplicado desde el diagnóstico de estados de Análisis Mercado Público.',
        fecha: hoyIso(),
        todo_el_dia: true,
        estado: 'realizada',
      });
      if (errAct) this.log.warn(`Sin bitácora para #${c.id}: ${errAct.message}`);
    }

    const descartadas: Array<{ id: number; codigo: string; por: number }> = [];
    if (opciones.hermanas !== false) {
      for (const c of cambios) {
        if (c.estado !== 'Adjudicada' || !aplicados.includes(c.id)) continue;
        try {
          const r = await this.descartarHermanas(c.id, email);
          descartadas.push(...r.detalle);
        } catch (e: any) {
          this.log.warn(`No se pudieron revisar las versiones de #${c.id}: ${String(e?.message || e)}`);
        }
      }
    }
    return { aplicados: aplicados.length, ids: aplicados, errores, descartadas };
  }

  /** Versiones hermanas ABIERTAS del mismo proceso (código puro). */
  async versionesHermanas(id: number) {
    const client = this.supabase.getClient();
    const { data: yo } = await client.from('licitaciones').select('id, id_licitacion').eq('id', id).maybeSingle();
    const base = baseDeCodigo((yo as any)?.id_licitacion);
    if (!base) return { base: null as string | null, codigo: String((yo as any)?.id_licitacion || ''), hermanas: [] as any[] };
    const { data: otras, error } = await client
      .from('licitaciones')
      .select('id, id_licitacion, estado')
      .ilike('id_licitacion', `%${base}%`)
      .limit(50);
    if (error) throw new Error(error.message);
    const hermanas = (otras || []).filter(
      (l: any) => Number(l.id) !== Number(id) && ESTADOS_ABIERTOS.includes(String(l.estado || '')) && esVersionPura(l.id_licitacion, base),
    );
    return { base, codigo: String((yo as any)?.id_licitacion || '').trim(), hermanas };
  }

  /** Las versiones abiertas del proceso de #idGanadora pasan a "Descartada" y se avisa. */
  async descartarHermanas(idGanadora: number, email?: string) {
    const v = await this.versionesHermanas(idGanadora);
    if (!v.base || !v.hermanas.length) return { ids: [] as number[], detalle: [] as Array<{ id: number; codigo: string; por: number }> };
    const motivo = `Versión no adjudicada: el proceso ${v.base} se adjudicó con la cotización ${v.codigo} (#${idGanadora}).`;
    const r = await this.aplicarEstado(
      { cambios: v.hermanas.map((h: any) => ({ id: Number(h.id), estado: 'Descartada', motivo })) },
      email,
      { hermanas: false },
    );
    const detalle = v.hermanas
      .filter((h: any) => r.ids.includes(Number(h.id)))
      .map((h: any) => ({ id: Number(h.id), codigo: String(h.id_licitacion || '').trim(), por: idGanadora }));
    await this.avisarVendedor(
      r.ids,
      (lic) => `${lic?.id_licitacion || `#${lic?.id}`} (${lic?.nombre_entidad || 'cliente'}): estado actualizado automáticamente a "Descartada". ${motivo}`,
      { estado: 'Descartada', origen: 'versiones_hermanas', ganadora: idGanadora },
    );
    if (r.ids.length) this.log.log(`Proceso ${v.base}: ${r.ids.length} versión(es) descartada(s) por la adjudicada #${idGanadora}.`);
    return { ids: r.ids, detalle };
  }

  /* Limpieza del acumulado: procesos ya ganados (una versión Adjudicada en
     los últimos `dias`) que todavía tienen otras versiones abiertas. Dos
     consultas y luego solo los casos con algo que descartar; el cron la corre
     al inicio de cada pasada (no gasta API). `simular` devuelve el plan. */
  async limpiarVersionesAdjudicadas(op: { dias?: number; simular?: boolean } = {}) {
    const client = this.supabase.getClient();
    const dias = Math.max(1, Math.min(730, Math.trunc(Number(op.dias)) || 180));
    const desde = new Date(Date.now() - dias * 864e5).toISOString().slice(0, 10);
    const { data: abiertas, error: e1 } = await client.from('licitaciones').select('id, id_licitacion, estado').in('estado', ESTADOS_ABIERTOS).limit(5000);
    if (e1) throw new Error(e1.message);
    const porBase = new Map<string, any[]>();
    for (const l of abiertas || []) {
      const b = baseDeCodigo((l as any).id_licitacion);
      if (!b) continue;
      if (!porBase.has(b)) porBase.set(b, []);
      porBase.get(b)!.push(l);
    }
    const { data: adjudicadas, error: e2 } = await client
      .from('licitaciones')
      .select('id, id_licitacion')
      .eq('estado', 'Adjudicada')
      .gte('fecha_adjudicada', desde)
      .order('id', { ascending: false })
      .limit(2000);
    if (e2) throw new Error(e2.message);
    const descartadas: Array<{ id: number; codigo: string; por: number }> = [];
    let procesos = 0;
    for (const a of adjudicadas || []) {
      const b = baseDeCodigo((a as any).id_licitacion);
      if (!b || !porBase.has(b)) continue;
      const hermanas = porBase.get(b)!.filter((h: any) => Number(h.id) !== Number((a as any).id) && esVersionPura(h.id_licitacion, b));
      if (!hermanas.length) continue;
      porBase.delete(b);
      procesos += 1;
      if (op.simular) {
        descartadas.push(...hermanas.map((h: any) => ({ id: Number(h.id), codigo: String(h.id_licitacion || '').trim(), por: Number((a as any).id) })));
        continue;
      }
      const r = await this.descartarHermanas(Number((a as any).id), 'automático (versión no adjudicada)');
      descartadas.push(...r.detalle);
    }
    return { adjudicadas: (adjudicadas || []).length, procesos, descartadas, simulado: op.simular === true };
  }

  /* (2026-12-10) Motivo de pérdida para las cotizaciones que YA están
     «Perdida» sin motivo (el cambio automático lo pone solo desde el
     2026-12-08; las anteriores quedaron en blanco). No consulta Mercado
     Público: usa lo que guardó la sincronización del Análisis (mp_resultados:
     ganador y su monto) y el total de cada cotización. Solo toca las que
     tienen un ganador que no somos nosotros. `simular` (por defecto) devuelve
     el plan sin escribir; aplicarlo lo decide el usuario. */
  async completarMotivosPerdida(op: { simular?: boolean; limite?: number } = {}) {
    const simular = op.simular !== false;
    const limite = Math.max(1, Math.min(3000, Math.trunc(Number(op.limite)) || 1000));
    const client = this.supabase.getClient();
    const { data: perdidas, error } = await client
      .from('licitaciones')
      .select('id, id_licitacion, total_con_iva')
      .eq('estado', 'Perdida')
      .is('motivo_perdida', null)
      .not('id_licitacion', 'is', null)
      .order('id', { ascending: false })
      .limit(limite);
    if (error) throw new Error(error.message);
    const conCodigo = (perdidas || []).filter((l: any) => !!codigoMpParaConsultar(l.id_licitacion));
    const resultados = new Map<number, any>();
    for (let i = 0; i < conCodigo.length; i += 300) {
      const trozo = conCodigo.slice(i, i + 300).map((l: any) => Number(l.id));
      const { data, error: e2 } = await client
        .from('mp_resultados')
        .select('licitacion_id, ganamos, participamos, ganador_nombre, monto_ganador, monto_nuestro')
        .in('licitacion_id', trozo);
      if (e2) throw new Error(e2.message);
      for (const r of data || []) resultados.set(Number((r as any).licitacion_id), r);
    }
    const cambios: Array<{ id: number; codigo: string; motivo_perdida: string; motivo_perdida_otro: string | null; detalle: string }> = [];
    for (const l of conCodigo) {
      const r = resultados.get(Number((l as any).id));
      if (!r || r.ganamos !== false || !String(r.ganador_nombre || '').trim()) continue;
      const m = motivoPerdidaMp({
        adjudicatario: r.ganador_nombre,
        monto_nuestro: Number((l as any).total_con_iva) || Number(r.monto_nuestro) || null,
        monto_ganador: Number(r.monto_ganador) || null,
        postulamos: r.participamos,
      });
      cambios.push({ id: Number((l as any).id), codigo: String((l as any).id_licitacion || '').trim(), motivo_perdida: m.motivo_perdida, motivo_perdida_otro: m.motivo_perdida_otro, detalle: m.detalle_perdida });
    }
    let aplicados = 0;
    if (!simular) {
      for (const c of cambios) {
        const { error: e3 } = await client
          .from('licitaciones')
          .update({ motivo_perdida: c.motivo_perdida, motivo_perdida_otro: c.motivo_perdida_otro })
          .eq('id', c.id)
          .eq('estado', 'Perdida')
          .is('motivo_perdida', null);
        if (e3) this.log.warn(`Sin motivo de pérdida para #${c.id}: ${e3.message}`);
        else aplicados += 1;
      }
    }
    return { revisadas: conCodigo.length, sin_dato: conCodigo.length - cambios.length, cambios, aplicados, simulado: simular };
  }

  /** Las otras cotizaciones del proceso de #id (original e hijas) que podrían ser la ganadora. */
  async hijasPorDecidir(id: number): Promise<{ yo: VersionProceso | null; otras: VersionProceso[] }> {
    const client = this.supabase.getClient();
    const SEL = 'id, id_licitacion, estado, total_con_iva, madre_id, nombre_entidad, vendedor_correo, creado_por';
    const { data: yo, error } = await client.from('licitaciones').select(SEL).eq('id', id).maybeSingle();
    if (error) throw new Error(error.message);
    if (!yo) return { yo: null, otras: [] };
    const madre = Number((yo as any).madre_id) || Number(id);
    const base = baseDeCodigo((yo as any).id_licitacion);
    const [porEnlace, porCodigo] = await Promise.all([
      client.from('licitaciones').select(SEL).or(`id.eq.${madre},madre_id.eq.${madre}`).limit(20),
      base
        ? client.from('licitaciones').select(SEL).ilike('id_licitacion', `%${base}%`).limit(50)
        : Promise.resolve({ data: [] as any[], error: null as any }),
    ]);
    // Sin poder ver las hijas no se adjudica a ciegas: el error corta el cambio y se reintenta.
    if (porEnlace.error || porCodigo.error) throw new Error((porEnlace.error || porCodigo.error).message);
    const familia = familiaDelProceso(yo as any, [...(porEnlace.data || []), ...(porCodigo.data || [])] as any[]);
    return { yo: yo as any, otras: versionesEnCompetencia(familia) };
  }

  /* (2026-12-30) Freno del cambio automático a «Adjudicada». Con hijas en
     competencia devuelve true: quien llama NO cambia ningún estado y el
     vendedor recibe el aviso para elegir. Si una del proceso ya está
     «Adjudicada» —alguien eligió— no se avisa por la lectura del estado; por
     una orden de compra sí, porque puede ser otra compra del mismo proceso.
     No aplica a la OC que una persona carga en una cotización (porOrdenCargada):
     ahí ya eligió cuál es. */
  async frenarPorHijas(id: number, ev: EvidenciaAdjudicacion = {}): Promise<boolean> {
    const { yo, otras } = await this.hijasPorDecidir(id);
    if (!yo || !otras.length) return false;
    if (!ev.oc && otras.some((v) => v.estado === 'Adjudicada')) return true;
    await this.avisarElegirAdjudicada(yo, otras, ev);
    return true;
  }

  /** Procesos con el aviso en curso: el robot revisa la original y sus hijas a la vez. */
  private avisosElegir = new Set<string>();

  /* Un aviso por proceso (y otro si después aparece la orden de compra, que
     trae número y monto). La lectura corre varias veces al día: sin esto
     llegaría en cada pasada mientras nadie elija. */
  private async avisarElegirAdjudicada(yo: VersionProceso, otras: VersionProceso[], ev: EvidenciaAdjudicacion) {
    const { codigo, mensaje, calza } = avisoElegirAdjudicada(yo, otras, ev);
    const clave = `${codigo}|${ev.oc || ''}`;
    if (this.avisosElegir.has(clave)) return;
    this.avisosElegir.add(clave);
    try {
      const client = this.supabase.getClient();
      const { data: previas, error } = await client
        .from('notificaciones')
        .select('metadata')
        .eq('tipo', TIPO_AVISO_ELEGIR)
        .eq('metadata->>proceso', codigo)
        .limit(50);
      if (error) throw new Error(error.message);
      if ((previas || []).some((n: any) => !ev.oc || String(n?.metadata?.oc || '') === ev.oc)) return;
      const versiones = [yo, ...otras];
      const correos = [...new Set(versiones.map((v) => String(v.vendedor_correo || v.creado_por || '').trim().toLowerCase()).filter(Boolean))];
      if (!correos.length) return;
      const { error: e2 } = await client.from('notificaciones').insert(
        correos.map((user_email) => ({
          user_email,
          tipo: TIPO_AVISO_ELEGIR,
          mensaje,
          // Abre la lista con la original y sus hijas juntas, para compararlas.
          link: baseDeCodigo(yo.id_licitacion) ? `/listar?buscar=${encodeURIComponent(codigo)}` : `/detalle/${calza || yo.id}`,
          metadata: {
            licitacion_id: calza || Number(yo.id),
            licitacion_ids: versiones.map((v) => Number(v.id)),
            proceso: codigo,
            oc: ev.oc || null,
            monto: Number(ev.monto) || null,
            calza,
            origen: ev.origen || null,
          },
        })),
      );
      if (e2) throw new Error(e2.message);
      this.log.log(`Proceso ${codigo}: tiene hijas, no se adjudicó solo; avisado a ${correos.length} vendedor(es).`);
    } catch (e: any) {
      this.avisosElegir.delete(clave); // se reintenta en la próxima pasada
      this.log.warn(`Sin aviso de elegir adjudicada para ${codigo}: ${String(e?.message || e)}`);
    }
  }

  /* Una orden de compra cargada en la cotización = adjudicada (fecha de la
     OC). Si ya estaba adjudicada, igual revisa las versiones hermanas. */
  async porOrdenCargada(licitacionId: number, oc: { numero?: string | null; fecha?: string | null }, email?: string) {
    const client = this.supabase.getClient();
    const { data: lic } = await client.from('licitaciones').select('id, id_licitacion, estado').eq('id', licitacionId).maybeSingle();
    if (!lic) return { adjudicada: false, descartadas: [] as number[] };
    const estado = String((lic as any).estado || '');
    if (estado === 'Adjudicada') {
      const r = await this.descartarHermanas(licitacionId, email);
      return { adjudicada: false, descartadas: r.ids };
    }
    if (!ESTADOS_ABIERTOS.includes(estado)) return { adjudicada: false, descartadas: [] as number[] };
    const numero = String(oc?.numero || '').trim();
    const r = await this.aplicarEstado(
      { cambios: [{ id: licitacionId, estado: 'Adjudicada', fecha: oc?.fecha || null, motivo: `Tiene cargada la orden de compra ${numero}.`.trim() }] },
      email,
    );
    if (r.ids.length) {
      await this.avisarVendedor(
        r.ids,
        (l) => `${l?.id_licitacion || `#${l?.id}`} (${l?.nombre_entidad || 'cliente'}): estado actualizado automáticamente a "Adjudicada". Tiene cargada la orden de compra ${numero}.`.trim(),
        { estado: 'Adjudicada', origen: 'oc_cargada', oc: numero || null },
      );
    }
    return { adjudicada: r.ids.length > 0, descartadas: r.descartadas.map((d) => d.id) };
  }

  /** Notificación en la campanita al dueño (vendedor) de cada cotización. */
  async avisarVendedor(ids: number[], mensajeDe: (lic: any) => string, metadata: Record<string, any> = {}, tipo = 'mp_estado_auto') {
    if (!ids.length) return;
    const client = this.supabase.getClient();
    const { data: lics } = await client
      .from('licitaciones')
      .select('id, id_licitacion, nombre_entidad, vendedor_correo, creado_por')
      .in('id', ids);
    for (const lic of lics || []) {
      const destinatario = String((lic as any).vendedor_correo || (lic as any).creado_por || '').trim().toLowerCase();
      if (!destinatario) continue;
      const { error } = await client.from('notificaciones').insert([{
        user_email: destinatario,
        tipo,
        mensaje: mensajeDe(lic),
        link: `/detalle/${(lic as any).id}`,
        metadata: { licitacion_id: (lic as any).id, ...metadata },
      }]);
      if (error) this.log.warn(`Sin notificación para #${(lic as any).id}: ${error.message}`);
    }
  }
}
