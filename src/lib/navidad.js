/* ── Adornos navideños (2026-12-03) ────────────────────────────────────────
   Temporada, mensaje del día y preferencias de los adornos de la plataforma.
   Los adornos aparecen solos del 1 de diciembre al 6 de enero y se van solos:
   no hay nada que encender ni apagar en el servidor. Cada persona los ajusta
   (o los apaga) desde la tarjeta del menú; la preferencia es de cada navegador.

   Para verlos fuera de temporada, o probar un día en particular, se abre la
   plataforma con `?__navidad=2026-12-25` (queda mientras dure la pestaña;
   `?__navidad=0` lo quita). */

const CLAVE_PREFS = "navidad_adornos_prefs";
const CLAVE_FECHA = "navidad_fecha_prueba";

export const NIEVES = [
  { id: "no", label: "Sin nieve" },
  { id: "suave", label: "Suave" },
  { id: "nevazon", label: "Nevazón" },
];

export const LUCES = [
  { id: "no", label: "Apagadas" },
  { id: "titilar", label: "Titilar" },
  { id: "carrera", label: "Carrera" },
  { id: "latido", label: "Latido" },
  { id: "fijas", label: "Fijas" },
];

// Intensidad de los adornos: la normal (`festivo`) deja libre el área de
// trabajo (nada cruza ni tapa el contenido); la máxima (`full`) es la versión
// recargada, para quien la quiera.
export const NIVELES = [
  { id: "festivo", label: "Normal" },
  { id: "full", label: "Máxima" },
];

const PREFS_BASE = {
  activo: true,      // interruptor general
  nivel: "festivo",  // festivo | full
  nieve: "suave",    // no | suave | nevazon
  luces: "titilar",  // no | titilar | carrera | latido | fijas
  detalles: true,    // gorros, pino, paisaje nevado y trineo
  saludoVisto: 0,    // año de la temporada cuyo saludo ya se mostró
  movimiento: null,  // true = animar aunque el equipo pida «menos movimiento»
};

/* ── Fecha ─────────────────────────────────────────────────────────────── */

function fechaDePrueba() {
  if (typeof window === "undefined") return null;
  try {
    const enUrl = new URLSearchParams(window.location.search).get("__navidad");
    if (enUrl === "0") sessionStorage.removeItem(CLAVE_FECHA);
    else if (enUrl) sessionStorage.setItem(CLAVE_FECHA, enUrl === "1" ? "12-10" : enUrl);
    const guardada = sessionStorage.getItem(CLAVE_FECHA);
    if (!guardada) return null;
    const m = guardada.match(/^(?:(\d{4})-)?(\d{1,2})-(\d{1,2})$/);
    if (!m) return null;
    const anio = m[1] ? Number(m[1]) : new Date().getFullYear();
    return new Date(anio, Number(m[2]) - 1, Number(m[3]), 12);
  } catch {
    return null;
  }
}

export function hoyNavidad() {
  return fechaDePrueba() || new Date();
}

/* Reloj de la cuenta regresiva. Con una fecha de prueba el reloj sigue andando
   desde el mediodía de ese día (si no, la cuenta se vería detenida). */
let desfase = null;
export function ahoraNavidad() {
  if (desfase === null) {
    const prueba = fechaDePrueba();
    desfase = prueba ? prueba.getTime() - Date.now() : 0;
  }
  return new Date(Date.now() + desfase);
}

/**
 * Momento al que apunta la cuenta regresiva: la medianoche del 25 de diciembre
 * y, pasada la Navidad, la del 1 de enero. `null` cuando no hay cuenta (el 25,
 * y del 1 al 6 de enero).
 */
export function objetivoCuenta(fecha = hoyNavidad()) {
  if (fecha.getMonth() !== 11) return null;
  const dia = fecha.getDate();
  if (dia < 25) return new Date(fecha.getFullYear(), 11, 25);
  if (dia > 25) return new Date(fecha.getFullYear() + 1, 0, 1);
  return null;
}

/** Día en curso como texto: cambia a medianoche y sirve para recalcular. */
export function claveDia(fecha = hoyNavidad()) {
  return `${fecha.getFullYear()}-${fecha.getMonth() + 1}-${fecha.getDate()}`;
}

/**
 * Temporada del día: `null` fuera de ella (7 de enero al 30 de noviembre).
 * `numero` viene cuando el mensaje es una cuenta regresiva.
 */
