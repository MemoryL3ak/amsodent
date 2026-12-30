import { Injectable, BadRequestException, ForbiddenException, NotFoundException, Logger } from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';
import { MailingsService } from '../mailings/mailings.service';
import { ChatService } from '../chat/chat.service';
import { fueSeleccionado } from '../mercadopublico/seleccion';
import { MpAdjudicacionesService, codigoMpParaConsultar, compararEstadoMp } from './mp-adjudicaciones.service';
import { MpColaService } from '../mercadopublico/mp-cola.service';
import { mpLimitador } from '../mercadopublico/mp-limitador';
import { plantillaOcCargada } from '../correos/correos.templates';
import { TIPO_OC_CARGADA, avisoOcCargada, clp as clpAviso, fechaCorta } from './oc-cargada-aviso';
import { decidirAvisoGuia } from './aviso-guia-reemplazo';
import { TIPOS_CUENTA, TIPOS_FACTURA, cubiertaPorPagos, cuentasDeCotizacion } from '../mcp/cuentas-facturas';
import { repararPdfBsaleVacio } from '../bsale/pdf-bsale';
import { AVISO_APROBADA, AVISO_CREADA, MENSAJE_ACTUALIZACION, correoAvisoManual, correoCotizacionLista, esCorreo, esperaAvisoInicial, sitioPortal } from '../stock-clientes/aviso-cotizacion';
import { TIPO_RECEPCION_CONFORME, motivoRecepcionNoValida, nombreRecepcionConforme } from './recepcion-conforme';
import {
  CotizacionInterna,
  FichaMp,
  FilaAdjudicacion,
  LineaCotizada,
  adjudicacionDeLinea,
  esParticular as esCotizacionParticular,
  sinRepetidas,
} from './precios-adjudicados';
import {
  Accion,
  ProductoCotizacion,
  ResumenAcciones,
  accionDeDocumentoEditado,
  accionDeGuardado,
  accionesDeProductos,
  accionesDesdeRegistro,
  explicarAcciones,
  nombreDocumento,
} from './licitaciones-acciones';

/* (2026-10-22) Quién envía la factura de entidad pública cuando no se sabe
   quién la emitió: Ruth (admin@). Misma lista que la copia de esa factura
   (CC_FACTURA_PUBLICA en correos.service), así se configuran juntas. */
const RESPONSABLE_FACTURA_PUBLICA =
  String(process.env.CC_FACTURA_PUBLICA || '')
    .split(/[,;\s]+/)
    .map((s) => s.trim().toLowerCase())
    .find((s) => s.includes('@')) || 'admin@amsodentmedical.cl';

/* (2026-11-19) Largo máximo del comentario interno de un documento (el mismo
   tope que usa la ventana: src/components/ComentarioDocumento.jsx). */
const COMENTARIO_DOCUMENTO_MAX = 1000;

@Injectable()
export class LicitacionesService {
  private readonly logger = new Logger('Licitaciones');
  // Aprobador "dueño" del flujo: si él mismo aprueba, no se le notifica.
  private static readonly JEREMIAS = 'jer.consorcio@gmail.com';

  constructor(
    private supabase: SupabaseService,
    private mailings: MailingsService,
    private chat: ChatService,
    private adjudicaciones: MpAdjudicacionesService,
    private cola: MpColaService,
  ) {}

  async findAll(filters?: { estado?: string; creado_por?: string; id_licitacion?: string; exclude_id?: string }) {
    let query = this.supabase.getClient()
      .from('licitaciones')
      .select('*')
      .range(0, 20000)
      .order('id', { ascending: false });

    if (filters?.estado) query = query.eq('estado', filters.estado);
    if (filters?.creado_por) query = query.eq('creado_por', filters.creado_por);
    if (filters?.id_licitacion) query = query.eq('id_licitacion', filters.id_licitacion);
    if (filters?.exclude_id) query = query.neq('id', Number(filters.exclude_id));

    const { data, error } = await query;
    if (error) throw new BadRequestException(error.message);
    return data;
  }

  /* ===========================================================
     LICITACIONES DISPONIBLES (listado para tomar/cargar)
  =========================================================== */
  async listarDisponibles() {
    // Antes de listar se cierran las que ya vencieron. Va acá, y no solo en un
    // proceso programado, para que el listado nunca muestre como pendiente algo
    // a lo que ya no se puede postular, aunque el servidor haya estado caído a
    // la hora del cierre.
    await this.cerrarVencidas().catch(() => null);
    const client = this.supabase.getClient();
    const { data, error } = await client
      .from('licitaciones_disponibles')
      .select('*')
      .order('cargada', { ascending: true })
      .order('created_at', { ascending: false });
    if (error) throw new BadRequestException(error.message);
    const filas = data || [];
    if (!filas.length) return filas;

    /* ¿Ya postulamos? — respuesta inmediata cruzando con NUESTRAS cotizaciones.
       Es la que sirve mientras el proceso está abierto: Mercado Público no
       publica los oferentes hasta que el comprador selecciona proveedor
       (verificado el 2026-08-11: los procesos en «Publicada» y en «Cerrada»
       devuelven la lista de cotizantes vacía), así que preguntarle a la API
       antes de eso no responde nada. Que exista una cotización nuestra con ese
       código sí es un hecho, y se sabe al instante y sin gastar cuota.
       La confirmación oficial contra la API llega después, con el botón de
       revisar, y queda guardada en `datos.postulamos`. */
    const codigos = filas
      .map((f: any) => String(f.id_licitacion || '').trim())
      .filter(Boolean);
    const propias = new Map<string, any>();
    const TANDA = 200;
    for (let i = 0; i < codigos.length; i += TANDA) {
      const { data: lics } = await client
        .from('licitaciones')
        .select('id, id_licitacion, nombre, estado, vendedor_nombre, creado_por, created_at, total_con_iva')
        .in('id_licitacion', codigos.slice(i, i + TANDA));
      for (const l of lics || []) {
        const k = String(l.id_licitacion || '').trim().toLowerCase();
        // Si hubiera más de una, manda la más reciente.
        const prev = propias.get(k);
        if (!prev || String(l.created_at) > String(prev.created_at)) propias.set(k, l);
      }
    }

    return filas.map((f: any) => ({
      ...f,
      cotizacion_propia: propias.get(String(f.id_licitacion || '').trim().toLowerCase()) || null,
    }));
  }

  // Se recuerda cuándo se hizo la última pasada: el listado se pide muchas
  // veces por minuto y no tiene sentido recorrerlo entero en cada una.
  private ultimoCierreVencidas = 0;

  /**
   * Cierra las postulaciones cuyo plazo ya pasó y libera su reserva.
   *
   * Liberar la reserva importa tanto como cerrarla: cada persona puede tener
   * como máximo 3 postulaciones tomadas a la vez, y una que vencía se quedaba
   * ocupando el cupo indefinidamente porque nadie la iba a cargar ya.
   */
  async cerrarVencidas(forzar = false) {
    const CADA_MS = 2 * 60 * 1000;
    if (!forzar && Date.now() - this.ultimoCierreVencidas < CADA_MS) return { revisadas: 0, cerradas: 0 };
    this.ultimoCierreVencidas = Date.now();

    const client = this.supabase.getClient();
    const { data, error } = await client
      .from('licitaciones_disponibles')
      .select('id, datos, tomada_por, cerrada')
      .eq('cerrada', false)
      .eq('cargada', false);
    if (error) {
      // La columna puede no existir todavía: la migración se aplica a mano.
      if (/cerrada|column|schema cache/i.test(error.message)) return { revisadas: 0, cerradas: 0, sin_migracion: true };
      throw new BadRequestException(error.message);
    }

    const vencidas = (data || []).filter((r: any) =>
      LicitacionesService.postulacionVencida(r?.datos?.cierre),
    );
    if (!vencidas.length) return { revisadas: (data || []).length, cerradas: 0 };

    const ahora = new Date().toISOString();
    // En tandas: un `.in()` con cientos de ids arma una URL desmedida.
    let cerradas = 0;
    const TANDA = 200;
    for (let i = 0; i < vencidas.length; i += TANDA) {
      const ids = vencidas.slice(i, i + TANDA).map((r: any) => r.id);
      const { error: errUp } = await client
        .from('licitaciones_disponibles')
        .update({ cerrada: true, cerrada_at: ahora, tomada_por: null, tomada_at: null })
        .in('id', ids);
      if (errUp) throw new BadRequestException(errUp.message);
      cerradas += ids.length;
    }
    return { revisadas: (data || []).length, cerradas };
  }

