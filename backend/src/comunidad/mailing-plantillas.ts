import { APP_PUBLICA_URL } from '../correos/logo';
import { esc, filaImagenAdjunta, leerUrl, marcoMailing, mensajeHtml, OpcionesMarco, personalizar } from './comunidad-mailing';

/* ── Plantillas de campaña para el mailing de Comunidad (2026-11-26) ─────────
   Pedido de Ariel: «generar funcionalidad para generar templates de mailing de
   campañas de marketing. Presentación de plataforma, presentación de productos
   nuevos, lanzamiento de marca, invitación a workshop, hands-on, campañas de
   descuentos».

   Cada plantilla es un dato: qué campos pide (los propios de su tipo) y cómo
   se arma su correo. Todo vive aquí, en el servidor: la pantalla pide el
   catálogo (para dibujar el formulario y la galería) y la vista previa, así
   no hay una segunda copia del diseño que se pueda desincronizar.

   Reglas del HTML (Gmail y Outlook): tablas, estilos en línea, 600 px, sin JS
   ni fuentes externas; el marco (franja, logo propio, pie con la baja) es el
   de comunidad-mailing.ts. Todo lo que escribe la persona pasa por `esc`, y
   los enlaces solo pueden ser http(s).

   El formulario parte con la redacción general ya escrita (`inicial`), pero
   los datos de la campaña —fecha, lugar, productos, precios, código, enlaces—
   parten vacíos: el `ejemplo` solo se ve como texto gris de guía y en la
   miniatura de la galería. Así nadie envía por descuido un dato inventado. */

export type TipoCampo = 'texto' | 'parrafo' | 'lineas' | 'url' | 'productos' | 'opcion' | 'videos' | 'portada';

export interface CampoPlantilla {
  clave: string;
  etiqueta: string;
  tipo: TipoCampo;
  obligatorio?: boolean;
  max?: number;
  /** Texto de guía del formulario y contenido de la miniatura de la galería. */
  ejemplo?: any;
  /** Con qué parte el formulario. Solo redacción general: nunca fechas, precios ni enlaces. */
  inicial?: any;
  ayuda?: string;
  /** Cabe en media fila del formulario. */
  corto?: boolean;
  /** Solo en los campos «opcion»: lo que se puede elegir. */
  opciones?: { valor: string; nombre: string; color?: string }[];
}

interface Tema {
  acento: string; // botón, franja de arriba y detalles
  fondo: string; // fondo del encabezado
  kicker: string;
  titulo: string;
  bajada: string;
}

export interface ProductoPlantilla {
  nombre: string;
  descripcion: string;
  /** (2026-12-10) Precio de lista; si hay oferta, se muestra tachado. */
  precio_normal: string;
  precio_oferta: string;
  imagen: string | null;
  enlace: string | null;
}

/** (2026-12-22) Un video del correo: portada, título y un botón propio que lo abre. */
export interface VideoPlantilla {
  titulo: string;
  descripcion: string;
  enlace: string | null;
  portada: string | null;
  boton_texto: string;
  boton_color: string; // clave de COLORES_BOTON
  boton_estilo: string; // 'relleno' | 'borde'
}

interface Plantilla {
  clave: string;
  nombre: string;
  descripcion: string;
  asunto: string;
  tema: Tema;
  campos: CampoPlantilla[];
  /** El cuerpo del correo. `x.t` es el tema de la plantilla; `x.imagen` y `x.boton` ya vienen armados. */
  filas: (d: Record<string, any>, x: { t: Tema; imagen: string; boton: string }) => string;
}

export const MAX_PRODUCTOS = 8;
const MAX_LINEAS = 8;

/** Lo que se pide de cada producto de «Productos nuevos» (la pantalla dibuja el formulario con esto). */
export const CAMPOS_PRODUCTO: CampoPlantilla[] = [
  { clave: 'nombre', etiqueta: 'Producto', tipo: 'texto', obligatorio: true, max: 120, ejemplo: 'Resina compuesta universal', corto: true },
  { clave: 'precio_normal', etiqueta: 'Precio normal', tipo: 'texto', max: 40, ejemplo: '$21.990 + IVA', corto: true },
  { clave: 'precio_oferta', etiqueta: 'Precio oferta', tipo: 'texto', max: 40, ejemplo: '$18.990 + IVA', corto: true },
  { clave: 'descripcion', etiqueta: 'Descripción', tipo: 'texto', max: 300, ejemplo: 'Jeringa de 4 g. Alta estética y pulido duradero.' },
  { clave: 'imagen', etiqueta: 'Imagen (dirección web)', tipo: 'url', ejemplo: 'https://…/foto-del-producto.jpg', corto: true },
  { clave: 'enlace', etiqueta: 'Link del producto', tipo: 'url', ejemplo: 'https://…/producto', corto: true },
];

/* ── Videos (2026-12-22) ─────────────────────────────────────────────────────
   Pedido de Ariel: «En los templates de presentación de plataforma, permíteme
   agregar videos mediante un link y botón para visualizar. Esto debe ser
   customizado a nivel de botones y cantidad de videos». Un correo no puede
   reproducir un video: se muestra su portada y un botón que lo abre.
   (2026-12-29) Ariel: «no se ve la imagen del video, se ve solamente esta
   imagen vacía». La portada se busca sola para cualquier link (antes, solo
   YouTube) y, si no hay, el correo ya no dibuja un cuadro vacío. */
export const MAX_VIDEOS = 6;

export const COLORES_BOTON = [
  { valor: 'turquesa', nombre: 'Turquesa', color: '#1e9295' },
  { valor: 'azul', nombre: 'Azul', color: '#1d4ed8' },
  { valor: 'verde', nombre: 'Verde', color: '#15803d' },
  { valor: 'naranjo', nombre: 'Naranjo', color: '#c2410c' },
  { valor: 'rojo', nombre: 'Rojo', color: '#dc2626' },
  { valor: 'negro', nombre: 'Negro', color: '#101828' },
];
const ESTILOS_BOTON = [
  { valor: 'relleno', nombre: 'Relleno' },
  { valor: 'borde', nombre: 'Solo borde' },
];
export const TEXTO_BOTON_VIDEO = 'Ver video';

