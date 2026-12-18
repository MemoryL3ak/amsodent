/* ── Ruta del chofer (2026-12-08) ────────────────────────────────────────────
   Pedido de Ariel: «armar la ruta con despachos y retiros y que muestre la ruta
   final del chofer a través de un mapa». Lo común a la pestaña «Rutas» de
   Despachos y Choferes y al portal del chofer: el texto de cada parada y el
   enlace que abre la ruta completa en Google Maps (sirve en el celular del
   chofer sin cargar nada más). */

/** La dirección de una parada como la entiende Google Maps; "" si no tiene. */
export function paradaTexto(v) {
  if (v?.destino_lat != null && v?.destino_lng != null) return `${v.destino_lat},${v.destino_lng}`;
  return [v?.destino_direccion, v?.destino_comuna].filter(Boolean).join(", ");
}

export const tieneUbicacion = (v) => paradaTexto(v).length > 0;
export const esRetiro = (v) => v?.tipo === "retiro";

/* (2026-12-18) Pedido de Ariel: «en los retiros debe permitir asignar más de 1
   pedido». Los pedidos de compra (cierres numerados del Consolidado de Gestión
   de compras) que un retiro va a buscar: siempre un arreglo de números. */
export const pedidosDeRetiro = (v) => (Array.isArray(v?.pedido_compra_numeros) ? v.pedido_compra_numeros.map(Number).filter((n) => n > 0) : []);

/** «Pedido N° 12» · «Pedidos N° 12 y 13» · «Pedidos N° 12, 13 y 14». */
export function textoPedidosCompra(numeros) {
  const l = (Array.isArray(numeros) ? numeros : []).map(String);
  if (!l.length) return "";
  if (l.length === 1) return `Pedido N° ${l[0]}`;
  return `Pedidos N° ${l.slice(0, -1).join(", ")} y ${l[l.length - 1]}`;
}
/** Para una marca angosta: con más de tres, cuántos son. */
export const marcaPedidosCompra = (numeros) => (numeros.length > 3 ? `${numeros.length} pedidos de compra` : textoPedidosCompra(numeros));

/* Google Maps acepta hasta 9 paradas intermedias en el enlace (más el destino). */
export const MAX_PARADAS_ENLACE = 10;

/**
 * Enlace a Google Maps con la ruta en orden: desde `origen` (o la ubicación
 * actual del teléfono si no hay) pasando por cada parada. null si ninguna
 * parada tiene dirección.
 */
export function urlRutaGoogle(paradas, origen = "") {
  const puntos = (paradas || []).map(paradaTexto).filter(Boolean).slice(0, MAX_PARADAS_ENLACE);
  if (!puntos.length) return null;
  const destino = puntos[puntos.length - 1];
  const intermedias = puntos.slice(0, -1);
  const p = new URLSearchParams({ api: "1", destination: destino, travelmode: "driving" });
  if (String(origen || "").trim()) p.set("origin", String(origen).trim());
  if (intermedias.length) p.set("waypoints", intermedias.join("|"));
  return `https://www.google.com/maps/dir/?${p.toString()}`;
}

/** Hoy en Chile como AAAA-MM-DD. */
export function hoyChile() {
  return new Date().toLocaleDateString("sv-SE", { timeZone: "America/Santiago" });
}
