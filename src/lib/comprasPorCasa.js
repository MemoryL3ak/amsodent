import { fechaChileCorta } from "./origenItemPedido";

/* ── Compras por casa dental (2026-12-03) ────────────────────────────────────
   Pedido de Ariel: «En recepción de stock, agregar sección que permita
   visualizar el resumen de las casas dentales donde más se compra productos
   (similar a dashboard de otras casas dentales)».

   Se calcula sobre las recepciones de stock registradas que la pantalla ya
   tiene cargadas: cada una dice a qué proveedor (casa dental) se le compró,
   qué productos, cuántas unidades y a qué costo neto. Las recepciones sin
   proveedor quedan en un grupo aparte («Sin proveedor indicado») para que se
   note cuánto se está comprando sin dejar constancia de a quién.

   Funciones puras, sin red: el panel solo las dibuja. */

export const SIN_PROVEEDOR = "__sin_proveedor__";
const txt = (v) => String(v ?? "").trim();
const claveCasa = (nombre) => txt(nombre).normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").toLowerCase() || SIN_PROVEEDOR;
const redondo = (n) => Math.round(n * 100) / 100;
const pct = (parte, total) => (total > 0 ? (parte / total) * 100 : null);

/* Recepciones registradas dentro del período ({ desde, hasta } en AAAA-MM-DD, hora de Chile). */
export function recepcionesDelPeriodo(recepciones, periodo = {}) {
  const desde = txt(periodo.desde);
  const hasta = txt(periodo.hasta);
  return (Array.isArray(recepciones) ? recepciones : []).filter((r) => {
    if (r?.estado !== "registrada") return false;
    const dia = fechaChileCorta(r.created_at);
    if (desde && dia && dia < desde) return false;
    if (hasta && dia && dia > hasta) return false;
    return true;
  });
}

export function metricasCompras(recepciones, periodo = {}) {
  const lista = recepcionesDelPeriodo(recepciones, periodo);
  const casas = new Map();
  const meses = new Map();
  let unidades = 0;
  let costo = 0;
  for (const r of lista) {
    const clave = claveCasa(r.proveedor);
    if (!casas.has(clave)) casas.set(clave, { clave, casa: clave === SIN_PROVEEDOR ? "Sin proveedor indicado" : txt(r.proveedor), recepciones: 0, unidades: 0, costo: 0, productos: new Set(), ultima: "" });
    const c = casas.get(clave);
    const dia = fechaChileCorta(r.created_at);
    const mes = dia ? dia.slice(0, 7) : "sin fecha";
    if (!meses.has(mes)) meses.set(mes, { mes, recepciones: 0, unidades: 0, costo: 0, casas: new Set() });
    const m = meses.get(mes);
    c.recepciones++;
    m.recepciones++;
    if (clave !== SIN_PROVEEDOR) m.casas.add(clave);
    if (dia > c.ultima) c.ultima = dia;
    for (const l of Array.isArray(r.lineas) ? r.lineas : []) {
      const u = Number(l.cantidad) || 0;
      const sub = u * (Number(l.costo_unitario) || 0);
      c.unidades += u;
      c.costo += sub;
      c.productos.add(l.producto_id);
      m.unidades += u;
      m.costo += sub;
      unidades += u;
      costo += sub;
    }
  }
  // La participación va por costo; si nada tiene costo, por unidades.
  const base = costo > 0 ? "costo" : "unidades";
  const total = base === "costo" ? costo : unidades;
  const porCasa = [...casas.values()]
    .map((c) => ({ ...c, unidades: redondo(c.unidades), costo: Math.round(c.costo), productos: c.productos.size, pct: pct(base === "costo" ? c.costo : c.unidades, total) }))
    .sort((a, b) => (b[base] - a[base]) || (b.recepciones - a.recepciones) || a.casa.localeCompare(b.casa));
  const conNombre = porCasa.filter((c) => c.clave !== SIN_PROVEEDOR);
  const sin = porCasa.find((c) => c.clave === SIN_PROVEEDOR) || null;
  return {
    base,
    recepciones: lista.length,
    unidades: redondo(unidades),
    costo: Math.round(costo),
    casas: conNombre.length,
    principal: conNombre[0] || null,
    sin_proveedor: sin,
    por_casa: porCasa,
    por_mes: [...meses.values()]
      .filter((m) => m.mes !== "sin fecha")
      .sort((a, b) => a.mes.localeCompare(b.mes))
      .map((m) => ({ mes: m.mes, recepciones: m.recepciones, unidades: redondo(m.unidades), costo: Math.round(m.costo), casas: m.casas.size })),
  };
}

/* Productos comprados en el período, del que más costo suma al que menos.
   Con `casa` (la clave de `por_casa`), solo lo comprado a esa casa dental. */
export function productosComprados(recepciones, periodo = {}, casa = "") {
  const productos = new Map();
  // De la más antigua a la más nueva, para que «último costo» sea el de la compra más reciente.
  const lista = [...recepcionesDelPeriodo(recepciones, periodo)].sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
  for (const r of lista) {
    const clave = claveCasa(r.proveedor);
    if (casa && clave !== casa) continue;
    const dia = fechaChileCorta(r.created_at);
    for (const l of Array.isArray(r.lineas) ? r.lineas : []) {
      const id = l.producto_id;
      if (!productos.has(id)) productos.set(id, { producto_id: id, sku: txt(l.sku), nombre: txt(l.nombre), veces: 0, unidades: 0, costo: 0, ultimo_costo: 0, ultima: "", casas: new Map(), recepciones: new Set() });
      const p = productos.get(id);
      const u = Number(l.cantidad) || 0;
      p.unidades += u;
      p.costo += u * (Number(l.costo_unitario) || 0);
      p.ultimo_costo = Number(l.costo_unitario) || 0;
      p.ultima = dia;
      p.recepciones.add(r.id);
      if (clave !== SIN_PROVEEDOR) p.casas.set(clave, txt(r.proveedor));
    }
  }
  return [...productos.values()]
    .map((p) => ({ ...p, veces: p.recepciones.size, recepciones: undefined, unidades: redondo(p.unidades), costo: Math.round(p.costo), casas: [...p.casas.values()] }))
    .sort((a, b) => (b.costo - a.costo) || (b.unidades - a.unidades) || a.nombre.localeCompare(b.nombre));
}
