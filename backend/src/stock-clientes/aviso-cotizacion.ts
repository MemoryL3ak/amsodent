/* ── Avisos al cliente por la cotización de su pedido del portal ─────────────
   (2026-12-30) Reclamo de Ariel: «cada vez que se modifican las cotizaciones le
   llegan siempre estas notificaciones al cliente. Esto no puede ser: la
   notificación automática es solamente en la creación y las otras
   notificaciones por email deben ser disparadas manualmente».

   Hasta hoy cada guardado del detalle mandaba «Actualización de su cotización»
   (un pedido recibió 15) y cada nueva aprobación, «está lista» otra vez. Ahora:
     · Un solo aviso automático por cotización, al crearla. Si nace pendiente de
       aprobación interna, el correo espera a la PRIMERA aprobación: antes de eso
       el cliente la ve «En revisión interna» y no hay nada que revisar.
     · Modificarla o volver a aprobarla no avisa nada: ni correo, ni mensaje, ni
       campana del portal.
     · Lo demás sale con «Avisar al cliente», en el detalle de la cotización.
   Funciones puras; quien envía es LicitacionesService / PedidosFlujoService. */

export const AVISO_CREADA = 'pedido_cotizacion_enviada';
export const AVISO_APROBADA = 'cotizacion_aprobada';

export const MENSAJE_ACTUALIZACION =
  'Hemos actualizado la cotización asociada a su solicitud. Ingrese a su portal para ver el detalle y, si lo necesita, solicitar cambios.';

export const esPendienteAprobacion = (estado: any) => String(estado || '').startsWith('Pendiente Aprobación');
export const esCorreo = (v: any) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v || '').trim());

/* ¿El aviso de creación quedó esperando la aprobación? Solo si la cotización se
   vinculó pendiente (`espera_aprobacion`) y todavía no se ha avisado. Sin esa
   marca (las anteriores al 30-12-2026) se da por avisada. */
export function esperaAvisoInicial(actividades: { tipo: string; metadata?: any }[]): boolean {
  return (
    actividades.some((a) => a.tipo === AVISO_CREADA && a.metadata?.espera_aprobacion === true) &&
    !actividades.some((a) => a.tipo === AVISO_APROBADA)
  );
}

const esc = (v: any) =>
  String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export const sitioPortal = () =>
  String(process.env.APP_PUBLIC_URL || process.env.PUBLIC_APP_URL || process.env.FRONTEND_URL || process.env.PORTAL_URL || 'https://amsodent.vercel.app')
    .trim()
    .replace(/\/+$/, '');

/** El correo automático, el único: la cotización del pedido está lista. */
export function correoCotizacionLista(a: { pedidoId: number; contacto?: string | null; monto?: number | null; sitio: string }) {
  const monto = Math.round(Number(a.monto) || 0);
  return {
    asunto: `Tu cotización del pedido N° ${a.pedidoId} está lista`,
    cuerpoHtml:
      `<p>Hola${a.contacto ? ` ${esc(a.contacto)}` : ''},</p>` +
      `<p>La cotización de tu pedido <strong>N° ${a.pedidoId}</strong> ya está lista` +
      `${monto > 0 ? ` por un total de <strong>$${monto.toLocaleString('es-CL')}</strong> (IVA incluido)` : ''}.</p>` +
      `<p>Puedes revisarla en tu portal, en <strong>Mis cotizaciones</strong>. Estamos confirmando ` +
      `las existencias y te avisaremos cuando quede lista para pagar. Si necesitas cambiar algo, ` +
      `desde ahí mismo puedes pedir una modificación.</p>` +
      `<p><a href="${a.sitio}/portal-cliente">Ir a mi portal</a></p>` +
      `<p>Amsodent Medical Spa</p>`,
  };
}

/** El correo que dispara una persona con «Avisar al cliente». */
export function correoAvisoManual(a: { cliente?: string | null; mensaje: string; sitio: string }) {
  return {
    asunto: 'Amsodent · Actualización de su cotización',
    cuerpoHtml:
      `<p>Estimados ${esc(a.cliente || 'cliente')},</p>` +
      `<p style="white-space:pre-line">${esc(a.mensaje)}</p>` +
      `<p><a href="${a.sitio}/portal-cliente">Ir a mi portal</a></p>` +
      `<p>Saludos,<br/>Equipo Amsodent</p>`,
  };
}
