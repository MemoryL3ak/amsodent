/* ============================================================================
   Gestión de compras — reparto del stock entre cotizaciones (lógica pura)
   ----------------------------------------------------------------------------
   (2026-12-17) Pedido de Ariel: «en la sección por comprar, el stock
   disponible se asigna por lo visto al primer pedido que llega. Esto no debe
   ser así, el stock se debe asignar según lo decidido por el usuario».

   Hasta ahora el stock de cada producto se repartía solo por orden de
   adjudicación (la cotización más antigua primero). Ahora manda la decisión
   del usuario («Repartir stock» en «Por comprar»):

   1. Primero se entregan las unidades que el usuario decidió para cada
      cotización (nunca más de lo que esa cotización tiene por despachar ni
      más de lo que hay en stock).
   2. Lo que quede sin decidir —productos que nadie ha repartido, cotizaciones
      adjudicadas después de la decisión, stock que llegó más tarde— se sigue
      repartiendo por orden de adjudicación. Así nunca queda stock disponible
      sin usar mientras a alguna cotización le falte.

   `demandas` viene ordenada por adjudicación (la más antigua primero).
============================================================================ */

export type Demanda<T = unknown> = {
  ref: T; // la fila a la que se le asigna (vuelve como llave del resultado)
  licitacion_id: number;
  clave: string; // producto del catálogo (SKU en mayúsculas o #id:…)
  pendiente: number; // unidades por despachar
};

// producto → cotización → unidades decididas por el usuario
export type Decisiones = Map<string, Map<number, number>>;

export type Asignacion = { asignado: number; manual: boolean };

export function repartirStock<T>(demandas: Demanda<T>[], stock: Map<string, number>, decisiones: Decisiones): Map<T, Asignacion> {
  const restante = new Map<string, number>();
  for (const [k, v] of stock) restante.set(k, Math.max(0, Number(v) || 0));
  const salida = new Map<T, Asignacion>();
  const tomar = (clave: string, cuanto: number) => {
    const n = Math.max(0, Math.min(cuanto, restante.get(clave) || 0));
    restante.set(clave, (restante.get(clave) || 0) - n);
    return n;
  };

  // 1. Lo decidido por el usuario. Si una cotización trae el mismo producto en
  // dos líneas, la decisión se consume entre ambas.
  const porUsar = new Map<string, number>();
  for (const d of demandas) {
    const decidido = decisiones.get(d.clave)?.get(d.licitacion_id);
    const manual = decidido != null;
    let asignado = 0;
    if (manual && d.clave && d.pendiente > 0) {
      const llave = `${d.licitacion_id}|${d.clave}`;
      const cupo = porUsar.has(llave) ? (porUsar.get(llave) as number) : Math.max(0, Number(decidido) || 0);
      asignado = tomar(d.clave, Math.min(d.pendiente, cupo));
      porUsar.set(llave, cupo - asignado);
    }
    salida.set(d.ref, { asignado, manual });
  }

  // 2. El resto, por orden de adjudicación.
  for (const d of demandas) {
    const a = salida.get(d.ref) as Asignacion;
    if (!d.clave || d.pendiente <= a.asignado) continue;
    a.asignado += tomar(d.clave, d.pendiente - a.asignado);
  }
  return salida;
}
