import { descargarReportePDF } from "./reporteStock";
import { esRetiro } from "./rutaChofer";

/* ── PDF de la ruta del chofer (2026-12-10) ──────────────────────────────────
   Pedido de Ariel (punto 10): «permitir exportar a pdf con el detalle de la
   ruta a seguir y orden». Una hoja para entregarle al chofer: el día, la
   salida y cada parada en orden con qué es (despacho, retiro, Post Venta),
   a quién, dónde, la carga y la nota. La arma el generador de reportes de
   siempre (lib/reporteStock.js), con el logo propio. */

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

/** Definición del PDF (función pura): `paradas` ya en el orden de la ruta. */
export function armarPdfRuta({ chofer, fecha, origen = "", paradas = [], resumen = "" }) {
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
    headers: ["N°", "Tipo", "Despacho / Qué", "Dirección", "Recibe / Proveedor", "Carga", "Nota", "Estado"],
    rows: lista.map((v, i) => [
      String(i + 1),
      tipoParada(v),
      [v.numero_amso, v.titulo && !(v.numero_amso && String(v.titulo).includes(v.numero_amso)) ? v.titulo : null].filter(Boolean).join(" · ") || "—",
      [v.destino_direccion, v.destino_comuna && !String(v.destino_direccion || "").includes(v.destino_comuna) ? v.destino_comuna : null].filter(Boolean).join(", ") || "Sin dirección",
      [v.receptor_nombre, v.proveedor_nombre ? `Proveedor: ${v.proveedor_nombre}` : null].filter(Boolean).join(" · "),
      [v.bultos ? `${v.bultos} ${Number(v.bultos) === 1 ? "caja" : "cajas"}` : null, v.detalle_carga].filter(Boolean).join(" · "),
      [v.notas, v.postventa_solicitud_id ? `Postventa N° ${v.postventa_solicitud_id}` : null].filter(Boolean).join(" · "),
      v.estado || "",
    ]),
    aligns: ["right", "left", "left", "left", "left", "left", "left", "left"],
    pesos: [0.45, 1.1, 1.6, 2.4, 1.5, 1.3, 2.2, 0.9],
    orientation: "landscape",
  };
}

export async function descargarPdfRuta(datos) {
  return descargarReportePDF(armarPdfRuta(datos));
}
