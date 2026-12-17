/* ============================================================================
   Conector de Claude · configuración (2026-12-17)
   ----------------------------------------------------------------------------
   Claude se conecta a la plataforma por MCP (Model Context Protocol). Las
   direcciones que se publican aquí tienen que calzar letra por letra con la que
   la persona pega en Claude, por eso salen de una variable y no del encabezado
   Host de la petición (que lo escribe quien llama).

     MCP_URL_PUBLICA   → origen público del backend, sin /api (opcional)
     RAILWAY_PUBLIC_DOMAIN → lo define Railway solo; se usa si falta la anterior
     PUBLIC_APP_URL    → la plataforma web, donde se autoriza la conexión
============================================================================ */

export const MODULO_CONECTOR = 'conector_claude';
export const ALCANCE = 'amsodent:lectura';

const MINUTO = 60_000;
const DIA = 24 * 60 * MINUTO;
export const VIDA_CODIGO_MS = 5 * MINUTO;
export const VIDA_ACCESO_MS = 60 * MINUTO;
/** Se corre con cada renovación: una conexión sin uso por 60 días se cae sola. */
export const VIDA_RENOVACION_MS = 60 * DIA;
/** Si la respuesta de una renovación se pierde, Claude repite con el token viejo. */
export const GRACIA_RENOVACION_MS = 60_000;

const sinBarra = (v: string) => v.trim().replace(/\/+$/, '');

export function origenPublico(): string {
  const propio = sinBarra(String(process.env.MCP_URL_PUBLICA || ''));
  if (propio) return propio;
  const railway = sinBarra(String(process.env.RAILWAY_PUBLIC_DOMAIN || ''));
  if (railway) return `https://${railway.replace(/^https?:\/\//, '')}`;
  return `http://localhost:${Number(process.env.PORT) || 3001}`;
}

/** La dirección que se pega en Claude. */
export const urlConector = () => `${origenPublico()}/api/mcp`;
export const urlMetadatosRecurso = () => `${origenPublico()}/.well-known/oauth-protected-resource/api/mcp`;

export function urlPlataforma(): string {
  return sinBarra(String(process.env.PUBLIC_APP_URL || '')) || 'https://amsodent.vercel.app';
}

/* ── Quién puede pedir una conexión ─────────────────────────────────────────
   Solo Claude. El código de autorización viaja a la dirección de retorno, así
   que esta lista cerrada es la que impide que otra aplicación se lo lleve. Por
   eso mismo no hace falta descargar el documento que Claude publica con sus
   direcciones (CIMD): sería aceptar lo mismo, o más, que lo escrito aquí. */
const RETORNOS_CLAUDE = new Set([
  'https://claude.ai/api/mcp/auth_callback',
  'https://claude.com/api/mcp/auth_callback',
]);

/** Claude Code escucha en el propio equipo, en un puerto cualquiera. */
function esRetornoLocal(uri: string): boolean {
  return /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?\/callback$/.test(uri);
}

export function retornoPermitido(uri: unknown): boolean {
  const u = String(uri ?? '');
  return RETORNOS_CLAUDE.has(u) || esRetornoLocal(u);
}

/** Identificador que entrega el registro dinámico: es el mismo para todos. */
export const CLIENTE_REGISTRADO = 'claude';

/** Claude se identifica con una URL propia (CIMD) o con el registro de arriba. */
export function clientePermitido(id: unknown): boolean {
  const texto = String(id ?? '');
  if (texto === CLIENTE_REGISTRADO) return true;
  try {
    const u = new URL(texto);
    return u.protocol === 'https:' && !u.port && !u.username && !u.password && ['claude.ai', 'claude.com'].includes(u.hostname);
  } catch {
    return false;
  }
}

export function nombreCliente(retorno: string): string {
  return esRetornoLocal(retorno) ? 'Claude Code' : 'Claude';
}

/** El navegador solo puede llamar desde Claude; los servidores no mandan Origin. */
export function origenPermitido(origin: unknown): boolean {
  if (origin == null || origin === '') return true;
  return ['https://claude.ai', 'https://claude.com'].includes(String(origin));
}

/** ¿La solicitud es para este conector? Se tolera la barra final. */
export function recursoCorrecto(recurso: unknown): boolean {
  if (recurso == null || recurso === '') return true;
  return typeof recurso === 'string' && sinBarra(recurso) === urlConector();
}
