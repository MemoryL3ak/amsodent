import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { adornosQuietos, claveDia, leerPrefsNavidad, suscribirPrefsNavidad, temporadaNavidad } from "../lib/navidad";

/** Estado de los adornos navideños: temporada del día + preferencias de este navegador. */
export default function useNavidad() {
  const prefs = useSyncExternalStore(suscribirPrefsNavidad, leerPrefsNavidad);
  // La temporada se revisa cada tanto: una pestaña abierta varios días cambia
  // de mensaje a medianoche sin recargar.
  const [dia, setDia] = useState(() => claveDia());
  useEffect(() => {
    const reloj = setInterval(() => setDia(claveDia()), 5 * 60 * 1000);
    return () => clearInterval(reloj);
  }, []);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const temporada = useMemo(() => temporadaNavidad(), [dia]);
  const activo = Boolean(temporada) && prefs.activo;
  // «Menos movimiento»: los adornos quedan quietos y sin nieve, salvo que la
  // persona pida animarlos igual desde el panel. Va en <html> porque también
  // hay adornos fuera del contenedor de la plataforma (login, panel flotante).
  const quieto = adornosQuietos(prefs);
  useEffect(() => {
    // Sin limpieza: varias piezas usan este hook a la vez y todas escriben lo mismo.
    if (activo) document.documentElement.dataset.nvdQuieto = quieto ? "1" : "0";
  }, [activo, quieto]);
  return {
    temporada,
    prefs,
    activo,
    quieto,
    aTope: prefs.nivel === "full",
    conDetalles: activo && prefs.detalles,
    conLuces: activo && prefs.luces !== "no",
    conNieve: activo && prefs.nieve !== "no",
  };
}

/** Clase y atributos para el contenedor de la pantalla (menú + contenido).
    `portal`: el portal del cliente lleva su propia clase (las reglas de
    `.nvd-on` son del menú y las pantallas de la plataforma) y va siempre en la
    intensidad normal. */
export function atributosNavidad(navidad, { portal = false } = {}) {
  if (!navidad.activo) return { clase: "", datos: {} };
  return {
    clase: portal ? "nvd-portal" : "nvd-on",
    datos: {
      "data-nvd-detalles": navidad.conDetalles ? "1" : "0",
      "data-nvd-luces": navidad.conLuces ? "1" : "0",
      "data-nvd-nivel": navidad.aTope && !portal ? "full" : "festivo",
    },
  };
}
