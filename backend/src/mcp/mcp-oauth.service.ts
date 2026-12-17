import { BadRequestException, ForbiddenException, HttpException, Injectable, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { createHash, randomBytes, timingSafeEqual } from 'crypto';
import { SupabaseService } from '../supabase/supabase.service';
import { Acceso, armarAcceso, herramientasDe, puedeConectar, soloCotizacionesDe, TEXTO_HERRAMIENTA } from './mcp.acceso';
import {
  ALCANCE,
  GRACIA_RENOVACION_MS,
  VIDA_ACCESO_MS,
  VIDA_CODIGO_MS,
  VIDA_RENOVACION_MS,
  clientePermitido,
  nombreCliente,
  origenPublico,
  recursoCorrecto,
  retornoPermitido,
  urlConector,
} from './mcp.config';

/* ============================================================================
   Conector de Claude · autorización (OAuth 2.1 con PKCE)  (2026-12-17)
   ----------------------------------------------------------------------------
   Recorrido:
     1. Claude llama al conector sin token → 401 con la dirección de los metadatos.
     2. Abre en el navegador /conector-claude/autorizar de la plataforma. La
        persona entra con su usuario de siempre y aprueba.
     3. La plataforma entrega un código de un solo uso a Claude, que lo canjea
        (demostrando con PKCE que fue quien lo pidió) por sus tokens.

   Los tokens son propios, no los de Supabase: sirven únicamente para las
   consultas del conector. Con el de Supabase, Claude podría llamar a todo el
   backend —emitir facturas incluido— en nombre de la persona.
============================================================================ */

const huella = (v: string) => createHash('sha256').update(v).digest('hex');
const secreto = (prefijo: string) => `${prefijo}_${randomBytes(32).toString('base64url')}`;
const enMs = (ms: number) => new Date(Date.now() + ms).toISOString();
const vencida = (iso: any) => !(new Date(iso).getTime() > Date.now());

const MIGRACION = 'Falta aplicar la migración 20261217_conector_claude.sql en Supabase.';
const faltaTabla = (e: any) => /mcp_(conexiones|credenciales)|PGRST205|42P01/i.test(`${e?.code} ${e?.message}`);

/** Error con el formato que exige OAuth (RFC 6749, 5.2). */
export function errorOauth(error: string, descripcion: string, estado = 400) {
  return new HttpException({ error, error_description: descripcion }, estado);
}

/** base64url(SHA-256(verificador)) === reto, sin filtrar por tiempo. */
export function pkceCorrecto(verificador: unknown, reto: string): boolean {
  const v = String(verificador ?? '');
  if (!/^[A-Za-z0-9\-._~]{43,128}$/.test(v)) return false;
  const a = Buffer.from(createHash('sha256').update(v).digest('base64url'));
  const b = Buffer.from(String(reto));
  return a.length === b.length && timingSafeEqual(a, b);
}

export type SolicitudOauth = {
  response_type?: string;
  client_id?: string;
  redirect_uri?: string;
  code_challenge?: string;
  code_challenge_method?: string;
  state?: string;
  scope?: string;
  resource?: string;
};

@Injectable()
export class McpOauthService {
  private readonly logger = new Logger('ConectorClaude');
  private readonly usoAnotado = new Map<string, number>();

  constructor(private supabase: SupabaseService) {}

  private get db() {
    return this.supabase.getClient();
  }

  private fallo(error: any): never {
    if (faltaTabla(error)) throw new ServiceUnavailableException(MIGRACION);
    this.logger.error(`Base de datos: ${error?.message || error}`);
    throw new ServiceUnavailableException('No se pudo completar la operación. Intenta de nuevo.');
  }

  /* ── Personas ─────────────────────────────────────────────────────────── */

  /** Perfil y permisos vigentes, o null si ya no tiene usuario o está bloqueada. */
  async accesoDe(usuarioId: string): Promise<Acceso | null> {
    const { data: perfil, error } = await this.db
      .from('profiles')
      .select('id, email, nombre, rol, permission_profile_id, bloqueado')
      .eq('id', usuarioId)
      .maybeSingle();
    if (error) this.fallo(error);
    if (!perfil || (perfil as any).bloqueado) return null;
    let permisos: any = null;
    if ((perfil as any).permission_profile_id) {
      const { data: asignado, error: e2 } = await this.db
        .from('permission_profiles')
        .select('permisos')
        .eq('id', (perfil as any).permission_profile_id)
        .maybeSingle();
      // Sin saber su perfil no se adivina por el rol: podría ver de más.
      if (e2) this.fallo(e2);
      permisos = (asignado as any)?.permisos ?? null;
    }
    return armarAcceso(perfil, permisos);
  }

  private async accesoConPermiso(usuarioId: string): Promise<Acceso> {
    const acceso = await this.accesoDe(usuarioId);
    if (!acceso || !puedeConectar(acceso)) {
      throw new ForbiddenException('Tu usuario no tiene habilitado el conector de Claude. Pídele a administración que lo agregue a tu perfil de permisos.');
    }
    return acceso;
  }

  /* ── Paso 2: la persona autoriza ──────────────────────────────────────── */

  /** Revisa la solicitud. Sin retorno válido nunca se redirige a ninguna parte. */
  validarSolicitud(s: SolicitudOauth): void {
    if (!clientePermitido(s?.client_id) || !retornoPermitido(s?.redirect_uri)) {
      throw new BadRequestException('Esta solicitud no viene de Claude. Vuelve a Claude y conecta Amsodent desde ahí.');
    }
    if (s.response_type !== 'code' || s.code_challenge_method !== 'S256' || !/^[A-Za-z0-9\-_]{43}$/.test(String(s.code_challenge || ''))) {
      throw new BadRequestException('La solicitud de Claude llegó incompleta. Vuelve a Claude e inténtalo otra vez.');
    }
    if (!recursoCorrecto(s.resource)) {
      throw new BadRequestException(`La solicitud es para otra dirección. En Claude, el conector debe usar ${urlConector()}`);
    }
  }

  async describirSolicitud(usuarioId: string, s: SolicitudOauth) {
    this.validarSolicitud(s);
    const acceso = await this.accesoDe(usuarioId);
    return {
      aplicacion: nombreCliente(String(s.redirect_uri)),
      habilitado: Boolean(acceso && puedeConectar(acceso)),
      ...(acceso ? this.resumenAcceso(acceso) : { puede_consultar: [], solo_propias: false }),
    };
  }

  private resumenAcceso(acceso: Acceso) {
    return {
      puede_consultar: herramientasDe(acceso).map((h) => TEXTO_HERRAMIENTA[h]).filter(Boolean),
      solo_propias: soloCotizacionesDe(acceso) !== null,
    };
  }

  /** Dirección a la que vuelve el navegador, con el código o con el rechazo. */
  async autorizar(usuarioId: string, s: SolicitudOauth, aprueba: boolean): Promise<{ redirigir_a: string }> {
    this.validarSolicitud(s);
    const destino = new URL(String(s.redirect_uri));
    if (s.state != null) destino.searchParams.set('state', String(s.state));
    destino.searchParams.set('iss', origenPublico());
    if (!aprueba) {
      destino.searchParams.set('error', 'access_denied');
      return { redirigir_a: destino.toString() };
    }

    const acceso = await this.accesoConPermiso(usuarioId);
    const codigo = secreto('amsc');
    const { error } = await this.db.from('mcp_credenciales').insert({
      huella: huella(codigo),
      tipo: 'codigo',
      expira_at: enMs(VIDA_CODIGO_MS),
      datos: {
        usuario_id: acceso.usuarioId,
        usuario_email: acceso.email,
        client_id: s.client_id,
        redirect_uri: s.redirect_uri,
        code_challenge: s.code_challenge,
      },
    });
    if (error) this.fallo(error);
    destino.searchParams.set('code', codigo);
    return { redirigir_a: destino.toString() };
  }

  /* ── Paso 3: Claude canjea y renueva ──────────────────────────────────── */

  async token(body: Record<string, any>) {
    if (!recursoCorrecto(body?.resource)) throw errorOauth('invalid_target', 'El token se pidió para otro servidor.');
    if (body?.grant_type === 'authorization_code') return this.canjearCodigo(body);
    if (body?.grant_type === 'refresh_token') return this.renovar(body);
    throw errorOauth('unsupported_grant_type', 'Solo se acepta authorization_code o refresh_token.');
  }

  private async buscar(tipo: 'codigo' | 'acceso' | 'renovacion', valor: unknown): Promise<any | null> {
    const texto = String(valor ?? '');
    if (!texto || texto.length > 200) return null;
    const { data, error } = await this.db
      .from('mcp_credenciales')
      .select('huella, tipo, conexion_id, datos, expira_at, usada_at')
      .eq('huella', huella(texto))
      .eq('tipo', tipo)
      .maybeSingle();
    if (error) this.fallo(error);
    return data || null;
  }

  /** Marca como usada solo si nadie lo hizo antes: dos canjes a la vez, uno gana. */
  private async consumir(h: string, cambios: Record<string, any> = {}): Promise<boolean> {
    const { data, error } = await this.db
      .from('mcp_credenciales')
      .update({ ...cambios, usada_at: new Date().toISOString() })
      .eq('huella', h)
      .is('usada_at', null)
      .select('huella');
    if (error) this.fallo(error);
    return (data || []).length === 1;
  }

  private async canjearCodigo(body: Record<string, any>) {
    const invalido = () => errorOauth('invalid_grant', 'El código no es válido o ya venció. Vuelve a conectar Amsodent desde Claude.');
    const fila = await this.buscar('codigo', body.code);
    if (!fila) throw invalido();
    if (fila.usada_at) {
      // Un código repetido puede ser una copia robada: se corta lo que se entregó con él.
      if (fila.conexion_id) await this.cortar(fila.conexion_id, 'sistema', 'Se intentó usar dos veces el mismo código de autorización.');
      throw invalido();
    }
    const d = fila.datos || {};
    if (vencida(fila.expira_at) || d.client_id !== body.client_id || d.redirect_uri !== body.redirect_uri || !pkceCorrecto(body.code_verifier, d.code_challenge)) {
      throw invalido();
    }
    const acceso = await this.accesoDe(d.usuario_id);
    if (!acceso || !puedeConectar(acceso)) throw invalido();

    const { data: conexion, error } = await this.db
      .from('mcp_conexiones')
      .insert({
        usuario_id: acceso.usuarioId,
        usuario_email: acceso.email,
        cliente_id: String(d.client_id),
        cliente_nombre: nombreCliente(String(d.redirect_uri)),
      })
      .select('id')
      .single();
    if (error || !conexion) this.fallo(error);
    const id = (conexion as any).id as string;
    if (!(await this.consumir(fila.huella, { conexion_id: id }))) {
      await this.cortar(id, 'sistema', 'El código de autorización ya se había usado.');
      throw invalido();
    }
    void this.limpiarVencidas();
    return this.emitir(id);
  }

  private async renovar(body: Record<string, any>) {
    const invalido = () => errorOauth('invalid_grant', 'La conexión venció o fue desconectada. Vuelve a conectar Amsodent desde Claude.');
    const fila = await this.buscar('renovacion', body.refresh_token);
    if (!fila || vencida(fila.expira_at)) throw invalido();
    const conexion = await this.conexionViva(fila.conexion_id);
    if (!conexion || conexion.cliente_id !== body.client_id) throw invalido();

    const usada = fila.usada_at || !(await this.consumir(fila.huella));
    if (usada) {
      const hace = fila.usada_at ? Date.now() - new Date(fila.usada_at).getTime() : 0;
      if (hace > GRACIA_RENOVACION_MS) {
        await this.cortar(conexion.id, 'sistema', 'Se reutilizó un token de renovación antiguo.');
        throw invalido();
      }
    }
    const acceso = await this.accesoDe(conexion.usuario_id);
    if (!acceso || !puedeConectar(acceso)) throw invalido();
    return this.emitir(conexion.id);
  }

  private async emitir(conexionId: string) {
    const acceso = secreto('amsa');
    const renovacion = secreto('amsr');
    const { error } = await this.db.from('mcp_credenciales').insert([
      { huella: huella(acceso), tipo: 'acceso', conexion_id: conexionId, expira_at: enMs(VIDA_ACCESO_MS) },
      { huella: huella(renovacion), tipo: 'renovacion', conexion_id: conexionId, expira_at: enMs(VIDA_RENOVACION_MS) },
    ]);
    if (error) this.fallo(error);
    return {
      access_token: acceso,
      token_type: 'Bearer',
      expires_in: Math.floor(VIDA_ACCESO_MS / 1000),
      refresh_token: renovacion,
      scope: ALCANCE,
    };
  }

  /* ── Cada consulta ────────────────────────────────────────────────────── */

  private async conexionViva(id: string | null): Promise<any | null> {
    if (!id) return null;
    const { data, error } = await this.db
      .from('mcp_conexiones')
      .select('id, usuario_id, cliente_id, cliente_nombre, revocada_at')
      .eq('id', id)
      .maybeSingle();
    if (error) this.fallo(error);
    return data && !(data as any).revocada_at ? data : null;
  }

  /** Quién llama con este token. Se relee en cada consulta: quitar un permiso,
      bloquear a alguien o desconectarlo rige de inmediato. */
  async verificar(token: string): Promise<{ acceso: Acceso; conexionId: string; clienteId: string } | null> {
    const fila = await this.buscar('acceso', token);
    if (!fila || vencida(fila.expira_at)) return null;
    const conexion = await this.conexionViva(fila.conexion_id);
    if (!conexion) return null;
    const acceso = await this.accesoDe(conexion.usuario_id);
    if (!acceso || !puedeConectar(acceso)) return null;
    this.anotarUso(conexion.id);
    return { acceso, conexionId: conexion.id, clienteId: conexion.cliente_id };
  }

  /** Último uso, a lo más una escritura por minuto y conexión. */
  private anotarUso(id: string) {
    const ahora = Date.now();
    if (ahora - (this.usoAnotado.get(id) || 0) < 60_000) return;
    if (this.usoAnotado.size > 1000) this.usoAnotado.clear();
    this.usoAnotado.set(id, ahora);
    void this.db
      .from('mcp_conexiones')
      .update({ ultimo_uso_at: new Date(ahora).toISOString() })
      .eq('id', id)
      .then(({ error }) => {
        if (error) this.logger.warn(`No se anotó el uso de la conexión: ${error.message}`);
      });
  }

  /* ── Desconectar ──────────────────────────────────────────────────────── */

  private async cortar(id: string, por: string, motivo: string | null) {
    const { error } = await this.db
      .from('mcp_conexiones')
      .update({ revocada_at: new Date().toISOString(), revocada_por: por, revocada_motivo: motivo })
      .eq('id', id)
      .is('revocada_at', null);
    if (error) this.fallo(error);
  }

  /** RFC 7009: al quitar el conector, Claude avisa. Responde igual exista o no. */
  async revocarToken(token: unknown): Promise<void> {
    const fila = (await this.buscar('renovacion', token)) || (await this.buscar('acceso', token));
    if (fila?.conexion_id) await this.cortar(fila.conexion_id, 'claude', 'Desconectado desde Claude.');
  }

  async estado(usuarioId: string) {
    const acceso = await this.accesoDe(usuarioId);
    if (!acceso) throw new ForbiddenException('Tu usuario no está activo.');
    let q = this.db
      .from('mcp_conexiones')
      .select('id, usuario_id, usuario_email, cliente_nombre, creada_at, ultimo_uso_at')
      .is('revocada_at', null)
      .order('creada_at', { ascending: false })
      .limit(500);
    if (!acceso.esAdmin) q = q.eq('usuario_id', acceso.usuarioId);
    const { data, error } = await q;
    const base = { url: urlConector(), habilitado: puedeConectar(acceso), es_admin: acceso.esAdmin, ...this.resumenAcceso(acceso) };
    if (error) {
      if (faltaTabla(error)) return { ...base, listo: false, mensaje: MIGRACION, conexiones: [] };
      this.fallo(error);
    }
    return {
      ...base,
      listo: true,
      conexiones: (data || []).map(({ usuario_id, ...c }: any) => ({ ...c, propia: usuario_id === acceso.usuarioId })),
    };
  }

  async desconectar(usuarioId: string, id: string) {
    const acceso = await this.accesoDe(usuarioId);
    if (!acceso) throw new ForbiddenException('Tu usuario no está activo.');
    const conexion = /^[0-9a-f-]{36}$/i.test(id) ? await this.conexionViva(id) : null;
    if (!conexion || (conexion.usuario_id !== acceso.usuarioId && !acceso.esAdmin)) {
      throw new NotFoundException('Esa conexión no existe o ya estaba desconectada.');
    }
    await this.cortar(id, acceso.email, 'Desconectada desde la plataforma.');
    return { desconectada: true };
  }

  /** Borra lo vencido hace más de un día (antes sirve para detectar reutilización). */
  private async limpiarVencidas() {
    const { error } = await this.db.from('mcp_credenciales').delete().lt('expira_at', enMs(-24 * 60 * 60_000));
    if (error) this.logger.warn(`No se limpiaron credenciales vencidas: ${error.message}`);
  }
}
