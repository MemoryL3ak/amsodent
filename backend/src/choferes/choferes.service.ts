import {
  Injectable,
  BadRequestException,
  UnauthorizedException,
  NotFoundException,
  Logger,
} from '@nestjs/common';
import * as crypto from 'crypto';
import { SupabaseService } from '../supabase/supabase.service';
import { MailingsService } from '../mailings/mailings.service';
import { plantillaBienvenidaChofer } from '../correos/correos.templates';
import { direccionesDe } from '../proveedores/proveedor-direcciones';
import { BsaleService } from '../bsale/bsale.service';
import { agruparPedidosCompra, numerosDePedido, PedidoCompra, textoPedidos } from './pedidos-compra';
import { firmarEnlaceParada, leerEnlaceParada } from './enlace-parada';

const TOKEN_TTL_SECONDS = 12 * 60 * 60; // 12h
const RE_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const ESTADOS = ['Asignado', 'En ruta', 'Entregado', 'No entregado', 'Cancelado'];
const ESTADOS_ACTIVOS = ['Asignado', 'En ruta'];
// Estados que el propio chofer puede fijar desde su portal.
const ESTADOS_CHOFER = ['En ruta', 'Entregado', 'No entregado'];
// Un chofer se considera "online" si reportó presencia hace < 100s.
const ONLINE_WINDOW_SECONDS = 100;

export type ChoferTokenPayload = {
  chofer_id: string;
  rut: string;
  nombre: string;
  exp: number;
};

function base64urlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function base64urlDecodeToString(s: string): string {
  return Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString();
}

// Normaliza un RUT chileno: minúsculas, sólo dígitos + 'k'.
function normalizarRut(input: string): string {
  return String(input || '')
    .toLowerCase()
    .replace(/[^0-9k]/g, '');
}

// Validación de RUT chileno (formato + dígito verificador).
function esRutValido(rutNorm: string): boolean {
  if (!rutNorm || rutNorm.length < 2) return false;
  const cuerpo = rutNorm.slice(0, -1);
  const dv = rutNorm.slice(-1);
  if (!/^\d+$/.test(cuerpo)) return false;
  let suma = 0;
  let multiplo = 2;
  for (let i = cuerpo.length - 1; i >= 0; i--) {
    suma += Number(cuerpo[i]) * multiplo;
    multiplo = multiplo === 7 ? 2 : multiplo + 1;
  }
  const resto = 11 - (suma % 11);
  const dvCalc = resto === 11 ? '0' : resto === 10 ? 'k' : String(resto);
  return dv === dvCalc;
}

