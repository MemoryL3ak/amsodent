import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';
import { esRolAdmin, permisosDeUsuario } from '../auth/permisos';
import { esAbierta, puedeVer, sinTabla, MIGRACION_POSTVENTA, UsuarioPv } from '../postventa/postventa.reglas';

/* ── Despacho Post Venta desde un ticket (2026-12-10) ────────────────────────
   Pedido de Ariel (punto 14): «Permitir agregar más de un despacho a una
   misma guía de despacho. Permitir agregar nota y agregar check "Post Venta".
   Adicionalmente este nuevo despacho se puede agregar mediante ticket post
   venta».

   Desde una solicitud de Postventa se elige una guía de despacho de su
   cotización y se pide un despacho nuevo (re-envío, cambio, faltante…) con
   su nota. Queda en «Por despachar» de Despachos y Choferes, marcado «Post
   Venta» y con el N° de solicitud, hasta que alguien le asigna chofer (ahí
   pasa a ser un viaje). En la bitácora de la solicitud queda un comentario
   interno.

   Quién puede: quien ve la solicitud (las mismas reglas de Postventa:
   responsable, quien la registró, administración o «Ver todas las
   cotizaciones») y solo mientras está abierta.

   Tabla despachos_adicionales (migración
   20261210_despachos_proveedores_postventa.sql): sin ella, se avisa. */

/* (2026-12-10) Tipo de despacho y N° de seguimiento (migración
   20261211_despachos_adicionales_transporte.sql). Pedido de Ariel: «permitir
   agregar el tipo de despacho (interno, starken, etc) y el número de
   tracking». Solo el interno espera chofer en «Por despachar»; los externos
   quedan registrados con su N° de seguimiento (que se puede agregar después). */
export const EMPRESAS_DESPACHO_PV = ['Despacho interno', 'Starken', 'Blue Express', 'Entrega inmediata', 'Otro'] as const;
export const INTERNO = 'Despacho interno';
const SIN_SEGUIMIENTO = ['despacho interno', 'entrega inmediata'];
export const MIGRACION_TRANSPORTE =
  'Falta aplicar la migración 20261211_despachos_adicionales_transporte.sql en Supabase: sin ella el despacho Post Venta solo puede ser interno.';

/** Empresa elegida (de la lista; por omisión, despacho interno). NULL guardado = interno. */
export function empresaDespachoPv(v: any): string {
  const t = String(v ?? '').trim().toLowerCase();
  if (!t) return INTERNO;
  const e = EMPRESAS_DESPACHO_PV.find((x) => x.toLowerCase() === t);
  if (!e) throw new BadRequestException(`Tipo de despacho no válido: «${String(v).slice(0, 40)}».`);
  return e;
}

export function esDespachoInterno(empresa: any): boolean {
  return !String(empresa ?? '').trim() || String(empresa).trim().toLowerCase() === 'despacho interno';
}

/** N° de seguimiento: solo para transportes que lo tienen. */
export function seguimientoPv(empresa: string, v: any): string | null {
  if (SIN_SEGUIMIENTO.includes(String(empresa).toLowerCase())) return null;
  const t = String(v ?? '').trim().slice(0, 80);
  return t || null;
}

export const MIGRACION_ADICIONALES =
  'Falta aplicar la migración 20261210_despachos_proveedores_postventa.sql en Supabase: sin ella no se pueden pedir despachos Post Venta.';
const NOTA_MAX = 1000;

type UsuarioCtx = UsuarioPv & { nombre: string };

const faltaColumna = (e: any) => /^(42703|PGRST204)$/.test(String(e?.code || '')) || /empresa_despacho|n_seguimiento|schema cache|could not find/i.test(String(e?.message || ''));

/** Estado del despacho pedido, en palabras corrientes (función pura). */
export function estadoDespachoAdicional(
  a: { viaje_id?: string | null; descartado_at?: string | null; empresa_despacho?: string | null; n_seguimiento?: string | null },
  viaje?: { estado?: string | null } | null,
): string {
  if (a?.descartado_at && !a?.viaje_id) return 'Quitado del listado';
  // Transporte externo: no pasa por choferes.
  if (!esDespachoInterno(a?.empresa_despacho)) {
    if (String(a?.empresa_despacho).trim().toLowerCase() === 'entrega inmediata') return 'Entrega inmediata';
    return a?.n_seguimiento ? 'Enviado' : 'Falta N° de seguimiento';
  }
  if (!a?.viaje_id) return 'Por despachar';
  return String(viaje?.estado || 'Asignado');
}

