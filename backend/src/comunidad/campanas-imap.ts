import { ImapFlow } from 'imapflow';
import { consultasGmail } from './campanas-correo';

/* ── Lectura de contacto@ por IMAP (2026-12-10) ──────────────────────────────
   Producción no tiene la cuenta de servicio de Google (GOOGLE_SERVICE_ACCOUNT_JSON
   + GOOGLE_WORKSPACE_DOMAIN), pero sí la clave de aplicación con que contacto@
   envía los correos (SMTP_USER / SMTP_PASS). Esa misma clave sirve para leer el
   buzón por IMAP: así la campaña marca «Respondió» sin configurar nada en Google.

   Solo se usa para el buzón de SMTP_USER (contacto@). Busca en «Todos» (All
   Mail) para encontrar también lo archivado, con la misma búsqueda de Gmail que
   el camino por API (X-GM-RAW). Si el servidor no es Gmail, busca por remitente.
   Abre el buzón en modo de solo lectura (EXAMINE): no marca nada como leído.

   Variables opcionales: IMAP_HOST / IMAP_PORT (por defecto imap.gmail.com:993)
   y CAMPANAS_IMAP=off para no usarlo. */

export interface CredImap {
  host: string;
  port: number;
  user: string;
  pass: string;
}

export interface RecibidoImap {
  id: string;
  from: string;
  asunto: string;
  fecha: string;
  snippet: string;
  cabeceras: Record<string, string>;
}

const CABECERAS = ['auto-submitted', 'x-autoreply', 'x-autorespond', 'x-autoresponse', 'precedence'];
const TEXTO_MAX_BYTES = 16_000;

/** Credenciales para leer `buzon` por IMAP, si es la casilla SMTP del servidor. */
export function credImapPara(buzon: string, env: NodeJS.ProcessEnv = process.env): CredImap | null {
  if (String(env.CAMPANAS_IMAP || '').trim().toLowerCase() === 'off') return null;
  const user = String(env.SMTP_USER || '').trim();
  const pass = String(env.SMTP_PASS || '');
  if (!user || !pass) return null;
  if (user.toLowerCase() !== String(buzon || '').trim().toLowerCase()) return null;
  const smtpHost = String(env.SMTP_HOST || 'smtp.gmail.com').trim().toLowerCase();
  const host = String(env.IMAP_HOST || '').trim() || (/gmail|google/.test(smtpHost) ? 'imap.gmail.com' : smtpHost.replace(/^smtp\./, 'imap.'));
  const port = Number(env.IMAP_PORT) > 0 ? Number(env.IMAP_PORT) : 993;
  return { host, port, user, pass };
}

/** Cabeceras crudas («Nombre: valor», con líneas plegadas) → mapa en minúsculas. */
export function parsearCabeceras(crudo: string): Record<string, string> {
  const salida: Record<string, string> = {};
  const lineas = String(crudo || '').replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/);
  for (const l of lineas) {
    const i = l.indexOf(':');
    if (i <= 0) continue;
    const nombre = l.slice(0, i).trim().toLowerCase();
    if (nombre && !(nombre in salida)) salida[nombre] = l.slice(i + 1).trim();
  }
  return salida;
}

