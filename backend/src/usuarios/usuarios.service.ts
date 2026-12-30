import { Injectable, BadRequestException, Logger } from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';
import { olvidarBloqueados } from '../auth/bloqueados';
import { olvidarPerfil } from '../auth/perfil-requerido';
import { esSoloCalendario } from '../auth/solo-calendario';

@Injectable()
export class UsuariosService {
  private readonly logger = new Logger('UsuariosService');

  constructor(private supabase: SupabaseService) {}

  async getProfiles(todos = false) {
    const { data, error } = await this.supabase.getClient()
      .from('profiles')
      .select('*')
      .order('nombre', { ascending: true });
    if (error) throw new BadRequestException(error.message);
    return todos ? data : (data || []).filter((p: any) => !esSoloCalendario(p?.rol));
  }

  // Resuelve perfiles por correo. Desde el 2026-09-10 también matchea el
  // correo alterno (profiles.email_alterno): una persona con dos casillas
  // (ej: Jeremías con jer.consorcio@gmail.com y jer.alarcon@amsodentmedical.cl)
  // resuelve al mismo perfil por cualquiera de las dos. Cada perfil se
  // devuelve BAJO EL CORREO CONSULTADO, así los mapas del frontend
  // (email → nombre) funcionan sin cambios.
  async getProfilesByEmails(emails: string[]) {
    const lista = (emails || [])
      .map((e) => String(e || '').trim().toLowerCase())
      .filter(Boolean);
    if (!lista.length) return [];

    const inVals = lista.map((e) => `"${e}"`).join(',');
    let res: { data: any[] | null; error: any } = await this.supabase.getClient()
      .from('profiles')
      .select('email,nombre,rol,avatar_url,email_alterno')
      .or(`email.in.(${inVals}),email_alterno.in.(${inVals})`);

    // Migración 20260910_profiles_email_alterno pendiente: solo por email.
    if (res.error && /email_alterno/i.test(res.error.message || '')) {
      res = await this.supabase.getClient()
        .from('profiles')
        .select('email,nombre,rol,avatar_url')
        .in('email', lista);
    }
    const { data, error } = res;
    if (error) throw new BadRequestException(error.message);

    const out: any[] = [];
    for (const p of (data || []) as any[]) {
      const propios = new Set(
        [String(p.email || '').toLowerCase(), String(p.email_alterno || '').toLowerCase()].filter(Boolean),
      );
      for (const e of lista) {
        if (propios.has(e)) out.push({ ...p, email: e });
      }
    }
    return out;
  }

  async getProfilesByIds(ids: string[]) {
    const { data, error } = await this.supabase.getClient()
      .from('profiles')
      .select('id,nombre,email')
      .in('id', ids);
    if (error) throw new BadRequestException(error.message);
    return data;
  }

  async updateProfile(id: string, body: Record<string, any>, actorEmail?: string) {
    // Whitelist de campos (contención auditoría 2026-09-04): solo lo que la
    // pantalla de usuarios edita. Nada de mass assignment sobre profiles.
    const PERMITIDOS = ['nombre', 'rol', 'permission_profile_id', 'avatar_url', 'email_alterno'];
    const patch: Record<string, any> = {};
    for (const k of PERMITIDOS) if (body?.[k] !== undefined) patch[k] = body[k];
    if (patch.email_alterno !== undefined) {
      const e = String(patch.email_alterno || '').trim().toLowerCase();
      if (e && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) {
        throw new BadRequestException('El correo alterno no es un email válido.');
      }
      patch.email_alterno = e || null;
    }
    // (2026-12-30) «Solo calendario» no combina con un perfil de permisos.
    if (esSoloCalendario(patch.rol)) patch.permission_profile_id = null;

    const client = this.supabase.getClient();

    /* (2026-10-22) Cambio del correo de acceso. Hasta ahora era de solo
       lectura: la única salida era borrar la cuenta y crearla de nuevo,
       perdiendo perfil, foto y oficinas. Auth es la fuente de verdad del
       login, así que se cambia primero ahí (confirmado, sin correo de
       verificación) y después se refleja en profiles. No puede quedar vacío:
       es el identificador con el que la persona entra. */
    let emailAnterior: string | null = null;
    if (body?.email !== undefined) {
      const nuevo = String(body.email || '').trim().toLowerCase();
      if (!nuevo) {
        throw new BadRequestException(
          'El correo de acceso no puede quedar vacío: es con el que la persona inicia sesión. Reemplázalo por otro.',
        );
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nuevo)) {
        throw new BadRequestException('El correo de acceso no es un email válido.');
      }
      const { data: actual, error: errActual } = await client
        .from('profiles')
        .select('*')
        .eq('id', id)
        .maybeSingle();
      if (errActual) throw new BadRequestException(errActual.message);
      if (!actual) throw new BadRequestException('Usuario no encontrado.');

      const previo = String(actual.email || '').trim().toLowerCase();
      if (previo !== nuevo) {
        const alterno = patch.email_alterno !== undefined
          ? patch.email_alterno
          : String(actual.email_alterno || '').trim().toLowerCase() || null;
        if (alterno && alterno === nuevo) {
          throw new BadRequestException('El correo alterno no puede ser el mismo que el de acceso.');
        }
        if (await this.correoEnUsoPorOtro(nuevo, id)) {
          throw new BadRequestException('Ya existe otro usuario con ese correo (como acceso o como alterno).');
        }
        const { error: errAuth } = await client.auth.admin.updateUserById(id, {
          email: nuevo,
          email_confirm: true,
        } as any);
        if (errAuth) {
          const msg = (errAuth.message || '').toLowerCase();
          if (msg.includes('already') || msg.includes('registered') || msg.includes('exists')) {
            throw new BadRequestException('Ya existe una cuenta con ese correo en Supabase Auth.');
          }
          throw new BadRequestException(`No se pudo cambiar el correo de acceso: ${errAuth.message}`);
        }
        patch.email = nuevo;
        emailAnterior = previo || null;
      }
    }