@Injectable()
export class DespachosPostventaService {
  private readonly logger = new Logger(DespachosPostventaService.name);

  constructor(private supabase: SupabaseService) {}

  private get db() {
    return this.supabase.getClient();
  }

  /* El usuario interno con sus permisos (mismo cálculo que Postventa). */
  async usuario(req: any): Promise<UsuarioCtx> {
    const u = req?.user;
    if (!u?.id) throw new ForbiddenException('Sesión inválida.');
    const { data: perfil } = await this.db.from('profiles').select('email, nombre, rol, permission_profile_id').eq('id', u.id).maybeSingle();
    if (!perfil) throw new ForbiddenException('Tu cuenta no está registrada en la plataforma.');
    const rol = String((perfil as any).rol || '').trim().toLowerCase();
    let permisosPerfil: any = null;
    if ((perfil as any).permission_profile_id) {
      const { data: asignado } = await this.db.from('permission_profiles').select('permisos').eq('id', (perfil as any).permission_profile_id).maybeSingle();
      permisosPerfil = (asignado as any)?.permisos ?? null;
    }
    const email = String(u.email || (perfil as any).email || '').trim().toLowerCase();
    return {
      email,
      nombre: String((perfil as any).nombre || '').trim() || email,
      esAdmin: esRolAdmin(rol),
      permisos: permisosDeUsuario(rol, permisosPerfil, email),
    };
  }

  private async solicitud(id: number, u: UsuarioCtx): Promise<any> {
    const { data, error } = await this.db.from('postventa_solicitudes').select('*').eq('id', Number(id)).maybeSingle();
    if (error) throw new BadRequestException(sinTabla(error) ? MIGRACION_POSTVENTA : error.message);
    if (!data) throw new NotFoundException('Esa solicitud de postventa no existe.');
    if (!puedeVer(data as any, u)) throw new ForbiddenException('Esa solicitud es de otro vendedor: solo la ven su responsable, quien la registró y administración.');
    return data;
  }

  /* Guías de despacho de la cotización de la solicitud (más la guía afectada, si es una). */
  private async guiasDe(sol: any): Promise<any[]> {
    const filtros: string[] = [];
    if (sol.licitacion_id != null) filtros.push(`licitacion_id.eq.${Number(sol.licitacion_id)}`);
    if (sol.documento_id != null) filtros.push(`id.eq.${Number(sol.documento_id)}`);
    if (!filtros.length) return [];
    const { data, error } = await this.db
      .from('licitacion_documentos')
      .select('id, licitacion_id, tipo, numero, n_seguimiento, empresa_despacho, fecha_oc, created_at')
      .eq('tipo', 'guia_despacho')
      .or(filtros.join(','))
      .order('id', { ascending: true })
      .limit(100);
    if (error) throw new BadRequestException(error.message);
    return (data || []) as any[];
  }

