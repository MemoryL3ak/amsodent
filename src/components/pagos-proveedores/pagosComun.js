/* ── Pagos a proveedores: lo común de la pantalla (2026-12-03) ───────────────
   Nombres, colores y formatos del tablero de pagos a proveedores. Las claves
   (estados, resultados, tipos de actividad, medios de pago) son las del
   servidor: backend/src/pagos-proveedores/pagos-proveedores.reglas.ts. */

/* Las tres columnas del tablero, en el orden que pidió Ariel. */
export const COLUMNAS_PAGOS = [
  { clave: "pendiente", titulo: "Solicitudes / Pendientes", nombre: "Pendiente", color: "#1d4ed8", bg: "#dbeafe", vacia: "No hay solicitudes pendientes." },
  { clave: "en_gestion", titulo: "En gestión", nombre: "En gestión", color: "#b45309", bg: "#fef3c7", vacia: "Ninguna solicitud en gestión." },
  { clave: "resuelta", titulo: "Resueltas", nombre: "Resuelta", color: "#15803d", bg: "#dcfce7", vacia: "Todavía no hay solicitudes resueltas." },
];

export const RESULTADOS_PAGO = {
  pagada: { nombre: "Pagada", color: "#15803d", bg: "#dcfce7", borde: "#bbf7d0", fondo: "#f0fdf4" },
  rechazada: { nombre: "Rechazada", color: "#b91c1c", bg: "#fee2e2", borde: "#fecaca", fondo: "#fef2f2" },
};

export const columnaPago = (clave) => COLUMNAS_PAGOS.find((c) => c.clave === clave) || { clave, titulo: clave || "—", nombre: clave || "—", color: "#475569", bg: "#f1f5f9", vacia: "" };
export const esAbierta = (estado) => estado === "pendiente" || estado === "en_gestion";

/* Chip del estado de una solicitud: «Pendiente», «En gestión», «Pagada» o «Rechazada». */
export function chipEstado(pago) {
  if (pago?.estado === "resuelta") {
    const r = RESULTADOS_PAGO[pago.resultado];
    if (r) return { texto: r.nombre, color: r.color, bg: r.bg };
  }
  const c = columnaPago(pago?.estado);
  return { texto: c.nombre, color: c.color, bg: c.bg };
}

/* Qué hace soltar una tarjeta de la columna `desde` en la columna `hasta`:
   «tomar», «resolver» (abre la ventana), «reabrir» o nada. */
export function accionArrastre(desde, hasta) {
  if (desde === "pendiente" && hasta === "en_gestion") return "tomar";
  if (esAbierta(desde) && hasta === "resuelta") return "resolver";
  if (desde === "resuelta" && hasta === "en_gestion") return "reabrir";
  return null;
}

export const TEXTO_ARRASTRE = {
  tomar: "Suelta aquí para tomarla",
  resolver: "Suelta aquí para resolverla",
  reabrir: "Suelta aquí para reabrirla",
};

/* ── Formatos ─────────────────────────────────────────────────────────────── */
export const clp = (n) => `$${Math.round(Number(n) || 0).toLocaleString("es-CL")}`;

export const soloDigitos = (v) => String(v ?? "").replace(/\D/g, "");

/* «1234567» → «1.234.567» (para el campo de monto mientras se escribe). */
export const conMiles = (digitos) => (digitos ? Number(digitos).toLocaleString("es-CL") : "");

export const sinTildes = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export const quien = (email) => String(email || "").split("@")[0] || "—";

/* Nombre corto de una persona para las tarjetas: «Damaris Alarcón»; sin
   nombre, lo que va antes de la arroba del correo. */
export function persona(nombre, email) {
  const n = String(nombre || "").trim();
  if (n && !n.includes("@")) return n.split(/\s+/).slice(0, 2).join(" ");
  return quien(n || email);
}

/* 2026-12-10 → 10-12-2026 */
export const fechaCorta = (iso) => {
  const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : "";
};

const dos = (n) => String(n).padStart(2, "0");

/* Fecha y hora locales de un instante: «03-12-2026 14:05». */
export const fechaHora = (iso) => {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return `${dos(d.getDate())}-${dos(d.getMonth() + 1)}-${d.getFullYear()} ${dos(d.getHours())}:${dos(d.getMinutes())}`;
};

