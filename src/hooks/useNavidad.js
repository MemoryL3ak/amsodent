import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { claveDia, leerPrefsNavidad, suscribirPrefsNavidad, temporadaNavidad } from "../lib/navidad";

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
  return {
    temporada,
    prefs,
    activo,
    conDetalles: activo && prefs.detalles,
    conLuces: activo && prefs.luces !== "no",
    conNieve: activo && prefs.nieve !== "no",
  };
}

/** Clase y atributos para el contenedor de la pantalla (menú + contenido). */
export function atributosNavidad(navidad) {
  if (!navidad.activo) return { clase: "", datos: {} };
  return {
    clase: "nvd-on",
    datos: {
      "data-nvd-detalles": navidad.conDetalles ? "1" : "0",
      "data-nvd-luces": navidad.conLuces ? "1" : "0",
    },
  };
}