    if (Object.keys(patch).length === 0) {
      throw new BadRequestException('Nada que actualizar.');
    }
    const { data, error } = await client
      .from('profiles')
      .update(patch)
      .eq('id', id)
      .select()
      .single();
    if (error) {
      // Auth ya quedó con el correo nuevo: se devuelve al anterior para no
      // dejar login y perfil desalineados.
      if (emailAnterior && patch.email) {
        await client.auth.admin
          .updateUserById(id, { email: emailAnterior, email_confirm: true } as any)
          .catch(() => undefined);
      }
      throw new BadRequestException(
        /email_alterno/i.test(error.message || '')
          ? 'Falta aplicar la migración 20260910_profiles_email_alterno.sql en Supabase.'
          : error.message,
      );
    }

    // El rol se recuerda unos minutos en el AuthGuard: que el nuevo rija de inmediato.
    if (patch.rol !== undefined) olvidarPerfil(id);

    if (emailAnterior && patch.email) {
      await this.revincularCorreo(emailAnterior, patch.email);
      this.logger.log(
        `Correo de acceso cambiado: ${emailAnterior} → ${patch.email} (por ${actorEmail || 'sistema'})`,
      );
    }
    return data;
  }

  // ¿Otro perfil ya usa ese correo, como acceso o como alterno? Los correos
  // se guardan en minúsculas, así que la comparación exacta basta.
  private async correoEnUsoPorOtro(email: string, id: string): Promise<boolean> {
    const client = this.supabase.getClient();
    let res = await client
      .from('profiles')
      .select('id')
      .neq('id', id)
      .or(`email.eq.${email},email_alterno.eq.${email}`)
      .limit(1);
    // Migración 20260910_profiles_email_alterno pendiente: solo por email.
    if (res.error && /email_alterno/i.test(res.error.message || '')) {
      res = await client.from('profiles').select('id').neq('id', id).eq('email', email).limit(1);
    }
    if (res.error) throw new BadRequestException(res.error.message);
    return (res.data || []).length > 0;
  }

  /* Tablas que apuntan al usuario por su correo como vínculo VIVO (no como
     historial) se mueven al correo nuevo. El historial (bitácora, ventas,
     marcajes…) queda con el correo anterior y se resuelve por email_alterno,
     que para eso existe: por eso la pantalla propone conservar el correo
     anterior como alterno al cambiarlo. Cada paso es best-effort: una tabla
     sin migrar o un choque de unicidad no deben deshacer el cambio. */
  private async revincularCorreo(anterior: string, nuevo: string) {
    const client = this.supabase.getClient();
    const pasos: Array<{ tabla: string; col: string }> = [
      { tabla: 'marcaje_oficina_trabajadores', col: 'trabajador_email' },
      { tabla: 'rrhh_empleados', col: 'email' },
    ];
    for (const p of pasos) {
      try {
        const { error } = await client.from(p.tabla).update({ [p.col]: nuevo }).eq(p.col, anterior);
        if (error) this.logger.warn(`No se pudo re-vincular ${p.tabla}.${p.col}: ${error.message}`);
      } catch (e: any) {
        this.logger.warn(`No se pudo re-vincular ${p.tabla}.${p.col}: ${e?.message || e}`);
      }
    }
  }

  async deleteProfile(id: string) {
    const { error } = await this.supabase.getClient()
      .from('profiles')
      .delete()
      .eq('id', id);
    if (error) throw new BadRequestException(error.message);
    // Sin perfil ya no es del equipo: que el AuthGuard no lo recuerde como válido.
    olvidarPerfil(id);
    return { deleted: true };
  }

  // ── Perfiles de permisos (RBAC configurable) ─────────────────────────────
  async listarPerfiles() {
    const { data, error } = await this.supabase.getClient()
      .from('permission_profiles')
      .select('*')
      .order('nombre', { ascending: true });
    if (error) {
      if ((error.message || '').toLowerCase().includes('permission_profiles')) return [];
      throw new BadRequestException(error.message);
    }
    return data || [];
  }

  async crearPerfil(body: { nombre?: string; descripcion?: string; permisos?: string[] }) {
    const nombre = String(body?.nombre || '').trim();
    if (!nombre) throw new BadRequestException('El nombre del perfil es obligatorio.');
    const { data, error } = await this.supabase.getClient()
      .from('permission_profiles')
      .insert({
        nombre,
        descripcion: String(body?.descripcion || '').trim() || null,
        permisos: Array.isArray(body?.permisos) ? body.permisos : [],
      })
      .select()
      .single();
    if (error) throw new BadRequestException(error.message);
    return data;
  }

  async actualizarPerfil(id: string, body: { nombre?: string; descripcion?: string; permisos?: string[] }) {
    const patch: Record<string, any> = { updated_at: new Date().toISOString() };
    if (body?.nombre !== undefined) patch.nombre = String(body.nombre || '').trim();
    if (body?.descripcion !== undefined) patch.descripcion = String(body.descripcion || '').trim() || null;
    if (body?.permisos !== undefined) patch.permisos = Array.isArray(body.permisos) ? body.permisos : [];
    const { data, error } = await this.supabase.getClient()
      .from('permission_profiles')
      .update(patch)
      .eq('id', id)
      .select()
      .single();
    if (error) throw new BadRequestException(error.message);
    return data;
  }

  async eliminarPerfil(id: string) {
    const { error } = await this.supabase.getClient()
      .from('permission_profiles')
      .delete()
      .eq('id', id);
    if (error) throw new BadRequestException(error.message);
    return { deleted: true };
  }

  // Sube la foto de perfil al bucket público "avatars" y guarda su URL pública
  // en profiles.avatar_url. Devuelve { avatar_url }.
  async subirAvatar(id: string, file: Express.Multer.File) {
    if (!file?.buffer) throw new BadRequestException('Falta el archivo.');
    const client = this.supabase.getClient();
    const ext = (file.originalname.split('.').pop() || 'jpg').toLowerCase();
    const path = `profiles/${id}/${Date.now()}.${ext}`;
    const { error: upErr } = await client.storage
      .from('avatars')
      .upload(path, file.buffer, { contentType: file.mimetype, upsert: true });
    if (upErr) throw new BadRequestException(upErr.message);
    const { data: pub } = client.storage.from('avatars').getPublicUrl(path);
    const avatar_url = pub?.publicUrl || null;
    const { error } = await client
      .from('profiles')
      .update({ avatar_url })
      .eq('id', id);
    if (error) throw new BadRequestException(error.message);
    return { avatar_url };
  }

  // Crea un usuario en Auth (con contraseña temporal) + su perfil. Solo admin.
  // Reemplaza la antigua Edge Function que se llamaba desde el navegador con el
  // service_role expuesto (riesgo de seguridad + CORS). Aquí el service_role
  // vive en el servidor.
  async crearUsuario(body: { email?: string; nombre?: string; rol?: string }) {
    const email = String(body?.email || '').trim().toLowerCase();
    const nombre = String(body?.nombre || '').trim();
    const rol = String(body?.rol || 'ventas').trim() || 'ventas';
    if (!email) throw new BadRequestException('El correo es obligatorio.');
    if (!nombre) throw new BadRequestException('El nombre es obligatorio.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new BadRequestException('El correo no es válido.');
    }

    const client = this.supabase.getClient();
    const password = this.generarPasswordTemporal();

    // 1) Crear el usuario en Auth (email ya confirmado, sin enviar invitación).
    const { data: created, error: createErr } = await client.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { nombre },
    });
    if (createErr) {
      const msg = (createErr.message || '').toLowerCase();
      if (msg.includes('already') || msg.includes('registered') || msg.includes('exists')) {
        throw new BadRequestException('Ya existe un usuario con ese correo.');
      }
      throw new BadRequestException(createErr.message);
    }
    const userId = created?.user?.id;
    if (!userId) throw new BadRequestException('No se pudo crear el usuario.');

    // 2) Crear/actualizar el perfil. Si falla, se revierte el usuario de Auth
    //    para no dejar cuentas huérfanas.
    const { error: profErr } = await client
      .from('profiles')
      .upsert({ id: userId, email, nombre, rol }, { onConflict: 'id' });
    if (profErr) {
      await client.auth.admin.deleteUser(userId).catch(() => undefined);
      throw new BadRequestException(profErr.message);
    }

    return { id: userId, email, nombre, rol, password };
  }

  // Contraseña temporal legible (sin caracteres ambiguos como O/0, l/1).
  private generarPasswordTemporal(): string {
    const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
    let out = '';
    for (let i = 0; i < 10; i++) {
      out += abc[Math.floor(Math.random() * abc.length)];
    }
    return out;
  }

  async resetPassword(email: string) {
    const { error } = await this.supabase.getClient()
      .auth.resetPasswordForEmail(email, {
        redirectTo: `${process.env.FRONTEND_URL || 'http://localhost:5173'}/reset-password`,
      });
    if (error) throw new BadRequestException(error.message);
    return { sent: true };
  }

  // Admin establece manualmente la contraseña de un usuario.
  // Usa la Admin API de Supabase (requiere SERVICE_ROLE_KEY).
  async setPasswordAdmin(userId: string, password: string) {
    if (!password || typeof password !== 'string') {
      throw new BadRequestException('Falta la contraseña.');
    }
    if (password.length < 8) {
      throw new BadRequestException('La contraseña debe tener al menos 8 caracteres.');
    }
    const { error } = await this.supabase.getClient().auth.admin.updateUserById(userId, {
      password,
    });
    if (error) throw new BadRequestException(error.message);
    return { ok: true };
  }

  /* ── Bloqueo de usuarios (2026-09-29) ────────────────────────────────────
     Cambiarle la contraseña a alguien NO lo saca del sistema: la Admin API de
     Supabase no revoca los tokens ya emitidos, así que la sesión abierta sigue
     viva. Para sacar a alguien de verdad hacen falta las dos cosas:

       · el ban en Supabase Auth  -> no puede volver a entrar ni renovar el
         token, aunque le pasen la contraseña nueva;
       · la marca `bloqueado`     -> el AuthGuard lo rechaza en su siguiente
         petición, sin esperar a que caduque el token que ya tiene.

     El ban se pide por 100 años, que es la forma que tiene Supabase de decir
     "indefinido"; desbloquear lo deja en 'none'. */
  private static readonly BAN_INDEFINIDO = '876000h';

  async bloquearUsuario(
    userId: string,
    body: { motivo?: string },
    adminEmail?: string,
  ) {
    const id = String(userId || '').trim();
    if (!id) throw new BadRequestException('Falta el usuario.');

    const client = this.supabase.getClient();

    // No dejar que un admin se bloquee a sí mismo y quede fuera del sistema.
    const { data: objetivo } = await client
      .from('profiles')
      .select('email, nombre, rol')
      .eq('id', id)
      .maybeSingle();
    if (
      adminEmail &&
      String(objetivo?.email || '').trim().toLowerCase() === String(adminEmail).trim().toLowerCase()
    ) {
      throw new BadRequestException('No puedes bloquear tu propia cuenta.');
    }

    const motivo = String(body?.motivo || '').trim().slice(0, 300) || null;
    const ahora = new Date().toISOString();

    const { error: errPerfil } = await client
      .from('profiles')
      .update({
        bloqueado: true,
        bloqueado_at: ahora,
        bloqueado_por: adminEmail || 'sistema',
        bloqueado_motivo: motivo,
      })
      .eq('id', id);
    if (errPerfil) {
      if (/bloqueado/.test(errPerfil.message)) {
        throw new BadRequestException(
          'Falta aplicar la migración 20260929_usuarios_bloqueo.sql en Supabase.',
        );
      }
      throw new BadRequestException(errPerfil.message);
    }

    // Ban en Auth. Si esto falla, el usuario igual queda fuera por la marca,
    // así que se avisa pero no se deshace lo anterior.
    let banOk = true;
    try {
      const { error } = await client.auth.admin.updateUserById(id, {
        ban_duration: UsuariosService.BAN_INDEFINIDO,
      } as any);
      if (error) banOk = false;
    } catch {
      banOk = false;
    }

    olvidarBloqueados();
    return {
      ok: true,
      bloqueado: true,
      ban_auth: banOk,
      usuario: objetivo?.email || id,
      mensaje: banOk
        ? 'Usuario bloqueado: su sesión deja de funcionar y no puede volver a entrar.'
        : 'Usuario bloqueado en la plataforma, pero no se pudo aplicar el bloqueo en Supabase Auth. Revisa el log.',
    };
  }

  async desbloquearUsuario(userId: string, adminEmail?: string) {
    const id = String(userId || '').trim();
    if (!id) throw new BadRequestException('Falta el usuario.');
    const client = this.supabase.getClient();

    const { error: errPerfil } = await client
      .from('profiles')
      .update({ bloqueado: false, bloqueado_at: null, bloqueado_por: null, bloqueado_motivo: null })
      .eq('id', id);
    if (errPerfil) throw new BadRequestException(errPerfil.message);

    try {
      await client.auth.admin.updateUserById(id, { ban_duration: 'none' } as any);
    } catch { /* si Auth no responde, la marca ya quedó levantada */ }

    olvidarBloqueados();
    return { ok: true, bloqueado: false, mensaje: 'Usuario desbloqueado.' };
  }

  // Sessions
  async getSessions() {
    const { data, error } = await this.supabase.getClient()
      .from('user_sessions')
      .select('*')
      .order('started_at', { ascending: false });
    if (error) throw new BadRequestException(error.message);
    return data;
  }

  async getActiveSessions() {
    const { data, error } = await this.supabase.getClient()
      .from('user_sessions')
      .select('user_id, last_seen_at')
      .is('ended_at', null)
      .order('last_seen_at', { ascending: false })
      .limit(500);
    if (error) throw new BadRequestException(error.message);
    return data;
  }

  async getSessionsInRange(startIso: string, endIso: string) {
    const { data, error } = await this.supabase.getClient()
      .from('user_sessions')
      .select('user_id, started_at, ended_at, last_seen_at')
      .lt('started_at', endIso)
      .or(`ended_at.is.null,ended_at.gte.${startIso}`)
      .order('started_at', { ascending: false })
      .limit(8000);
    if (error) throw new BadRequestException(error.message);
    return data;
  }

  async getActivityDailyInRange(from: string, to: string) {
    const { data, error } = await this.supabase.getClient()
      .from('user_activity_daily')
      .select('user_id, day, last_seen_at')
      .gte('day', from)
      .lte('day', to)
      .limit(5000);
    if (error) throw new BadRequestException(error.message);
    return data;
  }

  async closeStaleSessions(staleSeconds: number) {
    const { error } = await this.supabase.getClient()
      .rpc('fn_close_stale_sessions', { p_stale_seconds: staleSeconds });
    if (error) throw new BadRequestException(error.message);
    return { closed: true };
  }

  // Activity
  async getActivityDaily(filters?: { fecha_desde?: string; fecha_hasta?: string }) {
    let query = this.supabase.getClient()
      .from('user_activity_daily')
      .select('*')
      .order('fecha', { ascending: false });

    if (filters?.fecha_desde) query = query.gte('fecha', filters.fecha_desde);
    if (filters?.fecha_hasta) query = query.lte('fecha', filters.fecha_hasta);

    const { data, error } = await query;
    if (error) throw new BadRequestException(error.message);
    return data;
  }

  async upsertActivity(body: Record<string, any>) {
    const { data, error } = await this.supabase.getClient()
      .from('user_activity_daily')
      .upsert(body)
      .select()
      .single();
    if (error) throw new BadRequestException(error.message);
    return data;
  }

  async upsertSession(body: Record<string, any>) {
    const { data, error } = await this.supabase.getClient()
      .from('user_sessions')
      .upsert(body)
      .select()
      .single();
    if (error) throw new BadRequestException(error.message);
    return data;
  }

  async updateSession(id: string, body: Record<string, any>) {
    const { data, error } = await this.supabase.getClient()
      .from('user_sessions')
      .update(body)
      .eq('id', id)
      .select()
      .single();
    if (error) throw new BadRequestException(error.message);
    return data;
  }
}
