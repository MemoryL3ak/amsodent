import { Filter, Users } from "lucide-react";
import { num, pasoDe } from "./comun";

/* ── Embudo de resultados de una campaña (2026-12-17) ────────────────────────
   Pedido de Ariel: «Generar propuesta de embudo de campaña/resultados».
   De arriba abajo, cuántos contactos llegan a cada etapa:
     contactos → correo entregado → abrieron → respondieron →
     asignados a ejecutivo → gestionados → cotizaron → compraron.
   Cada barra dice cuántos son, qué parte del total y qué parte de la etapa
   de la que viene (los que respondieron, de los correos entregados; los que
   cotizaron, de los gestionados…). Al lado: por dónde respondieron, lo que hizo el equipo y
   por qué se cerraron los demás. Abajo, lo que lleva cada ejecutivo.
   Los números los calcula el servidor (campanas-asignacion.ts → resultados);
   las tres últimas etapas salen del seguimiento que anota cada ejecutivo en
   «Contactos de campaña». */

const COLORES = {
  contactos: "#0369a1",
  entregados: "#0284c7",
  abrieron: "#0891b2",
  respondieron: "#15803d",
  asignados: "#6d28d9",
  gestionados: "#7c3aed",
  cotizaron: "#b45309",
  compraron: "#be123c",
};
const pct = (n, de) => (de > 0 ? `${Math.round((n / de) * 100)} %` : "—");
// Contra qué se mide la conversión de cada etapa (el servidor dice cuál en `de`).
const DE = {
  contactos: "de los contactos",
  entregados: "de los entregados",
  respondieron: "de los que respondieron",
  asignados: "de los asignados",
  gestionados: "de los gestionados",
  cotizaron: "de los que cotizaron",
};

