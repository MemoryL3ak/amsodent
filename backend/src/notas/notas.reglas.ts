/* (2026-11-27) Notas adhesivas: reglas puras (sin base de datos).
   Las listas de estilos son la única fuente de verdad del servidor; el espejo
   del frontend está en src/lib/notasEstilos.js. Un valor desconocido no rompe:
   al crear cae en el predeterminado y al editar se ignora. */

// (2026-12-03) Tres colores más: lima, coral y arena.
export const COLORES_NOTA = ['amarillo', 'rosa', 'menta', 'celeste', 'lila', 'naranja', 'turquesa', 'blanco', 'grafito', 'lima', 'coral', 'arena'] as const;
export const PAPELES_NOTA = ['liso', 'lineas', 'cuadros', 'puntos'] as const;
export const LETRAS_NOTA = ['normal', 'manuscrita', 'marcador', 'maquina'] as const;
export const SUJECIONES_NOTA = ['cinta', 'chinche', 'clip', 'ninguna'] as const;

/* (2026-12-03) Pedido de Ariel: «crear barra lateral derecha que permita crear
   post-it (como Reminders)» — «se puede customizar más todavía, hacer mejor».
   Se suman a cada nota (migración 20261203_notas_mejoras.sql):
   · RECORDATORIO: `recordar_at` (cuándo avisar) y `recordado_at` (cuándo la
     persona lo dio por visto). El aviso lo levanta la pantalla cuando llega la
     hora; «posponer» es cambiar `recordar_at`, que vuelve a dejarlo pendiente.
   · Más estilo: tinta (color de la letra), tamaño (normal o ancha) y adorno
     (un sello en la esquina). */
export const TINTAS_NOTA = ['auto', 'negra', 'azul', 'roja', 'verde', 'morada'] as const;
export const TAMANOS_NOTA = ['normal', 'ancha'] as const;
export const ADORNOS_NOTA = ['ninguno', 'importante', 'urgente', 'idea', 'llamar', 'dinero', 'listo', 'pregunta', 'cliente', 'fecha'] as const;
/** Columnas de la migración 20261203: sin ella las notas siguen funcionando sin estos campos. */
export const CAMPOS_MEJORAS_NOTA = ['tinta', 'tamano', 'adorno', 'recordar_at', 'recordado_at'] as const;
export const MIGRACION_NOTAS_MEJORAS =
  'Falta aplicar la migración 20261203_notas_mejoras.sql en Supabase: los recordatorios y los estilos nuevos de las notas todavía no se pueden guardar.';

export const MAX_CONTENIDO_NOTA = 2000;
export const MAX_NOTAS_POR_PERSONA = 200;
export const MAX_RUTA_NOTA = 300;
export const MAX_TITULO_RUTA_NOTA = 80;

export const MIGRACION_NOTAS =
  'Falta aplicar la migración 20261127_notas_adhesivas.sql en Supabase: las notas todavía no se pueden guardar.';

export function sinTablaNotas(error: any): boolean {
  return /(schema cache|does not exist|not find|PGRST205|PGRST204|42P01|42703)/i.test(`${error?.code} ${error?.message}`);
}

export type CamposNota = {
  contenido?: string;
  color?: string;
  papel?: string;
  letra?: string;
  sujecion?: string;
  destacada?: boolean;
  ruta?: string | null;
  ruta_titulo?: string | null;
  flotante?: boolean;
  pos_x?: number | null;
  pos_y?: number | null;
  tinta?: string;
  tamano?: string;
  adorno?: string;
  recordar_at?: string | null;
  recordado_at?: string | null;
};

/* Fecha y hora de un recordatorio: ISO válido y dentro de un margen razonable
   (hasta 5 años adelante; hacia atrás se acepta, queda vencido). Si no, null. */
export function fechaRecordatorio(v: any, ahora: Date = new Date()): string | null {
  if (v === null || v === undefined || v === '') return null;
  const d = new Date(String(v));
  if (Number.isNaN(d.getTime())) return null;
  const limite = 5 * 366 * 86_400_000;
  if (Math.abs(d.getTime() - ahora.getTime()) > limite) return null;
  return d.toISOString();
}