export function temporadaNavidad(fecha = hoyNavidad()) {
  const mes = fecha.getMonth() + 1;
  const dia = fecha.getDate();
  const anio = fecha.getFullYear();
  if (mes === 12) {
    const nuevo = anio + 1;
    if (dia < 24) {
      const faltan = 25 - dia;
      return { anio, fase: "adviento", numero: faltan, titulo: faltan === 1 ? "día" : "días", detalle: "para Navidad" };
    }
    if (dia === 24) return { anio, fase: "nochebuena", titulo: "¡Es Nochebuena!", detalle: "Mañana es Navidad" };
    if (dia === 25) return { anio, fase: "navidad", titulo: "¡Feliz Navidad!", detalle: "Disfrútala en familia" };
    if (dia < 31) {
      const faltan = 32 - dia;
      return { anio, fase: "fin_de_anio", numero: faltan, titulo: faltan === 1 ? "día" : "días", detalle: `para el ${nuevo}` };
    }
    return { anio, fase: "nochevieja", titulo: "¡Último día del año!", detalle: `Mañana empieza el ${nuevo}` };
  }
  if (mes === 1 && dia <= 6) {
    if (dia === 1) return { anio: anio - 1, fase: "anio_nuevo", titulo: "¡Feliz Año Nuevo!", detalle: `Bienvenido, ${anio}` };
    return { anio: anio - 1, fase: "reyes", titulo: `¡Feliz ${anio}!`, detalle: "Que sea un gran año" };
  }
  return null;
}

/** Frase completa del día, para títulos emergentes y lectores de pantalla. */
export function fraseDelDia(t) {
  if (!t) return "";
  if (t.numero) return `${t.numero === 1 ? "Falta" : "Faltan"} ${t.numero} ${t.titulo} ${t.detalle}`;
  return `${t.titulo} ${t.detalle}`;
}

/* ── Preferencias (por navegador) ──────────────────────────────────────── */

function leerGuardadas() {
  try {
    const crudo = JSON.parse(localStorage.getItem(CLAVE_PREFS) || "null");
    if (!crudo || typeof crudo !== "object") return { ...PREFS_BASE };
    const p = { ...PREFS_BASE, ...crudo };
    if (!NIEVES.some((n) => n.id === p.nieve)) p.nieve = PREFS_BASE.nieve;
    if (!LUCES.some((l) => l.id === p.luces)) p.luces = PREFS_BASE.luces;
    if (!NIVELES.some((n) => n.id === p.nivel)) p.nivel = PREFS_BASE.nivel;
    p.activo = p.activo !== false;
    p.detalles = p.detalles !== false;
    return p;
  } catch {
    return { ...PREFS_BASE };
  }
}

let prefs = leerGuardadas();
const oyentes = new Set();

function avisar() {
  for (const f of oyentes) f();
}

export function leerPrefsNavidad() {
  return prefs;
}

export function guardarPrefsNavidad(cambio) {
  prefs = { ...prefs, ...cambio };
  try {
    localStorage.setItem(CLAVE_PREFS, JSON.stringify(prefs));
  } catch {
    // sin almacenamiento: vale mientras dure la pestaña
  }
  avisar();
}

export function suscribirPrefsNavidad(f) {
  oyentes.add(f);
  // Otra pestaña cambió los adornos: esta se pone al día.
  const alCambiar = (e) => {
    if (e.key !== CLAVE_PREFS) return;
    prefs = leerGuardadas();
    f();
  };
  window.addEventListener("storage", alCambiar);
  return () => {
    oyentes.delete(f);
    window.removeEventListener("storage", alCambiar);
  };
}

/* ── Ráfaga: «sacudir la nieve» ────────────────────────────────────────── */

export const EVENTO_RAFAGA = "navidad:rafaga";

export function sacudirNieve() {
  window.dispatchEvent(new CustomEvent(EVENTO_RAFAGA));
}

/* ── Trineo: cruza la pantalla cuando se le llama ──────────────────────── */

export const EVENTO_TRINEO = "navidad:trineo";

export function llamarTrineo() {
  window.dispatchEvent(new CustomEvent(EVENTO_TRINEO));
}

/** El equipo pide «reducir movimiento» (Windows: «Efectos de animación» apagados). */
export function prefiereMenosMovimiento() {
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

/** Adornos quietos: lo pide el equipo y la persona no eligió animarlos igual. */
export function adornosQuietos(p = prefs) {
  return prefiereMenosMovimiento() && p.movimiento !== true;
}
