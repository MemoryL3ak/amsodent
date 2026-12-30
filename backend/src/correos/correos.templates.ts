import { LOGO_AMSODENT_URL } from './logo';
// Plantillas HTML para correos transaccionales de AMSODENT.
// Estilo "claro y minimalista": fondo gris muy claro, tarjetas blancas,
// acento turquesa del logo. HTML compatible con clientes de correo
// (tablas + estilos inline + emoji como iconos, sin imágenes externas).

// El logo vive en el sistema (el del sitio web ya no existe): ver correos/logo.ts.
const LOGO_URL = LOGO_AMSODENT_URL;
const SITIO_WEB = 'https://amsodentmedical.cl';

const C = {
  acento: '#25b7bd', // turquesa del logo
  acentoOsc: '#178a8f',
  acentoSuave: '#e7f8f8', // turquesa muy claro (fondos de icono)
  titulo: '#111827', // casi negro (títulos)
  texto: '#1f2937', // gris oscuro (cuerpo)
  suave: '#6b7280', // gris secundario
  tenue: '#9ca3af', // gris terciario
  borde: '#e5e7eb',
  bordeTenue: '#f1f3f4',
  fondo: '#f4f6f7', // fondo general gris muy claro
  panel: '#f9fafb', // tarjetas/paneles tenues
};

const FONT =
  "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif";

export type PlantillaResultado = {
  asunto: string;
  html: string;
};

