import { useState } from "react";
import { Navigate, useLocation } from "react-router-dom";
import useAuth, { rolGuardado } from "../hooks/useAuth";
import { RUTA_CALENDARIO, esSoloCalendario } from "../lib/soloCalendario";
import MarcoCalendario from "./MarcoCalendario";
import SidebarLayout from "./SidebarLayout";

/* (2026-12-30) Con qué marco se entra a la plataforma: el de siempre, con su
   menú, o el de quien solo usa el calendario audiovisual (lib/soloCalendario.js),
   que no tiene menú y desde cualquier otra dirección vuelve al calendario.

   El rol se toma del que quedó guardado en este navegador, así no hay espera al
   abrir una página; solo recién iniciada la sesión se aguarda a saber quién
   entró. Al cerrar sesión se conserva el último, para no mostrar el otro marco
   mientras se va al login. */
export default function MarcoPlataforma() {
  const { cargando, perfil } = useAuth();
  const { pathname } = useLocation();
  const [rol, setRol] = useState(rolGuardado);
  if (perfil?.rol && perfil.rol !== rol) setRol(perfil.rol);

  if (!rol && cargando) return <div>Cargando...</div>;
  if (!esSoloCalendario(rol)) return <SidebarLayout />;
  if (pathname.replace(/\/+$/, "") !== RUTA_CALENDARIO) return <Navigate to={RUTA_CALENDARIO} replace />;
  return <MarcoCalendario nombre={perfil?.nombre || ""} rol={rol} />;
}
