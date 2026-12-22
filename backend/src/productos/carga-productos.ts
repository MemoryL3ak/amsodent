/* (2026-12-02) Revisión de cada fila de la carga masiva de productos.

   Nace de la carga de la marca Adicarex: una planilla con las columnas en
   otro orden que sus títulos dejó el estado de 228 productos con un precio
   («2643») y los precios corridos, y otra que traía productos nuevos sin
   nombre hizo fallar el lote entero con un error de la base de datos. El
   navegador ya avisa antes de importar (src/lib/cargaProductos.js); esto es el
   resguardo del servidor, por si la fila llega igual. */

import { costoDeLista } from './costos';

export const ESTADOS_PRODUCTO = ['Activo', 'Inactivo', 'Transitorio', 'Temporal', 'Pendiente Aprobación'];

const plano = (s: any) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

/* El estado con su forma oficial («activo» → «Activo»), o null si no existe. */
export function estadoProductoCanonico(valor: any): string | null {
  const k = plano(valor);
  return ESTADOS_PRODUCTO.find((e) => plano(e) === k) || null;
}

/* Por qué la fila NO se puede cargar (null = se puede). `existe`: el SKU ya
   está en el catálogo. Si el estado es válido, deja en la fila su forma oficial. */
export function motivoFilaNoCargable(fila: Record<string, any>, existe: boolean): string | null {
  const sku = String(fila?.sku ?? '').trim();
  if ('estado' in fila) {
    const canon = estadoProductoCanonico(fila.estado);
    if (!canon) {
      return `${sku}: «${String(fila.estado).trim()}» no es un estado de producto (¿columnas en otro orden?). La fila no se cargó.`;
    }
    fila.estado = canon;
  }
  if (!existe && !String(fila?.nombre ?? '').trim()) {
    return `${sku}: no existe en el catálogo y la fila no trae nombre. No se creó.`;
  }
  // (2026-12-10) Precios y medidas: un número negativo o que no es número no se carga.
  for (const campo of COLUMNAS_NUMERICAS) {
    if (!(campo in fila)) continue;
    const v = fila[campo];
    const n = typeof v === 'number' ? v : Number(String(v).trim());
    if (!Number.isFinite(n) || n < 0) {
      return `${sku}: «${NOMBRE_COLUMNA[campo] || campo}» trae «${String(v).trim()}», que no es un número válido. La fila no se cargó.`;
    }
  }
  return null;
}

/* ── Simulación de la carga masiva (2026-12-10) ──────────────────────────────
   Pedido de Ariel (punto 17 del lote del 2026-12-10): «antes de hacer la carga
   masiva de productos, agregar botón "Simular"; en esta simulación se ven
   duplicados, errores, etc. Después se puede cargar definitivamente».
   La simulación usa las MISMAS revisiones que la carga real (limpiarFilaCarga y
   motivoFilaNoCargable) sin escribir nada, y dice fila por fila si el producto
   se crearía, se actualizaría (con qué cambia), quedaría igual o no se cargaría.

   (2026-12-22) «Costo 2»: el de las listas 2 y 3 (ver costos.ts). */

export const COLUMNAS_NUMERICAS = ['costo', 'costo2', 'lista1', 'lista2', 'peso', 'alto', 'largo', 'ancho'];
const COLUMNAS_PRECIO_CARGA = ['costo', 'costo2', 'lista1', 'lista2'];
export const NOMBRE_COLUMNA: Record<string, string> = {
  sku: 'SKU', sku_marca: 'SKU de marca', nombre: 'Nombre', categoria: 'Categoría', marca: 'Marca', formato: 'Formato',
  costo: 'Costo 1', costo2: 'Costo 2', lista1: 'Lista 1', lista2: 'Lista 2', estado: 'Estado', peso: 'Peso', alto: 'Alto', largo: 'Largo', ancho: 'Ancho',
};

/* La fila sin celdas vacías: lo vacío no pisa lo que el producto ya tiene. */
export function limpiarFilaCarga(row: Record<string, any>): Record<string, any> {
  const limpio: Record<string, any> = {};
  for (const [k, v] of Object.entries(row || {})) {
    if (v === undefined || v === null) continue;
    if (typeof v === 'string' && v.trim() === '') continue;
    limpio[k] = v;
  }
  return limpio;
}

/* SKU repetidos dentro del archivo (sin distinguir mayúsculas): la base no los
   permite. Devuelve cada SKU repetido con las posiciones (desde 0) donde aparece. */
export function duplicadosDeCarga(rows: Record<string, any>[]): { sku: string; posiciones: number[] }[] {
  const vistos = new Map<string, { sku: string; posiciones: number[] }>();
  (rows || []).forEach((r, i) => {
    const sku = String(r?.sku ?? '').trim();
    if (!sku) return;
    const k = sku.toUpperCase();
    if (!vistos.has(k)) vistos.set(k, { sku, posiciones: [] });
    vistos.get(k)!.posiciones.push(i);
  });
  return [...vistos.values()].filter((d) => d.posiciones.length > 1);
}

export type AccionSimulada = 'crear' | 'actualizar' | 'sin_cambios' | 'error' | 'ignorada';
export interface FilaSimulada {
  posicion: number; // índice en el arreglo recibido
  sku: string;
  nombre: string;
  accion: AccionSimulada;
  motivo: string | null;
  avisos: string[];
  cambios: { campo: string; antes: any; despues: any }[];
}
export interface ResultadoSimulacionCarga {
  simulacion: true;
  resumen: { total: number; crear: number; actualizar: number; sin_cambios: number; error: number; ignoradas: number; con_avisos: number; duplicados: number };
  duplicados: { sku: string; posiciones: number[] }[];
  filas: FilaSimulada[];
}

