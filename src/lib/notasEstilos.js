/* (2026-11-27) Notas adhesivas: catálogo de estilos y utilidades puras.
   Espejo de backend/src/notas/notas.reglas.ts (el servidor valida contra su
   propia lista). El aspecto de cada opción está en components/notas/notas.css,
   por atributo: data-color, data-papel, data-letra, data-sujecion. */

export const COLORES_NOTA = [
  { id: "amarillo", nombre: "Amarillo", muestra: "#ffe76a" },
  { id: "rosa",     nombre: "Rosa",     muestra: "#ffb0cc" },
  { id: "menta",    nombre: "Menta",    muestra: "#a3ecbf" },
  { id: "celeste",  nombre: "Celeste",  muestra: "#a5d8fc" },
  { id: "lila",     nombre: "Lila",     muestra: "#cbb6ff" },
  { id: "naranja",  nombre: "Naranja",  muestra: "#ffc285" },
  { id: "turquesa", nombre: "Turquesa", muestra: "#7fdcde" },
  { id: "blanco",   nombre: "Blanco",   muestra: "#ffffff" },
  { id: "grafito",  nombre: "Grafito",  muestra: "#2f343d" },
  // (2026-12-03) Tres colores más.
  { id: "lima",     nombre: "Lima",     muestra: "#d9f277" },
  { id: "coral",    nombre: "Coral",    muestra: "#ff9d8a" },
  { id: "arena",    nombre: "Arena",    muestra: "#ead9b8" },
];

export const PAPELES_NOTA = [
  { id: "liso",    nombre: "Liso" },
  { id: "lineas",  nombre: "Líneas" },
  { id: "cuadros", nombre: "Cuadros" },
  { id: "puntos",  nombre: "Puntos" },
];

export const LETRAS_NOTA = [
  { id: "normal",     nombre: "Normal" },
  { id: "manuscrita", nombre: "Manuscrita" },
  { id: "marcador",   nombre: "Marcador" },
  { id: "maquina",    nombre: "Máquina" },
];

export const SUJECIONES_NOTA = [
  { id: "cinta",   nombre: "Cinta" },
  { id: "chinche", nombre: "Chinche" },
  { id: "clip",    nombre: "Clip" },
  { id: "ninguna", nombre: "Nada" },
];

/* (2026-12-03) Más personalización (pedido de Ariel: «se puede customizar más
   todavía»). Espejo de TINTAS_NOTA, TAMANOS_NOTA y ADORNOS_NOTA del servidor. */
export const TINTAS_NOTA = [
  { id: "auto",   nombre: "La del papel", muestra: null },
  { id: "negra",  nombre: "Negra",  muestra: "#16181d" },
  { id: "azul",   nombre: "Azul",   muestra: "#1d4ed8" },
  { id: "roja",   nombre: "Roja",   muestra: "#c81e1e" },
  { id: "verde",  nombre: "Verde",  muestra: "#15803d" },
  { id: "morada", nombre: "Morada", muestra: "#7e22ce" },
];

export const TAMANOS_NOTA = [
  { id: "normal", nombre: "Normal" },
  { id: "ancha",  nombre: "Ancha" },
];

export const ADORNOS_NOTA = [
  { id: "ninguno",    nombre: "Sin sello",  dibujo: "" },
  { id: "importante", nombre: "Importante", dibujo: "❗" },
  { id: "urgente",    nombre: "Urgente",    dibujo: "🔥" },
  { id: "idea",       nombre: "Idea",       dibujo: "💡" },
  { id: "llamar",     nombre: "Llamar",     dibujo: "📞" },
  { id: "dinero",     nombre: "Dinero",     dibujo: "💰" },
  { id: "listo",      nombre: "Listo",      dibujo: "✅" },
  { id: "pregunta",   nombre: "Pregunta",   dibujo: "❓" },
  { id: "cliente",    nombre: "Cliente",    dibujo: "🦷" },
  { id: "fecha",      nombre: "Fecha",      dibujo: "📅" },
];
export const dibujoDeAdorno = (id) => ADORNOS_NOTA.find((a) => a.id === id)?.dibujo || "";

export const FONDOS_TABLERO = [
  { id: "corcho",  nombre: "Corcho" },
  { id: "pizarra", nombre: "Pizarra" },
  { id: "papel",   nombre: "Cuadriculado" },
  { id: "claro",   nombre: "Claro" },
];

export const MAX_CONTENIDO_NOTA = 2000;

/* Inclinación fija de cada nota (grados, entre −2,4 y 2,4): sale de su id,
   así la misma nota queda siempre igual de chueca. */