  // Carga masiva desde xlsx. Inserta solo las que no existan (dedup por
  // id_licitacion, case-insensitive). Guarda las columnas adicionales del
  // archivo (organismo, región, monto, cierre, etc.) en `datos` para
  // prellenar luego la cotización. Devuelve cuántas se insertaron / omitieron.
  // Determina si una fecha de cierre del portal ya pasó. Acepta "DD-MM-YYYY",
  // "DD/MM/YYYY" (con hora opcional), ISO y timestamps. Si no se puede
  // interpretar, se considera NO vencida (no bloquear por falta de dato).
  private static postulacionVencida(cierreRaw: any): boolean {
    const s = String(cierreRaw ?? '').trim();
    if (!s) return false;
    let cierre: Date | null = null;
    // "DD-MM-YYYY[ HH:mm]" o "DD-MM-YY HH:mm" (año de 2 dígitos, formato
    // actual del portal). Sin hora se asume 23:59 (vigente todo el día).
    const m = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4}|\d{2})(?:[ T](\d{1,2}):(\d{2}))?/);
    if (m) {
      const anio = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
      const hh = m[4] != null ? Number(m[4]) : 23;
      const mi = m[5] != null ? Number(m[5]) : 59;
      cierre = new Date(anio, Number(m[2]) - 1, Number(m[1]), hh, mi);
    } else {
      const d = new Date(s);
      cierre = isNaN(d.getTime()) ? null : d;
    }
    if (!cierre) return false;
    return cierre.getTime() < Date.now();
  }

  async bulkDisponibles(rows: any[], subidaPor: string, origen: 'listado' | 'exploracion' = 'listado') {
    const vistos = new Set<string>();
    const limpias: any[] = [];
    for (const r of rows || []) {
      const idl = String(r?.id_licitacion || '').trim();
      if (!idl) continue;
      const key = idl.toLowerCase();
      if (vistos.has(key)) continue;
      vistos.add(key);
      const val = (x: any) => (String(x ?? '').trim() || null);
      // Trae TODAS las columnas: si el frontend ya mandó un objeto `datos`
      // (parser nuevo, con columnas conocidas + extras), se usa tal cual
      // limpiando vacíos; si no, se reconstruye desde los campos planos
      // (compatibilidad con la versión anterior del parser).
      let datos: Record<string, any>;
      if (r?.datos && typeof r.datos === 'object') {
        datos = {};
        for (const [k, v] of Object.entries(r.datos)) datos[k] = val(v);
      } else {
        datos = {
          descripcion: val(r?.descripcion),
          organismo: val(r?.organismo),
          tipo: val(r?.tipo),
          region: val(r?.region),
          monto: val(r?.monto),
          cierre: val(r?.cierre),
          publicacion: val(r?.publicacion),
          url_ficha: val(r?.url_ficha),
          lineas_negocio: val(r?.lineas_negocio),
        };
      }
      limpias.push({ id_licitacion: idl, nombre: String(r?.nombre || '').trim(), datos });
    }
    if (!limpias.length) return { insertados: 0, duplicados: 0, total: 0 };

    // Se trae también el origen: una fila que existe como toma del Explorador
    // ('exploracion') no se ve en el Listado, así que agregarla al Listado no
    // debe quedar en "duplicado silencioso": se PROMUEVE cambiándole el origen
    // (conserva quién la tomó, su estado y su historial).
    let existentes: any[] = [];
    {
      const r1 = await this.supabase.getClient()
        .from('licitaciones_disponibles')
        .select('id, id_licitacion, origen');
      if (r1.error) {
        const msg = [r1.error.message, (r1.error as any).code].filter(Boolean).join(' ').toLowerCase();
        if (!msg.includes('origen') && !msg.includes('42703')) throw new BadRequestException(r1.error.message);
        // Columna `origen` sin migrar: se sigue como antes (todo es Listado).
        const r2 = await this.supabase.getClient().from('licitaciones_disponibles').select('id, id_licitacion');
        if (r2.error) throw new BadRequestException(r2.error.message);
        existentes = r2.data || [];
      } else {
        existentes = r1.data || [];
      }
    }
    const porCodigo = new Map(
      existentes.map((e: any) => [String(e.id_licitacion || '').trim().toLowerCase(), e]),
    );

    const nuevas = limpias.filter((l) => !porCodigo.has(l.id_licitacion.toLowerCase()));
    // Promoción exploración → listado (nunca al revés: subir el xlsx no debe
    // esconderle al Listado una fila que ya estaba ahí).
    const promover = origen === 'listado'
      ? limpias.filter((l) => porCodigo.get(l.id_licitacion.toLowerCase())?.origen === 'exploracion')
      : [];
    const duplicados = limpias.length - nuevas.length - promover.length;

    if (promover.length) {
      const { error: errProm } = await this.supabase.getClient()
        .from('licitaciones_disponibles')
        .update({ origen: 'listado' })
        .in('id', promover.map((l) => porCodigo.get(l.id_licitacion.toLowerCase())!.id));
      if (errProm) throw new BadRequestException(errProm.message);
    }

    if (nuevas.length) {
      const filas = nuevas.map((n) => ({ ...n, subida_por: subidaPor, origen }));
      let { error } = await this.supabase.getClient()
        .from('licitaciones_disponibles')
        .insert(filas);
      // Tolerar columnas aún no migradas (`datos`, `origen`): reintenta sin ellas.
      if (error) {
        const msg = [error.message, (error as any).details, (error as any).hint, (error as any).code]
          .filter(Boolean).join(' ').toLowerCase();
        if (msg.includes('origen')) {
          const sinOrigen = filas.map(({ origen: _o, ...rest }) => rest);
          ({ error } = await this.supabase.getClient().from('licitaciones_disponibles').insert(sinOrigen));
        } else if (msg.includes('datos') || msg.includes('42703')) {
          const sinDatos = filas.map(({ datos, ...rest }) => rest);
          ({ error } = await this.supabase.getClient().from('licitaciones_disponibles').insert(sinDatos));
        }
      }
      if (error) throw new BadRequestException(error.message);
    }
    return { insertados: nuevas.length + promover.length, duplicados, total: limpias.length };
  }

  // Borra TODO el listado de postulaciones disponibles (solo admin, desde el
  // frontend). Útil para reemplazar el listado del día completo. Las tomas del
  // Explorador NO se tocan: viven en otra vista y reemplazar el listado del
  // día no es motivo para soltarle la toma a alguien.
  async eliminarTodasDisponibles() {
    let { error } = await this.supabase.getClient()
      .from('licitaciones_disponibles')
      .delete()
      .gt('id', 0)
      .neq('origen', 'exploracion');
    if (error && /origen|42703/i.test([error.message, (error as any).code].join(' '))) {
      // Columna sin migrar: no existen tomas de exploración, borrar todo.
      ({ error } = await this.supabase.getClient().from('licitaciones_disponibles').delete().gt('id', 0));
    }
    if (error) throw new BadRequestException(error.message);
    return { deleted: true };
  }

  async marcarDisponibleCargada(id: number, cargadaPor: string) {
    const { data, error } = await this.supabase.getClient()
      .from('licitaciones_disponibles')
      .update({ cargada: true, cargada_por: cargadaPor, cargada_at: new Date().toISOString() })
      .eq('id', id)
      .select()
      .single();
    if (error) throw new BadRequestException(error.message);
    return data;
  }

  async desmarcarDisponible(id: number) {
    const { data, error } = await this.supabase.getClient()
      .from('licitaciones_disponibles')
      .update({ cargada: false, cargada_por: null, cargada_at: null })
      .eq('id', id)
      .select()
      .single();
    if (error) throw new BadRequestException(error.message);
    return data;
  }

  // "Tomar" / liberar una postulación (reserva temporal por usuario). Cada
  // usuario puede tener como máximo 3 postulaciones tomadas y pendientes.
  async tomarDisponible(id: number, email: string, tomar: boolean) {
    const client = this.supabase.getClient();
    const correo = (email || '').trim().toLowerCase();
    if (!correo) throw new BadRequestException('Sesión sin usuario válido.');

    if (!tomar) {
      // Liberar: solo si la tomó este usuario.
      const { data, error } = await client
        .from('licitaciones_disponibles')
        .update({ tomada_por: null, tomada_at: null })
        .eq('id', id)
        .ilike('tomada_por', correo)
        .select()
        .maybeSingle();
      if (error) throw new BadRequestException(error.message);
      return data;
    }

    // Tomar: no debe estar tomada por otro.
    // Se intenta traer `datos` para validar la vigencia por fecha de cierre; si la
    // columna aún no está migrada (42703), se omite esa validación.
    let row: any;
    {
      const r1 = await client
        .from('licitaciones_disponibles')
        .select('tomada_por, cargada, datos')
        .eq('id', id)
        .single();
      if (r1.error) {
        const msg = [r1.error.message, (r1.error as any).code].filter(Boolean).join(' ').toLowerCase();
        if (msg.includes('datos') || msg.includes('42703')) {
          const r2 = await client
            .from('licitaciones_disponibles')
            .select('tomada_por, cargada')
            .eq('id', id)
            .single();
          if (r2.error) throw new BadRequestException(r2.error.message);
          row = r2.data;
        } else {
          throw new BadRequestException(r1.error.message);
        }
      } else {
        row = r1.data;
      }
    }
    const dueno = (row?.tomada_por || '').trim().toLowerCase();
    if (dueno && dueno !== correo) {
      throw new BadRequestException(`Esta postulación ya fue tomada por ${row.tomada_por}.`);
    }

    // No se puede tomar una postulación vencida (fuera de la fecha de cierre).
    if (row?.datos && LicitacionesService.postulacionVencida(row.datos.cierre)) {
      throw new BadRequestException('Esta postulación está vencida (fuera de la fecha de cierre) y no se puede tomar.');
    }

    // Límite: máx. 3 tomadas pendientes por usuario (excluyendo esta).
    const { count, error: errCount } = await client
      .from('licitaciones_disponibles')
      .select('id', { count: 'exact', head: true })
      .ilike('tomada_por', correo)
      .eq('cargada', false)
      .neq('id', id);
    if (errCount) throw new BadRequestException(errCount.message);
    if ((count || 0) >= 3) {
      throw new BadRequestException('Ya tienes 3 postulaciones tomadas. Crea la cotización de alguna para liberar un cupo.');
    }

    const { data, error } = await client
      .from('licitaciones_disponibles')
      .update({ tomada_por: correo, tomada_at: new Date().toISOString() })
      .eq('id', id)
      .select()
      .single();
    if (error) throw new BadRequestException(error.message);

    // Aviso al equipo, sin bloquear la toma: si el chat falla, la postulación
    // igual quedó tomada y el error solo se registra en el log.
    void this.avisarTomaEnChat(data, correo).catch((e) =>
      this.logger.warn(`Aviso de toma no enviado: ${String(e?.message || e)}`),
    );
    return data;
  }

  /* Publica en la sala General (y al grupo de WhatsApp, si el puente está
     configurado) que alguien tomó una postulación. El equipo se enteraba
     recién al mirar el listado; con 3 cupos por persona y cierres el mismo
     día, saber al tiro quién está en qué evita tomas repetidas de facto. */
  private async avisarTomaEnChat(row: any, correo: string) {
    const client = this.supabase.getClient();

    // Nombre del que toma: del perfil; si no hay, la parte local del correo.
    let nombre = '';
    try {
      const { data: perfil } = await client
        .from('profiles')
        .select('nombre')
        .ilike('email', correo)
        .maybeSingle();
      nombre = String(perfil?.nombre || '').trim();
    } catch { /* sin perfil no se cae el aviso */ }
    if (!nombre) nombre = correo.split('@')[0];

    const codigo = String(row?.id_licitacion || '').trim();
    const titulo = String(row?.nombre || '').trim();
    const cierre = String(row?.datos?.cierre || '').trim();
    const partes = [`📌 ${nombre} tomó la postulación ${codigo}`];
    if (titulo) partes.push(`«${titulo.slice(0, 120)}»`);
    if (cierre) partes.push(`(cierra ${cierre})`);
    const texto = partes.join(' ');

    const { data: sala } = await client
      .from('chat_salas')
      .select('id')
      .eq('es_general', true)
      .maybeSingle();
    if (sala?.id) {
      await client.from('chat_mensajes').insert([{
        sala_id: sala.id,
        autor_email: 'avisos@amsodent',
        autor_nombre: 'Avisos',
        tipo: 'texto',
        texto,
      }]);
    }

    // El espejo en WhatsApp sigue el mismo camino que un mensaje escrito en la
    // General. Si el puente no está configurado, enviarWhatsApp lo dice y ya.
    await this.chat.enviarWhatsApp({ autor: 'Avisos', texto });
  }

  async eliminarDisponible(id: number) {
    const { error } = await this.supabase.getClient()
      .from('licitaciones_disponibles')
      .delete()
      .eq('id', id);
    if (error) throw new BadRequestException(error.message);
    return { deleted: true };
  }

  /* ===========================================================
     FICHA EN VIVO DESDE MERCADO PÚBLICO
     Dos APIs según el tipo de proceso (mismo ticket, env
     MERCADO_PUBLICO_TICKET — nunca llega al frontend):
     - Códigos ...-COTxx  → API Compra Ágil v2 (api2.mercadopublico.cl)
     - Resto (LE/LP/LQ/LR/L1/CO…) → API Licitaciones v1
       (api.mercadopublico.cl/servicios/v1/publico/licitaciones.json)
     Ambas respuestas se normalizan a una "ficha" común que el
     frontend solo renderiza: { fuente, codigo, nombre, descripcion,
     estado, tono, chips[], secciones[{titulo, filas[[k,v]]}],
     productos[], url_acta }.
  =========================================================== */

  private static fmtFechaMP(v: any): string {
    if (!v) return '';
    const d = new Date(v);
    if (Number.isNaN(d.getTime())) return String(v);
    return d.toLocaleString('es-CL', { dateStyle: 'short', timeStyle: 'short' });
  }

  private static fmtMontoMP(n: any, moneda = ''): string {
    const num = Number(n);
    if (!Number.isFinite(num) || num <= 0) return '';
    return `$${Math.round(num).toLocaleString('es-CL')}${moneda ? ` ${moneda}` : ''}`;
  }

  private mpTicket(): string {
    const ticket = (process.env.MERCADO_PUBLICO_TICKET || '').trim();
    if (!ticket) {
      throw new BadRequestException(
        'MERCADO_PUBLICO_TICKET no está configurado en el servidor; agrega el ticket de la API de ChileCompra.',
      );
    }
    return ticket;
  }

  /**
   * Mercado Público es LENTO: medido el 2026-08-11 contra la API v2, una
   * consulta cualquiera tarda entre 12 y 29 segundos. El timeout estaba en
   * 20 s, o sea POR DEBAJO del tiempo normal de respuesta: casi toda consulta
   * con resultados se abortaba sola. De ahí venían los «error» que aparecían
   * junto a cada palabra clave, con el mensaje opaco «The operation was
   * aborted due to timeout».
   *
   * El techo real no es nuestro: su propio gateway corta a los ~29,5 s y
   * devuelve 504. Se espera hasta 35 s para alcanzar a VER ese 504 —con 20 s
   * abortábamos antes y nunca sabíamos si había sido ellos o la red— sin
   * quedarnos colgados si la conexión se muere sin respuesta.
   */
  private static readonly MP_TIMEOUT_MS = 35000;

  private async mpFetch(
    url: string,
    headers: Record<string, string> = {},
    timeoutMs = LicitacionesService.MP_TIMEOUT_MS,
  ): Promise<any> {
    let res: globalThis.Response;
    try {
      // (2026-10-21) Limitador global: nunca más de las conexiones permitidas hacia cada API.
      res = await mpLimitador.con(url, () => fetch(url, { headers, signal: AbortSignal.timeout(timeoutMs) }));
    } catch (e: any) {
      throw new BadRequestException(
        `No se pudo consultar Mercado Público: ${String(e?.message || e).slice(0, 120)}`,
      );
    }
    const json: any = await res.json().catch(() => null);
    if (res.status === 429) {
      /* La v1 devuelve 429 por dos motivos distintos: la cuota diaria agotada
         y "peticiones simultáneas" (código 10500), que pasa incluso con
         consultas seguidas de a una. El segundo se arregla esperando unos
         segundos; se marca en el error para que quien llama pueda reintentar. */
      /* (2026-12-10) La v2 (Compra Ágil, api2) no trae `Mensaje`: su texto va en
         errors[0].mensaje. Leyendo solo `Mensaje`, CADA 429 de la v2 se tomaba
         por «cuota agotada» y el robot se pausaba hasta la medianoche. El
         2026-12-10 se pausó a las 09:01 tras 27 consultas y a las 16:30 la API
         respondía normal con el mismo ticket: no era la cuota. En la v2 un 429
         es «bajar el ritmo» salvo que su texto hable de cuota. */
      const textoMp = String(json?.Mensaje || json?.errors?.[0]?.mensaje || json?.message || '').trim();
      const esV2 = /api2\.mercadopublico\.cl/i.test(url);
      const simultaneas = /simult/i.test(textoMp) || (esV2 && !/cuota|diari|quota/i.test(textoMp));
      const err: any = new BadRequestException(
        simultaneas
          ? `Mercado Público rechazó la consulta por peticiones simultáneas (429${textoMp ? `: ${textoMp.slice(0, 80)}` : ''}); vuelve a intentarlo en unos segundos.`
          : `Se agotó la cuota diaria del ticket de Mercado Público; se restablece al día siguiente.${textoMp ? ` (MP: ${textoMp.slice(0, 80)})` : ''}`,
      );
      err.mpSimultaneas = simultaneas;
      throw err;
    }
    return { res, json };
  }

  /* (2026-10-21) Caché de fichas (tabla mp_fichas_cache): la copia guardada se
     muestra al tiro y la API —12 a 29 s por ficha, 504 frecuentes— solo se
     consulta si no hay copia, si es más vieja que FICHA_FRESCA_MS o si el
     usuario pide «Actualizar». Si la API falla y hay copia, se devuelve la
     copia marcada como vencida en vez de un error. Sin la migración
     20261021_mp_productos_fichas la caché simplemente no existe y se consulta
     en vivo como antes. */
  private static readonly FICHA_FRESCA_MS = 6 * 3600 * 1000;

  async mercadoPublicoDetalle(codigo: string, opts: { refrescar?: boolean } = {}) {
    const ticket = this.mpTicket();
    const cod = String(codigo || '').trim();
    if (!/^[A-Za-z0-9-]{3,40}$/.test(cod)) {
      throw new BadRequestException('Código de proceso inválido.');
    }
    const client = this.supabase.getClient();
    const claveCache = cod.toUpperCase();
    const { data: previa } = await client
      .from('mp_fichas_cache')
      .select('ficha, consultado_at')
      .eq('codigo', claveCache)
      .maybeSingle();
    const copia: any = previa || null;
    const edad = copia?.consultado_at ? Date.now() - Date.parse(copia.consultado_at) : Infinity;
    if (!opts.refrescar && copia?.ficha && edad < LicitacionesService.FICHA_FRESCA_MS) {
      return { ...copia.ficha, cache: { consultado_at: copia.consultado_at, vencida: false } };
    }
    let ficha: any;
    try {
      ficha = /-COT\w*$/i.test(cod)
        ? await this.fichaCompraAgil(cod, ticket)
        : await this.fichaLicitacion(cod, ticket);
    } catch (e: any) {
      if (copia?.ficha) {
        return {
          ...copia.ficha,
          cache: { consultado_at: copia.consultado_at, vencida: true, error: String(e?.message || e).slice(0, 200) },
        };
      }
      throw e;
    }
    const ahora = new Date().toISOString();
    const { error: errCache } = await client
      .from('mp_fichas_cache')
      .upsert([{ codigo: claveCache, ficha, consultado_at: ahora }]);
    if (errCache && !/does not exist|schema cache/i.test(errCache.message)) {
      this.logger.warn(`No se pudo guardar la ficha ${cod} en caché: ${errCache.message}`);
    }
    return { ...ficha, cache: errCache ? null : { consultado_at: ahora, vencida: false } };
  }

  /* ===========================================================
     ¿YA POSTULAMOS A ESTE PROCESO?
     -----------------------------------------------------------
     Mercado Público publica los oferentes de una Compra Ágil en
     `proveedores_cotizando`, con su RUT. Buscando ahí el RUT de
     la empresa se sabe con certeza si la postulación ya se envió,
     sin depender de que alguien la haya marcado en el sistema.

     Solo sirve para Compra Ágil: la API v1 de licitaciones
     publica únicamente a los ADJUDICADOS, así que mientras el
     proceso no se resuelva no hay forma de saber quién ofertó.
     Eso se informa como «no se puede saber», que es distinto de
     «no postulamos».

     El resultado se guarda en la columna `datos` (jsonb) de la
     postulación, para no repetir la consulta ni gastar cuota de
     más: una vez que se postuló, eso ya no cambia.
  =========================================================== */
  private rutEmpresaMp(): string {
    const rut = String(process.env.MP_RUT_EMPRESA || '').replace(/[^0-9kK]/g, '').toUpperCase();
    if (!rut) {
      throw new BadRequestException(
        'Falta configurar MP_RUT_EMPRESA en el servidor: sin el RUT de la empresa no se puede saber si la oferta es nuestra.',
      );
    }
    return rut;
  }

  /** Consulta un proceso y devuelve qué se sabe de nuestra participación. */
  private async consultarPostulacion(codigo: string, ticket: string, rutEmpresa: string) {
    if (!/-COT\w*$/i.test(codigo)) {
      return {
        postulamos: null as boolean | null,
        nota: 'La API de licitaciones solo publica a los adjudicados: hasta que se resuelva no se puede saber quién ofertó.',
      };
    }
    const { res, json } = await this.mpFetch(
      `https://api2.mercadopublico.cl/v2/compra-agil/${encodeURIComponent(codigo)}`,
      { ticket },
    );
    if (res.status === 404) {
      return { postulamos: null as boolean | null, nota: 'El proceso no existe en Mercado Público.' };
    }
    if (!res.ok || json?.success !== 'OK') {
      const err = json?.errors?.[0]?.mensaje;
      if (!err && res.status >= 502 && res.status <= 504) {
        throw new Error('Mercado Público tardó demasiado y cortó la consulta');
      }
      throw new Error(err || `HTTP ${res.status}`);
    }
    const p = json.payload || {};
    const cotizantes: any[] = Array.isArray(p.proveedores_cotizando) ? p.proveedores_cotizando : [];
    const norm = (r: unknown) => String(r || '').replace(/[^0-9kK]/g, '').toUpperCase();
    const nuestra = cotizantes.find((c) => norm(c?.rut_proveedor) === rutEmpresa) || null;
    const estadoCodigo = String(p?.estado?.codigo || '').toLowerCase() || null;
    // Sin cotizantes publicados todavía no se puede afirmar que no postulamos:
    // los procesos abiertos suelen no mostrar las ofertas hasta el cierre.
    if (!cotizantes.length) {
      return {
        postulamos: null as boolean | null,
        estado_mp: p?.estado?.glosa || null,
        estado_codigo: estadoCodigo,
        nota: 'Mercado Público aún no publica las ofertas de este proceso.',
      };
    }
    const ganadora = cotizantes.find(fueSeleccionado) || null;
    /* (2026-12-10) Amsodent suele mandar VARIAS ofertas a la misma Compra Ágil
       (una por versión de la cotización). Antes solo se miraba la primera: si
       la elegida era la segunda, «nos_seleccionaron» daba false y el proceso
       se habría marcado Perdida «adjudicada a AMSODENT». */
    const nuestras = cotizantes.filter((c) => norm(c?.rut_proveedor) === rutEmpresa);
    const nuestraElegida = nuestras.find(fueSeleccionado) || null;
    return {
      postulamos: !!nuestra,
      monto: nuestra ? Number(nuestra.monto_total) || null : null,
      montos_nuestros: nuestras.map((c) => Number(c?.monto_total) || 0).filter((n) => n > 0),
      monto_elegido_nuestro: nuestraElegida ? Number(nuestraElegida.monto_total) || null : null,
      ofertas: cotizantes.length,
      estado_mp: p?.estado?.glosa || null,
      estado_codigo: estadoCodigo,
      // Desenlace de la Compra Ágil. El flag viene plano en cada cotizante
      // (ver fueSeleccionado): leerlo anidado dejaba a TODAS sin resolver.
      hay_seleccionado: !!ganadora,
      nos_seleccionaron: !!nuestraElegida,
      seleccionado_por: ganadora ? String(ganadora.razon_social || '').slice(0, 120) || null : null,
      // (2026-12-08) Monto de la oferta elegida: con el nuestro dice si se perdió por precio.
      monto_ganador: ganadora ? Number(ganadora.monto_total) || null : null,
    };
  }

  /**
   * Revisa un lote de postulaciones del listado y anota en cada una si la
   * oferta ya fue enviada. `ids` limita a filas concretas; sin `ids` toma las
   * que aún no se han revisado y siguen abiertas.
   */
  /* ── Encolar la verificación de postulaciones (2026-10-21) ──
     Misma selección de candidatas que verificarPostulaciones, pero sin
     consultar: deja un trabajo «postulacion» por postulación y el robot los
     resuelve. La pantalla sigue el avance por lote. */
  async encolarVerificacionPostulaciones(
    body: { ids?: number[]; lote?: number; revisarTodas?: boolean } | undefined,
    solicitadoPor: string | null,
  ) {
    this.mpTicket();
    this.rutEmpresaMp();
    const client = this.supabase.getClient();
    const ids = Array.isArray(body?.ids) ? body!.ids!.map(Number).filter(Number.isFinite) : null;
    let query = client
      .from('licitaciones_disponibles')
      .select('id, id_licitacion, datos')
      .order('created_at', { ascending: false })
      .limit(1000);
    if (ids?.length) query = query.in('id', ids);
    const { data, error } = await query;
    if (error) throw new BadRequestException(error.message);
    const candidatas = (data || []).filter((r: any) => {
      if (ids?.length) return true;
      if (r?.datos?.postulamos === true) return false;
      if (body?.revisarTodas) return true;
      return r?.datos?.postulamos == null;
    });
    const tope = Math.max(1, Math.min(1000, Number(body?.lote) || 500));
    const elegidas = candidatas.slice(0, tope);
    const r = await this.cola.encolar(
      elegidas.map((row: any) => ({
        tipo: 'postulacion' as const,
        clave: row.id,
        prioridad: 4,
        payload: { codigo: String(row.id_licitacion || '').trim() },
      })),
      { solicitadoPor },
    );
    return { ...r, candidatas: candidatas.length, elegidas: elegidas.length };
  }

  async verificarPostulaciones(body?: { ids?: number[]; lote?: number; revisarTodas?: boolean }) {
    const ticket = this.mpTicket();
    const rutEmpresa = this.rutEmpresaMp();
    const client = this.supabase.getClient();

    const ids = Array.isArray(body?.ids) ? body!.ids!.map(Number).filter(Number.isFinite) : null;
    let query = client
      .from('licitaciones_disponibles')
      .select('id, id_licitacion, datos')
      .order('created_at', { ascending: false })
      .limit(1000);
    if (ids?.length) query = query.in('id', ids);
    const { data, error } = await query;
    if (error) throw new BadRequestException(error.message);

    const candidatas = (data || []).filter((r: any) => {
      if (ids?.length) return true; // explícitas: se revisan aunque ya tengan dato
      // Ya se confirmó que postulamos: no cambia, no se vuelve a preguntar.
      if (r?.datos?.postulamos === true) return false;
      if (body?.revisarTodas) return true;
      // Sin marca previa, o marcada como «no se pudo saber».
      return r?.datos?.postulamos == null;
    });

    const lote = Math.max(1, Math.min(200, Number(body?.lote) || 24));
    const aRevisar = candidatas.slice(0, lote);

    const CONCURRENCIA = 12; // el mismo techo medido para esta API
    let revisadas = 0;
    let conPostulacion = 0;
    let sinDato = 0;
    const errores: string[] = [];

    for (let i = 0; i < aRevisar.length; i += CONCURRENCIA) {
      await Promise.all(aRevisar.slice(i, i + CONCURRENCIA).map(async (row: any) => {
        const codigo = String(row.id_licitacion || '').trim();
        revisadas += 1;
        let resultado: any;
        try {
          resultado = await this.consultarPostulacion(codigo, ticket, rutEmpresa);
        } catch (e: any) {
          errores.push(`${codigo}: ${String(e?.message || e).slice(0, 120)}`);
          return;
        }
        if (resultado.postulamos === true) conPostulacion += 1;
        else if (resultado.postulamos == null) sinDato += 1;
        const datos = {
          ...(row.datos || {}),
          postulamos: resultado.postulamos,
          postulamos_at: new Date().toISOString(),
          postulamos_monto: resultado.monto ?? null,
          postulamos_ofertas: resultado.ofertas ?? null,
          postulamos_nota: resultado.nota ?? null,
        };
        const { error: errUp } = await client
          .from('licitaciones_disponibles')
          .update({ datos })
          .eq('id', row.id);
        if (errUp) errores.push(`${codigo}: ${errUp.message.slice(0, 120)}`);
      }));
    }

    return {
      revisadas,
      con_postulacion: conPostulacion,
      sin_dato: sinDato,
      restantes: Math.max(0, candidatas.length - revisadas),
      errores,
    };
  }

  // ── Buscador (sección "Explorar Mercado Público") ───────────────────────
  // - fuente 'agil': búsqueda server-side de la API v2 (keyword q, región,
  //   estado, paginación real).
  // - fuente 'licitaciones': la API v1 NO busca por keyword; se descarga el
  //   listado de licitaciones ACTIVAS (1 request), se cachea 10 minutos en
  //   memoria (cuida la cuota diaria del ticket) y se filtra/pagina aquí.
  private static readonly ESTADOS_V1: Record<number, string> = {
    5: 'Publicada', 6: 'Cerrada', 7: 'Desierta', 8: 'Adjudicada', 18: 'Revocada', 19: 'Suspendida',
  };
  // key: 'activas' o el día consultado (DDMMYYYY), para no mezclar listados.
  private mpCacheActivas: { data: any[]; ts: number; key: string } | null = null;

  /* ── Match de keywords contra Compra Ágil ─────────────────────────────
     Tres mañas de la búsqueda de la API v2, todas medidas contra la API real:

     · Une las palabras de una frase con O, no con Y (2026-08-12: "Lidocaína 2"
       devuelve 1.469 procesos porque el "2" calza solo, y una remodelación de
       Carabineros terminó dentro de una búsqueda dental)... SALVO que cada
       palabra lleve "+" adelante: "+insumos +dentales" exige AMBAS y devuelve
       21 contra los 1.302 del O implícito (2026-08-13). Las comillas no
       sirven: responden HTTP 500.
     · NO normaliza tildes del lado de la consulta (sí del texto): "lidocaína"
       devuelve 0 y "lidocaina" devuelve 3. Toda palabra acentuada del catálogo
       devolvía cero hasta que se les quitó la tilde al enviarlas.
     · El "+" no es un Y perfecto (2 de 21 llegaron sin ambas palabras), así
       que lo que VUELVE igual se verifica: todas las palabras significativas
       deben aparecer en nombre+descripción — el mismo criterio que ya usaba
       la fuente de licitaciones (v1). */
  private static readonly STOP_MP = new Set([
    'de', 'del', 'la', 'las', 'el', 'los', 'lo', 'y', 'o', 'u', 'a', 'e',
    'en', 'con', 'para', 'por', 'al', 'un', 'una', 'unos', 'unas',
  ]);

  private static normTexto(s: any): string {
    return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  }

  /** Palabras que discriminan, reducidas a su raíz singular. */
  private static palabrasSignificativas(kw: string): string[] {
    return LicitacionesService.normTexto(kw)
      .split(/\s+/)
      .filter((w) => w.length >= 3 && !LicitacionesService.STOP_MP.has(w))
      .map((w) =>
        w.endsWith('es') && w.length > 4 && !/[aeiou]es$/.test(w) ? w.slice(0, -2)
        : w.endsWith('s') && w.length > 3 ? w.slice(0, -1)
        : w,
      );
  }

  /** ¿El texto contiene TODAS las palabras significativas del término? */
  private static calzaTermino(kw: string, texto: string): boolean {
    const sig = LicitacionesService.palabrasSignificativas(kw);
    if (!sig.length) return true; // término sin palabras útiles: no se filtra
    const t = LicitacionesService.normTexto(texto);
    return sig.every((w) => t.includes(w));
  }

  /** El término como se envía a la API: solo sus palabras con contenido, SIN
   *  tildes (con tilde la API devuelve 0), y si son varias, cada una con "+"
   *  adelante para que la API exija TODAS en vez de unirlas con O. */
  private static terminoParaApi(kw: string): string {
    const utiles = LicitacionesService.normTexto(kw)
      .split(/\s+/)
      .filter((w) => w.length >= 3 && !LicitacionesService.STOP_MP.has(w));
    // Sin palabras útiles se envía tal cual (sin tildes): mejor ruido visible
    // que un término que desaparece en silencio.
    if (!utiles.length) return LicitacionesService.normTexto(kw).trim() || String(kw || '').trim();
    return utiles.length === 1 ? utiles[0] : utiles.map((w) => `+${w}`).join(' ');
  }

  private static mapItemAgil(it: any) {
    const tipo = LicitacionesService.tipoProceso(it?.codigo || '');
    return {
      codigo: it?.codigo || '',
      tipo_sigla: tipo.sigla,
      tipo_label: tipo.label,
      tipo_familia: tipo.familia,
      nombre: it?.nombre || '',
      estado: it?.estado?.glosa || it?.estado?.codigo || '',
      estado_codigo: it?.estado?.codigo || '',
      convocatoria: it?.convocatoria?.descripcion || '',
      organismo: it?.institucion?.organismo_comprador || '',
      region: it?.institucion?.nombre_region || '',
      monto_clp: it?.montos?.monto_disponible_clp ?? null,
      fecha_publicacion: it?.fechas?.fecha_publicacion || null,
      fecha_cierre: it?.fechas?.fecha_cierre || null,
      ofertas: it?.resumen?.total_ofertas_recibidas ?? null,
    };
  }

  async mercadoPublicoBuscar(params: {
    fuente?: string;
    q?: string;
    region?: string;
    estado?: string;
    desde?: string;
    hasta?: string;
    pagina?: string | number;
    tamano?: string | number;
  }) {
    const ticket = this.mpTicket();
    const fuente = params?.fuente === 'licitaciones' ? 'licitaciones'
      : params?.fuente === 'todas' ? 'todas'
      : 'agil';

    // Varias keywords separadas por coma → una consulta por keyword. El tope NO
    // es de la API (que acepta un término por llamada): es nuestro, para acotar
    // cuántas llamadas gasta una sola búsqueda de la cuota diaria del ticket.
    // Cada keyword se expande a singular/plural, así que el gasto real es ~2×.
    // Lo que sobra se informa en la respuesta: antes se descartaba en silencio y
    // el usuario creía haber buscado términos que nunca se enviaron.
    //
    // Se recorta por CANTIDAD de palabras, nunca por largo del texto. Antes
    // había un slice(0, 300) sobre la cadena completa, aplicado ANTES de
    // separarla por comas: con el catálogo de 80 términos —1.566 caracteres—
    // solo pasaban 16, la última partida a la mitad («Cepillo pró», que además
    // se consultaba así), y las otras 65 se perdían sin aviso. El tope de 80
    // nunca alcanzaba a aplicarse y `ignoradas` siempre iba vacío, así que la
    // búsqueda decía haber mirado todo el catálogo cuando había visto la quinta
    // parte.
    const MAX_KEYWORDS = 80;
    const MAX_LARGO_TERMINO = 80;
    const solicitadas = String(params?.q || '')
      .split(',')
      .map((s) => s.trim().slice(0, MAX_LARGO_TERMINO))
      .filter(Boolean);
    const keywords = solicitadas.slice(0, MAX_KEYWORDS);
    const ignoradas = solicitadas.slice(MAX_KEYWORDS);
    const pagina = Math.max(1, Number(params?.pagina) || 1);
    const tamano = Math.min(50, Math.max(10, Number(params?.tamano) || 15));
    // Rango por fecha de publicación (YYYY-MM-DD), igual que el portal.
    const RE_FECHA = /^\d{4}-\d{2}-\d{2}$/;
    const pubDesde = RE_FECHA.test(String(params?.desde || '')) ? String(params!.desde) : '';
    const pubHasta = RE_FECHA.test(String(params?.hasta || '')) ? String(params!.hasta) : '';

    // Fuente combinada: una sola búsqueda sobre las DOS APIs. Compra Ágil gasta
    // una consulta por palabra; Licitaciones es una sola llamada cacheada que se
    // filtra en memoria, así que sumarla casi no encarece la búsqueda.
    //
    // Los filtros de región, estado y rango de fechas solo afectan a Compra
    // Ágil: la API de licitaciones no los soporta (ver buscarLicitacionesV1).
    if (fuente === 'todas') {
      const [agil, lics] = await Promise.all([
        this.mercadoPublicoBuscar({ ...params, fuente: 'agil' }),
        // Si la v1 falla (suele ser por peticiones seguidas), no se pierde la
        // búsqueda completa: se devuelve lo de Compra Ágil y se avisa aparte.
        this.buscarLicitacionesV1(keywords, pubDesde, ticket)
          .catch((e) => ({ items: [] as any[], actualizado: null, error: String(e?.message || e) } as any)),
      ]);
      const items = [...(agil?.items || []), ...(lics?.items || [])];
      return {
        fuente: 'todas',
        items,
        paginacion: { numero_pagina: 1, total_paginas: 1, total_resultados: items.length },
        por_keyword: agil?.por_keyword,
        ...(agil?.ignoradas ? { ignoradas: agil.ignoradas, max_keywords: MAX_KEYWORDS } : {}),
        conteo_fuente: {
          compra_agil: (agil?.items || []).length,
          licitaciones: (lics?.items || []).length,
        },
        ...(lics?.error ? { error_licitaciones: lics.error } : {}),
        actualizado: lics?.actualizado || undefined,
      };
    }

    if (fuente === 'agil') {
      // La API v2 busca por palabra COMPLETA ("dental" NO encuentra
      // "DENTALES"), a diferencia del buscador del portal que calza ambas.
      // Para obtener los mismos resultados, cada keyword se consulta también
      // con su variante singular/plural. Las frases cambian de número TODAS
      // sus palabras ("insumos dentales" → "insumo dental"); las formas
      // mixtas ("INSUMO DENTALES") no se cubren, pero suelen caer igual por
      // las keywords de una sola palabra del catálogo.
      const varPalabra = (w: string): string | null => {
        if (w.length < 3) return null;
        if (w.endsWith('es') && !/[aeiouáéíóú]es$/.test(w)) return w.slice(0, -2); // dentales → dental
        if (w.endsWith('s')) return w.slice(0, -1); // resinas → resina
        if (/[aeiouáéíóú]$/.test(w)) return `${w}s`; // resina → resinas
        return `${w}es`; // dental → dentales
      };
      const varianteDe = (kw: string): string | null => {
        const k = kw.toLowerCase();
        if (k.length < 3) return null;
        if (!/\s/.test(k)) return varPalabra(k);
        const v = k.split(/\s+/).map((w) => varPalabra(w) ?? w).join(' ');
        return v === k ? null : v;
      };
      // Cada término recuerda de QUÉ palabra del catálogo salió: los match se
      // reportan con la palabra original ("Insumos dentales"), nunca con la
      // variante interna ("insumo dental") que nadie escribió.
      const terminos: { t: string; base: string }[] = [];
      const yaEsta = (s: string) => terminos.some((x) => x.t.toLowerCase() === s.toLowerCase());
      for (const kw of keywords) {
        if (!yaEsta(kw)) terminos.push({ t: kw, base: kw });
        const v = varianteDe(kw);
        if (v && !yaEsta(v)) terminos.push({ t: v, base: kw });
      }

      const buildQp = (kw: string, tam: number, pag: number) => {
        const qp = new URLSearchParams();
        if (kw) qp.set('q', kw);
        const region = Number(params?.region);
        if (Number.isFinite(region) && region >= 1 && region <= 16) qp.set('region', String(region));
        const estado = String(params?.estado || '').trim();
        if (estado) qp.set('estado', estado);
        if (pubDesde) qp.set('publicado_desde', pubDesde);
        if (pubHasta) qp.set('publicado_hasta', pubHasta);
        qp.set('tamano_pagina', String(tam));
        qp.set('numero_pagina', String(pag));
        qp.set('ordenar_por', 'FechaPublicacion');
        return qp;
      };

      // Un solo término (o ninguno): paginación real de la API.
      if (terminos.length <= 1) {
        const { res, json } = await this.mpFetch(
          `https://api2.mercadopublico.cl/v2/compra-agil?${buildQp(terminos[0]?.t || '', tamano, pagina).toString()}`,
          { ticket },
        );
        if (!res.ok || json?.success !== 'OK' || !json?.payload) {
          const err = json?.errors?.[0];
          throw new BadRequestException(
            `Mercado Público respondió ${err?.codigo || res.status}: ${err?.mensaje || 'error desconocido.'}`,
          );
        }
        const pg = json.payload?.paginacion || {};
        return {
          fuente,
          items: (json.payload?.items || []).map(LicitacionesService.mapItemAgil),
          paginacion: {
            numero_pagina: pg?.numero_pagina ?? pagina,
            total_paginas: pg?.total_paginas ?? 1,
            total_resultados: pg?.total_resultados ?? 0,
          },
        };
      }

      // Varios términos: una consulta por término EN PARALELO, combinadas sin
      // duplicados y ordenadas por fecha de publicación. Cada término consume
      // 1 consulta de la cuota diaria.
      //
      // Medido el 2026-08-11 (ver MP_TIMEOUT_MS): el gateway de Mercado Público
      // CORTA SOLO a los ~29,5 s devolviendo 504, y su latencia depende del
      // tamaño de página. Con 6 consultas en paralelo, pidiendo 30 resultados
      // fallaron las 6 de 6; pidiendo 10, respondieron 4 de 6 en 23-26 s. Y no
      // se puede bajar más: `tamano_pagina` < 10 lo rechaza con HTTP 400.
      // Por eso se pide el mínimo... pero se RECORREN las páginas que hagan
      // falta: quedarse con la primera dejaba fuera 55 de los 65 procesos de
      // "dental" (2026-08-13). Con el "+" del Y-lógico los totales por término
      // son chicos y honestos, así que casi todos caben en 1-2 páginas; el
      // tope de 10 páginas (100 procesos) es un freno para términos que aun
      // así exploten — si se alcanza, `traidos` < `total` lo delata en el
      // detalle por palabra.
      const TAM_MULTI = 10;
      const MAX_PAGINAS_TERMINO = 10;
      const pedirTermino = async (kw: string, tam: number) => {
        const q = LicitacionesService.terminoParaApi(kw);
        const crudos: any[] = [];
        let total = 0;
        let paginas = 1;
        for (let pag = 1; pag <= paginas; pag++) {
          const { res, json } = await this.mpFetch(
            `https://api2.mercadopublico.cl/v2/compra-agil?${buildQp(q, tam, pag).toString()}`,
            { ticket },
          );
          if (!res.ok || json?.success !== 'OK' || !json?.payload) {
            // Una página posterior caída no bota el término: se devuelve lo ya
            // traído y `traidos` < `total` deja constancia de que faltó.
            if (pag > 1) break;
            const err = json?.errors?.[0];
            // 502/503/504 son el gateway de ellos rindiéndose, no un problema de
            // la palabra buscada: conviene decirlo con todas sus letras para no
            // mandar a nadie a revisar una keyword que está bien.
            if (!err?.mensaje && res.status >= 502 && res.status <= 504) {
              throw new Error('Mercado Público tardó demasiado y cortó la consulta');
            }
            throw new Error(err?.mensaje || `HTTP ${res.status}`);
          }
          total = Number(json.payload?.paginacion?.total_resultados || 0);
          paginas = Math.min(MAX_PAGINAS_TERMINO, Number(json.payload?.paginacion?.total_paginas || 1));
          crudos.push(...(json.payload?.items || []).map(LicitacionesService.mapItemAgil));
        }
        // Lo que vuelve se verifica contra el nombre y la descripción: deben
        // estar TODAS las palabras significativas, como en la fuente v1.
        return {
          total,
          items: crudos.filter((it: any) =>
            LicitacionesService.calzaTermino(kw, `${it.nombre} ${it.convocatoria}`),
          ),
        };
      };

      const consultarTermino = async ({ t, base }: { t: string; base: string }) => {
        try {
          return { q: t, base, ...(await pedirTermino(t, TAM_MULTI)) };
        } catch (e1: any) {
          const msg1 = String(e1?.message || e1);
          // Sin cuota no sirve reintentar: solo gastaría otra llamada.
          if (/cuota/i.test(msg1)) {
            return { q: t, base, total: 0, items: [] as any[], error: msg1.slice(0, 140) };
          }
          // Un reintento, con los mismos parámetros: ya se está pidiendo la
          // página mínima que acepta la API, así que no hay nada más chico a
          // lo que bajar. El corte de ellos es intermitente —el mismo término
          // que falla vuelve a responder al rato— y una segunda pasada recupera
          // la mayoría.
          try {
            return { q: t, base, ...(await pedirTermino(t, TAM_MULTI)) };
          } catch (e2: any) {
            return { q: t, base, total: 0, items: [] as any[], error: String(e2?.message || e2).slice(0, 140) };
          }
        }
      };

      // En tandas y no todas a la vez: con decenas de términos, un Promise.all
      // plano abría más de cien conexiones simultáneas contra Mercado Público y
      // la API empezaba a rechazarlas. Tampoco conviene subirlo: a 12 en
      // paralelo la latencia se pega a los 29,4 s, justo contra el corte del
      // gateway, y empiezan a caer consultas que a 6 sí responden.
      const CONCURRENCIA = 6;
      const porKeyword: Awaited<ReturnType<typeof consultarTermino>>[] = [];
      for (let i = 0; i < terminos.length; i += CONCURRENCIA) {
        porKeyword.push(...await Promise.all(terminos.slice(i, i + CONCURRENCIA).map(consultarTermino)));
      }
      /* Cada resultado dice QUÉ palabra del catálogo lo trajo
         (`match_keywords`, siempre la base — no la variante interna). Además
         de mostrarse en la pantalla, es la trazabilidad que faltaba cuando un
         proceso raro aparecía en la búsqueda y nadie podía decir por cuál
         palabra entró. Un proceso traído por varias palabras las acumula. */
      const porCodigo = new Map<string, any>();
      for (const r of porKeyword) {
        for (const it of r.items) {
          if (!it.codigo) continue;
          const prev = porCodigo.get(it.codigo);
          if (prev) {
            if (!prev.match_keywords.includes(r.base)) prev.match_keywords.push(r.base);
          } else {
            porCodigo.set(it.codigo, { ...it, match_keywords: [r.base] });
          }
        }
      }
      const combinados = [...porCodigo.values()];
      combinados.sort((a, b) => String(b.fecha_publicacion || '').localeCompare(String(a.fecha_publicacion || '')));
      return {
        fuente,
        items: combinados,
        paginacion: { numero_pagina: 1, total_paginas: 1, total_resultados: combinados.length },
        por_keyword: porKeyword.map(({ q: kw, total, items, error }) => ({
          q: kw,
          total,
          traidos: items.length,
          ...(error ? { error } : {}),
        })),
        ...(ignoradas.length ? { ignoradas, max_keywords: MAX_KEYWORDS } : {}),
      };
    }

    const { items: filtradas, actualizado } = await this.buscarLicitacionesV1(keywords, pubDesde, ticket);
    // Acá la "página" es solo un recorte en memoria (la llamada v1 ya trajo el
    // listado completo), así que se acepta un tamaño grande: la exploración
    // pide 1000 para llevarse TODO en una consulta. Con el tope de 50 —que es
    // de Compra Ágil, donde la página sí viaja a la API— la búsqueda manual se
    // quedaba con la primera página (15) mientras la automática guardaba las
    // 67, y los contadores quedaban contradictorios.
    const tamLic = Math.min(1000, Math.max(10, Number(params?.tamano) || 15));
    const total = filtradas.length;
    const desde = (pagina - 1) * tamLic;
    return {
      fuente,
      items: filtradas.slice(desde, desde + tamLic),
      paginacion: {
        numero_pagina: pagina,
        total_paginas: Math.max(1, Math.ceil(total / tamLic)),
        total_resultados: total,
      },
      actualizado,
    };
  }

  /**
   * Licitaciones LE/LP/LQ… (API v1) con caché de 10 minutos.
   *
   * Esta API es mucho más pobre que la v2 de Compra Ágil: el listado solo
   * devuelve CodigoExterno, Nombre, CodigoEstado y FechaCierre — no trae
   * organismo, región, monto ni fecha de publicación. Y de los filtros solo
   * acepta dos (verificado contra la API):
   *   · estado=activas   → las abiertas (`region` se ignora, y otros estados
   *                        responden "parámetros no válidos")
   *   · fecha=DDMMYYYY   → publicadas ESE día exacto, sin rangos
   *
   * El filtro por palabra lo hacemos nosotros en memoria, así que no cuesta
   * consultas: da igual buscar con 3 palabras o con 80.
   */
  private async buscarLicitacionesV1(keywords: string[], pubDesde: string, ticket: string) {
    const CACHE_MS = 10 * 60 * 1000;
    const diaExacto = pubDesde ? pubDesde.split('-').reverse().join('') : '';
    const cacheKey = diaExacto || 'activas';
    if (!this.mpCacheActivas || this.mpCacheActivas.key !== cacheKey || Date.now() - this.mpCacheActivas.ts > CACHE_MS) {
      const filtro = diaExacto ? `fecha=${encodeURIComponent(diaExacto)}` : 'estado=activas';
      const { res, json } = await this.mpFetch(
        `https://api.mercadopublico.cl/servicios/v1/publico/licitaciones.json?${filtro}&ticket=${encodeURIComponent(ticket)}`,
      );
      if (!res.ok || !Array.isArray(json?.Listado)) {
        throw new BadRequestException(
          `Mercado Público respondió ${res.status}: ${String(json?.Mensaje || 'no se pudo obtener el listado de licitaciones.').slice(0, 160)}`,
        );
      }
      this.mpCacheActivas = { data: json.Listado, ts: Date.now(), key: cacheKey };
    }
    const norm = (s: any) =>
      String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    // Una licitación entra si calza con CUALQUIERA de las palabras. Para las
    // frases se exige que estén TODAS sus palabras (en cualquier orden): el
    // título "COMPRA DE INSUMOS DENTALES" calza con "insumos dentales" aunque
    // no aparezca esa secuencia literal. Se recuerda ADEMÁS con cuáles calzó
    // (`match_keywords`), para que la pantalla pueda decirlo.
    const defs = keywords
      .map((kw) => ({ kw, palabras: norm(kw).split(/\s+/).filter(Boolean) }))
      .filter((d) => d.palabras.length);
    const conMatch = this.mpCacheActivas.data
      .map((l: any) => {
        const texto = `${norm(l?.Nombre)} ${norm(l?.CodigoExterno)}`;
        const matched = defs.filter((d) => d.palabras.every((w) => texto.includes(w))).map((d) => d.kw);
        return { l, matched };
      })
      .filter((x: any) => !defs.length || x.matched.length);
    const items = conMatch.map(({ l, matched }: any) => ({
      match_keywords: matched,
      codigo: l?.CodigoExterno || '',
      ...(({ sigla, label, familia }) => ({ tipo_sigla: sigla, tipo_label: label, tipo_familia: familia }))(
        LicitacionesService.tipoProceso(l?.CodigoExterno || ''),
      ),
      nombre: l?.Nombre || '',
      estado: LicitacionesService.ESTADOS_V1[Number(l?.CodigoEstado)] || `Estado ${l?.CodigoEstado ?? '?'}`,
      estado_codigo: String(l?.CodigoEstado ?? ''),
      convocatoria: '',
      organismo: '',
      region: '',
      monto_clp: null,
      fecha_publicacion: null,
      fecha_cierre: l?.FechaCierre || null,
      ofertas: null,
    }));
    return { items, actualizado: new Date(this.mpCacheActivas.ts).toISOString() };
  }

  /**
   * Tipo de proceso deducido del sufijo del código externo de Mercado Público
   * (formato `<organismo>-<correlativo>-<sufijo><año>`, ej. 4329-4-LE26).
   *
   * Solo se mapean los sufijos que aparecen efectivamente en los listados; si
   * llega uno desconocido se devuelve el sufijo tal cual en vez de inventar una
   * glosa, para que se note y se pueda agregar.
   */
  static tipoProceso(codigo: string): { sigla: string; label: string; familia: 'compra_agil' | 'licitacion' } {
    const m = String(codigo || '').trim().toUpperCase().match(/-([A-Z]+\d?)\d{2}$/);
    const sigla = m ? m[1] : '';
    const TABLA: Record<string, string> = {
      COT: 'Compra Ágil',
      L1: 'Pública < 100 UTM',
      LE: 'Pública 100-1.000 UTM',
      LP: 'Pública 1.000-2.000 UTM',
      LQ: 'Pública 2.000-5.000 UTM',
      LR: 'Pública > 5.000 UTM',
      LS: 'Pública servicios especializados',
      E2: 'Privada < 100 UTM',
      CO: 'Privada 100-1.000 UTM',
      B2: 'Privada 1.000-2.000 UTM',
      H2: 'Privada 2.000-5.000 UTM',
      I2: 'Privada > 5.000 UTM',
    };
    return {
      sigla,
      label: TABLA[sigla] || sigla || 'Sin clasificar',
      familia: sigla === 'COT' ? 'compra_agil' : 'licitacion',
    };
  }

  // ── Compra Ágil (API v2) ────────────────────────────────────────────────
  private async fichaCompraAgil(cod: string, ticket: string) {
    const { res, json } = await this.mpFetch(
      `https://api2.mercadopublico.cl/v2/compra-agil/${encodeURIComponent(cod)}`,
      { ticket },
    );
    if (res.status === 404) {
      throw new NotFoundException('Mercado Público no tiene una Compra Ágil con ese código.');
    }
    if (!res.ok || json?.success !== 'OK' || !json?.payload) {
      const err = json?.errors?.[0];
      throw new BadRequestException(
        `Mercado Público respondió ${err?.codigo || res.status}: ${err?.mensaje || 'error desconocido.'}`,
      );
    }
    const d: any = json.payload;
    const f = LicitacionesService.fmtFechaMP;
    const estadoCod = String(d?.estado?.codigo || '');
    const tono = estadoCod === 'publicada' ? 'green'
      : estadoCod === 'proveedor_seleccionado' ? 'blue'
      : estadoCod === 'cerrada' ? 'amber'
      : estadoCod ? 'red' : 'gray';
    const ocEmitida = d?.orden_compra?.id_orden_compra != null;
    const filtrar = (filas: any[][]) => filas.filter(([, v]) => String(v ?? '').trim() !== '');

    const secciones = [
      {
        titulo: 'Organismo comprador',
        filas: filtrar([
          ['Organismo', d?.institucion?.organismo_comprador],
          ['Unidad de compra', d?.institucion?.unidad_compra],
          ['RUT', d?.institucion?.rut],
          ['Región', d?.institucion?.nombre_region],
        ]),
      },
      {
        titulo: 'Fechas',
        filas: filtrar([
          ['Publicación', f(d?.fechas?.fecha_publicacion)],
          ['Cierre vigente', f(d?.fechas?.fecha_cierre)],
          ['Cierre 1er llamado', f(d?.convocatoria?.fecha_cierre_primer_llamado)],
          ['Cierre 2º llamado', f(d?.convocatoria?.fecha_cierre_segundo_llamado)],
          ['Cancelación', f(d?.fechas?.fecha_cancelacion)],
        ]),
      },
      {
        titulo: 'Presupuesto y entrega',
        filas: filtrar([
          ['Tipo de presupuesto', d?.presupuesto?.tipo_presupuesto],
          ['Monto disponible', LicitacionesService.fmtMontoMP(d?.presupuesto?.monto_disponible_clp ?? d?.presupuesto?.presupuesto_estimado, d?.presupuesto?.moneda || 'CLP')],
          ['Dirección de entrega', d?.entrega?.direccion_entrega],
          ['Plazo de entrega', d?.entrega?.plazo_entrega_dias != null ? `${d.entrega.plazo_entrega_dias} días` : ''],
        ]),
      },
      {
        titulo: 'Resumen',
        filas: filtrar([
          ['Ofertas recibidas', d?.resumen?.total_ofertas_recibidas],
          ['Motivo cancelación', d?.motivos?.motivo_cancelacion],
          ['Motivo desierta', d?.motivos?.motivo_desierta],
        ]),
      },
    ].filter((s) => s.filas.length > 0);

    return {
      fuente: 'API Compra Ágil v2',
      codigo: d?.codigo || cod,
      nombre: d?.nombre || '',
      descripcion: d?.descripcion || '',
      estado: d?.estado?.glosa || estadoCod || 'Sin estado',
      tono,
      chips: [
        d?.convocatoria?.descripcion,
        ocEmitida ? `OC emitida · id ${d.orden_compra.id_orden_compra}` : 'Sin OC emitida',
      ].filter(Boolean),
      secciones,
      productos: (d?.productos_solicitados || []).map((p: any) => ({
        codigo: p?.codigo_producto ?? '',
        nombre: p?.nombre || '',
        descripcion: p?.descripcion || '',
        cantidad: p?.cantidad ?? '',
        unidad: p?.unidad_medida || '',
        adjudicacion: null,
      })),
      url_acta: null,
    };
  }

  // ── Licitaciones LE/LP/LQ/LR (API v1) ───────────────────────────────────
  private async fichaLicitacion(cod: string, ticket: string) {
    const { res, json } = await this.mpFetch(
      `https://api.mercadopublico.cl/servicios/v1/publico/licitaciones.json?codigo=${encodeURIComponent(cod)}&ticket=${encodeURIComponent(ticket)}`,
    );
    if (!res.ok || !json) {
      throw new BadRequestException(
        `Mercado Público respondió ${res.status}: ${String(json?.Mensaje || json?.mensaje || 'error desconocido.').slice(0, 160)}`,
      );
    }
    const l: any = json?.Listado?.[0];
    if (!l) {
      throw new NotFoundException(
        `Mercado Público no encontró una licitación con el código ${cod}.`,
      );
    }
    const f = LicitacionesService.fmtFechaMP;
    const fe = l?.Fechas || {};
    const comprador = l?.Comprador || {};
    const codigoEstado = Number(l?.CodigoEstado);
    // Estados API v1: 5 publicada, 6 cerrada, 7 desierta, 8 adjudicada,
    // 18 revocada, 19 suspendida.
    const tono = codigoEstado === 5 ? 'green'
      : codigoEstado === 8 ? 'blue'
      : codigoEstado === 6 ? 'amber'
      : [7, 18, 19].includes(codigoEstado) ? 'red' : 'gray';
    const filtrar = (filas: any[][]) => filas.filter(([, v]) => String(v ?? '').trim() !== '');

    const secciones = [
      {
        titulo: 'Organismo demandante',
        filas: filtrar([
          ['Razón social', comprador?.NombreOrganismo],
          ['Unidad de compra', comprador?.NombreUnidad],
          ['RUT', comprador?.RutUnidad],
          ['Dirección', comprador?.DireccionUnidad],
          ['Comuna', comprador?.ComunaUnidad],
          ['Región', comprador?.RegionUnidad],
        ]),
      },
      {
        titulo: 'Etapas y plazos',
        filas: filtrar([
          ['Publicación', f(fe?.FechaPublicacion)],
          ['Cierre recepción de ofertas', f(fe?.FechaCierre)],
          ['Inicio de preguntas', f(fe?.FechaInicio)],
          ['Fin de preguntas', f(fe?.FechaFinal)],
          ['Publicación de respuestas', f(fe?.FechaPubRespuestas)],
          ['Apertura técnica', f(fe?.FechaActoAperturaTecnica)],
          ['Apertura económica', f(fe?.FechaActoAperturaEconomica)],
          ['Adjudicación', f(fe?.FechaAdjudicacion)],
          ['Adjudicación (estimada)', f(fe?.FechaEstimadaAdjudicacion)],
          ['Firma de contrato (estimada)', f(fe?.FechaEstimadaFirma)],
        ]),
      },
      {
        titulo: 'Montos y contrato',
        filas: filtrar([
          ['Monto estimado', LicitacionesService.fmtMontoMP(l?.MontoEstimado, l?.Moneda)],
          ['Fuente de financiamiento', l?.FuenteFinanciamiento],
          ['Duración del contrato', l?.TiempoDuracionContrato],
          ['Responsable de pago', [l?.NombreResponsablePago, l?.EmailResponsablePago].filter(Boolean).join(' · ')],
          ['Responsable del contrato', [l?.NombreResponsableContrato, l?.EmailResponsableContrato, l?.FonoResponsableContrato].filter(Boolean).join(' · ')],
        ]),
      },
      ...(l?.Adjudicacion ? [{
        titulo: 'Adjudicación',
        filas: filtrar([
          ['Fecha', f(l.Adjudicacion?.Fecha)],
          ['N° de oferentes', l.Adjudicacion?.NumeroOferentes],
          ['N° resolución', l.Adjudicacion?.Numero],
        ]),
      }] : []),
    ].filter((s) => s.filas.length > 0);

    const items: any[] = l?.Items?.Listado || [];
    return {
      fuente: 'API Licitaciones v1',
      codigo: l?.CodigoExterno || cod,
      nombre: l?.Nombre || '',
      descripcion: l?.Descripcion || '',
      estado: l?.Estado || (codigoEstado ? `Estado ${codigoEstado}` : 'Sin estado'),
      tono,
      chips: [
        l?.Tipo ? `Tipo ${l.Tipo}` : null,
        l?.CantidadReclamos != null ? `${l.CantidadReclamos} reclamos del organismo` : null,
      ].filter(Boolean),
      secciones,
      productos: items.map((it: any) => ({
        codigo: it?.CodigoProducto ?? '',
        nombre: it?.NombreProducto || it?.Categoria || '',
        descripcion: it?.Descripcion || '',
        cantidad: it?.Cantidad ?? '',
        unidad: it?.UnidadMedida || '',
        adjudicacion: it?.Adjudicacion
          ? [
              it.Adjudicacion?.NombreProveedor,
              it.Adjudicacion?.CantidadAdjudicada != null ? `${it.Adjudicacion.CantidadAdjudicada} adjudicadas` : null,
              LicitacionesService.fmtMontoMP(it.Adjudicacion?.MontoUnitario) ? `${LicitacionesService.fmtMontoMP(it.Adjudicacion.MontoUnitario)} c/u` : null,
            ].filter(Boolean).join(' · ')
          : null,
      })),
      url_acta: l?.Adjudicacion?.UrlActa || null,
    };
  }

  // Marca / desmarca una postulación como "No Aplica" (descartada por el equipo).
  async noAplicaDisponible(id: number, email: string, noAplica: boolean) {
    const correo = (email || '').trim().toLowerCase();
    const patch = noAplica
      ? { no_aplica: true, no_aplica_por: correo, no_aplica_at: new Date().toISOString() }
      : { no_aplica: false, no_aplica_por: null, no_aplica_at: null };
    const { data, error } = await this.supabase.getClient()
      .from('licitaciones_disponibles')
      .update(patch)
      .eq('id', id)
      .select()
      .single();
    if (error) throw new BadRequestException(error.message);
    return data;
  }

  // Detecta una columna inexistente a partir del error de Postgres
  // (código 42703 / "column ... does not exist"). Devuelve el nombre de la
  // columna o null si el error es de otro tipo.
  private columnaFaltante(error: any): string | null {
    const msg = [error?.message, error?.details, error?.hint]
      .filter(Boolean)
      .join(' ');
    if (error?.code !== '42703' && !/does not exist/i.test(msg)) return null;
    const m = msg.match(/column\s+["']?([\w.]+)["']?\s+does not exist/i);
    if (!m) return null;
    const partes = m[1].split('.');
    return partes[partes.length - 1];
  }

  async findAllWithFields(fields: string, estado?: string | null) {
    // (2026-10-08) `estado` opcional: Trazabilidad traía las ~5.700 cotizaciones
    // (2,5 MB) solo para quedarse con las ~550 adjudicadas en el navegador.
    const filtroEstado = estado && /^[\p{L} ]{3,40}$/u.test(String(estado)) ? String(estado) : null;
    const ejecutar = (sel: string) => {
      let q = this.supabase.getClient()
        .from('licitaciones')
        .select(sel);
      if (filtroEstado) q = q.eq('estado', filtroEstado);
      return q.range(0, 20000).order('id', { ascending: false });
    };

    let { data, error } = await ejecutar(fields);

    // Tolerar columnas inexistentes: si el frontend pide una columna que aún
    // no existe (migración sin aplicar), la quitamos del select y reintentamos
    // en lugar de romper toda la pantalla que consume este endpoint.
    const omitidas: string[] = [];
    let intentos = 0;
    while (error && fields && fields !== '*' && intentos < 10) {
      const faltante = this.columnaFaltante(error);
      if (!faltante) break;
      omitidas.push(faltante);
      const restantes = fields
        .split(',')
        .map((f) => f.trim())
        .filter((f) => f && !omitidas.includes(f));
      if (restantes.length === 0) break;
      ({ data, error } = await ejecutar(restantes.join(',')));
      intentos++;
    }

    if (error) throw new BadRequestException(error.message);

    // Reponer las columnas omitidas como null para no romper el frontend.
    if (omitidas.length > 0) {
      return (data || []).map((row: any) => {
        const out: any = { ...row };
        for (const col of omitidas) if (!(col in out)) out[col] = null;
        return out;
      });
    }
    return data;
  }

  async findOne(id: number) {
    const { data, error } = await this.supabase.getClient()
      .from('licitaciones')
      .select('*')
      .eq('id', id)
      .single();
    if (error) throw new NotFoundException('Licitación no encontrada');
    return data;
  }

  async getNextId() {
    // max(id) + 1. Si la tabla está vacía → 1.
    const { data, error } = await this.supabase.getClient()
      .from('licitaciones')
      .select('id')
      .order('id', { ascending: false })
      .limit(1);
    if (error) throw new BadRequestException(error.message);
    const maxId = Array.isArray(data) && data.length > 0 ? Number(data[0].id) || 0 : 0;
    return { next: maxId + 1 };
  }

  // ── Bloqueo por mora (cobranza) ─────────────────────────────────────────
  // Umbral de días de atraso a partir del cual no se puede cotizar.
  private umbralMora(tipoCliente?: string): number {
    return (tipoCliente || '').toLowerCase().includes('particular') ? 60 : 120;
  }

  private plazoDeCondicion(cond?: string): number {
    const c = (cond || '').toString().toLowerCase();
    const m = c.match(/(\d+)/);
    if (m) return Number(m[1]);
    if (c.includes('contado')) return 0;
    return 30;
  }

  private diasDesdeFecha(fechaIso?: string): number | null {
    if (!fechaIso) return null;
    const f = new Date(`${String(fechaIso).slice(0, 10)}T00:00:00`);
    if (Number.isNaN(f.getTime())) return null;
    const hoy = new Date();
    hoy.setHours(0, 0, 0, 0);
    return Math.floor((hoy.getTime() - f.getTime()) / (1000 * 60 * 60 * 24));
  }

  // Mora (días de atraso máximo + monto vencido) por RUT. Recorre las
  // cotizaciones adjudicadas de cada rut y sus facturas NO pagadas.
  async moraPorRuts(ruts: string[]): Promise<Record<string, { diasAtrasoMax: number; montoVencido: number; facturasVencidas: number }>> {
    const limpios = Array.from(new Set((ruts || []).map((r) => String(r || '').trim()).filter(Boolean)));
    const out: Record<string, { diasAtrasoMax: number; montoVencido: number; facturasVencidas: number }> = {};
    limpios.forEach((r) => { out[r] = { diasAtrasoMax: 0, montoVencido: 0, facturasVencidas: 0 }; });
    if (!limpios.length) return out;

    // 1) Cotizaciones adjudicadas de esos ruts (en chunks para no desbordar).
    const condById: Record<number, string> = {};
    const rutById: Record<number, string> = {};
    const ids: number[] = [];
    const CHUNK = 100;
    for (let i = 0; i < limpios.length; i += CHUNK) {
      const grupo = limpios.slice(i, i + CHUNK);
      const { data: lics } = await this.supabase.getClient()
        .from('licitaciones')
        .select('id, rut_entidad, condicion_venta, estado')
        .in('rut_entidad', grupo)
        .range(0, 20000);
      (lics || []).forEach((l: any) => {
        if (String(l.estado) !== 'Adjudicada') return;
        ids.push(l.id);
        condById[l.id] = l.condicion_venta;
        rutById[l.id] = String(l.rut_entidad || '').trim();
      });
    }
    if (!ids.length) return out;

    // 2) Facturas no pagadas de esas cotizaciones.
    const docs = await this.getDocumentosByFilter(
      { licitacion_ids: ids, tipo: ['factura', 'factura_boleta'] },
      'licitacion_id,fecha_factura,pagada,monto',
    );
    (docs || []).forEach((d: any) => {
      if (d.pagada) return;
      const rut = rutById[d.licitacion_id];
      if (!rut || !out[rut]) return;
      const dias = this.diasDesdeFecha(d.fecha_factura);
      if (dias == null) return;
      const atraso = dias - this.plazoDeCondicion(condById[d.licitacion_id]);
      if (atraso > 0) {
        out[rut].facturasVencidas += 1;
        out[rut].montoVencido += Number(d.monto || 0);
        if (atraso > out[rut].diasAtrasoMax) out[rut].diasAtrasoMax = atraso;
      }
    });
    return out;
  }

  // ¿El cliente (rut) está habilitado para cotizar? Considera la mora y el
  // override manual del admin (clientes.cobranza_desbloqueado).
  async estadoBloqueoCliente(rut: string, tipoCliente?: string) {
    const r = String(rut || '').trim();
    const umbral = this.umbralMora(tipoCliente);
    if (!r) return { rut: r, diasAtrasoMax: 0, montoVencido: 0, umbral, bloqueado: false, desbloqueado: false };
    const mora = (await this.moraPorRuts([r]))[r] || { diasAtrasoMax: 0, montoVencido: 0, facturasVencidas: 0 };
    // Override manual del admin: 'bloqueado' | 'desbloqueado' | null (automático).
    let override: 'bloqueado' | 'desbloqueado' | null = null;
    try {
      const { data: cli } = await this.supabase.getClient()
        .from('clientes')
        .select('cobranza_override')
        .eq('rut', r)
        .maybeSingle();
      const v = (cli?.cobranza_override || '').toString().trim().toLowerCase();
      if (v === 'bloqueado' || v === 'desbloqueado') override = v;
    } catch { /* columna sin migrar */ }
    // Compatibilidad con el override anterior (booleano cobranza_desbloqueado).
    if (!override) {
      try {
        const { data: cli2 } = await this.supabase.getClient()
          .from('clientes')
          .select('cobranza_desbloqueado')
          .eq('rut', r)
          .maybeSingle();
        if (cli2?.cobranza_desbloqueado) override = 'desbloqueado';
      } catch { /* columna sin migrar */ }
    }
    const autoBloqueado = mora.diasAtrasoMax >= umbral;
    let bloqueado: boolean;
    if (override === 'desbloqueado') bloqueado = false;
    else if (override === 'bloqueado') bloqueado = true;
    else bloqueado = autoBloqueado;
    return {
      rut: r,
      diasAtrasoMax: mora.diasAtrasoMax,
      montoVencido: mora.montoVencido,
      umbral,
      bloqueado,
      autoBloqueado,
      override, // null = automático
      desbloqueado: override === 'desbloqueado',
    };
  }

  // Cotizaciones hijas (alternativas por equivalencias) de una madre.
  async getHijas(madreId: number) {
    const { data, error } = await this.supabase.getClient()
      .from('licitaciones')
      .select('id,id_licitacion,estado,fecha,creado_por')
      .eq('madre_id', madreId)
      .order('id', { ascending: true });
    if (error) {
      // madre_id aún no migrado: sin hijas.
      return [];
    }
    return data || [];
  }

  /* ===========================================================
     TIMELINE DE LA COTIZACIÓN (punto 1 — 2026-09-10)
     Compone en un listado cronológico todos los hitos registrados en el
     sistema para una cotización: creación, adjudicación, documentos del
     ciclo (OC/guía/factura/comprobantes/NC/multas/cierre), pagos,
     actividades de bitácora y gestiones de cobranza. No existe una tabla
     de historial: se arma cruzando las fuentes existentes, tolerando que
     alguna tabla/columna aún no esté migrada.
  =========================================================== */
  async getHistorial(licId: number, quien?: { id?: string; email?: string }) {
    const client = this.supabase.getClient();

    const [licRes, docsRes, actsRes, gestRes] = await Promise.all([
      client
        .from('licitaciones')
        .select('id, id_licitacion, nombre, nombre_entidad, created_at, fecha, creado_por, estado, estado_entrega, ciclo_cerrado, fecha_adjudicada, fecha_publicacion_resultados, tipo_cliente, tipo_compra')
        .eq('id', licId)
        .maybeSingle(),
      client
        .from('licitacion_documentos')
        .select('id, tipo, numero, monto, fecha_oc, created_at, subido_por_cliente, pagada, fecha_pago, forma_pago, empresa_despacho, n_seguimiento')
        .eq('licitacion_id', licId)
        .order('created_at', { ascending: true }),
      client
        .from('actividades_cliente')
        .select('id, titulo, tipo, motivo, comentario, fecha, estado, user_email, user_nombre, created_at')
        .eq('licitacion_id', licId)
        .order('created_at', { ascending: true }),
      client
        .from('cobranza_gestiones')
        .select('id, tipo, detalle, correo_para, correo_asunto, creado_por_email, creado_por_nombre, created_at')
        .eq('licitacion_id', String(licId))
        .order('created_at', { ascending: true }),
    ]);

    const lic = licRes.data as any;
    if (licRes.error || !lic) {
      throw new BadRequestException('Cotización no encontrada.');
    }

    type Evento = {
      fecha: string | null;
      categoria: string;
      titulo: string;
      detalle?: string | null;
      persona?: string | null;
      monto?: number | null;
    };
    const eventos: Evento[] = [];

    eventos.push({
      fecha: lic.created_at || lic.fecha || null,
      categoria: 'creacion',
      titulo: 'Cotización creada',
      detalle: lic.id_licitacion ? `ID ${lic.id_licitacion}` : null,
      persona: lic.creado_por || null,
    });
    if (lic.fecha_adjudicada) {
      eventos.push({
        fecha: lic.fecha_adjudicada,
        categoria: 'adjudicacion',
        titulo: 'Cotización adjudicada',
        detalle: null,
        persona: null,
      });
    }

    const ETIQUETA_DOC: Record<string, string> = {
      orden_compra: 'Orden de compra cargada',
      guia_despacho: 'Guía de despacho cargada',
      factura: 'Factura cargada',
      factura_boleta: 'Factura / boleta cargada',
      comprobante_pago: 'Comprobante de pago registrado',
      webpay: 'Pago Webpay registrado',
      efectivo: 'Pago en efectivo registrado',
      nota_credito: 'Nota de crédito registrada',
      multa: 'Multa registrada',
      info_despacho: 'Información de despacho cargada',
      cierre_forzado: 'Cierre forzado del ciclo',
      boleta_garantia: 'Boleta de garantía cargada',
      recepcion_conforme: 'Recepción conforme cargada',
    };
    const CATEGORIA_DOC: Record<string, string> = {
      orden_compra: 'documento',
      guia_despacho: 'despacho',
      factura: 'documento',
      factura_boleta: 'documento',
      comprobante_pago: 'pago',
      webpay: 'pago',
      efectivo: 'pago',
      nota_credito: 'pago',
      multa: 'pago',
      info_despacho: 'despacho',
      cierre_forzado: 'cierre',
      recepcion_conforme: 'despacho',
    };

    for (const d of ((docsRes.error ? [] : docsRes.data) || []) as any[]) {
      const num = String(d.numero || '').trim();
      const partes: string[] = [];
      if (d.tipo === 'cierre_forzado') {
        if (num) partes.push(`Motivo: ${num}`);
      } else if (num) {
        partes.push(`N° ${num}`);
      }
      if (Number(d.monto) > 0) partes.push(`$${Number(d.monto).toLocaleString('es-CL')} neto`);
      if (d.empresa_despacho) partes.push(String(d.empresa_despacho));
      if (d.n_seguimiento) partes.push(`Seguimiento ${d.n_seguimiento}`);
      eventos.push({
        fecha: d.created_at || d.fecha_oc || null,
        categoria: CATEGORIA_DOC[d.tipo] || 'documento',
        titulo: ETIQUETA_DOC[d.tipo] || `Documento ${d.tipo} cargado`,
        detalle: partes.join(' · ') || null,
        persona: d.subido_por_cliente ? 'Cliente (portal)' : null,
        monto: Number(d.monto) || null,
      });
      if ((d.tipo === 'factura' || d.tipo === 'factura_boleta') && d.pagada && d.fecha_pago) {
        eventos.push({
          fecha: d.fecha_pago,
          categoria: 'pago',
          titulo: `Factura ${num || 'S/N'} pagada`,
          detalle: d.forma_pago ? `Forma: ${d.forma_pago}` : null,
          persona: null,
        });
      }
    }

    for (const a of ((actsRes.error ? [] : actsRes.data) || []) as any[]) {
      eventos.push({
        fecha: a.fecha || a.created_at || null,
        categoria: 'actividad',
        titulo: a.titulo || `Actividad ${a.tipo || ''}`.trim(),
        detalle: [a.motivo, a.comentario].filter(Boolean).join(' · ') || null,
        persona: a.user_nombre || a.user_email || null,
      });
    }

    for (const g of ((gestRes.error ? [] : gestRes.data) || []) as any[]) {
      const partes = [g.detalle, g.correo_para ? `Para: ${g.correo_para}` : null, g.correo_asunto ? `Asunto: ${g.correo_asunto}` : null].filter(Boolean);
      eventos.push({
        fecha: g.created_at || null,
        categoria: 'cobranza',
        titulo: `Gestión de cobranza (${g.tipo || 'gestión'})`,
        detalle: partes.join(' · ') || null,
        persona: g.creado_por_nombre || g.creado_por_email || null,
      });
    }

    eventos.sort((a, b) => String(a.fecha || '').localeCompare(String(b.fecha || '')));

    return {
      licitacion: {
        id: lic.id,
        id_licitacion: lic.id_licitacion,
        nombre: lic.nombre,
        nombre_entidad: lic.nombre_entidad,
        estado: lic.estado,
        estado_entrega: lic.estado_entrega,
        ciclo_cerrado: lic.ciclo_cerrado,
      },
      eventos,
      // (2026-10-27) Quién hizo qué, con un resumen en palabras: solo para administradores.
      ...((await this.esAdministrador(quien)) ? await this.accionesDeCotizacion(lic) : {}),
    };
  }

  /* ===========================================================
     HISTORIAL DE ACCIONES (2026-10-27, pedido de Ariel)
     Ver licitaciones-acciones.ts. Registrar nunca hace fallar la acción:
     si la tabla falta (migración 20261027 pendiente) se avisa una vez en el
     log y el historial se arma con el registro HTTP del monitor.
  =========================================================== */
  private accionesSinTabla = false;
  async registrarAccion(licId: number, accion: string, detalle: string, usuarioEmail?: string | null, cambios?: Record<string, any> | null) {
    try {
      const { error } = await this.supabase.getClient().from('licitaciones_acciones').insert({
        licitacion_id: licId,
        accion,
        detalle: String(detalle).slice(0, 1000),
        cambios: cambios && Object.keys(cambios).length ? cambios : null,
        usuario_email: String(usuarioEmail || '').trim().toLowerCase() || null,
      });
      if (error && !this.accionesSinTabla) {
        this.accionesSinTabla = true;
        this.logger.warn(`Historial de acciones sin registrar (¿falta la migración 20261027_licitaciones_acciones?): ${error.message}`);
      }
    } catch (e: any) {
      this.logger.warn(`Historial de acciones: ${e?.message || e}`);
    }
  }

  private async esAdministrador(quien?: { id?: string; email?: string }): Promise<boolean> {
    if (!quien?.id && !quien?.email) return false;
    try {
      const q = this.supabase.getClient().from('profiles').select('rol');
      const { data } = quien.id ? await q.eq('id', quien.id).maybeSingle() : await q.ilike('email', String(quien.email)).maybeSingle();
      const rol = String((data as any)?.rol || '').trim().toLowerCase();
      return rol === 'admin' || rol === 'administrador';
    } catch {
      return false;
    }
  }

  private async accionesDeCotizacion(
    lic: { id: number; created_at?: string | null; creado_por?: string | null; estado?: string | null },
  ): Promise<{ acciones: Accion[]; acciones_resumen: ResumenAcciones | null }> {
    const client = this.supabase.getClient();
    const acciones: Accion[] = [];
    let primera: string | null = null;
    const reg = await client
      .from('licitaciones_acciones')
      .select('created_at, accion, detalle, usuario_email')
      .eq('licitacion_id', lic.id)
      .order('created_at', { ascending: true })
      .limit(500);
    if (!reg.error) {
      for (const r of (reg.data || []) as any[]) {
        acciones.push({ fecha: r.created_at, accion: r.accion, detalle: r.detalle, email: r.usuario_email || null, origen: 'registro' });
      }
      primera = acciones[0]?.fecha || null;
    }

    // Lo anterior a la primera acción registrada: registro HTTP del monitor.
    try {
      const desde = lic.created_at ? new Date(new Date(lic.created_at).getTime() - 60_000).toISOString() : null;
      let q = client
        .from('monitor_logs')
        .select('created_at, metodo, ruta, status, usuario_email')
        .eq('tipo', 'http')
        .neq('metodo', 'GET')
        .like('ruta', `/api/licitaciones/${lic.id}%`)
        .order('created_at', { ascending: true })
        .limit(500);
      if (desde) q = q.gte('created_at', desde);
      if (primera) q = q.lt('created_at', primera);
      const [{ data: logs }, { data: avisos }] = await Promise.all([
        q,
        client
          .from('notificaciones')
          .select('creado_at, metadata')
          .eq('tipo', 'cotizacion_aprobada')
          .contains('metadata', { licitacion_id: lic.id })
          .limit(50),
      ]);
      const aprobaciones = ((avisos || []) as any[]).map((a) => ({ creado_at: a.creado_at, aprobador_email: a.metadata?.aprobador_email || null }));
      acciones.push(...accionesDesdeRegistro(lic.id, (logs || []) as any[], aprobaciones, { fecha: lic.created_at || null, email: lic.creado_por || null }));
    } catch (e: any) {
      this.logger.warn(`Historial de acciones ${lic.id}: sin registro HTTP (${e?.message || e})`);
    }

    /* Para explicar el porqué (explicarAcciones): quién editó los productos de
       la cotización (p. ej. completó el peso) y cuándo se abrió la cotización
       (desde qué pantalla se guardó). Registro HTTP: 30 días. */
    let lecturas: { created_at: string; usuario_email: string | null }[] = [];
    try {
      const desde = lic.created_at ? new Date(new Date(lic.created_at).getTime() - 60_000).toISOString() : '1970-01-01T00:00:00Z';
      const { data: items } = await client.from('items_licitacion').select('sku, producto').eq('licitacion_id', lic.id);
      const skus = [...new Set(((items || []) as any[]).map((i) => String(i.sku || '').trim()).filter(Boolean))];
      const nombres = [...new Set(((items || []) as any[]).filter((i) => !String(i.sku || '').trim()).map((i) => String(i.producto || '')).filter((n) => n.trim()))];
      const productos: ProductoCotizacion[] = [];
      if (skus.length) productos.push(...(((await client.from('productos').select('id, sku, nombre, peso').in('sku', skus)).data || []) as any[]));
      if (nombres.length) productos.push(...(((await client.from('productos').select('id, sku, nombre, peso').in('nombre', nombres)).data || []) as any[]));
      const [{ data: edits }, { data: abiertas }] = await Promise.all([
        productos.length
          ? client
              .from('monitor_logs')
              .select('created_at, ruta, status, usuario_email')
              .eq('tipo', 'http')
              .in('metodo', ['PUT', 'PATCH'])
              .in('ruta', productos.map((p) => `/api/productos/${p.id}`))
              .gte('created_at', desde)
              .order('created_at', { ascending: true })
              .limit(200)
          : Promise.resolve({ data: [] as any[] }),
        client
          .from('monitor_logs')
          .select('created_at, usuario_email')
          .eq('tipo', 'http')
          .eq('metodo', 'GET')
          .eq('ruta', `/api/licitaciones/${lic.id}`)
          .gte('created_at', desde)
          .order('created_at', { ascending: true })
          .limit(1000),
      ]);
      acciones.push(...accionesDeProductos((edits || []) as any[], productos));
      lecturas = ((abiertas || []) as any[]).map((l) => ({ created_at: l.created_at, usuario_email: String(l.usuario_email || '').toLowerCase() || null }));
    } catch (e: any) {
      this.logger.warn(`Historial de acciones ${lic.id}: sin productos ni aperturas (${e?.message || e})`);
    }

    // Nombres de las personas (perfil), una consulta para todos.
    const correos = [...new Set(acciones.map((a) => a.email).filter(Boolean))] as string[];
    if (correos.length) {
      const { data: perfiles } = await client.from('profiles').select('email, nombre').in('email', correos);
      const nombre = new Map(((perfiles || []) as any[]).map((p) => [String(p.email || '').toLowerCase(), String(p.nombre || '').trim()]));
      for (const a of acciones) if (a.email) a.persona = nombre.get(a.email) || null;
    }
    acciones.sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)));
    const { resumen } = explicarAcciones(acciones, lic.estado || null, { lecturas });
    return { acciones, acciones_resumen: resumen };
  }

  async create(body: Record<string, any>) {
    // Bloqueo por mora: no permitir cotizar a clientes con atraso ≥ umbral
    // (120 días mercado público / 60 días cliente particular), salvo override
    // manual del admin.
    const rutEntidad = String(body?.rut_entidad || '').trim();
    if (rutEntidad) {
      const estado = await this.estadoBloqueoCliente(rutEntidad, body?.tipo_cliente);
      if (estado.bloqueado) {
        throw new BadRequestException(
          `Cliente bloqueado por deuda: ${estado.diasAtrasoMax} días de atraso (máximo permitido ${estado.umbral}). Regulariza en Cobranza o solicita desbloqueo a un administrador.`,
        );
      }
    }

    // (2026-12-03) Pedido de Ariel: «Limitar a una postulación adicional a una
    // misma cotización». (2026-12-08) Corrigió: el máximo es DOS alternativas
    // (hijas) por cotización madre, no una.
    const MAX_HIJAS = 2;
    const madreId = Number(body?.madre_id) || 0;
    if (madreId > 0) {
      const hijas: any[] = await this.getHijas(madreId);
      if (hijas.length >= MAX_HIJAS) {
        const cuales = hijas.map((h: any) => h.id_licitacion || `#${h.id}`).join(' y ');
        throw new BadRequestException(
          `La cotización #${madreId} ya tiene sus ${MAX_HIJAS} cotizaciones alternativas (${cuales}): es el máximo por cotización. Si necesitas cambiar una, edítala.`,
        );
      }
    }

    // (2026-10-27) Historial de acciones: quién la creó y en qué estado nació.
    const anotarCreacion = (fila: any) =>
      fila?.id ? this.registrarAccion(fila.id, 'creacion', `Creó la cotización (estado «${fila.estado || 'En espera'}»)`, body?.creado_por) : Promise.resolve();
    const { data, error } = await this.supabase.getClient()
      .from('licitaciones')
      .insert([body])
      .select()
      .single();
    if (!error) {
      await anotarCreacion(data);
      return data;
    }

    // Tolerar columnas aún no migradas (ej. fecha_publicacion_resultados):
    // reintentamos quitando la columna que falta para no romper la creación.
    const msg = [error.message, (error as any).details, (error as any).hint]
      .filter(Boolean).join(' ').toLowerCase();
    const bodyWithout = { ...body };
    let removed = false;
    if (msg.includes('fecha_publicacion_resultados')) { delete bodyWithout.fecha_publicacion_resultados; removed = true; }
    if (msg.includes('sucursal')) { delete bodyWithout.sucursal; removed = true; }
    if (msg.includes('jerarquia')) { delete bodyWithout.jerarquia; removed = true; }
    if (msg.includes('madre_id')) { delete bodyWithout.madre_id; removed = true; }
    // (2026-11-05) Migración 20261105_licitaciones_tiempo_entrega sin aplicar.
    if (msg.includes('tiempo_entrega')) { delete bodyWithout.tiempo_entrega; removed = true; }
    if (removed) {
      const { data: d2, error: e2 } = await this.supabase.getClient()
        .from('licitaciones')
        .insert([bodyWithout])
        .select()
        .single();
      if (e2) throw new BadRequestException(e2.message);
      await anotarCreacion(d2);
      return d2;
    }
    throw new BadRequestException(error.message);
  }

  // ¿Puede este correo aprobar cotizaciones? Admin, lista de aprobadores
  // (APROBADORES_COTIZACION, espejo backend de la lista del frontend) o
  // bypass con OC cargada (contención auditoría 2026-09-04).
  private async puedeAprobarCotizacion(licId: number, email?: string): Promise<boolean> {
    const client = this.supabase.getClient();
    const e = String(email || '').trim().toLowerCase();
    if (e) {
      const aprobadores = (process.env.APROBADORES_COTIZACION ??
        'benja.alarcon.z@gmail.com,diego.cruz@bvan.cl,ventas@amsodentmedical.cl')
        .split(',')
        .map((x) => x.trim().toLowerCase())
        .filter(Boolean);
      if (aprobadores.includes(e)) return true;
      try {
        const { data: perfil } = await client
          .from('profiles')
          .select('rol')
          .ilike('email', e)
          .maybeSingle();
        const rol = String(perfil?.rol || '').trim().toLowerCase();
        if (rol === 'admin' || rol === 'administrador') return true;
      } catch { /* sigue con el bypass */ }
    }
    // Bypass de negocio: con una OC cargada el avance de estado no se retiene.
    try {
      const { data: oc } = await client
        .from('licitacion_documentos')
        .select('id')
        .eq('licitacion_id', licId)
        .eq('tipo', 'orden_compra')
        .limit(1);
      return (oc || []).length > 0;
    } catch {
      return false;
    }
  }

  async update(id: number, body: Record<string, any>, aprobadorEmail?: string) {
    const client = this.supabase.getClient();

    // (2026-12-30) Guardar ya no avisa al cliente (ver stock-clientes/aviso-cotizacion.ts).
    // Las pantallas abiertas con la versión anterior todavía mandan esta bandera, que no es columna.
    if ('notificar_cliente_cotizacion' in body) delete body.notificar_cliente_cotizacion;

    // Los campos de fecha/timestamp vacíos ("") rompen Postgres
    // ("invalid input syntax for type timestamp"). Se normalizan a null.
    const CAMPOS_FECHA = ['fecha_hora_cierre', 'fecha_adjudicada', 'fecha_publicacion_resultados', 'fecha'];
    for (const campo of CAMPOS_FECHA) {
      if (campo in body && (body[campo] === '' || body[campo] === undefined)) body[campo] = null;
    }

    // Estado previo para detectar una aprobación (Pendiente Aprobación → otro).
    // La fila completa también sirve para anotar qué cambió (registrarAccion).
    let estadoPrevio: string | null = null;
    let margenAprobadoPrevio = false;
    let filaPrevia: Record<string, any> | null = null;
    try {
      const { data: prev } = await client
        .from('licitaciones')
        .select('*')
        .eq('id', id)
        .single();
      filaPrevia = prev || null;
      estadoPrevio = prev?.estado || null;
      margenAprobadoPrevio = prev?.margen_aprobado === true;
    } catch { /* no bloquear el update */ }

    /* Contención auditoría 2026-09-04 — la aprobación ahora se valida AQUÍ,
       no solo en el frontend. Cuenta como "aprobar": poner margen_aprobado en
       true (cuando no lo estaba) o sacar la cotización de un estado Pendiente
       Aprobación. Pueden hacerlo: los admin, los correos de
       APROBADORES_COTIZACION, o cualquiera si la cotización ya tiene una OC
       cargada (bypass de negocio: el cliente ya compró). */
    const esPendiente = (v: any) => String(v || '').startsWith('Pendiente Aprobación');
    const intentaAprobar =
      (body?.margen_aprobado === true && !margenAprobadoPrevio) ||
      (esPendiente(estadoPrevio) && body?.estado !== undefined && !esPendiente(body.estado));
    if (intentaAprobar) {
      const autorizado = await this.puedeAprobarCotizacion(id, aprobadorEmail);
      if (!autorizado) {
        throw new ForbiddenException(
          'Solo un administrador o un aprobador autorizado puede aprobar esta cotización (o debe tener una orden de compra cargada).',
        );
      }
    }

    /* (2026-10-02) Cierre forzado: el saldo de la orden pasa a contarse como 0,
       pero con cuánto saldo se cerró tiene que quedar guardado SIEMPRE. Antes
       ese monto lo calculaba y mandaba la pantalla; si no llegaba (o llegaba en
       0 por datos sin refrescar) el cierre se guardaba igual y el monto se
       perdía — hay dos cierres así. Ahora lo calcula el servidor desde los
       documentos: suma de OC − suma de guías, en neto, como siempre. Al
       reabrir el ciclo se borra. */
    if (body?.ciclo_cerrado === true) {
      try {
        const { data: antes } = await client
          .from('licitaciones')
          .select('ciclo_cerrado, monto_forzado')
          .eq('id', id)
          .maybeSingle();
        const yaCerrada = antes?.ciclo_cerrado === true && Number(antes?.monto_forzado || 0) > 0;
        if (yaCerrada) {
          // Ya estaba cerrada y con su monto: es el saldo DEL MOMENTO del
          // cierre, no se recalcula ni se deja pisar con lo que venga.
          delete body.monto_forzado;
        } else {
          body.monto_forzado = await this.saldoPorConsumir(id);
        }
      } catch (e: any) {
        this.logger.warn(`cierre forzado ${id}: no se pudo calcular el saldo al cerrar: ${e?.message || e}`);
      }
    } else if (body?.ciclo_cerrado === false) {
      body.monto_forzado = null;
    }

    const ejecutar = (payload: Record<string, any>) =>
      client.from('licitaciones').update(payload).eq('id', id).select().single();

    // Tolerar columnas aún no migradas (motivo_descarte, comentario_descarte, etc.):
    // si la columna no existe, se quita del payload y se reintenta.
    // Campos de identidad NUNCA editables vía API (contención auditoría).
    const payload = { ...body };
    for (const k of ['id', 'created_at', 'creado_por', 'created_by']) delete payload[k];
    let res = await ejecutar(payload);
    let intentos = 0;
    while (res.error && intentos < 6) {
      const msg = [res.error.message, (res.error as any).details, (res.error as any).hint]
        .filter(Boolean)
        .join(' ');
      const falt = this.columnaFaltante(res.error);
      const m2 = msg.match(/'([\w.]+)' column/i) || msg.match(/column\s+["']?([\w.]+)["']?/i);
      const col = falt || (m2 ? m2[1].split('.').pop() : null);
      if (!col || !(col in payload)) break;
      delete payload[col];
      res = await ejecutar(payload);
      intentos++;
    }
    const { data, error } = res;
    if (error) throw new BadRequestException(error.message);

    // Punto 18: si un usuario distinto a Jeremías aprueba (la cotización deja de
    // estar "Pendiente Aprobación"), se le notifica por correo con el detalle.
    // Salir de "Pendiente Aprobación" no siempre es aprobar: desde ahí también
    // se descarta o se cancela, y eso no puede anunciarse como "aprobada".
    const aprobada =
      esPendiente(estadoPrevio) &&
      !!body?.estado &&
      !esPendiente(body.estado) &&
      !['Descartada', 'Cancelada', 'Desierta', 'Perdida'].includes(String(body.estado));

    // (2026-10-27) Historial de acciones: qué cambió este guardado y quién.
    const hecho = accionDeGuardado(filaPrevia, payload, aprobada);
    if (hecho) await this.registrarAccion(id, hecho.accion, hecho.detalle, aprobadorEmail, hecho.cambios);

    if (aprobada) {
      try {
        await this.notificarAprobacion(data, aprobadorEmail);
      } catch (e: any) {
        this.logger.warn(`no se pudo notificar aprobación: ${e?.message || e}`);
      }
      // Correo automático al vendedor y, si es la primera vez, al cliente del portal. No se espera:
      // el SMTP puede tardar y quien aprueba no tiene por qué quedarse mirando.
      this.avisarCotizacionAprobada(data, aprobadorEmail).catch((e: any) =>
        this.logger.warn(`no se pudo avisar la aprobación de ${id}: ${e?.message || e}`),
      );
    }

    return data;
  }

  /** Saldo neto de la orden que queda sin consumir: Σ OC − Σ guías (mínimo 0). */
  async saldoPorConsumir(licId: number): Promise<number> {
    const { data, error } = await this.supabase
      .getClient()
      .from('licitacion_documentos')
      .select('tipo, monto')
      .eq('licitacion_id', licId)
      .in('tipo', ['orden_compra', 'guia_despacho']);
    if (error) throw new BadRequestException(error.message);
    const suma = (tipo: string) =>
      (data || []).filter((d: any) => d.tipo === tipo).reduce((a: number, d: any) => a + Number(d.monto || 0), 0);
    return Math.max(0, Math.round(suma('orden_compra') - suma('guia_despacho')));
  }

  /* (2026-12-30) «Avisar al cliente»: el aviso lo decide una persona, ya no sale
     con cada guardado. Solo para cotizaciones que nacieron de un pedido del
     portal. `avisoCliente` dice a quién le llegaría (null = no hay pedido);
     `avisarCliente` deja el mensaje en el hilo del pedido (lo ve en su portal) y
     lo manda por correo al contacto. */
  private async pedidoDeCotizacion(licId: number): Promise<any | null> {
    const { data, error } = await this.supabase.getClient()
      .from('stock_solicitudes_cotizacion')
      .select('id, rut, razon_social, contacto_nombre, contacto_email')
      .eq('licitacion_id', licId)
      .order('id', { ascending: false })
      .limit(1);
    if (error) throw new BadRequestException(error.message);
    return (data || [])[0] || null;
  }

  async avisoCliente(licId: number) {
    const sol = await this.pedidoDeCotizacion(licId);
    if (!sol) return { pedido: null };
    return { pedido: Number(sol.id), para: esCorreo(sol.contacto_email) ? String(sol.contacto_email).trim().toLowerCase() : null, contacto: sol.contacto_nombre || null, mensaje: MENSAJE_ACTUALIZACION };
  }

  async avisarCliente(licId: number, mensaje: any, autorEmail?: string) {
    const sol = await this.pedidoDeCotizacion(licId);
    if (!sol) throw new BadRequestException('Esta cotización no viene de un pedido del portal: no hay a quién avisar.');
    const texto = String(mensaje || '').trim().slice(0, 2000) || MENSAJE_ACTUALIZACION;
    const { error } = await this.supabase.getClient().from('stock_cotizacion_mensajes').insert({
      solicitud_id: sol.id,
      autor_tipo: 'equipo',
      autor_email: autorEmail || null,
      autor_nombre: 'Equipo Amsodent',
      mensaje: texto,
      leido_cliente: false,
      leido_equipo: true,
    });
    if (error) throw new BadRequestException(`No se pudo dejar el mensaje en el portal: ${error.message}`);

    const para = esCorreo(sol.contacto_email) ? String(sol.contacto_email).trim().toLowerCase() : null;
    let enviado = false;
    if (para) {
      try {
        await this.mailings.enviarUno({ para, ...correoAvisoManual({ cliente: sol.razon_social, mensaje: texto, sitio: sitioPortal() }) });
        enviado = true;
      } catch (e: any) {
        this.logger.warn(`aviso al cliente de la cotización ${licId}: sin correo a ${para}: ${e?.message || e}`);
      }
    }
    await this.registrarAccion(licId, 'otro', `Avisó al cliente: mensaje en su portal${enviado ? ` y correo a ${para}` : para ? ` (el correo a ${para} no salió)` : ' (el pedido no tiene correo de contacto)'}`, autorEmail);
    return { ok: true, pedido: Number(sol.id), para, correo_enviado: enviado };
  }

  /* (2026-10-01) Correo automático al aprobarse una cotización.
     Hasta ahora el único que se enteraba era Jeremías, y solo cuando aprobaba
     otro. El vendedor que la dejó esperando tenía que entrar a mirar si ya
     estaba aprobada, y el cliente que la pidió desde su portal, lo mismo.

     Dos avisos independientes, cada uno best-effort:
       · al VENDEDOR de la cotización: campana + correo, salvo que la haya
         aprobado él mismo (o que sea Jeremías, que ya tiene el suyo);
       · al CLIENTE, solo si la cotización nació de un pedido de su portal y
         es la PRIMERA aprobación (2026-12-30: volver a aprobarla después de
         modificarla no le avisa; ver stock-clientes/aviso-cotizacion.ts):
         aviso en el portal + correo al contacto del pedido, porque desde ese
         momento puede revisarla o pedir una modificación (desde el
         2026-11-09 no la «valida»: la acepta pagando).
     Se apagan por separado con APROBACION_CORREO_VENDEDOR=off y
     APROBACION_CORREO_CLIENTE=off. */
  async avisarCotizacionAprobada(lic: any, aprobadorEmail?: string) {
    const client = this.supabase.getClient();
    const apagado = (v?: string) =>
      ['off', '0', 'false', 'no'].includes(String(v || '').trim().toLowerCase());
    const aprob = String(aprobadorEmail || '').trim().toLowerCase();
    const resultado = { vendedor: null as string | null, cliente: null as string | null };

    const nombreCot = lic.nombre || lic.nombre_entidad || `#${lic.id}`;
    const idCot = lic.id_licitacion || lic.id;
    const monto = Number(lic.total_con_iva || lic.monto || 0);
    const montoTxt = `$${Math.round(monto).toLocaleString('es-CL')}`;
    const base = String(
      process.env.APP_PUBLIC_URL || process.env.PUBLIC_APP_URL || process.env.FRONTEND_URL || '',
    )
      .trim()
      .replace(/\/+$/, '');

    // ── Vendedor ────────────────────────────────────────────────────────
    const vendedor = String(lic.vendedor_correo || lic.creado_por || '').trim().toLowerCase();
    if (
      !apagado(process.env.APROBACION_CORREO_VENDEDOR) &&
      esCorreo(vendedor) &&
      vendedor !== aprob &&
      vendedor !== LicitacionesService.JEREMIAS
    ) {
      let aprobadorNombre = '';
      if (aprob) {
        try {
          const { data } = await client
            .from('profiles')
            .select('nombre')
            .ilike('email', aprob)
            .maybeSingle();
          aprobadorNombre = String(data?.nombre || '').trim();
        } catch { /* sin nombre */ }
      }
      const quien = aprobadorNombre || aprobadorEmail || '';
      const mensaje =
        `Tu cotización "${nombreCot}" (ID ${idCot}) fue aprobada${quien ? ` por ${quien}` : ''}. ` +
        `Ya puedes enviársela al cliente.`;
      try {
        await client.from('notificaciones').insert([
          {
            user_email: vendedor,
            tipo: 'cotizacion_aprobada',
            mensaje,
            link: `/detalle/${lic.id}`,
            metadata: { licitacion_id: lic.id, aprobador_email: aprobadorEmail || null },
          },
        ]);
      } catch (e: any) {
        this.logger.warn(`aprobación: sin campana para ${vendedor}: ${e?.message || e}`);
      }
      try {
        await this.mailings.enviarUno({
          para: vendedor,
          asunto: `✅ Cotización aprobada: ${nombreCot}`,
          cuerpoHtml:
            `<p>Tu cotización <strong>${nombreCot}</strong> (ID ${idCot}) fue <strong>aprobada</strong>` +
            `${quien ? ` por <strong>${quien}</strong>` : ''} y quedó en estado ` +
            `<strong>${lic.estado || 'En espera'}</strong>.</p>` +
            `<ul>` +
            `<li>Entidad / cliente: ${lic.nombre_entidad || '—'}</li>` +
            `<li>Monto total (con IVA): ${montoTxt}</li>` +
            `</ul>` +
            `<p>Ya puedes generar el PDF y enviársela al cliente.</p>` +
            (base ? `<p><a href="${base}/detalle/${lic.id}">Abrir la cotización</a></p>` : ''),
        });
        resultado.vendedor = vendedor;
      } catch (e: any) {
        this.logger.warn(`aprobación: sin correo para ${vendedor}: ${e?.message || e}`);
      }
    }

    // ── Cliente del portal ──────────────────────────────────────────────
    if (apagado(process.env.APROBACION_CORREO_CLIENTE)) return resultado;
    let sol: any = null;
    try {
      const { data } = await client
        .from('stock_solicitudes_cotizacion')
        .select('id, rut, razon_social, contacto_nombre, contacto_email')
        .eq('licitacion_id', lic.id)
        .order('id', { ascending: false })
        .limit(1);
      sol = (data || [])[0] || null;
    } catch { /* sin pedido del portal */ }
    if (!sol) return resultado; // la cotización no nació en el portal
    const { data: avisos, error: errAvisos } = await client
      .from('portal_actividades')
      .select('tipo, metadata')
      .eq('licitacion_id', lic.id)
      .in('tipo', [AVISO_CREADA, AVISO_APROBADA]);
    // Si no se puede saber, no se avisa: un correo de más es justo el reclamo.
    if (errAvisos || !esperaAvisoInicial(avisos || [])) return resultado;

    const texto =
      `Tu cotización del pedido N° ${sol.id} ya está aprobada. ` +
      `Revísala en "Mis cotizaciones"; si necesitas cambiar algo, pide una modificación.`;
    try {
      const { error } = await client.from('portal_actividades').insert({
        cliente_rut: sol.rut,
        solicitud_id: sol.id,
        licitacion_id: lic.id,
        tipo: AVISO_APROBADA,
        origen: 'amsodent',
        actor_nombre: 'Amsodent',
        descripcion: texto,
        metadata: { cotizacion: lic.id_licitacion || null },
      });
      if (error) throw new Error(error.message);
    } catch (e: any) {
      this.logger.warn(`aprobación: sin aviso en el portal (pedido ${sol.id}): ${e?.message || e}`);
    }

    const para = String(sol.contacto_email || '').trim().toLowerCase();
    if (esCorreo(para)) {
      try {
        await this.mailings.enviarUno({ para, ...correoCotizacionLista({ pedidoId: sol.id, contacto: sol.contacto_nombre, monto, sitio: sitioPortal() }) });
        resultado.cliente = para;
      } catch (e: any) {
        this.logger.warn(`aprobación: sin correo al cliente ${para}: ${e?.message || e}`);
      }
    }
    return resultado;
  }

  private async notificarAprobacion(lic: any, aprobadorEmail?: string) {
    const client = this.supabase.getClient();
    const aprob = String(aprobadorEmail || '').trim().toLowerCase();
    // Si aprueba el propio Jeremías (o no hay aprobador identificado), no se notifica.
    if (!aprob || aprob === LicitacionesService.JEREMIAS) return;

    let aprobadorNombre = aprobadorEmail || 'Usuario';
    try {
      const { data } = await client
        .from('profiles')
        .select('nombre')
        .ilike('email', aprob)
        .maybeSingle();
      if (data?.nombre) aprobadorNombre = data.nombre;
    } catch { /* sin nombre */ }

    const nombreCot = lic.nombre || lic.nombre_entidad || `#${lic.id}`;
    const idCot = lic.id_licitacion || lic.id;
    const monto = Number(lic.total_con_iva || lic.monto || 0);
    const montoTxt = `$${monto.toLocaleString('es-CL')}`;
    const vendedor = lic.vendedor_nombre || lic.creado_por || '—';

    const asunto = `✅ Cotización aprobada por ${aprobadorNombre}: ${nombreCot}`;
    const html =
      `<p>La cotización <strong>${nombreCot}</strong> (ID ${idCot}) fue <strong>aprobada</strong> por ` +
      `<strong>${aprobadorNombre}</strong> (${aprobadorEmail}).</p>` +
      `<ul>` +
      `<li>Entidad / cliente: ${lic.nombre_entidad || '—'}</li>` +
      `<li>Tipo de compra: ${lic.tipo_compra || '—'}</li>` +
      `<li>Monto total (con IVA): ${montoTxt}</li>` +
      `<li>Vendedor: ${vendedor}</li>` +
      `<li>Estado actual: ${lic.estado || '—'}</li>` +
      `</ul>`;
    const mensaje = `${aprobadorNombre} aprobó la cotización "${nombreCot}" (ID ${idCot}).`;

    try {
      await client.from('notificaciones').insert([
        {
          user_email: LicitacionesService.JEREMIAS,
          tipo: 'cotizacion_aprobada',
          mensaje,
          link: `/detalle/${lic.id}`,
          metadata: { licitacion_id: lic.id, aprobador_email: aprobadorEmail, aprobador_nombre: aprobadorNombre },
        },
      ]);
    } catch (e: any) {
      this.logger.warn(`no se pudo crear notificación de aprobación: ${e?.message || e}`);
    }
    await this.mailings.enviarUno({ para: LicitacionesService.JEREMIAS, asunto, cuerpoHtml: html });
  }

  // Aprobación por PESO (2026-09-01): una cotización con productos sin peso
  // registrado queda "Pendiente Aprobación Peso" y se avisa a TODOS los admin
  // para que completen el peso en el catálogo, recalculen el flete y la
  // aprueben. Lo llama el frontend justo después de guardar en ese estado.
  async notificarAprobacionPeso(id: number, usuarioEmail?: string) {
    const client = this.supabase.getClient();
    const { data: lic, error } = await client
      .from('licitaciones')
      .select('id, id_licitacion, nombre, nombre_entidad, creado_por, estado')
      .eq('id', id)
      .maybeSingle();
    if (error) throw new BadRequestException(error.message);
    if (!lic) throw new BadRequestException('Cotización no encontrada.');
    if (lic.estado !== 'Pendiente Aprobación Peso') {
      return { ok: true, notificados: 0, motivo: 'estado distinto' };
    }

    // Productos de la cotización sin peso en el catálogo (por SKU y, para los
    // ítems sin SKU, por nombre — el mismo criterio del frontend).
    const { data: items } = await client
      .from('items_licitacion')
      .select('sku, producto')
      .eq('licitacion_id', id);
    const skus = [...new Set((items || []).map((i: any) => String(i.sku || '').trim()).filter(Boolean))];
    // Tal cual y sin espacios en los bordes: el frontend compara el nombre tal
    // cual y hay productos guardados con un espacio al final («EVER-X FLOW
    // BULK »); solo con el recortado no se encontraban y el aviso salía sin
    // productos (6270, 2026-10-26).
    const nombres = [...new Set(
      (items || [])
        .filter((i: any) => !String(i.sku || '').trim())
        .flatMap((i: any) => [String(i.producto || ''), String(i.producto || '').trim()])
        .filter((n: string) => n.trim()),
    )];
    const sinPeso: { sku: string | null; nombre: string }[] = [];
    if (skus.length) {
      const { data: prods } = await client
        .from('productos').select('sku, nombre, peso').in('sku', skus);
      for (const p of prods || []) {
        if (!(Number(p.peso) > 0)) sinPeso.push({ sku: p.sku, nombre: p.nombre });
      }
    }
    if (nombres.length) {
      const { data: prods } = await client
        .from('productos').select('sku, nombre, peso').in('nombre', nombres);
      for (const p of prods || []) {
        if (!(Number(p.peso) > 0) && !sinPeso.some((x) => x.nombre === p.nombre)) sinPeso.push({ sku: p.sku || null, nombre: p.nombre });
      }
    }

    // (2026-10-27) Historial de acciones: por qué quedó en peso, una vez por lista.
    if (sinPeso.length) {
      const detalle = `Quedó en «Pendiente Aprobación Peso» porque estos productos no tienen peso: ${sinPeso.map((p) => `«${String(p.nombre || p.sku).trim()}»`).join(', ')}`;
      const { data: ultimo } = await client
        .from('licitaciones_acciones').select('detalle').eq('licitacion_id', id).eq('accion', 'motivo')
        .order('created_at', { ascending: false }).limit(1);
      if ((ultimo || [])[0]?.detalle !== detalle) await this.registrarAccion(id, 'motivo', detalle, usuarioEmail);
    }

    const { data: admins } = await client
      .from('profiles')
      .select('email, rol')
      .in('rol', ['admin', 'administrador']);
    const emails = [...new Set(
      (admins || []).map((a: any) => String(a.email || '').trim().toLowerCase()).filter(Boolean),
    )];
    if (!emails.length) return { ok: true, notificados: 0 };

    // Dedupe: no repetir el aviso si el admin ya tiene uno SIN LEER de esta
    // misma cotización (al editarla varias veces se avisaría en cascada).
    const { data: previas } = await client
      .from('notificaciones')
      .select('user_email, metadata')
      .eq('tipo', 'aprobacion_peso')
      .is('leida_at', null);
    const yaAvisados = new Set(
      (previas || [])
        .filter((n: any) => Number(n?.metadata?.licitacion_id) === Number(id))
        .map((n: any) => String(n.user_email || '').toLowerCase()),
    );

    const nombreCot = lic.nombre || lic.nombre_entidad || `#${lic.id}`;
    const idCot = lic.id_licitacion || lic.id;
    const detalleProds = sinPeso
      .slice(0, 4)
      .map((p) => (p.sku ? `${p.sku} — ${p.nombre}` : p.nombre))
      .join(' · ');
    const mensaje =
      `Cotización "${nombreCot}" (ID ${idCot}) pendiente de APROBACIÓN POR PESO: ` +
      `${sinPeso.length || 'hay'} producto(s) sin peso registrado` +
      (detalleProds ? ` (${detalleProds}${sinPeso.length > 4 ? '…' : ''})` : '') +
      `. Completa el peso en Productos, recalcula el flete y apruébala.`;

    const filas = emails
      .filter((e) => !yaAvisados.has(e))
      .map((email) => ({
        user_email: email,
        tipo: 'aprobacion_peso',
        mensaje,
        link: `/detalle/${lic.id}`,
        metadata: {
          licitacion_id: lic.id,
          id_licitacion: idCot,
          skus_sin_peso: sinPeso.map((p) => p.sku || p.nombre),
          creado_por: lic.creado_por || null,
        },
      }));
    if (filas.length) {
      const { error: eIns } = await client.from('notificaciones').insert(filas);
      if (eIns) this.logger.warn(`aprobacion_peso: no se pudo notificar: ${eIns.message}`);
    }
    return { ok: true, notificados: filas.length, sin_peso: sinPeso.length };
  }

  async remove(id: number) {
    const { error } = await this.supabase.getClient()
      .from('licitaciones')
      .delete()
      .eq('id', id);
    if (error) throw new BadRequestException(error.message);
    return { deleted: true };
  }

  // Items
  async getItems(licitacionId: number) {
    const { data, error } = await this.supabase.getClient()
      .from('items_licitacion')
      .select('*')
      .eq('licitacion_id', licitacionId)
      .order('orden', { ascending: true });
    if (error) throw new BadRequestException(error.message);
    return data;
  }

  // Items de varias licitaciones a la vez (para agregaciones tipo "ventas por
  // categoría" en el panel). Trocea licitacion_ids para no desbordar headers.
  async getItemsByFilter(licitacionIds: number[], fields?: string) {
    const ids = Array.isArray(licitacionIds) ? licitacionIds : [];
    if (!ids.length) return [];
    const CHUNK = 150;
    const chunks: number[][] = [];
    for (let i = 0; i < ids.length; i += CHUNK) chunks.push(ids.slice(i, i + CHUNK));

    const ejecutar = (sel: string) =>
      Promise.all(
        chunks.map((chunk) =>
          this.supabase.getClient()
            .from('items_licitacion')
            .select(sel)
            .in('licitacion_id', chunk)
            .range(0, 50000),
        ),
      );

    let sel = fields || '*';
    let resultados = await ejecutar(sel);

    // Tolerar columnas inexistentes (p. ej. costo/cantidad sin migrar): se quitan
    // del select y se reintenta, en vez de romper la consulta completa.
    const omitidas: string[] = [];
    let intentos = 0;
    while (fields && sel !== '*' && intentos < 10) {
      const err = resultados.find((r) => r.error)?.error;
      if (!err) break;
      const faltante = this.columnaFaltante(err);
      if (!faltante) break;
      omitidas.push(faltante);
      const restantes = fields
        .split(',')
        .map((f) => f.trim())
        .filter((f) => f && !omitidas.includes(f));
      if (restantes.length === 0) break;
      sel = restantes.join(',');
      resultados = await ejecutar(sel);
      intentos++;
    }

    const merged: any[] = [];
    for (const { data, error } of resultados) {
      if (error) throw new BadRequestException(error.message);
      if (data) merged.push(...(data as any[]));
    }

    // Reponer las columnas omitidas como null para no romper el frontend.
    if (omitidas.length > 0) {
      return merged.map((row: any) => {
        const out: any = { ...row };
        for (const col of omitidas) if (!(col in out)) out[col] = null;
        return out;
      });
    }
    return merged;
  }

  /* Al escribir ítems se toleran columnas aún sin migrar (ej. `costo`,
     20260813): se quita la columna del payload y se reintenta, para que
     guardar una cotización no dependa de que la migración ya esté aplicada.
     El dato omitido se pierde solo hasta que se aplique la migración. */
  private async escribirItemsTolerante<T>(
    ejecutar: (items: any[]) => Promise<{ data: T; error: any }>,
    items: any[],
  ): Promise<T> {
    let payloads = items.map((it) => ({ ...it }));
    let { data, error } = await ejecutar(payloads);
    let intentos = 0;
    while (error && intentos < 5) {
      const col = this.columnaFaltante(error);
      if (!col || !payloads.some((p) => col in p)) break;
      payloads = payloads.map((p) => {
        const { [col]: _omitida, ...resto } = p;
        return resto;
      });
      ({ data, error } = await ejecutar(payloads));
      intentos++;
    }
    if (error) throw new BadRequestException(error.message);
    return data;
  }

  async upsertItems(items: any[]) {
    return this.escribirItemsTolerante(
      async (pl) => this.supabase.getClient().from('items_licitacion').upsert(pl).select(),
      items,
    );
  }

  async insertItems(items: any[]) {
    return this.escribirItemsTolerante(
      async (pl) => this.supabase.getClient().from('items_licitacion').insert(pl).select(),
      items,
    );
  }

  async updateItem(itemId: number, body: Record<string, any>) {
    return this.escribirItemsTolerante(
      async (pl) =>
        this.supabase.getClient().from('items_licitacion').update(pl[0]).eq('id', itemId).select().single(),
      [body],
    );
  }

  async deleteItem(itemId: number) {
    const { error } = await this.supabase.getClient()
      .from('items_licitacion')
      .delete()
      .eq('id', itemId);
    if (error) throw new BadRequestException(error.message);
    return { deleted: true };
  }

  // Documentos
  async getDocumentos(licitacionId: number) {
    const { data, error } = await this.supabase.getClient()
      .from('licitacion_documentos')
      .select('*')
      .eq('licitacion_id', licitacionId)
      .order('created_at', { ascending: false });
    if (error) throw new BadRequestException(error.message);
    return data;
  }

  async getDocumentosByFilter(filter: Record<string, any>, fields?: string) {
    // Troceamos licitacion_ids en lotes: un IN(...) con cientos de IDs genera
    // una URL/headers gigante que desborda el límite de undici
    // (UND_ERR_HEADERS_OVERFLOW → "TypeError: fetch failed"). Con ~2000+
    // licitaciones la consulta sin trocear falla por completo.
    const CHUNK = 150;
    const ids = Array.isArray(filter?.licitacion_ids)
      ? (filter.licitacion_ids as any[])
      : null;

    const buildQuery = (selectFields: string, idsChunk: any[] | null) => {
      // range(0, 50000) — sin esto, Supabase trunca a 1000 filas y los
      // documentos viejos "desaparecen" en pantallas que filtran por OC
      // (ej: Listar Cotizaciones, Ventas, Trazabilidad).
      let query = this.supabase.getClient()
        .from('licitacion_documentos')
        .select(selectFields)
        .range(0, 50000);

      for (const [key, value] of Object.entries(filter)) {
        if (key === 'licitacion_ids') {
          query = query.in('licitacion_id', (idsChunk ?? value) as any[]);
        } else if (Array.isArray(value)) {
          // Permite { tipo: ['orden_compra', 'factura_boleta'] } → IN
          query = query.in(key, value as any[]);
        } else {
          query = query.eq(key, value);
        }
      }
      return query;
    };

    // Ejecuta la consulta troceando licitacion_ids cuando hay muchos IDs.
    // Los lotes corren en paralelo para no penalizar el tiempo de respuesta.
    const runAll = async (selectFields: string) => {
      if (!ids || ids.length <= CHUNK) {
        return await buildQuery(selectFields, ids);
      }
      const chunks: any[][] = [];
      for (let i = 0; i < ids.length; i += CHUNK) chunks.push(ids.slice(i, i + CHUNK));
      const results = await Promise.all(chunks.map((c) => buildQuery(selectFields, c)));
      const merged: any[] = [];
      for (const { data, error } of results) {
        if (error) return { data: null as any, error };
        if (data) merged.push(...(data as any[]));
      }
      return { data: merged, error: null as any };
    };

    const { data, error } = await runAll(fields || '*');

    // If the query fails due to missing column (e.g. fecha_oc), retry without it
    if (error) {
      const msg = [error.message, (error as any).details, (error as any).hint]
        .filter(Boolean).join(' ').toLowerCase();

      if (fields && msg.includes('fecha_oc')) {
        const fallbackFields = fields
          .split(',')
          .map((f) => f.trim())
          .filter((f) => f !== 'fecha_oc')
          .join(',');

        const { data: fallbackData, error: fallbackError } = await runAll(fallbackFields);
        if (fallbackError) throw new BadRequestException(fallbackError.message);
        return (fallbackData || []).map((d: any) => ({ ...d, fecha_oc: null }));
      }

      throw new BadRequestException(error.message);
    }

    return data;
  }

  /* (2026-10-15) Una orden de compra cargada en la cotización ES la
     adjudicación: el estado cambia en el acto (antes había que esperar a la
     pasada del cron, y la de las 15:00 solía saltarse porque la de las 9:00
     seguía corriendo contra la API caída de Compra Ágil). Las versiones
     hermanas del proceso que sigan abiertas pasan a "Descartada". Nunca
     frena el registro del documento. */
  async createDocumento(body: Record<string, any>, opts?: { sinAvisoCorreo?: boolean; usuarioEmail?: string | null }) {
    /* (2026-11-26) Observación al cargar el documento (pedido de Ariel: «agregar
       campo observación cuando se cree una guía de despacho, factura y se suba
       una orden de compra»). Es el mismo comentario interno del documento
       (comentarDocumento): se saca del cuerpo para que el alta nunca dependa
       de esa columna y se guarda apenas el documento existe. Si falla, el
       documento queda cargado igual y la observación se puede escribir después. */
    const observacion = String(body?.comentario ?? '').trim();
    if (body && 'comentario' in body) {
      const { comentario: _omit, ...resto } = body;
      body = resto;
    }
    /* (2026-12-03) Recepción conforme: solo de una guía con «Despacho interno»
       de la misma cotización. La pantalla ya lo filtra; aquí se decide. */
    let guiaRecepcion: any = null;
    if (String(body?.tipo || '') === TIPO_RECEPCION_CONFORME) {
      if (Number(body?.deriva_de_id) > 0) {
        const { data: g } = await this.supabase.getClient()
          .from('licitacion_documentos')
          .select('id, licitacion_id, tipo, numero, empresa_despacho')
          .eq('id', Number(body.deriva_de_id))
          .maybeSingle();
        guiaRecepcion = g || null;
      }
      const motivo = motivoRecepcionNoValida(body, guiaRecepcion);
      if (motivo) throw new BadRequestException(motivo);
    }
    const inserted = await this.insertarDocumento(body, opts);
    if (observacion && Number(inserted?.id) > 0) {
      try {
        await this.comentarDocumento(Number(inserted.id), observacion, opts?.usuarioEmail || undefined);
      } catch (e: any) {
        this.logger.warn(`Documento ${inserted.id} cargado, pero no se guardó su observación: ${String(e?.message || e)}`);
      }
    }
    if (Number(body?.licitacion_id) > 0) {
      const queCargo = guiaRecepcion ? nombreRecepcionConforme(guiaRecepcion) : nombreDocumento(body);
      await this.registrarAccion(Number(body.licitacion_id), 'documento', `Cargó ${queCargo}`, opts?.usuarioEmail);
    }
    if (String(body?.tipo || '') === 'orden_compra' && Number.isFinite(Number(body?.licitacion_id))) {
      try {
        await this.adjudicaciones.porOrdenCargada(
          Number(body.licitacion_id),
          { numero: String(body?.numero || '').trim() || null, fecha: String(body?.fecha_oc || '').slice(0, 10) || null },
          'automático (orden de compra cargada)',
        );
      } catch (e: any) {
        this.logger.warn(`La OC se registró pero no se pudo adjudicar la cotización #${body.licitacion_id}: ${String(e?.message || e)}`);
      }
      // (2026-11-04) Si la cargó otra persona, el dueño de la cotización se entera
      // (campana + ventana flotante + correo). Nunca frena el registro.
      await this.avisarOcCargadaPorOtro(Number(inserted?.id), body, opts?.usuarioEmail);
    }
    return inserted;
  }

  /* (2026-11-04) Otra persona cargó una orden de compra en la cotización: el
     dueño (vendedor_correo o creado_por) recibe el aviso `oc_cargada` en la
     campana —que en la plataforma levanta una ventana flotante— y un correo
     con el detalle (quién, N° de OC, monto neto, cliente). Si la carga el
     propio vendedor, o no se sabe quién la cargó, no hay aviso. Nunca lanza. */
  private async avisarOcCargadaPorOtro(docId: number, body: Record<string, any>, cargadoPor?: string | null) {
    try {
      const client = this.supabase.getClient();
      const licId = Number(body?.licitacion_id);
      const quienCorreo = String(cargadoPor || '').trim().toLowerCase();
      if (!docId || !licId || !quienCorreo) return;

      const { data: lic } = await client
        .from('licitaciones')
        .select('id, id_licitacion, nombre, nombre_entidad, vendedor_correo, vendedor_nombre, creado_por')
        .eq('id', licId)
        .maybeSingle();
      if (!lic) return;

      let quienNombre = '';
      try {
        const { data: p } = await client.from('profiles').select('nombre').ilike('email', quienCorreo).maybeSingle();
        quienNombre = String((p as any)?.nombre || '').trim();
      } catch { /* sin nombre: va el correo */ }

      const aviso = avisoOcCargada(
        lic as any,
        { documentoId: docId, numero: body?.numero, monto: body?.monto, fechaOc: body?.fecha_oc },
        quienCorreo,
        quienNombre,
      );
      if (!aviso) {
        this.logger.log(`OC #${docId} de la cotización ${licId}: la cargó el propio vendedor o no hay vendedor — sin aviso`);
        return;
      }

      const { error } = await client.from('notificaciones').insert([
        { user_email: aviso.destinatario, tipo: TIPO_OC_CARGADA, mensaje: aviso.mensaje, link: aviso.link, metadata: aviso.metadata },
      ]);
      if (error) this.logger.warn(`OC cargada: sin campana para ${aviso.destinatario}: ${error.message}`);
      else this.logger.log(`OC cargada por ${quienCorreo}: aviso a ${aviso.destinatario} (lic=${licId}, doc=${docId})`);

      const base = String(process.env.APP_PUBLIC_URL || process.env.PUBLIC_APP_URL || process.env.FRONTEND_URL || '')
        .trim()
        .replace(/\/+$/, '');
      const plantilla = plantillaOcCargada({
        vendedorNombre: (lic as any).vendedor_nombre || null,
        cargadoPorNombre: aviso.metadata.cargado_por_nombre,
        cargadoPorCorreo: quienCorreo,
        cliente: aviso.metadata.cliente,
        idCotizacion: aviso.metadata.id_licitacion || String(lic.id),
        nombreCotizacion: (lic as any).nombre || null,
        numeroOc: aviso.metadata.numero,
        montoNetoTexto: aviso.metadata.monto ? `${clpAviso(aviso.metadata.monto)} neto` : null,
        fechaOc: fechaCorta(aviso.metadata.fecha_oc),
        enlace: base ? `${base}${aviso.link}` : null,
      });
      try {
        // replyTo: si el vendedor responde, le llega a quien cargó la OC.
        await this.mailings.enviarUno({ para: aviso.destinatario, asunto: plantilla.asunto, cuerpoHtml: plantilla.html, replyTo: quienCorreo });
      } catch (e: any) {
        this.logger.warn(`OC cargada: el correo a ${aviso.destinatario} no salió (la campana sí quedó): ${e?.message || e}`);
      }
    } catch (e: any) {
      this.logger.warn(`OC cargada: aviso al vendedor falló: ${e?.message || e}`);
    }
  }

  private async insertarDocumento(body: Record<string, any>, opts?: { sinAvisoCorreo?: boolean; usuarioEmail?: string | null }) {
    let inserted: any = null;

    // Despacho interno → correlativo automático AMSO0000001 (cuando no se
    // ingresó un N° de seguimiento manual). Aplica a guía de despacho (pública)
    // e información de despacho (cliente particular).
    if (
      (body.tipo === 'guia_despacho' || body.tipo === 'info_despacho') &&
      String(body.empresa_despacho || '').trim().toLowerCase() === 'despacho interno' &&
      !String(body.n_seguimiento || '').trim()
    ) {
      try {
        const { data: corr, error: corrErr } = await this.supabase.getClient()
          .rpc('siguiente_correlativo_despacho');
        if (!corrErr && corr) body.n_seguimiento = corr;
      } catch {
        // si falla la secuencia, el documento se guarda sin correlativo
      }
    }

    const { data, error } = await this.supabase.getClient()
      .from('licitacion_documentos')
      .insert([body])
      .select('id')
      .single();

    if (error) {
      // If it fails due to missing column (fecha_oc / fecha_factura), retry without it
      const msg = [error.message, (error as any).details, (error as any).hint]
        .filter(Boolean).join(' ').toLowerCase();
      const bodyWithout = { ...body };
      let removed = false;
      if (msg.includes('fecha_oc')) { delete bodyWithout.fecha_oc; removed = true; }
      if (msg.includes('fecha_factura')) { delete bodyWithout.fecha_factura; removed = true; }
      if (msg.includes('pagada')) { delete bodyWithout.pagada; removed = true; }
      if (msg.includes('fecha_pago')) { delete bodyWithout.fecha_pago; removed = true; }
      if (msg.includes('forma_pago')) { delete bodyWithout.forma_pago; removed = true; }
      if (msg.includes('empresa_despacho')) { delete bodyWithout.empresa_despacho; removed = true; }
      if (msg.includes('n_seguimiento')) { delete bodyWithout.n_seguimiento; removed = true; }
      if (msg.includes('url')) { delete bodyWithout.url; removed = true; }
      if (msg.includes('guias_ids')) { delete bodyWithout.guias_ids; removed = true; }
      // Columnas de la migración 20261001 (comisión del medio de pago y
      // cuotas): si aún no está aplicada, el pago se registra igual sin ellas.
      if (msg.includes('comision_pago')) { delete bodyWithout.comision_pago; removed = true; }
      if (msg.includes('cuotas_total')) { delete bodyWithout.cuotas_total; removed = true; }
      // Migración 20261002 (valor por cuota y detalle de cada pago del
      // cliente particular): mismo criterio.
      if (msg.includes('valor_cuota')) { delete bodyWithout.valor_cuota; removed = true; }
      if (msg.includes('detalle_pago')) { delete bodyWithout.detalle_pago; removed = true; }
      // Migración 20261008 (qué pasa con el dinero de la nota de crédito): mismo criterio.
      if (msg.includes('dinero')) { delete bodyWithout.dinero; removed = true; }
      // Un tipo nuevo (p. ej. 'devolucion') que la base aún no acepta: decirlo claro, no «violates check constraint».
      if (msg.includes('licitacion_documentos_tipo_check')) {
        const migracion = body.tipo === TIPO_RECEPCION_CONFORME ? '20261203_documentos_recepcion_conforme' : '20261008_documentos_devolucion';
        throw new BadRequestException(`El tipo de documento «${body.tipo}» todavía no está habilitado en la base: falta aplicar la migración ${migracion}.`);
      }
      if (removed) {
        const { data: d2, error: e2 } = await this.supabase.getClient()
          .from('licitacion_documentos')
          .insert([bodyWithout])
          .select('id')
          .single();
        if (e2) throw new BadRequestException(e2.message);
        inserted = d2;
      } else {
        throw new BadRequestException(error.message);
      }
    } else {
      inserted = data;
    }

    // Hook: aviso de correo pendiente (al vendedor; la factura de entidad
    // pública, a quien la cargó). No bloquea la subida.
    // sinAvisoCorreo: la guía de una venta directa con entrega inmediata no se
    // envía al cliente (2026-10-15).
    try {
      if (!opts?.sinAvisoCorreo) {
        const aviso = await this.notificarCorreoPendiente(inserted?.id, body, opts?.usuarioEmail);
        // (2026-11-19) La guía reemplaza a una ya avisada: la pantalla lo dice en vez de abrir la ventana de correo.
        if (aviso && inserted && typeof inserted === 'object') inserted = { ...inserted, aviso_correo: aviso };
      }
    } catch (e: any) {
      console.error('[LicitacionesService] notificarCorreoPendiente falló:', e?.message || e);
    }

    // (2026-10-07) Un pago que completa la factura la deja pagada. Antes solo
    // se marcaba a mano: 115 boletas/facturas de particulares tenían su
    // comprobante por el total y seguían "pendientes" en Seguimiento de Pagos.
    if (['comprobante_pago', 'webpay', 'efectivo'].includes(String(body?.tipo || ''))) {
      try {
        const marcada = await this.marcarPagadaSiCubierta(
          Number(body.licitacion_id),
          body.deriva_de_id != null ? Number(body.deriva_de_id) : null,
        );
        if (marcada) return { ...(inserted || {}), factura_pagada: true };
      } catch (e: any) {
        console.error('[LicitacionesService] marcarPagadaSiCubierta falló:', e?.message || e);
      }
    }

    // (2026-12-18) Una nota de crédito o una multa rebajan lo que se debe: si
    // con eso los pagos ya cubren la factura, también queda pagada.
    if (['nota_credito', 'multa'].includes(String(body?.tipo || ''))) {
      try {
        await this.marcarPagadaSiCubierta(Number(body.licitacion_id), null);
      } catch (e: any) {
        console.error('[LicitacionesService] marcarPagadaSiCubierta (nota o multa) falló:', e?.message || e);
      }
    }

    // (2026-12-14) Pago anticipado: con el permiso «pago_sin_factura» el
    // comprobante se carga antes de que exista la boleta o factura. Cuando
    // esta llega, si es la única de la cotización y esos pagos sin vincular
    // ya la cubren, queda pagada (la misma regla de arriba, al revés).
    if (['factura', 'factura_boleta'].includes(String(body?.tipo || '')) && Number(inserted?.id) > 0 && !body?.pagada) {
      try {
        await this.marcarPagadaSiCubierta(Number(body.licitacion_id), Number(inserted.id));
      } catch (e: any) {
        console.error('[LicitacionesService] marcarPagadaSiCubierta (factura nueva) falló:', e?.message || e);
      }
    }

    return inserted;
  }

  /* Marca pagadas las facturas (o facturas/boletas) de la cotización que sus
     pagos ya cubren. Devuelve true si marcó la factura indicada (o, sin
     factura indicada, alguna).

     (2026-12-18) La cuenta es LA MISMA de Seguimiento de Pagos
     (cuentasDeCotizacion, espejo de src/lib/cuentasFacturas.js). Antes este
     método llevaba una cuenta propia, más corta, y las dos pantallas se
     contradecían: Seguimiento de Pagos decía «Pagada» y Trazabilidad —que lee
     este flag— «Pago pendiente». Lo que la cuenta corta no veía:
       · la comisión de Transbank/Getnet (`comision_pago`), que también salda:
         24 boletas pagadas con tarjeta, entre ellas la 606 y la 813;
       · las multas, que descuentan igual que una nota de crédito;
       · el pago sin factura asignada cuando la cotización tiene varias (se
         reparte de la más antigua a la más nueva: la 837).
     Solo marca; nunca desmarca. */
  async marcarPagadaSiCubierta(licitacionId: number, facturaId: number | null): Promise<boolean> {
    if (!(licitacionId > 0)) return false;
    const db = this.supabase.getClient();
    const PAGOS = ['comprobante_pago', 'webpay', 'efectivo'];
    const [lic, documentos] = await Promise.all([
      db.from('licitaciones').select('id, tipo_cliente, total_con_iva, total_sin_iva, ciclo_cerrado').eq('id', licitacionId).maybeSingle(),
      db
        .from('licitacion_documentos')
        .select('id, tipo, numero, monto, deriva_de_id, pagada, fecha_oc, fecha_factura, created_at, forma_pago, comision_pago, bsale_id')
        .eq('licitacion_id', licitacionId)
        .in('tipo', TIPOS_CUENTA),
    ]);
    if (documentos.error) {
      console.error('[LicitacionesService] marcarPagadaSiCubierta no pudo leer los documentos:', documentos.error.message);
      return false;
    }
    const docs: any[] = documentos.data || [];
    const idsFacturas = new Set(docs.filter((d) => TIPOS_FACTURA.includes(d.tipo)).map((f) => Number(f.id)));
    const pagos = docs.filter((d) => PAGOS.includes(d.tipo));
    const recientes = (lista: any[]) => [...lista].sort((a, b) => String(b.fecha_oc || '').localeCompare(String(a.fecha_oc || '')));
    const marcadas = new Set<number>();
    for (const { factura, cuenta } of cuentasDeCotizacion(lic.data || {}, docs).values()) {
      if (factura.pagada || !cubiertaPorPagos(cuenta)) continue;
      // Fecha y medio: del último pago de esta factura; si no trae ninguno
      // propio, del último pago suelto de la cotización.
      const propios = pagos.filter((d) => Number(d.deriva_de_id) === Number(factura.id));
      const sueltos = pagos.filter((d) => d.deriva_de_id == null || !idsFacturas.has(Number(d.deriva_de_id)));
      const ultimo = recientes(propios.length ? propios : sueltos)[0];
      const { error: errUp } = await db
        .from('licitacion_documentos')
        .update({
          pagada: true,
          fecha_pago: ultimo?.fecha_oc || new Date().toISOString().slice(0, 10),
          ...(factura.forma_pago ? {} : { forma_pago: ultimo?.forma_pago || (ultimo?.tipo === 'comprobante_pago' ? null : ultimo?.tipo) || null }),
        })
        .eq('id', factura.id);
      if (!errUp) marcadas.add(Number(factura.id));
    }
    return facturaId != null ? marcadas.has(Number(facturaId)) : marcadas.size > 0;
  }

  // Crea una notificación para que el vendedor envíe un correo al cliente:
  //  - primera OC de la cotización → correo de agradecimiento
  //  - cualquier guía de despacho  → envío de guía al cliente
  /* Documento registrado desde Bsale sin pasar por createDocumento (factura
     desde guías, venta directa): deja el mismo aviso que una carga a mano, y
     ese aviso abre la ventana de correo (2026-10-08). Nunca lanza. */
  async avisarCorreoDocumento(docId: number, body: Record<string, any>, emitidoPor?: string | null) {
    try {
      await this.notificarCorreoPendiente(docId, body, emitidoPor);
    } catch (e: any) {
      console.warn(`[correos-hook] ${e?.message || e}`);
    }
  }

  /* Devuelve 'reemplazo' cuando la guía reemplaza a una que ya tuvo su aviso
     (no se avisa de nuevo); en los demás casos, nada. */
  private async notificarCorreoPendiente(docId: number, body: Record<string, any>, emitidoPor?: string | null): Promise<'reemplazo' | void> {
    const log = (m: string) => console.log(`[correos-hook] ${m}`);
    if (!docId) {
      log('sin docId — no se notifica');
      return;
    }
    const tipo = String(body?.tipo || '');
    const licitacionId = Number(body?.licitacion_id);
    if (!licitacionId) {
      log('sin licitacion_id — no se notifica');
      return;
    }

    /* (2026-11-19) Pedido de Ariel: el aviso de envío de la guía «solo debe
       desplegarse la primera vez que se genera el documento. Cuando se
       actualiza/reemplaza con otro archivo, no se debe desplegar». Reemplazar
       una guía es eliminarla y cargarla de nuevo (o subir otra vez el mismo
       folio, como el PDF firmado de un despacho interno): si esa guía ya tuvo
       su aviso, no se crea otro. Ver aviso-guia-reemplazo.ts. Ante cualquier
       falla al revisar, se avisa como siempre. */
    if (tipo === 'guia_despacho') {
      try {
        const db = this.supabase.getClient();
        const [previos, vigentes] = await Promise.all([
          db.from('notificaciones').select('id, leida_at, metadata').eq('tipo', 'guia_despacho_enviar')
            .filter('metadata->>licitacion_id', 'eq', String(licitacionId)).order('id', { ascending: false }).limit(200),
          db.from('licitacion_documentos').select('id').eq('licitacion_id', licitacionId).eq('tipo', 'guia_despacho').limit(500),
        ]);
        if (!previos.error && !vigentes.error) {
          const decision = decidirAvisoGuia(
            (previos.data || []) as any[],
            { docId, numero: body?.numero, derivaDeId: body?.deriva_de_id },
            (vigentes.data || []).map((d: any) => Number(d.id)),
          );
          if (decision.reemplazo) {
            if (decision.pendiente) {
              // El aviso original sigue sin atender: cuando vuelva, que envíe el archivo vigente.
              const { error: errUpd } = await db.from('notificaciones')
                .update({ metadata: { ...(decision.pendiente.metadata || {}), documento_id: docId, deriva_de_id: body?.deriva_de_id ?? null } })
                .eq('id', decision.pendiente.id);
              if (errUpd) log(`no se pudo apuntar el aviso ${decision.pendiente.id} al documento ${docId}: ${errUpd.message}`);
            }
            log(`guía ${String(body?.numero || '').trim() || 's/n'} de lic=${licitacionId} reemplaza a una ya avisada (doc=${docId}) — no se repite el aviso`);
            return 'reemplazo';
          }
        }
      } catch (e: any) {
        log(`no se pudo revisar si la guía es un reemplazo (${e?.message || e}) — se avisa igual`);
      }
    }

    let tipoCorreo:
      | 'oc_agradecimiento'
      | 'guia_despacho_enviar'
      | 'info_despacho_agradecimiento'
      | 'factura_enviar'
      | null = null;
    if (tipo === 'orden_compra') {
      // Solo la PRIMERA orden de compra de la cotización.
      const { count } = await this.supabase.getClient()
        .from('licitacion_documentos')
        .select('id', { count: 'exact', head: true })
        .eq('licitacion_id', licitacionId)
        .eq('tipo', 'orden_compra');
      if ((count || 0) > 1) {
        log(`OC no es la primera (count=${count}) lic=${licitacionId} — no se notifica`);
        return;
      }
      tipoCorreo = 'oc_agradecimiento';
    } else if (tipo === 'guia_despacho') {
      // Toda guía de despacho dispara el aviso, tenga o no N° de seguimiento.
      tipoCorreo = 'guia_despacho_enviar';
    } else if (tipo === 'info_despacho') {
      // Cliente particular: al cargar la info de despacho, agradecimiento con
      // los datos del despacho.
      tipoCorreo = 'info_despacho_agradecimiento';
    } else if (tipo === 'factura' || tipo === 'factura_boleta') {
      // (2026-10-08) Factura o boleta, cargada a mano o emitida en Bsale: se
      // abre la ventana para enviársela al cliente (nunca sale sola).
      tipoCorreo = 'factura_enviar';
    } else {
      log(`tipo "${tipo}" no dispara correo — no se notifica`);
      return;
    }

    const { data: lic } = await this.supabase.getClient()
      .from('licitaciones')
      .select('id, nombre_entidad, vendedor_correo, creado_por, tipo_cliente')
      .eq('id', licitacionId)
      .maybeSingle();
    if (!lic) {
      log(`cotización ${licitacionId} no encontrada — no se notifica`);
      return;
    }

    /* (2026-10-22) Factura de entidad pública (cotización que no es de cliente
       particular): la envía quien la emite o la carga —Ruth—, no el vendedor.
       Por eso el aviso que abre la ventana de correo va a esa persona; si no
       se sabe quién fue, a Ruth (admin@). Lo demás (guía, OC, info de
       despacho y la boleta/factura del particular) sigue yendo al vendedor. */
    const esPublica = !/particular/i.test(String((lic as any).tipo_cliente || ''));
    const vendedor = String(lic.vendedor_correo || lic.creado_por || '').trim().toLowerCase();
    const emisor = String(emitidoPor || '').trim().toLowerCase();
    const destinatario =
      tipoCorreo === 'factura_enviar' && esPublica
        ? (emisor.includes('@') ? emisor : RESPONSABLE_FACTURA_PUBLICA)
        : vendedor;
    if (!destinatario) {
      log(`cotización ${licitacionId} sin vendedor/creado_por — no se notifica`);
      return;
    }
    if (tipoCorreo === 'factura_enviar' && esPublica && vendedor !== destinatario) {
      log(`factura de entidad pública: el aviso va a quien la emitió (${destinatario}), no al vendedor (${vendedor || 'sin vendedor'})`);
    }

    const numero = String(body?.numero || '').trim();
    const cliente = String(lic.nombre_entidad || 'el cliente').trim();
    const mensaje =
      tipoCorreo === 'oc_agradecimiento'
        ? `Se cargó la primera orden de compra${numero ? ` ${numero}` : ''} de ${cliente}. Envía el correo de agradecimiento.`
        : tipoCorreo === 'info_despacho_agradecimiento'
          ? `Se cargó la información de despacho de ${cliente}. Envía el correo de agradecimiento al cliente.`
          : tipoCorreo === 'factura_enviar'
            ? `Quedó registrada la ${tipo === 'factura_boleta' ? 'boleta/factura' : 'factura'}${numero ? ` N° ${numero}` : ''} de ${cliente}. Envíasela al cliente.`
            : `Se cargó la guía de despacho${numero ? ` ${numero}` : ''} de ${cliente}. Envía la guía al cliente.`;

    // Idempotente (2026-10-08): un documento emitido en Bsale puede avisar
    // desde dos lugares. Si ya hay un aviso sin leer de este documento, no se repite.
    const { data: previa } = await this.supabase.getClient()
      .from('notificaciones')
      .select('id')
      .eq('tipo', tipoCorreo)
      .is('leida_at', null)
      .filter('metadata->>documento_id', 'eq', String(docId))
      .limit(1);
    if ((previa || []).length) {
      log(`aviso ${tipoCorreo} ya existe para doc=${docId} — no se repite`);
      return;
    }

    const { error } = await this.supabase.getClient()
      .from('notificaciones')
      .insert([
        {
          user_email: destinatario,
          tipo: tipoCorreo,
          mensaje,
          link: `/detalle/${licitacionId}`,
          metadata: {
            licitacion_id: licitacionId,
            documento_id: docId,
            tipo_correo: tipoCorreo,
            numero,
            // (2026-11-19) De qué orden deriva la guía: para reconocer su reemplazo cuando no trae número.
            ...(tipoCorreo === 'guia_despacho_enviar' && body?.deriva_de_id != null ? { deriva_de_id: Number(body.deriva_de_id) } : {}),
          },
        },
      ]);
    if (error) {
      console.error('[correos-hook] ERROR insertando notificación:', error.message);
    } else {
      log(`notificación ${tipoCorreo} creada para ${destinatario} (lic=${licitacionId}, doc=${docId})`);
    }
  }

  /* ── Estado real en Mercado Público de nuestras cotizaciones ───────────
     (2026-09-16, punto 26)

     Problema que resuelve: una cotización podía quedar "En espera" en la
     plataforma cuando en Mercado Público el proceso ya estaba adjudicado —a
     nosotros o a otro— y nadie se enteraba hasta que aparecía una OC suelta.
     Esto consulta el proceso y devuelve un DIAGNÓSTICO por cotización: qué
     dice MP, si postulamos y si el estado guardado calza.

     No cambia nada por su cuenta: `aplicar` existe aparte, porque cambiar el
     estado de una cotización es una decisión comercial, no un efecto
     secundario de mirar. */
  /* ── Encolar el diagnóstico de estados (2026-10-21) ──
     Antes la pantalla consultaba Mercado Público de a 5 dentro de la request
     (y esperaba hasta 35 s por cada una). Ahora deja un trabajo «estado» por
     cotización candidata y el robot los consulta; la tabla se arma con los
     resultados del lote. Aplicar el cambio sigue siendo un paso aparte. */
  async encolarDiagnosticoEstados(
    body: { ids?: number[]; limite?: number } | undefined,
    solicitadoPor: string | null,
  ) {
    this.mpTicket();
    const ids = Array.isArray(body?.ids) ? body!.ids!.map(Number).filter(Number.isFinite) : [];
    let elegidas: number[];
    let candidatas: number;
    if (ids.length) {
      elegidas = ids;
      candidatas = ids.length;
    } else {
      const lista: any = await this.diagnosticoMpCotizaciones({ soloCandidatas: true });
      candidatas = Number(lista?.candidatas) || 0;
      const limite = Math.max(1, Math.min(500, Number(body?.limite) || 40));
      elegidas = ((lista?.ids || []) as number[]).slice(0, limite);
    }
    const r = await this.cola.encolar(
      elegidas.map((id) => ({ tipo: 'estado' as const, clave: id, prioridad: 4 })),
      { solicitadoPor },
    );
    return { ...r, candidatas, elegidas: elegidas.length };
  }

  async diagnosticoMpCotizaciones(body?: { ids?: number[]; limite?: number; desde?: number; soloCandidatas?: boolean }) {
    const ticket = this.mpTicket();
    const client = this.supabase.getClient();

    const ids = Array.isArray(body?.ids) ? body!.ids!.map(Number).filter(Number.isFinite) : null;
    // Estados con desenlace propio: no hay nada que corregir en ellos.
    const CERRADOS = ['Adjudicada', 'Perdida', 'Descartada', 'Cancelada', 'Desierta'];
    let q = client
      .from('licitaciones')
      .select('id, id_licitacion, nombre_entidad, estado, fecha, total_con_iva, fecha_hora_cierre')
      .not('id_licitacion', 'is', null)
      .order('fecha', { ascending: false });
    if (ids?.length) {
      q = q.in('id', ids);
    } else {
      // El filtro de estado va EN la consulta: si se filtrara en memoria, la
      // ventana de 1.000 filas se gastaría en cotizaciones ya cerradas y las
      // abiertas antiguas quedarían fuera para siempre.
      // 5.000 y no 1.000: las abiertas con código de Mercado Público ya pasan de
      // 800 y al tocar el tope se perderían candidatas en silencio.
      q = q.not('estado', 'in', `(${CERRADOS.map((e) => `"${e}"`).join(',')})`).limit(5000);
    }
    const { data, error } = await q;
    if (error) throw new BadRequestException(error.message);

    // Solo códigos con forma de proceso de Mercado Público; el resto son
    // cotizaciones particulares y no tienen nada que consultar. El tipo va
    // de 2 a 3 letras: LE/LP/LQ/LR/SE… y COT (Compra Ágil, que es el grueso).
    // (2026-12-10) También las versiones («…-COT26-1», «…-COT26 1»): se
    // consulta el código del proceso. Ver codigoMpParaConsultar.
    const candidatas = (data || []).filter((l: any) => !!codigoMpParaConsultar(l.id_licitacion));

    /* Solo la lista de candidatas, sin gastar una sola consulta a Mercado
       Público. El cron la pide primero y después recorre ESOS ids en tandas:
       si paginara por posición, cada cotización que se cierra durante la
       pasada correría la lista y se saltaría filas. */
    if (body?.soloCandidatas) {
      return {
        revisadas: 0,
        candidatas: candidatas.length,
        ids: candidatas.map((l: any) => l.id),
        // (2026-10-15) Fecha de cierre de cada una: el cron revisa primero las
        // que cerraron hace poco (son las que pueden haber cambiado).
        detalle: candidatas.map((l: any) => ({ id: l.id, cierre: l.fecha_hora_cierre || null })),
        con_discrepancia: 0,
        con_error: 0,
        filas: [] as any[],
      };
    }

    const limite = Math.max(1, Math.min(500, Number(body?.limite) || 40));
    /* `desde` corre el punto de partida (la lista se recorre en círculo). Antes
       esto era `candidatas.slice(0, limite)` fijo: con 800+ cotizaciones
       abiertas con código de Mercado Público se consultaban siempre las mismas
       40 más nuevas y las demás no se revisaban nunca, por muy resueltas que
       estuvieran en ChileCompra. */
    const total = candidatas.length;
    const desde = total ? ((Math.trunc(Number(body?.desde) || 0) % total) + total) % total : 0;
    const aRevisar = (desde ? [...candidatas.slice(desde), ...candidatas.slice(0, desde)] : candidatas)
      .slice(0, limite);
    const rutNuestro = String(process.env.MP_RUT_EMPRESA || '').replace(/[^0-9kK]/g, '').toUpperCase();

    const filas: any[] = [];
    /* (2026-10-08) De a UNA. La API de Mercado Público responde 429 «peticiones
       simultáneas» cuando el mismo ticket consulta en paralelo: con 8 a la vez
       caían 28 de 40 y con 3 seguía fallando. Pausa corta entre consultas y, si
       igual llega el 429, se espera y se reintenta una vez. La pantalla pide
       por tandas chicas (limite + desde) y va mostrando lo que llega. */
    const pausa = (ms: number) => new Promise((r) => setTimeout(r, ms));
    for (const lic of aRevisar) {
      const codigo = String(lic.id_licitacion).trim();
      const codigoMp = codigoMpParaConsultar(codigo) || codigo;
      const base = {
        id: lic.id,
        id_licitacion: codigo,
        codigo_mp: codigoMp,
        cliente: lic.nombre_entidad,
        estado_actual: lic.estado,
        total: lic.total_con_iva,
      };
      let info: any = null;
      let error: string | null = null;
      for (let intento = 0; intento < 2; intento++) {
        try {
          info = await this.estadoMpDeCodigoCompartido(codigoMp, ticket, rutNuestro);
          error = null;
          break;
        } catch (e: any) {
          error = String(e?.message || e).slice(0, 160);
          if (!e?.mpSimultaneas) break;
          await pausa(3000);
        }
      }
      const fila: any = info ? { ...base, ...info, ...compararEstadoMp(lic.estado, info, { codigo, total: lic.total_con_iva }) } : { ...base, error };
      // (2026-12-30) Ganada y con cotizaciones hijas: elige una persona. El panel
      // no la trae marcada y dice cuáles son; el robot avisa al vendedor.
      if (fila.discrepancia && fila.adjudicada_a_nosotros === true) {
        try {
          const { otras } = await this.adjudicaciones.hijasPorDecidir(Number(lic.id));
          if (otras.length) fila.elegir_entre = otras.map((v) => String(v.id_licitacion || `#${v.id}`).trim());
        } catch (e: any) {
          this.logger.warn(`Sin revisar las hijas de #${lic.id}: ${String(e?.message || e)}`);
        }
      }
      filas.push(fila);
      await pausa(350);
    }

    filas.sort((a, b) => (b.discrepancia ? 1 : 0) - (a.discrepancia ? 1 : 0));
    return {
      revisadas: filas.length,
      candidatas: candidatas.length,
      desde,
      con_discrepancia: filas.filter((f) => f.discrepancia).length,
      con_error: filas.filter((f) => f.error).length,
      filas,
    };
  }

  /* Consulta un proceso y resume: estado en MP, si postulamos y a quién se
     adjudicó. Compra Ágil (API v2) publica los cotizantes; las licitaciones
     (API v1) solo publican a los adjudicados. */
  private async estadoMpDeCodigo(codigo: string, ticket: string, rutNuestro: string) {
    const norm = (r: unknown) => String(r || '').replace(/[^0-9kK]/g, '').toUpperCase();

    if (/-COT\w*$/i.test(codigo)) {
      const post: any = await this.consultarPostulacion(codigo, ticket, rutNuestro);
      const glosa = post.estado_mp || null;
      const senas = `${post.estado_codigo || ''} ${glosa || ''}`;
      /* Una Compra Ágil se resuelve eligiendo cotizante: en cuanto la ficha
         trae un seleccionado, el proceso está resuelto y se puede concluir.
         Antes esta rama devolvía `adjudicada_a_nosotros: null` fijo, así que
         el cambio automático de estado no podía proponer "Adjudicada" para
         ninguna Compra Ágil — que son el grueso de las cotizaciones. */
      if (post.hay_seleccionado) {
        return {
          fuente: 'Compra Ágil',
          estado_mp: 'Adjudicada',
          postulamos: post.postulamos ?? null,
          adjudicada_a_nosotros: !!post.nos_seleccionaron,
          adjudicatario: post.nos_seleccionaron ? null : post.seleccionado_por || null,
          monto_nuestro: post.monto ?? null,
          monto_ganador: post.monto_ganador ?? null,
          // (2026-12-10) Todas nuestras ofertas y la elegida: cada versión se
          // resuelve con la suya (compararEstadoMp en mp-adjudicaciones).
          montos_nuestros: post.montos_nuestros || [],
          monto_elegido_nuestro: post.monto_elegido_nuestro ?? null,
          nota: `Mercado Público la marca como "${glosa || 'resuelta'}".`,
        };
      }
      if (/desierta|cancelad|revocad/i.test(senas)) {
        return {
          fuente: 'Compra Ágil',
          estado_mp: /revocad/i.test(senas)
            ? 'Revocada'
            : /cancelad/i.test(senas)
            ? 'Cancelada'
            : 'Desierta',
          postulamos: post.postulamos ?? null,
          adjudicada_a_nosotros: null as boolean | null,
          adjudicatario: null as string | null,
          nota: glosa,
        };
      }
      return {
        fuente: 'Compra Ágil',
        estado_mp: glosa,
        postulamos: post.postulamos ?? null,
        adjudicada_a_nosotros: null as boolean | null,
        adjudicatario: null as string | null,
        nota: post.nota || 'Todavía no hay proveedor seleccionado.',
      };
    }

    // Órdenes de compra (-AG##): la API v1 de licitaciones no las conoce y
    // responde 200 con el listado vacío, lo que se reportaba como "Mercado
    // Público no publica este proceso" y dejaba la cotización sin tocar.
    if (/-AG\d{2}$/i.test(codigo)) {
      return this.estadoMpDeOrdenCompra(codigo, ticket, rutNuestro);
    }

    const { res, json } = await this.mpFetch(
      `https://api.mercadopublico.cl/servicios/v1/publico/licitaciones.json?codigo=${encodeURIComponent(codigo)}&ticket=${encodeURIComponent(ticket)}`,
    );
    const l: any = json?.Listado?.[0];
    if (!l) {
      // La API v1 responde 200 con listado vacío cuando el código no es de un
      // tipo que publique (tratos directos, convenios), no solo cuando no
      // existe. Decirlo así evita que parezca una falla del sistema.
      throw new Error(
        res.ok
          ? 'Mercado Público no publica este proceso en su API (puede ser un tipo que no se publica, como trato directo o convenio marco).'
          : `Mercado Público respondió ${res.status}.`,
      );
    }
    const codigoEstado = Number(l?.CodigoEstado);
    const estadoMp = { 5: 'Publicada', 6: 'Cerrada', 7: 'Desierta', 8: 'Adjudicada', 18: 'Revocada', 19: 'Suspendida' }[codigoEstado]
      || String(l?.Estado || 'Sin estado');
    // La API a veces trae el estado solo como texto (sin CodigoEstado): la
    // conclusión no puede depender del formato.
    const esAdjudicada = codigoEstado === 8 || /adjudicada/i.test(estadoMp);

    // En las adjudicadas, cada ítem trae a su proveedor ganador.
    const items: any[] = Array.isArray(l?.Items?.Listado) ? l.Items.Listado : [];
    const adjudicados = items
      .map((it) => it?.Adjudicacion)
      .filter(Boolean);
    const nuestros = rutNuestro
      ? adjudicados.filter((a: any) => norm(a?.RutProveedor) === rutNuestro)
      : [];
    const adjudicatario = adjudicados.length
      ? String(adjudicados[0]?.NombreProveedor || '').slice(0, 120) || null
      : null;

    return {
      fuente: 'Licitación',
      estado_mp: estadoMp,
      // La API v1 solo publica a los adjudicados: si el proceso no está
      // resuelto, no se puede afirmar nada sobre si postulamos.
      postulamos: esAdjudicada ? nuestros.length > 0 : null,
      adjudicada_a_nosotros: esAdjudicada ? nuestros.length > 0 : null,
      adjudicatario,
      nota: esAdjudicada ? null : 'Hasta que el proceso se resuelva, Mercado Público no publica quién ofertó.',
    };
  }

  /* Desenlace de una orden de compra de Mercado Público (códigos -AG##).
     Va por su propia API: la de licitaciones devuelve listado vacío para
     estos códigos. Que la OC a nuestro nombre esté aceptada es el desenlace
     más duro que publica ChileCompra. */
  private async estadoMpDeOrdenCompra(codigo: string, ticket: string, rutNuestro: string) {
    const norm = (r: unknown) => String(r || '').replace(/[^0-9kK]/g, '').toUpperCase();
    const { res, json } = await this.mpFetch(
      `https://api.mercadopublico.cl/servicios/v1/publico/ordenesdecompra.json?codigo=${encodeURIComponent(codigo)}&ticket=${encodeURIComponent(ticket)}`,
    );
    const oc: any = json?.Listado?.[0];
    if (!oc) {
      throw new Error(
        res.ok
          ? 'Mercado Público no devolvió esta orden de compra.'
          : `Mercado Público respondió ${res.status}.`,
      );
    }
    const estado = String(oc?.Estado || '').trim();
    const proveedor = String(oc?.Proveedor?.Nombre || '').slice(0, 120) || null;
    const esNuestra = !!rutNuestro && norm(oc?.Proveedor?.RutSucursal || oc?.Proveedor?.Rut) === rutNuestro;
    const base = { fuente: 'Orden de compra', postulamos: true, adjudicatario: null as string | null };

    if (/aceptada/i.test(estado)) {
      const fecha = String(oc?.Fechas?.FechaAceptacion || '').slice(0, 10);
      return {
        ...base,
        estado_mp: 'Adjudicada',
        adjudicada_a_nosotros: esNuestra,
        adjudicatario: esNuestra ? null : proveedor,
        nota: `Orden de compra aceptada${fecha ? ` el ${fecha}` : ''}.`,
      };
    }
    if (/cancelada|rechazada/i.test(estado)) {
      return {
        ...base,
        estado_mp: 'Revocada',
        adjudicada_a_nosotros: null as boolean | null,
        nota: `La orden de compra quedó "${estado}".`,
      };
    }
    // "Enviada a proveedor", "En proceso"… todavía se pueden rechazar.
    return {
      ...base,
      estado_mp: estado || 'Sin estado',
      adjudicada_a_nosotros: null as boolean | null,
      nota: `La orden de compra está "${estado}": aún puede cambiar.`,
    };
  }

  /* (2026-12-08) Pedido de Ariel: «revisar lectura de cotizaciones adjudicadas
     y perdidas desde Mercado Público; cambiar el estado y seleccionar motivo de
     pérdida automático». (2026-12-10) La comparación —qué estado y qué motivo
     de pérdida— vive en compararEstadoMp (mp-adjudicaciones.service.ts), con
     pruebas, y ahora resuelve cada versión de la cotización con su oferta. */

  /* (2026-12-10) Un proceso con varias versiones abiertas (código, -1, -3…)
     se consulta UNA vez: el robot toma hasta 12 trabajos a la vez y las
     versiones del mismo proceso suelen ir juntas. Se reutiliza la consulta en
     curso y la respuesta buena por 20 minutos; los errores no se guardan. */
  private consultasMp = new Map<string, { at: number; promesa: Promise<any> }>();
  private static readonly CONSULTA_MP_MS = 20 * 60_000;

  private estadoMpDeCodigoCompartido(codigo: string, ticket: string, rutNuestro: string) {
    const clave = codigo.toUpperCase();
    const previa = this.consultasMp.get(clave);
    if (previa && Date.now() - previa.at < LicitacionesService.CONSULTA_MP_MS) return previa.promesa;
    if (this.consultasMp.size > 500) {
      for (const [k, v] of this.consultasMp) if (Date.now() - v.at >= LicitacionesService.CONSULTA_MP_MS) this.consultasMp.delete(k);
    }
    const promesa = this.estadoMpDeCodigo(codigo, ticket, rutNuestro);
    this.consultasMp.set(clave, { at: Date.now(), promesa });
    promesa.catch(() => this.consultasMp.delete(clave));
    return promesa;
  }

  /* Aplica el estado sugerido a las cotizaciones elegidas. Va aparte del
     diagnóstico a propósito: mirar no debe cambiar datos del negocio. */
  async aplicarEstadoMp(
    body: { cambios: Array<{ id: number; estado: string; fecha?: string | null; motivo?: string | null }> },
    email?: string,
  ) {
    // (2026-10-15) Vive en MpAdjudicacionesService (también lo usan el cron,
    // el barrido de OC y la carga de documentos). Al adjudicar, descarta las
    // versiones hermanas abiertas del mismo proceso.
    return this.adjudicaciones.aplicarEstado(body, email);
  }

  /* ── Historial de precios de un producto (2026-09-16, punto 22) ─────────
     Busca en TODO lo que hemos cotizado alguna vez (items_licitacion) por
     nombre o SKU, y devuelve la serie de precios en el tiempo más el
     resumen que sirve para decidir: mínimo, máximo, promedio, último precio
     y cuánto se ganó con ese producto.

     Se cruza con la cotización para tener la fecha y saber si se adjudicó:
     un precio que ganó vale más que uno que solo se ofertó.

     (2026-11-05) Pedido de Ariel: "análisis histórico de productos en
     cotizaciones… no trae todos los productos". La búsqueda dejaba cosas
     afuera por cuatro razones, todas corregidas aquí:
       · buscaba el texto tal cual: «guante nitrilo» no encontraba «GUANTE DE
         NITRILO» y «algodon» no encontraba «algodón». Ahora se busca por
         palabras (todas deben estar, en cualquier orden) y sin tildes;
       · traía hasta 4.000 filas SIN orden y PostgREST corta en 1.000: se
         perdían cotizaciones al azar. Ahora se pagina de la más nueva a la
         más antigua y, si aun así se llega al tope, se avisa;
       · una coma o un paréntesis en la búsqueda rompían el filtro;
       · las variantes se agrupaban por nombre exacto: el mismo SKU escrito de
         dos formas salía como dos productos. Ahora se agrupan por SKU (o por
         el nombre sin tildes ni mayúsculas cuando no hay SKU).
     Con `sku` se trae un producto exacto (desde la tabla de productos
     cotizados). */
  async historialPreciosProducto(qRaw: string, opts: { sku?: string } = {}) {
    const q = String(qRaw || '').trim();
    const skuExacto = String(opts.sku || '').replace(/\s+/g, '').trim();
    if (!skuExacto && q.length < 3) {
      throw new BadRequestException('Escribe al menos 3 letras para buscar el producto.');
    }
    const client = this.supabase.getClient();
    const norm = (s: any) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    // Palabras de la búsqueda: sin tildes y sin los signos que rompen el filtro.
    const tokens = [...new Set(norm(q).split(/[^a-z0-9.\-\/+]+/).filter((t) => t.length >= 2))];
    if (!skuExacto && !tokens.length) {
      throw new BadRequestException('Escribe al menos una palabra del nombre o el SKU del producto.');
    }

    // La base no ignora tildes: en la palabra más larga, las vocales y la «n»
    // van como comodín de UN carácter (así «algodon» trae «algodón» y «nino»,
    // «niño»); el calce exacto de todas las palabras se hace acá.
    const TOPE = 15_000;
    const PAGINA = 1000;
    const larga = [...tokens].sort((a, b) => b.length - a.length)[0] || '';
    const patron = `%${larga.replace(/[aeioun]/g, '_')}%`;
    const items: any[] = [];
    let truncado = false;
    for (let desde = 0; ; desde += PAGINA) {
      let consulta = client
        .from('items_licitacion')
        .select('id, licitacion_id, producto, sku, formato, cantidad, valor_unitario, costo');
      consulta = skuExacto
        ? consulta.ilike('sku', skuExacto.replace(/[%_]/g, ''))
        : consulta.or(`producto.ilike."${patron}",sku.ilike."${patron}"`);
      const { data, error } = await consulta.order('id', { ascending: false }).range(desde, desde + PAGINA - 1);
      if (error) throw new BadRequestException(error.message);
      items.push(...(data || []));
      if ((data || []).length < PAGINA) break;
      if (items.length >= TOPE) { truncado = true; break; }
    }
    const filas = items.filter((i: any) => {
      if (!(Number(i?.valor_unitario) > 0)) return false;
      if (skuExacto) return true;
      const texto = norm(`${i?.producto || ''} ${i?.sku || ''}`);
      return tokens.every((t) => texto.includes(t));
    });
    if (filas.length === 0) {
      return { consulta: q || skuExacto, total: 0, productos: [], serie: [], resumen: null, truncado };
    }

    // Fecha y desenlace de cada cotización involucrada.
    const licIds = [...new Set(filas.map((i: any) => i.licitacion_id).filter(Boolean))];
    const licMap: Record<number, any> = {};
    for (let i = 0; i < licIds.length; i += 300) {
      const { data: lics, error: errLics } = await client
        .from('licitaciones')
        .select('id, id_licitacion, nombre_entidad, estado, fecha, fecha_adjudicada, tipo_cliente, tipo_compra')
        .in('id', licIds.slice(i, i + 300));
      if (errLics) throw new BadRequestException(errLics.message);
      (lics || []).forEach((l: any) => { licMap[l.id] = l; });
    }

    const claveDe = (it: any) => {
      const sku = String(it.sku || '').replace(/\s+/g, '').toUpperCase();
      return sku ? `s:${sku}` : `n:${norm(it.producto).replace(/\s+/g, ' ').trim()}`;
    };
    const serie = filas
      .map((it: any) => {
        const lic = licMap[it.licitacion_id] || {};
        const fecha = String(lic.fecha_adjudicada || lic.fecha || '').slice(0, 10);
        const particular = String(lic.tipo_cliente || '').toLowerCase().includes('particular') || lic.tipo_compra === 'Cliente particular';
        return {
          fecha,
          clave: claveDe(it),
          producto: it.producto,
          sku: it.sku || null,
          formato: it.formato || null,
          cantidad: Number(it.cantidad) || 0,
          precio: Math.round(Number(it.valor_unitario) || 0),
          costo: Number(it.costo) > 0 ? Math.round(Number(it.costo)) : null,
          licitacion_id: it.licitacion_id,
          numero: lic.id_licitacion || null,
          cliente: lic.nombre_entidad || null,
          estado: lic.estado || null,
          tipo: particular ? 'particular' : 'publica',
          adjudicada: String(lic.estado || '').toLowerCase().includes('adjudicada'),
        };
      })
      .filter((s) => s.fecha)
      .sort((a, b) => a.fecha.localeCompare(b.fecha));

    const precios = serie.map((s) => s.precio);
    const adjudicados = serie.filter((s) => s.adjudicada).map((s) => s.precio);
    const prom = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null);

    // Variantes encontradas (por SKU, o por nombre cuando no hay SKU). El
    // nombre que se muestra es el de la cotización más reciente.
    const variantes = new Map<string, { clave: string; nombre: string; sku: string | null; veces: number; ultimo: number }>();
    for (const s of serie) {
      const previo = variantes.get(s.clave);
      variantes.set(s.clave, { clave: s.clave, nombre: s.producto, sku: s.sku || previo?.sku || null, veces: (previo?.veces || 0) + 1, ultimo: s.precio });
    }

    return {
      consulta: q || skuExacto,
      total: serie.length,
      truncado,
      productos: [...variantes.values()].sort((a, b) => b.veces - a.veces).slice(0, 200),
      serie,
      resumen: serie.length
        ? {
            cotizaciones: serie.length,
            adjudicadas: adjudicados.length,
            precio_min: Math.min(...precios),
            precio_max: Math.max(...precios),
            precio_promedio: prom(precios),
            precio_promedio_adjudicado: prom(adjudicados),
            ultimo_precio: serie[serie.length - 1]?.precio ?? null,
            ultima_fecha: serie[serie.length - 1]?.fecha ?? null,
          }
        : null,
    };
  }

  /* ── Precios adjudicados en Mercado Público de UN producto (2026-11-12) ────
     Pedido de Ariel: ver, al armar la cotización, con qué precio se ha
     adjudicado históricamente cada producto en Mercado Público. Parte de
     nuestras cotizaciones públicas con ese producto (por SKU, o por nombre si
     la línea no tiene SKU), las cruza con su ficha guardada (mp_resultados) y
     devuelve una fila por proceso con desenlace: nuestro precio, el precio al
     que se adjudicó, quién ganó y qué tan seguro es el calce. La regla de
     cruce está en precios-adjudicados.ts. No consulta la API de Mercado
     Público ni devuelve costos: es para todo el que cotiza. */
  async preciosAdjudicadosProducto(opts: { sku?: string; producto?: string }) {
    const sku = String(opts?.sku || '').replace(/\s+/g, '').trim();
    const nombre = String(opts?.producto || '').trim();
    if (!sku && nombre.length < 3) {
      throw new BadRequestException('Elige un producto para ver sus precios adjudicados.');
    }
    const client = this.supabase.getClient();
    // Las líneas más recientes del producto (ilike sin comodines = igualdad sin
    // distinguir mayúsculas; los comodines del texto se escapan).
    const TOPE = 400;
    const literal = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);
    let consulta = client.from('items_licitacion').select('id, licitacion_id, producto, sku, cantidad, valor_unitario');
    consulta = sku ? consulta.ilike('sku', literal(sku)) : consulta.ilike('producto', literal(nombre));
    const { data: itemsData, error: errItems } = await consulta.order('id', { ascending: false }).limit(TOPE);
    if (errItems) throw new BadRequestException(errItems.message);
    const lineas = (itemsData || []).filter((i: any) => Number(i?.valor_unitario) > 0 && i?.licitacion_id);
    const vacio = {
      sku: sku || null,
      producto: (lineas[0] as any)?.producto || nombre || null,
      filas: [] as FilaAdjudicacion[],
      cotizaciones_publicas: 0,
      sin_resultado: 0,
      truncado: (itemsData || []).length >= TOPE,
    };
    if (!lineas.length) return vacio;

    const TANDA = 200;
    const tandas = <T,>(xs: T[]) => Array.from({ length: Math.ceil(xs.length / TANDA) }, (_, i) => xs.slice(i * TANDA, (i + 1) * TANDA));
    const licIds = [...new Set(lineas.map((i: any) => Number(i.licitacion_id)))];

    // Las cotizaciones de esas líneas; solo interesan las públicas.
    const cots = new Map<number, CotizacionInterna>();
    for (const ids of tandas(licIds)) {
      const { data, error } = await client
        .from('licitaciones')
        .select('id, id_licitacion, nombre_entidad, estado, fecha, fecha_adjudicada, tipo_cliente, tipo_compra')
        .in('id', ids);
      if (error) throw new BadRequestException(error.message);
      for (const l of data || []) cots.set(Number((l as any).id), l as any);
    }
    const publicas = licIds.filter((id) => cots.has(id) && !esCotizacionParticular(cots.get(id)));
    if (!publicas.length) return vacio;

    // Sus fichas de Mercado Público (solo los ítems comparados, no el detalle entero).
    const fichas = new Map<number, FichaMp>();
    for (const ids of tandas(publicas)) {
      const { data, error } = await client
        .from('mp_resultados')
        .select('licitacion_id, codigo_mp, tipo, estado_mp, ganamos, participamos, ganador_nombre, fecha_adjudicacion, fecha_cierre, organismo, comparacion_items:detalle->comparacion_items')
        .in('licitacion_id', ids);
      if (error) {
        // Sin la tabla (o sin alguna columna) se sigue con el estado de las cotizaciones.
        if (!/does not exist|schema cache/i.test(error.message)) throw new BadRequestException(error.message);
        break;
      }
      for (const f of data || []) fichas.set(Number((f as any).licitacion_id), f as any);
    }

    const deLasPublicas = lineas.filter((i: any) => publicas.includes(Number(i.licitacion_id))) as any[];
    const calcular = (contexto: Map<number, LineaCotizada[]> | null) =>
      deLasPublicas.map((it) => {
        const id = Number(it.licitacion_id);
        return { id, r: adjudicacionDeLinea(it, cots.get(id), fichas.get(id), contexto ? contexto.get(id) || [it] : null) };
      });

    // Primera pasada; las que no se deciden sin el resto de la cotización
    // (procesos cotizados por el total) piden sus demás líneas y se repiten.
    let resultados = calcular(null);
    const faltan = [...new Set(resultados.filter((x) => x.r.faltaContexto).map((x) => x.id))];
    if (faltan.length) {
      const contexto = new Map<number, LineaCotizada[]>();
      const PAGINA = 1000;
      let leidas = 0;
      for (const ids of tandas(faltan)) {
        for (let desde = 0; leidas < 8000; desde += PAGINA) {
          const { data, error } = await client
            .from('items_licitacion')
            .select('id, licitacion_id, cantidad, valor_unitario')
            .in('licitacion_id', ids)
            .order('id', { ascending: true })
            .range(desde, desde + PAGINA - 1);
          if (error) throw new BadRequestException(error.message);
          for (const l of data || []) {
            const id = Number((l as any).licitacion_id);
            if (!contexto.has(id)) contexto.set(id, []);
            contexto.get(id)!.push(l as any);
          }
          leidas += (data || []).length;
          if ((data || []).length < PAGINA) break;
        }
      }
      resultados = calcular(contexto);
    }

    const filas = sinRepetidas(resultados.map((x) => x.r.fila).filter((f): f is FilaAdjudicacion => !!f));
    return {
      ...vacio,
      filas,
      cotizaciones_publicas: deLasPublicas.length,
      sin_resultado: resultados.filter((x) => !x.r.fila).length,
    };
  }

  /* ── Productos cotizados: el histórico completo (2026-11-05) ──────────────
     Todos los productos que hemos cotizado, uno por fila (agrupados por SKU,
     o por nombre cuando no tienen), con cuántas veces se cotizaron, cuántas
     se ganaron, las unidades y sus precios. La agregación la hace la base
     (función productos_cotizados_resumen, migración 20261105): traer todas
     las líneas al servidor para sumarlas sería demasiado pesado. Sin la
     migración se avisa y la búsqueda por producto sigue funcionando. */
  async productosCotizados(filtros: { desde?: string; hasta?: string; tipo?: string; q?: string }) {
    const fecha = (v: any) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : null);
    const tipo = filtros?.tipo === 'publica' || filtros?.tipo === 'particular' ? filtros.tipo : null;
    const args = { p_desde: fecha(filtros?.desde), p_hasta: fecha(filtros?.hasta), p_tipo: tipo, p_q: String(filtros?.q || '').trim().slice(0, 120) || null };
    const client = this.supabase.getClient();
    const filas: any[] = [];
    const PAGINA = 1000;
    for (let desde = 0; desde < 30_000; desde += PAGINA) {
      const { data, error } = await client.rpc('productos_cotizados_resumen', args).range(desde, desde + PAGINA - 1);
      if (error) {
        if (/productos_cotizados_resumen|PGRST202|42883|schema cache|does not exist/i.test(`${error.code} ${error.message}`)) {
          return { listo: false, mensaje: 'Falta aplicar la migración 20261105_productos_cotizados_resumen en Supabase.', productos: [] };
        }
        throw new BadRequestException(error.message);
      }
      filas.push(...(data || []));
      if ((data || []).length < PAGINA) break;
    }
    const n = (v: any) => (v == null ? null : Number(v));
    return {
      listo: true,
      productos: filas.map((f: any) => ({
        clave: f.clave,
        sku: f.sku || null,
        producto: f.producto || '',
        formato: f.formato || null,
        cotizaciones: Number(f.cotizaciones) || 0,
        adjudicadas: Number(f.adjudicadas) || 0,
        unidades: Number(f.unidades) || 0,
        unidades_adjudicadas: Number(f.unidades_adjudicadas) || 0,
        precio_min: n(f.precio_min),
        precio_max: n(f.precio_max),
        precio_promedio: n(f.precio_promedio),
        precio_promedio_adjudicado: n(f.precio_promedio_adjudicado),
        ultimo_precio: n(f.ultimo_precio),
        ultima_fecha: f.ultima_fecha || null,
        monto_adjudicado: Number(f.monto_adjudicado) || 0,
        clientes: Number(f.clientes) || 0,
      })),
    };
  }

  /* ── Guías sin N° de seguimiento (2026-10-07) ──────────────────────────────
     Pedido de Ariel: "cuando una guía de despacho se haya ingresado sin número
     de seguimiento, debemos persistir a través de un popup para que el usuario
     correspondiente edite la guía asociando el número de seguimiento".
     Responsable = el vendedor de la cotización (vendedor_correo o, si no hay,
     quien la creó) o quien la emitió en Bsale. Solo guías recientes (60 días:
     las antiguas sin seguimiento son historia, ~90 de transporte «Otro») y
     nunca las de Despacho interno (llevan su correlativo AMSO) ni las de una
     cotización «Retirado en tienda». */
  async guiasSinSeguimiento(email: string, dias = 60) {
    const yo = String(email || '').trim().toLowerCase();
    if (!yo) return { guias: [], dias };
    const db = this.supabase.getClient();
    const desde = new Date(Date.now() - dias * 864e5).toISOString();
    const { data: guias, error } = await db
      .from('licitacion_documentos')
      .select('id, licitacion_id, numero, empresa_despacho, n_seguimiento, created_at, fecha_oc, bsale_id')
      .eq('tipo', 'guia_despacho')
      .gte('created_at', desde)
      .order('created_at', { ascending: false })
      .limit(2000);
    if (error) throw new BadRequestException(error.message);
    // Sin N°: nunca las de Despacho interno (correlativo AMSO) ni las de Entrega inmediata (2026-10-09: entrega en el momento).
    const sin = (guias || []).filter((g: any) => !String(g.n_seguimiento || '').trim() && !/interno|inmediata/i.test(String(g.empresa_despacho || '')));
    if (!sin.length) return { guias: [], dias };
    const licIds = [...new Set(sin.map((g: any) => Number(g.licitacion_id)).filter(Boolean))];
    const { data: lics } = await db.from('licitaciones').select('id, id_licitacion, nombre_entidad, vendedor_correo, creado_por, estado_envio').in('id', licIds);
    const licDe = new Map((lics || []).map((l: any) => [Number(l.id), l]));
    // Quién la emitió en Bsale (si la tabla de emisiones no existe, se omite).
    const emisor = new Map<number, string>();
    try {
      const { data: em } = await db.from('bsale_emisiones').select('documento_id, usuario').in('documento_id', sin.map((g: any) => Number(g.id))).eq('estado', 'emitida');
      for (const e of em || []) if ((e as any).documento_id) emisor.set(Number((e as any).documento_id), String((e as any).usuario || '').toLowerCase());
    } catch { /* sin registro de emisiones */ }
    const out: any[] = [];
    for (const g of sin) {
      const l: any = licDe.get(Number(g.licitacion_id));
      if (!l || l.estado_envio === 'retirado') continue;
      const vendedor = String(l.vendedor_correo || l.creado_por || '').trim().toLowerCase();
      const emitio = emisor.get(Number(g.id)) || '';
      if (vendedor !== yo && emitio !== yo) continue;
      out.push({
        id: Number(g.id), numero: g.numero || null, licitacion_id: Number(g.licitacion_id), codigo: l.id_licitacion || null,
        cliente: l.nombre_entidad || '', empresa_despacho: g.empresa_despacho || '', fecha: String(g.fecha_oc || g.created_at || '').slice(0, 10),
        bsale_id: g.bsale_id || null, motivo: vendedor === yo ? 'vendedor' : 'emisor',
      });
    }
    return { guias: out, dias };
  }

  async updateDocumento(docId: number, body: Record<string, any>, email?: string) {
    /* (2026-09-24) La observación de la OC se pisaba sin dejar rastro: no se
       sabía de cuándo era ni quién la escribió. Ahora cada edición estampa
       fecha y autor en el propio documento y deja una fila en el histórico. */
    const tocaObservacion = Object.prototype.hasOwnProperty.call(body, 'observacion_despacho');
    if (tocaObservacion) {
      body = {
        ...body,
        observacion_actualizada_at: new Date().toISOString(),
        observacion_actualizada_por: email || 'sistema',
      };
    }

    // (2026-10-09) Al pasar una guía a «Despacho interno» desde su fila, el
    // correlativo AMSO se asigna igual que al crearla.
    if (String(body?.empresa_despacho || '').trim().toLowerCase() === 'despacho interno' && !String(body?.n_seguimiento || '').trim()) {
      try {
        const { data: corr, error: corrErr } = await this.supabase.getClient().rpc('siguiente_correlativo_despacho');
        if (!corrErr && corr) body = { ...body, n_seguimiento: corr };
      } catch { /* sin secuencia: queda sin correlativo */ }
    }

    const intentar = (payload: Record<string, any>) =>
      this.supabase.getClient()
        .from('licitacion_documentos')
        .update(payload)
        .eq('id', docId)
        .select()
        .single();

    // (2026-10-27) Para el historial de acciones: número, monto o tipo de antes.
    let docPrevio: Record<string, any> | null = null;
    if (['numero', 'monto', 'tipo'].some((k) => k in body)) {
      const { data: d } = await this.supabase.getClient()
        .from('licitacion_documentos').select('licitacion_id, tipo, numero, monto').eq('id', docId).maybeSingle();
      docPrevio = d || null;
    }

    let { data, error } = await intentar(body);

    // Si falla por una columna opcional aún no migrada (dias_atraso_pago,
    // columnas de factoring), la quitamos del payload y reintentamos.
    if (error) {
      const msg = [error.message, (error as any).details, (error as any).hint]
        .filter(Boolean).join(' ').toLowerCase();
      const opcionales = [
        'dias_atraso_pago',
        'factoring_empresa',
        'factoring_comision_pct',
        'factoring_vencimiento',
        'banco_pago',
        'observacion_despacho',
        'observacion_actualizada_at',
        'observacion_actualizada_por',
        'comision_pago',
        'cuotas_total',
        'valor_cuota',
        'detalle_pago',
      ];
      const aQuitar = opcionales.filter((c) => msg.includes(c));
      if (aQuitar.length) {
        const limpio = { ...body };
        aQuitar.forEach((c) => delete limpio[c]);
        ({ data, error } = await intentar(limpio));
      }
    }

    if (error) throw new BadRequestException(error.message);

    /* Histórico: una fila por edición, para poder leer cómo fue cambiando la
       observación. Si la tabla aún no está migrada no se hace fallar el
       guardado — lo importante es que la observación quedó escrita. */
    if (tocaObservacion) {
      const { error: errHist } = await this.supabase.getClient()
        .from('documento_observaciones')
        .insert({
          documento_id: docId,
          observacion: body.observacion_despacho || null,
          usuario_email: email || 'sistema',
        });
      if (errHist) {
        this.logger.warn(`Sin histórico de observación para el documento ${docId}: ${errHist.message}`);
      }
    }

    const editado = accionDeDocumentoEditado(docPrevio, body);
    if (editado && Number(docPrevio?.licitacion_id) > 0) {
      await this.registrarAccion(Number(docPrevio!.licitacion_id), 'documento', editado, email);
    }

    /* (2026-12-18) Corregir un pago (su monto, la comisión de la tarjeta o la
       factura a la que va), o el monto de la factura, de una nota de crédito o
       de una multa, puede dejar la factura cubierta: se revisa igual que al
       registrar el pago. Antes solo se revisaba al crearlo, y un pago
       corregido después dejaba la factura «Pagada» en Seguimiento de Pagos y
       «Pago pendiente» en Trazabilidad. Si la edición es justamente marcar o
       desmarcar el pago, se respeta lo que hizo la persona. */
    const tocaCuenta = ['monto', 'comision_pago', 'deriva_de_id'].some((k) => k in body) && !('pagada' in body);
    const tiposCuenta = ['comprobante_pago', 'webpay', 'efectivo', 'factura', 'factura_boleta', 'nota_credito', 'multa'];
    if (tocaCuenta && tiposCuenta.includes(String((data as any)?.tipo || '')) && Number((data as any)?.licitacion_id) > 0) {
      try {
        await this.marcarPagadaSiCubierta(Number((data as any).licitacion_id), null);
      } catch (e: any) {
        console.error('[LicitacionesService] marcarPagadaSiCubierta (edición) falló:', e?.message || e);
      }
    }

    return data;
  }

  /* ── Comentario interno del documento (2026-11-19) ─────────────────────────
     Pedido de Ariel: "después de emitir cada documento (factura o guía), se
     pueda agregar un comentario general (este comentario solo vive en la
     plataforma, no se envía a Bsale)". Se guarda en el documento con autor y
     hora. Nada de esto viaja a Bsale ni sale en el PDF o en el correo: por eso
     tiene su propia ruta y no pasa por las emisiones. Texto vacío = borrarlo. */
  async comentarDocumento(docId: number, comentario: any, email?: string) {
    const texto = String(comentario ?? '').replace(/\r\n?/g, '\n').trim().slice(0, COMENTARIO_DOCUMENTO_MAX);
    const db = this.supabase.getClient();
    const { data: previo } = await db
      .from('licitacion_documentos').select('id, licitacion_id, tipo, numero').eq('id', docId).maybeSingle();
    if (!previo) throw new NotFoundException('El documento no existe.');

    const { data, error } = await db
      .from('licitacion_documentos')
      .update({
        comentario: texto || null,
        comentario_at: new Date().toISOString(),
        comentario_por: String(email || '').trim().toLowerCase() || 'sistema',
      })
      .eq('id', docId)
      .select('id, licitacion_id, tipo, numero, comentario, comentario_at, comentario_por')
      .single();
    if (error) {
      const msg = [error.message, (error as any).details, (error as any).hint].filter(Boolean).join(' ');
      if (/comentario/i.test(msg) && /column|schema cache/i.test(msg)) {
        throw new BadRequestException('Falta aplicar la migración 20261119_documentos_comentario.sql en Supabase.');
      }
      throw new BadRequestException(error.message);
    }

    if (Number((previo as any).licitacion_id) > 0) {
      const doc = nombreDocumento({ tipo: (previo as any).tipo, numero: (previo as any).numero });
      await this.registrarAccion(
        Number((previo as any).licitacion_id),
        'documento',
        texto ? `Comentó ${doc}: «${texto.slice(0, 300)}${texto.length > 300 ? '…' : ''}»` : `Borró el comentario de ${doc}`,
        email,
      );
    }
    return data;
  }

  /** Histórico de observaciones de un documento, de la más nueva a la más vieja. */
  async observacionesDocumento(docId: number) {
    const { data, error } = await this.supabase.getClient()
      .from('documento_observaciones')
      .select('id, observacion, usuario_email, created_at')
      .eq('documento_id', docId)
      .order('created_at', { ascending: false })
      .limit(50);
    // Tabla sin migrar todavía: se devuelve vacío en vez de romper la pantalla.
    if (error) return [];
    return data || [];
  }

  async deleteDocumento(docId: number, email?: string) {
    const db = this.supabase.getClient();
    // (2026-10-27) Qué se borra, para el historial de acciones: después ya no está.
    const { data: previo } = await db
      .from('licitacion_documentos').select('licitacion_id, tipo, numero, monto').eq('id', docId).maybeSingle();
    // (2026-11-03) Una factura se lleva sus notas de crédito y débito. Si se
    // quedaban, la FK dejaba su deriva_de_id en NULL y Seguimiento de Pagos las
    // repartía en cascada sobre las otras facturas de la cotización: la NC que
    // anulaba la factura vieja aparecía descontando la nueva (#4940 factura 925
    // con la NC 187; #5125 factura 922 con las NC 185 y 186). Las notas siguen
    // emitidas en Bsale y registradas en bsale_emisiones.
    let notas: any[] = [];
    if (previo && ['factura', 'factura_boleta'].includes(String(previo.tipo))) {
      const { data } = await db
        .from('licitacion_documentos').select('id, tipo, numero, monto, bucket, storage_path')
        .eq('deriva_de_id', docId).in('tipo', ['nota_credito', 'nota_debito']);
      notas = data || [];
    }
    const { error } = await db
      .from('licitacion_documentos')
      .delete()
      .eq('id', docId);
    if (error) throw new BadRequestException(error.message);
    if (notas.length) {
      const { error: eNotas } = await db
        .from('licitacion_documentos').delete().in('id', notas.map((n) => Number(n.id)));
      if (eNotas) {
        this.logger.warn(`Factura ${docId} eliminada pero sus notas quedaron sueltas: ${eNotas.message}`);
        notas = [];
      } else {
        for (const n of notas) {
          if (!n.bucket || !n.storage_path) continue;
          const { error: eArchivo } = await db.storage.from(String(n.bucket)).remove([String(n.storage_path)]);
          if (eArchivo) this.logger.warn(`Archivo de la nota ${n.numero} sin borrar: ${eArchivo.message}`);
        }
      }
    }
    if (Number(previo?.licitacion_id) > 0) {
      const etiqueta = (n: any) => `${n.tipo === 'nota_debito' ? 'N.D.' : 'N.C.'} ${n.numero || 's/n'}`;
      const conNotas = notas.length
        ? ` y ${notas.length === 1 ? 'su nota' : `sus ${notas.length} notas`} (${notas.map(etiqueta).join(', ')}), que siguen en Bsale`
        : '';
      await this.registrarAccion(Number(previo!.licitacion_id), 'documento', `Eliminó ${nombreDocumento(previo!)}${conNotas}`, email);
    }
    return { deleted: true, notas: notas.map((n) => ({ id: n.id, tipo: n.tipo, numero: n.numero })) };
  }

  // Storage — contención auditoría 2026-09-04: estos endpoints usan la llave
  // de servicio (ignora RLS), así que bucket y path NO pueden venir libres del
  // cliente. Lista blanca de los buckets que este módulo realmente usa (RRHH,
  // despachos y viajes tienen sus propias rutas con AdminGuard) y path sin
  // traversal. Antes, cualquier usuario autenticado podía leer, sobrescribir
  // (upsert) o borrar CUALQUIER archivo de CUALQUIER bucket, liquidaciones de
  // sueldo incluidas.
  private static readonly BUCKETS_DOCUMENTOS = [
    'factura',        // facturas, boletas, comprobantes, NC, multas, cierres
    'orden-compra',   // OC del cliente
    'guia-despacho',  // guías de despacho
    'portal-cliente', // "otro" subido por el cliente desde su portal
    'product-images', // imágenes y fichas técnicas de productos
    'chat-adjuntos',  // adjuntos de cobranza/bitácora/chat
  ];

  private validarBucketPath(bucket: string, path: string) {
    const b = String(bucket || '').trim();
    if (!LicitacionesService.BUCKETS_DOCUMENTOS.includes(b)) {
      throw new BadRequestException('Bucket no permitido desde este módulo.');
    }
    const p = String(path || '').trim();
    if (!p || p.length > 512 || p.startsWith('/') || p.includes('..') || p.includes('\\')) {
      throw new BadRequestException('Ruta de archivo inválida.');
    }
    return { bucket: b, path: p };
  }

  async uploadDocFile(bucketIn: string, pathIn: string, file: Buffer, contentType: string) {
    const { bucket, path } = this.validarBucketPath(bucketIn, pathIn);
    // upsert:false — los paths llevan timestamp+aleatorio, una colisión real no
    // existe; permitir upsert habilitaba sobrescribir archivos ajenos.
    const { error } = await this.supabase.getClient()
      .storage.from(bucket)
      .upload(path, file, { contentType, upsert: false });
    if (error) throw new BadRequestException(error.message);
    return { path };
  }

  async getSignedUrl(bucketIn: string, pathIn: string, expiresIn = 3600) {
    const { bucket, path } = this.validarBucketPath(bucketIn, pathIn);
    // (2026-12-09) PDF de Bsale guardado vacío: se baja de nuevo; si Bsale aún no lo tiene, se abre su enlace.
    const reparacion = await repararPdfBsaleVacio(this.supabase.getClient(), bucket, path, this.logger);
    if (reparacion.estado === 'bsale') return { signedUrl: reparacion.url };
    const { data, error } = await this.supabase.getClient()
      .storage.from(bucket)
      .createSignedUrl(path, expiresIn);
    if (error) throw new BadRequestException(error.message);
    return data;
  }

  async removeFile(bucketIn: string, pathIn: string) {
    const { bucket, path } = this.validarBucketPath(bucketIn, pathIn);
    const { error } = await this.supabase.getClient()
      .storage.from(bucket)
      .remove([path]);
    if (error) throw new BadRequestException(error.message);
    return { removed: true };
  }

  /* ── Palabras clave y búsquedas guardadas de Explorar Mercado Público ────
     El catálogo vivía como constante en el frontend: agregar un término exigía
     desplegar. Ahora se administra desde la pantalla.
  */
  private faltaMigracionMp(error: any) {
    const msg = String(error?.message || '');
    return /mp_keywords|mp_busquedas|does not exist|schema cache/i.test(msg)
      ? 'Falta aplicar la migración 20260810_mp_keywords_busquedas.sql en Supabase.'
      : msg;
  }

  async listarKeywordsMp() {
    const client = this.supabase.getClient();
    const [kw, bus] = await Promise.all([
      client.from('mp_keywords').select('*').eq('activa', true).order('texto', { ascending: true }),
      client.from('mp_busquedas').select('*').order('nombre', { ascending: true }),
    ]);
    if (kw.error) throw new BadRequestException(this.faltaMigracionMp(kw.error));
    if (bus.error) throw new BadRequestException(this.faltaMigracionMp(bus.error));
    return { keywords: kw.data || [], busquedas: bus.data || [] };
  }

  /* ── Exploración automática ─────────────────────────────────────────────
     La búsqueda completa consulta ~90 términos (~4 min de API y otra tanta
     cuota), así que ejecutarla a demanda quedó restringido y el resultado se
     genera solo dos veces al día y se guarda en `mp_exploracion` (una fila).
     Abrir la pestaña «Explorar» lee esa fila: instantáneo y sin gastar cuota. */

  /** Quiénes pueden lanzar la búsqueda manual (consume cuota de la API). */
  static exploradoresMp(): string[] {
    return String(process.env.MP_EXPLORAR_EMAILS || 'beroiza.ariel@gmail.com')
      .toLowerCase()
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }

  /** Última exploración guardada (o null si nunca ha corrido). */
  async exploracionGuardada() {
    const { data, error } = await this.supabase.getClient()
      .from('mp_exploracion')
      .select('resultado, actualizado_at, motivo')
      .eq('id', 1)
      .maybeSingle();
    if (error) {
      if (/does not exist|schema cache/i.test(error.message)) {
        throw new BadRequestException('Falta aplicar la migración 20260812_mp_exploracion.sql en Supabase.');
      }
      throw new BadRequestException(error.message);
    }
    if (!data) return null;
    return { ...(data.resultado as any), actualizado_at: data.actualizado_at, motivo: data.motivo };
  }

  /** Corre la búsqueda con TODO el catálogo activo y guarda el resultado. */
  async explorarYGuardar(motivo: string) {
    const client = this.supabase.getClient();
    const { data: kws, error } = await client
      .from('mp_keywords')
      .select('texto')
      .eq('activa', true)
      .order('texto', { ascending: true });
    if (error) throw new BadRequestException(this.faltaMigracionMp(error));
    const palabras = (kws || []).map((k: any) => String(k.texto || '').trim()).filter(Boolean);
    if (!palabras.length) return { guardado: false, motivo: 'catálogo de palabras clave vacío' };

    // Mismos parámetros con que explora la pantalla: ambas fuentes y solo
    // procesos publicados (los demás no se pueden postular).
    const resultado = await this.mercadoPublicoBuscar({
      q: palabras.join(','),
      fuente: 'todas',
      estado: 'publicada',
    });

    const { error: errUp } = await client
      .from('mp_exploracion')
      .upsert([{ id: 1, resultado, actualizado_at: new Date().toISOString(), motivo }]);
    if (errUp) {
      if (/does not exist|schema cache/i.test(errUp.message)) {
        throw new BadRequestException('Falta aplicar la migración 20260812_mp_exploracion.sql en Supabase.');
      }
      throw new BadRequestException(errUp.message);
    }
    return {
      guardado: true,
      items: (resultado?.items || []).length,
      palabras: palabras.length,
    };
  }

  /* ── Análisis global de productos en Mercado Público (pedido 2026-09-04) ──
     Qué se está adjudicando de NUESTROS rubros en todo Mercado Público,
     hayamos postulado o no. Barre las licitaciones ADJUDICADAS de los últimos
     30 días (una llamada v1 por día), se queda con las que calzan con el
     catálogo de palabras clave del explorador, baja la ficha de cada una
     (ítems con proveedor adjudicado, cantidad y precio unitario) y agrega por
     producto. Corre en segundo plano (≈2 min por la pausa anti rate-limit de
     la v1) y el resultado queda en `mp_analisis_productos` (fila única) para
     leerlo sin gastar cuota. Refrescar consume ~110 llamadas del ticket, por
     eso usa el mismo gate que la exploración manual (exploradoresMp). */
  private analisisGlobalCorriendo = false;
  // Una corrida marcada "corriendo" más vieja que esto quedó colgada (p. ej. el
  // backend se reinició a mitad): no se la muestra como en curso.
  private static readonly ANALISIS_GLOBAL_COLGADO_MS = 20 * 60 * 1000;

  /* (2026-10-02) La corrida deja su estado EN LA FILA (corriendo / ok / error,
     con el mensaje): antes solo vivía en memoria y, si fallaba o el servidor
     se reiniciaba a mitad, la pantalla no decía nada. Si la migración
     20261003_mp_analisis_estado.sql no está aplicada, se guarda sin esas
     columnas y la pantalla sigue funcionando como antes. */
  private async guardarEstadoAnalisisGlobal(campos: Record<string, any>) {
    const client = this.supabase.getClient();
    const { error } = await client.from('mp_analisis_productos').upsert([{ id: 1, ...campos }]);
    if (!error) return;
    if (/estado|inicio_at|error/.test(String(error.message)) && /column|schema cache|not find/i.test(String(error.message))) {
      const { estado: _e, inicio_at: _i, error: _er, ...sinEstado } = campos;
      if (!Object.keys(sinEstado).length) return;
      const { error: e2 } = await client.from('mp_analisis_productos').upsert([{ id: 1, ...sinEstado }]);
      if (e2) throw new Error(e2.message);
      return;
    }
    throw new Error(error.message);
  }

  async analisisProductosGlobalGuardado(email: string) {
    const client = this.supabase.getClient();
    let { data, error } = await client
      .from('mp_analisis_productos')
      .select('resultado, actualizado_at, estado, error, inicio_at')
      .eq('id', 1)
      .maybeSingle();
    if (error && /estado|inicio_at/.test(String(error.message)) && /column|schema cache|not find/i.test(String(error.message))) {
      ({ data, error } = await client.from('mp_analisis_productos').select('resultado, actualizado_at').eq('id', 1).maybeSingle());
    }
    if (error) {
      if (/does not exist|schema cache/i.test(error.message)) {
        throw new BadRequestException('Falta aplicar la migración 20260904_mp_analisis_productos.sql en Supabase.');
      }
      throw new BadRequestException(error.message);
    }
    const fila: any = data || null;
    const inicio = fila?.inicio_at ? new Date(fila.inicio_at).getTime() : 0;
    const enFila = fila?.estado === 'corriendo' && Date.now() - inicio < LicitacionesService.ANALISIS_GLOBAL_COLGADO_MS;
    const colgada = fila?.estado === 'corriendo' && !enFila;
    // (2026-10-21) Corre en el worker: desde el web se sabe por la cola.
    let enCola = false;
    try {
      const porTipo = await this.cola.pendientesPorTipo();
      enCola = ((porTipo?.analisis_global?.pendientes || 0) + (porTipo?.analisis_global?.en_curso || 0)) > 0;
    } catch {
      /* sin cola (migración pendiente) */
    }
    return {
      corriendo: this.analisisGlobalCorriendo || enFila || enCola,
      estado: colgada ? 'error' : fila?.estado || null,
      error: colgada ? 'La corrida anterior se interrumpió (el servidor se reinició a mitad).' : fila?.error || null,
      inicio_at: fila?.inicio_at || null,
      puede_refrescar: LicitacionesService.exploradoresMp().includes((email || '').toLowerCase()),
      automatico: this.analisisGlobalAutomatico(),
      guardado: fila?.resultado ? { ...(fila.resultado as any), actualizado_at: fila.actualizado_at } : null,
    };
  }

  // Lo informa el cron (MpAnalisisGlobalCron) para que la pantalla diga a qué hora se actualiza solo.
  private analisisGlobalAutomatico: () => any = () => null;
  registrarAutomaticoAnalisisGlobal(fn: () => any) {
    this.analisisGlobalAutomatico = fn;
  }

  iniciarAnalisisProductosGlobal(email: string) {
    if (!LicitacionesService.exploradoresMp().includes((email || '').toLowerCase())) {
      throw new BadRequestException('El análisis global gasta cuota del ticket: solo los exploradores autorizados pueden refrescarlo.');
    }
    return this.iniciarAnalisisProductosGlobalSinGate('manual');
  }

  // Sin el gate de correos: lo usa el cron diario.
  /* (2026-10-21) Ya no corre dentro de este proceso: se encola y el robot lo
     ejecuta en el worker. La clave única de la cola (analisis_global/unica)
     evita dos corridas a la vez. Dos intentos como máximo: es una corrida de
     ~110 llamadas y no vale la pena repetirla seis veces. */
  async iniciarAnalisisProductosGlobalSinGate(motivo: string) {
    if (this.analisisGlobalCorriendo) {
      throw new BadRequestException('Ya hay un análisis global corriendo; espera a que termine.');
    }
    const r = await this.cola.encolar(
      [{ tipo: 'analisis_global', clave: 'unica', prioridad: 8, max_intentos: 2, payload: { motivo } }],
      { solicitadoPor: motivo },
    );
    if (!r.encolados) {
      throw new BadRequestException('Ya hay un análisis global en cola o corriendo; espera a que termine.');
    }
    return { iniciado: true, lote: r.lote };
  }

  /* Exploración automática del explorador, como trabajo de la cola. */
  async encolarExploracion(motivo: string) {
    const r = await this.cola.encolar(
      [{ tipo: 'exploracion', clave: 'unica', prioridad: 6, max_intentos: 3, payload: { motivo } }],
      { solicitadoPor: motivo },
    );
    return { ...r, en_cola: !r.encolados };
  }

  get analisisGlobalEnCurso(): boolean {
    return this.analisisGlobalCorriendo;
  }

  // Público desde 2026-10-21: lo ejecuta el robot (MpRobotService) como trabajo de la cola.
  async correrAnalisisProductosGlobal(motivo = 'manual') {
    this.analisisGlobalCorriendo = true;
    try {
      await this.guardarEstadoAnalisisGlobal({ estado: 'corriendo', inicio_at: new Date().toISOString(), error: null }).catch(() => undefined);
      const ticket = this.mpTicket();
      const client = this.supabase.getClient();
      const { data: kws } = await client.from('mp_keywords').select('texto').eq('activa', true);
      const palabras = (kws || []).map((k: any) => String(k.texto || '').trim()).filter(Boolean);
      if (!palabras.length) throw new Error('catálogo de palabras clave vacío');
      const norm = (s: any) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
      const defs = palabras
        .map((kw) => ({ kw, ws: norm(kw).split(/\s+/).filter(Boolean) }))
        .filter((d) => d.ws.length);
      const pausa = () => new Promise((r) => setTimeout(r, 700)); // la v1 castiga peticiones seguidas
      /* La v1 contesta 429 "peticiones simultáneas" aun con consultas de a una
         (medido el 2026-10-02: 37 de 77 llamadas). Antes cada 429 era un día o
         una ficha perdidos; ahora se reintenta con esperas crecientes. */
      let reintentos = 0;
      let perdidas = 0;
      const pedir = async (url: string) => {
        for (let intento = 0; ; intento++) {
          try {
            return await this.mpFetch(url);
          } catch (e: any) {
            if (e?.mpSimultaneas && intento < 4) {
              reintentos++;
              await new Promise((r) => setTimeout(r, 1500 * 2 ** intento));
              continue;
            }
            throw e;
          }
        }
      };

      // 1) Licitaciones adjudicadas de los últimos 30 días que calzan con el rubro.
      const DIAS = 30;
      const detectadas: Array<{ codigo: string; matched: string[] }> = [];
      const vistos = new Set<string>();
      let diasPerdidos = 0;
      for (let i = 1; i <= DIAS; i++) {
        const d = new Date();
        d.setDate(d.getDate() - i);
        const ddmmyyyy = `${String(d.getDate()).padStart(2, '0')}${String(d.getMonth() + 1).padStart(2, '0')}${d.getFullYear()}`;
        try {
          const { res, json } = await pedir(
            `https://api.mercadopublico.cl/servicios/v1/publico/licitaciones.json?fecha=${ddmmyyyy}&estado=adjudicada&ticket=${encodeURIComponent(ticket)}`,
          );
          const listado: any[] = res.ok && Array.isArray(json?.Listado) ? json.Listado : [];
          for (const l of listado) {
            const codigo = String(l?.CodigoExterno || '');
            if (!codigo || vistos.has(codigo)) continue;
            const texto = norm(l?.Nombre);
            const matched = defs.filter((df) => df.ws.every((w) => texto.includes(w))).map((df) => df.kw);
            if (!matched.length) continue;
            vistos.add(codigo);
            detectadas.push({ codigo, matched });
          }
        } catch { diasPerdidos++; /* día perdido: se sigue con el resto */ }
        await pausa();
      }

      // 2) Ficha de cada una (con tope) → ítems con adjudicación estructurada.
      const MAX_FICHAS = 80;
      const rutNuestro = String(process.env.MP_RUT_EMPRESA || '').replace(/[.\s]/g, '').toLowerCase();
      type Agg = {
        codigo: string; nombre: string; procesos: number; cantidad: number;
        montoTotal: number; precioSum: number; precioN: number;
        proveedores: Record<string, number>; nuestros: number; keywords: Set<string>;
      };
      const productos = new Map<string, Agg>();
      let fichasOk = 0;
      for (const c of detectadas.slice(0, MAX_FICHAS)) {
        try {
          const { res, json } = await pedir(
            `https://api.mercadopublico.cl/servicios/v1/publico/licitaciones.json?codigo=${encodeURIComponent(c.codigo)}&ticket=${encodeURIComponent(ticket)}`,
          );
          const l: any = res.ok ? json?.Listado?.[0] : null;
          if (!l) { perdidas++; continue; }
          fichasOk++;
          for (const it of l?.Items?.Listado || []) {
            const adj = it?.Adjudicacion || null;
            const nombreProd = String(it?.NombreProducto || it?.Categoria || '').trim();
            if (!nombreProd) continue;
            const key = `${it?.CodigoProducto || ''}|${norm(nombreProd)}`;
            const g: Agg = productos.get(key) || {
              codigo: String(it?.CodigoProducto || ''), nombre: nombreProd,
              procesos: 0, cantidad: 0, montoTotal: 0, precioSum: 0, precioN: 0,
              proveedores: {}, nuestros: 0, keywords: new Set<string>(),
            };
            g.procesos += 1;
            c.matched.forEach((k) => g.keywords.add(k));
            const cant = Number(adj?.CantidadAdjudicada ?? it?.Cantidad ?? 0) || 0;
            g.cantidad += cant;
            const precio = Number(adj?.MontoUnitario || 0);
            if (precio > 0) {
              g.precioSum += precio;
              g.precioN += 1;
              g.montoTotal += precio * cant;
            }
            const prov = String(adj?.NombreProveedor || '').trim();
            if (prov) g.proveedores[prov] = (g.proveedores[prov] || 0) + 1;
            const rut = String(adj?.RutProveedor || '').replace(/[.\s]/g, '').toLowerCase();
            if (rut && rutNuestro && rut === rutNuestro) g.nuestros += 1;
            productos.set(key, g);
          }
        } catch { perdidas++; /* ficha perdida: se sigue */ }
        await pausa();
      }

      const filas = [...productos.values()]
        .map((g) => ({
          codigo: g.codigo,
          nombre: g.nombre,
          procesos: g.procesos,
          cantidad: g.cantidad,
          precio_promedio: g.precioN ? Math.round(g.precioSum / g.precioN) : null,
          monto_total: Math.round(g.montoTotal),
          adjudicados_a_nosotros: g.nuestros,
          proveedor_top: Object.entries(g.proveedores).sort((a, b) => b[1] - a[1])[0]?.[0] || null,
          keywords: [...g.keywords].slice(0, 6),
        }))
        .sort((a, b) => b.monto_total - a.monto_total);

      const resultado = {
        dias: DIAS,
        licitaciones_detectadas: detectadas.length,
        fichas_analizadas: fichasOk,
        fichas_perdidas: perdidas,
        dias_perdidos: diasPerdidos,
        reintentos,
        motivo,
        keywords_usadas: palabras.length,
        filas: filas.slice(0, 400),
      };
      await this.guardarEstadoAnalisisGlobal({ resultado, actualizado_at: new Date().toISOString(), estado: 'ok', error: null });
      this.logger.log(
        `Análisis global de productos MP (${motivo}): ${detectadas.length} licitaciones del rubro, ${fichasOk} fichas (${perdidas} perdidas, ${diasPerdidos} días sin respuesta, ${reintentos} reintentos), ${filas.length} productos.`,
      );
    } catch (e: any) {
      // Queda dicho en la fila por qué no hay resultado nuevo (el anterior se conserva).
      await this.guardarEstadoAnalisisGlobal({ estado: 'error', error: String(e?.message || e).slice(0, 500) }).catch(() => undefined);
      throw e;
    } finally {
      this.analisisGlobalCorriendo = false;
    }
  }

  async crearKeywordMp(texto: string, email: string) {
    const limpio = String(texto || '').trim().slice(0, 120);
    if (!limpio) throw new BadRequestException('La palabra clave no puede ir vacía.');
    const { data, error } = await this.supabase.getClient()
      .from('mp_keywords')
      .insert([{ texto: limpio, creada_por: email || null }])
      .select()
      .single();
    if (error) {
      // El índice único es sobre lower(texto): avisar en vez de fallar feo.
      if (/duplicate|unique/i.test(error.message)) {
        throw new BadRequestException(`"${limpio}" ya está en el catálogo.`);
      }
      throw new BadRequestException(this.faltaMigracionMp(error));
    }
    return data;
  }

  async eliminarKeywordMp(id: number) {
    const { error } = await this.supabase.getClient().from('mp_keywords').delete().eq('id', id);
    if (error) throw new BadRequestException(this.faltaMigracionMp(error));
    return { eliminada: true };
  }

  async guardarBusquedaMp(nombre: string, keywords: string[], email: string) {
    const limpio = String(nombre || '').trim().slice(0, 80);
    if (!limpio) throw new BadRequestException('Ponle un nombre a la búsqueda.');
    const kws = (Array.isArray(keywords) ? keywords : [])
      .map((k) => String(k || '').trim())
      .filter(Boolean)
      .slice(0, 8); // mismo tope que la API
    if (!kws.length) throw new BadRequestException('Elige al menos una palabra clave.');
    // Upsert por nombre: volver a guardar con el mismo nombre la actualiza.
    const { data, error } = await this.supabase.getClient()
      .from('mp_busquedas')
      .upsert([{ nombre: limpio, keywords: kws, creada_por: email || null }], { onConflict: 'nombre' })
      .select()
      .single();
    if (error) throw new BadRequestException(this.faltaMigracionMp(error));
    return data;
  }

  async eliminarBusquedaMp(id: number) {
    const { error } = await this.supabase.getClient().from('mp_busquedas').delete().eq('id', id);
    if (error) throw new BadRequestException(this.faltaMigracionMp(error));
    return { eliminada: true };
  }
}