const igualValor = (campo: string, a: any, b: any) => {
  if (COLUMNAS_NUMERICAS.includes(campo)) return (Number(a) || 0) === (Number(b) || 0);
  if (campo === 'marca') return String(a ?? '').trim().replace(/\s+/g, ' ').toLowerCase() === String(b ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
  return String(a ?? '').trim() === String(b ?? '').trim();
};

/* Qué haría la carga con cada fila, sin escribir nada.
   `existentes`: productos del catálogo por SKU exacto (como los busca la carga
   real). `porMayusculas` (opcional): por SKU en mayúsculas, para avisar si el
   SKU ya existe escrito de otra forma (la carga real crearía otro producto). */
export function simularCargaProductos(
  rows: Record<string, any>[],
  existentes: Map<string, Record<string, any>>,
  porMayusculas?: Map<string, Record<string, any>>,
): ResultadoSimulacionCarga {
  const lista = Array.isArray(rows) ? rows : [];
  const duplicados = duplicadosDeCarga(lista);
  const repetida = new Map<number, string>();
  for (const d of duplicados) for (const p of d.posiciones) repetida.set(p, d.sku);

  const filas: FilaSimulada[] = lista.map((row, posicion) => {
    const sku = typeof row?.sku === 'string' ? row.sku.trim() : String(row?.sku ?? '').trim();
    const base: FilaSimulada = { posicion, sku, nombre: String(row?.nombre ?? '').trim(), accion: 'error', motivo: null, avisos: [], cambios: [] };
    if (!sku || typeof row?.sku !== 'string') return { ...base, accion: 'ignorada', motivo: 'La fila no trae SKU: se ignora.' };
    if (repetida.has(posicion)) {
      const d = duplicados.find((x) => x.posiciones.includes(posicion))!;
      return { ...base, motivo: `SKU repetido en el archivo (${d.posiciones.length} veces): la base no permite dos productos con el mismo SKU.` };
    }
    const previo = existentes.get(sku) || null;
    const limpio = limpiarFilaCarga(row);
    const motivo = motivoFilaNoCargable(limpio, !!previo);
    if (motivo) return { ...base, motivo };
    if (!base.nombre && previo) base.nombre = String(previo.nombre ?? '');

    const avisos: string[] = [];
    // Precios en 0 y listas bajo el costo: se cargan, pero casi siempre es un error de la planilla.
    for (const campo of COLUMNAS_PRECIO_CARGA) {
      if (campo in limpio && Number(limpio[campo]) === 0) avisos.push(`${NOMBRE_COLUMNA[campo]} en 0${previo && Number(previo[campo]) > 0 ? ` (hoy tiene ${Number(previo[campo]).toLocaleString('es-CL')})` : ''}`);
    }
    // Cada lista contra su costo: la 1 con el costo 1, la 2 con el costo 2.
    const costos = { costo: limpio.costo ?? previo?.costo, costo2: limpio.costo2 ?? previo?.costo2 };
    for (const campo of ['lista1', 'lista2']) {
      const precio = Number(limpio[campo]);
      const costo = costoDeLista(costos, campo);
      if (campo in limpio && precio > 0 && costo > 0 && precio <= costo) avisos.push(`${NOMBRE_COLUMNA[campo]} menor o igual al costo`);
    }
    if (previo && 'costo' in limpio && !('costo2' in limpio) && Number(previo.costo2) > 0 && !igualValor('costo', previo.costo, limpio.costo)) {
      avisos.push(`Cambia solo el Costo 1: las listas 2 y 3 siguen con el Costo 2 de hoy (${Number(previo.costo2).toLocaleString('es-CL')})`);
    }

    if (!previo) {
      const otra = porMayusculas?.get(sku.toUpperCase());
      if (otra && String(otra.sku) !== sku) avisos.push(`Ya existe «${otra.sku}» (con otras mayúsculas): se crearía otro producto`);
      if (!(Number(limpio.lista1) > 0)) avisos.push('Producto nuevo sin precio de lista 1');
      if (!(Number(limpio.costo) > 0)) avisos.push('Producto nuevo sin costo');
      return { ...base, accion: 'crear', avisos };
    }
    const cambios = Object.keys(limpio)
      .filter((campo) => campo !== 'sku' && !igualValor(campo, previo[campo], limpio[campo]))
      .map((campo) => ({ campo, antes: previo[campo] ?? null, despues: limpio[campo] }));
    return { ...base, accion: cambios.length ? 'actualizar' : 'sin_cambios', avisos, cambios };
  });

  const cuenta = (a: AccionSimulada) => filas.filter((f) => f.accion === a).length;
  return {
    simulacion: true,
    resumen: {
      total: filas.length,
      crear: cuenta('crear'),
      actualizar: cuenta('actualizar'),
      sin_cambios: cuenta('sin_cambios'),
      error: cuenta('error'),
      ignoradas: cuenta('ignorada'),
      con_avisos: filas.filter((f) => f.avisos.length > 0).length,
      duplicados: duplicados.length,
    },
    duplicados,
    filas,
  };
}