export function giroDeNota(id) {
  const n = Math.abs(Math.sin((Number(id) || 1) * 12.9898) * 43758.5453);
  const g = (n - Math.floor(n)) * 4.8 - 2.4;
  return Math.round(g * 10) / 10;
}

/* ── Casillas ────────────────────────────────────────────────────────────
   Una línea que parte con «[ ] » o «[x] » es una tarea que se marca con un
   clic, sin entrar a editar la nota. */
const RE_CASILLA = /^\[( |x|X)\] ?/;

export function lineasDeNota(contenido) {
  return String(contenido || "").split("\n").map((texto, indice) => {
    const m = texto.match(RE_CASILLA);
    if (!m) return { indice, casilla: false, hecha: false, texto };
    return { indice, casilla: true, hecha: m[1] !== " ", texto: texto.slice(m[0].length) };
  });
}

export function alternarCasilla(contenido, indice) {
  const lineas = String(contenido || "").split("\n");
  const m = (lineas[indice] || "").match(RE_CASILLA);
  if (!m) return String(contenido || "");
  lineas[indice] = (m[1] === " " ? "[x] " : "[ ] ") + lineas[indice].slice(m[0].length);
  return lineas.join("\n");
}

/* Pone o quita la casilla en la línea donde está el cursor. Devuelve el texto
   nuevo y dónde dejar el cursor. */
export function casillaEnLinea(contenido, cursor) {
  const texto = String(contenido || "");
  const pos = Math.max(0, Math.min(Number(cursor) || 0, texto.length));
  const inicio = texto.lastIndexOf("\n", pos - 1) + 1;
  const finBusqueda = texto.indexOf("\n", pos);
  const fin = finBusqueda === -1 ? texto.length : finBusqueda;
  const linea = texto.slice(inicio, fin);
  const m = linea.match(RE_CASILLA);
  const nueva = m ? linea.slice(m[0].length) : `[ ] ${linea}`;
  const delta = nueva.length - linea.length;
  return {
    contenido: (texto.slice(0, inicio) + nueva + texto.slice(fin)).slice(0, MAX_CONTENIDO_NOTA),
    cursor: Math.max(inicio, pos + delta),
  };
}

/* Al dar Enter en una línea con casilla, la siguiente parte con casilla; si la
   línea estaba vacía («[ ] » sola), la casilla se quita (como las listas de
   cualquier editor). Devuelve null si no hay nada especial que hacer. */
export function enterEnCasilla(contenido, cursor) {
  const texto = String(contenido || "");
  const pos = Math.max(0, Math.min(Number(cursor) || 0, texto.length));
  const inicio = texto.lastIndexOf("\n", pos - 1) + 1;
  const finBusqueda = texto.indexOf("\n", pos);
  const fin = finBusqueda === -1 ? texto.length : finBusqueda;
  const linea = texto.slice(inicio, fin);
  const m = linea.match(RE_CASILLA);
  if (!m) return null;
  if (linea.slice(m[0].length).trim() === "") {
    return { contenido: texto.slice(0, inicio) + texto.slice(fin), cursor: inicio };
  }
  const nuevo = texto.slice(0, pos) + "\n[ ] " + texto.slice(pos);
  if (nuevo.length > MAX_CONTENIDO_NOTA) return null;
  return { contenido: nuevo, cursor: pos + 5 };
}

export function resumenCasillas(contenido) {
  const casillas = lineasDeNota(contenido).filter((l) => l.casilla);
  return { total: casillas.length, hechas: casillas.filter((l) => l.hecha).length };
}

/* Orden del tablero: las destacadas primero y después por posición. */
export function ordenarNotas(notas) {
  return [...(notas || [])].sort(
    (a, b) => Number(Boolean(b.destacada)) - Number(Boolean(a.destacada)) || Number(a.orden) - Number(b.orden) || Number(b.id) - Number(a.id),
  );
}

/* Nombre de la pantalla de una ruta, según los ítems del menú: gana el ítem
   con la ruta más larga que coincide («/productos/actualizacion-precios» antes
   que «/productos»). */
export function tituloDeRuta(pathname, pantallas) {
  const p = String(pathname || "/");
  let mejor = null;
  for (const it of pantallas || []) {
    if (!it?.to) continue;
    if (p === it.to || p.startsWith(`${it.to}/`)) {
      if (!mejor || it.to.length > mejor.to.length) mejor = it;
    }
  }
  if (mejor) return mejor.label;
  const trozo = p.split("/").filter(Boolean)[0] || "Inicio";
  return trozo.charAt(0).toUpperCase() + trozo.slice(1).replace(/-/g, " ");
}

