/* ── Flujo de campaña: lo común a sus pantallas (2026-12-03) ─────────────────
   Nombres, colores y formatos del flujo Mailing → WhatsApp → Llamada. Las
   claves (pasos, estados, resultados, acciones del historial) son las del
   servidor: backend/src/comunidad/campanas-flujo.ts. */

export const PASOS = [
  { clave: "mailing", nombre: "Mailing", color: "#0369a1", bg: "#e0f2fe" },
  { clave: "whatsapp", nombre: "WhatsApp", color: "#15803d", bg: "#dcfce7" },
  { clave: "llamada", nombre: "Llamada", color: "#6d28d9", bg: "#ede9fe" },
];
export const pasoDe = (clave) => PASOS.find((p) => p.clave === clave) || { clave, nombre: clave || "—", color: "#475569", bg: "#f1f5f9" };

/* (2026-12-08) Pedido de Ariel: «las rutas de campañas pueden tener distintos
   flujos, no solo Mailing → WhatsApp → Llamadas». Cada campaña trae `pasos`
   (su ruta); Mailing, si está, va primero. Espejo de leerPasos del servidor. */
export const RUTA_OMISION = ["mailing", "whatsapp", "llamada"];
export const RUTAS = [
  ["mailing", "whatsapp", "llamada"],
  ["mailing", "llamada", "whatsapp"],
  ["mailing", "whatsapp"],
  ["mailing", "llamada"],
  ["mailing"],
  ["whatsapp", "llamada"],
  ["llamada", "whatsapp"],
  ["whatsapp"],
  ["llamada"],
];
export const pasosDe = (campana) => (Array.isArray(campana?.pasos) && campana.pasos.length ? campana.pasos : RUTA_OMISION);
export const nombreRuta = (pasos) => (pasos || RUTA_OMISION).map((p) => pasoDe(p).nombre).join(" → ");
export const siguientePaso = (clave, pasos = RUTA_OMISION) => {
  const i = (pasos || RUTA_OMISION).indexOf(clave);
  return i >= 0 && i < pasos.length - 1 ? pasos[i + 1] : null;
};

export const ESTADOS_CONTACTO = [
  { value: "en_curso", label: "En curso" },
  { value: "respondio", label: "Respondieron" },
  { value: "cerrado", label: "Cerrados sin respuesta" },
  { value: "", label: "Todos" },
];

export const RESULTADOS_LLAMADA = [
  { clave: "interesado", nombre: "Interesado", ayuda: "Cuenta como que respondió", color: "#15803d", bg: "#dcfce7" },
  { clave: "no_interesado", nombre: "No le interesa", ayuda: "Queda cerrado", color: "#b91c1c", bg: "#fee2e2" },
  { clave: "no_contesta", nombre: "No contesta", ayuda: "Queda cerrado; se puede reabrir para insistir", color: "#b45309", bg: "#fef3c7" },
  { clave: "numero_equivocado", nombre: "Número equivocado", ayuda: "Queda cerrado; corrige el teléfono en su detalle", color: "#475569", bg: "#f1f5f9" },
];

export const NOMBRE_RESULTADO = {
  interesado: "Interesado",
  no_interesado: "No le interesa",
  no_contesta: "No contesta",
  numero_equivocado: "Número equivocado",
  sin_telefono: "Sin teléfono",
  baja: "Se dio de baja",
  correo_fallido: "Correo no entregado",
  baja_whatsapp: "Pidió no más WhatsApp",
  sin_respuesta: "Sin respuesta",
};

/* Cómo se llama cada línea del historial de un contacto. */
export const NOMBRE_ACCION = {
  mailing: "Correo enviado",
  inicio: "Inicio de la campaña",
  correo_fallido: "Correo no entregado",
  avance: "Avance automático",
  cierre: "Cierre automático",
  siguiente: "Pasó al paso siguiente",
  whatsapp_enviado: "WhatsApp enviado",
  respondio: "Respondió",
  llamada: "Llamada",
  reabrir: "Reabierto",
  telefono: "Teléfono corregido",
  nota: "Nota",
  // (2026-12-03) Envío automático del WhatsApp.
  whatsapp_cola: "Cola de WhatsApp",
  whatsapp_quitado: "Sacado de la cola",
  whatsapp_auto: "WhatsApp automático",
  whatsapp_error: "WhatsApp no salió",
  whatsapp_sin_cuenta: "Sin WhatsApp",
  whatsapp_leido: "Leyó el WhatsApp",
  respuesta_whatsapp: "Respondió por WhatsApp",
  // (2026-12-10) La plataforma lo leyó en contacto@ (campanas-correo.service.ts).
  respuesta_correo: "Respondió el correo",
  // (2026-12-17) Fin del ciclo: asignación a un ejecutivo y su seguimiento.
  asignar: "Asignado a ejecutivo",
  quitar_asignacion: "Asignación quitada",
  seguimiento: "Seguimiento del ejecutivo",
};

/* (2026-12-17) En qué quedó un contacto con el ejecutivo que lo tiene a cargo.
   Espejo de SEGUIMIENTOS del servidor (campanas-flujo.ts). */
export const SEGUIMIENTOS = [
  { clave: "contactado", nombre: "Contactado", ayuda: "Ya habló con la persona", color: "#0369a1", bg: "#e0f2fe" },
  { clave: "cotizo", nombre: "Cotizó", ayuda: "Le envió una cotización", color: "#b45309", bg: "#fef3c7" },
  { clave: "compro", nombre: "Compró", ayuda: "La venta se cerró", color: "#15803d", bg: "#dcfce7" },
  { clave: "descartado", nombre: "Descartado", ayuda: "No hay negocio por ahora", color: "#475569", bg: "#f1f5f9" },
];
export const seguimientoDe = (clave) => SEGUIMIENTOS.find((s) => s.clave === clave) || null;