/** Lo que escribió la persona, sin la cita del correo original ni la firma de «Enviado desde…». */
export function textoPropio(texto: string, esHtml = false): string {
  let t = String(texto || '');
  if (esHtml) {
    t = t
      .replace(/<(style|script)[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<blockquote[\s\S]*$/i, ' ')
      .replace(/<div class="gmail_quote[\s\S]*$/i, ' ')
      .replace(/<br\s*\/?>|<\/(p|div)>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;/gi, "'");
  }
  const propias: string[] = [];
  for (const linea of t.split(/\r?\n/)) {
    const l = linea.trim();
    if (/^>/.test(l)) break;
    if (/^(El|On|Le|Am)\b.{0,200}(escribió|wrote|a écrit|schrieb)\s*:?\s*$/i.test(l)) break;
    if (/^-{2,}\s*(Mensaje original|Original Message|Forwarded message|Mensaje reenviado)/i.test(l)) break;
    if (/^(De|From):\s/i.test(l) && propias.length) break;
    if (/^Enviado desde mi |^Sent from my /i.test(l)) break;
    if (l === '--') break; // separador de firma («-- »)
    propias.push(l);
  }
  return propias.join(' ').replace(/\s+/g, ' ').trim();
}

type Nodo = { part?: string; type: string; disposition?: string; childNodes?: Nodo[] };

/** La primera parte de texto que no es adjunto (texto plano antes que HTML). */
export function parteDeTexto(estructura: Nodo | undefined): { part: string; html: boolean } | null {
  if (!estructura) return null;
  const hojas: Nodo[] = [];
  const recorrer = (n: Nodo) => {
    if (n.childNodes?.length) n.childNodes.forEach(recorrer);
    else hojas.push(n);
  };
  recorrer(estructura);
  const noAdjunto = (n: Nodo) => String(n.disposition || '').toLowerCase() !== 'attachment';
  const plano = hojas.find((n) => String(n.type).toLowerCase() === 'text/plain' && noAdjunto(n));
  const html = hojas.find((n) => String(n.type).toLowerCase() === 'text/html' && noAdjunto(n));
  const elegido = plano || html;
  if (!elegido) return null;
  return { part: elegido.part || '1', html: !plano };
}

async function leerFlujo(flujo: NodeJS.ReadableStream, max: number): Promise<string> {
  const trozos: Buffer[] = [];
  let total = 0;
  for await (const t of flujo as AsyncIterable<Buffer | string>) {
    const b = Buffer.isBuffer(t) ? t : Buffer.from(String(t));
    trozos.push(b);
    total += b.length;
    if (total >= max) break;
  }
  return Buffer.concat(trozos).toString('utf8');
}

/**
 * Correos recibidos en el buzón desde `correos` a partir de `desde` (mismo
 * formato que GmailApiService.buscarRecibidos). Solo lectura.
 */
export async function buscarRecibidosImap(cred: CredImap, correos: string[], desde: Date, max = 200): Promise<RecibidoImap[]> {
  const cliente = new ImapFlow({
    host: cred.host,
    port: cred.port,
    secure: cred.port === 993,
    auth: { user: cred.user, pass: cred.pass },
    logger: false,
    disableAutoIdle: true,
    connectionTimeout: 20_000,
    greetingTimeout: 15_000,
    socketTimeout: 60_000,
  });
  // Sin esto un corte de la conexión a mitad de camino tumba el proceso.
  cliente.on('error', () => undefined);
  await cliente.connect();
  try {
    const carpetas = await cliente.list();
    const todos = carpetas.find((c) => c.specialUse === '\\All');
    const lock = await cliente.getMailboxLock(todos?.path || 'INBOX', { readOnly: true });
    try {
      const gmail = cliente.capabilities.has('X-GM-EXT-1');
      const uids = new Set<number>();
      if (gmail) {
        for (const q of consultasGmail(correos, desde)) {
          const r = await cliente.search({ gmraw: q }, { uid: true });
          for (const u of r || []) uids.add(u);
          if (uids.size >= max) break;
        }
      } else {
        const unicos = [...new Set(correos.map((e) => String(e || '').trim().toLowerCase()).filter(Boolean))];
        const since = new Date(desde.getTime() - 86_400_000);
        for (const e of unicos) {
          const r = await cliente.search({ from: e, since }, { uid: true });
          for (const u of r || []) uids.add(u);
          if (uids.size >= max) break;
        }
      }
      const lista = [...uids].sort((a, b) => b - a).slice(0, max);
      if (!lista.length) return [];

      const mensajes = await cliente.fetchAll(lista.join(','), { uid: true, envelope: true, internalDate: true, bodyStructure: true, headers: CABECERAS }, { uid: true });
      const salida: RecibidoImap[] = [];
      for (const m of mensajes) {
        const de = m.envelope?.from?.[0];
        const cabeceras = parsearCabeceras(m.headers ? m.headers.toString('utf8') : '');
        if (de?.address) cabeceras['from'] = de.name ? `${de.name} <${de.address}>` : de.address;
        const asunto = String(m.envelope?.subject || '');
        if (asunto) cabeceras['subject'] = asunto;
        let snippet = '';
        const parte = parteDeTexto(m.bodyStructure as any);
        if (parte) {
          try {
            const d = await cliente.download(String(m.uid), parte.part, { uid: true, maxBytes: TEXTO_MAX_BYTES });
            if (d?.content) snippet = textoPropio(await leerFlujo(d.content, TEXTO_MAX_BYTES), parte.html).slice(0, 400);
          } catch {
            /* sin el texto, la respuesta igual cuenta */
          }
        }
        const fecha = m.internalDate ? new Date(m.internalDate) : new Date();
        salida.push({
          id: `imap:${m.uid}`,
          from: cabeceras['from'] || '',
          asunto,
          fecha: (Number.isFinite(fecha.getTime()) ? fecha : new Date()).toISOString(),
          snippet,
          cabeceras,
        });
      }
      return salida;
    } finally {
      lock.release();
    }
  } finally {
    await cliente.logout().catch(() => cliente.close());
  }
}
