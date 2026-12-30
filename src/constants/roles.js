// Roles que se eligen al crear o editar un usuario (Usuarios).
import { ROL_CALENDARIO_EDITAR, ROL_CALENDARIO_VER } from "../lib/soloCalendario";

export const ROLES = [
  { value: "admin",                label: "Administrador" },
  { value: "jefe_ventas",          label: "Jefe de Ventas" },
  { value: "jefe_ventas_especial", label: "Jefe de Ventas Especial" },
  { value: "ventas",               label: "Ventas" },
  { value: "ventas_especial",      label: "Ventas Especial" },
  { value: "contabilidad",         label: "Contabilidad" },
  // (2026-12-30) Entran directo al calendario audiovisual y no ven nada más.
  { value: ROL_CALENDARIO_VER,     label: "Solo calendario: ver", detalle: "Audiovisual/RRSS: abre los días y descarga archivos." },
  { value: ROL_CALENDARIO_EDITAR,  label: "Solo calendario: ver y editar", detalle: "Audiovisual/RRSS: además agrega y edita. No elimina." },
];
