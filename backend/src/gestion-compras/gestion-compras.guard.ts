import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';
import { ROLES_VENDEDOR, esRolAdmin, permisosEfectivos } from '../auth/permisos';
import { errorSinPerfil } from '../auth/perfil-requerido';

/* Gestión de compras (2026-10-16): entra quien tenga el módulo
   `gestion_compras` en sus permisos efectivos (perfil asignado o rol) o sea
   admin. Mismo cálculo de permisos que el Inventario y el Monitoreo de alertas. */
@Injectable()
export class GestionComprasGuard implements CanActivate {
  constructor(private supabase: SupabaseService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const authHeader = request.headers['authorization'];
    if (!authHeader?.startsWith('Bearer ')) throw new UnauthorizedException('Token no proporcionado');
    const token = authHeader.split(' ')[1];
    const client = this.supabase.getClient();
    const { data: { user }, error } = await client.auth.getUser(token);
    if (error || !user) throw new UnauthorizedException('Token inválido o expirado');

    const { data: perfil, error: errPerfil } = await client.from('profiles').select('rol, permission_profile_id').eq('id', user.id).maybeSingle();
    if (errPerfil) throw new UnauthorizedException('No se pudo verificar el perfil del usuario');
    if (!perfil) throw errorSinPerfil(); // (2026-11-12) solo el equipo interno
    const rol = String(perfil?.rol || '').trim().toLowerCase();
    let permisosPerfil: any = null;
    if (perfil?.permission_profile_id) {
      const { data: asignado } = await client.from('permission_profiles').select('permisos').eq('id', perfil.permission_profile_id).maybeSingle();
      permisosPerfil = asignado?.permisos ?? null;
    }
    const permisos = permisosEfectivos(rol, permisosPerfil);
    const completo = esRolAdmin(rol) || permisos.includes('gestion_compras');
    // (2026-12-08) Vendedor: solo la sección Cotizaciones, con sus cotizaciones.
    const propias = !completo && (permisos.includes('gestion_compras_propias') || ROLES_VENDEDOR.includes(rol));
    if (!completo && !propias) {
      throw new ForbiddenException('No tienes acceso a Gestión de compras. Pídele a administración que lo agregue a tu perfil.');
    }
    request.user = user;
    request.userRol = rol;
    request.gcModo = completo ? 'completo' : 'propias';
    return true;
  }
}
