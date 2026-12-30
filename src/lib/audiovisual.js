/* ── Audiovisual/RRSS (2026-12-22) ───────────────────────────────────────────
   Tipos, estados, fechas y el reparto de las actividades en el calendario.
   Espejo de backend/src/audiovisual/audiovisual.reglas.ts (el servidor vuelve a
   validar todo). Las fechas van siempre como texto «AAAA-MM-DD». */

export const TIPOS = [
  { value: "grabacion", label: "Grabación", color: "#0f766e", fondo: "#e0f5f3" },
  { value: "grabacion_rebeca", label: "Grabación Rebeca", color: "#4d7c0f", fondo: "#edf6d9" },
  { value: "evento", label: "Evento", color: "#4338ca", fondo: "#e9e9fd" },
  { value: "fotos", label: "Sesión de fotos", color: "#a84a08", fondo: "#fdeedd" },
  { value: "publicacion", label: "Publicación en redes", color: "#be185d", fondo: "#fce7f1" },
  { value: "otro", label: "Otro", color: "#475569", fondo: "#eaeef3" },
];
export const ESTADOS = [
  { value: "planificada", label: "Planificada", clase: "badge-primary" },
  { value: "realizada", label: "Realizada", clase: "badge-success" },
  { value: "cancelada", label: "Cancelada", clase: "badge-neutral" },
];
export const tipoDe = (v) => TIPOS.find((t) => t.value === v) || TIPOS[TIPOS.length - 1];
export const estadoDe = (v) => ESTADOS.find((e) => e.value === v) || ESTADOS[0];

export const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
export const DIAS = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];

const dos = (n) => String(n).padStart(2, "0");
const utc = (fecha) => new Date(`${fecha}T00:00:00Z`);
export const esFecha = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || "")) && !Number.isNaN(utc(v).getTime());

