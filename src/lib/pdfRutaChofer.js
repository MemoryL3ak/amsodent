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
   de la guía o, si no se pudieron leer, los productos de la cotización).
   (2026-12-18) Pedido de Ariel: «se debe ver el detalle del pedido como ahora,
   pero eso debe redirigir [con] un link a otro PDF para ver el detalle de los
   productos del pedido correspondiente». El encabezado de cada pedido (pedido
   de compra, guía o cotización) es un enlace «ver PDF»: abre la página pública
   /detalle-parada/<enlace firmado> (`enlaces[viaje.id]`, que entrega el
   servidor), que genera el PDF de productos de ese pedido (`armarPdfDetalleParada`). */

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
  const base = esRetiro(v) ? "Retiro" : v?.licitacion_documento_id || v?.con_guia ? "Despacho" : "Viaje libre";
  return v?.post_venta ? `${base} · Post Venta` : base;
}

const MAX_LINEAS_DETALLE = 40;
const cantidad = (n) => (Number.isInteger(Number(n)) ? String(Number(n)) : String(Number(n)).replace(".", ","));

const validos = (items) => (Array.isArray(items) ? items.filter((it) => it && (it.producto || it.sku)) : []);

/** Los pedidos de una parada con sus productos: pedidos de compra, la guía o la cotización. */
export function gruposDetalle(v, detalle) {
  const numeros = pedidosDeRetiro(v);
  if (detalle?.fuente === "pedido_compra" || numeros.length) {
    const leidos = new Map((Array.isArray(detalle?.pedidos) ? detalle.pedidos : []).map((p) => [Number(p.numero), validos(p.items)]));
    return (numeros.length ? numeros : [...leidos.keys()]).map((numero) => ({ titulo: `Pedido de compra N° ${numero}`, pedido: numero, items: leidos.get(numero) || [] }));
  }
  const items = validos(detalle?.items);
  if (!items.length) return [];
  return [{
    titulo: detalle.fuente === "guia" ? `Guía ${detalle.guia || ""}`.trim() : `Productos de la cotización${detalle.cotizacion_id ? ` #${detalle.cotizacion_id}` : ""}`,
    pedido: null,
    items,
  }];
}

/* Las líneas del detalle. `enlace` marca el encabezado de un pedido con
   productos (el que puede abrir su PDF); `pedido` es el N° de pedido de compra
   o null si es la guía o la cotización. Una línea puede traer saltos propios. */
function lineasDetalle(v, detalle) {
  const lineas = [];
  if (v?.bultos) lineas.push({ texto: `${v.bultos} ${Number(v.bultos) === 1 ? "caja" : "cajas"}` });
  if (v?.detalle_carga) lineas.push({ texto: String(v.detalle_carga).trim() });
  for (const g of gruposDetalle(v, detalle)) {
    // Sin productos: el pedido se deshizo en Gestión de compras o no se pudo leer; queda al menos su número.
    if (!g.items.length) { lineas.push({ texto: g.titulo }); continue; }
    lineas.push({ texto: `${g.titulo}:`, enlace: true, pedido: g.pedido });
    for (const it of g.items.slice(0, MAX_LINEAS_DETALLE)) lineas.push({ texto: `${Number(it.cantidad) > 0 ? `${cantidad(it.cantidad)} × ` : ""}${it.producto || "Sin nombre"}${it.sku ? ` (${it.sku})` : ""}` });
    if (g.items.length > MAX_LINEAS_DETALLE) lineas.push({ texto: `… y ${g.items.length - MAX_LINEAS_DETALLE} producto${g.items.length - MAX_LINEAS_DETALLE === 1 ? "" : "s"} más` });
  }
  return lineas;
}

/** Detalle de una parada: una línea por dato (el PDF respeta los saltos). */
export function detalleParada(v, detalle) {
  return lineasDetalle(v, detalle).map((l) => l.texto).join("\n") || "—";
}

/** Dirección de la página que genera el PDF de productos de una parada (o de uno de sus pedidos de compra). */
export function urlDetalleParada(base, token, pedido = null) {
  return `${String(base || "").replace(/\/+$/, "")}/detalle-parada/${token}${pedido ? `?pedido=${pedido}` : ""}`;
}

/* (2026-12-18) La celda «Detalle del pedido» con sus enlaces: el mismo texto de
   siempre y, en el encabezado de cada pedido, «ver PDF» hacia su detalle. Sin
   enlace firmado (o sin productos que mostrar) queda el texto solo. */