export default function ResultadosCampana({ resultados, campana }) {
  const r = resultados || { etapas: [], por_canal: [], gestiones: {}, cierres: [], por_ejecutivo: [] };
  const etapas = r.etapas || [];
  const total = etapas[0]?.n || 0;
  const cerrados = (r.cierres || []).reduce((s, c) => s + c.n, 0);

  return (
    <div>
      <div className="fc-res">
        <div className="fc-res-caja" role="group" aria-label="Embudo de resultados de la campaña">
          <div className="fc-res-titulo"><Filter size={13} /> Embudo de resultados</div>
          {total === 0 ? (
            <div style={{ fontSize: 12.5, color: "var(--text-muted)", padding: "10px 0" }}>Esta campaña no tiene contactos.</div>
          ) : (
            etapas.map((e) => {
              const base = e.de ? etapas.find((x) => x.clave === e.de) : null;
              // Se pueden asignar también cerrados sin respuesta: si la etapa supera a su base, no hay conversión que mostrar.
              const conversion = base && base.n > 0 && e.n <= base.n && base.clave !== "contactos" ? `${pct(e.n, base.n)} ${DE[base.clave] || ""}` : "";
              // El ancho sigue a la cantidad, con un mínimo para que el número se lea.
              const ancho = Math.max(e.n > 0 ? 12 : 0, Math.round((e.n / total) * 100));
              return (
                <div key={e.clave} className="fc-res-etapa" title={e.ayuda}>
                  <span>{e.nombre}</span>
                  <span className="fc-res-pista">
                    <span className={`fc-res-barra${e.n ? "" : " vacia"}`} style={{ width: `${ancho}%`, "--fc-color": COLORES[e.clave] || "var(--primary)" }}>{num(e.n)}</span>
                  </span>
                  <span className="fc-res-pct">
                    <b>{pct(e.n, total)}{e.de ? "" : " del total"}</b>
                    {conversion}
                  </span>
                </div>
              );
            })
          )}
          <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginTop: 8, lineHeight: 1.45 }}>
            «Gestionados», «Cotizaron» y «Compraron» salen de lo que anota cada ejecutivo en «Contactos de campaña».{etapas.some((e) => e.clave === "abrieron") ? " Las aperturas del correo son aproximadas." : ""}
          </div>
        </div>

        <div className="fc-res-caja">
          <div className="fc-res-titulo">Respondieron por</div>
          <ul className="fc-res-lista">
            {(r.por_canal || []).map((c) => (
              <li key={c.clave}>
                <span className="fc-chip" style={{ background: pasoDe(c.clave).bg, color: pasoDe(c.clave).color }}>{c.nombre}</span>
                <b>{num(c.n)}</b>
              </li>
            ))}
          </ul>
          <div className="fc-res-titulo">Gestiones del equipo</div>
          <ul className="fc-res-lista">
            {(campana?.pasos || []).includes("whatsapp") ? <li><span>WhatsApp enviados</span><b>{num(r.gestiones?.whatsapp)}</b></li> : null}
            {(campana?.pasos || []).includes("llamada") ? <li><span>Llamadas registradas</span><b>{num(r.gestiones?.llamadas)}</b></li> : null}
            {!(campana?.pasos || []).some((p) => p !== "mailing") ? <li><span style={{ color: "var(--text-muted)" }}>La ruta es solo Mailing</span></li> : null}
          </ul>
          <div className="fc-res-titulo">Cerrados sin respuesta · {num(cerrados)}</div>
          <ul className="fc-res-lista">
            {(r.cierres || []).length === 0 ? <li><span style={{ color: "var(--text-muted)" }}>Ninguno</span></li> : null}
            {(r.cierres || []).map((c) => (
              <li key={c.clave}><span>{c.nombre}</span><b>{num(c.n)}</b></li>
            ))}
          </ul>
        </div>
      </div>

      <div className="fc-res-titulo" style={{ marginBottom: 6 }}><Users size={13} /> Por ejecutivo</div>
      <div className="table-wrap">
        <table className="data-table tabla-compacta tabla-texto" style={{ width: "100%", minWidth: 620, tableLayout: "fixed", fontSize: 12.5 }}>
          <thead>
            <tr>
              <th style={{ textAlign: "left" }}>Ejecutivo</th>
              <th style={{ textAlign: "right", width: "13%" }}>Asignados</th>
              <th style={{ textAlign: "right", width: "13%" }}>Sin gestionar</th>
              <th style={{ textAlign: "right", width: "13%" }}>Gestionados</th>
              <th style={{ textAlign: "right", width: "12%" }}>Cotizaron</th>
              <th style={{ textAlign: "right", width: "12%" }}>Compraron</th>
              <th style={{ textAlign: "right", width: "13%" }}>Descartados</th>
            </tr>
          </thead>
          <tbody>
            {(r.por_ejecutivo || []).length === 0 && (
              <tr><td colSpan={7} style={{ textAlign: "center", padding: 22, color: "var(--text-muted)" }}>Todavía no hay contactos asignados. En «Seguimiento», marca a quienes respondieron y usa «Asignar a ejecutivo».</td></tr>
            )}
            {(r.por_ejecutivo || []).map((e) => (
              <tr key={e.email}>
                <td>
                  <div style={{ fontWeight: 600, overflowWrap: "anywhere" }}>{e.nombre}</div>
                  {e.nombre !== e.email ? <div style={{ fontSize: 11, color: "var(--text-muted)", overflowWrap: "anywhere" }}>{e.email}</div> : null}
                </td>
                <td style={{ textAlign: "right", fontVariantNumeric: "tabular-nums", fontWeight: 700 }}>{num(e.asignados)}</td>
                <td style={{ textAlign: "right", fontVariantNumeric: "tabular-nums", color: e.sin_gestion ? "#b45309" : undefined, fontWeight: e.sin_gestion ? 700 : 400 }}>{num(e.sin_gestion)}</td>
                <td style={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{num(e.contactados)}</td>
                <td style={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{num(e.cotizaron)}</td>
                <td style={{ textAlign: "right", fontVariantNumeric: "tabular-nums", color: e.compraron ? "#15803d" : undefined, fontWeight: e.compraron ? 700 : 400 }}>{num(e.compraron)}</td>
                <td style={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{num(e.descartados)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
