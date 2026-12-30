/* ============================================================================
   Gestión de compras — reparto del stock entre cotizaciones (lógica pura)
   ----------------------------------------------------------------------------
   (2026-12-17) Pedido de Ariel: «en la sección por comprar, el stock
   disponible se asigna por lo visto al primer pedido que llega. Esto no debe
   ser así, el stock se debe asignar según lo decidido por el usuario».

   (2026-12-30) Pedido de Ariel: «la columna "Asignado" debe ser ingresada
   manualmente, yo mismo debo ingresar el stock que se le asignará a ese
   producto. El stock debe ir mutando en base a la asignación que yo haga».
   Ya no se asigna nada solo. Son dos cuentas distintas:

   1. `asignado`: SOLO lo que ingresó el usuario (en «Cotizaciones» o con
      «Repartir stock»), nunca más de lo que esa cotización tiene por despachar
      ni más de lo que hay en stock. Es lo que muestra «Cotizaciones» y lo que
      descuenta el stock libre.
   2. `cubierto`: lo que NO hay que comprar. Es lo asignado más el stock que
      todavía está libre, contado por orden de adjudicación. Si «Por comprar»
      mirara solo lo asignado, pediría comprar unidades que están en bodega.

   `demandas` viene ordenada por adjudicación (la más antigua primero).
============================================================================ */

export type Demanda<T = unknown> = {
  ref: T; // la fila a la que se le asigna (vuelve como llave del resultado)
  licitacion_id: number;
  clave: string; // producto del catálogo (SKU en mayúsculas o #id:…)
  pendiente: number; // unidades por despachar
};

// producto → cotización → unidades asignadas por el usuario
export type Decisiones = Map<string, Map<number, number>>;
// Como están guardadas: `base` = lo que esa cotización llevaba despachado al asignar (null = no se sabe).
export type DecisionesGuardadas = Map<string, Map<number, { cantidad: number; base: number | null }>>;

export type Asignacion = { asignado: number; cubierto: number };

/* (2026-12-30) Lo que se despachó después de asignar ya salió del stock: consume
   la asignación. `despachado` = lo despachado hoy, por «cotización|producto». */
export function decisionesVigentes(guardadas: DecisionesGuardadas, despachado: Map<string, number>): Decisiones {
  const vigentes: Decisiones = new Map();
  for (const [clave, porLic] of guardadas) {
    const m = new Map<number, number>();
    for (const [licId, d] of porLic) {
      const salieron = d.base == null ? 0 : Math.max(0, (despachado.get(`${licId}|${clave}`) || 0) - d.base);
      m.set(licId, Math.max(0, d.cantidad - salieron));
    }
    vigentes.set(clave, m);
  }
  return vigentes;
}

export function repartirStock<T>(demandas: Demanda<T>[], stock: Map<string, number>, decisiones: Decisiones): Map<T, Asignacion> {
  const restante = new Map<string, number>();
  for (const [k, v] of stock) restante.set(k, Math.max(0, Number(v) || 0));
  const salida = new Map<T, Asignacion>();
  const tomar = (clave: string, cuanto: number) => {
    const n = Math.max(0, Math.min(cuanto, restante.get(clave) || 0));
    restante.set(clave, (restante.get(clave) || 0) - n);
    return n;
  };

  // 1. Lo asignado por el usuario. Si una cotización trae el mismo producto en
  // dos líneas, la asignación se consume entre ambas.
  const porUsar = new Map<string, number>();
  for (const d of demandas) {
    const decidido = decisiones.get(d.clave)?.get(d.licitacion_id);
    let asignado = 0;
    if (decidido != null && d.clave && d.pendiente > 0) {
      const llave = `${d.licitacion_id}|${d.clave}`;
      const cupo = porUsar.has(llave) ? (porUsar.get(llave) as number) : Math.max(0, Number(decidido) || 0);
      asignado = tomar(d.clave, Math.min(d.pendiente, cupo));
      porUsar.set(llave, cupo - asignado);
    }
    salida.set(d.ref, { asignado, cubierto: asignado });
  }

  // 2. El stock libre evita comprar: se cuenta por orden de adjudicación, sin asignarlo a nadie.
  for (const d of demandas) {
    const a = salida.get(d.ref) as Asignacion;
    if (!d.clave || d.pendiente <= a.cubierto) continue;
    a.cubierto += tomar(d.clave, d.pendiente - a.cubierto);
  }
  return salida;
}
