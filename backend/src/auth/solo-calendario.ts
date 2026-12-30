import { ForbiddenException, SetMetadata } from '@nestjs/common';

/* ============================================================================
   Usuarios «Solo calendario» (2026-12-30)
   ----------------------------------------------------------------------------
   Pedido de Ariel: tres personas entran solo por el calendario Audiovisual/RRSS
   y no necesitan un usuario completo: «una especie de modo para que solo
   ingresen a ver el calendario una vez inicien sesión».

   Son usuarios normales (correo y clave, se crean y bloquean en Usuarios) con
   uno de estos dos roles:
     · calendario_ver: mira el calendario, abre los días y descarga archivos.
     · calendario_editar: acceso completo al calendario (agrega, edita y
       elimina). Es el que Ariel pidió para esas tres personas.

   La regla vive en el servidor y es al revés de lo habitual: para ellos TODO
   está cerrado, salvo las rutas marcadas con @AbiertoASoloCalendario(). Muchas
   rutas de la plataforma piden solo tener sesión (cotizaciones, clientes…): con
   una lista de lo prohibido, cualquier módulo nuevo les quedaría abierto.
   La revisan AuthGuard y BuzonGuard. Espejo en src/lib/soloCalendario.js.
============================================================================ */

export const ROL_CALENDARIO_VER = 'calendario_ver';
export const ROL_CALENDARIO_EDITAR = 'calendario_editar';
export const ROLES_SOLO_CALENDARIO = [ROL_CALENDARIO_VER, ROL_CALENDARIO_EDITAR];
export const CODIGO_SOLO_CALENDARIO = 'solo_calendario';

export type AccesoCalendario = 'ver' | 'editar';

/** Qué puede hacer en el calendario, o null si no es un usuario «solo calendario». */
export function accesoSoloCalendario(rol: string | null | undefined): AccesoCalendario | null {
  const r = String(rol || '').trim().toLowerCase();
  if (r === ROL_CALENDARIO_EDITAR) return 'editar';
  if (r === ROL_CALENDARIO_VER) return 'ver';
  return null;
}

export function esSoloCalendario(rol: string | null | undefined): boolean {
  return accesoSoloCalendario(rol) !== null;
}

const CLAVE = 'abierto_a_solo_calendario';

/** Abre la ruta a los usuarios «solo calendario». Con 'editar', solo a quien tiene acceso completo al calendario. */
export const AbiertoASoloCalendario = (minimo: AccesoCalendario = 'ver') => SetMetadata(CLAVE, minimo);

/** Lo que pide una ruta para abrirse a estos usuarios, o undefined si les está cerrada. */
export function aperturaSoloCalendario(ruta: unknown): AccesoCalendario | undefined {
  return typeof ruta === 'function' ? Reflect.getMetadata(CLAVE, ruta) : undefined;
}

/** Rechaza (403) a un usuario «solo calendario» en una ruta que no le corresponde. Al resto no le afecta. */
export function exigirRutaDelCalendario(rol: string | null | undefined, ruta: unknown): void {
  const acceso = accesoSoloCalendario(rol);
  if (!acceso) return;
  const minimo = aperturaSoloCalendario(ruta);
  if (minimo === 'ver' || (minimo === 'editar' && acceso === 'editar')) return;
  throw new ForbiddenException({
    statusCode: 403,
    error: 'Forbidden',
    codigo: CODIGO_SOLO_CALENDARIO,
    message: acceso === 'ver' && minimo === 'editar'
      ? 'Tu acceso al calendario es solo para ver. Pídele a administración el acceso completo.'
      : 'Tu acceso es solo al calendario audiovisual. Si necesitas algo más, pídeselo a administración.',
  });
}
