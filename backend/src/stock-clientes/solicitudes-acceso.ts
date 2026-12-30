/* ── Solicitudes de acceso al portal del cliente (2026-12-22) ───────────────
   Pedido de Ariel: «En portal de cliente agregar un link para solicitar
   acceso. Esto debe redirigir a un formulario donde se ingresa información del
   cliente relevante para considerar su acceso».

   Aquí está lo que se puede probar sin base de datos: qué trae el formulario,
   cómo se valida y con qué palabras se avisa. Los mismos textos de las listas
   están en src/lib/solicitudAccesoPortal.js. */

export const TIPOS_ESTABLECIMIENTO: Record<string, string> = {
  clinica: 'Clínica dental',
  consulta: 'Consulta particular',
  salud_publica: 'Servicio público de salud',
  universidad: 'Universidad o instituto',
  laboratorio: 'Laboratorio dental',
  distribuidor: 'Distribuidor',
  otro: 'Otro',
};
export const COMPRAS_MENSUALES: Record<string, string> = {
  menos_500: 'Menos de $500.000',
  de_500_a_2000: 'Entre $500.000 y $2.000.000',
  de_2000_a_5000: 'Entre $2.000.000 y $5.000.000',
  mas_5000: 'Más de $5.000.000',
  no_indica: 'Prefiere no decirlo',
};
export const INTERESES: Record<string, string> = {
  stock: 'Controlar su stock',
  cotizaciones: 'Pedir cotizaciones y comprar',
  facturas: 'Revisar sus facturas',
  ofertas: 'Ver ofertas y catálogo',
  postventa: 'Hacer solicitudes de postventa',
};
export const ESTADOS_SOLICITUD = ['pendiente', 'aprobada', 'rechazada'] as const;
export type EstadoSolicitud = (typeof ESTADOS_SOLICITUD)[number];

/* (2026-12-29) Pedido de Ariel: botón «Solicitar demo gratis» en el ingreso del
   portal. Es el mismo formulario, más corto, y llega a la misma bandeja: la
   columna «clase» dice qué se pidió. */
export type ClaseSolicitud = 'acceso' | 'demo';
export const claseDe = (v: any): ClaseSolicitud => (v === 'demo' ? 'demo' : 'acceso');

export const TIPOS_AVISO_SOLICITUD: Record<ClaseSolicitud, string> = { acceso: 'portal_solicitud_acceso', demo: 'portal_solicitud_demo' };
export const LINK_AVISO_SOLICITUD = '/portal-accesos?tab=solicitudes';
export const MIGRACION_SOLICITUDES = 'Falta aplicar la migración 20261222_portal_solicitudes_acceso.sql en Supabase.';
export const MIGRACION_DEMO = 'Falta aplicar la migración 20261229_portal_solicitudes_demo.sql en Supabase.';

/* (2026-12-29) Pedido de Ariel: cada solicitud de demo se reenvía por correo a
   estas dos personas. DEMO_PORTAL_CORREOS (separados por coma) las reemplaza;
   vacía, no se envía ningún correo. */
const CORREOS_DEMO = 'jer.consorcio@gmail.com,lriquelme@amsodentmedical.cl';
export const correosDemo = (valor: string | undefined = process.env.DEMO_PORTAL_CORREOS): string[] => [
  ...new Set((valor ?? CORREOS_DEMO).split(/[,;\s]+/).map((e) => e.trim().toLowerCase()).filter((e) => RE_EMAIL.test(e))),
];

/** Envíos que se aceptan desde una misma conexión en 24 horas. */
export const MAX_POR_IP_DIA = 10;

const RE_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export const limpiarRut = (v: any) => String(v ?? '').toLowerCase().replace(/[^0-9k]/g, '');

export function rutValido(rut: string): boolean {
  if (!/^\d{6,8}[0-9k]$/.test(rut)) return false;
  let suma = 0;
  let multiplo = 2;
  for (let i = rut.length - 2; i >= 0; i--) {
    suma += Number(rut[i]) * multiplo;
    multiplo = multiplo === 7 ? 2 : multiplo + 1;
  }
  const resto = 11 - (suma % 11);
  return rut.slice(-1) === (resto === 11 ? '0' : resto === 10 ? 'k' : String(resto));
}