/* Día local (AAAA-MM-DD) de un instante: milisegundos o fecha ISO con hora. */
export function diaLocal(instante) {
  const d = new Date(instante);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`;
}

/* Días entre dos fechas AAAA-MM-DD (positivo = `hasta` es posterior). */
export function diasEntre(desde, hasta) {
  const a = Date.parse(`${String(desde).slice(0, 10)}T00:00:00Z`);
  const b = Date.parse(`${String(hasta).slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(a) || Number.isNaN(b) ? null : Math.round((b - a) / 86400000);
}

/* «hace 5 min», «hace 3 h», «hace 2 días»… */
export function haceCuanto(iso, ahora) {
  const t = Date.parse(iso || "");
  if (Number.isNaN(t)) return "";
  const min = Math.max(0, Math.floor((ahora - t) / 60000));
  if (min < 1) return "recién";
  if (min < 60) return `hace ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `hace ${h} h`;
  const d = Math.floor(h / 24);
  if (d < 30) return `hace ${d} día${d === 1 ? "" : "s"}`;
  const m = Math.floor(d / 30);
  if (m < 12) return `hace ${m} mes${m === 1 ? "" : "es"}`;
  const a = Math.floor(d / 365);
  return `hace ${a} año${a === 1 ? "" : "s"}`;
}

/* Días de aviso antes del vencimiento (ámbar) — el mismo umbral del KPI. */
export const DIAS_POR_VENCER = 7;

/* Semáforo del vencimiento de una solicitud ABIERTA: vencida (rojo), vence en
   7 días o menos (ámbar) o con plazo (gris). Sin fecha, o ya resuelta: null. */
export function semaforoVencimiento(pago, hoy) {
  if (!pago?.fecha_vencimiento) return null;
  const fecha = fechaCorta(pago.fecha_vencimiento);
  if (!esAbierta(pago.estado)) return { nivel: "cerrada", texto: `Vencía el ${fecha}`, color: "#64748b", bg: "#f1f5f9" };
  const dias = diasEntre(hoy, pago.fecha_vencimiento);
  if (dias === null) return null;
  if (dias < 0) return { nivel: "vencida", texto: `Vencida hace ${-dias} día${dias === -1 ? "" : "s"} · ${fecha}`, color: "#b91c1c", bg: "#fee2e2" };
  if (dias === 0) return { nivel: "pronto", texto: `Vence hoy · ${fecha}`, color: "#b45309", bg: "#fef3c7" };
  if (dias <= DIAS_POR_VENCER) return { nivel: "pronto", texto: `Vence en ${dias} día${dias === 1 ? "" : "s"} · ${fecha}`, color: "#b45309", bg: "#fef3c7" };
  return { nivel: "normal", texto: `Vence el ${fecha}`, color: "#475569", bg: "#f1f5f9" };
}

/* «Factura N° 998», «Orden de compra», … */
export function textoDocumento(pago) {
  if (!pago?.documento_tipo && !pago?.documento_numero) return "";
  return `${pago.documento_tipo_nombre || "Documento"}${pago.documento_numero ? ` N° ${pago.documento_numero}` : ""}`;
}

/* ── Archivos adjuntos ────────────────────────────────────────────────────── */
export const EXTENSIONES_ARCHIVO = ["pdf", "png", "jpg", "jpeg", "webp", "xls", "xlsx"];
export const ACEPTA_ARCHIVO = EXTENSIONES_ARCHIVO.map((e) => `.${e}`).join(",");
export const ARCHIVO_MAX_BYTES = 10 * 1024 * 1024;
/* (2026-12-22) Respaldos por solicitud: el mismo tope del servidor. */
export const RESPALDOS_MAX = 10;

/* Mensaje de error si el archivo no sirve; "" si está bien (lo revalida el servidor). */
export function revisarArchivo(archivo) {
  if (!archivo) return "";
  const nombre = String(archivo.name || "");
  const ext = nombre.includes(".") ? nombre.split(".").pop().toLowerCase() : "";
  if (!EXTENSIONES_ARCHIVO.includes(ext)) return "El archivo debe ser PDF, imagen o Excel.";
  if (archivo.size > ARCHIVO_MAX_BYTES) return "El archivo supera los 10 MB.";
  if (!archivo.size) return "El archivo está vacío.";
  return "";
}

/* Orden de trabajo de las columnas abiertas: primero las urgentes, luego las
   que vencen antes (sin fecha al final) y, a igualdad, la más antigua. */
export function ordenarAbiertas(lista) {
  return [...lista].sort((a, b) => {
    const u = (b.prioridad === "urgente") - (a.prioridad === "urgente");
    if (u) return u;
    const fa = a.fecha_vencimiento || "9999-12-31";
    const fb = b.fecha_vencimiento || "9999-12-31";
    if (fa !== fb) return fa < fb ? -1 : 1;
    return a.id - b.id;
  });
}

/* Resueltas: la más reciente primero. */
export function ordenarResueltas(lista) {
  return [...lista].sort((a, b) => String(b.resuelta_at || b.updated_at || "").localeCompare(String(a.resuelta_at || a.updated_at || "")) || b.id - a.id);
}