export function mismaPantalla(rutaNota, pathname) {
  if (!rutaNota) return false;
  return String(rutaNota).split("?")[0] === String(pathname || "");
}

export function fechaCortaNota(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const hoy = new Date();
  const mismoDia = d.toDateString() === hoy.toDateString();
  if (mismoDia) return d.toLocaleTimeString("es-CL", { hour: "2-digit", minute: "2-digit" });
  const opciones = d.getFullYear() === hoy.getFullYear() ? { day: "numeric", month: "short" } : { day: "numeric", month: "short", year: "2-digit" };
  return d.toLocaleDateString("es-CL", opciones);
}

/* ── Recordatorios (2026-12-03) ───────────────────────────────────────────
   Pedido de Ariel: post-it «como Reminders». Una nota puede llevar fecha y
   hora (`recordar_at`): al llegar, la pantalla levanta un aviso emergente con
   «Listo» (queda `recordado_at`) y «Posponer» (mueve `recordar_at`). */

/** null (sin recordatorio) | "programado" | "vencido" (ya es la hora y no se ha visto) | "visto". */
export function estadoRecordatorio(nota, ahora = Date.now()) {
  if (!nota?.recordar_at) return null;
  const t = new Date(nota.recordar_at).getTime();
  if (Number.isNaN(t)) return null;
  if (nota.recordado_at) return "visto";
  return t <= Number(ahora) ? "vencido" : "programado";
}

const mismoDia = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

/** «hoy 15:30», «mañana 09:00», «ayer 18:00», «lun 8 dic 09:00». */
export function textoRecordatorio(iso, ahora = Date.now()) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const hoy = new Date(Number(ahora));
  const hora = d.toLocaleTimeString("es-CL", { hour: "2-digit", minute: "2-digit", hour12: false });
  const manana = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() + 1);
  const ayer = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() - 1);
  if (mismoDia(d, hoy)) return `hoy ${hora}`;
  if (mismoDia(d, manana)) return `mañana ${hora}`;
  if (mismoDia(d, ayer)) return `ayer ${hora}`;
  const dia = d.toLocaleDateString("es-CL", d.getFullYear() === hoy.getFullYear() ? { weekday: "short", day: "numeric", month: "short" } : { day: "numeric", month: "short", year: "2-digit" });
  return `${dia.replace(/\./g, "")} ${hora}`;
}

/** Atajos para fijar o posponer un recordatorio, calculados desde `ahora`. */
export function atajosRecordatorio(ahora = Date.now()) {
  const base = new Date(Number(ahora));
  const a = (dias, h, m = 0) => new Date(base.getFullYear(), base.getMonth(), base.getDate() + dias, h, m, 0, 0);
  const lista = [
    { id: "10min", nombre: "En 10 min", fecha: new Date(base.getTime() + 10 * 60_000) },
    { id: "1h", nombre: "En 1 hora", fecha: new Date(base.getTime() + 60 * 60_000) },
  ];
  // «Hoy 18:00» solo mientras falte al menos media hora.
  if (a(0, 18).getTime() - base.getTime() > 30 * 60_000) lista.push({ id: "tarde", nombre: "Hoy 18:00", fecha: a(0, 18) });
  lista.push({ id: "manana", nombre: "Mañana 9:00", fecha: a(1, 9) });
  // Próximo lunes (si hoy es lunes, el de la semana que viene).
  const hastaLunes = ((8 - base.getDay()) % 7) || 7;
  if (hastaLunes > 1) lista.push({ id: "lunes", nombre: "Lunes 9:00", fecha: a(hastaLunes, 9) });
  return lista.map((x) => ({ ...x, iso: x.fecha.toISOString() }));
}

/** ISO → valor de un <input type="datetime-local"> en la hora del navegador. */
export function aFechaLocal(iso) {
  const d = new Date(iso);
  if (!iso || Number.isNaN(d.getTime())) return "";
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** Valor de un <input type="datetime-local"> → ISO, o null si no es una fecha. */
export function deFechaLocal(valor) {
  if (!valor) return null;
  const d = new Date(valor);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** Primera línea con texto de la nota, sin la casilla, para el aviso. */
export function resumenDeNota(contenido, max = 120) {
  const linea = String(contenido || "").split("\n").map((l) => l.replace(RE_CASILLA, "").trim()).find(Boolean) || "";
  return linea.length > max ? `${linea.slice(0, max - 1)}…` : linea;
}
