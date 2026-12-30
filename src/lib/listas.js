// Factor que se aplica a Lista 2 para obtener Lista 3.
// Lista 3 se usa exclusivamente para tipo de compra "Licitación 9 a 24 meses".
// Para cambiar el factor, modificar este valor: afecta a toda la app
// (listado de Productos, formularios Crear/Editar Producto, cotizaciones).
export const FACTOR_LISTA_3 = 1.08;

// Calcula el precio Lista 3 a partir de Lista 2. Retorna 0 si no hay base.
export function calcularLista3(lista2) {
  const base = Number(lista2 ?? 0);
  if (base <= 0) return 0;
  return Math.round(base * FACTOR_LISTA_3);
}

/* ── Costo 1 y Costo 2 (2026-12-22) ──────────────────────────────────────────
   Pedido de Ariel: «Crear nuevo campo Costo 2. Este campo costo 2 se asocia a
   la lista de precios 2, la lista de precios 3 sigue asociada a la lista de
   precios 2. En resumen El costo 1, solo tiene asociado lista de precios 1».

     · `costo`  = Costo 1 → lista 1.
     · `costo2` = Costo 2 → listas 2 y 3.

   Un producto sin costo 2 usa el costo 1 en todas. (2026-12-30) El costo 2 se
   habilita a pedido con «Agregar Costo 2»: vacío o 0 = no habilitado, y las
   listas 2 y 3 siguen al costo 1 aunque este cambie. Misma regla en el servidor:
   backend/src/productos/costos.ts. */
const positivo = (v) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : 0; };

/** Número de lista (1, 2 o 3) escrito como 2, "2", "lista2" o "Lista 2". 0 = sin lista. */
export function numeroDeLista(lista) {
  const m = String(lista ?? "").match(/[123]/);
  return m ? Number(m[0]) : 0;
}

/** Costo del producto para una lista de precios. Sin lista, el costo 1. */
export function costoDeLista(producto, lista) {
  const uno = positivo(producto?.costo);
  return numeroDeLista(lista) >= 2 ? positivo(producto?.costo2) || uno : uno;
}

/** ¿El producto tiene un costo 2 distinto del costo 1? */
export const tieneCosto2Propio = (producto) => positivo(producto?.costo2) > 0 && positivo(producto?.costo2) !== positivo(producto?.costo);
