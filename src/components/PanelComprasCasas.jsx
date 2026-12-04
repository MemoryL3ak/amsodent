import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Store } from "lucide-react";
import DropdownSelect from "./ui/DropdownSelect";
import DateFilter from "./DateFilter";
import BotonLimpiarFiltros from "./BotonLimpiarFiltros";
import { fechaChileCorta, nombreMes } from "../lib/origenItemPedido";
import { SIN_PROVEEDOR, metricasCompras, productosComprados } from "../lib/comprasPorCasa";

/* ── Panel «Casas dentales» de Recepción de stock (2026-12-03) ───────────────
   Pedido de Ariel: «agregar sección que permita visualizar el resumen de las
   casas dentales donde más se compra productos (similar a dashboard de otras
   casas dentales)».

   Mismo armado que el panel «Otras casas dentales» (PanelOtrasCasas): período,
   cuatro indicadores, el reparto por casa dental, la evolución por mes y los
   productos. Acá la fuente son las recepciones de stock registradas: a qué
   proveedor se le compró, cuánto y qué (lib/comprasPorCasa.js). Es solo de
   consulta; las recepciones sin proveedor se muestran aparte para que se note. */

const POR_PAGINA = 10;
const COLOR_CASA = "#1e9295";
const COLOR_SIN = "#94a3b8";
const PERIODOS = [
  { value: "", label: "Todas las recepciones" },
  { value: "30", label: "Últimos 30 días" },
  { value: "90", label: "Últimos 90 días" },
  { value: "180", label: "Últimos 6 meses" },
  { value: "365", label: "Últimos 12 meses" },
  { value: "rango", label: "Entre fechas…" },
];