/** Lo que se pide de cada video (la pantalla dibuja el formulario con esto). */
export const CAMPOS_VIDEO: CampoPlantilla[] = [
  { clave: 'enlace', etiqueta: 'Link del video', tipo: 'url', obligatorio: true, ejemplo: 'https://www.youtube.com/watch?v=…', corto: true },
  { clave: 'titulo', etiqueta: 'Título', tipo: 'texto', max: 120, ejemplo: 'Cómo hacer tu primer pedido', corto: true },
  { clave: 'descripcion', etiqueta: 'Descripción', tipo: 'texto', max: 300, ejemplo: 'En dos minutos te mostramos el paso a paso.' },
  { clave: 'boton_texto', etiqueta: 'Texto del botón', tipo: 'texto', max: 40, inicial: TEXTO_BOTON_VIDEO, ejemplo: TEXTO_BOTON_VIDEO, corto: true },
  { clave: 'boton_color', etiqueta: 'Color del botón', tipo: 'opcion', inicial: 'turquesa', opciones: COLORES_BOTON, corto: true },
  { clave: 'boton_estilo', etiqueta: 'Estilo del botón', tipo: 'opcion', inicial: 'relleno', opciones: ESTILOS_BOTON, corto: true },
  // (2026-12-29) La pantalla la busca sola al pegar el link (portadas-video.ts) o la sube la persona.
  { clave: 'portada', etiqueta: 'Portada', tipo: 'portada' },
];

/** El id de un video de YouTube (watch, youtu.be, shorts, embed, live), o null si no es de YouTube. */
export function idYoutube(enlace: any): string | null {
  const { url } = leerUrl(enlace);
  if (!url) return null;
  const u = new URL(url);
  const host = u.hostname.toLowerCase().replace(/^(www|m|music)\./, '');
  let id: string | null = null;
  if (host === 'youtu.be') id = u.pathname.split('/')[1];
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') id = u.searchParams.get('v') || /^\/(?:shorts|embed|live)\/([^/]+)/.exec(u.pathname)?.[1] || null;
  return id && /^[\w-]{6,20}$/.test(id) ? id : null;
}

/* (2026-12-29) Imágenes propias de las plantillas (public/mailing). Los correos
   ya enviados las siguen pidiendo: para cambiar una, se agrega con otro nombre. */
export const IMAGENES_MAILING = `${APP_PUBLICA_URL}/mailing`;

/** La portada guardada; si no hay, la de YouTube, y si tampoco, una de Amsodent: nunca un cuadro vacío. */
const portadaDe = (v: VideoPlantilla): string => {
  const id = v.portada ? null : idYoutube(v.enlace);
  return v.portada || (id ? `https://img.youtube.com/vi/${id}/mqdefault.jpg` : `${IMAGENES_MAILING}/video-portada.jpg`);
};

/* ── Piezas del correo (cada una es una fila <tr> de la tabla de 600 px) ── */

function filaEncabezado(t: Tema, kicker: string, titulo: string, bajada?: string, arriba = ''): string {
  return `<tr><td style="padding:0 26px 18px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${t.fondo}" style="background:${t.fondo};border-radius:12px;">
          <tr><td align="center" style="padding:26px 22px;">
            <div style="font-size:11.5px;line-height:1.4;font-weight:bold;letter-spacing:2px;text-transform:uppercase;color:${t.kicker};margin:0 0 8px;">${esc(kicker)}</div>
            ${arriba}
            ${titulo ? `<div style="font-size:25px;line-height:1.25;font-weight:bold;color:${t.titulo};margin:0;">${esc(titulo)}</div>` : ''}
            ${bajada ? `<div style="font-size:14.5px;line-height:1.5;color:${t.bajada};margin:10px 0 0;">${esc(bajada)}</div>` : ''}
          </td></tr>
        </table>
      </td></tr>`;
}

function filaTexto(texto: string): string {
  const html = mensajeHtml(texto);
  return html ? `<tr><td style="padding:2px 26px 4px;">${html}</td></tr>` : '';
}

/* ── Piezas de «Presentación de la plataforma» (2026-12-29) ──────────────────
   Ariel: «se ve demasiado soso todo». El correo parte con una captura real del
   portal (datos inventados) y los beneficios van en tarjetas con su ícono.
   Los textos siguen siendo texto: con las imágenes bloqueadas se lee igual. */

/** Portada oscura a todo el ancho: título grande, botón y la captura del portal, que sigue el mismo color. */
function filaHeroe(o: { kicker: string; titulo: string; boton: string; url: string | null; imagen: string; alt: string }): string {
  const imagen = `<img src="${esc(o.imagen)}" alt="${esc(o.alt)}" width="600" style="display:block;width:100%;max-width:600px;height:auto;border:0;color:#cdeeee;font-size:13px;" />`;
  return `<tr><td bgcolor="#0b4f51" style="background:#0b4f51;padding:0;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
          <tr><td align="center" style="padding:38px 30px ${o.boton && o.url ? '22px' : '26px'};">
            <div style="font-size:12px;line-height:1.4;font-weight:bold;letter-spacing:2.4px;text-transform:uppercase;color:#7fe0de;margin:0 0 12px;">${esc(o.kicker)}</div>
            <div style="font-size:32px;line-height:1.2;font-weight:bold;letter-spacing:-.3px;color:#ffffff;margin:0;">${esc(o.titulo)}</div>
            ${o.boton && o.url ? `<table role="presentation" cellpadding="0" cellspacing="0" align="center" style="margin:22px auto 0;"><tr><td align="center" bgcolor="#ffffff" style="border-radius:999px;background:#ffffff;">
              <a href="${esc(o.url)}" target="_blank" style="display:inline-block;padding:13px 30px;color:#0b4f51;font-size:15px;line-height:1.3;font-weight:bold;text-decoration:none;border-radius:999px;">${esc(o.boton)}</a>
            </td></tr></table>` : ''}
          </td></tr>
          <tr><td style="font-size:0;line-height:0;">${o.url ? `<a href="${esc(o.url)}" target="_blank" style="text-decoration:none;">${imagen}</a>` : imagen}</td></tr>
        </table>
      </td></tr>
      <tr><td style="height:26px;font-size:0;line-height:0;">&nbsp;</td></tr>`;
}

