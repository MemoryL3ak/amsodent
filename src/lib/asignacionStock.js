/* ── Asignación manual del stock en Gestión de compras (2026-12-30) ──────────
   Pedido de Ariel: «la columna "Asignado" debe ser ingresada manualmente (…) el
   stock en cada producto debe ir mutando en base a la asignación que yo haga».

   Al escribir un «Asignado» la pantalla cambia al instante, en TODAS las
   cotizaciones que llevan ese producto, sin esperar al servidor. Es la misma
   cuenta de backend/src/gestion-compras/reparto-stock.ts: si cambia una, cambia
   la otra. Después la página pide el resumen de nuevo y manda el servidor. */

const n = (v) => Math.max(0, Number(v) || 0);
const porcentaje = (parte, total) => (total > 0 ? Math.round((parte / total) * 1000) / 10 : 100);
const enGestion = (c) => c.estado !== "despachada" && c.estado !== "sin_items" && c.estado !== "cerrada";

/* Lo que hay que comprar de una fila. Sin `por_comprar` (servidor anterior) es lo que falta. */
export const porComprarDe = (p) => n(p?.por_comprar ?? p?.falta);
/* Hasta cuánto se le puede asignar: lo que tiene por despachar, si alcanza el stock libre. */
export const maximoAsignable = (p) => Math.min(n(p.por_despachar), n(p.asignado) + n(p.stock_libre));

function conTotales(c, productos) {
  const pendientes = productos.filter((p) => p.por_despachar > 0);
  const porDespachar = pendientes.reduce((a, p) => a + p.por_despachar, 0);
  const asignadas = pendientes.reduce((a, p) => a + p.asignado, 0);
  const porAsignar = pendientes.filter((p) => p.falta > 0 && n(p.stock_libre) > 0).length;
  const cobertura = porcentaje(asignadas, porDespachar);
  return {
    ...c, productos, cobertura, por_asignar: porAsignar,
    estado: !productos.length ? "sin_items" : porDespachar === 0 ? "despachada" : cobertura >= 100 ? "lista" : asignadas > 0 ? "parcial" : porAsignar > 0 ? "por_asignar" : "sin_stock",
    unidades: { ...c.unidades, por_despachar: porDespachar, asignadas, faltan: porDespachar - asignadas },
    productos_cubiertos: pendientes.filter((p) => p.falta <= 0).length,
  };
}

/* Resumen con `asignaciones` ({ [cotización]: unidades }) aplicadas a un
   producto; las cotizaciones que no vienen conservan lo suyo. `null` = quitar
   todas las asignaciones del producto. */
export function aplicarAsignacion(datos, clave, asignaciones) {
  const filas = []; // en orden de adjudicación (el resumen trae la más reciente arriba)
  for (const c of [...(datos?.cotizaciones || [])].reverse()) {
    if (c.cerrada) continue;
    for (const p of c.productos) if (p.clave === clave && p.en_catalogo && p.por_despachar > 0) filas.push({ c, p });
  }
  if (!filas.length) return datos;

  let libre = n(filas[0].p.stock_libre) + filas.reduce((a, f) => a + n(f.p.asignado), 0);
  const cupo = new Map();
  for (const { c, p } of filas) {
    const escrito = asignaciones ? asignaciones[c.id] : 0;
    cupo.set(c.id, escrito !== undefined ? n(escrito) : (cupo.get(c.id) || 0) + n(p.asignado));
  }
  const nuevas = new Map();
  for (const { c, p } of filas) {
    const asignado = Math.min(p.por_despachar, cupo.get(c.id), libre);
    cupo.set(c.id, cupo.get(c.id) - asignado);
    libre -= asignado;
    nuevas.set(p, { asignado, falta: p.por_despachar - asignado, cobertura: porcentaje(asignado, p.por_despachar) });
  }
  // El stock que sigue libre evita comprar: se cuenta por orden de adjudicación.
  let sinUsar = libre;
  for (const { p } of filas) {
    const x = nuevas.get(p);
    const extra = Math.min(x.falta, sinUsar);
    sinUsar -= extra;
    x.por_comprar = x.falta - extra;
  }

  const cotizaciones = datos.cotizaciones.map((c) => {
    if (!c.productos.some((p) => p.clave === clave)) return c;
    const productos = c.productos.map((p) => (p.clave === clave && p.en_catalogo ? { ...p, stock_libre: libre, ...nuevas.get(p) } : p));
    return c.cerrada ? { ...c, productos } : conTotales(c, productos);
  });

  const asignadas = [...nuevas.values()].reduce((a, x) => a + x.asignado, 0);
  const publicas = filas.filter(({ c, p }) => !c.particular && nuevas.get(p).por_comprar > 0);
  const falta = publicas.reduce((a, { p }) => a + nuevas.get(p).por_comprar, 0);
  const compras = (datos.compras || []).map((e) => (e.clave !== clave ? e : {
    ...e, falta, reparto_manual: asignadas > 0, valor_estimado: e.costo ? Math.round(e.costo * falta) : null, cotizaciones: [...new Set(publicas.map(({ c }) => c.id))],
  }));

  const activas = cotizaciones.filter(enGestion);
  const total = activas.reduce((a, c) => a + c.unidades.por_despachar, 0);
  const conStock = activas.reduce((a, c) => a + c.unidades.asignadas, 0);
  const vivas = compras.filter((e) => e.falta > 0);
  return {
    ...datos, cotizaciones, compras,
    kpis: {
      ...datos.kpis,
      listas: activas.filter((c) => c.estado === "lista").length,
      cobertura: porcentaje(conStock, total),
      unidades_faltan: total - conStock,
      ...(compras.length ? {
        unidades_por_comprar: vivas.reduce((a, e) => a + e.falta, 0),
        skus_por_comprar: vivas.length,
        valor_por_comprar: vivas.reduce((a, e) => a + (e.valor_estimado || 0), 0),
        sin_costo: vivas.filter((e) => !e.costo).length,
      } : {}),
    },
  };
}
