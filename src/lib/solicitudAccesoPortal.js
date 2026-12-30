/* ── Solicitud de acceso al portal del cliente (2026-12-22) ──────────────────
   Opciones del formulario público (SolicitarAccesoPortal.jsx) y de la bandeja
   de Acceso Portal Clientes. Las claves deben calzar con el servidor:
   backend/src/stock-clientes/solicitudes-acceso.ts. */
export const RUTA_SOLICITAR_ACCESO = "/portal-cliente/solicitar-acceso";
export const RUTA_SOLICITAR_DEMO = "/portal-cliente/solicitar-demo"; // (2026-12-29) «Solicitar demo gratis»

export const TIPOS_ESTABLECIMIENTO = [
  { value: "clinica", label: "Clínica dental" },
  { value: "consulta", label: "Consulta particular" },
  { value: "salud_publica", label: "Servicio público de salud" },
  { value: "universidad", label: "Universidad o instituto" },
  { value: "laboratorio", label: "Laboratorio dental" },
  { value: "distribuidor", label: "Distribuidor" },
  { value: "otro", label: "Otro" },
];
export const COMPRAS_MENSUALES = [
  { value: "menos_500", label: "Menos de $500.000" },
  { value: "de_500_a_2000", label: "Entre $500.000 y $2.000.000" },
  { value: "de_2000_a_5000", label: "Entre $2.000.000 y $5.000.000" },
  { value: "mas_5000", label: "Más de $5.000.000" },
  { value: "no_indica", label: "Prefiero no decirlo" },
];
export const INTERESES = [
  { value: "stock", label: "Controlar mi stock" },
  { value: "cotizaciones", label: "Pedir cotizaciones y comprar" },
  { value: "facturas", label: "Revisar mis facturas" },
  { value: "ofertas", label: "Ver ofertas y catálogo" },
  { value: "postventa", label: "Hacer solicitudes de postventa" },
];
const nombreDe = (lista) => (v) => lista.find((o) => o.value === v)?.label || "";
export const nombreTipo = nombreDe(TIPOS_ESTABLECIMIENTO);
export const nombreCompra = (v) => (v === "no_indica" ? "Prefirió no decirlo" : nombreDe(COMPRAS_MENSUALES)(v));
export const nombreInteres = nombreDe(INTERESES);

export const limpiarRut = (v) => String(v || "").replace(/[^0-9kK]/g, "").toLowerCase();
export function rutVisual(v) {
  const l = limpiarRut(v).toUpperCase();
  if (l.length < 2) return l;
  return `${l.slice(0, -1).replace(/\B(?=(\d{3})+(?!\d))/g, ".")}-${l.slice(-1)}`;
}
export function rutValido(v) {
  const r = limpiarRut(v);
  if (!/^\d{6,8}[0-9k]$/.test(r)) return false;
  let suma = 0;
  let multiplo = 2;
  for (let i = r.length - 2; i >= 0; i--) {
    suma += Number(r[i]) * multiplo;
    multiplo = multiplo === 7 ? 2 : multiplo + 1;
  }
  const resto = 11 - (suma % 11);
  return r.slice(-1) === (resto === 11 ? "0" : resto === 10 ? "k" : String(resto));
}
/* «+56 9 1234 5678», escriba o no el prefijo. */
export function telefonoVisual(v) {
  let d = String(v || "").replace(/\D/g, "");
  if (d.startsWith("56")) d = d.slice(2);
  d = d.slice(0, 9);
  if (!d) return "";
  if (d.length <= 1) return `+56 ${d}`;
  if (d.length <= 5) return `+56 ${d[0]} ${d.slice(1)}`;
  return `+56 ${d[0]} ${d.slice(1, 5)} ${d.slice(5)}`;
}
