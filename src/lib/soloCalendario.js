// soloCalendario.js
/* ── Usuarios «Solo calendario» (2026-12-30) ─────────────────────
   Pedido de Ariel: personas que entran solo por el calendario Audiovisual/RRSS,
   sin un usuario completo: al iniciar sesión llegan directo al calendario y no
   ven nada más. Son usuarios con uno de estos dos roles. Lo que pueden pedirle
   al servidor lo decide backend/src/auth/solo-calendario.ts; esto es su espejo
   para la pantalla. */
export const ROL_CALENDARIO_VER = "calendario_ver";
export const ROL_CALENDARIO_EDITAR = "calendario_editar";
export const RUTA_CALENDARIO = "/audiovisual";

const normal = (rol) => String(rol || "").trim().toLowerCase();

export const esSoloCalendario = (rol) => [ROL_CALENDARIO_VER, ROL_CALENDARIO_EDITAR].includes(normal(rol));

/* ¿Puede agregar, editar y eliminar en el calendario? Todos los que llegan a él,
   menos quien tiene el rol de solo ver. */
export const editaCalendario = (rol) => normal(rol) !== ROL_CALENDARIO_VER;
