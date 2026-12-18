import { descargarReportePDF } from "./reporteStock";
import { esRetiro, pedidosDeRetiro } from "./rutaChofer";

/* ── PDF de la ruta del chofer (2026-12-10) ──────────────────────────────────
   Pedido de Ariel (punto 10): «permitir exportar a pdf con el detalle de la
   ruta a seguir y orden». Una hoja para entregarle al chofer: el día, la
   salida y cada parada en orden con qué es (despacho, retiro, Post Venta),
   a quién, dónde, la carga y la nota. La arma el generador de reportes de
   siempre (lib/reporteStock.js), con el logo propio.
   (2026-12-17) Pedido de Ariel: «tiene la columna Estado; esa columna hay que
   sacarla y se debe visualizar el detalle del pedido que se va a entregar,
   retirar, etc.». Sale «Estado» y entra «Detalle del pedido»: las cajas, lo
   escrito en «Detalle de la carga» y, en los despachos, los productos con
   sus cantidades (`detalles[viaje.id]`, que entrega el servidor: las líneas
   de la guía o, si no se pudieron leer, los productos de la cotización). */

const fechaCL = (iso) => {
  const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : "";
};
const slug = (t) =>
  String(t || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/gi, "-")
    .replace(/^-|-$/g, "")
    .toLowerCase()
    .slice(0, 40);

/** Qué es la parada, en palabras corrientes. */
export function tipoParada(v) {
  const base = esRetiro(v) ? "Retiro" : v?.licitacion_documento_id ? "Despacho" : "Viaje libre";
  return v?.post_venta ? `${base} · Post Venta` : base;
}

const MAX_LINEAS_DETALLE = 40;
const cantidad = (n) => (Number.isInteger(Number(n)) ? String(Number(n)) : String(Number(n)).replace(".", ","));

/** Detalle de una parada: una línea por dato (el PDF respeta los saltos). */
export function detalleParada(v, detalle) {
  const lineas = [];
  if (v?.bultos) lineas.push(`${v.bultos} ${Number(v.bultos) === 1 ? "caja" : "cajas"}`);
  if (v?.detalle_carga) lineas.push(String(v.detalle_carga).trim());
  const validos = (items) => (Array.isArray(items) ? items.filter((it) => it && (it.producto || it.sku)) : []);
  const listar = (titulo, items) => {
    lineas.push(titulo);
    for (const it of items.slice(0, MAX_LINEAS_DETALLE)) lineas.push(`${Number(it.cantidad) > 0 ? `${cantidad(it.cantidad)} × ` : ""}${it.producto || "Sin nombre"}${it.sku ? ` (${it.sku})` : ""}`);
    if (items.length > MAX_LINEAS_DETALLE) lineas.push(`… y ${items.length - MAX_LINEAS_DETALLE} producto${items.length - MAX_LINEAS_DETALLE === 1 ? "" : "s"} más`);
  };
  // (2026-12-17) Retiro de pedidos de compra (Consolidado de Gestión de compras):
  // (2026-12-18) uno o más, cada uno con sus productos.
  const numeros = pedidosDeRetiro(v);
  if (detalle?.fuente === "pedido_compra" || numeros.length) {
    const leidos = new Map((Array.isArray(detalle?.pedidos) ? detalle.pedidos : []).map((p) => [Number(p.numero), validos(p.items)]));
    for (const numero of numeros.length ? numeros : [...leidos.keys()]) {
      const items = leidos.get(numero) || [];
      // Sin productos: el pedido se deshizo en Gestión de compras o no se pudo leer; queda al menos su número.
      if (items.length) listar(`Pedido de compra N° ${numero}:`, items);
      else lineas.push(`Pedido de compra N° ${numero}`);
    }
    return lineas.join("\n") || "—";
  }
  const items = validos(detalle?.items);
  if (items.length) {
    listar(
      detalle.fuente === "guia" ? `Guía ${detalle.guia || ""}:`.replace(" :", ":")
        : `Productos de la cotización${detalle.cotizacion_id ? ` #${detalle.cotizacion_id}` : ""}:`,
      items,
    );
  }
  return lineas.join("\n") || "—";
}

/** Definición del PDF (función pura): `paradas` ya en el orden de la ruta. */
export function armarPdfRuta({ chofer, fecha, origen = "", paradas = [], resumen = "", detalles = {} }) {
  const lista = (Array.isArray(paradas) ? paradas : []).filter(Boolean);
  const nombre = String(chofer?.nombre || "Chofer").trim();
  const cajas = lista.reduce((a, v) => a + (Number(v.bultos) || 0), 0);
  const retiros = lista.filter(esRetiro).length;
  return {
    filename: `ruta-${slug(nombre) || "chofer"}-${String(fecha || "").replace(/-/g, "") || "hoy"}.pdf`,
    titulo: "Ruta del chofer",
    subtitulo: `${nombre}${fecha ? ` · ${fechaCL(fecha)}` : ""}`,
    meta: [
      fecha ? { label: "Día", valor: fechaCL(fecha) } : null,
      { label: "Paradas", valor: String(lista.length) },
      retiros ? { label: "Retiros", valor: String(retiros) } : null,
      cajas ? { label: "Cajas", valor: String(cajas) } : null,
    ].filter(Boolean),
    ficha: {
      titulo: "Datos de la ruta",
      campos: [
        { label: "Chofer", valor: nombre },
        { label: "RUT", valor: chofer?.rut_formateado || "" },
        { label: "Patente", valor: chofer?.patente || "" },
        { label: "Teléfono", valor: chofer?.telefono || "" },
        { label: "Salida desde", valor: String(origen || "").trim() || "Primera parada" },
        { label: "Recorrido estimado", valor: resumen || "" },
      ],
    },
    headers: ["N°", "Tipo", "Despacho / Qué", "Dirección", "Recibe / Proveedor", "Detalle del pedido", "Nota"],
    rows: lista.map((v, i) => [
      String(i + 1),
      tipoParada(v),
      [v.numero_amso, v.titulo && !(v.numero_amso && String(v.titulo).includes(v.numero_amso)) ? v.titulo : null].filter(Boolean).join(" · ") || "—",
      [v.destino_direccion, v.destino_comuna && !String(v.destino_direccion || "").includes(v.destino_comuna) ? v.destino_comuna : null].filter(Boolean).join(", ") || "Sin dirección",
      [v.receptor_nombre, v.proveedor_nombre ? `Proveedor: ${v.proveedor_nombre}` : null].filter(Boolean).join(" · "),
      detalleParada(v, detalles?.[v.id]),
      [v.notas, v.postventa_solicitud_id ? `Postventa N° ${v.postventa_solicitud_id}` : null].filter(Boolean).join(" · "),
    ]),
    aligns: ["right", "left", "left", "left", "left", "left", "left"],
    pesos: [0.45, 1.0, 1.4, 2.0, 1.3, 3.7, 1.6],
    orientation: "landscape",
  };
}

export async function descargarPdfRuta(datos) {
  return descargarReportePDF(armarPdfRuta(datos));
}