const num = (n) => (Number(n) || 0).toLocaleString("es-CL", { maximumFractionDigits: 2 });
const clp = (n) => `$${Math.round(Number(n) || 0).toLocaleString("es-CL")}`;
const pct = (p, dec = 1) => (p == null ? "—" : `${p.toLocaleString("es-CL", { minimumFractionDigits: dec, maximumFractionDigits: dec })} %`);
const hoyMenos = (dias) => fechaChileCorta(new Date(Date.now() - dias * 86400000).toISOString());
const diaCorto = (ymd) => {
  const m = String(ymd || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : "—";
};
const tituloSeccion = { fontSize: 13.5, fontWeight: 700, color: "var(--text)", margin: 0, display: "flex", alignItems: "center", gap: 6 };
const subtitulo = { fontSize: 12, color: "var(--text-muted)", margin: "2px 0 10px", lineHeight: 1.45 };
const caja = { border: "1px solid var(--border)", borderRadius: "var(--radius-lg)", background: "var(--surface)", padding: "14px 16px", minWidth: 0 };

/* Costo comprado por mes: una columna por mes, con su cifra al pasar el cursor o enfocarla. */
function GraficoMeses({ meses, base }) {
  const [sobre, setSobre] = useState(null);
  const valor = (m) => (base === "costo" ? m.costo : m.unidades);
  const maximo = Math.max(1, ...meses.map(valor));
  const ALTO = 150;
  const corto = (n) => (n >= 1e6 ? `${(n / 1e6).toLocaleString("es-CL", { maximumFractionDigits: 1 })} M` : n >= 1e3 ? `${Math.round(n / 1e3).toLocaleString("es-CL")} mil` : num(n));
  const activo = meses.find((m) => m.mes === sobre) || null;
  return (
    <div className="grafico-compras-mes" style={{ position: "relative" }}>
      <div style={{ display: "flex", alignItems: "flex-end", gap: 6, height: ALTO + 22, borderBottom: "1px solid #c3c2b7", overflowX: "auto", paddingTop: 4 }}>
        {meses.map((m) => (
          <div
            key={m.mes}
            className="columna-mes"
            tabIndex={0}
            onMouseEnter={() => setSobre(m.mes)}
            onMouseLeave={() => setSobre((s) => (s === m.mes ? null : s))}
            onFocus={() => setSobre(m.mes)}
            onBlur={() => setSobre((s) => (s === m.mes ? null : s))}
            aria-label={`${nombreMes(m.mes)}: ${m.recepciones} recepciones, ${num(m.unidades)} unidades, ${clp(m.costo)}`}
            style={{ flex: "1 0 44px", maxWidth: 72, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "flex-end", height: "100%", outline: "none", background: sobre === m.mes ? "rgba(15,23,42,.04)" : "transparent", borderRadius: "6px 6px 0 0", cursor: "default" }}
          >
            <div style={{ fontSize: 10.5, fontWeight: 700, color: "var(--text-soft, #475569)", marginBottom: 3, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>{base === "costo" ? `$${corto(m.costo)}` : corto(m.unidades)}</div>
            <div style={{ width: 24, height: Math.max(3, (valor(m) / maximo) * (ALTO - 8)), background: COLOR_CASA, borderRadius: "4px 4px 0 0" }} />
          </div>
        ))}
      </div>
      <div style={{ display: "flex", gap: 6, overflow: "hidden" }}>
        {meses.map((m) => (
          <div key={m.mes} style={{ flex: "1 0 44px", maxWidth: 72, textAlign: "center", fontSize: 10.5, color: "var(--text-muted)", paddingTop: 4, whiteSpace: "nowrap" }}>{nombreMes(m.mes).replace(" 20", " ’")}</div>
        ))}
      </div>
      {activo && (
        <div className="tooltip-mes" role="status" style={{ position: "absolute", top: 0, right: 0, background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 10, boxShadow: "var(--shadow-sm)", padding: "8px 12px", fontSize: 12, minWidth: 190, pointerEvents: "none", zIndex: 2 }}>
          <div style={{ fontWeight: 700, marginBottom: 4, textTransform: "capitalize" }}>{nombreMes(activo.mes)}</div>
          {[
            ["Recepciones", num(activo.recepciones)],
            ["Casas dentales", num(activo.casas)],
            ["Unidades", num(activo.unidades)],
            ["Costo neto", clp(activo.costo)],
          ].map(([k, v]) => (
            <div key={k} style={{ display: "flex", justifyContent: "space-between", gap: 12, color: "var(--text-soft, #475569)" }}>
              <span>{k}</span>
              <b style={{ color: "var(--text)", fontVariantNumeric: "tabular-nums" }}>{v}</b>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Paginador({ pagina, total, onCambiar, etiqueta }) {
  const paginas = Math.max(1, Math.ceil(total / POR_PAGINA));
  if (total <= POR_PAGINA) return null;
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap", padding: "8px 2px 0", fontSize: 12.5, color: "var(--text-soft)" }}>
      <span>{(pagina - 1) * POR_PAGINA + 1}–{Math.min(pagina * POR_PAGINA, total)} de {total.toLocaleString("es-CL")} {etiqueta}</span>
      <span style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
        <button type="button" className="btn btn-secondary btn-sm" disabled={pagina <= 1} onClick={() => onCambiar(pagina - 1)}>Anterior</button>
        <span>Página {pagina} de {paginas}</span>
        <button type="button" className="btn btn-secondary btn-sm" disabled={pagina >= paginas} onClick={() => onCambiar(pagina + 1)}>Siguiente</button>
      </span>
    </div>
  );
}

export default function PanelComprasCasas({ recepciones }) {
  const [periodo, setPeriodo] = useState("");
  const [desde, setDesde] = useState("");
  const [hasta, setHasta] = useState("");
  const [casa, setCasa] = useState("");
  const [pagCasas, setPagCasas] = useState(1);
  const [pagProductos, setPagProductos] = useState(1);

  const rango = useMemo(() => {
    if (periodo === "rango") return { desde, hasta };
    if (periodo) return { desde: hoyMenos(Number(periodo)), hasta: "" };
    return { desde: "", hasta: "" };
  }, [periodo, desde, hasta]);
  const m = useMemo(() => metricasCompras(recepciones, rango), [recepciones, rango]);
  // Si la casa elegida no compró nada en el período, la tabla de productos vuelve a todas.
  const casaVigente = m.por_casa.some((c) => c.clave === casa) ? casa : "";
  const productos = useMemo(() => productosComprados(recepciones, rango, casaVigente), [recepciones, rango, casaVigente]);
  const alCambiar = (poner) => (v) => { poner(v); setPagCasas(1); setPagProductos(1); };

  const pagC = Math.min(pagCasas, Math.max(1, Math.ceil(m.por_casa.length / POR_PAGINA)));
  const pagP = Math.min(pagProductos, Math.max(1, Math.ceil(productos.length / POR_PAGINA)));
  const casasPagina = m.por_casa.slice((pagC - 1) * POR_PAGINA, pagC * POR_PAGINA);
  const productosPagina = productos.slice((pagP - 1) * POR_PAGINA, pagP * POR_PAGINA);
  const maxCasa = Math.max(1, ...m.por_casa.map((c) => (m.base === "costo" ? c.costo : c.unidades)));
  const nombreCasa = m.por_casa.find((c) => c.clave === casaVigente)?.casa || "";
  const sin = m.sin_proveedor;

  return (
    <div className="panel-compras-casas">
      <div className="filter-bar" style={{ marginTop: 12, alignItems: "flex-end", gap: 12, flexWrap: "wrap" }}>
        <div className="filter-field" style={{ flex: "0 1 230px", minWidth: 0 }}>
          <label className="filter-label">Período</label>
          <DropdownSelect value={periodo} onChange={alCambiar(setPeriodo)} minWidth={210} style={{ width: "100%" }} options={PERIODOS} />
        </div>
        {periodo === "rango" && (
          <>
            <div className="filter-field">
              <label className="filter-label">Desde</label>
              <DateFilter value={desde} onChange={alCambiar(setDesde)} />
            </div>
            <div className="filter-field">
              <label className="filter-label">Hasta</label>
              <DateFilter value={hasta} onChange={alCambiar(setHasta)} />
            </div>
          </>
        )}
        <BotonLimpiarFiltros hay={periodo !== "" || !!casaVigente} onLimpiar={() => { setPeriodo(""); setDesde(""); setHasta(""); setCasa(""); setPagCasas(1); setPagProductos(1); }} />
        <div style={{ flex: "1 1 260px", minWidth: 0, fontSize: 12, color: "var(--text-muted)", lineHeight: 1.45, paddingBottom: 4 }}>
          Sale de las recepciones de stock registradas: la casa dental es el proveedor que se eligió al recibir, y los montos son a costo neto.
        </div>
      </div>

      {m.recepciones === 0 ? (
        <div className="surface" style={{ marginTop: 12, padding: "40px 16px", textAlign: "center", color: "var(--text-muted)", fontSize: 13 }}>
          No hay recepciones de stock registradas en este período.
        </div>
      ) : (
        <>
          <div className="stats-row" style={{ marginTop: 12 }}>
            <div className="stat-card">
              <div className="stat-label">Casas dentales</div>
              <div className="stat-value">{num(m.casas)}</div>
              <div className="stat-sub">a las que se compró en {num(m.recepciones)} recepci{m.recepciones === 1 ? "ón" : "ones"}</div>
            </div>
            <div className="stat-card">
              <div className="stat-label">Costo comprado</div>
              <div className="stat-value">{clp(m.costo)}</div>
              <div className="stat-sub">neto, según cada recepción</div>
            </div>
            <div className="stat-card">
              <div className="stat-label">Unidades recibidas</div>
              <div className="stat-value">{num(m.unidades)}</div>
              <div className="stat-sub">sumadas al inventario</div>
            </div>
            <div className="stat-card kpi-casa-principal">
              <div className="stat-label">Donde más se compra</div>
              <div className="stat-value" style={{ fontSize: 18, overflowWrap: "anywhere", lineHeight: 1.2 }}>{m.principal ? m.principal.casa : "—"}</div>
              <div className="stat-sub">{m.principal ? `${pct(m.principal.pct)} ${m.base === "costo" ? "del costo comprado" : "de las unidades"}` : "Ninguna recepción indica el proveedor"}</div>
            </div>
          </div>

          {sin && (
            <div className="aviso-sin-proveedor" style={{ fontSize: 12.5, color: "#78350f", background: "#fffbeb", border: "1px solid #fde68a", borderRadius: 10, padding: "8px 12px", marginTop: 12, lineHeight: 1.45 }}>
              {num(sin.recepciones)} recepci{sin.recepciones === 1 ? "ón no indica" : "ones no indican"} proveedor ({pct(sin.pct)} {m.base === "costo" ? "del costo" : "de las unidades"}): quedan como «Sin proveedor indicado». Al registrar una recepción, elige el proveedor para que cuente en su casa dental.
            </div>
          )}

          <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginTop: 12, alignItems: "flex-start" }}>
            <div style={{ ...caja, flex: "3 1 720px" }}>
              <h3 style={tituloSeccion}><Store size={14} style={{ flexShrink: 0 }} /> Dónde se compra más</h3>
              <p style={subtitulo}>De la casa dental que más {m.base === "costo" ? "costo suma" : "unidades suma"} a la que menos. Un clic en el nombre muestra abajo solo sus productos.</p>
              <div className="table-wrap">
                <table className="data-table tabla-compacta tabla-texto tabla-compras-casas" style={{ width: "100%", minWidth: 560, fontSize: 12.5 }}>
                  <thead>
                    <tr>
                      <th style={{ textAlign: "left", minWidth: 150 }}>Casa dental</th>
                      <th style={{ textAlign: "left", width: "24%" }}>Participación</th>
                      <th style={{ textAlign: "right" }}>Costo neto</th>
                      <th style={{ textAlign: "right" }} title="Recepciones de stock">Recep.</th>
                      <th style={{ textAlign: "right" }}>Unidades</th>
                      <th style={{ textAlign: "right" }} title="Productos distintos comprados">Prod.</th>
                      <th style={{ textAlign: "right" }}>Última</th>
                    </tr>
                  </thead>
                  <tbody>
                    {casasPagina.map((c) => {
                      const esSin = c.clave === SIN_PROVEEDOR;
                      const elegida = casaVigente === c.clave;
                      return (
                        <tr key={c.clave} style={{ background: elegida ? "var(--bg)" : undefined }}>
                          <td style={{ overflowWrap: "anywhere" }}>
                            <button type="button" className="table-link" aria-pressed={elegida} onClick={() => { setCasa(elegida ? "" : c.clave); setPagProductos(1); }} title={elegida ? "Volver a ver los productos de todas las casas" : "Ver abajo solo los productos comprados a esta casa"} style={{ background: "none", border: "none", padding: 0, cursor: "pointer", fontFamily: "inherit", fontSize: 12.5, fontWeight: 700, textAlign: "left", color: esSin ? "var(--text-muted)" : undefined, fontStyle: esSin ? "italic" : undefined }}>
                              {c.casa}
                            </button>
                          </td>
                          <td>
                            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                              <div aria-hidden style={{ flex: "1 1 auto", minWidth: 30 }}>
                                <div style={{ width: `${Math.max(4, ((m.base === "costo" ? c.costo : c.unidades) / maxCasa) * 100)}%`, height: 10, background: esSin ? COLOR_SIN : COLOR_CASA, borderRadius: "0 4px 4px 0" }} />
                              </div>
                              <span style={{ fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap", fontWeight: 700 }}>{pct(c.pct, 0)}</span>
                            </div>
                          </td>
                          <td style={{ textAlign: "right", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap", fontWeight: 700 }}>{clp(c.costo)}</td>
                          <td style={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{num(c.recepciones)}</td>
                          <td style={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{num(c.unidades)}</td>
                          <td style={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{num(c.productos)}</td>
                          <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>{diaCorto(c.ultima)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <Paginador pagina={pagC} total={m.por_casa.length} onCambiar={setPagCasas} etiqueta="casas dentales" />
            </div>

            <div style={{ ...caja, flex: "2 1 340px" }}>
              <h3 style={tituloSeccion}>{m.base === "costo" ? "Costo comprado por mes" : "Unidades recibidas por mes"}</h3>
              <p style={subtitulo}>Lo que entró por recepciones cada mes, de todas las casas dentales.</p>
              <GraficoMeses meses={m.por_mes} base={m.base} />
            </div>
          </div>

          <div style={{ ...caja, marginTop: 12 }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: "8px 12px", flexWrap: "wrap", alignItems: "flex-end" }}>
              <div style={{ flex: "1 1 280px", minWidth: 0 }}>
                <h3 style={tituloSeccion}>Productos más comprados{nombreCasa ? ` a ${nombreCasa}` : ""}</h3>
                <p style={{ ...subtitulo, marginBottom: 0 }}>
                  {num(productos.length)} producto{productos.length === 1 ? "" : "s"} distinto{productos.length === 1 ? "" : "s"}, del que más costo suma al que menos. El «último costo» es el de su recepción más reciente.
                </p>
              </div>
              <div style={{ flex: "0 1 260px", minWidth: 0 }}>
                <label className="filter-label">Casa dental</label>
                <DropdownSelect
                  value={casaVigente} onChange={(v) => { setCasa(v); setPagProductos(1); }} minWidth={230} style={{ width: "100%" }}
                  options={[{ value: "", label: "Todas las casas dentales" }, ...m.por_casa.map((c) => ({ value: c.clave, label: c.casa, detalle: `${clp(c.costo)} · ${pct(c.pct, 0)}` }))]}
                />
              </div>
            </div>
            <div className="table-wrap" style={{ marginTop: 10 }}>
              <table className="data-table tabla-compacta tabla-texto tabla-productos-comprados" style={{ width: "100%", minWidth: 720, fontSize: 12.5 }}>
                <thead>
                  <tr>
                    <th style={{ textAlign: "left" }}>Producto</th>
                    <th style={{ textAlign: "left", width: "22%" }}>Casas dentales</th>
                    <th style={{ textAlign: "right" }} title="Recepciones en las que llegó">Veces</th>
                    <th style={{ textAlign: "right" }}>Unidades</th>
                    <th style={{ textAlign: "right" }}>Costo total</th>
                    <th style={{ textAlign: "right" }}>Último costo</th>
                    <th style={{ textAlign: "right" }}>Última compra</th>
                  </tr>
                </thead>
                <tbody>
                  {productosPagina.map((p) => (
                    <tr key={p.producto_id}>
                      <td style={{ minWidth: 200 }}>
                        <div style={{ fontWeight: 600, overflowWrap: "anywhere" }}>
                          <Link to={`/productos/editar/${p.producto_id}`} target="_blank" rel="noopener noreferrer" className="table-link" title="Abrir el producto en una pestaña nueva">{p.nombre || "Producto sin nombre"}</Link>
                        </div>
                        <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>{p.sku}</div>
                      </td>
                      <td style={{ overflowWrap: "anywhere", color: p.casas.length ? undefined : "var(--text-muted)" }}>{p.casas.length ? p.casas.join(", ") : "Sin proveedor indicado"}</td>
                      <td style={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{num(p.veces)}</td>
                      <td style={{ textAlign: "right", fontVariantNumeric: "tabular-nums", fontWeight: 700 }}>{num(p.unidades)}</td>
                      <td style={{ textAlign: "right", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap", fontWeight: 700 }}>{clp(p.costo)}</td>
                      <td style={{ textAlign: "right", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>{p.ultimo_costo > 0 ? clp(p.ultimo_costo) : "—"}</td>
                      <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>{diaCorto(p.ultima)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Paginador pagina={pagP} total={productos.length} onCambiar={setPagProductos} etiqueta="productos" />
          </div>
        </>
      )}
    </div>
  );
}
