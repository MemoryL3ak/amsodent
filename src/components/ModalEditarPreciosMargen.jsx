import { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, CheckCircle2, FlaskConical, Loader2, Save, Tags, X } from "lucide-react";
import { api } from "../lib/api";
import DropdownSelect from "./ui/DropdownSelect";
import { margenDePrecio } from "../lib/campanasMargen";
import { costoDeLista } from "../lib/listas";

/* ── Editar precios de los productos marcados (2026-12-03) ───────────────────
   Pedido de Ariel: «En el submódulo de productos y margen, permitir seleccionar
   varias filas y se despliegue un botón de editar precios. Esto desplegará un
   popup para editar los precios de la lista 1 y 2».

   Los precios se escriben en NETO (como los guarda la plataforma) y debajo de
   cada uno va el bruto y el margen que deja. Se guarda por el mismo camino que
   Productos → Actualización de precios (/precios-sheet/precios/…): el cambio
   queda en el historial, se actualiza en Bsale y se envía al Google Sheet.
   Como toda escritura hacia afuera va en dos pasos: «Simular» (no escribe) y
   «Guardar precios», que solo se habilita con una simulación vigente.
   (2026-12-22) El margen de la lista 1 sale con el Costo 1; el de la lista 2,
   con el Costo 2. */

const IVA = 1.19;
const POR_LLAMADA = 80; // tope del servidor por llamada
const LISTAS = ["lista1", "lista2"];
const NOMBRE = { lista1: "Lista 1", lista2: "Lista 2" };
const clp = (n) => `$${Math.round(Number(n) || 0).toLocaleString("es-CL")}`;
const pct = (n) => (n == null || !Number.isFinite(n) ? "—" : `${n.toLocaleString("es-CL", { maximumFractionDigits: 1, minimumFractionDigits: 1 })} %`);
const soloDigitos = (v) => String(v ?? "").replace(/\D/g, "").slice(0, 9);
const colorMargen = (m) => (m == null ? "var(--text-muted)" : m < 0 ? "#b91c1c" : m < 20 ? "#b45309" : "#15803d");

