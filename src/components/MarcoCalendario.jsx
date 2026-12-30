import { useMemo } from "react";
import { Outlet } from "react-router-dom";
import { LogOut } from "lucide-react";
import { supabase } from "../lib/supabase";
import { marcarSalidaVoluntaria } from "../lib/bloqueoSesion";
import { derechosCalendario } from "../lib/soloCalendario";
import SesionBloqueada from "./SesionBloqueada";
import SessionTracker from "./SessionTracker";

/* ── Marco de quien solo usa el calendario audiovisual (2026-12-30) ──────────
   Logo, su nombre y «Cerrar sesión»; debajo, el calendario. Sin menú, chat,
   avisos ni notas. Conserva el cierre por inactividad de la plataforma. Le pasa
   a la página lo que esta persona puede hacer (ver o también editar). */
export default function MarcoCalendario({ nombre, rol }) {
  const contexto = useMemo(() => ({ derechos: derechosCalendario(rol) }), [rol]);

  async function cerrarSesion() {
    marcarSalidaVoluntaria(); // a propósito: va al login, no al bloqueo de sesión
    await supabase.auth.signOut();
    window.location.href = "/login";
  }

  return (
    <div className="marco-cal">
      <SessionTracker />
      <SesionBloqueada />
      <header className="marco-cal-barra">
        <img src="/logo-amsodent.png" alt="Amsodent" />
        <span title={nombre}>{nombre}</span>
        <button type="button" className="btn btn-secondary btn-sm" onClick={cerrarSesion}><LogOut size={14} /> Cerrar sesión</button>
      </header>
      <main className="content"><Outlet context={contexto} /></main>
    </div>
  );
}