/* El ícono sale de lo que dice cada línea, porque la persona las edita. Gana la primera palabra que aparece en el texto. */
const ICONOS_BENEFICIO: [string, RegExp][] = [
  ['pedido', /\b(pedid|compr|carrito|repon|reposicion)/],
  ['documento', /\b(cotiza|factura|document|boleta|historial|guia)/],
  ['pago', /\b(pag(a|o|os|ar|ues?)\b|webpay|credito|tarjeta)/],
  ['inventario', /\b(stock|inventario|producto|insumo|bodega|lote|vencimiento)/],
  ['conversar', /\b(ejecutiv|habla|convers|contact|chat|whatsapp|mensaje)/],
  ['agenda', /\b(reunion|agenda|calendario|hora)/],
  ['despacho', /\b(despach|envio|entrega|seguimiento)/],
  ['oferta', /\b(oferta|descuento|promocion|precio)/],
  ['ayuda', /\b(postventa|reclamo|ayuda|soporte|garantia)/],
];
export function iconoDeBeneficio(linea: string): string {
  const t = String(linea || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  let mejor = { pos: Infinity, icono: 'listo' };
  for (const [icono, re] of ICONOS_BENEFICIO) {
    const pos = t.search(re);
    if (pos >= 0 && pos < mejor.pos) mejor = { pos, icono };
  }
  return mejor.icono;
}

/** Cada idea en una tarjeta con su ícono: de a dos por fila, y una bajo la otra en el teléfono. */
function filaTarjetas(items: string[]): string {
  if (!items?.length) return '';
  const tarjeta = (i: string) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#f3fafa" style="background:#f3fafa;border:1px solid #d9eeee;border-radius:14px;border-collapse:separate;"><tr>
            <td width="44" valign="middle" height="66" style="height:66px;padding:12px 0 12px 14px;"><img src="${IMAGENES_MAILING}/icono-${iconoDeBeneficio(i)}.png" alt="" width="44" height="44" style="display:block;width:44px;height:44px;border:0;" /></td>
            <td valign="middle" style="padding:12px 14px 12px 12px;font-size:14px;line-height:1.4;font-weight:bold;color:#0b4f51;">${esc(i)}</td>
          </tr></table>`;
  const filas: string[] = [];
  for (let k = 0; k < items.length; k += 2) {
    const par = items.slice(k, k + 2);
    // Una idea sola al final ocupa todo el ancho. En Outlook las columnas las pone la tabla condicional.
    filas.push(par.length === 1
      ? `<div style="padding:5px;">${tarjeta(par[0])}</div>`
      : `<!--[if mso]><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td width="50%" valign="top"><![endif]-->${par
        .map((i) => `<div style="display:inline-block;width:100%;max-width:276px;vertical-align:top;"><div style="padding:5px;">${tarjeta(i)}</div></div>`)
        .join('<!--[if mso]></td><td width="50%" valign="top"><![endif]-->')}<!--[if mso]></td></tr></table><![endif]-->`);
  }
  return `<tr><td align="center" style="padding:4px 21px 20px;font-size:0;">${filas.join('')}</td></tr>`;
}

function filaBoton(texto: string, url: string | null, color: string): string {
  if (!texto || !url) return '';
  return `<tr><td align="center" style="padding:8px 26px 22px;">
        <table role="presentation" cellpadding="0" cellspacing="0" align="center"><tr><td align="center" bgcolor="${color}" style="border-radius:12px;background:${color};">
          <a href="${esc(url)}" target="_blank" style="display:inline-block;padding:13px 30px;color:#ffffff;font-size:15px;font-weight:bold;text-decoration:none;border-radius:12px;">${esc(texto)}</a>
        </td></tr></table>
      </td></tr>`;
}

function filaLista(titulo: string, items: string[], color: string): string {
  if (!items?.length) return '';
  const filas = items
    .map((i) => `<tr><td width="26" valign="top" style="padding:5px 0;color:${color};font-size:15px;line-height:1.5;font-weight:bold;">&#10003;</td><td valign="top" style="padding:5px 0;color:#344054;font-size:14.5px;line-height:1.5;">${esc(i)}</td></tr>`)
    .join('');
  return `<tr><td style="padding:0 26px 14px;">
        ${titulo ? `<div style="font-size:11.5px;font-weight:bold;letter-spacing:1px;text-transform:uppercase;color:#667085;margin:0 0 4px;">${esc(titulo)}</div>` : ''}
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${filas}</table>
      </td></tr>`;
}

/** Ficha de la actividad: «Fecha · Hora · Lugar · Cupos», solo las filas que tienen dato. */
function filaFicha(pares: [string, string][], color: string): string {
  const conDato = pares.filter(([, v]) => v);
  if (!conDato.length) return '';
  const filas = conDato
    .map(([k, v], i) => {
      const borde = i < conDato.length - 1 ? 'border-bottom:1px solid #eef2f6;' : '';
      return `<tr><td width="112" valign="top" style="padding:11px 8px 11px 16px;${borde}font-size:11.5px;line-height:1.6;font-weight:bold;letter-spacing:.6px;text-transform:uppercase;color:${color};">${esc(k)}</td><td valign="top" style="padding:11px 16px 11px 0;${borde}font-size:14.5px;line-height:1.45;font-weight:bold;color:#101828;">${esc(v)}</td></tr>`;
    })
    .join('');
  return `<tr><td style="padding:0 26px 16px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e4e7ec;border-radius:12px;border-collapse:separate;">${filas}</table>
      </td></tr>`;
}

/** Precio normal tachado + precio oferta destacado; con uno solo, ese se muestra destacado. */
function filaPrecios(p: ProductoPlantilla, color: string): string {
  const normal = String(p.precio_normal || '').trim();
  const oferta = String(p.precio_oferta || '').trim();
  if (!normal && !oferta) return '';
  if (normal && oferta) {
    return `<div style="margin-top:8px;line-height:1.3;">
              <span style="font-size:13px;color:#667085;">Precio normal: <span style="text-decoration:line-through;">${esc(normal)}</span></span><br />
              <span style="font-size:11px;font-weight:bold;letter-spacing:1px;text-transform:uppercase;color:${color};">Oferta</span>
              <span style="font-size:17px;font-weight:bold;color:${color};">${esc(oferta)}</span>
            </div>`;
  }
  return `<div style="font-size:16px;line-height:1.3;font-weight:bold;color:${color};margin-top:8px;">${oferta ? '<span style="font-size:11px;letter-spacing:1px;text-transform:uppercase;">Oferta </span>' : ''}${esc(oferta || normal)}</div>`;
}

function filaProductos(productos: ProductoPlantilla[], color: string): string {
  if (!productos?.length) return '';
  const tarjetas = productos
    .map((p) => {
      const img = p.imagen ? `<img src="${esc(p.imagen)}" alt="${esc(p.nombre)}" width="120" style="display:block;width:120px;height:auto;border:0;border-radius:8px;" />` : '';
      const celdaImagen = img ? `<td width="132" valign="top" style="padding:12px 0 12px 12px;">${p.enlace ? `<a href="${esc(p.enlace)}" target="_blank" style="text-decoration:none;">${img}</a>` : img}</td>` : '';
      return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e4e7ec;border-radius:12px;border-collapse:separate;margin:0 0 10px;"><tr>
          ${celdaImagen}
          <td valign="top" style="padding:12px 14px;">
            <div style="font-size:15.5px;line-height:1.3;font-weight:bold;color:#101828;">${esc(p.nombre)}</div>
            ${p.descripcion ? `<div style="font-size:13.5px;line-height:1.5;color:#475467;margin-top:4px;">${esc(p.descripcion)}</div>` : ''}
            ${filaPrecios(p, color)}
            ${p.enlace ? `<div style="margin-top:8px;"><a href="${esc(p.enlace)}" target="_blank" style="font-size:13px;font-weight:bold;color:${color};text-decoration:underline;">Ver producto</a></div>` : ''}
          </td>
        </tr></table>`;
    })
    .join('');
  return `<tr><td style="padding:4px 26px 8px;">${tarjetas}</td></tr>`;
}

/** Los videos en un panel de color: uno solo va a todo el ancho; si son varios, portada y texto lado a lado (en el teléfono, uno bajo el otro). */
function filaVideos(videos: VideoPlantilla[], titulo: string, t: Tema): string {
  if (!videos?.length) return '';
  const unico = videos.length === 1;
  // Sin el triángulo ▶ en el texto: Gmail lo cambia por un emoji naranjo. El símbolo va dibujado en la portada.
  const boton = (v: VideoPlantilla) => {
    const color = COLORES_BOTON.find((c) => c.valor === v.boton_color)?.color || t.acento;
    const borde = v.boton_estilo === 'borde';
    return `<table role="presentation" cellpadding="0" cellspacing="0"${unico ? ' align="center"' : ''} style="margin:14px ${unico ? 'auto' : '0'} 0;border-collapse:separate;"><tr><td align="center" bgcolor="${borde ? '#ffffff' : color}" style="border-radius:999px;background:${borde ? '#ffffff' : color};border:2px solid ${color};">
            <a href="${esc(v.enlace)}" target="_blank" style="display:inline-block;padding:${unico ? '10px 26px' : '8px 18px'};color:${borde ? color : '#ffffff'};font-size:14px;line-height:1.3;font-weight:bold;text-decoration:none;border-radius:999px;">${esc(v.boton_texto || TEXTO_BOTON_VIDEO)}</a>
          </td></tr></table>`;
  };
  const portada = (v: VideoPlantilla, ancho: number, radio: string) =>
    `<a href="${esc(v.enlace)}" target="_blank" style="text-decoration:none;"><img src="${esc(portadaDe(v))}" alt="${esc(v.titulo || 'Ver el video')}" width="${ancho}" style="display:block;width:100%;max-width:${ancho}px;height:auto;border:0;border-radius:${radio};" /></a>`;
  const texto = (v: VideoPlantilla) =>
    `${v.titulo ? `<div style="font-size:${unico ? 19 : 16}px;line-height:1.3;font-weight:bold;color:#101828;">${esc(v.titulo)}</div>` : ''}${v.descripcion ? `<div style="font-size:14px;line-height:1.5;color:#475467;margin-top:5px;">${esc(v.descripcion)}</div>` : ''}${boton(v)}`;
  const tarjeta = (dentro: string) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#ffffff" style="background:#ffffff;border-radius:14px;border-collapse:separate;margin:0 0 12px;">${dentro}</table>`;
  const tarjetas = videos
    .map((v) =>
      unico
        ? tarjeta(`<tr><td style="font-size:0;line-height:0;">${portada(v, 506, '14px 14px 0 0')}</td></tr><tr><td align="center" style="padding:18px 18px 22px;">${texto(v)}</td></tr>`)
        : tarjeta(`<tr><td style="padding:12px;font-size:0;"><!--[if mso]><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td width="218" valign="top"><![endif]--><div style="display:inline-block;width:100%;max-width:218px;vertical-align:middle;">${portada(v, 218, '10px')}</div><!--[if mso]></td><td valign="top"><![endif]--><div style="display:inline-block;width:100%;max-width:258px;vertical-align:middle;"><div style="padding:8px 6px 8px 16px;">${texto(v)}</div></div><!--[if mso]></td></tr></table><![endif]--></td></tr>`),
    )
    .join('');
  return `<tr><td style="padding:0 26px 22px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#d5efef" style="background:#d5efef;border-radius:18px;border-collapse:separate;"><tr><td style="padding:20px 20px 8px;">
          ${titulo ? `<div style="font-size:21px;line-height:1.25;font-weight:bold;text-align:center;color:${t.titulo};margin:0 0 14px;">${esc(titulo)}</div>` : ''}
          ${tarjetas}
        </td></tr></table>
      </td></tr>`;
}

function filaOferta(t: Tema, kicker: string, oferta: string, sobre: string, vigencia: string): string {
  return `<tr><td style="padding:0 26px 18px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${t.fondo}" style="background:${t.fondo};border-radius:12px;">
          <tr><td align="center" style="padding:26px 22px;">
            ${kicker ? `<div style="font-size:11.5px;line-height:1.4;font-weight:bold;letter-spacing:2px;text-transform:uppercase;color:${t.kicker};margin:0 0 10px;">${esc(kicker)}</div>` : ''}
            ${oferta ? `<div style="font-size:38px;line-height:1.1;font-weight:bold;color:${t.titulo};margin:0;">${esc(oferta)}</div>` : ''}
            ${sobre ? `<div style="font-size:15.5px;line-height:1.45;color:${t.bajada};margin:10px 0 0;">${esc(sobre)}</div>` : ''}
            ${vigencia ? `<table role="presentation" cellpadding="0" cellspacing="0" align="center" style="margin:14px auto 0;"><tr><td bgcolor="#ffffff" style="background:#ffffff;border-radius:999px;padding:6px 14px;font-size:12.5px;line-height:1.3;font-weight:bold;color:${t.bajada};">${esc(vigencia)}</td></tr></table>` : ''}
          </td></tr>
        </table>
      </td></tr>`;
}

function filaCupon(codigo: string, color: string): string {
  if (!codigo) return '';
  return `<tr><td align="center" style="padding:6px 26px 14px;">
        <table role="presentation" cellpadding="0" cellspacing="0" align="center" style="border:2px dashed ${color};border-radius:10px;border-collapse:separate;"><tr><td align="center" style="padding:10px 28px;">
          <div style="font-size:11px;line-height:1.4;font-weight:bold;letter-spacing:1.5px;text-transform:uppercase;color:#667085;">Tu código</div>
          <div style="font-family:'Courier New',Courier,monospace;font-size:22px;line-height:1.3;font-weight:bold;letter-spacing:2px;color:#101828;">${esc(codigo)}</div>
        </td></tr></table>
      </td></tr>`;
}

function filaNota(texto: string): string {
  return texto ? `<tr><td style="padding:0 26px 16px;"><div style="font-size:12px;line-height:1.5;color:#667085;">${esc(texto)}</div></td></tr>` : '';
}

/* ── Las seis plantillas ── */

const SALUDO = 'Hola {nombre}:';
const campoTexto = (inicial: string, ejemplo?: string): CampoPlantilla => ({
  clave: 'texto', etiqueta: 'Mensaje', tipo: 'parrafo', max: 4000, inicial, ejemplo: ejemplo || inicial,
  ayuda: '{nombre} pone el nombre de cada persona. Una línea en blanco separa los párrafos.',
});
const camposBoton = (texto: string, ejemploUrl: string, etiquetaUrl = 'Link del botón'): CampoPlantilla[] => [
  { clave: 'boton_texto', etiqueta: 'Texto del botón', tipo: 'texto', obligatorio: true, max: 60, inicial: texto, ejemplo: texto, corto: true },
  { clave: 'boton_url', etiqueta: etiquetaUrl, tipo: 'url', obligatorio: true, ejemplo: ejemploUrl, corto: true },
];
const camposActividad = (ejemploNombre: string): CampoPlantilla[] => [
  { clave: 'actividad', etiqueta: 'Nombre de la actividad', tipo: 'texto', obligatorio: true, max: 140, ejemplo: ejemploNombre },
  { clave: 'fecha', etiqueta: 'Fecha', tipo: 'texto', obligatorio: true, max: 80, ejemplo: 'Jueves 10 de diciembre de 2026', corto: true },
  { clave: 'hora', etiqueta: 'Hora', tipo: 'texto', max: 60, ejemplo: '18:30 a 21:00 h', corto: true },
  { clave: 'lugar', etiqueta: 'Lugar', tipo: 'texto', obligatorio: true, max: 200, ejemplo: 'Av. Ejemplo 1234, Santiago' },
  { clave: 'cupos', etiqueta: 'Cupos', tipo: 'texto', max: 80, ejemplo: '20 cupos', corto: true },
  { clave: 'relator', etiqueta: 'Relator(a)', tipo: 'texto', max: 140, ejemplo: 'Dra. Nombre Apellido', corto: true },
];

function plantillas(appUrl: string): Plantilla[] {
  const app = String(appUrl || '').replace(/\/+$/, '');
  return [
    {
      clave: 'presentacion_plataforma',
      nombre: 'Presentación de la plataforma',
      descripcion: 'Da a conocer la plataforma en línea de Amsodent y lo que se puede hacer en ella.',
      asunto: 'Conoce la plataforma en línea de Amsodent',
      tema: { acento: '#1e9295', fondo: '#e8f7f7', kicker: '#1e9295', titulo: '#0b4f51', bajada: '#35686a' },
      campos: [
        { clave: 'titulo', etiqueta: 'Título', tipo: 'texto', obligatorio: true, max: 140, inicial: 'Tu clínica, más simple con Amsodent' },
        campoTexto(`${SALUDO}\n\nQueremos presentarte nuestra plataforma en línea: un solo lugar para hacer tus pedidos, revisar tus cotizaciones y facturas y llevar el control del inventario de tu clínica.`),
        {
          clave: 'beneficios', etiqueta: 'Qué puedes hacer (una idea por línea)', tipo: 'lineas',
          inicial: 'Haz y repite tus pedidos en minutos\nRevisa tus cotizaciones, facturas y pagos\nControla el stock de tu clínica y recibe avisos de reposición\nHabla directo con tu ejecutivo',
        },
        { clave: 'videos_titulo', etiqueta: 'Título de los videos', tipo: 'texto', max: 80, inicial: 'Míralo en video', ayuda: 'Solo sale en el correo si agregas al menos un video.' },
        {
          clave: 'videos', etiqueta: 'Videos', tipo: 'videos',
          ayuda: `Opcional, hasta ${MAX_VIDEOS}. Sirve cualquier link que se pueda ver sin iniciar sesión: YouTube, Vimeo, Drive, Instagram… En el correo sale la portada de cada video.`,
        },
        ...camposBoton('Conocer la plataforma', `${app}/portal-cliente`),
      ],
      filas: (d, x) =>
        filaHeroe({
          kicker: 'Plataforma Amsodent', titulo: d.titulo, boton: d.boton_texto, url: d.boton_url,
          imagen: `${IMAGENES_MAILING}/plataforma-portal.jpg`, alt: 'El portal de clientes de Amsodent en el computador y en el teléfono',
        }) + x.imagen + filaTexto(d.texto) + filaTarjetas(d.beneficios) + filaVideos(d.videos, d.videos_titulo, x.t) + x.boton,
    },
    {
      clave: 'productos_nuevos',
      nombre: 'Presentación de productos nuevos',
      descripcion: 'Muestra los productos recién llegados, cada uno con su descripción, precio normal, precio oferta e imagen.',
      asunto: 'Novedades: productos nuevos en Amsodent',
      tema: { acento: '#0e7490', fondo: '#ecfeff', kicker: '#0e7490', titulo: '#164e63', bajada: '#155e75' },
      campos: [
        { clave: 'titulo', etiqueta: 'Título', tipo: 'texto', obligatorio: true, max: 140, inicial: 'Llegaron novedades a nuestro catálogo' },
        campoTexto(`${SALUDO}\n\nSumamos productos nuevos a nuestro catálogo. Te contamos los destacados:`),
        {
          clave: 'productos', etiqueta: 'Productos', tipo: 'productos', obligatorio: true,
          ejemplo: [
            { nombre: 'Resina compuesta universal', descripcion: 'Jeringa de 4 g. Alta estética y pulido duradero.', precio_normal: '$21.990 + IVA', precio_oferta: '$18.990 + IVA' },
            { nombre: 'Adhesivo de un solo paso', descripcion: 'Frasco de 5 ml. Grabado, imprimación y adhesión en una aplicación.', precio_normal: '$27.990 + IVA', precio_oferta: '$24.990 + IVA' },
          ],
          ayuda: `Hasta ${MAX_PRODUCTOS}. La imagen va por su dirección web (debe ser pública y empezar con https://).`,
        },
        ...camposBoton('Ver el catálogo', 'https://amsodentmedical.cl'),
      ],
      filas: (d, x) => filaEncabezado(x.t, 'Productos nuevos', d.titulo) + x.imagen + filaTexto(d.texto) + filaProductos(d.productos, x.t.acento) + x.boton,
    },
    {
      clave: 'lanzamiento_marca',
      nombre: 'Lanzamiento de marca',
      descripcion: 'Anuncia una marca que se suma al catálogo, con su logo y lo que la distingue.',
      asunto: 'Una nueva marca llega a Amsodent',
      tema: { acento: '#1e9295', fondo: '#0f172a', kicker: '#6fd0d2', titulo: '#ffffff', bajada: '#cbd5e1' },
      campos: [
        { clave: 'marca', etiqueta: 'Nombre de la marca', tipo: 'texto', obligatorio: true, max: 80, ejemplo: 'Marca Ejemplo', corto: true },
        { clave: 'logo_url', etiqueta: 'Logo de la marca (dirección web)', tipo: 'url', ejemplo: 'https://…/logo-de-la-marca.png', corto: true },
        { clave: 'titulo', etiqueta: 'Frase de presentación', tipo: 'texto', max: 160, inicial: 'Ya disponible en Amsodent' },
        campoTexto(`${SALUDO}\n\nNos alegra contarte que sumamos una nueva marca a nuestro catálogo, pensada para el trabajo diario de tu clínica.`),
        { clave: 'destacados', etiqueta: 'Qué la distingue (una idea por línea)', tipo: 'lineas', ejemplo: 'Línea completa de restauración\nRespaldo y garantía del fabricante\nStock disponible para despacho inmediato' },
        ...camposBoton('Conocer la marca', 'https://amsodentmedical.cl'),
      ],
      filas: (d, x) => {
        const logo = d.logo_url
          ? `<table role="presentation" cellpadding="0" cellspacing="0" align="center" style="margin:4px auto 14px;"><tr><td bgcolor="#ffffff" style="background:#ffffff;border-radius:10px;padding:12px 18px;"><img src="${esc(d.logo_url)}" alt="${esc(d.marca)}" width="180" style="display:block;width:180px;max-width:100%;height:auto;border:0;" /></td></tr></table>`
          : '';
        return filaEncabezado(x.t, 'Nueva marca en Amsodent', d.marca, d.titulo, logo) + x.imagen + filaTexto(d.texto) + filaLista('', d.destacados, x.t.acento) + x.boton;
      },
    },
    {
      clave: 'workshop',
      nombre: 'Invitación a workshop',
      descripcion: 'Invita a una charla o taller con su fecha, hora, lugar, cupos y link de inscripción.',
      asunto: 'Te invitamos a nuestro próximo workshop',
      tema: { acento: '#4338ca', fondo: '#eef2ff', kicker: '#4338ca', titulo: '#1e1b4b', bajada: '#4338ca' },
      campos: [
        ...camposActividad('Workshop de estética dental'),
        campoTexto(`${SALUDO}\n\nTe invitamos a nuestro próximo workshop: una instancia para aprender, resolver dudas y compartir con colegas.`),
        ...camposBoton('Inscribirme', 'https://…/inscripcion', 'Link de inscripción'),
      ],
      filas: (d, x) =>
        filaEncabezado(x.t, 'Workshop', d.actividad, d.relator ? `Con ${d.relator}` : '') + x.imagen + filaTexto(d.texto) +
        filaFicha([['Fecha', d.fecha], ['Hora', d.hora], ['Lugar', d.lugar], ['Cupos', d.cupos]], x.t.acento) + x.boton,
    },
    {
      clave: 'hands_on',
      nombre: 'Invitación a hands-on',
      descripcion: 'Invita a una jornada práctica: datos de la actividad, qué incluye y link de inscripción.',
      asunto: 'Hands-on Amsodent: cupos limitados',
      tema: { acento: '#c2410c', fondo: '#fff7ed', kicker: '#c2410c', titulo: '#7c2d12', bajada: '#9a3412' },
      campos: [
        ...camposActividad('Hands-on de carillas directas'),
        campoTexto(`${SALUDO}\n\nTe invitamos a un hands-on: una jornada práctica, con cupos limitados, para trabajar directamente con los materiales y la guía de un especialista.`),
        { clave: 'incluye', etiqueta: 'Qué incluye (una idea por línea)', tipo: 'lineas', ejemplo: 'Materiales e instrumental para la práctica\nCertificado de participación\nCoffee break' },
        ...camposBoton('Reservar mi cupo', 'https://…/inscripcion', 'Link de inscripción'),
      ],
      filas: (d, x) =>
        filaEncabezado(x.t, 'Hands-on · Curso práctico', d.actividad, d.relator ? `Con ${d.relator}` : '') + x.imagen + filaTexto(d.texto) +
        filaFicha([['Fecha', d.fecha], ['Hora', d.hora], ['Lugar', d.lugar], ['Cupos', d.cupos]], x.t.acento) +
        filaLista('Incluye', d.incluye, x.t.acento) + x.boton,
    },
    {
      clave: 'descuentos',
      nombre: 'Campaña de descuentos',
      descripcion: 'Destaca una oferta: el descuento, sobre qué aplica, su vigencia y el código.',
      asunto: 'Oferta especial para la Comunidad Amsodent',
      tema: { acento: '#be123c', fondo: '#fff1f2', kicker: '#be123c', titulo: '#be123c', bajada: '#9f1239' },
      campos: [
        { clave: 'oferta', etiqueta: 'La oferta', tipo: 'texto', obligatorio: true, max: 60, ejemplo: '20 % de descuento', corto: true, ayuda: 'El porcentaje o el texto de la oferta: va en grande.' },
        { clave: 'sobre', etiqueta: 'Sobre qué aplica', tipo: 'texto', max: 160, ejemplo: 'en toda la línea de resinas', corto: true },
        { clave: 'vigencia', etiqueta: 'Vigencia', tipo: 'texto', max: 100, ejemplo: 'Hasta el 30 de noviembre de 2026', corto: true },
        { clave: 'codigo', etiqueta: 'Código de descuento', tipo: 'texto', max: 40, ejemplo: 'COMUNIDAD20', corto: true },
        { clave: 'titulo', etiqueta: 'Encabezado', tipo: 'texto', max: 80, inicial: 'Oferta para la Comunidad Amsodent' },
        campoTexto(`${SALUDO}\n\nPreparamos un descuento pensado para ti.`),
        { clave: 'condiciones', etiqueta: 'Condiciones (letra chica)', tipo: 'texto', max: 300, ejemplo: 'No acumulable con otras promociones. Hasta agotar stock.' },
        ...camposBoton('Aprovechar la oferta', 'https://amsodentmedical.cl'),
      ],
      filas: (d, x) => filaOferta(x.t, d.titulo, d.oferta, d.sobre, d.vigencia) + x.imagen + filaTexto(d.texto) + filaCupon(d.codigo, x.t.acento) + x.boton + filaNota(d.condiciones),
    },
  ];
}

export const CLAVES_PLANTILLA = plantillas('').map((p) => p.clave);

const buscar = (clave: any, appUrl = ''): Plantilla | null => plantillas(appUrl).find((p) => p.clave === String(clave || '')) || null;

const limpio = (v: any, max: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const parrafo = (v: any, max: number) => String(v ?? '').replace(/\r/g, '').trim().slice(0, max);
const lineas = (v: any) =>
  (Array.isArray(v) ? v : String(v ?? '').split('\n')).map((l) => limpio(l, 160)).filter(Boolean).slice(0, MAX_LINEAS);

/** Los datos de la plantilla tal como llegan: un objeto, o su JSON (el formulario viaja como multipart). */
export function leerDatosPlantilla(v: any): Record<string, any> {
  if (v && typeof v === 'object' && !Array.isArray(v)) return v;
  if (typeof v === 'string' && v.trim()) {
    try {
      const o = JSON.parse(v);
      if (o && typeof o === 'object' && !Array.isArray(o)) return o;
    } catch {
      /* no era JSON: sin datos */
    }
  }
  return {};
}

/**
 * Revisa y ordena lo escrito en el formulario de una plantilla. Devuelve los
 * datos limpios (textos recortados, listas sin líneas vacías, enlaces con
 * https://) y qué falta o está mal. `datos` sirve para la vista previa aunque
 * haya problemas: lo que falta simplemente no se dibuja.
 */
export function validarPlantilla(clave: any, crudo: any): { clave: string | null; datos: Record<string, any>; problemas: string[] } {
  const p = buscar(clave);
  if (!p) return { clave: null, datos: {}, problemas: ['Esa plantilla no existe: elige una de la galería.'] };
  const entrada = leerDatosPlantilla(crudo);
  const datos: Record<string, any> = {};
  const problemas: string[] = [];
  const falta = (c: CampoPlantilla) => problemas.push(`Falta completar «${c.etiqueta.replace(/\s*\(.*\)$/, '')}».`);
  const enlace = (v: any, que: string): string | null => {
    const r = leerUrl(v);
    if (!r.url && !r.vacia) problemas.push(`${que} no es una dirección web válida.`);
    return r.url;
  };
  for (const c of p.campos) {
    const v = entrada[c.clave];
    if (c.tipo === 'texto') {
      datos[c.clave] = limpio(v, c.max || 160);
      if (!datos[c.clave] && c.obligatorio) falta(c);
    } else if (c.tipo === 'parrafo') {
      datos[c.clave] = parrafo(v, c.max || 4000);
      if (!datos[c.clave] && c.obligatorio) falta(c);
    } else if (c.tipo === 'lineas') {
      datos[c.clave] = lineas(v);
      if (!datos[c.clave].length && c.obligatorio) falta(c);
    } else if (c.tipo === 'url') {
      datos[c.clave] = enlace(v, `«${c.etiqueta.replace(/\s*\(.*\)$/, '')}»`);
      if (!datos[c.clave] && c.obligatorio && leerUrl(v).vacia) falta(c);
    } else if (c.tipo === 'videos') {
      const lista: VideoPlantilla[] = [];
      const opcion = (opciones: { valor: string }[], valor: any) => (opciones.some((o) => o.valor === valor) ? String(valor) : opciones[0].valor);
      (Array.isArray(v) ? v : []).slice(0, MAX_VIDEOS).forEach((crudoVideo: any, i: number) => {
        const video: VideoPlantilla = {
          titulo: limpio(crudoVideo?.titulo, 120),
          descripcion: limpio(crudoVideo?.descripcion, 300),
          enlace: enlace(crudoVideo?.enlace, `El link del video ${i + 1}`),
          portada: enlace(crudoVideo?.portada, `La portada del video ${i + 1}`),
          boton_texto: limpio(crudoVideo?.boton_texto, 40) || TEXTO_BOTON_VIDEO,
          boton_color: opcion(COLORES_BOTON, crudoVideo?.boton_color),
          boton_estilo: opcion(ESTILOS_BOTON, crudoVideo?.boton_estilo),
        };
        const sinLink = leerUrl(crudoVideo?.enlace).vacia;
        if (sinLink && !video.titulo && !video.descripcion && !String(crudoVideo?.portada || '').trim()) return; // quedó en blanco: no cuenta
        if (sinLink) problemas.push(`Al video ${i + 1} le falta su link.`);
        lista.push(video);
      });
      datos[c.clave] = lista;
      if (!lista.length && c.obligatorio) problemas.push('Agrega al menos un video.');
    } else {
      const lista: ProductoPlantilla[] = [];
      (Array.isArray(v) ? v : []).slice(0, MAX_PRODUCTOS).forEach((crudoProducto: any, i: number) => {
        const prod = {
          nombre: limpio(crudoProducto?.nombre, 120),
          descripcion: limpio(crudoProducto?.descripcion, 300),
          // `precio` es el campo único de antes (borradores guardados): vale como precio normal.
          precio_normal: limpio(crudoProducto?.precio_normal ?? crudoProducto?.precio, 40),
          precio_oferta: limpio(crudoProducto?.precio_oferta, 40),
          imagen: enlace(crudoProducto?.imagen, `La imagen del producto ${i + 1}`),
          enlace: enlace(crudoProducto?.enlace, `El link del producto ${i + 1}`),
        };
        const algo = prod.nombre || prod.descripcion || prod.precio_normal || prod.precio_oferta || prod.imagen || prod.enlace || String(crudoProducto?.imagen || crudoProducto?.enlace || '').trim();
        if (!algo) return; // una tarjeta que quedó en blanco no cuenta
        if (!prod.nombre) problemas.push(`Al producto ${i + 1} le falta el nombre.`);
        lista.push(prod);
      });
      datos[c.clave] = lista;
      if (!lista.length && c.obligatorio) problemas.push('Agrega al menos un producto.');
    }
  }
  return { clave: p.clave, datos, problemas };
}

/** ¿Algún texto de la plantilla usa {nombre}? (para avisar de los destinatarios sin nombre). */
export function plantillaUsaNombre(datos: Record<string, any>): boolean {
  return /\{\s*nombre\s*\}/i.test(JSON.stringify(datos || {}));
}

/** {nombre} en todos los textos (no en los enlaces): así no queda ningún marcador sin reemplazar. */
function personalizarDatos(p: Plantilla, datos: Record<string, any>, nombre: string): Record<string, any> {
  const out: Record<string, any> = { ...datos };
  for (const c of p.campos) {
    const v = datos[c.clave];
    if (c.tipo === 'texto' || c.tipo === 'parrafo') out[c.clave] = personalizar(String(v ?? ''), nombre).trim();
    else if (c.tipo === 'lineas') out[c.clave] = (Array.isArray(v) ? v : []).map((l: string) => personalizar(l, nombre).trim()).filter(Boolean);
    else if (c.tipo === 'productos') {
      out[c.clave] = (Array.isArray(v) ? v : []).map((x: ProductoPlantilla) => ({
        ...x, nombre: personalizar(x.nombre, nombre).trim(), descripcion: personalizar(x.descripcion, nombre).trim(),
        precio_normal: personalizar(x.precio_normal || '', nombre).trim(), precio_oferta: personalizar(x.precio_oferta || '', nombre).trim(),
      }));
    } else if (c.tipo === 'videos') {
      out[c.clave] = (Array.isArray(v) ? v : []).map((x: VideoPlantilla) => ({
        ...x, titulo: personalizar(x.titulo, nombre).trim(), descripcion: personalizar(x.descripcion, nombre).trim(), boton_texto: personalizar(x.boton_texto, nombre).trim(),
      }));
    } else out[c.clave] = v || null;
  }
  return out;
}

export interface OpcionesPlantilla extends OpcionesMarco {
  conImagen?: boolean; // lleva la imagen adjunta (cid), bajo el encabezado
  imagenUrl?: string | null;
  /** Vista previa mientras se escribe: el botón se dibuja aunque todavía no tenga su link. */
  borrador?: boolean;
}

/**
 * El correo completo de una persona con la plantilla `clave`. `datos` son los
 * de `validarPlantilla` (ya limpios). Devuelve '' si la plantilla no existe.
 */
export function htmlPlantilla(clave: any, datos: Record<string, any>, d: { nombre: string }, opciones: OpcionesPlantilla): string {
  const p = buscar(clave);
  if (!p) return '';
  const x = personalizarDatos(p, datos || {}, d?.nombre || '');
  // Un video sin link no sale en el correo; en la vista previa se dibuja igual, mientras se escribe.
  if (Array.isArray(x.videos)) x.videos = x.videos.map((v: VideoPlantilla) => ({ ...v, enlace: v.enlace || (opciones.borrador ? '#' : null) })).filter((v: VideoPlantilla) => v.enlace);
  x.boton_url = x.boton_url || (opciones.borrador ? '#' : null);
  const boton = filaBoton(x.boton_texto, x.boton_url, p.tema.acento);
  const imagen = filaImagenAdjunta(opciones.conImagen, opciones.imagenUrl);
  return marcoMailing(p.filas(x, { t: p.tema, imagen, boton }), { logoUrl: opciones.logoUrl, urlBaja: opciones.urlBaja, anio: opciones.anio, barra: `background:${p.tema.acento};` });
}

const valorDe = (c: CampoPlantilla, cual: 'inicial' | 'ejemplo') => {
  const v = cual === 'ejemplo' ? (c.ejemplo ?? c.inicial) : c.inicial;
  if (c.tipo === 'productos') return Array.isArray(v) ? v.map((x: any) => ({ nombre: '', descripcion: '', precio_normal: '', precio_oferta: '', imagen: '', enlace: '', ...x })) : [];
  if (c.tipo === 'videos') return Array.isArray(v) ? v : [];
  return String(v ?? '');
};

/**
 * El catálogo para la pantalla: cada plantilla con sus campos (para dibujar el
 * formulario), con qué parte el formulario (`inicial`) y su correo de ejemplo
 * (`html_ejemplo`, la miniatura de la galería).
 */
export function catalogoPlantillas(opciones: { appUrl: string; logoUrl: string; anio?: number }) {
  return plantillas(opciones.appUrl).map((p) => {
    const ejemplo = Object.fromEntries(p.campos.map((c) => [c.clave, valorDe(c, 'ejemplo')]));
    // Los links de ejemplo con «…» son solo texto de guía: en la miniatura el botón apunta a la aplicación.
    for (const c of p.campos) if (c.tipo === 'url' && String(ejemplo[c.clave]).includes('…')) ejemplo[c.clave] = c.clave === 'boton_url' ? opciones.appUrl : '';
    const v = validarPlantilla(p.clave, ejemplo);
    return {
      clave: p.clave,
      nombre: p.nombre,
      descripcion: p.descripcion,
      asunto: p.asunto,
      color: p.tema.acento,
      campos: p.campos.map((c) => ({
        clave: c.clave, etiqueta: c.etiqueta, tipo: c.tipo, obligatorio: !!c.obligatorio, max: c.max || null, corto: !!c.corto, ayuda: c.ayuda || null,
        ejemplo: c.tipo === 'productos' || c.tipo === 'videos' ? null : String(c.ejemplo ?? c.inicial ?? ''),
        // Los videos traen además qué se pide de cada uno, con qué parte y cuántos caben.
        ...(c.tipo === 'videos'
          ? { max_items: MAX_VIDEOS, campos_item: CAMPOS_VIDEO.map((i) => ({ ...i, obligatorio: !!i.obligatorio, max: i.max || null, corto: !!i.corto, ayuda: i.ayuda || null, inicial: String(i.inicial ?? '') })) }
          : {}),
      })),
      inicial: Object.fromEntries(p.campos.map((c) => [c.clave, valorDe(c, 'inicial')])),
      html_ejemplo: htmlPlantilla(p.clave, v.datos, { nombre: 'Ana' }, { logoUrl: opciones.logoUrl, urlBaja: null, anio: opciones.anio }),
    };
  });
}

export function nombreDePlantilla(clave: any): string | null {
  return buscar(clave)?.nombre || null;
}