export default function ModalEditarPreciosMargen({ productos, onCerrar, onGuardado }) {
  // { [id]: { lista1: "1234", lista2: "" } } — vacío = no cambia.
  const [valores, setValores] = useState({});
  const [ajuste, setAjuste] = useState("");
  const [ajusteListas, setAjusteListas] = useState("ambas");
  const [ocupado, setOcupado] = useState(""); // "" | "simular" | "guardar"
  const [sim, setSim] = useState(null); // { clave, datos }
  const [error, setError] = useState("");

  const escribir = (id, lista, v) => setValores((prev) => ({ ...prev, [id]: { ...(prev[id] || {}), [lista]: soloDigitos(v) } }));

  // Lo que de verdad cambia: precio escrito, mayor que 0 y distinto del guardado.
  const cuerpo = useMemo(() => productos.flatMap((p) => {
    const cambio = { id: p.id };
    for (const l of LISTAS) {
      const escrito = valores[p.id]?.[l];
      if (escrito === undefined || escrito === "") continue;
      const n = Number(escrito);
      if (n > 0 && n !== Math.round(Number(p[l]) || 0)) cambio[l] = n;
    }
    return Object.keys(cambio).length > 1 ? [cambio] : [];
  }), [productos, valores]);
  const clave = JSON.stringify(cuerpo);
  const simVigente = !!sim && sim.clave === clave;
  const bajoCosto = cuerpo.reduce((n, c) => {
    const p = productos.find((x) => x.id === c.id);
    return n + (LISTAS.some((l) => c[l] != null && c[l] < costoDeLista(p, l)) ? 1 : 0);
  }, 0);

  const a = ajuste === "" ? NaN : Number(String(ajuste).replace(",", "."));
  const ajusteValido = Number.isFinite(a) && a !== 0 && a > -95 && a <= 500;
  function aplicarAjuste() {
    if (!ajusteValido) return;
    const listas = ajusteListas === "ambas" ? LISTAS : [ajusteListas];
    setValores((prev) => {
      const sig = { ...prev };
      for (const p of productos) {
        for (const l of listas) {
          const base = Number(p[l]) || 0;
          if (base > 0) sig[p.id] = { ...(sig[p.id] || {}), [l]: String(Math.max(1, Math.round(base * (1 + a / 100)))) };
        }
      }
      return sig;
    });
  }

  const tandas = () => {
    const out = [];
    for (let i = 0; i < cuerpo.length; i += POR_LLAMADA) out.push(cuerpo.slice(i, i + POR_LLAMADA));
    return out;
  };

  async function simular() {
    if (!cuerpo.length || ocupado) return;
    setOcupado("simular");
    setError("");
    try {
      const datos = { con_cambios: 0, sheet: null };
      for (const parte of tandas()) {
        const r = await api.post("/precios-sheet/precios/simular", { cambios: parte });
        datos.con_cambios += r?.con_cambios || 0;
        if (!datos.sheet || r?.sheet?.disponible === false) datos.sheet = r?.sheet || datos.sheet;
      }
      setSim({ clave, datos });
    } catch (e) {
      setSim(null);
      setError(e?.message || "No se pudo simular el cambio de precios.");
    } finally {
      setOcupado("");
    }
  }

  async function guardar() {
    if (!simVigente || !sim.datos.con_cambios || ocupado) return;
    setOcupado("guardar");
    setError("");
    const total = { guardados: 0, errores: [] };
    let fallo = "";
    try {
      for (const parte of tandas()) {
        const r = await api.post("/precios-sheet/precios/guardar", { cambios: parte });
        total.guardados += r?.guardados || 0;
        total.errores.push(...(r?.errores || []));
      }
    } catch (e) {
      fallo = e?.message || "No se pudieron guardar los precios.";
    }
    setOcupado("");
    if (fallo && !total.guardados) { setError(fallo); setSim(null); return; }
    onGuardado({ ...total, fallo });
  }

  const etiqueta = { fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".4px", color: "var(--text-muted)", display: "block", marginBottom: 4 };
  return createPortal(
    <div onMouseDown={(e) => { if (e.target === e.currentTarget && !ocupado) onCerrar(); }} style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,.55)", zIndex: 11000, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div className="modal-editar-precios-margen" role="dialog" aria-modal="true" aria-label="Editar precios de los productos seleccionados" style={{ width: 860, maxWidth: "100%", maxHeight: "94vh", display: "flex", flexDirection: "column", background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius-lg)", boxShadow: "var(--shadow-lg)" }}>
        <div style={{ padding: "12px 18px", borderBottom: "1px solid var(--border)", display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
          <div style={{ minWidth: 0 }}>
            <strong style={{ fontSize: 15, display: "inline-flex", alignItems: "center", gap: 8 }}><Tags size={17} style={{ color: "var(--primary)" }} /> Editar precios · {productos.length} producto{productos.length === 1 ? "" : "s"}</strong>
            <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 2, lineHeight: 1.45 }}>Precios en neto. Deja vacío lo que no cambia. Al guardar se actualizan también en Bsale y en el Google Sheet.</div>
          </div>
          <button type="button" onClick={onCerrar} disabled={!!ocupado} className="btn btn-ghost" style={{ padding: 6, flexShrink: 0 }} aria-label="Cerrar"><X size={18} /></button>
        </div>

        <div style={{ padding: "12px 18px", display: "flex", flexDirection: "column", gap: 12, overflowY: "auto", minHeight: 0 }}>
          {productos.length > 1 && (
            <div className="ajuste-precios-marcados" style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end", border: "1px solid var(--border)", borderRadius: 10, padding: "9px 12px", background: "var(--bg)" }}>
              <div style={{ flex: "0 1 130px", minWidth: 100 }}>
                <span style={etiqueta}>Ajustar todos %</span>
                <input className="input campo-ajuste-precios" inputMode="decimal" value={ajuste} onChange={(e) => setAjuste(e.target.value.replace(/[^\d.,-]/g, "").slice(0, 7))} placeholder="Ej: 5 o -3" disabled={!!ocupado} style={{ width: "100%", height: 34 }} title="Sube (positivo) o baja (negativo) el precio guardado de cada producto" />
              </div>
              <div style={{ flex: "0 1 170px", minWidth: 0 }}>
                <span style={etiqueta}>En</span>
                <DropdownSelect value={ajusteListas} onChange={setAjusteListas} disabled={!!ocupado} minWidth={170} style={{ width: "100%" }} options={[{ value: "ambas", label: "Lista 1 y Lista 2" }, { value: "lista1", label: "Solo Lista 1" }, { value: "lista2", label: "Solo Lista 2" }]} />
              </div>
              <button type="button" className="btn btn-secondary btn-sm btn-aplicar-ajuste" onClick={aplicarAjuste} disabled={!ajusteValido || !!ocupado} style={{ height: 34 }} title="Rellena los campos de abajo; nada se guarda todavía">Aplicar a los campos</button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setValores({})} disabled={!Object.keys(valores).length || !!ocupado} style={{ height: 34 }}>Vaciar</button>
              <span style={{ flex: "1 1 180px", minWidth: 0, fontSize: 12, color: "var(--text-muted)", lineHeight: 1.4 }}>Calcula sobre el precio guardado de cada producto. Después puedes corregir uno por uno.</span>
            </div>
          )}

          <div className="table-wrap" style={{ margin: 0 }}>
            <table className="data-table tabla-compacta tabla-texto tabla-editar-precios" style={{ width: "100%", minWidth: 640 }}>
              <thead>
                <tr>
                  <th>Producto</th>
                  <th style={{ textAlign: "right" }}>Costo</th>
                  {LISTAS.map((l) => <th key={l} style={{ textAlign: "right", width: 190 }}>{NOMBRE[l]} (neto)</th>)}
                </tr>
              </thead>
              <tbody>
                {productos.map((p) => {
                  const [uno, dos] = LISTAS.map((l) => costoDeLista(p, l));
                  return (
                    <tr key={p.id}>
                      <td style={{ minWidth: 180 }}>
                        <div style={{ fontWeight: 600, overflowWrap: "anywhere" }}>{p.nombre}</div>
                        <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>{p.sku}{p.marca ? ` · ${p.marca}` : ""}</div>
                      </td>
                      <td style={{ textAlign: "right", whiteSpace: "nowrap", verticalAlign: "top", paddingTop: 12 }}>
                        {uno === dos
                          ? (uno > 0 ? clp(uno) : "—")
                          : <><span style={{ color: "var(--text-muted)", fontSize: 11.5 }}>Costo 1: </span>{uno > 0 ? clp(uno) : "—"}<br /><span style={{ color: "var(--text-muted)", fontSize: 11.5 }}>Costo 2: </span>{clp(dos)}</>}
                      </td>
                      {LISTAS.map((l) => {
                        const antes = Math.round(Number(p[l]) || 0);
                        const escrito = valores[p.id]?.[l] ?? "";
                        const nuevo = escrito === "" ? antes : Number(escrito);
                        const cambia = escrito !== "" && Number(escrito) > 0 && Number(escrito) !== antes;
                        const costo = costoDeLista(p, l);
                        const m = costo > 0 && nuevo > 0 ? margenDePrecio(costo, nuevo) : null;
                        return (
                          <td key={l} style={{ textAlign: "right" }}>
                            <input
                              className={`input campo-precio-${l}`}
                              inputMode="numeric"
                              value={escrito}
                              onChange={(e) => escribir(p.id, l, e.target.value)}
                              placeholder={antes > 0 ? antes.toLocaleString("es-CL") : "Sin precio"}
                              disabled={!!ocupado}
                              aria-label={`${NOMBRE[l]} neto de ${p.sku || p.nombre}`}
                              style={{ width: "100%", minWidth: 110, height: 32, textAlign: "right", borderColor: cambia ? "var(--primary)" : undefined }}
                            />
                            <div style={{ fontSize: 11.5, marginTop: 3, color: "var(--text-muted)", whiteSpace: "nowrap" }}>
                              {nuevo > 0 ? <>bruto <b style={{ color: "var(--text-soft, #475569)" }}>{clp(Math.round(nuevo * IVA))}</b> · </> : null}
                              <span style={{ color: colorMargen(m), fontWeight: 600 }}>margen {pct(m)}</span>
                            </div>
                            {cambia && <div style={{ fontSize: 11, color: "var(--text-muted)" }}>antes {antes > 0 ? clp(antes) : "sin precio"}</div>}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {simVigente && (
            <div className="simulacion-editar-precios" style={{ border: "1px solid #bbf7d0", background: "#f0fdf4", borderRadius: 10, padding: "9px 12px", fontSize: 12.5, lineHeight: 1.5, color: "#14532d" }}>
              <div style={{ fontWeight: 700, display: "flex", alignItems: "center", gap: 6 }}>
                <CheckCircle2 size={15} />
                {sim.datos.con_cambios
                  ? `Simulación correcta: ${sim.datos.con_cambios} producto${sim.datos.con_cambios === 1 ? " cambia" : "s cambian"} de precio. Todavía no se guardó nada.`
                  : "Los precios ya están así en la plataforma: no hay nada que guardar."}
              </div>
              {sim.datos.sheet?.disponible === false && <div style={{ color: "#92400e", marginTop: 2 }}>No se pudo revisar el Google Sheet ({sim.datos.sheet.error || "sin detalle"}): los precios se guardan igual y quedan en la cola para enviarse.</div>}
            </div>
          )}
          {bajoCosto > 0 && (
            <div style={{ fontSize: 12.5, color: "#991b1b", display: "flex", gap: 6, alignItems: "flex-start" }}>
              <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 1 }} /> {bajoCosto} producto{bajoCosto === 1 ? " queda" : "s quedan"} con un precio bajo su costo. Revísalo antes de guardar.
            </div>
          )}
          {error && <div style={{ fontSize: 12.5, color: "#dc2626", fontWeight: 600 }}>{error}</div>}
        </div>

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap", padding: "11px 18px", borderTop: "1px solid var(--border)", background: "var(--bg)" }}>
          <span style={{ fontSize: 12, color: "var(--text-muted)", flex: "1 1 220px", minWidth: 0 }}>
            {cuerpo.length ? `${cuerpo.length} producto${cuerpo.length === 1 ? "" : "s"} con cambios.${simVigente ? " Si cambias algo hay que simular de nuevo." : " Primero simula: no escribe nada."}` : "Escribe el precio nuevo de los productos que quieras cambiar."}
          </span>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <button type="button" className="btn btn-secondary" onClick={onCerrar} disabled={!!ocupado}>Cancelar</button>
            <button type="button" className="btn btn-secondary btn-simular-precios" onClick={simular} disabled={!cuerpo.length || !!ocupado} style={{ display: "inline-flex", alignItems: "center", gap: 6 }} title="Vista previa: no guarda ni envía nada">
              {ocupado === "simular" ? <Loader2 size={14} className="spin" /> : <FlaskConical size={14} />} Simular
            </button>
            <button type="button" className="btn btn-primary btn-guardar-precios" onClick={guardar} disabled={!simVigente || !sim.datos.con_cambios || !!ocupado} style={{ display: "inline-flex", alignItems: "center", gap: 6 }} title={simVigente ? "Guarda los precios, los actualiza en Bsale y los envía al Sheet" : "Simula primero"}>
              {ocupado === "guardar" ? <Loader2 size={14} className="spin" /> : <Save size={14} />} Guardar precios
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
