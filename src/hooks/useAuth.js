// /src/hooks/useAuth.js
import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { api } from "../lib/api";
import { permisosFallback } from "../constants/modulos";
import { esCuentaNoRegistrada } from "../lib/ingresoEquipo";
import { activarBloqueoSesion, bloqueoSesionActual, completarBloqueoSesion, fueSalidaVoluntaria, marcarSalidaVoluntaria } from "../lib/bloqueoSesion";

/* (2026-10-16) Francisco (rol ventas con perfil «Vendedor con campañas,
   trazabilidad e inventario») a veces no podía entrar a Trazabilidad. Cada
   componente que usa este hook (menú, ruta protegida, página, chat,
   recordatorios…) pedía /auth/profile por su cuenta — y otra vez con cada
   evento de sesión —, y si UNA de esas llamadas fallaba (límite de pedidos por
   IP de la oficina, red, timeout) ese componente caía en silencio a los
   permisos del ROL, que para ventas no traen Trazabilidad: la ruta lo mandaba
   a «denegado». Solo les pasaba a quienes tienen perfil de permisos.
   Ahora: una sola carga compartida (60 s), dos reintentos y, si aun así
   falla, los últimos permisos buenos de ese usuario (guardados en este
   navegador); el rol solo se usa si nunca hubo una carga buena. */

const VIGENCIA_MS = 60 * 1000;
let compartida = null; // { userId, ts, promesa }
/* (2026-11-26) Última sesión buena de este navegador ({ user, perfil, permisos }).
   Sirve al bloqueo de sesión (lib/bloqueoSesion.js): cuando la sesión se cierra
   sin que nadie apriete «Cerrar sesión», la pantalla no se desmonta; se conserva
   este usuario y encima va la ventana que pide la clave. */
let ultimaBuena = null;
// Páginas públicas (sin el menú de la plataforma): ahí no hay nada que bloquear.
const RUTAS_SIN_BLOQUEO = /^\/(login|reset-password|sorteo|evento|evento-vina|evento-brasil|comunidad|portal|despachos|portal-cliente|portal-chofer)(\/|$)/;
const claveCache = (uid) => `amsodent.perfil.${uid}`;

function guardarCache(uid, perfil) {
  try { localStorage.setItem(claveCache(uid), JSON.stringify(perfil)); } catch { /* sin almacenamiento: no pasa nada */ }
}
function leerCache(uid) {
  try {
    const p = JSON.parse(localStorage.getItem(claveCache(uid)) || "null");
    return p && Array.isArray(p.permisos) ? p : null;
  } catch {
    return null;
  }
}
function borrarCache(uid) {
  try {
    if (uid) localStorage.removeItem(claveCache(uid));
    else for (const k of Object.keys(localStorage)) if (k.startsWith("amsodent.perfil.")) localStorage.removeItem(k);
  } catch { /* */ }
}

/* (2026-12-30) Rol del usuario guardado en este navegador, sin esperar al
   servidor. Si hay más de uno guardado no se adivina: null. Sirve para elegir el
   marco de la plataforma (MarcoPlataforma); los permisos siempre los da el servidor. */
export function rolGuardado() {
  try {
    const claves = Object.keys(localStorage).filter((k) => k.startsWith("amsodent.perfil."));
    return claves.length === 1 ? JSON.parse(localStorage.getItem(claves[0]))?.rol || null : null;
  } catch {
    return null;
  }
}

/* (2026-11-12) Solo el equipo interno. Si el servidor dice que la cuenta no
   tiene usuario (una cuenta de Google que no es del equipo, o un usuario que
   administración eliminó), se cierra la sesión y se vuelve al login con el
   aviso. El login ya lo revisa al volver de Google; esto cubre cualquier otra
   entrada (sesión guardada, enlace directo). */
let expulsando = false;
async function expulsarCuentaNoRegistrada() {
  if (expulsando) return;
  expulsando = true;
  ultimaBuena = null;
  compartida = null;
  borrarCache();
  try { await supabase.auth.signOut(); } catch { /* ya sin sesión */ }
  // En el login la propia página muestra el motivo: no se recarga.
  if (window.location.pathname === "/login") { expulsando = false; return; }
  window.location.replace("/login?aviso=cuenta_no_registrada");
}