export function celdaDetalle(v, detalle, { base = "", token = "" } = {}) {
  const lineas = lineasDetalle(v, detalle);
  if (!base || !token || !lineas.some((l) => l.enlace)) return lineas.map((l) => l.texto).join("\n") || "—";
  const enlaces = {};
  const textos = [];
  let n = 0; // n° de línea dentro del texto final (una línea puede traer saltos propios)
  for (const l of lineas) {
    const texto = l.enlace ? `${l.texto.replace(/:$/, "")} · ver PDF` : l.texto;
    if (l.enlace) enlaces[n] = urlDetalleParada(base, token, l.pedido);
    textos.push(texto);
    n += texto.split("\n").length;
  }
  return { texto: textos.join("\n"), enlaces };
}

/* (2026-12-18) El «otro PDF»: los productos de un pedido de la parada (o de
   todos, si no se indica cuál). `parada` y `detalle` vienen de la página
   pública /detalle-parada; `pedido` es el N° de pedido de compra del enlace. */
export function armarPdfDetalleParada({ parada, detalle, pedido = null }) {
  const todos = gruposDetalle(parada, detalle).filter((g) => g.items.length);
  const elegido = pedido ? todos.filter((g) => Number(g.pedido) === Number(pedido)) : [];
  const grupos = elegido.length ? elegido : todos;
  const varios = grupos.length > 1;
  const items = grupos.flatMap((g) => g.items.map((it) => ({ ...it, grupo: g.titulo })));
  const unidades = items.reduce((a, it) => a + (Number(it.cantidad) || 0), 0);
  const que = [parada?.numero_amso, parada?.titulo && !(parada?.numero_amso && String(parada.titulo).includes(parada.numero_amso)) ? parada.titulo : null].filter(Boolean).join(" · ");
  const nombre = grupos.length === 1 ? grupos[0].titulo.replace(/^Productos de la /, "") : `pedidos de compra ${grupos.map((g) => g.pedido).filter(Boolean).slice(0, 6).join(" ")}`;
  return {
    filename: `${slug(nombre) || "detalle-pedido"}.pdf`,
    titulo: "Detalle del pedido",
    subtitulo: grupos.length <= 3 ? grupos.map((g) => g.titulo).join(" · ") : `${grupos.length} pedidos de compra`,
    meta: [
      { label: "Productos", valor: String(items.length) },
      unidades ? { label: "Unidades", valor: cantidad(unidades) } : null,
      parada?.bultos ? { label: "Cajas", valor: String(parada.bultos) } : null,
    ].filter(Boolean),
    ficha: {
      titulo: "Datos de la parada",
      campos: [
        { label: "Tipo", valor: tipoParada(parada) },
        { label: "Despacho / Qué", valor: que },
        { label: "Chofer", valor: parada?.chofer_nombre || "" },
        { label: "Día de la ruta", valor: fechaCL(parada?.ruta_fecha) },
        { label: "Dirección", valor: [parada?.destino_direccion, parada?.destino_comuna && !String(parada?.destino_direccion || "").includes(parada.destino_comuna) ? parada.destino_comuna : null].filter(Boolean).join(", ") },
        { label: "Recibe", valor: parada?.receptor_nombre || "" },
        { label: "Proveedor", valor: parada?.proveedor_nombre || "" },
        { label: "Detalle de la carga", valor: parada?.detalle_carga || "" },
      ],
    },
    headers: [...(varios ? ["Pedido"] : []), "N°", "SKU", "Producto", "Cantidad"],
    rows: items.map((it, i) => [...(varios ? [it.grupo.replace(/^Pedido de compra /, "")] : []), String(i + 1), it.sku || "—", it.producto || "Sin nombre", Number(it.cantidad) > 0 ? cantidad(it.cantidad) : "—"]),
    aligns: [...(varios ? ["left"] : []), "right", "left", "left", "right"],
    pesos: [...(varios ? [0.9] : []), 0.5, 1.5, 5, 1],
    orientation: "portrait",
  };
}

export async function descargarPdfDetalleParada(datos) {
  return descargarReportePDF(armarPdfDetalleParada(datos));
}

/** Definición del PDF (función pura): `paradas` ya en el orden de la ruta. */
export function armarPdfRuta({ chofer, fecha, origen = "", paradas = [], resumen = "", detalles = {}, enlaces = {}, base = "" }) {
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
      celdaDetalle(v, detalles?.[v.id], { base, token: enlaces?.[v.id] }),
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