// Formatea el RUT normalizado: 12.345.678-9
function formatearRut(rutNorm: string): string {
  if (!rutNorm) return '';
  const cuerpo = rutNorm.slice(0, -1);
  const dv = rutNorm.slice(-1).toUpperCase();
  const conPuntos = cuerpo.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${conPuntos}-${dv}`;
}

// Contraseñas con scrypt (sin dependencias nativas). Formato scrypt$salt$hash.
function hashPassword(plain: string): string {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(plain), salt, 64);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

function verifyPassword(plain: string, stored?: string | null): boolean {
  if (!stored) return false;
  const parts = String(stored).split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  try {
    const salt = Buffer.from(parts[1], 'hex');
    const expected = Buffer.from(parts[2], 'hex');
    const got = crypto.scryptSync(String(plain), salt, expected.length);
    return expected.length === got.length && crypto.timingSafeEqual(expected, got);
  } catch {
    return false;
  }
}

function calcularExpira(vigencia: string): {
  vigencia: '1m' | '3m' | 'indefinido';
  expira: string | null;
} {
  const v = String(vigencia || '').trim();
  if (v === 'indefinido') return { vigencia: 'indefinido', expira: null };
  if (v === '1m' || v === '3m') {
    const d = new Date();
    d.setMonth(d.getMonth() + (v === '1m' ? 1 : 3));
    return { vigencia: v, expira: d.toISOString() };
  }
  throw new BadRequestException('Vigencia inválida. Use 1m, 3m o indefinido.');
}

function vigenciaTexto(vigencia?: string | null): string {
  if (vigencia === '1m') return '1 mes';
  if (vigencia === '3m') return '3 meses';
  return 'Acceso indefinido';
}

function esInterno(empresa: any): boolean {
  return String(empresa || '').trim().toLowerCase() === 'despacho interno';
}

/* (2026-12-08) Retiros, rutas y limpieza del listado (migración
   20261208_viajes_retiros_rutas.sql). Sin la migración, lo de siempre sigue
   andando: estas funciones detectan la columna/tabla faltante. */
export const MIGRACION_RUTAS =
  'Falta aplicar la migración 20261208_viajes_retiros_rutas.sql en Supabase: sin ella no hay retiros, rutas ni «quitar del listado».';
const TIPOS_VIAJE = ['despacho', 'retiro'] as const;
function faltaEsquema(error: any): boolean {
  return /(42703|42P01|PGRST204|PGRST205|schema cache|does not exist|could not find)/i.test(`${error?.code} ${error?.message}`);
}
function fechaIso(v: any): string | null {
  const s = String(v ?? '').trim().slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
}

/* (2026-12-10) Proveedor en viaje libre y retiro, «Post Venta» y más de un
   despacho por guía (puntos 10 y 14 del lote). Migración
   20261210_despachos_proveedores_postventa.sql: sin ella todo lo anterior
   sigue igual y lo nuevo avisa qué falta. */
export const MIGRACION_DESPACHOS_1210 =
  'Falta aplicar la migración 20261210_despachos_proveedores_postventa.sql en Supabase: sin ella no hay proveedor en el viaje, «Post Venta» ni más de un despacho por guía.';
const COLS_1210 = ['proveedor_id', 'proveedor_nombre', 'post_venta', 'postventa_solicitud_id', 'despacho_adicional_id'];
function sinCols1210(fila: Record<string, any>) {
  const out = { ...fila };
  for (const c of COLS_1210) delete out[c];
  return out;
}
const textoCorto = (v: any, max: number) => String(v ?? '').trim().slice(0, max);

/* (2026-12-17) Pedido de Ariel: «cuando se genera un nuevo retiro, se debe
   permitir asignar a uno de los pedidos que se crea en consolidado de compra».
   El pedido de compra es el cierre numerado («Pedido Gestionado», Pedido N° X)
   del Consolidado de Gestión de compras.
   (2026-12-18) «en los retiros debe permitir asignar más de 1 pedido»: el
   retiro guarda la lista de números en viajes.pedido_compra_numeros (migración
   20261218_viajes_pedido_compra.sql); todos del proveedor del retiro.
   Sin la migración el retiro se crea como siempre; elegir un pedido avisa. */
export const MIGRACION_PEDIDO_COMPRA =
  'Falta aplicar la migración 20261218_viajes_pedido_compra.sql en Supabase: sin ella un retiro no se puede asignar a pedidos de compra.';
const SIN_NUMERACION_PEDIDOS =
  'Gestión de compras todavía no numera sus pedidos: falta aplicar la migración 20261217_gestion_compras_numero_pedido.sql en Supabase.';
const pedidoYaNoExiste = (numero: number) =>
  `El pedido de compra N° ${numero} ya no existe (pudo deshacerse en Gestión de compras): recarga y elige otro.`;
const sinColumnaPedido = (error: any) => faltaEsquema(error) && /pedido_compra_numero/i.test(String(error?.message || ''));

// ── Fotos del despacho (bucket privado, URLs firmadas) ──────────────────
const BUCKET_VIAJES = 'viajes';
const MAX_FOTO_BYTES = 20 * 1024 * 1024; // 20MB
const FOTO_URL_TTL = 3600; // 1h

function nombreSeguro(nombre: string): string {
  return String(nombre || 'foto')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .slice(0, 120);
}

@Injectable()
export class ChoferesService {
  private readonly logger = new Logger(ChoferesService.name);

  constructor(
    private supabase: SupabaseService,
    private mailings: MailingsService,
    private bsale: BsaleService,
  ) {}

  private get client() {
    return this.supabase.getClient();
  }

  private get secret(): string {
    // Contención auditoría 2026-09-04: sin literal 'dev-secret' forjable.
    const s =
      process.env.PORTAL_CHOFER_JWT_SECRET ||
      process.env.PORTAL_JWT_SECRET ||
      process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!s) throw new BadRequestException('El portal no está configurado (falta PORTAL_CHOFER_JWT_SECRET).');
    return s;
  }

  // ── Token del portal del chofer ───────────────────────────────────────
  private signToken(payload: Omit<ChoferTokenPayload, 'exp'>): string {
    const exp = Math.floor(Date.now() / 1000) + TOKEN_TTL_SECONDS;
    const full = { ...payload, exp };
    const header = { alg: 'HS256', typ: 'JWT' };
    const headerEnc = base64urlEncode(JSON.stringify(header));
    const payloadEnc = base64urlEncode(JSON.stringify(full));
    const signature = crypto
      .createHmac('sha256', this.secret)
      .update(`${headerEnc}.${payloadEnc}`)
      .digest();
    return `${headerEnc}.${payloadEnc}.${base64urlEncode(signature)}`;
  }

  verifyToken(token: string): ChoferTokenPayload | null {
    if (!token || typeof token !== 'string') return null;
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [headerEnc, payloadEnc, sigEnc] = parts;
    const expected = crypto
      .createHmac('sha256', this.secret)
      .update(`${headerEnc}.${payloadEnc}`)
      .digest();
    const got = Buffer.from(sigEnc.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
    if (expected.length !== got.length || !crypto.timingSafeEqual(expected, got)) {
      return null;
    }
    try {
      const payload = JSON.parse(base64urlDecodeToString(payloadEnc));
      if (payload.exp && payload.exp < Math.floor(Date.now() / 1000)) return null;
      return payload;
    } catch {
      return null;
    }
  }

  // ── Admin: CRUD de choferes ───────────────────────────────────────────
  async listarChoferes() {
    const { data, error } = await this.client
      .from('choferes')
      .select(
        'id, rut, nombre, telefono, email, patente, activo, acceso_habilitado, acceso_vigencia, acceso_expira, password_temporal, ultimo_acceso, created_at',
      )
      .order('nombre', { ascending: true });
    if (error) throw new BadRequestException(error.message);
    return (data || []).map((c: any) => ({
      ...c,
      rut_formateado: formatearRut(normalizarRut(c.rut)),
      acceso_vigente:
        !!c.acceso_habilitado &&
        (!c.acceso_expira || new Date(c.acceso_expira).getTime() >= Date.now()),
    }));
  }

  async crearChofer(body: {
    nombre?: string;
    rut?: string;
    telefono?: string;
    email?: string;
    patente?: string;
  }) {
    const nombre = String(body?.nombre || '').trim();
    const rutN = normalizarRut(body?.rut || '');
    if (!nombre) throw new BadRequestException('El nombre del chofer es obligatorio.');
    if (!rutN || !esRutValido(rutN)) {
      throw new BadRequestException('El RUT ingresado no es válido.');
    }
    const email = String(body?.email || '').trim().toLowerCase() || null;
    if (email && !RE_EMAIL.test(email)) {
      throw new BadRequestException('El correo del chofer no es válido.');
    }
    const { data, error } = await this.client
      .from('choferes')
      .insert({
        rut: rutN,
        nombre,
        telefono: String(body?.telefono || '').trim() || null,
        email,
        patente: String(body?.patente || '').trim().toUpperCase() || null,
      })
      .select()
      .single();
    if (error) {
      if ((error as any).code === '23505') {
        throw new BadRequestException('Ya existe un chofer con ese RUT.');
      }
      throw new BadRequestException(error.message);
    }
    return { ...data, rut_formateado: formatearRut(rutN) };
  }

  async actualizarChofer(id: string, body: any) {
    const patch: any = { updated_at: new Date().toISOString() };
    if (body?.nombre !== undefined) patch.nombre = String(body.nombre || '').trim();
    if (body?.telefono !== undefined) patch.telefono = String(body.telefono || '').trim() || null;
    if (body?.email !== undefined) {
      const email = String(body.email || '').trim().toLowerCase() || null;
      if (email && !RE_EMAIL.test(email)) {
        throw new BadRequestException('El correo del chofer no es válido.');
      }
      patch.email = email;
    }
    if (body?.patente !== undefined) patch.patente = String(body.patente || '').trim().toUpperCase() || null;
    if (body?.activo !== undefined) patch.activo = !!body.activo;
    const { data, error } = await this.client
      .from('choferes')
      .update(patch)
      .eq('id', id)
      .select()
      .single();
    if (error) throw new BadRequestException(error.message);
    return data;
  }

  async desactivarChofer(id: string) {
    const ahora = new Date().toISOString();
    const { error } = await this.client
      .from('choferes')
      .update({ activo: false, acceso_habilitado: false, updated_at: ahora })
      .eq('id', id);
    if (error) throw new BadRequestException(error.message);
    return { ok: true };
  }

  private async buscarChofer(opts: { id?: string; rut?: string }) {
    let q = this.client.from('choferes').select('*');
    if (opts.id) q = q.eq('id', opts.id);
    else if (opts.rut) q = q.eq('rut', normalizarRut(opts.rut));
    else throw new BadRequestException('Falta el identificador del chofer.');
    const { data, error } = await q.maybeSingle();
    if (error) throw new BadRequestException(error.message);
    return data as any;
  }

  // ── Admin: habilitación de acceso al portal ───────────────────────────
  async habilitarAcceso(opts: {
    chofer_id?: string;
    rut?: string;
    password: string;
    vigencia: string;
    adminEmail?: string | null;
  }) {
    const password = String(opts.password || '');
    if (password.length < 6) {
      throw new BadRequestException('La contraseña debe tener al menos 6 caracteres.');
    }
    const chofer = await this.buscarChofer({ id: opts.chofer_id, rut: opts.rut });
    if (!chofer) {
      throw new BadRequestException('El chofer no existe. Créalo antes de habilitar el acceso.');
    }
    const { vigencia, expira } = calcularExpira(opts.vigencia);
    const ahora = new Date().toISOString();
    const { error } = await this.client
      .from('choferes')
      .update({
        acceso_habilitado: true,
        password_hash: hashPassword(password),
        password_temporal: true,
        password_actualizada_en: ahora,
        acceso_vigencia: vigencia,
        acceso_expira: expira,
        acceso_habilitado_en: ahora,
        acceso_habilitado_por: opts.adminEmail || null,
        updated_at: ahora,
      })
      .eq('id', chofer.id);
    if (error) throw new BadRequestException(error.message);

    const correo = await this.enviarCorreoBienvenida({
      rut: chofer.rut,
      nombre: chofer.nombre,
      email: chofer.email,
      passwordTemporal: password,
      vigencia,
      expira,
    });
    return {
      ok: true,
      correo_enviado: correo.enviado,
      correo_destino: correo.para,
    };
  }

  async deshabilitarAcceso(opts: { chofer_id?: string; rut?: string }) {
    const chofer = await this.buscarChofer(opts);
    if (!chofer) throw new BadRequestException('Chofer no encontrado.');
    const { error } = await this.client
      .from('choferes')
      .update({ acceso_habilitado: false, updated_at: new Date().toISOString() })
      .eq('id', chofer.id);
    if (error) throw new BadRequestException(error.message);
    return { ok: true };
  }

  async regenerarClave(opts: {
    chofer_id?: string;
    rut?: string;
    password: string;
    adminEmail?: string | null;
    reenviar_correo?: boolean;
    recuperacion_id?: number;
  }) {
    const password = String(opts.password || '');
    if (password.length < 6) {
      throw new BadRequestException('La contraseña debe tener al menos 6 caracteres.');
    }
    const chofer = await this.buscarChofer({ id: opts.chofer_id, rut: opts.rut });
    if (!chofer) {
      throw new BadRequestException('Chofer no encontrado. Habilita el acceso primero.');
    }
    const ahora = new Date().toISOString();
    const { error } = await this.client
      .from('choferes')
      .update({
        acceso_habilitado: true,
        password_hash: hashPassword(password),
        password_temporal: true,
        password_actualizada_en: ahora,
        updated_at: ahora,
      })
      .eq('id', chofer.id);
    if (error) throw new BadRequestException(error.message);

    let correo = { enviado: false, para: null as string | null };
    if (opts.reenviar_correo !== false) {
      correo = await this.enviarCorreoBienvenida({
        rut: chofer.rut,
        nombre: chofer.nombre,
        email: chofer.email,
        passwordTemporal: password,
        vigencia: chofer.acceso_vigencia || 'indefinido',
        expira: chofer.acceso_expira || null,
      });
    }
    if (opts.recuperacion_id) {
      await this.client
        .from('chofer_recuperacion_solicitudes')
        .update({ estado: 'resuelta', resuelta_at: ahora, resuelta_por: opts.adminEmail || null })
        .eq('id', opts.recuperacion_id);
    }
    return { ok: true, correo_enviado: correo.enviado, correo_destino: correo.para };
  }

  async listarRecuperaciones(estado?: string) {
    let q = this.client
      .from('chofer_recuperacion_solicitudes')
      .select('*')
      .order('created_at', { ascending: false });
    if (estado === 'pendiente' || estado === 'resuelta') q = q.eq('estado', estado);
    const { data, error } = await q;
    if (error) throw new BadRequestException(error.message);
    return (data || []).map((r: any) => ({
      ...r,
      rut_formateado: formatearRut(normalizarRut(r.rut)),
    }));
  }

  async resolverRecuperacion(id: number, adminEmail?: string | null) {
    const { error } = await this.client
      .from('chofer_recuperacion_solicitudes')
      .update({ estado: 'resuelta', resuelta_at: new Date().toISOString(), resuelta_por: adminEmail || null })
      .eq('id', id);
    if (error) throw new BadRequestException(error.message);
    return { ok: true };
  }

  private async enviarCorreoBienvenida(opts: {
    rut: string;
    nombre?: string | null;
    email?: string | null;
    passwordTemporal: string;
    vigencia: string;
    expira: string | null;
  }): Promise<{ enviado: boolean; para: string | null }> {
    const para = String(opts.email || '').trim().toLowerCase();
    if (!RE_EMAIL.test(para)) {
      this.logger.warn(`Bienvenida chofer: ${opts.rut} sin correo válido; no se envió.`);
      return { enviado: false, para: null };
    }
    const base = String(
      process.env.APP_PUBLIC_URL ||
        process.env.PUBLIC_APP_URL ||
        process.env.FRONTEND_URL ||
        'http://localhost:5173',
    ).replace(/\/+$/, '');
    const urlPortal = `${base}/portal-chofer`;
    const expiraTexto = opts.expira
      ? new Date(opts.expira).toLocaleDateString('es-CL', { day: 'numeric', month: 'long', year: 'numeric' })
      : '';
    const { asunto, html } = plantillaBienvenidaChofer({
      nombre: String(opts.nombre || '').trim() || formatearRut(opts.rut),
      rutFmt: formatearRut(opts.rut),
      passwordTemporal: opts.passwordTemporal,
      vigenciaTexto: vigenciaTexto(opts.vigencia),
      expiraTexto,
      urlPortal,
    });
    try {
      await this.mailings.enviarUno({ para, asunto, cuerpoHtml: html });
      return { enviado: true, para };
    } catch (e: any) {
      this.logger.warn(`Bienvenida chofer falló para ${para}: ${e?.message || e}`);
      return { enviado: false, para };
    }
  }

  // ── Admin: guías internas disponibles para asignar ────────────────────
  async listarGuiasInternasDisponibles() {
    const { data: docs, error } = await this.client
      .from('licitacion_documentos')
      .select('id, licitacion_id, numero, fecha_oc, empresa_despacho, n_seguimiento, created_at')
      .eq('tipo', 'guia_despacho')
      .order('created_at', { ascending: false })
      .limit(800);
    if (error) throw new BadRequestException(error.message);
    const descartadas = await this.idsDescartados();
    const internas = (docs || []).filter((d: any) => esInterno(d.empresa_despacho) && !descartadas.has(Number(d.id)));
    if (internas.length === 0) return [];

    const docIds = internas.map((d: any) => d.id);
    // (2026-12-10) Punto 14: «Permitir agregar más de un despacho a una misma
    // guía». Antes se excluían las guías con un viaje activo; ahora salen
    // todas y se indica cuántos despachos en curso tienen.
    const { data: viajesActivos } = await this.client
      .from('viajes')
      .select('licitacion_documento_id, estado')
      .in('licitacion_documento_id', docIds)
      .in('estado', ESTADOS_ACTIVOS);
    const enCurso = new Map<number, number>();
    for (const v of (viajesActivos || []) as any[]) {
      const k = Number(v.licitacion_documento_id);
      enCurso.set(k, (enCurso.get(k) || 0) + 1);
    }

    const licIds = [...new Set(internas.map((d: any) => d.licitacion_id).filter(Boolean))];
    const { data: lics } = licIds.length
      ? await this.client
          .from('licitaciones')
          .select('id, id_licitacion, nombre, nombre_entidad, comuna')
          .in('id', licIds)
      : { data: [] as any[] };
    const licMap = new Map((lics || []).map((l: any) => [l.id, l]));

    return internas
      .map((d: any) => {
        const lic: any = licMap.get(d.licitacion_id) || {};
        return {
          documento_id: d.id,
          numero_amso: d.n_seguimiento || null,
          numero_guia: d.numero || null,
          fecha_guia: d.fecha_oc || null,
          licitacion_id: d.licitacion_id || null,
          id_licitacion: lic.id_licitacion || null,
          cliente_nombre: lic.nombre_entidad || lic.nombre || null,
          comuna: lic.comuna || null,
          despachos_en_curso: enCurso.get(Number(d.id)) || 0,
        };
      })
      // Primero las que aún no tienen despacho en curso (lo de siempre).
      .sort((a: any, b: any) => Number(a.despachos_en_curso > 0) - Number(b.despachos_en_curso > 0));
  }

  // Despachos "Por despachar": guías de despacho interno que aún NO tienen
  // ningún viaje asignado (nunca se les asignó chofer). Caen aquí automáticamente
  // al crearse la guía interna en la cotización. Al asignarles un chofer pasan a
  // ser un viaje y dejan esta lista.
  async listarDespachosPendientes() {
    const { data: docs, error } = await this.client
      .from('licitacion_documentos')
      .select('id, licitacion_id, numero, fecha_oc, empresa_despacho, n_seguimiento, created_at')
      .eq('tipo', 'guia_despacho')
      .order('created_at', { ascending: false })
      .limit(800);
    if (error) throw new BadRequestException(error.message);
    const descartadas = await this.idsDescartados();
    const internas = (docs || []).filter((d: any) => esInterno(d.empresa_despacho) && !descartadas.has(Number(d.id)));
    // (2026-12-10) Más los despachos adicionales sin chofer (p. ej. pedidos desde Postventa).
    const adicionales = await this.adicionalesPendientes();
    if (internas.length === 0) return adicionales;

    const docIds = internas.map((d: any) => d.id);
    // Excluir las que ya tienen CUALQUIER viaje (de cualquier estado): una vez
    // asignado un chofer, el despacho vive como viaje. La reasignación tras
    // cancelar se hace desde "Asignar viaje".
    const { data: conViaje } = await this.client
      .from('viajes')
      .select('licitacion_documento_id')
      .in('licitacion_documento_id', docIds);
    const yaAsignadas = new Set(
      (conViaje || []).map((v: any) => v.licitacion_documento_id),
    );

    const licIds = [...new Set(internas.map((d: any) => d.licitacion_id).filter(Boolean))];
    const { data: lics } = licIds.length
      ? await this.client
          .from('licitaciones')
          .select('id, id_licitacion, nombre, nombre_entidad, comuna')
          .in('id', licIds)
      : { data: [] as any[] };
    const licMap = new Map((lics || []).map((l: any) => [l.id, l]));

    const guias = internas
      .filter((d: any) => !yaAsignadas.has(d.id))
      .map((d: any) => {
        const lic: any = licMap.get(d.licitacion_id) || {};
        return {
          documento_id: d.id,
          numero_amso: d.n_seguimiento || null,
          numero_guia: d.numero || null,
          fecha_guia: d.fecha_oc || null,
          licitacion_id: d.licitacion_id || null,
          id_licitacion: lic.id_licitacion || null,
          cliente_nombre: lic.nombre_entidad || lic.nombre || null,
          comuna: lic.comuna || null,
          estado: 'Por despachar',
        };
      });
    return [...adicionales, ...guias];
  }

  /* ── Despachos adicionales de una guía (2026-12-10) ─────────────────────
     Pedido de Ariel (punto 14): «Permitir agregar más de un despacho a una
     misma guía de despacho. Permitir agregar nota y agregar check "Post
     Venta". Adicionalmente este nuevo despacho se puede agregar mediante
     ticket post venta». Los que pide Postventa llegan sin chofer y esperan
     en «Por despachar» (tabla despachos_adicionales); al asignarles chofer
     pasan a ser un viaje. Sin la migración: ninguno. */
  private async adicionalesPendientes(): Promise<any[]> {
    const { data, error } = await this.client
      .from('despachos_adicionales')
      .select('*')
      .is('viaje_id', null)
      .is('descartado_at', null)
      .order('created_at', { ascending: false })
      .limit(300);
    if (error || !data?.length) return [];
    // (2026-12-10) Solo los internos esperan chofer; los de Starken, Blue Express… no (NULL = interno).
    const internos = data.filter((a: any) => !a.empresa_despacho || esInterno(a.empresa_despacho));
    if (!internos.length) return [];
    const docIds = [...new Set(internos.map((a: any) => Number(a.documento_id)))];
    const { data: docs } = await this.client
      .from('licitacion_documentos')
      .select('id, licitacion_id, numero, fecha_oc, n_seguimiento')
      .in('id', docIds);
    const docMap = new Map((docs || []).map((d: any) => [Number(d.id), d]));
    const licIds = [...new Set((docs || []).map((d: any) => d.licitacion_id).filter(Boolean))];
    const { data: lics } = licIds.length
      ? await this.client.from('licitaciones').select('id, id_licitacion, nombre, nombre_entidad, comuna').in('id', licIds)
      : { data: [] as any[] };
    const licMap = new Map((lics || []).map((l: any) => [l.id, l]));
    return internos.map((a: any) => {
      const d: any = docMap.get(Number(a.documento_id)) || {};
      const lic: any = licMap.get(d.licitacion_id) || {};
      return {
        adicional_id: Number(a.id),
        documento_id: Number(a.documento_id),
        numero_amso: d.n_seguimiento || null,
        numero_guia: d.numero || null,
        fecha_guia: a.created_at || d.fecha_oc || null,
        licitacion_id: d.licitacion_id || null,
        id_licitacion: lic.id_licitacion || null,
        cliente_nombre: lic.nombre_entidad || lic.nombre || null,
        comuna: lic.comuna || null,
        estado: 'Por despachar',
        post_venta: a.post_venta === true,
        nota: a.nota || null,
        postventa_solicitud_id: a.postventa_solicitud_id != null ? Number(a.postventa_solicitud_id) : null,
        creado_por: a.creado_por || null,
      };
    });
  }

  /* Proveedores con sus direcciones, para elegir en un viaje libre o un
     retiro (punto 10). Solo lo necesario para el selector. */
  async proveedoresParaViajes() {
    const { data, error } = await this.client
      .from('proveedores')
      .select('*')
      .order('razon_social', { ascending: true })
      .range(0, 1999);
    if (error) throw new BadRequestException(error.message);
    return (data || []).map((p: any) => ({
      id: Number(p.id),
      razon_social: p.razon_social || '',
      rut: p.rut || null,
      contacto: p.contacto || null,
      telefono: p.telefono || null,
      direcciones: direccionesDe(p),
    }));
  }

  /* ── Pedidos de compra para los retiros (2026-12-17) ────────────────────
     Los cierres numerados del Consolidado de Gestión de compras. Con `numeros`
     trae solo esos; sin él, los más recientes. `listo: false` = todavía no
     existe el registro numerado (migraciones de Gestión de compras). */
  private async pedidosCompra(numeros?: number[]): Promise<{ listo: boolean; pedidos: Map<number, PedidoCompra> }> {
    if (numeros && !numeros.length) return { listo: true, pedidos: new Map() };
    const TOPE = 3000;
    // Los filtros van antes del orden y el rango (después ya no se pueden encadenar).
    const leer = (columnas: string) => {
      let q = this.client
        .from('gestion_compras_pedidos_gestionados')
        .select(columnas)
        .eq('estado', 'gestionado')
        .not('numero_pedido', 'is', null);
      if (numeros) q = q.in('numero_pedido', numeros);
      return q
        .order('numero_pedido', { ascending: false })
        .order('id', { ascending: true })
        .range(0, TOPE - 1);
    };
    const BASE = 'licitacion_id, clave, sku, producto, cantidad, proveedor_id, gestionado_at, numero_pedido';
    // (2026-12-30) Con la cantidad editada en el Consolidado y sin las líneas eliminadas.
    let { data, error } = await leer(`${BASE}, cantidad_compra, eliminado_at`);
    if (error && /cantidad_compra|eliminado_at/i.test(String(error.message))) ({ data, error } = await leer(BASE));
    if (error) {
      if (faltaEsquema(error)) return { listo: false, pedidos: new Map() };
      throw new BadRequestException(error.message);
    }
    let filas = (data || []) as any[];
    // Si la lectura se cortó en el tope, el último pedido puede venir incompleto: se deja fuera.
    if (!numeros && filas.length === TOPE) {
      const ultimo = Number(filas[filas.length - 1].numero_pedido);
      filas = filas.filter((f) => Number(f.numero_pedido) !== ultimo);
    }
    const provIds = [...new Set(filas.map((f) => Number(f.proveedor_id)).filter(Boolean))];
    const nombres = new Map<number, string>();
    if (provIds.length) {
      const { data: provs } = await this.client.from('proveedores').select('id, razon_social').in('id', provIds);
      for (const p of (provs || []) as any[]) nombres.set(Number(p.id), textoCorto(p.razon_social, 200));
    }
    return { listo: true, pedidos: agruparPedidosCompra(filas, nombres) };
  }

  /* Los pedidos que se quieren asignar a un retiro: tienen que existir y seguir gestionados. */
  private async pedidosCompraExigidos(numeros: number[]): Promise<PedidoCompra[]> {
    if (!numeros.length) return [];
    const { listo, pedidos } = await this.pedidosCompra(numeros);
    if (!listo) throw new BadRequestException(SIN_NUMERACION_PEDIDOS);
    return numeros.map((n) => {
      const p = pedidos.get(n);
      if (!p) throw new BadRequestException(pedidoYaNoExiste(n));
      return p;
    });
  }

  /* (2026-12-18) Un retiro va a un solo proveedor: sus pedidos tienen que ser
     de ese. Devuelve el proveedor que resulta (el indicado o el de los pedidos). */
  private exigirMismoProveedor(pedidos: PedidoCompra[], proveedorId: number | null): number | null {
    let prov = proveedorId;
    for (const p of pedidos) {
      if (!p.proveedor_id) continue;
      if (prov && p.proveedor_id !== prov) {
        throw new BadRequestException(`El pedido de compra N° ${p.numero} es de otro proveedor${p.proveedor_nombre ? ` (${p.proveedor_nombre})` : ''}: un retiro lleva pedidos de un solo proveedor.`);
      }
      prov = p.proveedor_id;
    }
    return prov;
  }

  /* Lista para el selector «Pedidos de compra» del retiro: cada pedido con su
     proveedor, sus productos y los retiros que ya tiene (no cancelados). */
  async pedidosCompraParaRetiros() {
    const { listo, pedidos } = await this.pedidosCompra();
    if (!listo) return { listo: false, mensaje: 'Gestión de compras todavía no numera sus pedidos (falta la migración 20261217_gestion_compras_numero_pedido.sql).', pedidos: [] };
    const { data: vinculados, error } = await this.client
      .from('viajes')
      .select('id, estado, chofer_id, ruta_fecha, pedido_compra_numeros')
      .neq('pedido_compra_numeros', '{}')
      .neq('estado', 'Cancelado')
      .order('created_at', { ascending: true })
      .limit(2000);
    if (error) {
      if (faltaEsquema(error)) return { listo: false, mensaje: MIGRACION_PEDIDO_COMPRA, pedidos: [] };
      throw new BadRequestException(error.message);
    }
    const conChofer = await this.enriquecerConChofer((vinculados || []) as any[]);
    const retiros = new Map<number, { id: string; estado: string; chofer_nombre: string | null; ruta_fecha: string | null }[]>();
    for (const v of conChofer) {
      for (const n of numerosDePedido(v.pedido_compra_numeros)) {
        const l = retiros.get(n) || [];
        l.push({ id: String(v.id), estado: String(v.estado || ''), chofer_nombre: v.chofer_nombre || null, ruta_fecha: v.ruta_fecha || null });
        retiros.set(n, l);
      }
    }
    return {
      listo: true,
      pedidos: [...pedidos.values()].slice(0, 300).map((p) => ({ ...p, retiros: retiros.get(p.numero) || [] })),
    };
  }

  /* A cada retiro con pedidos de compra le agrega `pedidos_compra` (número y
     productos de cada uno), para que el chofer vea qué va a buscar. Una sola consulta. */
  private async adjuntarPedidoCompra(viajes: any[]): Promise<any[]> {
    const numeros = [...new Set((viajes || []).flatMap((v: any) => numerosDePedido(v?.pedido_compra_numeros)))];
    if (!numeros.length) return viajes || [];
    const { pedidos } = await this.pedidosCompra(numeros).catch(() => ({ pedidos: new Map<number, PedidoCompra>() }));
    return viajes.map((v: any) => {
      const suyos = numerosDePedido(v?.pedido_compra_numeros);
      if (!suyos.length) return v;
      return { ...v, pedidos_compra: suyos.map((n) => ({ numero: n, productos: pedidos.get(n)?.productos || [] })) };
    });
  }

  /* (2026-12-08) Guías quitadas del listado «Por despachar» (sin la tabla, ninguna). */
  private async idsDescartados(): Promise<Set<number>> {
    const { data, error } = await this.client.from('despachos_descartados').select('documento_id').limit(5000);
    if (error) return new Set();
    return new Set((data || []).map((d: any) => Number(d.documento_id)));
  }

  /* Pedido de Ariel: «eliminar todos los despachos que actualmente figuran en
     el listado». La guía es un documento real (cotización y Bsale): no se
     borra, solo sale del listado. `todos` = todos los «Por despachar» de hoy. */
  async descartarDespachos(body: any, autorEmail?: string | null) {
    let ids: number[] = (Array.isArray(body?.documento_ids) ? body.documento_ids : [])
      .map((x: any) => Number(x))
      .filter((n: number) => Number.isInteger(n) && n > 0);
    // (2026-12-10) Los despachos adicionales (Post Venta) se quitan por su id, sin tocar la guía.
    let adicionales: number[] = (Array.isArray(body?.adicional_ids) ? body.adicional_ids : [])
      .map((x: any) => Number(x))
      .filter((n: number) => Number.isInteger(n) && n > 0);
    if (body?.todos === true) {
      const pendientes = await this.listarDespachosPendientes();
      ids = pendientes.filter((g: any) => !g.adicional_id).map((g: any) => Number(g.documento_id));
      adicionales = pendientes.filter((g: any) => g.adicional_id).map((g: any) => Number(g.adicional_id));
    }
    ids = [...new Set(ids)].slice(0, 2000);
    adicionales = [...new Set(adicionales)].slice(0, 2000);
    if (!ids.length && !adicionales.length) throw new BadRequestException('No hay despachos que quitar del listado.');
    const ahora = new Date().toISOString();
    if (adicionales.length) {
      const { error: eA } = await this.client
        .from('despachos_adicionales')
        .update({ descartado_at: ahora, descartado_por: autorEmail || null })
        .in('id', adicionales)
        .is('viaje_id', null);
      if (eA) throw new BadRequestException(faltaEsquema(eA) ? MIGRACION_DESPACHOS_1210 : eA.message);
    }
    if (!ids.length) return { ok: true, quitados: adicionales.length };
    const motivo = String(body?.motivo || '').trim().slice(0, 300) || null;
    const { error } = await this.client
      .from('despachos_descartados')
      .upsert(ids.map((documento_id) => ({ documento_id, descartado_por: autorEmail || null, descartado_at: ahora, motivo })), { onConflict: 'documento_id' });
    if (error) throw new BadRequestException(faltaEsquema(error) ? MIGRACION_RUTAS : error.message);
    this.logger.log(`Despachos: ${ids.length} guía(s) interna(s) y ${adicionales.length} adicional(es) quitados del listado por ${autorEmail}`);
    return { ok: true, quitados: ids.length + adicionales.length };
  }

  /** Las guías quitadas del listado (para devolverlas). */
  async listarDescartados() {
    const { data, error } = await this.client
      .from('despachos_descartados')
      .select('documento_id, descartado_por, descartado_at, motivo')
      .order('descartado_at', { ascending: false })
      .limit(2000);
    if (error) {
      if (faltaEsquema(error)) return { listo: false, mensaje: MIGRACION_RUTAS, descartados: [] };
      throw new BadRequestException(error.message);
    }
    return { listo: true, descartados: data || [] };
  }

  async restaurarDespachos(body: any) {
    const todos = body?.todos === true;
    const ids = (Array.isArray(body?.documento_ids) ? body.documento_ids : []).map((x: any) => Number(x)).filter((n: number) => Number.isInteger(n) && n > 0);
    if (!todos && !ids.length) throw new BadRequestException('Indica qué despachos devolver al listado.');
    let q = this.client.from('despachos_descartados').delete();
    q = todos ? q.gt('documento_id', 0) : q.in('documento_id', ids);
    const { error } = await q;
    if (error) throw new BadRequestException(faltaEsquema(error) ? MIGRACION_RUTAS : error.message);
    // (2026-12-10) «Devolver los quitados» también devuelve los adicionales sin chofer (sin la tabla, nada).
    if (todos) {
      await this.client.from('despachos_adicionales').update({ descartado_at: null, descartado_por: null }).not('descartado_at', 'is', null).is('viaje_id', null);
    }
    return { ok: true };
  }

  /* ── Rutas del chofer (2026-12-08) ──────────────────────────────────────
     La ruta de un día = las paradas (viajes) del chofer en orden. Se arma con
     sus viajes activos (despachos y retiros) y los que ya tienen ese día. */
  async rutaDelDia(choferId: string, fecha: string) {
    const dia = fechaIso(fecha);
    if (!choferId || !dia) throw new BadRequestException('Indica el chofer y el día de la ruta.');
    const { data, error } = await this.client
      .from('viajes')
      .select('*')
      .eq('chofer_id', choferId)
      .or(`estado.in.("Asignado","En ruta"),ruta_fecha.eq.${dia}`)
      .order('created_at', { ascending: true })
      .limit(200);
    if (error) {
      if (faltaEsquema(error)) return { listo: false, mensaje: MIGRACION_RUTAS, paradas: [] };
      throw new BadRequestException(error.message);
    }
    // Primero las del día en su orden; después las activas sin ruta (o de otro día).
    const enRuta = (v: any) => v.ruta_fecha === dia && v.ruta_orden != null;
    const paradas = [...(data || [])]
      .filter((v: any) => v.estado !== 'Cancelado')
      .sort((a: any, b: any) => Number(enRuta(b)) - Number(enRuta(a)) || (Number(a.ruta_orden) || 0) - (Number(b.ruta_orden) || 0));
    return { listo: true, fecha: dia, paradas: await this.enriquecerConChofer(paradas) };
  }

  /* (2026-12-17) Pedido de Ariel: en el PDF de la ruta «se debe visualizar el
     detalle del pedido que se va a entregar, retirar, etc.». Para las paradas
     indicadas devuelve los productos y cantidades de cada una:
     · Despacho con guía: las líneas de la guía en Bsale (lo que realmente sale).
     · Si Bsale no responde, la guía no está o es una información de despacho
       sin guía: los productos de la cotización (`fuente: 'cotizacion'`).
     · Retiros y viajes libres no tienen documento: su detalle es lo que se
       escribió en «Detalle de la carga», que ya viene en la parada.
     Se pide solo al exportar, para no cargar la pantalla de la ruta.
     (2026-12-18) Con cada detalle va su enlace firmado (`enlaces`): el PDF de
     la ruta lo usa para abrir el PDF de productos de ese pedido. */
  async detalleParadas(ids: any) {
    const { detalles } = await this.leerDetalleParadas(ids);
    const enlaces: Record<string, string> = {};
    for (const id of Object.keys(detalles)) {
      try {
        enlaces[id] = firmarEnlaceParada(id, this.secret);
      } catch (e: any) {
        // Sin clave para firmar, el PDF de la ruta sale igual, sin enlaces.
        this.logger.warn(`Ruta: no se pudo firmar el enlace de la parada ${id}: ${e?.message || e}`);
      }
    }
    return { detalles, enlaces };
  }

  /* (2026-12-18) Lo que muestra el enlace del PDF de la ruta, SIN sesión: la
     parada (lo mismo que ya trae ese PDF: qué es, dónde, quién recibe, la
     carga) y sus productos. Solo con un enlace firmado por el servidor y vigente. */
  async detalleParadaPublico(token: any) {
    const viajeId = leerEnlaceParada(token, this.secret);
    if (!viajeId) throw new NotFoundException('El enlace no es válido o ya venció: pide que exporten de nuevo el PDF de la ruta.');
    const { data: viaje, error } = await this.client.from('viajes').select('*').eq('id', viajeId).maybeSingle();
    if (error) throw new BadRequestException(error.message);
    if (!viaje) throw new NotFoundException('Esta parada ya no existe.');
    const [conChofer] = await this.enriquecerConChofer([viaje]);
    const { detalles } = await this.leerDetalleParadas([viajeId]);
    const v: any = conChofer || viaje;
    return {
      parada: {
        tipo: v.tipo || 'despacho',
        post_venta: v.post_venta === true,
        con_guia: !!v.licitacion_documento_id,
        numero_amso: v.numero_amso || null,
        titulo: v.titulo || null,
        estado: v.estado || null,
        destino_direccion: v.destino_direccion || null,
        destino_comuna: v.destino_comuna || null,
        receptor_nombre: v.receptor_nombre || null,
        proveedor_nombre: v.proveedor_nombre || null,
        bultos: v.bultos ?? null,
        detalle_carga: v.detalle_carga || null,
        ruta_fecha: v.ruta_fecha || null,
        chofer_nombre: v.chofer_nombre || null,
        pedido_compra_numeros: numerosDePedido(v.pedido_compra_numeros),
      },
      detalle: detalles[viajeId] || null,
    };
  }

  private async leerDetalleParadas(ids: any) {
    const viajeIds = [...new Set<string>((Array.isArray(ids) ? ids : []).map((x: any) => String(x || '').trim()).filter((x: string) => /^[0-9a-f-]{36}$/i.test(x)))].slice(0, 100);
    const detalles: Record<string, { fuente: 'guia' | 'cotizacion' | 'pedido_compra'; guia: string | null; cotizacion_id: number | null; pedidos?: { numero: number; items: { sku: string; producto: string; cantidad: number }[] }[]; items: { sku: string; producto: string; cantidad: number }[] }> = {};
    if (!viajeIds.length) return { detalles };
    const leer = (columnas: string) => this.client.from('viajes').select(columnas).in('id', viajeIds);
    let { data: viajes, error } = await leer('id, licitacion_documento_id, pedido_compra_numeros');
    // Sin la migración del pedido de compra: lo de siempre.
    if (error && sinColumnaPedido(error)) ({ data: viajes, error } = await leer('id, licitacion_documento_id'));
    if (error) throw new BadRequestException(error.message);

    // (2026-12-17) Retiros de pedidos de compra: los productos de cada pedido.
    const numerosPedido = [...new Set(((viajes || []) as any[]).flatMap((v) => numerosDePedido(v.pedido_compra_numeros)))];
    if (numerosPedido.length) {
      const { pedidos } = await this.pedidosCompra(numerosPedido).catch((e: any) => {
        this.logger.warn(`Ruta: no se pudieron leer los pedidos de compra: ${e?.message || e}`);
        return { pedidos: new Map<number, PedidoCompra>() };
      });
      for (const v of (viajes || []) as any[]) {
        const suyos = numerosDePedido(v.pedido_compra_numeros).map((n) => ({ numero: n, items: pedidos.get(n)?.productos || [] }));
        if (suyos.some((p) => p.items.length)) {
          detalles[String(v.id)] = { fuente: 'pedido_compra', guia: null, cotizacion_id: null, pedidos: suyos, items: suyos.flatMap((p) => p.items) };
        }
      }
    }

    const docIds = [...new Set(((viajes || []) as any[]).map((v) => Number(v.licitacion_documento_id)).filter(Boolean))];
    if (!docIds.length) return { detalles };
    const { data: docs, error: eDocs } = await this.client.from('licitacion_documentos').select('id, licitacion_id, tipo, numero').in('id', docIds);
    if (eDocs) throw new BadRequestException(eDocs.message);
    const docPorId = new Map<number, any>((docs || []).map((d: any) => [Number(d.id), d]));

    // Guías: sus líneas en Bsale, de a cuatro a la vez.
    const numeroDe = (d: any) => (d?.tipo === 'guia_despacho' ? String(d.numero || '').replace(/\D/g, '') : '');
    const numeros = [...new Set((docs || []).map(numeroDe).filter(Boolean))];
    const porGuia = new Map<string, { sku: string; producto: string; cantidad: number }[]>();
    for (let i = 0; i < numeros.length; i += 4) {
      await Promise.all(
        numeros.slice(i, i + 4).map(async (n) => {
          try {
            const g: any = await this.bsale.guiaDespacho(n);
            const items = (g?.encontrado && !g?.anulada ? g.items || [] : [])
              .map((it: any) => ({ sku: String(it.sku || ''), producto: String(it.producto || ''), cantidad: Number(it.cantidad) || 0 }))
              .filter((it: any) => it.cantidad > 0 && (it.producto || it.sku));
            if (items.length) porGuia.set(n, items);
          } catch (e: any) {
            this.logger.warn(`Ruta: no se pudo leer la guía ${n} en Bsale: ${e?.message || e}`);
          }
        }),
      );
    }

    // Lo que no salió de Bsale: los productos de la cotización.
    const sinGuia = (docs || []).filter((d: any) => !porGuia.has(numeroDe(d)));
    const licIds = [...new Set(sinGuia.map((d: any) => Number(d.licitacion_id)).filter(Boolean))];
    const porCotizacion = new Map<number, { sku: string; producto: string; cantidad: number }[]>();
    if (licIds.length) {
      const { data: items, error: eItems } = await this.client
        .from('items_licitacion')
        .select('licitacion_id, sku, producto, cantidad, orden')
        .in('licitacion_id', licIds)
        .order('orden', { ascending: true })
        .range(0, 4999);
      if (eItems) this.logger.warn(`Ruta: no se pudieron leer los productos de las cotizaciones: ${eItems.message}`);
      for (const it of (items || []) as any[]) {
        const l = porCotizacion.get(Number(it.licitacion_id)) || [];
        l.push({ sku: String(it.sku || '').trim(), producto: String(it.producto || '').trim(), cantidad: Number(it.cantidad) || 0 });
        porCotizacion.set(Number(it.licitacion_id), l);
      }
    }

    for (const v of (viajes || []) as any[]) {
      const d = docPorId.get(Number(v.licitacion_documento_id));
      if (!d) continue;
      const n = numeroDe(d);
      const deGuia = porGuia.get(n);
      const items = deGuia || porCotizacion.get(Number(d.licitacion_id)) || [];
      if (!items.length) continue;
      detalles[String(v.id)] = { fuente: deGuia ? 'guia' : 'cotizacion', guia: n || null, cotizacion_id: Number(d.licitacion_id) || null, items };
    }
    return { detalles };
  }

  async guardarRuta(body: any, autorEmail?: string | null) {
    const choferId = String(body?.chofer_id || '').trim();
    const dia = fechaIso(body?.fecha);
    if (!choferId || !dia) throw new BadRequestException('Indica el chofer y el día de la ruta.');
    const ids: string[] = [...new Set<string>((Array.isArray(body?.viaje_ids) ? body.viaje_ids : []).map((x: any) => String(x || '').trim()).filter(Boolean))].slice(0, 100);
    const { data: propios, error } = await this.client.from('viajes').select('id, chofer_id, ruta_fecha').eq('chofer_id', choferId).limit(500);
    if (error) throw new BadRequestException(faltaEsquema(error) ? MIGRACION_RUTAS : error.message);
    const suyos = new Set((propios || []).map((v: any) => String(v.id)));
    const ajenos = ids.filter((id) => !suyos.has(id));
    if (ajenos.length) throw new BadRequestException('Hay paradas que no son de este chofer: recarga la ruta.');
    // Las que estaban en la ruta de ese día y ya no: quedan sin ruta.
    const fuera = (propios || []).filter((v: any) => v.ruta_fecha === dia && !ids.includes(String(v.id))).map((v: any) => v.id);
    if (fuera.length) {
      const { error: e1 } = await this.client.from('viajes').update({ ruta_fecha: null, ruta_orden: null }).in('id', fuera);
      if (e1) throw new BadRequestException(faltaEsquema(e1) ? MIGRACION_RUTAS : e1.message);
    }
    for (let i = 0; i < ids.length; i++) {
      const { error: e2 } = await this.client.from('viajes').update({ ruta_fecha: dia, ruta_orden: i + 1, actualizado_at: new Date().toISOString() }).eq('id', ids[i]);
      if (e2) throw new BadRequestException(faltaEsquema(e2) ? MIGRACION_RUTAS : e2.message);
    }
    this.logger.log(`Ruta del ${dia} del chofer ${choferId}: ${ids.length} parada(s), guardada por ${autorEmail}`);
    return this.rutaDelDia(choferId, dia);
  }

  // ── Admin: viajes ─────────────────────────────────────────────────────
  async crearViaje(body: any, creadoPor?: string | null) {
    const choferId = String(body?.chofer_id || '').trim();
    if (!choferId) throw new BadRequestException('Debe seleccionar un chofer.');
    const chofer = await this.buscarChofer({ id: choferId });
    if (!chofer || !chofer.activo) {
      throw new BadRequestException('El chofer no existe o está inactivo.');
    }

    const bultosNum =
      body?.bultos != null && body.bultos !== '' && Number.isFinite(Number(body.bultos))
        ? Math.max(0, Math.trunc(Number(body.bultos)))
        : null;
    const numOrNull = (v: any) =>
      v != null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null;
    const row: any = {
      chofer_id: choferId,
      titulo: String(body?.titulo || '').trim() || null,
      destino_direccion: String(body?.destino_direccion || '').trim() || null,
      destino_comuna: String(body?.destino_comuna || '').trim() || null,
      destino_lat: numOrNull(body?.destino_lat),
      destino_lng: numOrNull(body?.destino_lng),
      receptor_nombre: String(body?.receptor_nombre || '').trim() || null,
      notas: String(body?.notas || '').trim() || null,
      bultos: bultosNum,
      detalle_carga: String(body?.detalle_carga || '').trim() || null,
      programado_para: body?.programado_para || null,
      creado_por: creadoPor || null,
    };
    // (2026-12-08) Retiro a demanda: sin guía, con dónde se retira.
    const tipo = TIPOS_VIAJE.includes(body?.tipo) ? body.tipo : 'despacho';
    if (tipo === 'retiro') {
      if (body?.licitacion_documento_id) throw new BadRequestException('Un retiro no se vincula a una guía de despacho.');
      if (!row.titulo && !row.destino_direccion && !body?.proveedor_id && !numerosDePedido(body?.pedido_compra_numeros).length) throw new BadRequestException('Un retiro necesita al menos un título, el proveedor, un pedido de compra o la dirección donde se retira.');
      row.tipo = 'retiro';
      // (2026-12-10) El título por omisión se arma más abajo (con el proveedor, si hay).
    }
    // (2026-12-17) Retiro de pedidos de compra (los cierres numerados del
    // Consolidado): queda el vínculo y, si no se indicó, su proveedor.
    // (2026-12-18) Puede ser más de uno, todos del mismo proveedor.
    const numerosPedido = numerosDePedido(body?.pedido_compra_numeros);
    let proveedorPedidos: number | null = null;
    if (numerosPedido.length) {
      if (tipo !== 'retiro') throw new BadRequestException('Solo un retiro se asigna a pedidos de compra.');
      const pedidosCompra = await this.pedidosCompraExigidos(numerosPedido);
      proveedorPedidos = this.exigirMismoProveedor(pedidosCompra, Number(body?.proveedor_id) || null);
      row.pedido_compra_numeros = numerosPedido;
    }
    const ruta = fechaIso(body?.ruta_fecha);
    if (ruta) row.ruta_fecha = ruta;

    // (2026-12-10) Despacho adicional pendiente (p. ej. pedido desde Postventa):
    // se le asigna chofer y hereda su guía, su nota y la marca «Post Venta».
    let adicional: any = null;
    const adicionalId = Number(body?.despacho_adicional_id) || null;
    if (adicionalId) {
      const { data: a, error: eA } = await this.client.from('despachos_adicionales').select('*').eq('id', adicionalId).maybeSingle();
      if (eA) throw new BadRequestException(faltaEsquema(eA) ? MIGRACION_DESPACHOS_1210 : eA.message);
      if (!a) throw new NotFoundException('Ese despacho adicional ya no existe.');
      if (a.viaje_id) throw new BadRequestException('Ese despacho adicional ya tiene chofer: recarga la pantalla.');
      if (a.descartado_at) throw new BadRequestException('Ese despacho adicional se quitó del listado.');
      if (a.empresa_despacho && !esInterno(a.empresa_despacho)) throw new BadRequestException(`Ese despacho Post Venta va por ${a.empresa_despacho}: no lleva chofer.`);
      adicional = a;
      row.despacho_adicional_id = adicionalId;
      row.post_venta = a.post_venta === true;
      if (a.postventa_solicitud_id != null) row.postventa_solicitud_id = Number(a.postventa_solicitud_id);
      if (!row.notas && a.nota) row.notas = String(a.nota);
    }
    // Casilla «Post Venta» al crear el despacho (punto 14).
    if (body?.post_venta === true) row.post_venta = true;

    // (2026-12-10) Proveedor en un viaje libre o un retiro (punto 10): su
    // dirección elegida ya viene en destino_direccion; acá queda el vínculo.
    const proveedorId = Number(body?.proveedor_id) || proveedorPedidos || null;
    if (proveedorId && !body?.licitacion_documento_id && !adicional) {
      const { data: prov } = await this.client.from('proveedores').select('id, razon_social').eq('id', proveedorId).maybeSingle();
      // El proveedor que viene del pedido de compra pudo borrarse: el retiro se crea igual.
      if (!prov && Number(body?.proveedor_id)) throw new BadRequestException('El proveedor elegido no existe.');
      if (prov) {
        row.proveedor_id = Number(prov.id);
        row.proveedor_nombre = textoCorto(prov.razon_social, 200) || null;
        if (!row.titulo) row.titulo = `${tipo === 'retiro' ? 'Retiro' : 'Viaje'}${numerosPedido.length ? ` · ${textoPedidos(numerosPedido)}` : ''} · ${row.proveedor_nombre}`;
      }
    }
    if (numerosPedido.length && !row.titulo) row.titulo = `Retiro · ${textoPedidos(numerosPedido)}`;
    if (tipo === 'retiro' && !row.titulo && row.destino_direccion) row.titulo = `Retiro en ${row.destino_direccion}`;

    const docId = adicional ? Number(adicional.documento_id) : body?.licitacion_documento_id ? Number(body.licitacion_documento_id) : null;
    if (docId) {
      const { data: guia } = await this.client
        .from('licitacion_documentos')
        .select('id, tipo, empresa_despacho, n_seguimiento, numero, licitacion_id')
        .eq('id', docId)
        .maybeSingle();
      // Un adicional de Postventa puede ir sobre una guía de otra empresa de
      // despacho (el re-envío lo hace un chofer propio); el resto, solo internas.
      if (!guia || guia.tipo !== 'guia_despacho' || (!adicional && !esInterno(guia.empresa_despacho))) {
        throw new BadRequestException('La guía indicada no es un despacho interno.');
      }
      row.licitacion_documento_id = docId;
      row.numero_amso = guia.n_seguimiento || null;
      if (!row.titulo) row.titulo = `${row.post_venta ? 'Post Venta · ' : ''}Despacho ${guia.n_seguimiento || guia.numero || docId}`;
    } else if (!row.titulo && !row.destino_direccion) {
      throw new BadRequestException(
        'Un viaje libre necesita al menos un título o una dirección de destino.',
      );
    }

    let { data, error } = await this.client.from('viajes').insert(row).select().single();
    // (2026-12-17) Sin la migración del pedido de compra: se eligió un pedido y no hay dónde guardarlo.
    if (error && 'pedido_compra_numeros' in row && sinColumnaPedido(error)) throw new BadRequestException(MIGRACION_PEDIDO_COMPRA);
    // (2026-12-10) Sin la migración del 10-12: «Post Venta» y los adicionales
    // no se pueden guardar; el proveedor se omite (su dirección ya va en el destino).
    let fila: Record<string, any> = row;
    if (error && faltaEsquema(error) && COLS_1210.some((c) => c in fila)) {
      if (fila.post_venta || fila.despacho_adicional_id) throw new BadRequestException(MIGRACION_DESPACHOS_1210);
      fila = sinCols1210(fila);
      ({ data, error } = await this.client.from('viajes').insert(fila).select().single());
    }
    // (2026-12-08) Sin la migración de rutas: un retiro no se puede guardar; un despacho sí, sin esas columnas.
    if (error && faltaEsquema(error) && (fila.tipo || fila.ruta_fecha)) {
      if (fila.tipo === 'retiro') throw new BadRequestException(MIGRACION_RUTAS);
      const { tipo: _t, ruta_fecha: _r, ...sinRuta } = fila;
      ({ data, error } = await this.client.from('viajes').insert(sinRuta).select().single());
    }
    // Si la migración de carga aún no se aplicó, reintentar sin esos campos.
    if (error && ((error as any).code === '42703' || /column .* does not exist/i.test(error.message))) {
      const { bultos, detalle_carga, tipo: _t2, ruta_fecha: _r2, ...sinCarga } = fila;
      ({ data, error } = await this.client.from('viajes').insert(sinCarga).select().single());
    }
    if (error) {
      if ((error as any).code === '23505') {
        // (2026-12-10) La migración del 10-12 quita esta restricción (más de un despacho por guía).
        throw new BadRequestException(`Esa guía ya tiene un viaje activo asignado. ${MIGRACION_DESPACHOS_1210}`);
      }
      if (sinColumnaPedido(error)) throw new BadRequestException(MIGRACION_PEDIDO_COMPRA);
      throw new BadRequestException(error.message);
    }
    // (2026-12-10) El adicional queda con su viaje: sale de «Por despachar».
    if (adicional) {
      const { error: eU } = await this.client
        .from('despachos_adicionales')
        .update({ viaje_id: data.id, asignado_at: new Date().toISOString() })
        .eq('id', adicional.id);
      if (eU) this.logger.warn(`Despacho adicional ${adicional.id}: no se pudo marcar con su viaje ${data.id}: ${eU.message}`);
    }
    await this.client.from('viaje_eventos').insert({
      viaje_id: data.id,
      estado: 'Asignado',
      nota: `${row.tipo === 'retiro' ? 'Retiro' : 'Viaje'}${row.post_venta ? ' Post Venta' : ''} asignado a ${chofer.nombre}.${row.postventa_solicitud_id ? ` Viene de la solicitud de postventa N° ${row.postventa_solicitud_id}.` : ''}${numerosPedido.length ? ` Va a buscar ${numerosPedido.length === 1 ? 'el pedido' : 'los pedidos'} de compra ${textoPedidos(numerosPedido).replace(/^Pedidos? /, '')}.` : ''}`,
      autor: creadoPor || null,
    });
    return data;
  }

  // Edición de un viaje por el admin: chofer, título, destino, receptor, carga y
  // notas. No cambia el estado (lo maneja el chofer) ni el vínculo con la guía.
  async actualizarViaje(id: string, body: any, autorEmail?: string | null) {
    const { data: viaje } = await this.client
      .from('viajes')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (!viaje) throw new NotFoundException('Viaje no encontrado.');

    const patch: any = { actualizado_at: new Date().toISOString() };
    // (2026-12-17) Asignar, cambiar o quitar los pedidos de compra de un retiro
    // ((2026-12-18) más de uno, todos del proveedor del retiro).
    if (body?.pedido_compra_numeros !== undefined) {
      const numeros = numerosDePedido(body.pedido_compra_numeros);
      if (numeros.length) {
        if (viaje.tipo !== 'retiro') throw new BadRequestException('Solo un retiro se asigna a pedidos de compra.');
        // Los que ya tenía no se vuelven a exigir (pudieron deshacerse en Gestión de compras).
        const previos = numerosDePedido(viaje.pedido_compra_numeros);
        const { listo, pedidos } = await this.pedidosCompra(numeros);
        const faltante = numeros.find((n) => !previos.includes(n) && !pedidos.get(n));
        if (faltante) throw new BadRequestException(listo ? pedidoYaNoExiste(faltante) : SIN_NUMERACION_PEDIDOS);
        const proveedorFinal = body?.proveedor_id !== undefined ? Number(body.proveedor_id) || null : Number(viaje.proveedor_id) || null;
        this.exigirMismoProveedor(numeros.map((n) => pedidos.get(n)).filter((p): p is PedidoCompra => !!p), proveedorFinal);
      }
      patch.pedido_compra_numeros = numeros;
    }
    if (body?.chofer_id) {
      const chofer = await this.buscarChofer({ id: String(body.chofer_id) });
      if (!chofer || !chofer.activo) {
        throw new BadRequestException('El chofer no existe o está inactivo.');
      }
      patch.chofer_id = String(body.chofer_id);
    }
    if (body?.titulo !== undefined) patch.titulo = String(body.titulo || '').trim() || null;
    if (body?.destino_direccion !== undefined)
      patch.destino_direccion = String(body.destino_direccion || '').trim() || null;
    if (body?.destino_comuna !== undefined)
      patch.destino_comuna = String(body.destino_comuna || '').trim() || null;
    if (body?.destino_lat !== undefined)
      patch.destino_lat =
        body.destino_lat != null && body.destino_lat !== '' && Number.isFinite(Number(body.destino_lat))
          ? Number(body.destino_lat)
          : null;
    if (body?.destino_lng !== undefined)
      patch.destino_lng =
        body.destino_lng != null && body.destino_lng !== '' && Number.isFinite(Number(body.destino_lng))
          ? Number(body.destino_lng)
          : null;
    if (body?.receptor_nombre !== undefined)
      patch.receptor_nombre = String(body.receptor_nombre || '').trim() || null;
    if (body?.notas !== undefined) patch.notas = String(body.notas || '').trim() || null;
    if (body?.bultos !== undefined) {
      patch.bultos =
        body.bultos != null && body.bultos !== '' && Number.isFinite(Number(body.bultos))
          ? Math.max(0, Math.trunc(Number(body.bultos)))
          : null;
    }
    if (body?.detalle_carga !== undefined)
      patch.detalle_carga = String(body.detalle_carga || '').trim() || null;
    // (2026-12-10) «Post Venta» y proveedor (viaje libre / retiro).
    if (body?.post_venta !== undefined) patch.post_venta = body.post_venta === true;
    if (body?.proveedor_id !== undefined) {
      const provId = Number(body.proveedor_id) || null;
      if (provId) {
        const { data: prov } = await this.client.from('proveedores').select('id, razon_social').eq('id', provId).maybeSingle();
        if (!prov) throw new BadRequestException('El proveedor elegido no existe.');
        patch.proveedor_id = Number(prov.id);
        patch.proveedor_nombre = textoCorto(prov.razon_social, 200) || null;
      } else {
        patch.proveedor_id = null;
        patch.proveedor_nombre = null;
      }
    }

    let fila: Record<string, any> = patch;
    let { error } = await this.client.from('viajes').update(fila).eq('id', id);
    // (2026-12-17) Sin la migración del pedido de compra: quitarlo no cambia nada; asignarlo avisa.
    if (error && 'pedido_compra_numeros' in fila && sinColumnaPedido(error)) {
      if (fila.pedido_compra_numeros.length) throw new BadRequestException(MIGRACION_PEDIDO_COMPRA);
      const { pedido_compra_numeros: _sinPedidos, ...resto } = fila;
      fila = resto;
      ({ error } = await this.client.from('viajes').update(fila).eq('id', id));
    }
    // (2026-12-10) Sin la migración del 10-12: «Post Venta» no se puede guardar; el proveedor se omite.
    if (error && faltaEsquema(error) && COLS_1210.some((c) => c in fila)) {
      if (fila.post_venta === true) throw new BadRequestException(MIGRACION_DESPACHOS_1210);
      fila = sinCols1210(fila);
      ({ error } = await this.client.from('viajes').update(fila).eq('id', id));
    }
    // Fallback si las columnas de carga aún no existen (migración pendiente).
    if (error && ((error as any).code === '42703' || /column .* does not exist/i.test(error.message))) {
      const { bultos, detalle_carga, ...sinCarga } = fila;
      ({ error } = await this.client.from('viajes').update(sinCarga).eq('id', id));
    }
    if (error) throw new BadRequestException(error.message);

    await this.client.from('viaje_eventos').insert({
      viaje_id: id,
      estado: viaje.estado,
      nota: 'Datos del viaje editados.',
      autor: autorEmail || null,
    });
    return { ok: true };
  }

  async listarViajes(filtros: { chofer_id?: string; estado?: string }) {
    let q = this.client
      .from('viajes')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(500);
    if (filtros.chofer_id) q = q.eq('chofer_id', filtros.chofer_id);
    if (filtros.estado) q = q.eq('estado', filtros.estado);
    const { data, error } = await q;
    if (error) throw new BadRequestException(error.message);
    return this.enriquecerConChofer(data || []);
  }

  private async enriquecerConChofer(viajes: any[]) {
    if (viajes.length === 0) return [];
    const ids = [...new Set(viajes.map((v) => v.chofer_id))];
    const { data: choferes } = await this.client
      .from('choferes')
      .select('id, nombre, rut, telefono')
      .in('id', ids);
    const mapa = new Map((choferes || []).map((c: any) => [c.id, c]));
    return viajes.map((v) => {
      const c: any = mapa.get(v.chofer_id) || {};
      return {
        ...v,
        chofer_nombre: c.nombre || null,
        chofer_rut: c.rut ? formatearRut(normalizarRut(c.rut)) : null,
        chofer_telefono: c.telefono || null,
      };
    });
  }

  async obtenerViaje(id: string) {
    const { data: viaje, error } = await this.client
      .from('viajes')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (error) throw new BadRequestException(error.message);
    if (!viaje) throw new NotFoundException('Viaje no encontrado.');
    const [enriquecidos, eventosRes] = await Promise.all([
      this.enriquecerConChofer([viaje]),
      this.client
        .from('viaje_eventos')
        .select('*')
        .eq('viaje_id', id)
        .order('created_at', { ascending: true }),
    ]);
    const [conFotos] = await this.adjuntarFotos(enriquecidos);
    return { ...conFotos, eventos: eventosRes.data || [] };
  }

  // ── Fotos del despacho ────────────────────────────────────────────────
  private async urlFirmadaViaje(path: string | null): Promise<string | null> {
    if (!path) return null;
    const { data } = await this.client.storage
      .from(BUCKET_VIAJES)
      .createSignedUrl(path, FOTO_URL_TTL);
    return data?.signedUrl || null;
  }

  // Adjunta `fotos` (con URL firmada) a cada viaje. Una sola consulta + una sola
  // firma en lote para no encarecer el listado.
  private async adjuntarFotos(viajes: any[]): Promise<any[]> {
    if (!viajes || viajes.length === 0) return viajes || [];
    const ids = viajes.map((v) => v.id);
    const { data: fotos } = await this.client
      .from('viaje_fotos')
      .select('id, viaje_id, storage_path, nombre, created_at')
      .in('viaje_id', ids)
      .order('created_at', { ascending: true });
    const lista = fotos || [];
    if (lista.length === 0) return viajes.map((v) => ({ ...v, fotos: [] }));
    const paths = lista.map((f: any) => f.storage_path);
    const { data: firmadas } = await this.client.storage
      .from(BUCKET_VIAJES)
      .createSignedUrls(paths, FOTO_URL_TTL);
    const urlPorPath = new Map(
      (firmadas || []).map((s: any) => [s.path, s.signedUrl]),
    );
    const porViaje = new Map<string, any[]>();
    for (const f of lista) {
      const arr = porViaje.get(f.viaje_id) || [];
      arr.push({
        id: f.id,
        nombre: f.nombre,
        created_at: f.created_at,
        url: urlPorPath.get(f.storage_path) || null,
      });
      porViaje.set(f.viaje_id, arr);
    }
    return viajes.map((v) => ({ ...v, fotos: porViaje.get(v.id) || [] }));
  }

  async contarFotosViaje(viajeId: string): Promise<number> {
    const { count } = await this.client
      .from('viaje_fotos')
      .select('id', { count: 'exact', head: true })
      .eq('viaje_id', viajeId);
    return count || 0;
  }

  // El chofer sube una foto del despacho. Valida pertenencia del viaje.
  async subirFotoViaje(
    choferId: string,
    viajeId: string,
    file: Express.Multer.File,
    autor?: string | null,
  ) {
    if (!file) throw new BadRequestException('Falta la imagen.');
    if (!String(file.mimetype || '').startsWith('image/')) {
      throw new BadRequestException('El archivo debe ser una imagen.');
    }
    if (file.size > MAX_FOTO_BYTES) {
      throw new BadRequestException(
        `La imagen supera el máximo permitido (${Math.round(MAX_FOTO_BYTES / 1024 / 1024)}MB).`,
      );
    }
    const { data: viaje } = await this.client
      .from('viajes')
      .select('id')
      .eq('id', viajeId)
      .eq('chofer_id', choferId)
      .maybeSingle();
    if (!viaje) throw new NotFoundException('Viaje no encontrado.');

    const safe = nombreSeguro(file.originalname || 'foto.jpg');
    const storagePath = `${viajeId}/${Date.now()}_${safe}`;
    const { error: errUp } = await this.client.storage
      .from(BUCKET_VIAJES)
      .upload(storagePath, file.buffer, { contentType: file.mimetype, upsert: false });
    if (errUp) throw new BadRequestException(`No se pudo subir la imagen: ${errUp.message}`);

    const { data: foto, error } = await this.client
      .from('viaje_fotos')
      .insert({
        viaje_id: viajeId,
        storage_path: storagePath,
        nombre: file.originalname || safe,
        mime: file.mimetype,
        tamano: file.size,
        tomada_por: autor || `chofer:${choferId}`,
      })
      .select()
      .single();
    if (error) throw new BadRequestException(error.message);

    return {
      ok: true,
      foto: {
        id: foto.id,
        nombre: foto.nombre,
        created_at: foto.created_at,
        url: await this.urlFirmadaViaje(storagePath),
      },
    };
  }

  async cambiarEstadoViajeAdmin(id: string, estado: string, nota: string, autorEmail: string) {
    return this.aplicarCambioEstado(id, estado, nota, autorEmail, null, null);
  }

  async cancelarViaje(id: string, autorEmail: string) {
    return this.aplicarCambioEstado(id, 'Cancelado', 'Viaje cancelado.', autorEmail, null, null);
  }

  // Recorrido (histórico de posiciones) de un viaje, para dibujar la polyline.
  async recorridoViaje(viajeId: string) {
    const { data, error } = await this.client
      .from('chofer_posiciones')
      .select('lat, lng, velocidad, rumbo, capturado_at')
      .eq('viaje_id', viajeId)
      .order('capturado_at', { ascending: true })
      .limit(2000);
    if (error) throw new BadRequestException(error.message);
    return data || [];
  }

  // ── Tracking: snapshot para el mapa admin ─────────────────────────────
  async snapshotMapa() {
    const { data: choferes, error } = await this.client
      .from('choferes')
      .select('id, nombre, rut, telefono, patente, activo')
      .eq('activo', true);
    if (error) throw new BadRequestException(error.message);
    const lista = choferes || [];
    if (lista.length === 0) return [];
    const ids = lista.map((c: any) => c.id);

    const [{ data: sesiones }, { data: viajes }] = await Promise.all([
      this.client.from('chofer_sesiones').select('*').in('chofer_id', ids),
      this.client
        .from('viajes')
        .select('id, chofer_id, estado, numero_amso, titulo, destino_comuna, licitacion_documento_id')
        .in('chofer_id', ids)
        .in('estado', ESTADOS_ACTIVOS)
        .order('created_at', { ascending: false }),
    ]);
    const sesMap = new Map((sesiones || []).map((s: any) => [s.chofer_id, s]));
    const viajeMap = new Map<string, any>();
    (viajes || []).forEach((v: any) => {
      if (!viajeMap.has(v.chofer_id)) viajeMap.set(v.chofer_id, v); // el más reciente
    });

    // Número de cotización (id_licitacion) de los viajes vinculados a una guía
    // interna: viaje → licitacion_documento → licitacion.id_licitacion.
    const docIds = [
      ...new Set(
        [...viajeMap.values()].map((v: any) => v.licitacion_documento_id).filter(Boolean),
      ),
    ];
    const cotizacionPorDoc = new Map<number, string | null>();
    if (docIds.length) {
      const { data: docs } = await this.client
        .from('licitacion_documentos')
        .select('id, licitacion_id')
        .in('id', docIds);
      const licIds = [...new Set((docs || []).map((d: any) => d.licitacion_id).filter(Boolean))];
      const licMap = new Map<number, string>();
      if (licIds.length) {
        const { data: lics } = await this.client
          .from('licitaciones')
          .select('id, id_licitacion')
          .in('id', licIds);
        (lics || []).forEach((l: any) => licMap.set(l.id, l.id_licitacion));
      }
      (docs || []).forEach((d: any) =>
        cotizacionPorDoc.set(d.id, licMap.get(d.licitacion_id) || null),
      );
    }

    const ahora = Date.now();
    return lista.map((c: any) => {
      const s: any = sesMap.get(c.id);
      const lastSeen = s?.last_seen_at ? new Date(s.last_seen_at).getTime() : null;
      const online = lastSeen != null && ahora - lastSeen <= ONLINE_WINDOW_SECONDS * 1000;
      const v: any = viajeMap.get(c.id) || null;
      return {
        chofer_id: c.id,
        nombre: c.nombre,
        rut_formateado: formatearRut(normalizarRut(c.rut)),
        telefono: c.telefono || null,
        patente: c.patente || null,
        online,
        last_seen_at: s?.last_seen_at || null,
        lat: s?.ultima_lat ?? null,
        lng: s?.ultima_lng ?? null,
        velocidad: s?.ultima_velocidad ?? null,
        rumbo: s?.ultimo_rumbo ?? null,
        viaje_activo: v
          ? {
              id: v.id,
              estado: v.estado,
              numero_amso: v.numero_amso,
              titulo: v.titulo,
              destino_comuna: v.destino_comuna,
              id_cotizacion: cotizacionPorDoc.get(v.licitacion_documento_id) || null,
            }
          : null,
      };
    });
  }

  // ── Estadísticas / dashboard de viajes por chofer (admin) ─────────────
  // Agrega los viajes del período por chofer: total, desglose por estado y
  // conteo por día (para el mapa de calor tipo calendario). Las fechas se
  // calculan en horario de Chile (America/Santiago).
  async estadisticasChoferes(opts?: {
    dias?: number | string;
    desde?: string;
    hasta?: string;
  }) {
    const fmtDia = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Santiago',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    const diaDe = (iso: any) => (iso ? fmtDia.format(new Date(iso)) : null);
    const RE_FECHA = /^\d{4}-\d{2}-\d{2}$/;

    // Rango: si llegan desde/hasta válidos se usan; si no, se calcula a partir
    // de `dias` (default 30) hasta hoy (horario de Chile).
    let desde: string;
    let hasta: string;
    const dStr = String(opts?.desde || '');
    const hStr = String(opts?.hasta || '');
    if (RE_FECHA.test(dStr) && RE_FECHA.test(hStr) && dStr <= hStr) {
      desde = dStr;
      hasta = hStr;
    } else {
      const dias = Math.min(Math.max(Number(opts?.dias) || 30, 1), 366);
      const hoyMs = Date.now();
      hasta = fmtDia.format(new Date(hoyMs));
      desde = fmtDia.format(new Date(hoyMs - (dias - 1) * 86400000));
    }

    // Lista de días del rango (ascendente, máx 366) en horario de Chile.
    const diasSet: string[] = [];
    const vistos = new Set<string>();
    let cursor = new Date(`${desde}T12:00:00Z`);
    const finMs = new Date(`${hasta}T12:00:00Z`).getTime();
    let guard = 0;
    while (cursor.getTime() <= finMs && guard < 366) {
      const d = fmtDia.format(cursor);
      if (!vistos.has(d)) { vistos.add(d); diasSet.push(d); }
      cursor = new Date(cursor.getTime() + 86400000);
      guard++;
    }
    const enRango = (dia: string | null) => dia != null && dia >= desde && dia <= hasta;

    const [{ data: choferes, error: errC }, { data: viajes, error: errV }] =
      await Promise.all([
        this.client
          .from('choferes')
          .select('id, nombre, rut, patente, activo')
          .order('nombre', { ascending: true }),
        this.client
          .from('viajes')
          .select('chofer_id, estado, created_at, entregado_at')
          .order('created_at', { ascending: false })
          .limit(5000),
      ]);
    if (errC) throw new BadRequestException(errC.message);
    if (errV) throw new BadRequestException(errV.message);

    const estadoVacio = () =>
      ESTADOS.reduce((acc, e) => ({ ...acc, [e]: 0 }), {} as Record<string, number>);

    const porChofer = new Map<string, any>();
    (choferes || []).forEach((c: any) => {
      porChofer.set(c.id, {
        chofer_id: c.id,
        nombre: c.nombre,
        rut_formateado: formatearRut(normalizarRut(c.rut)),
        patente: c.patente || null,
        activo: !!c.activo,
        total: 0,
        total_historico: 0,
        activos: 0,
        entregados: 0,
        por_estado: estadoVacio(),
        por_dia: {} as Record<string, number>,
        ultimo_viaje_at: null as string | null,
      });
    });

    const totalesGlobal = { total: 0, por_estado: estadoVacio() };
    let maxPorDia = 0;
    let maxPorEstado = 0;

    (viajes || []).forEach((v: any) => {
      const c = porChofer.get(v.chofer_id);
      if (!c) return; // chofer eliminado/inactivo no listado
      c.total_historico += 1;
      if (!c.ultimo_viaje_at || v.created_at > c.ultimo_viaje_at) {
        c.ultimo_viaje_at = v.created_at;
      }
      const dia = diaDe(v.created_at);
      if (!enRango(dia)) return;
      const estado = ESTADOS.includes(v.estado) ? v.estado : 'Asignado';
      c.total += 1;
      c.por_estado[estado] += 1;
      if (c.por_estado[estado] > maxPorEstado) maxPorEstado = c.por_estado[estado];
      if (estado === 'Asignado' || estado === 'En ruta') c.activos += 1;
      if (estado === 'Entregado') c.entregados += 1;
      c.por_dia[dia!] = (c.por_dia[dia!] || 0) + 1;
      if (c.por_dia[dia!] > maxPorDia) maxPorDia = c.por_dia[dia!];
      totalesGlobal.total += 1;
      totalesGlobal.por_estado[estado] += 1;
    });

    const lista = [...porChofer.values()].sort((a, b) => b.total - a.total);
    return {
      generado_at: new Date().toISOString(),
      rango: { dias: diasSet.length, desde, hasta },
      estados: ESTADOS,
      dias_lista: diasSet,
      max_por_dia: maxPorDia,
      max_por_estado: maxPorEstado,
      totales: totalesGlobal,
      choferes: lista,
    };
  }

  // ── Portal del chofer ─────────────────────────────────────────────────
  async login(opts: { rut: string; password: string; ip?: string | null }) {
    const rutN = normalizarRut(opts.rut);
    const password = String(opts.password || '');
    if (!rutN || !esRutValido(rutN)) {
      throw new BadRequestException('El RUT ingresado no es válido.');
    }
    if (!password) throw new BadRequestException('Debe ingresar su contraseña.');

    const { data: chofer, error } = await this.client
      .from('choferes')
      .select('*')
      .eq('rut', rutN)
      .maybeSingle();
    if (error) throw new BadRequestException(error.message);
    if (!chofer || !chofer.activo || !chofer.acceso_habilitado) {
      throw new UnauthorizedException(
        'Su acceso al portal no está habilitado. Contáctese con Amsodent para activarlo.',
      );
    }
    if (chofer.acceso_expira && new Date(chofer.acceso_expira).getTime() < Date.now()) {
      throw new UnauthorizedException('Su acceso al portal expiró. Contáctese con Amsodent para renovarlo.');
    }
    if (!verifyPassword(password, chofer.password_hash)) {
      throw new UnauthorizedException('RUT o contraseña incorrectos.');
    }
    const ahora = new Date().toISOString();
    await this.client.from('choferes').update({ ultimo_acceso: ahora, updated_at: ahora }).eq('id', chofer.id);

    const token = this.signToken({ chofer_id: chofer.id, rut: rutN, nombre: chofer.nombre });
    return {
      token,
      chofer: {
        id: chofer.id,
        rut: rutN,
        rut_formateado: formatearRut(rutN),
        nombre: chofer.nombre,
        debe_cambiar_clave: !!chofer.password_temporal,
      },
    };
  }

  async cambiarClave(choferId: string, passwordNueva: string) {
    const nueva = String(passwordNueva || '');
    if (nueva.length < 6) {
      throw new BadRequestException('La nueva contraseña debe tener al menos 6 caracteres.');
    }
    const ahora = new Date().toISOString();
    const { error } = await this.client
      .from('choferes')
      .update({
        password_hash: hashPassword(nueva),
        password_temporal: false,
        password_actualizada_en: ahora,
        updated_at: ahora,
      })
      .eq('id', choferId);
    if (error) throw new BadRequestException(error.message);
    return { ok: true };
  }

  async solicitarRecuperacion(opts: {
    rut: string;
    contacto_email?: string;
    contacto_telefono?: string;
    mensaje?: string;
    ip?: string | null;
    user_agent?: string | null;
  }) {
    const rutN = normalizarRut(opts.rut);
    if (!rutN || !esRutValido(rutN)) {
      throw new BadRequestException('Debe ingresar un RUT válido.');
    }
    const email = String(opts.contacto_email || '').trim().toLowerCase();
    const telefono = String(opts.contacto_telefono || '').trim();
    if (!email && !telefono) {
      throw new BadRequestException('Indique un correo o teléfono de contacto.');
    }
    if (email && !RE_EMAIL.test(email)) {
      throw new BadRequestException('El correo de contacto no es válido.');
    }
    const { data: chofer } = await this.client
      .from('choferes')
      .select('nombre')
      .eq('rut', rutN)
      .maybeSingle();
    const { error } = await this.client.from('chofer_recuperacion_solicitudes').insert({
      rut: rutN,
      nombre: chofer?.nombre || null,
      contacto_email: email || null,
      contacto_telefono: telefono || null,
      mensaje: String(opts.mensaje || '').trim() || null,
      ip_address: opts.ip || null,
      user_agent: opts.user_agent || null,
    });
    if (error) throw new BadRequestException(error.message);
    return { ok: true };
  }

  async misViajes(choferId: string, estado?: string) {
    let q = this.client
      .from('viajes')
      .select('*')
      .eq('chofer_id', choferId)
      .order('created_at', { ascending: false })
      .limit(200);
    if (estado) q = q.eq('estado', estado);
    const { data, error } = await q;
    if (error) throw new BadRequestException(error.message);
    // (2026-12-08) Los de la ruta armada van primero y en su orden (la del día más cercano a hoy).
    const lista = [...(data || [])].sort((a: any, b: any) => {
      const ra = a.ruta_fecha && a.ruta_orden != null ? `${a.ruta_fecha}-${String(a.ruta_orden).padStart(4, '0')}` : null;
      const rb = b.ruta_fecha && b.ruta_orden != null ? `${b.ruta_fecha}-${String(b.ruta_orden).padStart(4, '0')}` : null;
      if (ra && rb) return ra.localeCompare(rb);
      if (ra) return -1;
      if (rb) return 1;
      return 0;
    });
    // (2026-12-17) El retiro de un pedido de compra lleva sus productos.
    return this.adjuntarFotos(await this.adjuntarPedidoCompra(lista));
  }

  async obtenerMiViaje(choferId: string, viajeId: string) {
    const { data, error } = await this.client
      .from('viajes')
      .select('*')
      .eq('id', viajeId)
      .eq('chofer_id', choferId)
      .maybeSingle();
    if (error) throw new BadRequestException(error.message);
    if (!data) throw new NotFoundException('Viaje no encontrado.');
    const [conFotos] = await this.adjuntarFotos(await this.adjuntarPedidoCompra([data]));
    return conFotos;
  }

  async cambiarEstadoViaje(
    choferId: string,
    viajeId: string,
    body: { estado: string; lat?: number; lng?: number; nota?: string },
  ) {
    if (!ESTADOS_CHOFER.includes(String(body?.estado || '').trim())) {
      throw new BadRequestException(`Estado no permitido: ${body?.estado}`);
    }
    return this.aplicarCambioEstado(
      viajeId,
      body.estado,
      body?.nota || '',
      null,
      body?.lat ?? null,
      body?.lng ?? null,
      choferId,
    );
  }

  // Núcleo de transición de estado (admin o chofer). Si choferId viene, valida
  // pertenencia. Setea timestamps e inserta el evento en la bitácora.
  private async aplicarCambioEstado(
    viajeId: string,
    estado: string,
    nota: string,
    autorEmail: string | null,
    lat: number | null,
    lng: number | null,
    choferId?: string,
  ) {
    const nuevo = String(estado || '').trim();
    if (!ESTADOS.includes(nuevo)) throw new BadRequestException(`Estado no válido: ${estado}`);

    let q = this.client.from('viajes').select('*').eq('id', viajeId);
    if (choferId) q = q.eq('chofer_id', choferId);
    const { data: viaje, error: errSel } = await q.maybeSingle();
    if (errSel) throw new BadRequestException(errSel.message);
    if (!viaje) throw new NotFoundException('Viaje no encontrado.');

    // Cuando es el chofer quien marca "Entregado", exigimos al menos una foto
    // del despacho como respaldo de la entrega.
    if (nuevo === 'Entregado' && choferId) {
      const fotos = await this.contarFotosViaje(viaje.id);
      if (fotos === 0) {
        throw new BadRequestException(
          'Debe cargar al menos una foto del despacho antes de marcarlo como entregado.',
        );
      }
    }

    const ahora = new Date().toISOString();
    const patch: any = { estado: nuevo, actualizado_at: ahora };
    if (nuevo === 'En ruta' && !viaje.iniciado_at) patch.iniciado_at = ahora;
    if (nuevo === 'Entregado' || nuevo === 'No entregado') patch.entregado_at = ahora;

    const { error } = await this.client.from('viajes').update(patch).eq('id', viaje.id);
    if (error) throw new BadRequestException(error.message);

    await this.client.from('viaje_eventos').insert({
      viaje_id: viaje.id,
      estado: nuevo,
      nota: String(nota || '').trim() || `Estado cambiado a ${nuevo}.`,
      autor: autorEmail || (choferId ? `chofer:${choferId}` : null),
      lat,
      lng,
    });

    // Si vino ubicación con el cambio de estado, la registramos también.
    if (choferId && lat != null && lng != null) {
      await this.registrarPosicion(choferId, { lat, lng, viaje_id: viaje.id });
    }

    // (2026-09-24) Aviso al cliente cuando su despacho sale a la calle. El
    // viaje no conoce al cliente: se llega por la guía → cotización → RUT.
    if (nuevo === 'En ruta') {
      await this.avisarDespachoEnCurso(viaje);
    }
    return { ok: true };
  }

  /* Deja el aviso de "despacho en curso" en el historial del portal del
     cliente, que es donde lo ve al entrar. Best-effort: un problema acá nunca
     puede impedir que el chofer marque el viaje en ruta. */
  private async avisarDespachoEnCurso(viaje: any) {
    try {
      const docId = Number(viaje?.licitacion_documento_id);
      if (!Number.isFinite(docId)) return;
      const { data: doc } = await this.client
        .from('licitacion_documentos')
        .select('id, numero, licitacion_id')
        .eq('id', docId)
        .maybeSingle();
      if (!doc?.licitacion_id) return;
      const { data: lic } = await this.client
        .from('licitaciones')
        .select('id, rut_entidad, id_licitacion')
        .eq('id', doc.licitacion_id)
        .maybeSingle();
      const rut = String(lic?.rut_entidad || '').trim();
      if (!rut) return;

      await this.client.from('portal_actividades').insert({
        // (2026-11-09) El portal busca por RUT normalizado (sin puntos ni
        // guion); con el formateado de la cotización el aviso nunca aparecía.
        cliente_rut: normalizarRut(rut),
        licitacion_id: lic?.id ?? null,
        tipo: 'despacho_en_curso',
        origen: 'amsodent',
        actor_nombre: 'Amsodent',
        descripcion: `Tu despacho va en camino${doc.numero ? ` (guía ${doc.numero})` : ''}.`,
        metadata: {
          viaje_id: viaje.id,
          documento_id: doc.id,
          cotizacion: lic?.id_licitacion || null,
        },
      });
    } catch (e: any) {
      this.logger.warn(`Sin aviso de despacho en curso para el viaje ${viaje?.id}: ${e?.message || e}`);
    }
  }

  async registrarPosicion(
    choferId: string,
    body: {
      lat: number;
      lng: number;
      precision_m?: number;
      velocidad?: number;
      rumbo?: number;
      viaje_id?: string | null;
    },
  ) {
    const lat = Number(body?.lat);
    const lng = Number(body?.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      throw new BadRequestException('Coordenadas inválidas.');
    }
    const ahora = new Date().toISOString();
    const { error } = await this.client.from('chofer_posiciones').insert({
      chofer_id: choferId,
      viaje_id: body?.viaje_id || null,
      lat,
      lng,
      precision_m: body?.precision_m ?? null,
      velocidad: body?.velocidad ?? null,
      rumbo: body?.rumbo ?? null,
      capturado_at: ahora,
    });
    if (error) throw new BadRequestException(error.message);

    // Presencia + última posición materializada (para el snapshot del mapa).
    const { error: errSes } = await this.client.from('chofer_sesiones').upsert(
      {
        chofer_id: choferId,
        last_seen_at: ahora,
        ultima_lat: lat,
        ultima_lng: lng,
        ultima_velocidad: body?.velocidad ?? null,
        ultimo_rumbo: body?.rumbo ?? null,
        updated_at: ahora,
      },
      { onConflict: 'chofer_id' },
    );
    if (errSes) this.logger.warn(`No se pudo actualizar la sesión del chofer: ${errSes.message}`);
    return { ok: true };
  }

  // El chofer dejó de compartir ubicación: limpiamos last_seen_at para que el
  // mapa lo muestre "desconectado" de inmediato (sin esperar la ventana de 100s).
  // Conservamos la última posición para seguir mostrando dónde quedó.
  async detenerPresencia(choferId: string) {
    const { error } = await this.client
      .from('chofer_sesiones')
      .update({ last_seen_at: null, updated_at: new Date().toISOString() })
      .eq('chofer_id', choferId);
    if (error) this.logger.warn(`No se pudo detener la presencia: ${error.message}`);
    return { ok: true };
  }
}