/* Texto de una línea: sin saltos ni caracteres de control, con tope de largo. */
const linea = (v: any, max: number) => String(v ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
/* Texto con párrafos: conserva los saltos de línea. */
const parrafos = (v: any, max: number) => String(v ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, max);

export interface SolicitudAcceso {
  rut: string;
  razon_social: string;
  giro: string | null;
  tipo: string;
  region: string | null;
  comuna: string | null;
  direccion: string | null;
  sucursales: number | null;
  ya_compra: boolean | null;
  compra_mensual: string | null;
  contacto_nombre: string;
  contacto_cargo: string | null;
  contacto_email: string;
  contacto_telefono: string;
  intereses: string[];
  mensaje: string | null;
  autoriza_datos: true;
}

/** ¿La llenó un robot? El campo «sitio_web» no se ve en la página: una persona nunca lo escribe. */
export const esRobot = (body: any) => String(body?.sitio_web ?? '').trim() !== '';

/** Lo que llegó del formulario, ya limpio. Lanza con el motivo (en palabras del cliente) si falta algo. */
export function leerSolicitud(body: any): SolicitudAcceso {
  const rut = limpiarRut(body?.rut);
  if (!rutValido(rut)) throw new Error('Revise el RUT: no es válido.');
  const razon_social = linea(body?.razon_social, 160);
  if (razon_social.length < 3) throw new Error('Indique la razón social o el nombre de su empresa.');
  const tipo = String(body?.tipo ?? '');
  if (!Object.hasOwn(TIPOS_ESTABLECIMIENTO, tipo)) throw new Error('Indique qué tipo de establecimiento es.');
  const region = linea(body?.region, 80);
  const comuna = linea(body?.comuna, 80);
  if (!region || !comuna) throw new Error('Indique la región y la comuna.');
  const contacto_nombre = linea(body?.contacto_nombre, 120);
  if (contacto_nombre.length < 3) throw new Error('Indique el nombre de la persona de contacto.');
  const contacto_email = linea(body?.contacto_email, 160).toLowerCase();
  if (!RE_EMAIL.test(contacto_email)) throw new Error('Revise el correo: no es válido.');
  const contacto_telefono = linea(body?.contacto_telefono, 30);
  if ((contacto_telefono.match(/\d/g) || []).length < 8) throw new Error('Indique un teléfono válido (mínimo 8 dígitos).');
  if (body?.autoriza_datos !== true) throw new Error('Debe autorizar el uso de estos datos para revisar su solicitud.');

  const sucursales = Math.trunc(Number(body?.sucursales));
  const compra = String(body?.compra_mensual ?? '');
  const intereses = Array.isArray(body?.intereses) ? body.intereses.map(String) : [];
  return {
    rut,
    razon_social,
    giro: linea(body?.giro, 160) || null,
    tipo,
    region,
    comuna,
    direccion: linea(body?.direccion, 200) || null,
    sucursales: Number.isFinite(sucursales) && sucursales > 0 ? Math.min(sucursales, 999) : null,
    ya_compra: typeof body?.ya_compra === 'boolean' ? body.ya_compra : null,
    compra_mensual: Object.hasOwn(COMPRAS_MENSUALES, compra) ? compra : null,
    contacto_nombre,
    contacto_cargo: linea(body?.contacto_cargo, 100) || null,
    contacto_email,
    contacto_telefono,
    intereses: Object.keys(INTERESES).filter((k) => intereses.includes(k)),
    mensaje: parrafos(body?.mensaje, 1500) || null,
    autoriza_datos: true,
  };
}

export const rutVisual = (rut: string) => `${rut.slice(0, -1).replace(/\B(?=(\d{3})+(?!\d))/g, '.')}-${rut.slice(-1).toUpperCase()}`;

/** ¿La persona reenvió el formulario con algún dato distinto? (Dos clics seguidos no son un cambio.) */
export function cambioSolicitud(previa: any, s: SolicitudAcceso): boolean {
  return Object.entries(s).some(([campo, valor]) => JSON.stringify(valor ?? null) !== JSON.stringify(previa?.[campo] ?? null));
}

/** Texto del aviso de la campana. */
export function mensajeSolicitud(s: Pick<SolicitudAcceso, 'razon_social' | 'tipo' | 'comuna'>, esCliente: boolean, clase: ClaseSolicitud = 'acceso'): string {
  const detalle = [TIPOS_ESTABLECIMIENTO[s.tipo], s.comuna].filter(Boolean).join(', ');
  return `${s.razon_social}${detalle ? ` (${detalle})` : ''} ${clase === 'demo' ? 'pide una demo del' : 'pide acceso al'} portal del cliente${esCliente ? '' : '. Su RUT todavía no está en Clientes'}.`;
}

/* Lo que conviene mirar antes de habilitar: cualquiera puede llenar el
   formulario con el RUT de otra empresa, así que se compara el correo de quien
   pide con el que tiene registrado el cliente. */
export function correoNoCoincide(correoSolicitud: any, correoCliente: any): boolean {
  const pide = String(correoSolicitud ?? '').trim().toLowerCase();
  const registrados = String(correoCliente ?? '').toLowerCase().split(/[,;\s]+/).filter(Boolean);
  if (!registrados.length) return false;
  if (registrados.includes(pide)) return false;
  const dominio = pide.split('@')[1] || '';
  const generico = /^(gmail|hotmail|outlook|yahoo|live|icloud|msn)\./.test(dominio);
  return generico || !registrados.some((r) => r.split('@')[1] === dominio);
}
