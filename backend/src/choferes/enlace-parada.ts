import { createHmac, timingSafeEqual } from 'crypto';

/* (2026-12-18) Pedido de Ariel: en el PDF de la ruta, el detalle del pedido
   «debe redirigir [con] un link a otro PDF para ver el detalle de los productos
   del pedido correspondiente».
   Ese PDF se abre desde un enlace que va impreso en el PDF de la ruta, así que
   tiene que funcionar sin sesión (lo abre el chofer en su teléfono). El enlace
   lleva el viaje firmado con una clave que solo conoce el servidor y vence a
   los 30 días: no se puede adivinar ni cambiarle el viaje. Muestra lo mismo que
   ya trae el PDF de la ruta para esa parada. Acá va lo puro (sin base de datos). */

export const DIAS_ENLACE_PARADA = 30;

const firma = (cuerpo: string, secreto: string) =>
  createHmac('sha256', `detalle-parada:${secreto}`).update(cuerpo).digest('hex').slice(0, 32);

/* Enlace de una parada: 32 hex del id del viaje + 32 hex de firma + vencimiento
   (segundos, en base 36). Solo letras y números: va en la ruta de la dirección. */
export function firmarEnlaceParada(viajeId: string, secreto: string, ahoraMs: number = Date.now()): string {
  const id = String(viajeId || '').replace(/-/g, '').toLowerCase();
  if (!/^[0-9a-f]{32}$/.test(id)) throw new Error('El viaje no tiene un identificador válido.');
  if (!secreto) throw new Error('Falta la clave para firmar el enlace.');
  const vence = Math.floor(ahoraMs / 1000 + DIAS_ENLACE_PARADA * 86400).toString(36);
  return `${id}${firma(`${id}.${vence}`, secreto)}${vence}`;
}

/* El id del viaje de un enlace válido y vigente; null si está alterado, vencido o mal formado. */
export function leerEnlaceParada(token: any, secreto: string, ahoraMs: number = Date.now()): string | null {
  const t = String(token || '').trim().toLowerCase();
  if (!secreto || !/^[0-9a-f]{64}[0-9a-z]{1,10}$/.test(t)) return null;
  const id = t.slice(0, 32);
  const recibida = Buffer.from(t.slice(32, 64));
  const vence = t.slice(64);
  const esperada = Buffer.from(firma(`${id}.${vence}`, secreto));
  if (recibida.length !== esperada.length || !timingSafeEqual(recibida, esperada)) return null;
  const hasta = parseInt(vence, 36);
  if (!Number.isFinite(hasta) || hasta < ahoraMs / 1000) return null;
  return `${id.slice(0, 8)}-${id.slice(8, 12)}-${id.slice(12, 16)}-${id.slice(16, 20)}-${id.slice(20)}`;
}
