import { useEffect, useRef } from "react";
import { Plus, X } from "lucide-react";

/* ── Costo 2 a pedido (2026-12-29) ───────────────────────────────────────────
   Pedido de Ariel: el Costo 2 «no debe ir siempre habilitado para agregar;
   debemos sumar un botón que le permita agregar el costo 2».

   Cerrado muestra el botón «Agregar Costo 2»; abierto, el campo (que pone cada
   formulario, con su propio estilo) y «Quitar». Sin Costo 2, las listas 2 y 3
   usan el Costo 1 (lib/listas.js). `enlace`: en un producto del catálogo los
   costos se cambian en Actualización de precios, así que el botón lleva allá.
   `pista=""` la oculta (cuando el formulario ya lo explica al lado). */
const pistaBase = { fontSize: 11, color: "var(--text-muted, #64748b)", margin: "4px 0 0" };

export default function CampoCosto2({ abierto, onAgregar, onQuitar, etiqueta = "Costo 2", claseEtiqueta = "label", pista = "Para las listas de precios 2 y 3.", clase = "", disabled = false, enlace = "", style, children }) {
  const caja = useRef(null);
  const recienAbierto = useRef(false);
  // Al pinchar «Agregar Costo 2» se puede escribir de inmediato.
  useEffect(() => {
    if (abierto && recienAbierto.current) caja.current?.querySelector("input")?.focus();
    recienAbierto.current = false;
  }, [abierto]);

  const boton = { width: "100%", minHeight: 38, justifyContent: "center", borderStyle: "dashed", boxShadow: "none" };
  return (
    <div ref={caja} className={`campo-costo2 ${clase}`} style={{ minWidth: 0, ...style }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
        <label className={claseEtiqueta}>{etiqueta}{!abierto && <span style={{ fontWeight: 400, opacity: 0.75 }}> (opcional)</span>}</label>
        {abierto && onQuitar && (
          <button type="button" className="quitar-costo2" onClick={onQuitar} disabled={disabled} title="Las listas 2 y 3 vuelven a usar el Costo 1" style={{ display: "inline-flex", alignItems: "center", gap: 3, background: "none", border: 0, padding: 0, fontSize: 11.5, lineHeight: 1, fontWeight: 600, color: "var(--text-muted, #64748b)", cursor: "pointer" }}>
            <X size={12} /> Quitar
          </button>
        )}
      </div>
      {abierto ? children : enlace ? (
        <a className="btn btn-secondary agregar-costo2" href={enlace} target="_blank" rel="noopener noreferrer" style={{ ...boton, textDecoration: "none" }} title="Se agrega en Actualización de precios (se abre en otra pestaña)">
          <Plus size={14} /> Agregar Costo 2
        </a>
      ) : (
        <button type="button" className="btn btn-secondary agregar-costo2" onClick={() => { recienAbierto.current = true; onAgregar?.(); }} disabled={disabled} style={boton}>
          <Plus size={14} /> Agregar Costo 2
        </button>
      )}
      {pista && <p style={{ ...pistaBase, ...(clase ? { marginTop: 0 } : {}) }}>{abierto ? pista : "Sin él, las listas 2 y 3 usan el Costo 1."}</p>}
    </div>
  );
}
