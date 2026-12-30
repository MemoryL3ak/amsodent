import { useState } from "react";
import { Navigate, useLocation } from "react-router-dom";
import useAuth, { rolGuardado } from "../hooks/useAuth";
import { RUTA_CALENDARIO, esSoloCalendario } from "../lib/soloCalendario";
import MarcoCalendario from "./MarcoCalendario";
import SidebarLayout from "./SidebarLayout";

/* (2026-12-30) Con qué marco se entra a la plataforma: el de siempre, con su
   menú, o el de quien solo usa el calendario audiovisual (lib/soloCalendario.js),
   que no tiene menú y desde cualquier otra dirección vuelve al calendario.

   Mientras responde el servidor se usa el rol que ESTA persona dejó guardado en
   el navegador, así no hay espera al abrir una página. Recién iniciada la sesión
   no hay nada guardado: se aguarda a saber quién entró, en vez de mostrar un
   marco y cambiarlo al segundo. Al cerrar sesión se conserva el último, para no
   mostrar el otro marco mientras se va al login. */
export default function MarcoPlataforma() {
  const { cargando, perfil, user } = useAuth();
  const { pathname } = useLocation();
  const [rol, setRol] = useState(null);
  const actual = perfil?.rol || rolGuardado(user?.id);
  if (actual && actual !== rol) setRol(actual);

  if (!rol && cargando) return <div className="mt-10 text-center">Cargando...</div>;
  if (!esSoloCalendario(rol)) return <SidebarLayout />;
  if (pathname.replace(/\/+$/, "") !== RUTA_CALENDARIO) return <Navigate to={RUTA_CALENDARIO} replace />;
  return <MarcoCalendario nombre={perfil?.nombre || ""} rol={rol} />;
}