export function hoyLocal() {
  const d = new Date();
  return `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`;
}
export function sumarDias(fecha, n) {
  const d = utc(fecha);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export const diasEntre = (a, b) => Math.round((utc(b) - utc(a)) / 86400000);
const diaSemana = (fecha) => (utc(fecha).getUTCDay() + 6) % 7; // lunes = 0

export function sumarMeses(mes, n) {
  const [a, m] = mes.split("-").map(Number);
  const d = new Date(Date.UTC(a, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${dos(d.getUTCMonth() + 1)}`;
}
export const nombreMes = (mes) => `${MESES[Number(mes.slice(5, 7)) - 1]} ${mes.slice(0, 4)}`;
export const fechaCorta = (f) => `${f.slice(8)}-${f.slice(5, 7)}-${f.slice(0, 4)}`;
export const fechaLarga = (f) => `${DIAS[diaSemana(f)].toLowerCase()} ${Number(f.slice(8))} de ${MESES[Number(f.slice(5, 7)) - 1]} de ${f.slice(0, 4)}`;

export function horario(a) {
  if (!a?.hora_inicio) return "Todo el día";
  return a.hora_fin ? `${a.hora_inicio} a ${a.hora_fin}` : `${a.hora_inicio}`;
}
export function rangoTexto(a) {
  return a.fecha_inicio === a.fecha_fin ? fechaCorta(a.fecha_inicio) : `${fechaCorta(a.fecha_inicio)} al ${fechaCorta(a.fecha_fin)}`;
}

/* Semanas (de lunes a domingo) que cubren el mes «AAAA-MM». */
export function semanasDelMes(mes) {
  const primero = `${mes}-01`;
  const ultimo = sumarDias(`${sumarMeses(mes, 1)}-01`, -1);
  const semanas = [];
  for (let lunes = sumarDias(primero, -diaSemana(primero)); lunes <= ultimo; lunes = sumarDias(lunes, 7)) {
    semanas.push(Array.from({ length: 7 }, (_, i) => sumarDias(lunes, i)));
  }
  return semanas;
}

/* Reparte las actividades de una semana en filas, sin que se tapen: cada una es
   una barra que parte en `col` y ocupa `span` días. Las que no caben en
   `maxFilas` se cuentan por día en `ocultas`. */
export function repartirSemana(actividades, semana, maxFilas = 3) {
  const [lunes, domingo] = [semana[0], semana[6]];
  const enSemana = (actividades || [])
    .filter((a) => a.fecha_inicio <= domingo && a.fecha_fin >= lunes)
    .sort((a, b) => a.fecha_inicio.localeCompare(b.fecha_inicio) || diasEntre(b.fecha_inicio, b.fecha_fin) - diasEntre(a.fecha_inicio, a.fecha_fin) || String(a.hora_inicio || "").localeCompare(String(b.hora_inicio || "")) || a.id - b.id);
  const ocupadas = []; // por fila, los días tomados
  const barras = [];
  const ocultas = Array(7).fill(0);
  for (const a of enSemana) {
    const col = a.fecha_inicio < lunes ? 0 : diasEntre(lunes, a.fecha_inicio);
    const hasta = a.fecha_fin > domingo ? 6 : diasEntre(lunes, a.fecha_fin);
    let fila = 0;
    while (ocupadas[fila]?.some((d) => d >= col && d <= hasta)) fila += 1;
    const dias = Array.from({ length: hasta - col + 1 }, (_, i) => col + i);
    (ocupadas[fila] ||= []).push(...dias);
    if (fila >= maxFilas) dias.forEach((d) => { ocultas[d] += 1; });
    else barras.push({ actividad: a, fila, col, span: dias.length, sigueAntes: a.fecha_inicio < lunes, sigueDespues: a.fecha_fin > domingo });
  }
  return { barras, ocultas };
}

/* ── Archivos ────────────────────────────────────────────────────────────── */
export const MAX_ARCHIVO_MB = 20;
const EXTENSIONES = ["jpg", "jpeg", "png", "webp", "gif", "heic", "heif", "pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "txt", "mp3", "m4a", "wav", "mp4", "mov"];
export const ACEPTA_ARCHIVOS = EXTENSIONES.map((e) => `.${e}`).join(",");

export function revisarArchivo(f) {
  const ext = f.name.includes(".") ? f.name.split(".").pop().toLowerCase() : "";
  if (!EXTENSIONES.includes(ext)) return "ese tipo de archivo no se puede subir";
  if (!f.size) return "el archivo está vacío";
  if (f.size > MAX_ARCHIVO_MB * 1024 * 1024) return `supera los ${MAX_ARCHIVO_MB} MB. Si es un video, súbelo a Drive y agrega el enlace`;
  return "";
}

export const pesoTexto = (bytes) => (bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toLocaleString("es-CL", { maximumFractionDigits: 1 })} MB` : `${Math.max(1, Math.round((bytes || 0) / 1024))} KB`);

/* Lo que recibe POST /audiovisual/dias/:fecha/archivos: un archivo por petición. */
export function formularioArchivo(file, miniatura) {
  const fd = new FormData();
  fd.append("archivo", file);
  if (miniatura) fd.append("miniatura", miniatura, "miniatura.jpg");
  return fd;
}

/* Versión liviana de una foto para la grilla (las del teléfono pesan varios MB).
   Si el navegador no puede leerla, se sube sin miniatura. */
export async function hacerMiniatura(file, lado = 480) {
  if (!/\.(jpe?g|png|webp|gif)$/i.test(file.name)) return null;
  try {
    const img = await createImageBitmap(file);
    const escala = Math.min(1, lado / Math.max(img.width, img.height));
    const lienzo = document.createElement("canvas");
    lienzo.width = Math.max(1, Math.round(img.width * escala));
    lienzo.height = Math.max(1, Math.round(img.height * escala));
    const ctx = lienzo.getContext("2d");
    ctx.fillStyle = "#fff"; // el JPG no guarda transparencia
    ctx.fillRect(0, 0, lienzo.width, lienzo.height);
    ctx.drawImage(img, 0, 0, lienzo.width, lienzo.height);
    img.close?.();
    return await new Promise((ok) => lienzo.toBlob(ok, "image/jpeg", 0.8));
  } catch {
    return null;
  }
}
