import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';
import { CAMPOS_MEJORAS_NOTA, MAX_NOTAS_POR_PERSONA, MIGRACION_NOTAS, MIGRACION_NOTAS_MEJORAS, limpiarNota, ordenValido, sinMejoras, sinTablaNotas } from './notas.reglas';

/* (2026-11-27) Notas adhesivas personales (panel lateral derecho).
   Tabla notas_adhesivas (migración 20261127_notas_adhesivas.sql). Toda
   consulta va filtrada por el id de quien está conectado: una nota es de una
   sola persona y nadie más la ve ni la toca, tampoco el administrador. */

const CAMPOS_BASE =
  'id, contenido, color, papel, letra, sujecion, destacada, orden, ruta, ruta_titulo, flotante, pos_x, pos_y, created_at, updated_at';
// (2026-12-03) Recordatorios y estilos nuevos (migración 20261203_notas_mejoras.sql).
const CAMPOS_COMPLETOS = `${CAMPOS_BASE}, ${CAMPOS_MEJORAS_NOTA.join(', ')}`;

@Injectable()
export class NotasService {
  constructor(private supabase: SupabaseService) {}

  private get db() {
    return this.supabase.getClient();
  }

  /* ¿Está aplicada la migración 20261203? Mientras no lo esté, las notas
     funcionan como antes: se leen y se guardan sin los campos nuevos. Se
     recuerda 5 min si sí; 15 s si no, para notar cuando la apliquen. */
  private cacheMejoras: { ts: number; ok: boolean } | null = null;
  private async conMejoras(): Promise<boolean> {
    const c = this.cacheMejoras;
    if (c && Date.now() - c.ts < (c.ok ? 5 * 60_000 : 15_000)) return c.ok;
    const { error } = await this.db.from('notas_adhesivas').select(CAMPOS_MEJORAS_NOTA.join(', ')).limit(1);
    const ok = !error;
    this.cacheMejoras = { ts: Date.now(), ok };
    return ok;
  }

  private fallo(error: any): BadRequestException {
    return new BadRequestException(sinTablaNotas(error) ? MIGRACION_NOTAS : error?.message || 'No se pudo completar la operación.');
  }

  idUsuario(req: any): string {
    const id = req?.user?.id;
    if (!id) throw new ForbiddenException('Sesión inválida.');
    return String(id);
  }

  async listar(userId: string) {
    const mejoras = await this.conMejoras();
    const { data, error } = await this.db
      .from('notas_adhesivas')
      .select(mejoras ? CAMPOS_COMPLETOS : CAMPOS_BASE)
      .eq('user_id', userId)
      .order('orden', { ascending: true })
      .order('id', { ascending: false })
      .limit(MAX_NOTAS_POR_PERSONA + 50);
    if (error) throw this.fallo(error);
    // `recordatorios`: la pantalla muestra los controles nuevos solo si se pueden guardar.
    return { notas: data || [], maximo: MAX_NOTAS_POR_PERSONA, recordatorios: mejoras };
  }

  /* La nota nueva queda primera: un lugar antes de la que hoy va primera. */
  async crear(userId: string, body: any) {
    const { data: actuales, error: e1 } = await this.db
      .from('notas_adhesivas')
      .select('id, orden')
      .eq('user_id', userId)
      .order('orden', { ascending: true })
      .limit(MAX_NOTAS_POR_PERSONA + 1);
    if (e1) throw this.fallo(e1);
    if ((actuales || []).length >= MAX_NOTAS_POR_PERSONA) {
      throw new BadRequestException(`Llegaste al tope de ${MAX_NOTAS_POR_PERSONA} notas: elimina las que ya no uses.`);
    }
    const primera = (actuales || [])[0] as any;
    // Deshacer una eliminación devuelve la nota a su lugar: se respeta el orden pedido.
    const pedido = Number(body?.orden);
    const orden = Number.isFinite(pedido) ? pedido : primera ? Number(primera.orden) - 1 : 0;
    const mejoras = await this.conMejoras();
    const limpia = limpiarNota(body, false);
    const { data, error } = await this.db
      .from('notas_adhesivas')
      .insert({ ...(mejoras ? limpia : sinMejoras(limpia)), user_id: userId, orden })
      .select(mejoras ? CAMPOS_COMPLETOS : CAMPOS_BASE)
      .single();
    if (error) throw this.fallo(error);
    return data;
  }

  async actualizar(userId: string, id: number, body: any) {
    const pedidos = limpiarNota(body, true);
    const mejoras = await this.conMejoras();
    const cambios = mejoras ? pedidos : sinMejoras(pedidos);
    if (Object.keys(cambios).length === 0) {
      // Solo venían campos de la migración que falta: se dice, en vez de fingir que se guardó.
      throw new BadRequestException(Object.keys(pedidos).length ? MIGRACION_NOTAS_MEJORAS : 'No hay nada que cambiar.');
    }
    const { data, error } = await this.db
      .from('notas_adhesivas')
      .update({ ...cambios, updated_at: new Date().toISOString() })
      .eq('id', id)
      .eq('user_id', userId)
      .select(mejoras ? CAMPOS_COMPLETOS : CAMPOS_BASE)
      .maybeSingle();
    if (error) throw this.fallo(error);
    if (!data) throw new NotFoundException('La nota ya no existe.');
    return data;
  }

  async eliminar(userId: string, id: number) {
    const { error } = await this.db.from('notas_adhesivas').delete().eq('id', id).eq('user_id', userId);
    if (error) throw this.fallo(error);
    return { ok: true };
  }

  /* Guarda el orden del tablero tal como quedó tras arrastrar. */
  async ordenar(userId: string, ids: any) {
    const { data: propias, error } = await this.db
      .from('notas_adhesivas')
      .select('id')
      .eq('user_id', userId)
      .limit(MAX_NOTAS_POR_PERSONA + 50);
    if (error) throw this.fallo(error);
    const orden = ordenValido(ids, (propias || []).map((n: any) => Number(n.id)));
    for (let i = 0; i < orden.length; i += 20) {
      const tanda = orden.slice(i, i + 20);
      const res = await Promise.all(
        tanda.map((id, j) => this.db.from('notas_adhesivas').update({ orden: i + j }).eq('id', id).eq('user_id', userId)),
      );
      const conError = res.find((r) => r.error);
      if (conError) throw this.fallo(conError.error);
    }
    return { ok: true, ordenadas: orden.length };
  }
}