/** Quita los campos de la migración 20261203 (cuando todavía no está aplicada). */
export function sinMejoras<T extends Record<string, any>>(campos: T): Partial<T> {
  const out: Record<string, any> = { ...campos };
  for (const k of CAMPOS_MEJORAS_NOTA) delete out[k];
  return out as Partial<T>;
}

const enLista = (lista: readonly string[], v: any): string | null => {
  const s = String(v ?? '').trim().toLowerCase();
  return lista.includes(s) ? s : null;
};

/* Fracción de la ventana (0 a 1); cualquier otra cosa = sin posición. */
const fraccion = (v: any): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  return Math.min(1, Math.max(0, n));
};

/* Solo rutas internas de la plataforma («/trazabilidad?x=1»). Nunca una URL
   completa ni «//otro-sitio»: la nota lleva a esa ruta con un clic. */
export function rutaInterna(v: any): string | null {
  const s = String(v ?? '').trim();
  if (!s || !s.startsWith('/') || s.startsWith('//') || s.includes('\\') || /[\s<>"]/.test(s)) return null;
  return s.slice(0, MAX_RUTA_NOTA);
}

/* Deja solo los campos conocidos y con valores válidos.
   `parcial` = edición: lo que no viene (o viene inválido) no se toca.
   Sin `parcial` = nota nueva: todo campo queda con su valor o su predeterminado. */
export function limpiarNota(body: any, parcial: boolean): CamposNota {
  const b = body && typeof body === 'object' ? body : {};
  const out: CamposNota = {};
  const trae = (k: string) => Object.prototype.hasOwnProperty.call(b, k);

  if (trae('contenido') || !parcial) {
    out.contenido = String(b.contenido ?? '').replace(/\r\n?/g, '\n').slice(0, MAX_CONTENIDO_NOTA);
  }
  const estilos: Array<[keyof CamposNota, readonly string[]]> = [
    ['color', COLORES_NOTA],
    ['papel', PAPELES_NOTA],
    ['letra', LETRAS_NOTA],
    ['sujecion', SUJECIONES_NOTA],
    ['tinta', TINTAS_NOTA],
    ['tamano', TAMANOS_NOTA],
    ['adorno', ADORNOS_NOTA],
  ];
  for (const [campo, lista] of estilos) {
    const v = enLista(lista, b[campo]);
    if (v) (out as any)[campo] = v;
    else if (!parcial) (out as any)[campo] = lista[0];
  }
  if (trae('destacada') || !parcial) out.destacada = b.destacada === true;
  if (trae('ruta') || !parcial) {
    out.ruta = rutaInterna(b.ruta);
    // Sin ruta no hay título: el título solo acompaña a una ruta válida.
    out.ruta_titulo = out.ruta ? String(b.ruta_titulo ?? '').trim().slice(0, MAX_TITULO_RUTA_NOTA) || null : null;
  }
  if (trae('flotante') || !parcial) out.flotante = b.flotante === true;
  if (trae('pos_x') || !parcial) out.pos_x = fraccion(b.pos_x);
  if (trae('pos_y') || !parcial) out.pos_y = fraccion(b.pos_y);
  // Recordatorio. Cambiar la hora lo deja pendiente otra vez (así funciona
  // «posponer»), salvo que el mismo pedido diga además que ya se vio.
  if (trae('recordar_at') || !parcial) {
    out.recordar_at = fechaRecordatorio(b.recordar_at);
    out.recordado_at = out.recordar_at && trae('recordado_at') ? fechaRecordatorio(b.recordado_at) : null;
  } else if (trae('recordado_at')) {
    out.recordado_at = fechaRecordatorio(b.recordado_at);
  }
  return out;
}

/* Ids del pedido de reordenar: enteros positivos, sin repetir y solo los que
   son de la persona. Devuelve el orden final a guardar. */
export function ordenValido(pedidos: any, propios: number[]): number[] {
  const mios = new Set(propios.map(Number));
  const vistos = new Set<number>();
  const out: number[] = [];
  for (const v of Array.isArray(pedidos) ? pedidos : []) {
    const n = Number(v);
    if (!Number.isInteger(n) || n <= 0 || !mios.has(n) || vistos.has(n)) continue;
    vistos.add(n);
    out.push(n);
  }
  return out;
}
