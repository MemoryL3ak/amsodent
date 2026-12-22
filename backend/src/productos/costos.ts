/* ── Costo 1 y Costo 2 (2026-12-22) ──────────────────────────────────────────
   Pedido de Ariel: «Crear nuevo campo Costo 2. Este campo costo 2 se asocia a
   la lista de precios 2, la lista de precios 3 sigue asociada a la lista de
   precios 2. En resumen El costo 1, solo tiene asociado lista de precios 1».

     · `costo`  = Costo 1 → lista 1.
     · `costo2` = Costo 2 → listas 2 y 3 (la 3 se calcula desde la 2).

   Un producto sin costo 2 usa el costo 1 también para las listas 2 y 3, igual
   que siempre. El equivalente de la pantalla está en src/lib/listas.js. */

export const NOMBRE_COSTO = { costo: 'Costo 1', costo2: 'Costo 2' } as const;
export type CampoCosto = keyof typeof NOMBRE_COSTO;

export const MIGRACION_COSTO2 = 'Falta aplicar la migración 20261222_productos_costo2.sql en Supabase (Costo 2).';

const positivo = (v: any): number => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

/** Número de lista (1, 2 o 3) escrito como 2, '2', 'lista2' o 'Lista 2'. 0 = sin lista. */
export function numeroDeLista(lista: any): 0 | 1 | 2 | 3 {
  const m = String(lista ?? '').match(/[123]/);
  return m ? (Number(m[0]) as 1 | 2 | 3) : 0;
}

/** Qué costo se compara con esa lista de precios. */
export const campoCostoDeLista = (lista: any): CampoCosto => (numeroDeLista(lista) >= 2 ? 'costo2' : 'costo');

/** Costo del producto para una lista: 2 y 3 usan el costo 2 (o el 1 si no tiene). Sin lista, el costo 1. */
export function costoDeLista(p: { costo?: any; costo2?: any } | null | undefined, lista: any): number {
  const uno = positivo(p?.costo);
  return campoCostoDeLista(lista) === 'costo2' ? positivo(p?.costo2) || uno : uno;
}

/* ¿Está la columna `costo2`? Los `select` con las columnas escritas a mano
   fallarían enteros sin la migración, así que preguntan primero. Un «sí» vale
   para siempre; un «no» se vuelve a mirar al minuto. */
let hay: boolean | null = null;
let vistoEn = 0;
export async function hayCosto2(db: any): Promise<boolean> {
  if (hay === true || (hay === false && Date.now() - vistoEn < 60_000)) return hay;
  try {
    const { error } = await db.from('productos').select('costo2').limit(1);
    if (!error) hay = true;
    else if (/costo2/.test(String(error.message || '')) || /^(42703|PGRST204)$/.test(String(error.code || ''))) {
      hay = false;
      vistoEn = Date.now();
    } else return false; // error de otra cosa (conexión): no se recuerda
  } catch {
    return false;
  }
  return hay === true;
}

/** 'costo' o 'costo, costo2' para armar un select de productos. */
export async function columnasCosto(db: any): Promise<string> {
  return (await hayCosto2(db)) ? 'costo, costo2' : 'costo';
}

/** Solo para las pruebas. */
export function olvidarCosto2() {
  hay = null;
  vistoEn = 0;
}

/** El error de guardar `costo2` sin la columna, dicho en claro. */
export const errorDeCosto2 = (error: any): string | null =>
  /costo2/.test(String(error?.message || '')) && /column|schema cache/i.test(String(error?.message || '')) ? MIGRACION_COSTO2 : null;
