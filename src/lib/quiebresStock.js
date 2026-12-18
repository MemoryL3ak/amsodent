import { api } from "./api";

/* ── Productos con quiebre de stock vigente (2026-12-18) ─────────────────────
   Los declara Compras en Gestión de compras («Declarar quiebre de stock») y
   se cierran al despachar o al quitarlos. `GET /quiebres-stock/activos` los
   entrega a cualquiera del equipo, sin las cotizaciones afectadas.

   Lo usan:
   · «Nueva solicitud» de Postventa: con el asunto «Quiebre de stock» se abre
     esta lista para marcar los productos afectados.
   · Crear cotización: la línea cuyo producto está en quiebre se pinta de
     naranja y lleva una advertencia.

   Cada quiebre: { id, sku, producto, producto_id, motivo, fecha_estimada, desde }. */

const VIGENCIA_MS = 60_000;
let cache = null; // { en, promesa }

/* La lista se pide una vez por minuto como mucho (la comparten las pantallas
   abiertas en la misma pestaña). Si la lectura falla devuelve [] y no guarda
   el fallo: nadie deja de cotizar por esto. */
export function cargarQuiebresActivos({ fresco = false } = {}) {
  const ahora = Date.now();
  if (!fresco && cache && ahora - cache.en < VIGENCIA_MS) return cache.promesa;
  const promesa = api
    .get("/quiebres-stock/activos")
    .then((r) => (Array.isArray(r?.quiebres) ? r.quiebres : []))
    .catch(() => {
      if (cache?.promesa === promesa) cache = null;
      return [];
    });
  cache = { en: ahora, promesa };
  return promesa;
}

const norm = (t) => String(t ?? "").replace(/\s+/g, " ").trim().toLowerCase();

/* Índice para buscar el quiebre de una línea sin recorrer la lista cada vez. */
export function indiceQuiebres(quiebres) {
  const porSku = new Map();
  const porNombre = new Map();
  for (const q of Array.isArray(quiebres) ? quiebres : []) {
    const sku = norm(q?.sku);
    const nombre = norm(q?.producto);
    if (sku && !porSku.has(sku)) porSku.set(sku, q);
    if (nombre && !porNombre.has(nombre)) porNombre.set(nombre, q);
  }
  return { porSku, porNombre, total: porSku.size + porNombre.size };
}

/* Quiebre vigente del producto de una línea, o null. Manda el SKU; el nombre
   solo decide cuando a la línea o al quiebre les falta el SKU (dos productos
   distintos pueden llamarse igual). */
export function quiebreDeLinea(indice, linea) {
  if (!indice?.total) return null;
  const sku = norm(linea?.sku);
  if (sku) {
    const q = indice.porSku.get(sku);
    if (q) return q;
  }
  const nombre = norm(linea?.producto ?? linea?.nombre);
  if (!nombre) return null;
  const q = indice.porNombre.get(nombre);
  if (!q) return null;
  return sku && norm(q.sku) ? null : q;
}

const fechaIso = (ymd) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(ymd || ""));
  return m ? `${m[3]}-${m[2]}-${m[1]}` : "";
};
const diaChile = (iso) => {
  const d = iso ? new Date(iso) : null;
  if (!d || Number.isNaN(d.getTime())) return "";
  return fechaIso(d.toLocaleDateString("en-CA", { timeZone: "America/Santiago" }));
};

/* «declarado el 12-12-2026 · Motivo: … · reposición estimada 20-12-2026» */
export function detalleQuiebre(q) {
  if (!q) return "";
  const desde = diaChile(q.desde);
  const estimada = fechaIso(q.fecha_estimada);
  return [desde ? `declarado el ${desde}` : null, q.motivo ? `Motivo: ${q.motivo}` : null, estimada ? `reposición estimada ${estimada}` : "sin fecha de reposición"].filter(Boolean).join(" · ");
}
