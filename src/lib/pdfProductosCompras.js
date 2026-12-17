import { descargarReportePDF } from "./reporteStock";

/* ── PDF de productos y cantidades, sin precios (2026-12-03) ─────────────────
   Pedido de Ariel: «En gestión de compras, seleccionar una fila y permitir
   generar un documento pdf con el detalle del producto con su cantidad
   (excluir precio)».

   Dos documentos, según la pestaña de Gestión de compras donde se marcan las
   filas. Ninguno lleva costo, precio ni valor estimado: son para bodega o para
   pedirle una cotización a un proveedor.
     · Cotizaciones → el detalle de productos de cada cotización marcada
       (cantidad cotizada, despachada y por despachar).
     · Por comprar → la lista de productos marcados con lo que falta comprar.

   Las filas se arman acá (funciones puras, para poder probarlas) y el PDF lo
   dibuja el generador de reportes de siempre (lib/reporteStock.js). */

const num = (n) => (n == null || n === "" ? "" : Number(n).toLocaleString("es-CL", { maximumFractionDigits: 2 }));
const fechaCL = (iso) => {
  const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : "";
};
const corto = (s, n) => {
  const t = String(s || "").trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

/* Detalle de productos de las cotizaciones marcadas. Con una sola, sus datos
   van en la cabecera; con varias, cada fila dice de qué cotización es. */
export function armarPdfCotizaciones(cotizaciones, hoy = "") {
  const lista = (Array.isArray(cotizaciones) ? cotizaciones : []).filter((c) => c && Array.isArray(c.productos));
  const una = lista.length === 1 ? lista[0] : null;
  const filas = lista.flatMap((c) =>
    c.productos.map((p) => [
      ...(una ? [] : [`#${c.id}`]),
      p.sku || "Sin SKU",
      p.producto || "",
      p.formato || "",
      num(p.cotizado),
      num(p.despachado),
      num(p.por_despachar),
    ]),
  );
  const unidades = lista.reduce((a, c) => a + c.productos.reduce((b, p) => b + (Number(p.cotizado) || 0), 0), 0);
  const pendientes = lista.reduce((a, c) => a + c.productos.reduce((b, p) => b + (Number(p.por_despachar) || 0), 0), 0);
  const oc = una ? (una.ocs || []).map((o) => o.numero).filter(Boolean).join(", ") || una.oc || "" : "";
  return {
    filename: una ? `productos-cotizacion-${una.id}.pdf` : `productos-${lista.length}-cotizaciones-${String(hoy).replace(/-/g, "") || "hoy"}.pdf`,
    titulo: "Detalle de productos",
    subtitulo: una ? corto(`Cotización #${una.id}${una.cliente ? ` · ${una.cliente}` : ""}`, 70) : `${lista.length} cotizaciones adjudicadas`,
    meta: una
      ? [
          { label: "Cotización", valor: `#${una.id}` },
          una.codigo && una.codigo !== String(una.id) ? { label: "Código", valor: corto(una.codigo, 24) } : null,
          oc ? { label: "Orden de compra", valor: corto(oc, 24) } : null,
          una.fecha_adjudicada ? { label: "Adjudicada", valor: fechaCL(una.fecha_adjudicada) } : null,
          { label: "Productos", valor: num(una.productos.length) },
          { label: "Por despachar", valor: num(pendientes) },
        ].filter(Boolean)
      : [
          { label: "Cotizaciones", valor: num(lista.length) },
          { label: "Productos", valor: num(filas.length) },
          { label: "Unidades cotizadas", valor: num(unidades) },
          { label: "Por despachar", valor: num(pendientes) },
        ],
    headers: [...(una ? [] : ["Cotización"]), "SKU", "Producto", "Formato", "Cantidad", "Despachado", "Por despachar"],
    rows: filas,
    aligns: [...(una ? [] : ["left"]), "left", "left", "left", "right", "right", "right"],
    pesos: [...(una ? [] : [1]), 1.2, 4, 1.5, 0.9, 1, 1.1],
    orientation: "portrait",
  };
}

/* Lista de productos por comprar marcados: lo que falta, sin costo. */
export function armarPdfPorComprar(productos, hoy = "") {
  const lista = (Array.isArray(productos) ? productos : []).filter(Boolean);
  return {
    filename: `productos-por-comprar-${String(hoy).replace(/-/g, "") || "hoy"}.pdf`,
    titulo: "Productos por comprar",
    subtitulo: `${lista.length} producto${lista.length === 1 ? "" : "s"} · cantidades sin precios`,
    meta: [
      { label: "Productos", valor: num(lista.length) },
      { label: "Unidades por comprar", valor: num(lista.reduce((a, e) => a + (Number(e.falta) || 0), 0)) },
    ],
    headers: ["SKU", "Producto", "Cantidad a comprar", "Cotizaciones"],
    rows: lista.map((e) => [e.sku || "Sin SKU", e.producto || "", num(e.falta), (e.cotizaciones || []).map((id) => `#${id}`).join(" ")]),
    aligns: ["left", "left", "right", "left"],
    pesos: [1.2, 4.2, 1.2, 1.8],
    orientation: "portrait",
  };
}

/* (2026-12-08) Pedido de Ariel: «En Consolidado Compras, permitir seleccionar
   una fila y exportar en PDF con los datos del proveedor, la solicitud de
   compra con el detalle de los productos y sus cantidades». Sin costos: es el
   documento que se le manda al proveedor. `grupo` = una fila del consolidado
   ({ proveedor, productos: [{ sku, producto, formato?, falta }] }). */
export function armarPdfSolicitudCompra(grupo, hoy = "") {
  const prov = grupo?.proveedor || {};
  const productos = (Array.isArray(grupo?.productos) ? grupo.productos : []).filter((e) => e && Number(e.falta) > 0);
  const unidades = productos.reduce((a, e) => a + (Number(e.falta) || 0), 0);
  const razon = String(prov.razon_social || `Proveedor ${grupo?.id ?? ""}`).trim();
  const slug = razon.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toLowerCase().slice(0, 40) || "proveedor";
  return {
    filename: `solicitud-compra-${slug}-${String(hoy).replace(/-/g, "") || "hoy"}.pdf`,
    titulo: "Solicitud de compra",
    subtitulo: corto(razon, 70),
    meta: [
      // (2026-12-17) N° correlativo del pedido, cuando la fila ya se cerró con «Pedido Gestionado».
      grupo?.numero != null ? { label: "N° de pedido", valor: String(grupo.numero) } : null,
      hoy ? { label: "Fecha", valor: fechaCL(hoy) } : null,
      { label: "Productos", valor: num(productos.length) },
      { label: "Unidades", valor: num(unidades) },
    ].filter(Boolean),
    ficha: {
      titulo: "Datos del proveedor",
      campos: [
        { label: "Razón social", valor: razon },
        { label: "RUT", valor: prov.rut || "" },
        { label: "Contacto", valor: prov.contacto || "" },
        { label: "Correo", valor: prov.correo || "" },
        { label: "Teléfono", valor: prov.telefono || "" },
        { label: "Dirección", valor: prov.direccion || "" },
      ],
    },
    headers: ["N°", "SKU", "Producto", "Cantidad"],
    rows: productos.map((e, i) => [String(i + 1), e.sku || "Sin SKU", e.producto || "", num(e.falta)]),
    aligns: ["right", "left", "left", "right"],
    pesos: [0.5, 1.3, 5, 1],
    orientation: "portrait",
  };
}

export async function descargarPdfProductos(definicion) {
  return descargarReportePDF(definicion);
}
