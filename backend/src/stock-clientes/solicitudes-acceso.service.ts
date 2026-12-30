import { BadRequestException, HttpException, HttpStatus, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';
import { esRolAdmin } from '../auth/permisos';
import {
  ESTADOS_SOLICITUD,
  LINK_AVISO_SOLICITUD,
  MAX_POR_IP_DIA,
  MIGRACION_DEMO,
  MIGRACION_SOLICITUDES,
  TIPOS_AVISO_SOLICITUD,
  claseDe,
  correoNoCoincide,
  esRobot,
  leerSolicitud,
  limpiarRut,
  mensajeSolicitud,
  type ClaseSolicitud,
} from './solicitudes-acceso';

/* ── Solicitudes de acceso al portal del cliente (2026-12-22) ───────────────
   El formulario público deja la solicitud aquí y avisa en la campana de los
   administradores (que son quienes habilitan accesos). No se envía ningún
   correo: el de bienvenida sale cuando un administrador habilita el acceso.
   A quien pide nunca se le dice si el RUT ya es cliente o ya tiene acceso.
   (2026-12-29) También llegan aquí las de «Solicitar demo gratis» (clase «demo»). */
const TABLA = 'portal_solicitudes_acceso';
const faltaTabla = (error: any) => !!error && (['42P01', 'PGRST205'].includes(String(error.code || '')) || /portal_solicitudes_acceso.*(does not exist|schema cache)/i.test(String(error.message || '')));
/* La columna «clase» llegó después que la tabla (20261229_portal_solicitudes_demo). */
const faltaClase = (error: any) => !!error && ['42703', 'PGRST204'].includes(String(error.code || '')) && /clase/i.test(String(error.message || ''));
const RESPUESTA = { ok: true };

@Injectable()
export class SolicitudesAccesoService {
  private readonly log = new Logger('SolicitudesAccesoPortal');

  constructor(private readonly supabase: SupabaseService) {}

  private get db() {
    return this.supabase.getClient();
  }

  /** Público: lo que llega del formulario. */
  async crear(body: any, ip: string | null, userAgent: string | null) {
    if (esRobot(body)) return RESPUESTA; // se descarta sin decirle nada al robot
    const clase = claseDe(body?.clase);
    let s: ReturnType<typeof leerSolicitud>;
    try {
      s = leerSolicitud(body);
    } catch (e: any) {
      throw new BadRequestException(e.message);
    }

    if (ip) {
      const desde = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
      const { data } = await this.db.from(TABLA).select('id').eq('ip_address', ip).gte('created_at', desde).limit(MAX_POR_IP_DIA);
      if ((data || []).length >= MAX_POR_IP_DIA) {
        throw new HttpException('Ya recibimos varias solicitudes desde su conexión. Inténtelo mañana o escríbanos por correo.', HttpStatus.TOO_MANY_REQUESTS);
      }
    }

    // La misma persona que vuelve a enviar corrige su solicitud pendiente: no se duplica ni se avisa de nuevo.
    // Pedir una demo y pedir acceso son cosas distintas: cada una queda en su propia fila.
    const previa = await this.db.from(TABLA).select('*').eq('rut', s.rut).eq('contacto_email', s.contacto_email).eq('estado', 'pendiente').order('id', { ascending: false }).limit(10);
    if (previa.error) throw this.errorDe(previa.error);
    const ahora = new Date().toISOString();
    const origen = { ip_address: ip, user_agent: userAgent ? userAgent.slice(0, 400) : null };
    const id = ((previa.data || []) as any[]).find((p) => claseDe(p.clase) === clase)?.id;
    if (id) {
      const { error } = await this.db.from(TABLA).update({ ...s, ...origen, updated_at: ahora }).eq('id', id);
      if (error) throw this.errorDe(error);
      return RESPUESTA;
    }
    const { data: nueva, error } = await this.db.from(TABLA).insert({ ...s, ...origen, ...(clase === 'demo' ? { clase } : {}) }).select('id').single();
    if (error) throw this.errorDe(error);
    await this.avisar(Number(nueva.id), s, clase).catch((e) => this.log.warn(`Solicitud ${nueva.id}: no se pudo avisar en la campana (${e?.message || e}).`));
    return RESPUESTA;
  }

  private errorDe(error: any) {
    if (faltaTabla(error) || faltaClase(error)) {
      this.log.error(faltaClase(error) ? MIGRACION_DEMO : MIGRACION_SOLICITUDES);
      return new HttpException('El formulario todavía no está disponible. Escríbanos por correo y le ayudamos.', HttpStatus.SERVICE_UNAVAILABLE);
    }
    this.log.error(`Solicitudes de acceso: ${error?.message || error}`);
    return new BadRequestException('No pudimos registrar su solicitud. Inténtelo de nuevo en unos minutos.');
  }

  private async avisar(id: number, s: ReturnType<typeof leerSolicitud>, clase: ClaseSolicitud) {
    const [{ data: perfiles }, clientes] = await Promise.all([this.db.from('profiles').select('email, rol'), this.clientesPorRut([s.rut])]);
    const admins = [
      ...new Set(
        ((perfiles || []) as any[])
          .filter((p) => esRolAdmin(String(p?.rol || '').trim().toLowerCase()))
          .map((p) => String(p?.email || '').trim().toLowerCase())
          .filter((e) => /^[^@\s]+@[^@\s]+$/.test(e)),
      ),
    ];
    if (!admins.length) return;
    const { error } = await this.db.from('notificaciones').insert(
      admins.map((user_email) => ({
        user_email,
        tipo: TIPOS_AVISO_SOLICITUD[clase],
        mensaje: mensajeSolicitud(s, clientes.has(s.rut), clase),
        link: LINK_AVISO_SOLICITUD,
        metadata: { solicitud_id: id, rut: s.rut },
      })),
    );
    if (error) throw new Error(error.message);
  }

  /* El maestro guarda el RUT escrito de varias formas: se comparan normalizados. */
  private async clientesPorRut(ruts: string[]) {
    const buscados = new Set(ruts);
    const mapa = new Map<string, any>();
    if (!buscados.size) return mapa;
    const { data, error } = await this.db.from('clientes').select('id, rut, nombre, email, telefono').range(0, 20000);
    if (error) throw new BadRequestException(error.message);
    for (const c of (data || []) as any[]) {
      const r = limpiarRut(c?.rut);
      if (buscados.has(r) && !mapa.has(r)) mapa.set(r, { ...c, rut: r });
    }
    return mapa;
  }

  /** Bandeja: las pendientes primero y, de cada una, si el RUT ya es cliente y cómo está su acceso. */
  async listar() {
    const { data, error } = await this.db.from(TABLA).select('*').order('created_at', { ascending: false }).limit(500);
    if (faltaTabla(error)) return { listo: false, mensaje: MIGRACION_SOLICITUDES, solicitudes: [] };
    if (error) throw new BadRequestException(error.message);
    const filas = (data || []) as any[];
    const ruts = [...new Set(filas.map((f) => f.rut as string))];
    const clientes = await this.clientesPorRut(ruts);
    const accesos = new Map<string, string>();
    for (let i = 0; i < ruts.length; i += 200) {
      const { data: cuentas } = await this.db.from('stock_clientes_portal').select('rut, acceso_habilitado, acceso_expira').in('rut', ruts.slice(i, i + 200));
      for (const c of (cuentas || []) as any[]) {
        const vencido = c.acceso_expira && new Date(c.acceso_expira).getTime() < Date.now();
        accesos.set(c.rut, !c.acceso_habilitado ? 'deshabilitado' : vencido ? 'expirado' : 'habilitado');
      }
    }
    const solicitudes = filas
      .map(({ ip_address: _ip, user_agent: _ua, ...f }) => {
        const cliente = clientes.get(f.rut) || null;
        return { ...f, clase: claseDe(f.clase), cliente, acceso: accesos.get(f.rut) || null, correo_distinto: !!cliente && correoNoCoincide(f.contacto_email, cliente.email) };
      })
      .sort((a, b) => Number(b.estado === 'pendiente') - Number(a.estado === 'pendiente'));
    return { listo: true, solicitudes };
  }

  /** Aprobar, rechazar o volver a dejar pendiente. No toca el acceso: eso se hace en «Habilitar acceso». */
  async resolver(id: number, body: { estado?: string; nota?: string }, usuario: string | null) {
    const estado = String(body?.estado || '');
    if (!(ESTADOS_SOLICITUD as readonly string[]).includes(estado)) throw new BadRequestException('Indica si la solicitud se aprueba o se rechaza.');
    const pendiente = estado === 'pendiente';
    const cambio: Record<string, any> = {
      estado,
      resuelta_por: pendiente ? null : usuario,
      resuelta_at: pendiente ? null : new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    if (body?.nota !== undefined) cambio.nota_interna = String(body.nota || '').trim().slice(0, 1000) || null;
    const { data, error } = await this.db.from(TABLA).update(cambio).eq('id', id).select('id');
    if (error) throw new BadRequestException(faltaTabla(error) ? MIGRACION_SOLICITUDES : error.message);
    if (!data?.length) throw new NotFoundException('Esa solicitud ya no existe.');
    return { ok: true };
  }

  /** Tras habilitar el acceso desde una solicitud: queda aprobada (si es de ese mismo RUT). */
  async aprobarPorAcceso(id: any, rut: string, usuario: string | null) {
    const n = Number(id);
    if (!Number.isInteger(n) || n <= 0) return;
    const ahora = new Date().toISOString();
    const { error } = await this.db.from(TABLA).update({ estado: 'aprobada', resuelta_por: usuario, resuelta_at: ahora, updated_at: ahora }).eq('id', n).eq('rut', limpiarRut(rut));
    if (error) this.log.warn(`Solicitud ${n}: el acceso quedó habilitado, pero no se pudo marcar como aprobada (${error.message}).`);
  }
}