  /** Lo que muestra la ventana: guías elegibles y los despachos ya pedidos en esta solicitud. */
  async opciones(solicitudId: number, req: any) {
    const u = await this.usuario(req);
    const sol = await this.solicitud(solicitudId, u);
    const guias = await this.guiasDe(sol);
    const docIds = guias.map((g) => Number(g.id));

    // Viajes por guía (cuántos despachos ya tiene cada una).
    const porGuia = new Map<number, number>();
    if (docIds.length) {
      const { data: viajes } = await this.db.from('viajes').select('licitacion_documento_id, estado').in('licitacion_documento_id', docIds).neq('estado', 'Cancelado');
      for (const v of (viajes || []) as any[]) porGuia.set(Number(v.licitacion_documento_id), (porGuia.get(Number(v.licitacion_documento_id)) || 0) + 1);
    }

    const { data: pedidos, error } = await this.db
      .from('despachos_adicionales')
      .select('*')
      .eq('postventa_solicitud_id', Number(solicitudId))
      .order('id', { ascending: true })
      .limit(100);
    const listo = !(error && sinTabla(error));
    if (error && !sinTabla(error)) throw new BadRequestException(error.message);

    const viajeIds = ((pedidos || []) as any[]).map((a) => a.viaje_id).filter(Boolean);
    const viajes = new Map<string, any>();
    if (viajeIds.length) {
      const { data } = await this.db.from('viajes').select('id, estado, chofer_id, entregado_at').in('id', viajeIds);
      const choferIds = [...new Set(((data || []) as any[]).map((v) => v.chofer_id).filter(Boolean))];
      const { data: chs } = choferIds.length ? await this.db.from('choferes').select('id, nombre').in('id', choferIds) : { data: [] as any[] };
      const nombre = new Map(((chs || []) as any[]).map((c) => [c.id, c.nombre]));
      for (const v of (data || []) as any[]) viajes.set(String(v.id), { ...v, chofer_nombre: nombre.get(v.chofer_id) || null });
    }
    const guiaPorId = new Map(guias.map((g) => [Number(g.id), g]));

    return {
      listo,
      mensaje: listo ? null : MIGRACION_ADICIONALES,
      abierta: esAbierta(sol.estado),
      guias: guias.map((g) => ({
        documento_id: Number(g.id),
        numero_guia: g.numero || null,
        numero_amso: g.n_seguimiento || null,
        empresa_despacho: g.empresa_despacho || null,
        fecha: String(g.fecha_oc || g.created_at || '').slice(0, 10) || null,
        despachos: porGuia.get(Number(g.id)) || 0,
      })),
      despachos: ((pedidos || []) as any[]).map((a) => {
        const v = a.viaje_id ? viajes.get(String(a.viaje_id)) : null;
        const g: any = guiaPorId.get(Number(a.documento_id)) || {};
        return {
          id: Number(a.id),
          documento_id: Number(a.documento_id),
          numero_guia: g.numero || null,
          numero_amso: g.n_seguimiento || null,
          nota: a.nota || null,
          created_at: a.created_at || null,
          creado_por: a.creado_por || null,
          estado: estadoDespachoAdicional(a, v),
          empresa_despacho: a.empresa_despacho || INTERNO,
          n_seguimiento: a.n_seguimiento || null,
          interno: esDespachoInterno(a.empresa_despacho),
          chofer_nombre: v?.chofer_nombre || null,
          entregado_at: v?.entregado_at || null,
        };
      }),
    };
  }

