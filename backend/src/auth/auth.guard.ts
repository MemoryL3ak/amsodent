import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';
import { estaBloqueado } from './bloqueados';
import { errorSinPerfil, perfilDe } from './perfil-requerido';
import { exigirRutaDelCalendario } from './solo-calendario';

@Injectable()
export class AuthGuard implements CanActivate {
  private readonly logger = new Logger('AuthGuard');

  constructor(private supabase: SupabaseService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const authHeader = request.headers['authorization'];

    if (!authHeader?.startsWith('Bearer ')) {
      throw new UnauthorizedException('Token no proporcionado');
    }

    const token = authHeader.split(' ')[1];

    let user: any = null;
    let error: any = null;
    try {
      const res = await this.supabase.getClient().auth.getUser(token);
      user = res?.data?.user ?? null;
      error = res?.error ?? null;
    } catch (e: any) {
      error = e;
    }

    if (error || !user) {
      // DIAGNÓSTICO TEMPORAL: imprime la causa real del rechazo (sin exponer el
      // token ni las keys). Sirve para distinguir token vencido vs error de red
      // vs apikey inválida en el backend desplegado. Quitar una vez resuelto.
      const proyecto = (process.env.SUPABASE_URL || '')
        .replace(/^https?:\/\//, '')
        .slice(0, 24);
      const serviceKeyLen = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim().length;
      this.logger.warn(
        `[diag] 401 getUser · proyecto=${proyecto} · serviceKeyLen=${serviceKeyLen} · ` +
          `tokenLen=${(token || '').length} · errName=${error?.name || '-'} · ` +
          `errStatus=${error?.status ?? '-'} · errMsg=${error?.message || '(getUser sin user)'}`,
      );
      throw new UnauthorizedException('Token inválido o expirado');
    }

    /* (2026-09-29) Cuenta bloqueada: se rechaza aunque el token siga siendo
       valido. Es lo que corta la sesion YA abierta -- el ban de Supabase solo
       impide entrar de nuevo, no expulsa al que ya esta dentro. */
    if (await estaBloqueado(this.supabase.getClient(), user.id)) {
      throw new ForbiddenException('Tu cuenta esta bloqueada. Contacta a administracion.');
    }

    /* (2026-11-12) Solo el equipo interno: una cuenta sin perfil (p. ej. una
       cuenta de Google cualquiera que Supabase dejó entrar) no pasa. */
    const perfil = await perfilDe(this.supabase.getClient(), user.id);
    if (!perfil.existe) {
      this.logger.warn(`Cuenta sin perfil rechazada: ${user.email || user.id}`);
      throw errorSinPerfil();
    }

    /* (2026-12-30) Un usuario «solo calendario» pasa únicamente a las rutas
       abiertas para él (auth/solo-calendario.ts). */
    exigirRutaDelCalendario(perfil.rol, context.getHandler());

    request.user = user;
    request.accessToken = token;
    return true;
  }
}
