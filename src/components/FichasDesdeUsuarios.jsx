import { useEffect, useMemo, useState } from "react";
import { X, UserPlus, Link2, CheckCircle2, AlertTriangle } from "lucide-react";
import { api } from "../lib/api";

/* ============================================================================
   Fichas de RR.HH. desde los usuarios del sistema
   ----------------------------------------------------------------------------
   RR.HH. (Evaluación 360°, liquidaciones, asistencia) lista FICHAS, no
   usuarios: quien tiene cuenta pero no ficha no aparece. Esta ventana abre con
   la simulación —qué ficha se crearía o enlazaría por cada usuario— y nada se
   guarda hasta pulsar el botón. Se usa desde Trabajadores y desde la matriz de
   la Evaluación 360°.
============================================================================ */

const ACCION = {
  crear: { texto: "Crear ficha", icono: UserPlus, color: "#0f766e", fondo: "#ccfbf1" },
  enlazar: { texto: "Poner correo a ficha existente", icono: Link2, color: "#1d4ed8", fondo: "#dbeafe" },
  ya_tiene: { texto: "Ya tiene ficha", icono: CheckCircle2, color: "#64748b", fondo: "#f1f5f9" },
};

export default function FichasDesdeUsuarios({ onClose, onListo, avisar }) {
  const [plan, setPlan] = useState(null);
  const [error, setError] = useState("");
  const [marcados, setMarcados] = useState(() => new Set());
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    let vivo = true;
    api.post("/rrhh/empleados/desde-usuarios", {})
      .then((r) => {
        if (!vivo) return;
        const filas = Array.isArray(r?.plan) ? r.plan : [];
        setPlan(filas);
        // Todo lo pendiente parte marcado, salvo las cuentas bloqueadas.
        setMarcados(new Set(filas.filter((f) => f.accion !== "ya_tiene" && !f.bloqueado).map((f) => f.email)));
      })
      .catch((e) => { if (vivo) setError(e?.message || "No se pudo simular."); });
    return () => { vivo = false; };
  }, []);

  const pendientes = useMemo(() => (plan || []).filter((f) => f.accion !== "ya_tiene"), [plan]);
  const yaTienen = (plan || []).length - pendientes.length;
  const elegidos = pendientes.filter((f) => marcados.has(f.email));
  const todosMarcados = pendientes.length > 0 && elegidos.length === pendientes.length;

  function alternar(email) {
    setMarcados((prev) => {
      const s = new Set(prev);
      if (s.has(email)) s.delete(email); else s.add(email);
      return s;
    });
  }

  async function aplicar() {
    if (elegidos.length === 0) return;
    setGuardando(true);
    try {
      const r = await api.post("/rrhh/empleados/desde-usuarios", { aplicar: true, emails: elegidos.map((f) => f.email) });
      const partes = [];
      if (r.creadas) partes.push(`${r.creadas} ficha${r.creadas === 1 ? "" : "s"} creada${r.creadas === 1 ? "" : "s"}`);
      if (r.enlazadas) partes.push(`${r.enlazadas} enlazada${r.enlazadas === 1 ? "" : "s"}`);
      const fallas = Array.isArray(r.errores) ? r.errores : [];
      avisar?.(fallas.length
        ? { type: "error", message: `${partes.join(" · ") || "Sin cambios"}. ${fallas.length} con error: ${fallas[0]}` }
        : { type: "success", message: `${partes.join(" · ") || "Sin cambios"}. Completa cargo, área y jefatura en cada ficha.` });
      await onListo?.();
      onClose?.();
    } catch (e) {
      avisar?.({ type: "error", message: e?.message || "No se pudieron crear las fichas." });
    } finally {
      setGuardando(false);
    }
  }

  return (
    <div onClick={guardando ? undefined : onClose}
      style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,.45)", zIndex: 9000, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div onClick={(e) => e.stopPropagation()}
        style={{ background: "var(--surface)", borderRadius: 14, width: "min(760px, 100%)", maxHeight: "92vh", display: "flex", flexDirection: "column", boxShadow: "0 24px 64px -12px rgba(15,23,42,.4)" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, padding: "14px 18px", borderBottom: "1px solid var(--border)" }}>
          <div style={{ fontWeight: 700, fontSize: 15 }}>Crear fichas desde los usuarios del sistema</div>
          <button className="btn btn-ghost" onClick={onClose} disabled={guardando} style={{ padding: 6, lineHeight: 0 }}><X size={17} /></button>
        </div>

        <div style={{ padding: 18, overflowY: "auto", flex: 1, display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ fontSize: 12.5, lineHeight: 1.55, color: "var(--text-muted)" }}>
            Recursos Humanos trabaja con <b>fichas de trabajadores</b>, no con las cuentas de usuario: quien no tiene ficha no
            aparece en la Evaluación 360° ni en el resto del módulo. Esto es una <b>simulación</b>: nada se guarda hasta que
            pulses el botón. Las fichas nacen activas, con nombre, correo y cargo; el resto se completa después.
          </div>

          {error && (
            <div style={{ display: "flex", gap: 8, alignItems: "flex-start", border: "1px solid #fecaca", background: "#fef2f2", color: "#b91c1c", borderRadius: 10, padding: "10px 12px", fontSize: 12.5 }}>
              <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 1 }} /> {error}
            </div>
          )}

          {!plan && !error && <div style={{ padding: "26px 0", textAlign: "center", color: "var(--text-muted)", fontSize: 12.5 }}>Simulando…</div>}

          {plan && pendientes.length === 0 && (
            <div style={{ padding: "22px 0", textAlign: "center", color: "var(--text-muted)", fontSize: 13 }}>
              Los {plan.length} usuarios del sistema ya tienen su ficha. No hay nada que crear.
            </div>
          )}

          {plan && pendientes.length > 0 && (
            <>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", justifyContent: "space-between" }}>
                <label style={{ display: "inline-flex", alignItems: "center", gap: 7, fontSize: 12.5, fontWeight: 700, cursor: "pointer" }}>
                  <input type="checkbox" checked={todosMarcados}
                    onChange={() => setMarcados(todosMarcados ? new Set() : new Set(pendientes.map((f) => f.email)))} />
                  Marcar todos
                </label>
                <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
                  {elegidos.length} de {pendientes.length} sin ficha{yaTienen > 0 ? ` · ${yaTienen} ya la tiene${yaTienen === 1 ? "" : "n"}` : ""}
                </div>
              </div>

              <div style={{ border: "1px solid var(--border)", borderRadius: 10, overflow: "hidden" }}>
                {pendientes.map((f, i) => {
                  const a = ACCION[f.accion] || ACCION.crear;
                  const Icono = a.icono;
                  return (
                    <label key={f.email}
                      style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", padding: "9px 12px", cursor: "pointer", borderTop: i ? "1px solid var(--border)" : "none", background: marcados.has(f.email) ? "transparent" : "var(--surface-2, #f8fafc)" }}>
                      <input type="checkbox" checked={marcados.has(f.email)} onChange={() => alternar(f.email)} />
                      <div style={{ flex: "1 1 220px", minWidth: 0 }}>
                        <div style={{ fontSize: 13, fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {`${f.nombre} ${f.apellidos || ""}`.trim()}
                          {f.bloqueado && <span style={{ marginLeft: 7, fontSize: 10.5, fontWeight: 700, padding: "1px 7px", borderRadius: 999, background: "#fee2e2", color: "#b91c1c" }}>cuenta bloqueada</span>}
                        </div>
                        <div style={{ fontSize: 11.5, color: "var(--text-muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {[f.email, f.cargo || f.rol].filter(Boolean).join(" · ")}
                        </div>
                      </div>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 11, fontWeight: 700, padding: "3px 9px", borderRadius: 999, background: a.fondo, color: a.color }}>
                        <Icono size={12} /> {f.accion === "enlazar" ? `Poner correo a «${f.ficha_nombre}»` : a.texto}
                      </span>
                    </label>
                  );
                })}
              </div>
            </>
          )}
        </div>

        <div style={{ padding: "12px 18px", borderTop: "1px solid var(--border)", display: "flex", gap: 8, justifyContent: "flex-end", flexWrap: "wrap" }}>
          <button className="btn btn-secondary" onClick={onClose} disabled={guardando}>Cancelar</button>
          <button className="btn btn-primary" onClick={aplicar} disabled={guardando || elegidos.length === 0}
            style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
            <UserPlus size={15} /> {guardando ? "Creando…" : `Crear ${elegidos.length} ficha${elegidos.length === 1 ? "" : "s"}`}
          </button>
        </div>
      </div>
    </div>
  );
}
