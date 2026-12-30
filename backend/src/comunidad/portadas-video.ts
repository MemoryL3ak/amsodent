import { leerUrl } from './comunidad-mailing';
import { idYoutube } from './mailing-plantillas';
import { Descarga, OpcionesDescarga, descargarPublico } from './descarga-publica';

/* ── La portada de un video a partir de su link (2026-12-29) ─────────────────
   Ariel, sobre la plantilla «Presentación de la plataforma»: «no se ve la
   imagen del video, se ve solamente esta imagen vacía». Antes la portada solo
   salía sola con YouTube.

   En orden:
     1. YouTube y Google Drive: la dirección de la imagen se arma con el id.
     2. Vimeo, TikTok, Loom y Dailymotion: la dicen en su oEmbed público.
     3. Cualquier otra página: la imagen con que se presenta al compartirla
        (og:image, twitter:image o el `poster` del video).
   Instagram, Facebook, TikTok y los sitios que piden iniciar sesión no suelen
   entregarla: ahí la persona sube una imagen. Aquí no se guarda nada; la pantalla le pone el
   símbolo de reproducir y recién entonces la sube (comunidad-mailing.service). */

export const PORTADA_MAX = 6 * 1024 * 1024;
const PAGINA_MAX = 700 * 1024;
const ESPERA_MS = 8000;

export interface PortadaEncontrada {
  /** La imagen lista para dibujarla en la pantalla, o null si no se consiguió. */
  imagen: string | null;
  /** Por qué no hay portada, dicho para quien arma el correo. */
  motivo: string | null;
}

const hostDe = (u: URL) => u.hostname.toLowerCase().replace(/^(www|m|web|mobile)\./, '');
const esDe = (u: URL, dominio: string) => hostDe(u) === dominio || hostDe(u).endsWith(`.${dominio}`);

/** El id de un archivo de Google Drive (no de una carpeta), o null. */
export function idDrive(enlace: any): string | null {
  const { url } = leerUrl(enlace);
  if (!url) return null;
  const u = new URL(url);
  if (!/^(drive|docs)\.google\.com$/.test(hostDe(u))) return null;
  const id = /\/file\/(?:u\/\d+\/)?d\/([^/]+)/.exec(u.pathname)?.[1] || (/^\/(open|uc|thumbnail)$/.test(u.pathname) ? u.searchParams.get('id') : null);
  return id && /^[\w-]{10,}$/.test(id) ? id : null;
}

/** Imágenes que se pueden pedir directo, de la mejor a la más chica. */
export function imagenesDirectas(enlace: any): string[] {
  const yt = idYoutube(enlace);
  if (yt) return ['maxresdefault', 'hqdefault', 'mqdefault'].map((t) => `https://img.youtube.com/vi/${yt}/${t}.jpg`);
  const drive = idDrive(enlace);
  return drive ? [`https://drive.google.com/thumbnail?id=${drive}&sz=w1280`] : [];
}

/** La consulta oEmbed de los sitios que la tienen, o null. */
export function oembedDe(enlace: any): string | null {
  const { url } = leerUrl(enlace);
  if (!url) return null;
  const u = new URL(url);
  const q = encodeURIComponent(url);
  if (esDe(u, 'vimeo.com')) return `https://vimeo.com/api/oembed.json?width=1280&url=${q}`;
  if (esDe(u, 'tiktok.com')) return `https://www.tiktok.com/oembed?url=${q}`;
  if (esDe(u, 'loom.com')) return `https://www.loom.com/v1/oembed?url=${q}`;
  if (esDe(u, 'dailymotion.com') || esDe(u, 'dai.ly')) return `https://www.dailymotion.com/services/oembed?format=json&url=${q}`;
  return null;
}

