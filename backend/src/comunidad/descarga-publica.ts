import { lookup } from 'dns/promises';
import { urlPublica } from './rastreo.logica';

/* ── Descargas desde un link que escribió una persona (2026-12-29) ───────────
   Lo usan el rastreo de clínicas (sus páginas web) y la portada de los videos
   del mailing. El servidor solo sale a direcciones públicas: el nombre debe
   resolver fuera de la red interna, y cada redirección se vuelve a revisar. */

const esPrivada = (ip: string) =>
  /^(10\.|127\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(ip) ||
  /^(::1|::|fc|fd|fe80:)/i.test(ip) || /^::ffff:(10\.|127\.|192\.168\.|169\.254\.)/i.test(ip);

/** El nombre debe resolver a una dirección pública; si apunta a la red interna del servidor, no se lee. */
export async function exigirHostPublico(host: string) {
  const direcciones = await lookup(host, { all: true }).catch(() => [] as { address: string }[]);
  if (!direcciones.length) throw new Error('el dominio no existe');
  if (direcciones.some((d) => esPrivada(d.address))) throw new Error('dirección no permitida');
}

export interface Descarga {
  /** Dónde terminó después de las redirecciones. */
  url: URL;
  tipo: string;
  datos: Buffer;
}

export interface OpcionesDescarga {
  /** Qué tipo de contenido se acepta; con otro no se baja nada. */
  tipos: RegExp;
  tope: number;
  esperaMs: number;
  acepta?: string;
  /** Al llegar al tope: quedarse con lo leído (una página) o fallar (una imagen). */
  cortar?: boolean;
}

const AGENTE = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36';

/** Baja una dirección pública (hasta 4 redirecciones). Lanza si no responde bien, no es del tipo pedido o pesa de más. */
export async function descargarPublico(inicio: string, o: OpcionesDescarga): Promise<Descarga> {
  let u = urlPublica(inicio);
  if (!u) throw new Error('dirección no permitida');
  const limite = AbortSignal.timeout(o.esperaMs);
  for (let salto = 0; salto < 5; salto++) {
    await exigirHostPublico(u.hostname);
    const r = await fetch(u.href, { headers: { 'User-Agent': AGENTE, Accept: o.acepta || '*/*', 'Accept-Language': 'es-CL,es;q=0.9' }, redirect: 'manual', signal: limite });
    const soltar = () => void r.body?.cancel().catch(() => undefined);
    if (r.status >= 300 && r.status < 400) {
      const destino = urlPublica(new URL(r.headers.get('location') || '', u).href);
      soltar();
      if (!destino) throw new Error('redirección no permitida');
      u = destino;
      continue;
    }
    const tipo = String(r.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!r.ok || !o.tipos.test(tipo)) {
      soltar();
      throw new Error(r.ok ? `contenido no esperado: ${tipo || 'sin tipo'}` : `HTTP ${r.status}`);
    }
    const trozos: Buffer[] = [];
    let total = 0;
    const lector = r.body?.getReader();
    while (lector) {
      const { done, value } = await lector.read();
      if (done) break;
      trozos.push(Buffer.from(value));
      total += value.length;
      if (total <= o.tope) continue;
      void lector.cancel().catch(() => undefined);
      if (!o.cortar) throw new Error('pesa demasiado');
      break;
    }
    return { url: u, tipo, datos: Buffer.concat(trozos) };
  }
  throw new Error('demasiadas redirecciones');
}