  /** Pide un despacho Post Venta sobre una guía de la solicitud. */
  async crear(solicitudId: number, req: any, body: any) {
    const u = await this.usuario(req);
    const sol = await this.solicitud(solicitudId, u);
    if (!esAbierta(sol.estado)) throw new BadRequestException('La solicitud está cerrada: reábrela para pedir un despacho.');
    const docId = Number(body?.documento_id) || 0;
    const nota = String(body?.nota ?? '').trim().slice(0, NOTA_MAX);
    if (!docId) throw new BadRequestException('Elige la guía de despacho.');
    if (nota.length < 3) throw new BadRequestException('Escribe una nota para el despacho (qué se envía o por qué).');
    const guia = (await this.guiasDe(sol)).find((g) => Number(g.id) === docId);
    if (!guia) throw new BadRequestException('Esa guía no es de la cotización de esta solicitud.');
    const empresa = empresaDespachoPv(body?.empresa_despacho);
    const seguimiento = seguimientoPv(empresa, body?.n_seguimiento);
    const interno = esDespachoInterno(empresa);

    const base = {
      documento_id: docId,
      nota,
      post_venta: true,
      postventa_solicitud_id: Number(sol.id),
      creado_por: u.email || null,
    };
    let { data: nuevo, error } = await this.db
      .from('despachos_adicionales')
      .insert({ ...base, empresa_despacho: empresa, n_seguimiento: seguimiento })
      .select('*')
      .single();
    // Sin la migración del transporte: el interno se guarda igual (NULL = interno); el externo, no.
    if (error && faltaColumna(error)) {
      if (!interno) throw new BadRequestException(MIGRACION_TRANSPORTE);
      ({ data: nuevo, error } = await this.db.from('despachos_adicionales').insert(base).select('*').single());
    }
    if (error) throw new BadRequestException(sinTabla(error) ? MIGRACION_ADICIONALES : error.message);

    // Bitácora de la solicitud: comentario interno (best-effort).
    const numero = guia.n_seguimiento || guia.numero || docId;
    try {
      const { error: eG } = await this.db.from('postventa_gestiones').insert({
        solicitud_id: Number(sol.id),
        tipo: 'comentario',
        detalle: (interno
          ? `Se pidió un despacho Post Venta de la guía ${numero} (despacho interno: queda en «Por despachar» de Despachos y Choferes). Nota: ${nota}`
          : `Se registró un despacho Post Venta de la guía ${numero} por ${empresa}${seguimiento ? ` (N° de seguimiento ${seguimiento})` : ' (sin N° de seguimiento todavía)'}. Nota: ${nota}`
        ).slice(0, 1500),
        visible_cliente: false,
        usuario_email: u.email || null,
        usuario_nombre: u.nombre || null,
      });
      if (eG) throw eG;
      await this.db.from('postventa_solicitudes').update({ updated_at: new Date().toISOString() }).eq('id', Number(sol.id));
    } catch (e: any) {
      this.logger.warn(`Postventa ${sol.id}: el despacho ${nuevo?.id} quedó creado pero no se anotó en la bitácora: ${e?.message || e}`);
    }
    this.logger.log(`Postventa ${sol.id}: despacho Post Venta ${nuevo?.id} (${empresa}) sobre la guía ${docId} pedido por ${u.email}`);
    return { ok: true, id: Number(nuevo!.id), empresa_despacho: empresa, n_seguimiento: seguimiento, interno };
  }

  /** N° de seguimiento (y/o transporte) de un despacho externo ya registrado: suele llegar después. */
  async actualizarSeguimiento(solicitudId: number, despachoId: number, req: any, body: any) {
    const u = await this.usuario(req);
    const sol = await this.solicitud(solicitudId, u);
    const { data: a, error } = await this.db.from('despachos_adicionales').select('*').eq('id', Number(despachoId)).maybeSingle();
    if (error) throw new BadRequestException(sinTabla(error) ? MIGRACION_ADICIONALES : error.message);
    if (!a || Number(a.postventa_solicitud_id) !== Number(sol.id)) throw new NotFoundException('Ese despacho no es de esta solicitud.');
    if (!('empresa_despacho' in a)) throw new BadRequestException(MIGRACION_TRANSPORTE);
    if (esDespachoInterno(a.empresa_despacho)) throw new BadRequestException('Es un despacho interno: no lleva N° de seguimiento (lo hace un chofer propio).');
    const empresa = body?.empresa_despacho !== undefined ? empresaDespachoPv(body.empresa_despacho) : String(a.empresa_despacho);
    if (esDespachoInterno(empresa)) throw new BadRequestException('Un despacho externo no se puede pasar a interno: pide uno nuevo desde la solicitud.');
    const seguimiento = seguimientoPv(empresa, body?.n_seguimiento);
    const { error: eU } = await this.db.from('despachos_adicionales').update({ empresa_despacho: empresa, n_seguimiento: seguimiento }).eq('id', Number(a.id));
    if (eU) throw new BadRequestException(eU.message);
    try {
      await this.db.from('postventa_gestiones').insert({
        solicitud_id: Number(sol.id),
        tipo: 'comentario',
        detalle: `Despacho Post Venta por ${empresa}: ${seguimiento ? `N° de seguimiento ${seguimiento}` : 'se quitó el N° de seguimiento'}.`,
        visible_cliente: false,
        usuario_email: u.email || null,
        usuario_nombre: u.nombre || null,
      });
      await this.db.from('postventa_solicitudes').update({ updated_at: new Date().toISOString() }).eq('id', Number(sol.id));
    } catch {
      /* la bitácora es best-effort */
    }
    return { ok: true, empresa_despacho: empresa, n_seguimiento: seguimiento };
  }
}