function escapeHtml(valor: unknown): string {
  return String(valor ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fechaLarga(): string {
  return new Date().toLocaleDateString('es-CL', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

// Marco corporativo: preheader oculto + header blanco con logo + footer claro.
function envolver(opts: { preheader: string; contenido: string }): string {
  const anio = new Date().getFullYear();
  return `<!DOCTYPE html>
<html lang="es" xmlns="http://www.w3.org/1999/xhtml">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta http-equiv="X-UA-Compatible" content="IE=edge" />
  <title>AMSODENT</title>
</head>
<body style="margin:0;padding:0;background:${C.fondo};font-family:${FONT};-webkit-font-smoothing:antialiased;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:${C.fondo};font-size:1px;line-height:1px;">
    ${escapeHtml(opts.preheader)}
  </div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.fondo};padding:32px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid ${C.borde};box-shadow:0 4px 24px rgba(15,23,42,.06);">
          <!-- Header blanco con logo -->
          <tr>
            <td style="background:#ffffff;padding:32px 32px 22px;text-align:center;">
              <img src="${LOGO_URL}" alt="Amsodent Medical" width="180" style="display:inline-block;width:180px;max-width:70%;height:auto;" />
            </td>
          </tr>
          <!-- Línea de acento turquesa -->
          <tr><td style="height:3px;background:${C.acento};line-height:3px;font-size:0;">&nbsp;</td></tr>
          <!-- Contenido -->
          <tr>
            <td style="padding:34px 34px 12px;color:${C.texto};font-size:15px;line-height:1.65;">
              ${opts.contenido}
            </td>
          </tr>
          <!-- Footer claro -->
          <tr>
            <td style="background:${C.panel};border-top:1px solid ${C.borde};padding:24px 32px;text-align:center;">
              <img src="${LOGO_URL}" alt="Amsodent Medical" width="118" style="display:inline-block;width:118px;height:auto;opacity:.92;" />
              <div style="color:${C.tenue};font-size:11px;letter-spacing:1px;text-transform:uppercase;margin-top:8px;">
                Insumos y equipamiento dental
              </div>
              <div style="margin:12px 0 0;">
                <a href="${SITIO_WEB}" style="color:${C.acento};font-size:12px;text-decoration:none;font-weight:600;">amsodentmedical.cl</a>
              </div>
              <div style="color:${C.tenue};font-size:11px;line-height:1.6;margin-top:14px;border-top:1px solid ${C.borde};padding-top:13px;">
                Este correo fue enviado automáticamente desde el sistema de gestión de AMSODENT.<br/>
                &copy; ${anio} AMSODENT &middot; Todos los derechos reservados.
              </div>
            </td>
          </tr>
        </table>
        <div style="color:${C.tenue};font-size:11px;margin-top:14px;">${fechaLarga()}</div>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

// Icono circular suave (fondo turquesa claro) centrado.
function insignia(simbolo: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" align="center" style="margin:0 auto 20px;">
    <tr>
      <td width="64" height="64" align="center" valign="middle"
          style="width:64px;height:64px;background:${C.acentoSuave};border-radius:50%;font-size:28px;line-height:64px;text-align:center;">
        ${simbolo}
      </td>
    </tr>
  </table>`;
}

// Fila de dato con icono dentro de la tarjeta.
function filaDato(icono: string, etiqueta: string, valor: string, ultima = false): string {
  const borde = ultima ? '' : `border-bottom:1px solid ${C.bordeTenue};`;
  return `<tr>
    <td style="padding:12px 0;${borde}width:28px;font-size:16px;vertical-align:middle;">${icono}</td>
    <td style="padding:12px 0;${borde}color:${C.suave};font-size:12px;text-transform:uppercase;letter-spacing:.5px;vertical-align:middle;width:44%;">${escapeHtml(etiqueta)}</td>
    <td style="padding:12px 0;${borde}color:${C.titulo};font-size:15px;font-weight:700;text-align:right;vertical-align:middle;">${escapeHtml(valor)}</td>
  </tr>`;
}

// URL de seguimiento según la empresa de despacho. Devuelve '' si no hay
// rastreo en línea (ej. despacho interno / otro).
function urlTracking(empresa: string, codigo: string): string {
  const cod = encodeURIComponent(String(codigo || '').trim());
  if (!cod) return '';
  const e = String(empresa || '').toLowerCase();
  if (e.includes('starken')) return `https://www.starken.cl/seguimiento?codigo=${cod}`;
  if (e.includes('blue')) return `https://www.blue.cl/seguimiento/?n_seguimiento=${cod}`;
  if (e.includes('chilexpress') || e.includes('chile express'))
    return `https://www.chilexpress.cl/seguimiento?ots=${cod}`;
  if (e.includes('correos')) return `https://seguimientoenlinea.correos.cl/?envio=${cod}`;
  if (e.includes('pullman')) return `https://pullmancargo.cl/seguimiento?documento=${cod}`;
  return '';
}

// Igual que filaDato, pero el valor es un enlace clickeable (para el N° de
// seguimiento que redirige al tracking del courier). Si no hay href, cae a
// texto plano.
function filaDatoLink(
  icono: string,
  etiqueta: string,
  valor: string,
  href: string,
  ultima = false,
): string {
  const borde = ultima ? '' : `border-bottom:1px solid ${C.bordeTenue};`;
  const valorHtml = href
    ? `<a href="${escapeHtml(href)}" target="_blank" rel="noopener" style="color:${C.acentoOsc};font-weight:700;text-decoration:underline;">${escapeHtml(valor)}</a>`
    : escapeHtml(valor);
  return `<tr>
    <td style="padding:12px 0;${borde}width:28px;font-size:16px;vertical-align:middle;">${icono}</td>
    <td style="padding:12px 0;${borde}color:${C.suave};font-size:12px;text-transform:uppercase;letter-spacing:.5px;vertical-align:middle;width:44%;">${escapeHtml(etiqueta)}</td>
    <td style="padding:12px 0;${borde}font-size:15px;font-weight:700;text-align:right;vertical-align:middle;">${valorHtml}</td>
  </tr>`;
}

// Tarjeta de datos: panel claro con borde y título de sección turquesa.
function tarjetaDatos(titulo: string, filas: string): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:6px 0 24px;background:${C.panel};border:1px solid ${C.borde};border-radius:12px;">
    <tr><td style="padding:15px 20px 2px;color:${C.acentoOsc};font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:1.2px;">${escapeHtml(titulo)}</td></tr>
    <tr><td style="padding:0 20px 7px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${filas}</table>
    </td></tr>
  </table>`;
}

// Tracker horizontal de 3 pasos.
function pasos(activo: number): string {
  const data = [
    { emoji: '📥', label: 'Recibida' },
    { emoji: '📦', label: 'En preparación' },
    { emoji: '🚚', label: 'Despacho' },
  ];
  const celdas = data
    .map((p, i) => {
      const on = i <= activo;
      const bg = on ? C.acento : '#edf0f2';
      const txt = on ? C.titulo : C.tenue;
      const op = on ? '1' : '.55';
      return `<td align="center" width="33%" style="padding:0 4px;">
        <table role="presentation" cellpadding="0" cellspacing="0" align="center"><tr>
          <td width="44" height="44" align="center" valign="middle"
              style="width:44px;height:44px;background:${bg};border-radius:50%;font-size:19px;line-height:44px;text-align:center;opacity:${op};">${p.emoji}</td>
        </tr></table>
        <div style="margin-top:7px;font-size:11px;font-weight:700;color:${txt};">${p.label}</div>
      </td>`;
    })
    .join(`<td width="18" valign="middle" style="font-size:0;line-height:0;"><div style="height:2px;background:${C.borde};"></div></td>`);
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 26px;"><tr>${celdas}</tr></table>`;
}

function firma(vendedorNombre: string, vendedorCorreo: string, vendedorCelular: string): string {
  const partes = [
    vendedorCorreo
      ? `<a href="mailto:${escapeHtml(vendedorCorreo)}" style="color:${C.acentoOsc};text-decoration:none;">✉️ ${escapeHtml(vendedorCorreo)}</a>`
      : '',
    vendedorCelular ? `<span style="color:${C.suave};">📞 ${escapeHtml(vendedorCelular)}</span>` : '',
  ].filter(Boolean);
  const contacto = partes.length
    ? `<div style="margin-top:7px;font-size:13px;">${partes.join('&nbsp;&nbsp;&middot;&nbsp;&nbsp;')}</div>`
    : '';
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:26px;border-top:1px solid ${C.borde};">
    <tr><td style="padding-top:18px;">
      <div style="color:${C.suave};font-size:13px;">Saludos cordiales,</div>
      <div style="color:${C.titulo};font-size:16px;font-weight:800;margin-top:3px;">${escapeHtml(vendedorNombre)}</div>
      <div style="color:${C.acentoOsc};font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.7px;margin-top:1px;">Equipo Comercial &middot; AMSODENT</div>
      ${contacto}
    </td></tr>
  </table>`;
}

// Bloque de nota tenue al pie del contenido.
function nota(texto: string): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:2px 0 4px;background:${C.panel};border:1px solid ${C.borde};border-radius:10px;">
    <tr><td style="padding:13px 17px;color:${C.suave};font-size:13px;line-height:1.6;">${texto}</td></tr>
  </table>`;
}

function titulo(texto: string, subtitulo: string): string {
  return `<h1 style="margin:0 0 6px;font-size:23px;font-weight:800;color:${C.titulo};text-align:center;letter-spacing:-.3px;">${escapeHtml(texto)}</h1>
    <p style="margin:0 0 24px;color:${C.suave};font-size:14px;text-align:center;">${escapeHtml(subtitulo)}</p>`;
}

function etiquetaSeccion(texto: string): string {
  return `<div style="color:${C.acentoOsc};font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:1.2px;margin-bottom:2px;">${escapeHtml(texto)}</div>`;
}

export type DatosAgradecimientoOC = {
  nombreCliente?: string;
  numeroOc?: string;
  vendedorNombre?: string;
  vendedorCorreo?: string;
  vendedorCelular?: string;
};

// #1 + #2: agradecimiento al recibir la orden de compra. Asunto = N° de OC.
export function plantillaAgradecimientoOC(
  datos: DatosAgradecimientoOC,
): PlantillaResultado {
  const cliente = String(datos.nombreCliente || '').trim() || 'Estimado cliente';
  const numeroOc = String(datos.numeroOc || '').trim();
  const vendedor = String(datos.vendedorNombre || '').trim() || 'Equipo AMSODENT';
  const vCorreo = String(datos.vendedorCorreo || '').trim();
  const vCelular = String(datos.vendedorCelular || '').trim();

  const filas = [
    numeroOc ? filaDato('📋', 'N° Orden de Compra', numeroOc) : '',
    filaDato('🏢', 'Cliente', cliente),
    filaDato('📅', 'Fecha de recepción', fechaLarga(), true),
  ]
    .filter(Boolean)
    .join('');

  const contenido = `
    ${insignia(`<span style="color:${C.acentoOsc};font-weight:700;">✓</span>`)}
    ${titulo('¡Gracias por tu orden de compra!', 'Recibimos tu pedido y ya estamos trabajando en él.')}
    <p style="margin:0 0 14px;">Estimado(a) <strong>${escapeHtml(cliente)}</strong>,</p>
    <p style="margin:0 0 20px;color:${C.suave};">
      Queremos agradecer por confiar en <strong style="color:${C.texto};">Amsodent Medical</strong>.
      Tu orden de compra fue recibida correctamente y entró en proceso. A continuación
      te dejamos el detalle y el estado de tu pedido.
    </p>
    ${tarjetaDatos('Detalle de tu pedido', filas)}
    ${etiquetaSeccion('Estado del pedido')}
    ${pasos(0)}
    ${nota('💬&nbsp;&nbsp;Si tienes cualquier consulta sobre tu pedido, puedes responder directamente a este correo y te atenderemos a la brevedad.')}
    ${firma(vendedor, vCorreo, vCelular)}`;

  return {
    // #2: el asunto es el N° de la OC.
    asunto: numeroOc || 'Orden de Compra recibida',
    html: envolver({
      preheader: `Recibimos tu orden de compra${numeroOc ? ` N° ${numeroOc}` : ''}. ¡Gracias por tu compra!`,
      contenido,
    }),
  };
}

export type ItemAlertaStock = {
  nombre: string;
  unidad?: string | null;
  stock_actual: number;
  stock_minimo: number;
  semaforo: 'verde' | 'amarillo' | 'rojo';
};

export type DatosAlertaStock = {
  razonSocial: string;
  rutFmt: string;
  totales: { rojos: number; amarillos: number; verdes: number };
  items: ItemAlertaStock[];
  enlace?: string; // URL opcional al monitoreo (admin)
};

// Plantilla para alertar a un usuario interno de Amsodent cuando un cliente
// declara stock con productos en amarillo/rojo. Mantiene el mismo lenguaje
// visual que las otras plantillas (header con logo, línea turquesa, footer).
export function plantillaAlertaStock(datos: DatosAlertaStock): PlantillaResultado {
  const esCritico = datos.totales.rojos > 0;
  const razonSocial = String(datos.razonSocial || '').trim() || datos.rutFmt;
  const totalAlertas = datos.totales.rojos + datos.totales.amarillos;

  // Solo mostramos los productos con alerta (no inundar con verdes).
  const itemsAlerta = datos.items.filter(
    (it) => it.semaforo === 'rojo' || it.semaforo === 'amarillo',
  );

  const filasProductos = itemsAlerta
    .map((it) => {
      const cfg =
        it.semaforo === 'rojo'
          ? { color: '#b91c1c', bg: '#fee2e2', label: 'Crítico' }
          : { color: '#b45309', bg: '#fef3c7', label: 'Bajo' };
      const unidad = it.unidad ? ` · ${escapeHtml(String(it.unidad))}` : '';
      return `<tr>
        <td style="padding:11px 14px;border-bottom:1px solid ${C.bordeTenue};font-size:13px;color:${C.titulo};">
          <strong>${escapeHtml(it.nombre)}</strong>
          <span style="color:${C.tenue};font-size:11px;">${unidad}</span>
        </td>
        <td style="padding:11px 14px;border-bottom:1px solid ${C.bordeTenue};text-align:right;font-size:13px;color:${C.titulo};font-weight:700;">
          ${escapeHtml(String(it.stock_actual))}
        </td>
        <td style="padding:11px 14px;border-bottom:1px solid ${C.bordeTenue};text-align:right;font-size:12px;color:${C.tenue};">
          mín. ${escapeHtml(String(it.stock_minimo))}
        </td>
        <td style="padding:11px 14px;border-bottom:1px solid ${C.bordeTenue};text-align:center;">
          <span style="display:inline-block;padding:3px 10px;border-radius:999px;background:${cfg.bg};color:${cfg.color};font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.4px;">${cfg.label}</span>
        </td>
      </tr>`;
    })
    .join('');

  // KPIs en tres pastillas (Crítico / Bajo / OK)
  const pillCritico = `
    <td width="33%" align="center" style="padding:0 6px;">
      <table cellpadding="0" cellspacing="0" align="center" style="width:100%;">
        <tr><td align="center" style="padding:16px 12px;background:#fee2e2;border-radius:12px;">
          <div style="font-size:26px;font-weight:800;color:#b91c1c;line-height:1;">${datos.totales.rojos}</div>
          <div style="font-size:10px;font-weight:700;color:#991b1b;text-transform:uppercase;letter-spacing:.7px;margin-top:6px;">Crítico</div>
        </td></tr>
      </table>
    </td>`;
  const pillBajo = `
    <td width="33%" align="center" style="padding:0 6px;">
      <table cellpadding="0" cellspacing="0" align="center" style="width:100%;">
        <tr><td align="center" style="padding:16px 12px;background:#fef3c7;border-radius:12px;">
          <div style="font-size:26px;font-weight:800;color:#b45309;line-height:1;">${datos.totales.amarillos}</div>
          <div style="font-size:10px;font-weight:700;color:#92400e;text-transform:uppercase;letter-spacing:.7px;margin-top:6px;">Bajo</div>
        </td></tr>
      </table>
    </td>`;
  const pillOk = `
    <td width="33%" align="center" style="padding:0 6px;">
      <table cellpadding="0" cellspacing="0" align="center" style="width:100%;">
        <tr><td align="center" style="padding:16px 12px;background:#dcfce7;border-radius:12px;">
          <div style="font-size:26px;font-weight:800;color:#15803d;line-height:1;">${datos.totales.verdes}</div>
          <div style="font-size:10px;font-weight:700;color:#166534;text-transform:uppercase;letter-spacing:.7px;margin-top:6px;">OK</div>
        </td></tr>
      </table>
    </td>`;

  const filasCliente = [
    filaDato('🏢', 'Cliente', razonSocial),
    filaDato('🪪', 'RUT', datos.rutFmt),
    filaDato('📅', 'Recibida', fechaLarga(), true),
  ].join('');

  const cta = datos.enlace
    ? `<table role="presentation" cellpadding="0" cellspacing="0" align="center" style="margin:6px auto 22px;">
        <tr><td align="center" style="border-radius:10px;background:${C.acento};">
          <a href="${escapeHtml(datos.enlace)}" target="_blank" style="display:inline-block;padding:12px 26px;color:#ffffff;font-size:14px;font-weight:700;text-decoration:none;border-radius:10px;letter-spacing:.2px;">
            Abrir monitoreo de stock →
          </a>
        </td></tr>
      </table>`
    : '';

  const tituloTxt = esCritico ? 'Cliente con stock crítico' : 'Cliente con stock bajo';
  const subtitulo = esCritico
    ? `${razonSocial} reportó productos en nivel crítico que requieren reposición.`
    : `${razonSocial} reportó productos cercanos al mínimo.`;

  const insigniaAlerta = `<table role="presentation" cellpadding="0" cellspacing="0" align="center" style="margin:0 auto 20px;">
    <tr>
      <td width="64" height="64" align="center" valign="middle"
          style="width:64px;height:64px;background:${esCritico ? '#fee2e2' : '#fef3c7'};border-radius:50%;font-size:30px;line-height:64px;text-align:center;">
        ${esCritico ? '🚨' : '⚠️'}
      </td>
    </tr>
  </table>`;

  const contenido = `
    ${insigniaAlerta}
    ${titulo(tituloTxt, subtitulo)}
    ${tarjetaDatos('Datos del cliente', filasCliente)}
    ${etiquetaSeccion('Resumen del semáforo')}
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 24px;">
      <tr>${pillCritico}${pillBajo}${pillOk}</tr>
    </table>
    ${
      itemsAlerta.length > 0
        ? `${etiquetaSeccion('Productos en alerta')}
           <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 22px;background:#ffffff;border:1px solid ${C.borde};border-radius:12px;overflow:hidden;">
             <thead>
               <tr style="background:${C.panel};">
                 <th style="text-align:left;padding:10px 14px;font-size:11px;font-weight:700;color:${C.suave};text-transform:uppercase;letter-spacing:.5px;">Producto</th>
                 <th style="text-align:right;padding:10px 14px;font-size:11px;font-weight:700;color:${C.suave};text-transform:uppercase;letter-spacing:.5px;">Stock</th>
                 <th style="text-align:right;padding:10px 14px;font-size:11px;font-weight:700;color:${C.suave};text-transform:uppercase;letter-spacing:.5px;">Mínimo</th>
                 <th style="text-align:center;padding:10px 14px;font-size:11px;font-weight:700;color:${C.suave};text-transform:uppercase;letter-spacing:.5px;">Estado</th>
               </tr>
             </thead>
             <tbody>${filasProductos}</tbody>
           </table>`
        : ''
    }
    ${cta}
    ${nota('🔔&nbsp;&nbsp;Esta alerta fue generada automáticamente cuando el cliente actualizó su gestión de stock desde el portal. Si necesitas reconfigurar quién recibe estas alertas, hazlo desde el monitoreo.')}
  `;

  const preheader = esCritico
    ? `${razonSocial} reportó ${datos.totales.rojos} producto(s) en estado crítico.`
    : `${razonSocial} reportó ${totalAlertas} producto(s) que requieren atención.`;

  return {
    asunto: esCritico
      ? `[Stock crítico] ${razonSocial}`
      : `[Stock bajo] ${razonSocial}`,
    html: envolver({ preheader, contenido }),
  };
}

export type ItemSolicitudCotizacion = {
  nombre: string;
  unidad?: string | null;
  cantidad: number;
};

export type DatosSolicitudCotizacion = {
  razonSocial: string;
  rutFmt: string;
  contactoNombre?: string;
  contactoEmail?: string;
  contactoTelefono?: string;
  nota?: string;
  items: ItemSolicitudCotizacion[];
  enlace?: string;
};

// Plantilla para una solicitud de cotización enviada por un cliente desde
// el portal de stock. Llega al equipo comercial con el detalle del pedido.
export function plantillaSolicitudCotizacion(
  datos: DatosSolicitudCotizacion,
): PlantillaResultado {
  const razonSocial = String(datos.razonSocial || '').trim() || datos.rutFmt;
  const items = Array.isArray(datos.items) ? datos.items : [];

  const filasProductos = items
    .map((it) => {
      const unidad = it.unidad ? ` · ${escapeHtml(String(it.unidad))}` : '';
      return `<tr>
        <td style="padding:11px 14px;border-bottom:1px solid ${C.bordeTenue};font-size:13px;color:${C.titulo};">
          <strong>${escapeHtml(it.nombre)}</strong>
          <span style="color:${C.tenue};font-size:11px;">${unidad}</span>
        </td>
        <td style="padding:11px 14px;border-bottom:1px solid ${C.bordeTenue};text-align:right;font-size:14px;color:${C.titulo};font-weight:800;">
          ${escapeHtml(String(it.cantidad))}
        </td>
      </tr>`;
    })
    .join('');

  const filasCliente = [
    filaDato('🏢', 'Cliente', razonSocial),
    filaDato('🪪', 'RUT', datos.rutFmt),
    datos.contactoNombre
      ? filaDato('🙋', 'Solicita', datos.contactoNombre)
      : '',
    datos.contactoEmail
      ? filaDato('✉️', 'Correo', datos.contactoEmail)
      : '',
    datos.contactoTelefono
      ? filaDato('📞', 'Teléfono', datos.contactoTelefono)
      : '',
    filaDato('📅', 'Fecha', fechaLarga(), true),
  ]
    .filter(Boolean)
    .join('');

  const notaHtml = datos.nota
    ? nota(`💬&nbsp;&nbsp;<strong>Comentario del cliente:</strong><br/>${escapeHtml(datos.nota)}`)
    : '';

  const cta = datos.enlace
    ? `<table role="presentation" cellpadding="0" cellspacing="0" align="center" style="margin:8px auto 22px;">
        <tr><td align="center" style="border-radius:10px;background:${C.acento};">
          <a href="${escapeHtml(datos.enlace)}" target="_blank" style="display:inline-block;padding:12px 26px;color:#ffffff;font-size:14px;font-weight:700;text-decoration:none;border-radius:10px;letter-spacing:.2px;">
            Abrir en monitoreo →
          </a>
        </td></tr>
      </table>`
    : '';

  const totalProductos = items.length;
  const subtitulo = `${razonSocial} solicita cotización por ${totalProductos} producto${totalProductos === 1 ? '' : 's'}.`;

  const insigniaSolicitud = `<table role="presentation" cellpadding="0" cellspacing="0" align="center" style="margin:0 auto 20px;">
    <tr>
      <td width="64" height="64" align="center" valign="middle"
          style="width:64px;height:64px;background:${C.acentoSuave};border-radius:50%;font-size:30px;line-height:64px;text-align:center;">
        🧾
      </td>
    </tr>
  </table>`;

  const contenido = `
    ${insigniaSolicitud}
    ${titulo('Nueva solicitud de cotización', subtitulo)}
    ${tarjetaDatos('Datos del cliente', filasCliente)}
    ${etiquetaSeccion('Productos solicitados')}
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 22px;background:#ffffff;border:1px solid ${C.borde};border-radius:12px;overflow:hidden;">
      <thead>
        <tr style="background:${C.panel};">
          <th style="text-align:left;padding:10px 14px;font-size:11px;font-weight:700;color:${C.suave};text-transform:uppercase;letter-spacing:.5px;">Producto</th>
          <th style="text-align:right;padding:10px 14px;font-size:11px;font-weight:700;color:${C.suave};text-transform:uppercase;letter-spacing:.5px;">Cantidad</th>
        </tr>
      </thead>
      <tbody>${filasProductos}</tbody>
    </table>
    ${notaHtml}
    ${cta}
  `;

  return {
    asunto: `Solicitud de cotización · ${razonSocial}`,
    html: envolver({
      preheader: `${razonSocial} solicita cotización por ${totalProductos} producto${totalProductos === 1 ? '' : 's'}.`,
      contenido,
    }),
  };
}

/* Solicitud de reunión desde el portal de clientes (2026-10-19). Le llega a
   quien agenda (Lisbeth) con el motivo y un botón que abre la Bitácora con la
   actividad ya prellenada. */
export type DatosSolicitudReunion = {
  razonSocial: string;
  rutFmt: string;
  solicitante: string;
  correo?: string | null;
  motivo: string;
  detalle?: string | null;
  enlace?: string | null;
};

export function plantillaSolicitudReunion(datos: DatosSolicitudReunion): PlantillaResultado {
  const razon = String(datos.razonSocial || '').trim() || datos.rutFmt;
  const filas = [
    filaDato('🏢', 'Cliente', razon),
    filaDato('🪪', 'RUT', datos.rutFmt),
    filaDato('🙋', 'Solicita', datos.solicitante),
    datos.correo ? filaDato('✉️', 'Correo', datos.correo) : '',
    filaDato('🗂️', 'Motivo', datos.motivo),
    filaDato('📅', 'Fecha de la solicitud', fechaLarga(), true),
  ].filter(Boolean).join('');
  const detalle = datos.detalle ? nota(`💬&nbsp;&nbsp;<strong>Lo que escribió el cliente:</strong><br/>${escapeHtml(datos.detalle)}`) : '';
  const contenido = `
    ${insignia('📅')}
    ${titulo('Solicitud de reunión', `${razon} quiere agendar una reunión.`)}
    ${tarjetaDatos('Datos de la solicitud', filas)}
    ${detalle}
    ${datos.enlace ? botonCta('Agendar en la Bitácora', datos.enlace) : ''}`;
  return {
    asunto: `Solicitud de reunión · ${razon}`,
    html: envolver({ preheader: `${razon} solicita una reunión: ${datos.motivo}.`, contenido }),
  };
}

export type DatosGuiaDespacho = {
  nombreCliente?: string;
  numeroOc?: string;
  numeroGuia?: string;
  numeroSeguimiento?: string;
  empresaDespacho?: string;
  vendedorNombre?: string;
  vendedorCorreo?: string;
  vendedorCelular?: string;
};

// #4 + #2: envío de la guía de despacho. Asunto = N° de OC.
export function plantillaGuiaDespacho(
  datos: DatosGuiaDespacho,
): PlantillaResultado {
  const cliente = String(datos.nombreCliente || '').trim() || 'Estimado cliente';
  const numeroOc = String(datos.numeroOc || '').trim();
  const numeroGuia = String(datos.numeroGuia || '').trim();
  const seguimiento = String(datos.numeroSeguimiento || '').trim();
  const empresa = String(datos.empresaDespacho || '').trim();
  const vendedor = String(datos.vendedorNombre || '').trim() || 'Equipo AMSODENT';
  const vCorreo = String(datos.vendedorCorreo || '').trim();
  const vCelular = String(datos.vendedorCelular || '').trim();

  const trackingUrl = urlTracking(empresa, seguimiento);
  const filasArr = [
    numeroOc ? filaDato('📋', 'N° Orden de Compra', numeroOc) : '',
    numeroGuia ? filaDato('📄', 'N° Guía de Despacho', numeroGuia) : '',
    empresa ? filaDato('🚚', 'Empresa de despacho', empresa) : '',
    seguimiento ? filaDatoLink('🔎', 'N° de seguimiento', seguimiento, trackingUrl) : '',
  ].filter(Boolean);
  const filas = filasArr
    .map((f, i) =>
      i === filasArr.length - 1
        ? f.replace(new RegExp(`border-bottom:1px solid ${C.bordeTenue};`, 'g'), '')
        : f,
    )
    .join('');

  const contenido = `
    ${insignia('🚚')}
    ${titulo('¡Tu pedido está en camino!', 'Despachamos tu pedido. Adjuntamos la guía de despacho.')}
    <p style="margin:0 0 14px;">Estimado(a) <strong>${escapeHtml(cliente)}</strong>,</p>
    <p style="margin:0 0 20px;color:${C.suave};">
      Te informamos que tu pedido ya fue despachado. Encontrarás la guía de despacho
      adjunta a este correo y, a continuación, los datos para hacer el seguimiento del envío.
    </p>
    ${tarjetaDatos('Datos del despacho', filas)}
    ${etiquetaSeccion('Estado del pedido')}
    ${pasos(2)}
    ${nota(
      trackingUrl
        ? '🔎&nbsp;&nbsp;Haz clic en el N° de seguimiento para ver el estado de tu envío en línea. Adjuntamos además la guía de despacho en PDF y puedes responder a este correo ante cualquier consulta.'
        : '📎&nbsp;&nbsp;Adjuntamos la guía de despacho en PDF. Ante cualquier consulta sobre el envío, puedes responder directamente a este correo.',
    )}
    ${firma(vendedor, vCorreo, vCelular)}`;

  return {
    // #2: el asunto es el N° de la OC.
    asunto: numeroOc || 'Guía de Despacho de tu pedido',
    html: envolver({
      preheader: `Tu pedido${numeroOc ? ` (OC N° ${numeroOc})` : ''} fue despachado. Revisa el seguimiento.`,
      contenido,
    }),
  };
}

export type DatosAgradecimientoInfoDespacho = {
  nombreCliente: string;
  numeroFactura: string;
  numeroCotizacion: string;
  empresaDespacho?: string;
  numeroSeguimiento?: string;
  vendedorNombre?: string;
  vendedorCorreo?: string;
  vendedorCelular?: string;
};

// Agradecimiento al cliente particular con la información de despacho.
// Asunto: "Factura {n} - Cotización {n}".
export function plantillaAgradecimientoInfoDespacho(
  datos: DatosAgradecimientoInfoDespacho,
): PlantillaResultado {
  const cliente = String(datos.nombreCliente || '').trim() || 'Estimado cliente';
  const numeroFactura = String(datos.numeroFactura || '').trim();
  const numeroCotizacion = String(datos.numeroCotizacion || '').trim();
  const empresa = String(datos.empresaDespacho || '').trim();
  const seguimiento = String(datos.numeroSeguimiento || '').trim();
  const vendedor = String(datos.vendedorNombre || '').trim() || 'Equipo AMSODENT';
  const vCorreo = String(datos.vendedorCorreo || '').trim();
  const vCelular = String(datos.vendedorCelular || '').trim();

  const filasArr = [
    numeroFactura ? filaDato('🧾', 'N° Factura', numeroFactura) : '',
    numeroCotizacion ? filaDato('📋', 'N° Cotización', numeroCotizacion) : '',
    empresa ? filaDato('🚚', 'Empresa de despacho', empresa) : '',
    seguimiento ? filaDato('🔎', 'N° de seguimiento', seguimiento) : '',
    filaDato('📅', 'Fecha', fechaLarga(), true),
  ].filter(Boolean);
  const filas = filasArr
    .map((f, i) =>
      i === filasArr.length - 1
        ? f.replace(new RegExp(`border-bottom:1px solid ${C.bordeTenue};`, 'g'), '')
        : f,
    )
    .join('');

  const contenido = `
    ${insignia(`<span style="color:${C.acentoOsc};font-weight:700;">✓</span>`)}
    ${titulo('¡Gracias por tu compra!', 'Te confirmamos los datos del despacho de tu pedido.')}
    <p style="margin:0 0 14px;">Estimado(a) <strong>${escapeHtml(cliente)}</strong>,</p>
    <p style="margin:0 0 20px;color:${C.suave};">
      Agradecemos tu compra en <strong style="color:${C.texto};">Amsodent Medical</strong>.
      A continuación te dejamos el detalle del despacho de tu pedido.
    </p>
    ${tarjetaDatos('Detalle del despacho', filas)}
    ${nota('💬&nbsp;&nbsp;Ante cualquier consulta sobre tu pedido o su entrega, puedes responder directamente a este correo.')}
    ${firma(vendedor, vCorreo, vCelular)}`;

  return {
    asunto: `Factura ${numeroFactura || 'S/N'} - Cotización ${numeroCotizacion || 'S/N'}`,
    html: envolver({
      preheader: `Gracias por tu compra. Factura ${numeroFactura || ''} · Cotización ${numeroCotizacion || ''}.`,
      contenido,
    }),
  };
}

/* Factura o boleta emitida en Bsale (2026-10-07): sale sola al emitirla,
   con el PDF adjunto. Pedido de Ariel: "al generar una guía y/o
   factura/boleta se deben enviar los documentos por correo automáticamente". */
export type DatosDocumentoTributario = {
  tipoDocumento: 'Factura' | 'Boleta';
  numero: string;
  nombreCliente: string;
  numeroCotizacion?: string;
  total?: number | null;
  vendedorNombre?: string;
  vendedorCorreo?: string;
  vendedorCelular?: string;
};

export function plantillaDocumentoTributario(datos: DatosDocumentoTributario): PlantillaResultado {
  const cliente = String(datos.nombreCliente || '').trim() || 'Estimado cliente';
  const tipo = datos.tipoDocumento;
  const numero = String(datos.numero || '').trim();
  const cotizacion = String(datos.numeroCotizacion || '').trim();
  const total = Number(datos.total) > 0 ? `$${Math.round(Number(datos.total)).toLocaleString('es-CL')}` : '';
  const vendedor = String(datos.vendedorNombre || '').trim() || 'Equipo AMSODENT';
  const filasArr = [
    filaDato('🧾', `N° ${tipo}`, numero || 'S/N'),
    cotizacion ? filaDato('📋', 'N° Cotización', cotizacion) : '',
    total ? filaDato('💲', 'Total (IVA incluido)', total) : '',
    filaDato('📅', 'Fecha', fechaLarga(), true),
  ].filter(Boolean);
  const filas = filasArr
    .map((f, i) => (i === filasArr.length - 1 ? f.replace(new RegExp(`border-bottom:1px solid ${C.bordeTenue};`, 'g'), '') : f))
    .join('');
  const contenido = `
    ${insignia(`<span style="color:${C.acentoOsc};font-weight:700;">✓</span>`)}
    ${titulo(`Tu ${tipo.toLowerCase()} electrónica`, `Adjuntamos la ${tipo.toLowerCase()} N° ${escapeHtml(numero || 'S/N')} en PDF.`)}
    <p style="margin:0 0 14px;">Estimado(a) <strong>${escapeHtml(cliente)}</strong>,</p>
    <p style="margin:0 0 20px;color:${C.suave};">
      Gracias por tu compra en <strong style="color:${C.texto};">Amsodent Medical</strong>.
      Te enviamos la ${tipo.toLowerCase()} electrónica de tu pedido; también queda disponible en el SII.
    </p>
    ${tarjetaDatos(`Detalle de la ${tipo.toLowerCase()}`, filas)}
    ${nota('💬&nbsp;&nbsp;Ante cualquier consulta sobre este documento, puedes responder directamente a este correo.')}
    ${firma(vendedor, String(datos.vendedorCorreo || '').trim(), String(datos.vendedorCelular || '').trim())}`;
  return {
    asunto: `${tipo} electrónica N° ${numero || 'S/N'}${cotizacion ? ` · Cotización ${cotizacion}` : ''} · Amsodent Medical`,
    html: envolver({ preheader: `Adjuntamos tu ${tipo.toLowerCase()} N° ${numero}.`, contenido }),
  };
}

// Botón principal (CTA) turquesa centrado.
function botonCta(texto: string, href: string): string {
  if (!href) return '';
  return `<table role="presentation" cellpadding="0" cellspacing="0" align="center" style="margin:6px auto 24px;">
    <tr><td align="center" style="border-radius:10px;background:${C.acento};">
      <a href="${escapeHtml(href)}" target="_blank" rel="noopener" style="display:inline-block;padding:13px 30px;color:#ffffff;font-size:14px;font-weight:700;text-decoration:none;border-radius:10px;letter-spacing:.2px;">
        ${escapeHtml(texto)} →
      </a>
    </td></tr>
  </table>`;
}

// Lista numerada de pasos (paso a paso de acceso).
function listaPasos(items: string[]): string {
  const filas = items
    .map(
      (txt, i) => `<tr>
        <td valign="top" style="width:30px;padding:7px 0;">
          <table role="presentation" cellpadding="0" cellspacing="0"><tr>
            <td width="24" height="24" align="center" valign="middle"
                style="width:24px;height:24px;background:${C.acentoSuave};color:${C.acentoOsc};border-radius:50%;font-size:12px;font-weight:800;line-height:24px;text-align:center;">${i + 1}</td>
          </tr></table>
        </td>
        <td valign="middle" style="padding:7px 0 7px 12px;color:${C.texto};font-size:14px;line-height:1.55;">${txt}</td>
      </tr>`,
    )
    .join('');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 22px;">${filas}</table>`;
}

export type DatosBienvenidaPortal = {
  razonSocial: string;
  rutFmt: string;
  // Correo con el que la persona entrará al portal (el mismo que recibe esto).
  emailAcceso?: string;
  // (2026-10-23) Usuario creado dentro del RUT (tabla portal_usuarios): el
  // saludo va a la persona y el texto aclara a qué cuenta pertenece.
  esUsuario?: boolean;
  nombrePersona?: string | null;
  // (2026-10-23) Reenvío de los datos de acceso a un usuario ya creado,
  // desde el botón «Enviar acceso»: el texto no habla de "se creó su
  // usuario" sino de que se le reenvían sus datos con una clave nueva.
  reenvio?: boolean;
  passwordTemporal: string;
  // Texto legible del período: "1 mes", "3 meses", "Acceso indefinido".
  vigenciaTexto: string;
  // Fecha de expiración legible (vacío si es indefinido).
  expiraTexto?: string;
  urlPortal: string;
};

// Correo de bienvenida cuando el admin habilita el acceso al Portal del
// Cliente (stock). Entrega la clave temporal, el período de acceso y el
// paso a paso para ingresar.
export function plantillaBienvenidaPortal(
  datos: DatosBienvenidaPortal,
): PlantillaResultado {
  const razonSocial = String(datos.razonSocial || '').trim() || datos.rutFmt;
  const clave = String(datos.passwordTemporal || '').trim();
  const url = String(datos.urlPortal || '').trim();
  const emailAcceso = String(datos.emailAcceso || '').trim().toLowerCase();
  const esUsuario = !!datos.esUsuario;
  const reenvio = esUsuario && !!datos.reenvio;
  const nombrePersona = String(datos.nombrePersona || '').trim();

  const filasAcceso = [
    esUsuario ? filaDato('🏢', 'Cuenta', razonSocial) : '',
    filaDato('🪪', 'RUT de acceso', datos.rutFmt),
    emailAcceso ? filaDato('✉️', 'Correo de acceso', emailAcceso) : '',
    filaDato('🔑', 'Clave temporal', clave),
    filaDato('🗓️', 'Vigencia del acceso', datos.vigenciaTexto),
    datos.expiraTexto
      ? filaDato('⏳', 'Acceso válido hasta', datos.expiraTexto, true)
      : filaDato('♾️', 'Sin fecha de término', 'Acceso indefinido', true),
  ]
    .filter(Boolean)
    .join('');

  const pasosAcceso = [
    `Ingrese al portal desde el botón de abajo${url ? '' : ' (le compartiremos el enlace)'}.`,
    `Escriba su <strong>RUT</strong>, su <strong>correo</strong>${emailAcceso ? ` (${escapeHtml(emailAcceso)})` : ''} y la <strong>clave temporal</strong> indicada en este correo.`,
    `Por seguridad, el sistema le pedirá <strong>cambiar la clave</strong> en su primer ingreso.`,
    `Acepte el acuerdo de confidencialidad y comience a declarar su stock y a solicitar cotizaciones.`,
  ];

  const contenido = `
    ${insignia('👋')}
    ${
      reenvio
        ? titulo('Sus datos de acceso al Portal del Cliente', 'Le reenviamos cómo ingresar, con una clave temporal nueva.')
        : titulo('Bienvenido al Portal del Cliente', 'Ya tiene acceso para gestionar su stock con Amsodent.')
    }
    <p style="margin:0 0 14px;">Estimado(a) <strong>${escapeHtml(esUsuario ? nombrePersona || emailAcceso || razonSocial : razonSocial)}</strong>,</p>
    <p style="margin:0 0 20px;color:${C.suave};">
      ${
        reenvio
          ? `Le reenviamos sus datos de acceso al <strong style="color:${C.texto};">Portal del Cliente</strong> de
      Amsodent Medical, dentro de la cuenta de <strong style="color:${C.texto};">${escapeHtml(razonSocial)}</strong>.
      Por seguridad generamos una <strong style="color:${C.texto};">clave temporal nueva</strong>: la anterior ya no sirve.`
          : esUsuario
            ? `Se creó su usuario en el <strong style="color:${C.texto};">Portal del Cliente</strong> de
      Amsodent Medical, dentro de la cuenta de <strong style="color:${C.texto};">${escapeHtml(razonSocial)}</strong>.`
            : `Habilitamos su acceso al <strong style="color:${C.texto};">Portal del Cliente</strong> de
      Amsodent Medical.`
      } Desde ahí podrá declarar el stock de su empresa, recibir alertas
      cuando un producto se acerque al mínimo y solicitar cotizaciones de reposición.
    </p>
    ${tarjetaDatos('Sus datos de acceso', filasAcceso)}
    ${botonCta('Ingresar al portal', url)}
    ${etiquetaSeccion('Cómo acceder, paso a paso')}
    ${listaPasos(pasosAcceso)}
    ${nota('🔒&nbsp;&nbsp;Por su seguridad, no comparta esta clave. Si no solicitó este acceso o necesita ayuda, responda a este correo y le asistiremos.')}
  `;

  return {
    asunto: reenvio
      ? 'Sus datos de acceso · Portal del Cliente Amsodent'
      : esUsuario
        ? 'Su usuario del Portal del Cliente Amsodent'
        : 'Acceso habilitado · Portal del Cliente Amsodent',
    html: envolver({
      preheader: reenvio
        ? `Sus datos de acceso al Portal del Cliente (${datos.vigenciaTexto}). Clave temporal nueva incluida.`
        : esUsuario
          ? `Su usuario del Portal del Cliente está listo (${datos.vigenciaTexto}). Clave temporal incluida.`
          : `Su acceso al Portal del Cliente está habilitado (${datos.vigenciaTexto}). Clave temporal incluida.`,
      contenido,
    }),
  };
}

export type DatosBienvenidaChofer = {
  nombre: string;
  rutFmt: string;
  passwordTemporal: string;
  // Texto legible del período: "1 mes", "3 meses", "Acceso indefinido".
  vigenciaTexto: string;
  // Fecha de expiración legible (vacío si es indefinido).
  expiraTexto?: string;
  urlPortal: string;
};

// Correo de bienvenida cuando el admin habilita el acceso del chofer al Portal
// de Despachos. Entrega la clave temporal, el período y el paso a paso (incluye
// activar la ubicación para el tracking en ruta).
export function plantillaBienvenidaChofer(
  datos: DatosBienvenidaChofer,
): PlantillaResultado {
  const nombre = String(datos.nombre || '').trim() || datos.rutFmt;
  const clave = String(datos.passwordTemporal || '').trim();
  const url = String(datos.urlPortal || '').trim();

  const filasAcceso = [
    filaDato('🪪', 'RUT de acceso', datos.rutFmt),
    filaDato('🔑', 'Clave temporal', clave),
    filaDato('🗓️', 'Vigencia del acceso', datos.vigenciaTexto),
    datos.expiraTexto
      ? filaDato('⏳', 'Acceso válido hasta', datos.expiraTexto, true)
      : filaDato('♾️', 'Sin fecha de término', 'Acceso indefinido', true),
  ]
    .filter(Boolean)
    .join('');

  const pasosAcceso = [
    `Ingresa al portal desde el botón de abajo${url ? '' : ' (te compartiremos el enlace)'}.`,
    `Escribe tu <strong>RUT</strong> y la <strong>clave temporal</strong> indicada en este correo.`,
    `Por seguridad, el sistema te pedirá <strong>cambiar la clave</strong> en tu primer ingreso.`,
    `Acepta el permiso de <strong>ubicación</strong> para que podamos seguir tus despachos mientras estás en ruta.`,
  ];

  const contenido = `
    ${insignia('🚚')}
    ${titulo('Bienvenido al Portal de Despachos', 'Revisa tus viajes asignados y comparte tu ubicación en ruta.')}
    <p style="margin:0 0 14px;">Hola <strong>${escapeHtml(nombre)}</strong>,</p>
    <p style="margin:0 0 20px;color:${C.suave};">
      Habilitamos tu acceso al <strong style="color:${C.texto};">Portal de Despachos</strong> de
      Amsodent Medical. Desde ahí podrás ver los despachos y viajes que tienes asignados,
      actualizar su estado (en ruta, entregado) y reportar tu ubicación en tiempo real.
    </p>
    ${tarjetaDatos('Tus datos de acceso', filasAcceso)}
    ${botonCta('Ingresar al portal', url)}
    ${etiquetaSeccion('Cómo ingresar, paso a paso')}
    ${listaPasos(pasosAcceso)}
    ${nota('🔒&nbsp;&nbsp;Por tu seguridad, no compartas esta clave. Si no solicitaste este acceso o necesitas ayuda, responde a este correo y te asistiremos.')}
  `;

  return {
    asunto: 'Acceso habilitado · Portal de Despachos Amsodent',
    html: envolver({
      preheader: `Tu acceso al Portal de Despachos está habilitado (${datos.vigenciaTexto}). Clave temporal incluida.`,
      contenido,
    }),
  };
}

/* (2026-11-04) Aviso interno al vendedor dueño de la cotización cuando OTRA
   persona carga una orden de compra en ella. Sale junto con el aviso de la
   campana (que en la plataforma levanta una ventana flotante). */
export type DatosOcCargada = {
  vendedorNombre?: string | null;
  cargadoPorNombre: string;
  cargadoPorCorreo?: string | null;
  cliente: string;
  idCotizacion: string;
  nombreCotizacion?: string | null;
  numeroOc?: string | null;
  montoNetoTexto?: string | null;
  fechaOc?: string | null;
  enlace?: string | null;
};

export function plantillaOcCargada(datos: DatosOcCargada): PlantillaResultado {
  const quien = String(datos.cargadoPorNombre || '').trim() || 'Otro usuario';
  const cliente = String(datos.cliente || '').trim() || 'el cliente';
  const nombreCot = String(datos.nombreCotizacion || '').trim();
  const filas = [
    filaDato('🏢', 'Cliente', cliente),
    filaDato('🧾', 'Cotización', `${datos.idCotizacion}${nombreCot ? ` · ${nombreCot}` : ''}`),
    datos.numeroOc ? filaDato('📋', 'N° de orden de compra', datos.numeroOc) : '',
    datos.montoNetoTexto ? filaDato('💰', 'Monto', datos.montoNetoTexto) : '',
    datos.fechaOc ? filaDato('📅', 'Fecha de la OC', datos.fechaOc) : '',
    filaDato('🙋', 'Cargada por', `${quien}${datos.cargadoPorCorreo ? ` (${datos.cargadoPorCorreo})` : ''}`, true),
  ]
    .filter(Boolean)
    .join('');
  const saludo = datos.vendedorNombre ? `Hola ${escapeHtml(datos.vendedorNombre)},` : 'Hola,';
  const contenido = `
    ${insignia('📋')}
    ${titulo('Orden de compra cargada', `${quien} cargó una orden de compra en tu cotización.`)}
    <p style="margin:0 0 14px;">${saludo}</p>
    <p style="margin:0 0 20px;color:${C.suave};">
      Te avisamos porque eres el vendedor responsable de esta cotización. Revisa el documento
      y sigue con el ciclo: guía de despacho, factura y cobranza.
    </p>
    ${tarjetaDatos('Detalle de la orden de compra', filas)}
    ${datos.enlace ? botonCta('Ver la cotización', datos.enlace) : ''}
    ${nota('🔔&nbsp;&nbsp;Este aviso también quedó en tu campana de notificaciones de la plataforma.')}`;
  return {
    asunto: `Orden de compra cargada en tu cotización ${datos.idCotizacion}${datos.numeroOc ? ` · OC ${datos.numeroOc}` : ''}`,
    html: envolver({
      preheader: `${quien} cargó la orden de compra${datos.numeroOc ? ` ${datos.numeroOc}` : ''} de ${cliente} en tu cotización ${datos.idCotizacion}.`,
      contenido,
    }),
  };
}

/* (2026-11-09) Aviso al vendedor cuando en Gestión de compras se declara el
   quiebre de stock de un producto que tiene por despachar. Un correo por
   vendedor con TODAS sus cotizaciones afectadas; el documento de respaldo, si
   lo hay, va adjunto (lo agrega quien envía). Sale junto con los avisos de la
   campana, que también permiten descargar el respaldo. */
export type DatosQuiebreStock = {
  vendedorNombre?: string | null;
  producto: string;
  sku?: string | null;
  motivo?: string | null;
  fechaEstimada?: string | null; // dd-mm-aaaa
  declaradoPorNombre: string;
  declaradoPorCorreo?: string | null;
  cotizaciones: Array<{ id: number; codigo?: string | null; cliente?: string | null; pendiente: number; enlace?: string | null }>;
  respaldoNombre?: string | null; // nombre del adjunto, si va
};

export function plantillaQuiebreStock(datos: DatosQuiebreStock): PlantillaResultado {
  const producto = String(datos.producto || '').trim() || 'Producto sin nombre';
  const quien = String(datos.declaradoPorNombre || '').trim() || 'Compras';
  const cots = datos.cotizaciones || [];
  const n = cots.length;
  const unidades = (u: number) => `${Number(u || 0).toLocaleString('es-CL')} por despachar`;

  const filasProducto = [
    filaDato('📦', 'Producto', producto),
    datos.sku ? filaDato('🏷️', 'SKU', datos.sku) : '',
    datos.fechaEstimada ? filaDato('📅', 'Reposición estimada', datos.fechaEstimada) : '',
    datos.motivo ? filaDato('📝', 'Motivo', datos.motivo) : '',
    filaDato('🙋', 'Declarado por', `${quien}${datos.declaradoPorCorreo ? ` (${datos.declaradoPorCorreo})` : ''}`, true),
  ]
    .filter(Boolean)
    .join('');

  // Una fila por cotización: número (enlace a la plataforma), código y cliente, y lo que falta despachar.
  const filasCotizaciones = cots
    .map((c, i) => {
      const borde = i === n - 1 ? '' : `border-bottom:1px solid ${C.bordeTenue};`;
      const ref = `Cotización #${c.id}`;
      const refHtml = c.enlace
        ? `<a href="${escapeHtml(c.enlace)}" target="_blank" rel="noopener" style="color:${C.acentoOsc};font-weight:700;text-decoration:underline;">${escapeHtml(ref)}</a>`
        : escapeHtml(ref);
      const detalle = [c.codigo, c.cliente].map((v) => String(v || '').trim()).filter(Boolean).join(' · ');
      return `<tr>
    <td style="padding:12px 0;${borde}width:28px;font-size:16px;vertical-align:middle;">🧾</td>
    <td style="padding:12px 8px 12px 0;${borde}vertical-align:middle;">
      <div style="color:${C.titulo};font-size:14px;font-weight:700;">${refHtml}</div>
      ${detalle ? `<div style="color:${C.suave};font-size:12.5px;margin-top:2px;">${escapeHtml(detalle)}</div>` : ''}
    </td>
    <td style="padding:12px 0;${borde}color:${C.titulo};font-size:14px;font-weight:700;text-align:right;vertical-align:middle;white-space:nowrap;">${escapeHtml(unidades(c.pendiente))}</td>
  </tr>`;
    })
    .join('');

  const saludo = datos.vendedorNombre ? `Hola ${escapeHtml(datos.vendedorNombre)},` : 'Hola,';
  const unaSola = n === 1 ? cots[0] : null;
  const contenido = `
    ${insignia('📦')}
    ${titulo('Quiebre de stock', `«${producto}» no está disponible por ahora.`)}
    <p style="margin:0 0 14px;">${saludo}</p>
    <p style="margin:0 0 20px;color:${C.suave};">
      Compras declaró un quiebre de stock en un producto que tienes por despachar en
      ${n === 1 ? 'una de tus cotizaciones' : `${n} de tus cotizaciones`}. Revisa la entrega con el cliente
      ${datos.fechaEstimada ? 'según la fecha estimada de reposición' : 'mientras se repone el producto'}.
    </p>
    ${tarjetaDatos('Producto en quiebre', filasProducto)}
    ${tarjetaDatos(n === 1 ? 'Tu cotización afectada' : 'Tus cotizaciones afectadas', filasCotizaciones)}
    ${unaSola?.enlace ? botonCta('Ver la cotización', unaSola.enlace) : ''}
    ${
      datos.respaldoNombre
        ? nota(`📎&nbsp;&nbsp;El documento de respaldo va adjunto a este correo: <strong style="color:${C.texto};">${escapeHtml(datos.respaldoNombre)}</strong>. También puedes descargarlo desde el aviso en la campana de la plataforma.`)
        : nota('🔔&nbsp;&nbsp;Este aviso también quedó en tu campana de notificaciones de la plataforma.')
    }`;
  const productoCorto = producto.length > 70 ? `${producto.slice(0, 67)}…` : producto;
  return {
    asunto: `Quiebre de stock: ${productoCorto}${datos.sku ? ` (${datos.sku})` : ''} · ${unaSola ? `cotización #${unaSola.id}` : `${n} cotizaciones`}`,
    html: envolver({
      preheader: `${quien} declaró quiebre de stock de «${productoCorto}». Afecta ${unaSola ? `tu cotización #${unaSola.id}` : `${n} de tus cotizaciones`}.`,
      contenido,
    }),
  };
}

/* (2026-12-29) Portal del cliente → «Solicitar demo gratis». Pedido de Ariel:
   lo que llega del formulario se reenvía por correo a quienes coordinan la demo. */
export type DatosSolicitudDemo = {
  rutFmt: string;
  razonSocial: string;
  tipo: string;
  comuna: string;
  region: string;
  contactoNombre: string;
  contactoCargo?: string | null;
  contactoEmail: string;
  contactoTelefono: string;
  intereses: string[];
  mensaje?: string | null;
  /** null = no se pudo revisar. */
  esCliente: boolean | null;
  /** La misma persona volvió a enviar el formulario con otros datos. */
  corregida?: boolean;
  urlBandeja?: string;
};

export function plantillaSolicitudDemo(datos: DatosSolicitudDemo): PlantillaResultado {
  const filas = [
    filaDato('🏢', 'Empresa', datos.razonSocial),
    filaDato('🪪', 'RUT', datos.rutFmt),
    datos.esCliente === null ? '' : filaDato('📇', 'En Clientes', datos.esCliente ? 'Ya es cliente' : 'Todavía no'),
    filaDato('🦷', 'Tipo', datos.tipo),
    filaDato('📍', 'Ubicación', [datos.comuna, datos.region].filter(Boolean).join(', '), true),
  ];
  const contacto = [
    filaDato('👤', 'Nombre', [datos.contactoNombre, datos.contactoCargo].filter(Boolean).join(' · ')),
    filaDatoLink('✉️', 'Correo', datos.contactoEmail, `mailto:${datos.contactoEmail}`),
    filaDatoLink('📞', 'Teléfono', datos.contactoTelefono, `tel:${datos.contactoTelefono.replace(/[^\d+]/g, '')}`, true),
  ];
  const contenido = `
    ${insignia('🗓️')}
    ${titulo(datos.corregida ? 'Solicitud de demo corregida' : 'Nueva solicitud de demo', `${datos.razonSocial} quiere conocer el portal del cliente.`)}
    ${datos.corregida ? `<p style="margin:0 0 18px;color:${C.suave};">La misma persona volvió a enviar el formulario con otros datos. Estos son los vigentes.</p>` : ''}
    ${tarjetaDatos('Contacto', contacto.join(''))}
    ${tarjetaDatos('Empresa', filas.join(''))}
    ${datos.intereses.length ? `${etiquetaSeccion('Le gustaría ver')}<p style="margin:4px 0 18px;">${datos.intereses.map(escapeHtml).join('<br/>')}</p>` : ''}
    ${datos.mensaje ? `${etiquetaSeccion('Mensaje')}<p style="margin:4px 0 22px;">${escapeHtml(datos.mensaje).replace(/\n/g, '<br/>')}</p>` : ''}
    ${botonCta('Ver en la plataforma', String(datos.urlBandeja || ''))}
    ${nota(`Si respondes este correo, le llega a <strong>${escapeHtml(datos.contactoEmail)}</strong>. Después de contactar a la persona, usa «Marcar atendida» en Acceso Portal Clientes.`)}
  `;
  return {
    asunto: `${datos.corregida ? 'Demo del portal (datos corregidos)' : 'Solicitud de demo del portal'}: ${datos.razonSocial}`,
    html: envolver({ preheader: `${datos.contactoNombre} · ${datos.contactoTelefono} · ${datos.contactoEmail}`, contenido }),
  };
}
