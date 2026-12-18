import { useMemo, useState } from "react";
import { AlertTriangle, Search } from "lucide-react";
import { detalleQuiebre } from "../../lib/quiebresStock";
import { soloNumero } from "./postventaComun";

/* ── Productos con quiebre de stock para una solicitud de postventa (2026-12-18)
   Pedido de Ariel: «cuando se seleccione quiebre de stock, me abra el listado
   de los productos que en gestión de compra están con quiebre de stock para
   seleccionar (selección múltiple)».

   Lista a la vista (no un desplegable) con una casilla por producto; al
   marcarlo aparece la cantidad afectada, que es opcional. No guarda nada:
   `marcados` = { [id del quiebre]: cantidad en texto } y cada cambio se avisa
   con `onCambiar(marcados)`. `quiebres` = null mientras carga. `tope` = cuántos
   se pueden marcar (lo que acepta una solicitud). */

const norm = (t) => String(t ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export default function ProductosEnQuiebre({ quiebres, marcados, onCambiar, disabled = false, tope = 50 }) {
  const [q, setQ] = useState("");
  const lista = useMemo(() => (Array.isArray(quiebres) ? quiebres : []), [quiebres]);
  const visibles = useMemo(() => {
    const terminos = norm(q).split(/\s+/).filter(Boolean);
    if (!terminos.length) return lista;
    return lista.filter((p) => {
      const texto = norm(`${p.sku} ${p.producto} ${p.motivo}`);
      return terminos.every((t) => texto.includes(t));
    });
  }, [lista, q]);
  const nMarcados = lista.filter((p) => p.id in marcados).length;
  const lleno = nMarcados >= tope;
  const todosVisibles = visibles.length > 0 && visibles.every((p) => p.id in marcados);

  function marcar(id, activo) {
    const m = { ...marcados };
    if (activo) m[id] = "";
    else delete m[id];
    onCambiar?.(m);
  }
  function marcarVisibles() {
    const m = { ...marcados };
    if (todosVisibles) for (const p of visibles) delete m[p.id];
    else {
      let n = nMarcados;
      for (const p of visibles) {
        if (p.id in m) continue;
        if (n >= tope) break;
        m[p.id] = "";
        n += 1;
      }
    }
    onCambiar?.(m);
  }

  const caja = { border: "1px solid #fdba74", borderRadius: 10, background: "#fff7ed", padding: "10px 12px", display: "flex", flexDirection: "column", gap: 8, minWidth: 0 };
  const titulo = { display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12.5, fontWeight: 700, color: "#c2410c" };
  const botonTexto = { border: "none", background: "transparent", color: "#c2410c", fontWeight: 700, fontSize: 12, cursor: disabled ? "default" : "pointer", padding: 0, fontFamily: "inherit", textDecoration: "underline" };

  return (
    <div className="productos-en-quiebre" style={caja}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
        <span style={titulo}>
          <AlertTriangle size={14} /> Productos con quiebre de stock{quiebres ? ` (${lista.length})` : ""}
        </span>
        {lista.length > 0 && (
          <span style={{ display: "inline-flex", alignItems: "center", gap: 12, flexWrap: "wrap", fontSize: 12, color: "#9a3412" }}>
            <span className="quiebres-marcados">{nMarcados ? `${nMarcados} ${nMarcados === 1 ? "marcado" : "marcados"}` : "Marca los afectados"}</span>
            <button type="button" onClick={marcarVisibles} disabled={disabled} style={botonTexto}>{todosVisibles ? "Quitar todos" : "Marcar todos"}</button>
          </span>
        )}
      </div>

      {quiebres === null && <div style={{ fontSize: 12.5, color: "#9a3412" }}>Cargando los productos con quiebre de stock…</div>}
      {quiebres !== null && lista.length === 0 && (
        <div style={{ fontSize: 12.5, color: "#9a3412" }}>
          Hoy no hay productos con quiebre de stock declarado en Gestión de compras. Si igual corresponde, agrega el producto a mano en «Productos afectados».
        </div>
      )}

      {lista.length > 7 && (
        <div style={{ position: "relative" }}>
          <Search size={13} style={{ position: "absolute", left: 9, top: 9, color: "#9a3412" }} />
          <input className="input buscador-quiebres-postventa" value={q} onChange={(e) => setQ(e.target.value)} disabled={disabled} placeholder="Buscar por SKU, producto o motivo…" style={{ width: "100%", height: 32, paddingLeft: 28, boxSizing: "border-box" }} />
        </div>
      )}

      {lista.length > 0 && (
        <div className="lista-quiebres-postventa" style={{ border: "1px solid #fed7aa", borderRadius: 8, background: "var(--surface, #fff)", maxHeight: 210, overflowY: "auto" }}>
          {visibles.length === 0 && <div style={{ padding: 10, fontSize: 12.5, color: "var(--text-muted, #64748b)" }}>Ningún producto calza con «{q.trim()}».</div>}
          {visibles.map((p, i) => {
            const activo = p.id in marcados;
            const bloqueado = disabled || (!activo && lleno);
            return (
              <div key={p.id} style={{ display: "flex", alignItems: "center", gap: 9, padding: "6px 10px", borderTop: i ? "1px solid var(--border, #f1f5f9)" : "none", fontSize: 12.5, minWidth: 0 }}>
                <label style={{ display: "flex", alignItems: "center", gap: 9, flex: 1, minWidth: 0, cursor: bloqueado ? "default" : "pointer" }} title={!activo && lleno ? `Una solicitud admite hasta ${tope} productos` : undefined}>
                  <input type="checkbox" checked={activo} disabled={bloqueado} onChange={(e) => marcar(p.id, e.target.checked)} style={{ flexShrink: 0 }} />
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span style={{ display: "block", fontWeight: 600, overflowWrap: "anywhere" }}>{p.producto || p.sku}</span>
                    <span style={{ display: "block", fontSize: 11.5, color: "var(--text-muted, #64748b)", overflowWrap: "anywhere" }}>{[p.sku, detalleQuiebre(p)].filter(Boolean).join(" · ")}</span>
                  </span>
                </label>
                {activo && (
                  <input
                    className="input"
                    inputMode="decimal"
                    value={marcados[p.id] ?? ""}
                    disabled={disabled}
                    onChange={(e) => onCambiar?.({ ...marcados, [p.id]: soloNumero(e.target.value) })}
                    placeholder="Cant."
                    aria-label={`Cantidad afectada de ${p.producto || p.sku}`}
                    title="Cantidad afectada (opcional)"
                    style={{ height: 32, boxSizing: "border-box", width: 76, textAlign: "right", flexShrink: 0 }}
                  />
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
