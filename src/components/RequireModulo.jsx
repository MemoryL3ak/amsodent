// /src/components/RequireModulo.jsx
// Protege una ruta según los permisos efectivos del usuario (perfil o rol).
import useAuth from "../hooks/useAuth";
import { Navigate } from "react-router-dom";

// (2026-12-08) `permitir(puede, rol)`: acceso adicional calculado (p. ej. por rol).
export default function RequireModulo({ modulo, permitir, children }) {
  const { cargando, puede, rol, user } = useAuth();

  if (cargando) return <div>Cargando...</div>;
  // (2026-12-30) Sin sesión (al cerrarla) se va al login; antes pasaba un instante por «acceso denegado».
  if (!user) return <Navigate to="/login" replace />;

  // `modulo` puede ser un string o un arreglo (acceso si tiene cualquiera).
  const mods = Array.isArray(modulo) ? modulo : [modulo];
  if (!mods.some((m) => puede(m)) && !(permitir && permitir(puede, rol))) {
    return <Navigate to="/denegado" replace />;
  }

  return children;
}