const sinEntidades = (s: string) =>
  s.replace(/&(?:amp|#38|#x26);/gi, '&').replace(/&(?:quot|#34|#x22);/gi, '"').replace(/&(?:#39|#x27|apos);/gi, "'").replace(/&(?:#47|#x2f);/gi, '/');

/** Las imágenes con que una página se presenta al compartirla (direcciones completas, sin repetir). */
export function imagenesDePagina(html: string, base: string): string[] {
  const t = String(html || '');
  const atributo = (etiqueta: string, nombre: string) => {
    const m = new RegExp(`\\s${nombre}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i').exec(etiqueta);
    return m ? sinEntidades(sinEntidades(m[1] ?? m[2] ?? m[3] ?? '')).trim() : '';
  };
  const hallados: { peso: number; url: string }[] = [];
  const ORDEN = ['og:image:secure_url', 'og:image', 'og:image:url', 'twitter:image', 'twitter:image:src'];
  for (const m of t.match(/<meta\b[^>]*>/gi) || []) {
    const peso = ORDEN.indexOf((atributo(m, 'property') || atributo(m, 'name')).toLowerCase());
    if (peso >= 0) hallados.push({ peso, url: atributo(m, 'content') });
  }
  for (const m of t.match(/<video\b[^>]*>/gi) || []) hallados.push({ peso: 9, url: atributo(m, 'poster') });
  const salida: string[] = [];
  for (const h of hallados.sort((a, b) => a.peso - b.peso)) {
    if (!h.url || /^data:/i.test(h.url)) continue;
    try {
      const u = new URL(h.url, base);
      if (/^https?:$/.test(u.protocol) && !salida.includes(u.href)) salida.push(u.href);
    } catch { /* dirección mal escrita en la página: se ignora */ }
  }
  return salida.slice(0, 4);
}

/** El tipo real de la imagen por sus primeros bytes (no por lo que diga el sitio), o null. */
export function tipoDeImagen(b: Buffer): string | null {
  if (!b || b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (/^GIF8[79]a$/.test(b.toString('latin1', 0, 6))) return 'image/gif';
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

function motivoSinPortada(enlace: string): string {
  const u = new URL(enlace);
  if (idYoutube(enlace)) return 'YouTube no entregó la portada. Revisa el link y que el video no esté en privado: si lo está, quien reciba el correo tampoco podrá verlo.';
  if (idDrive(enlace)) return 'Drive no entregó la portada. Revisa que el video esté compartido con «Cualquier persona con el enlace»: si no, quien reciba el correo tampoco podrá verlo.';
  if (/^(drive|docs)\.google\.com$/.test(hostDe(u))) return 'Ese link no es de un video de Drive (puede ser una carpeta). Usa el link del video o sube una imagen.';
  const red = [['instagram.com', 'Instagram'], ['facebook.com', 'Facebook'], ['fb.watch', 'Facebook'], ['tiktok.com', 'TikTok']].find(([d]) => esDe(u, d));
  if (red) return `${red[1]} no entrega la portada de sus videos. Sube una imagen, por ejemplo una captura del video.`;
  return 'Ese sitio no entrega la portada del video. Sube una imagen, por ejemplo una captura del video.';
}

type Bajar = (url: string, o: OpcionesDescarga) => Promise<Descarga>;

/** Busca la portada del video. No lanza: si no la consigue, dice por qué. */
export async function buscarPortada(enlace: any, bajar: Bajar = descargarPublico): Promise<PortadaEncontrada> {
  const { url } = leerUrl(enlace);
  if (!url) return { imagen: null, motivo: 'El link del video no es una dirección web válida.' };

  const imagenDe = async (direcciones: string[]): Promise<string | null> => {
    for (const d of direcciones) {
      try {
        const r = await bajar(d, { tipos: /^(image\/|application\/octet-stream|binary\/)/, tope: PORTADA_MAX, esperaMs: ESPERA_MS, acepta: 'image/jpeg,image/png,image/webp,image/*;q=0.8' });
        const tipo = tipoDeImagen(r.datos);
        if (tipo) return `data:${tipo};base64,${r.datos.toString('base64')}`;
      } catch { /* se prueba la siguiente */ }
    }
    return null;
  };
  const deOembed = async (link: string): Promise<string | null> => {
    const consulta = oembedDe(link);
    if (!consulta) return null;
    try {
      const r = await bajar(consulta, { tipos: /json|javascript|text/, tope: 300 * 1024, esperaMs: ESPERA_MS, acepta: 'application/json' });
      const foto = JSON.parse(r.datos.toString('utf8'))?.thumbnail_url;
      return typeof foto === 'string' ? await imagenDe([foto]) : null;
    } catch {
      return null;
    }
  };

  const directas = imagenesDirectas(url);
  let imagen = directas.length ? await imagenDe(directas) : await deOembed(url);
  // La página de Drive (o la de ingreso, si el archivo no está compartido) no trae la imagen del video, solo la de Google.
  if (!imagen && !/^(drive|docs)\.google\.com$/.test(hostDe(new URL(url)))) {
    try {
      const pagina = await bajar(url, { tipos: /html|xml/, tope: PAGINA_MAX, esperaMs: ESPERA_MS, acepta: 'text/html,application/xhtml+xml', cortar: true });
      const final = pagina.url.href;
      // Los links cortos (vm.tiktok.com, un acortador) recién aquí muestran de qué sitio son.
      if (final !== url) imagen = (await imagenDe(imagenesDirectas(final))) || (await deOembed(final));
      if (!imagen && !/^accounts\.google\./.test(pagina.url.hostname)) imagen = await imagenDe(imagenesDePagina(pagina.datos.toString('utf8'), final));
    } catch { /* sin página no hay portada */ }
  }
  return { imagen, motivo: imagen ? null : motivoSinPortada(url) };
}