/** «Laura Soto» → «Laura S.»: el ejecutivo en un chip angosto. */
export function nombreCorto(nombre, correo) {
  const partes = String(nombre || "").trim().split(/\s+/).filter(Boolean);
  if (!partes.length || String(nombre).includes("@")) return usuarioCorto(nombre || correo);
  return partes.length === 1 ? partes[0] : `${partes[0]} ${partes[1].charAt(0).toUpperCase()}.`;
}

/* Estado del envío automático de una fila (2026-12-03). */
export const ESTADO_WSP = {
  en_cola: { texto: "En cola", color: "#b45309", bg: "#fef3c7", ayuda: "Espera su turno en el envío automático (de a uno, con pausas y solo en el horario de envío)" },
  enviando: { texto: "Enviando", color: "#0369a1", bg: "#e0f2fe", ayuda: "Se está enviando ahora" },
  enviado: { texto: "Enviado solo", color: "#15803d", bg: "#dcfce7", ayuda: "Lo envió la plataforma desde el número de campañas" },
  error: { texto: "No salió", color: "#b91c1c", bg: "#fee2e2", ayuda: "El envío automático no pudo: escríbele a mano" },
};

export const MENSAJE_SUGERIDO = "Hola {nombre}, te escribimos de Amsodent. Hace unos días te enviamos un correo y queremos saber si pudiste verlo. ¿Te podemos ayudar con algo? Si no quieres recibir más mensajes, responde BAJA.";
export const MENSAJE_MAX = 1000;
export const DIAS_MAX = 60;

export const num = (n) => Number(n || 0).toLocaleString("es-CL");
export const usuarioCorto = (correo) => String(correo || "").split("@")[0];
export const sinTildes = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

const dos = (n) => String(n).padStart(2, "0");
const leerFecha = (iso) => {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
};

/** dd-mm-aaaa hh:mm */
export function fechaHora(iso) {
  const d = leerFecha(iso);
  return d ? `${dos(d.getDate())}-${dos(d.getMonth() + 1)}-${d.getFullYear()} ${dos(d.getHours())}:${dos(d.getMinutes())}` : "—";
}

/** dd-mm-aaaa */
export function fechaCorta(iso) {
  const d = leerFecha(iso);
  return d ? `${dos(d.getDate())}-${dos(d.getMonth() + 1)}-${d.getFullYear()}` : "—";
}

const tramo = (ms) => {
  const min = Math.round(ms / 60000);
  if (min < 60) return `${Math.max(1, min)} min`;
  const horas = Math.round(min / 60);
  if (horas < 24) return `${horas} h`;
  const dias = Math.round(horas / 24);
  return `${dias} día${dias === 1 ? "" : "s"}`;
};

/** «hace 3 días», «hace 5 h», «recién». */
export function haceCuanto(iso, ahora = Date.now()) {
  const d = leerFecha(iso);
  if (!d) return "";
  const ms = ahora - d.getTime();
  return ms < 60000 ? "recién" : `hace ${tramo(ms)}`;
}

/** «en 2 días», «en 5 h»; si ya pasó, «al actualizar». */
export function enCuanto(iso, ahora = Date.now()) {
  const d = leerFecha(iso);
  if (!d) return "";
  const ms = d.getTime() - ahora;
  return ms <= 0 ? "al actualizar" : `en ${tramo(ms)}`;
}

/** Espejo de `personalizar` del servidor: {nombre} reemplazado; sin nombre no deja «Hola ,». */
export function personalizar(texto, nombre) {
  const n = String(nombre || "").trim();
  const s = String(texto ?? "");
  if (n) return s.replace(/\{\s*nombre\s*\}/gi, n).trim();
  return s.replace(/[ \t]*\{\s*nombre\s*\}/gi, "").replace(/^[ \t]*[,:;][ \t]*/gm, "").trim();
}

/** Qué está esperando un contacto en curso: texto corto y si pide una gestión del equipo. */
export function esperaDe(c, campana, ahora = Date.now()) {
  if (c.estado !== "en_curso") return null;
  if (campana?.estado === "cerrada") return { texto: "Campaña cerrada: no avanza", pendiente: false };
  const sig = siguientePaso(c.paso, pasosDe(campana));
  const luego = sig ? `pasa a ${pasoDe(sig).nombre}` : "se cierra sin respuesta";
  if (c.paso === "mailing") return { texto: c.avanza_at ? `${luego.charAt(0).toUpperCase()}${luego.slice(1)} ${enCuanto(c.avanza_at, ahora)}` : "Esperando respuesta del correo", pendiente: false, fecha: c.avanza_at };
  if (c.paso === "whatsapp") {
    if (!c.whatsapp_enviado_at) {
      if (c.whatsapp_estado === "en_cola") return { texto: "En la cola del envío automático", pendiente: false };
      if (c.whatsapp_estado === "enviando") return { texto: "Enviándose ahora…", pendiente: false };
      if (c.whatsapp_estado === "error") return { texto: "No salió solo: escríbele a mano", pendiente: true };
      return { texto: "Falta escribirle: no avanza solo", pendiente: true };
    }
    return { texto: `Escrito ${haceCuanto(c.whatsapp_enviado_at, ahora)} · ${luego} ${enCuanto(c.avanza_at, ahora)}`, pendiente: false, fecha: c.avanza_at };
  }
  return { texto: "Falta llamarle", pendiente: true };
}