function cargarPerfil(uid) {
  if (compartida && compartida.userId === uid && Date.now() - compartida.ts < VIGENCIA_MS) return compartida.promesa;
  const promesa = (async () => {
    for (let intento = 0; intento < 3; intento++) {
      try {
        const p = await api.get("/auth/profile");
        if (p && Array.isArray(p.permisos)) {
          guardarCache(uid, p);
          return p;
        }
      } catch (e) {
        if (esCuentaNoRegistrada(e)) { expulsarCuentaNoRegistrada(); break; }
        if (e?.status === 401 || e?.status === 403) break; // sesión inválida: reintentar no sirve
      }
      if (intento < 2) await new Promise((r) => setTimeout(r, 500 * (intento + 1)));
    }
    return null;
  })();
  compartida = { userId: uid, ts: Date.now(), promesa };
  // Una carga fallida no se comparte: la próxima vez se intenta de nuevo.
  promesa.then((p) => { if (!p && compartida?.promesa === promesa) compartida = null; });
  return promesa;
}

export default function useAuth() {
  const [user, setUser] = useState(null);
  const [perfil, setPerfil] = useState(null);
  const [permisos, setPermisos] = useState(null); // null = aún cargando
  const [cargando, setCargando] = useState(true);

  useEffect(() => {
    let vivo = true;
    async function cargar(evento) {
      const { data: sessionData } = await supabase.auth.getSession();
      const session = sessionData?.session;

      if (!session) {
        // La sesión se cerró sola (inactividad, otra pestaña, token vencido) con
        // la plataforma abierta: se bloquea la pantalla en vez de desmontarla.
        if (evento === "SIGNED_OUT" && !bloqueoSesionActual() && ultimaBuena && !fueSalidaVoluntaria() && !expulsando && !RUTAS_SIN_BLOQUEO.test(window.location.pathname)) {
          activarBloqueoSesion({ userId: ultimaBuena.user?.id, email: ultimaBuena.user?.email, motivo: "sesion" });
        }
        if (bloqueoSesionActual() && ultimaBuena) {
          completarBloqueoSesion({ userId: ultimaBuena.user?.id, email: ultimaBuena.user?.email });
          compartida = null;
          if (!vivo) return;
          // Un componente que se monta durante el bloqueo toma el mismo usuario.
          setUser(ultimaBuena.user);
          setPerfil(ultimaBuena.perfil);
          setPermisos(ultimaBuena.permisos);
          setCargando(false);
          return;
        }
        if (evento === "SIGNED_OUT") { compartida = null; borrarCache(); }
        ultimaBuena = null;
        if (!vivo) return;
        setUser(null);
        setPerfil(null);
        setPermisos(null);
        setCargando(false);
        return;
      }

      const uid = session.user.id;
      if (vivo) setUser(session.user);

      // Perfil + permisos efectivos. El backend (/auth/profile) calcula los
      // permisos (perfil asignado o, en su defecto, por rol).
      let perfilDB = await cargarPerfil(uid);
      if (expulsando) return; // cuenta sin usuario: va de vuelta al login
      if (!perfilDB) perfilDB = leerCache(uid);
      if (!perfilDB) {
        const { data } = await supabase.from("profiles").select("*").eq("id", uid).single();
        perfilDB = data;
      }
      const permisosCalculados = Array.isArray(perfilDB?.permisos) ? perfilDB.permisos : permisosFallback(perfilDB?.rol);
      ultimaBuena = { user: session.user, perfil: perfilDB, permisos: permisosCalculados };
      if (!vivo) return;
      setPerfil(perfilDB);
      setPermisos(permisosCalculados);
      setCargando(false);
    }

    cargar();

    // Cambios de sesión. INITIAL_SESSION ya lo cubre la carga de arriba y
    // TOKEN_REFRESHED no cambia permisos: no se vuelve a pedir el perfil.
    const { data: listener } = supabase.auth.onAuthStateChange((evento) => {
      if (evento === "INITIAL_SESSION" || evento === "TOKEN_REFRESHED") return;
      cargar(evento);
    });

    return () => {
      vivo = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  async function logout() {
    marcarSalidaVoluntaria();
    ultimaBuena = null;
    borrarCache(user?.id);
    compartida = null;
    await supabase.auth.signOut();
    setUser(null);
    setPerfil(null);
    setPermisos(null);
  }

  const puede = (modulo) => (Array.isArray(permisos) ? permisos.includes(modulo) : false);

  return {
    user,
    perfil,
    rol: perfil?.rol || "Usuario",
    permisos: permisos || [],
    puede,
    cargando,
    logout,
  };
}
