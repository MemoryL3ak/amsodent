/* ── Campañas de margen por marca y categoría (2026-10-01) ─────────────────
   Una campaña de margen no guarda precios: guarda la regla ("estas marcas y/o
   categorías, en esta lista, con este margen, entre estas fechas"). El precio
   se calcula acá, desde el costo vigente del producto, cada vez que se
   necesita. Esta es la ÚNICA implementación del cálculo: la usan el simulador
   de la pantalla de campañas, Crear y Detalle de cotización y la grilla de
   Productos, para que todos muestren exactamente el mismo número.

   (2026-10-07) El % de la campaña es un DESCUENTO sobre el precio de lista,
   no un margen fijo. Pedido de Ariel: "el % de margen corresponde al
   descuento, no al que se seteará fijo". Así:
       precio de campaña = precio de lista × (1 − descuento)
   (la columna sigue llamándose margen_pct en la base). El margen que queda se
   sigue midiendo sobre la venta, igual que en la cotización:
       margen = (precio − costo) / precio
*/
import { calcularLista3 } from "./listas";

const norm = (v) =>
  String(v ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim()
    .toLowerCase();

/** Precio de lista del producto en la lista "1" | "2" | "3" (la 3 se calcula de la 2 si no viene). */
export function precioListaDe(prod, lista) {
  if (String(lista) === "3") {
    const explicito = Number(prod?.lista3 ?? 0);
    return explicito > 0 ? explicito : calcularLista3(prod?.lista2);
  }
  return Number(prod?.[`lista${String(lista).replace(/\D/g, "")}`] ?? 0);
}

/** Precio con el descuento de la campaña (en %). 0 si no hay precio o el descuento no es válido. */
export function precioConDescuento(precioLista, descuentoPct) {
  const p = Number(precioLista || 0);
  const d = Number(descuentoPct);
  if (!(p > 0) || !Number.isFinite(d) || d < 0 || d >= 95) return 0;
  return Math.round(p * (1 - d / 100));
}

/** Precio neto que deja `margenPct` de margen sobre la venta. 0 si no se puede. */
export function precioDesdeMargen(costo, margenPct) {
  const c = Number(costo || 0);
  const m = Number(margenPct);
  if (!(c > 0) || !Number.isFinite(m) || m < 0 || m >= 95) return 0;
  return Math.round(c / (1 - m / 100));
}

/** Margen sobre la venta, en %, de un precio dado. null si no hay precio. */
export function margenDePrecio(costo, precio) {
  const p = Number(precio || 0);
  if (!(p > 0)) return null;
  return ((p - Number(costo || 0)) / p) * 100;
}

// SKU tal como se compara: sin espacios, en mayúsculas.
export const normSku = (v) => String(v ?? "").replace(/\s+/g, "").toUpperCase();

/* ¿La campaña alcanza a este producto? Marcas, categorías y SKUs vacíos
   significan "todos"; con más de un filtro, el producto debe cumplirlos
   todos (con SKUs y nada más, la campaña es solo para esos productos). Se
   compara sin tildes ni mayúsculas: el catálogo tiene la misma marca escrita
   de varias formas. (Desde 2026-10-07 el descuento sale del precio de lista:
   ya no hace falta que el producto tenga costo; sin precio de lista no aplica.) */
export function campanaAlcanza(prod, campana) {
  if (!prod || !campana) return false;
  // (2026-10-16) Pedido de Ariel: las campañas de margen son solo para productos con SKU
  // (un transitorio sin SKU no recibe el descuento, tampoco al cotizar).
  if (!normSku(prod.sku)) return false;
  const marcas = Array.isArray(campana.marcas) ? campana.marcas : [];
  const categorias = Array.isArray(campana.categorias) ? campana.categorias : [];
  const skus = Array.isArray(campana.skus) ? campana.skus : [];
  if (skus.length && !skus.some((s) => normSku(s) === normSku(prod.sku))) return false;
  // (2026-10-14) Productos desmarcados al crear la campaña: no reciben el descuento.
  const excluidos = Array.isArray(campana.skus_excluidos) ? campana.skus_excluidos : [];
  if (excluidos.length && prod.sku && excluidos.some((s) => normSku(s) === normSku(prod.sku))) return false;
  if (marcas.length && !marcas.some((m) => norm(m) === norm(prod.marca))) return false;
  if (categorias.length && !categorias.some((c) => norm(c) === norm(prod.categoria))) return false;
  return true;
}

/* ── Stock de la oferta (2026-12-10) ───────────────────────────────────────
   Pedido de Ariel: «permitir que se pueda ofertar independiente de que tenga
   stock o no (…) Hasta agotar stock, número fijo límite, vender aunque no
   tenga stock». Misma regla que el servidor (campanas-margen.service.ts →
   modoStockDe / aplicaConStock):
     · hasta_agotar_stock — el descuento vale solo mientras haya stock;
     · limite_fijo        — aunque no haya stock, hasta el cupo por producto;
     · vender_sin_stock   — aunque no haya stock, sin tope.
   Las campañas anteriores no traen el dato: con cupo, «límite fijo»; sin
   cupo, «vender aunque no tenga stock» (lo que hacían hasta hoy). */
export const MODOS_STOCK = [
  { value: "hasta_agotar_stock", label: "Hasta agotar stock", detalle: "El descuento vale mientras el producto tenga stock; sin stock vuelve a su precio de lista." },
  { value: "limite_fijo", label: "Número fijo límite", detalle: "Se ofrece aunque no haya stock, hasta un tope de unidades por producto." },
  { value: "vender_sin_stock", label: "Vender aunque no tenga stock", detalle: "Se ofrece aunque no haya stock, sin tope de unidades." },
];

export function modoStockDe(campana) {
  const m = String(campana?.modo_stock || "").trim().toLowerCase();
  if (MODOS_STOCK.some((x) => x.value === m)) return m;
  return Number(campana?.limite_unidades) > 0 ? "limite_fijo" : "vender_sin_stock";
}

/* ¿La campaña le puede dar el descuento a este producto según su stock? Un
   producto que no trae el dato no se bloquea (se desconoce, no es cero). */
export function campanaAplicaConStock(prod, campana) {
  if (modoStockDe(campana) !== "hasta_agotar_stock") return true;
  if (!prod || !("stock" in prod)) return true;
  return (Number(prod.stock) || 0) > 0;
}

/* Precio de campaña de margen para un producto en una lista ("1" | "2" | "3").
   `campanas` son las VIGENTES, de la más nueva a la más antigua: si dos
   alcanzan al mismo producto en la misma lista, manda la más nueva.
   Devuelve { precio, campana } o null si ninguna aplica.
   (2026-12-10) Una campaña «hasta agotar stock» no aplica a un producto sin stock. */
export function precioCampanaMargen(prod, listado, campanas) {
  if (!prod || !Array.isArray(campanas) || campanas.length === 0) return null;
  const lista = String(listado ?? "").replace(/\D/g, "");
  for (const c of campanas) {
    if (String(c.lista_precios) !== lista) continue;
    if (!campanaAlcanza(prod, c)) continue;
    if (!campanaAplicaConStock(prod, c)) continue;
    const precio = precioConDescuento(precioListaDe(prod, lista), c.margen_pct);
    if (precio > 0) return { precio, campana: c };
  }
  return null;
}

/** vigente | programada | terminada | pausada | agotada, según la fecha de hoy (YYYY-MM-DD).
    (2026-11-05) «agotada»: está en su vigencia pero ya vendió todo su cupo de
    unidades (limite_unidades), así que dejó de aplicar antes de la fecha. */
export function estadoCampanaMargen(campana, hoy) {
  if (campana?.activa === false) return "pausada";
  const desde = String(campana?.desde || "").slice(0, 10);
  const hasta = String(campana?.hasta || "").slice(0, 10);
  if (hoy < desde) return "programada";
  if (hoy > hasta) return "terminada";
  if (campana?.agotada) return "agotada";
  return "vigente";
}

/* ── Un solo módulo de campañas (2026-11-05) ────────────────────────────────
   Cada campaña tiene un canal: «plataforma» (se aplica al cotizar en la
   plataforma), «portal» (es una oferta en el portal del cliente) o «ambos».
   Las anteriores no traen el dato y son de la plataforma. */
export const CANALES_CAMPANA = [
  { value: "plataforma", label: "Plataforma Amsodent", detalle: "Se aplica al cotizar en la plataforma" },
  { value: "portal", label: "Portal del cliente", detalle: "El cliente la ve en la pestaña «Ofertas» de su portal" },
  { value: "ambos", label: "Plataforma y portal", detalle: "Rige en los dos" },
];
export const canalCampana = (c) => (["plataforma", "portal", "ambos"].includes(c?.canal) ? c.canal : "plataforma");
export const rigeEnPlataforma = (c) => canalCampana(c) !== "portal";
export const rigeEnPortal = (c) => canalCampana(c) !== "plataforma";

/** Precio del cliente del portal: lista 2 y, si no tiene, lista 1 (igual que el servidor). */
export function precioPortalDe(prod) {
  return Number(prod?.lista2) || Number(prod?.lista1) || 0;
}

/* ¿Con qué campaña de margen se está vendiendo esta línea de la cotización?
   Lo guarda la cotización en cada ítem (campana_margen_id): al adjudicarse,
   sus unidades suman al cupo de la campaña.
     · si el precio de la línea es el de la campaña vigente para su producto en
       esta lista, esa campaña;
     · si la línea ya traía una (cotización guardada, o pedido del portal con
       oferta) y su precio no cambió, la conserva aunque la campaña ya no esté
       vigente: la venta se hizo con ella;
     · si no, ninguna (null).
   `item`: { precio, campanaMargenId?, campanaMargenPrecio? }. */
export function campanaDeLinea(item, prod, listado, campanas) {
  const precio = Math.round(Number(item?.precio || 0));
  if (!(precio > 0)) return null;
  const vigente = prod ? precioCampanaMargen(prod, listado, campanas) : null;
  if (vigente && Math.round(vigente.precio) === precio) return vigente.campana.id;
  const previa = item?.campanaMargenId ?? null;
  if (previa && (item.campanaMargenPrecio == null || Math.round(Number(item.campanaMargenPrecio)) === precio)) return previa;
  return null;
}

/** Fecha de hoy en Chile, YYYY-MM-DD (misma regla que el backend). */
export function hoyEnChile(ahora = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Santiago",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(ahora);
}

/* Marcas y categorías del catálogo, con cuántos productos tiene cada una.
   Se agrupan sin tildes ni mayúsculas (la misma marca está escrita de varias
   formas) y se muestra la escritura más usada. Para los selectores. */
export function opcionesCatalogo(productos) {
  const sinTildes = (v) => String(v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
  const armar = (campo) => {
    const grupos = new Map();
    for (const p of productos || []) {
      const crudo = String(p?.[campo] || "").trim();
      if (!crudo || crudo === "-") continue;
      const k = sinTildes(crudo);
      if (!grupos.has(k)) grupos.set(k, { n: 0, formas: new Map() });
      const g = grupos.get(k);
      g.n += 1;
      g.formas.set(crudo, (g.formas.get(crudo) || 0) + 1);
    }
    return [...grupos.values()]
      .map((g) => {
        const forma = [...g.formas.entries()].sort((a, b) => b[1] - a[1])[0][0];
        return { value: forma, label: `${forma} (${g.n})`, n: g.n };
      })
      .sort((a, b) => a.value.localeCompare(b.value, "es"));
  };
  return { marcas: armar("marca"), categorias: armar("categoria") };
}
