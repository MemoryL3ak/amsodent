import { useState } from "react";
import { UserPlus } from "lucide-react";
import { NOMBRE_ACCION, SEGUIMIENTOS, fechaHora, personalizar, usuarioCorto } from "./comun";
import { Aviso } from "./Piezas";

/* ── Detalle de un contacto del flujo (2026-12-03) ───────────────────────────
   Lo que se despliega bajo su fila: el historial completo (lo que hizo el
   sistema y lo que hizo cada persona), el mensaje de WhatsApp tal como le
   llega, y dos gestiones chicas: agregar una nota y corregir el teléfono.
   (2026-12-17) Fuera del flujo, además: el ejecutivo que lo tiene a cargo y
   en qué quedó con él (lo anota el ejecutivo en «Contactos de campaña»; desde
   aquí también se puede corregir). */

const etiqueta = { fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".4px", color: "var(--text-muted)", display: "block", marginBottom: 5 };

export default function DetalleContacto({ contacto, campana, ocupado, bloqueado, puedeAsignar = false, onAsignar, onAccion }) {
  const [nota, setNota] = useState("");
  const [telefono, setTelefono] = useState(contacto.telefono || "");
  const historial = [...(contacto.historial || [])].reverse();
  const mensaje = personalizar(campana?.mensaje_whatsapp || "", contacto.saludo || "");
  const telefonoCambio = telefono.trim() !== String(contacto.telefono || "").trim();

  async function guardarNota() {
    if (!nota.trim()) return;
    if (await onAccion("nota", { nota: nota.trim() })) setNota("");
  }

  return (
    <div className="fc-detalle-contacto" style={{ padding: "12px 14px", background: "var(--bg)", display: "flex", gap: "14px 24px", flexWrap: "wrap", alignItems: "flex-start" }}>
      <div style={{ flex: "2 1 380px", minWidth: 0 }}>
        <span style={etiqueta}>Historial</span>
        {historial.length === 0 ? (
          <div style={{ fontSize: 12.5, color: "var(--text-muted)" }}>Sin gestiones todavía.</div>
        ) : (
          <ul className="fc-historial">
            {historial.map((h, i) => (
              <li key={`${h.fecha}-${i}`}>
                <time dateTime={h.fecha}>{fechaHora(h.fecha)}</time>
                <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>
                  <b>{NOMBRE_ACCION[h.accion] || h.accion}</b>
                  <span style={{ color: "var(--text-muted)" }}> · {h.usuario ? usuarioCorto(h.usuario) : "automático"}</span>
                  {h.detalle ? <span style={{ display: "block", color: "var(--text-soft)", whiteSpace: "pre-wrap" }}>{h.detalle}</span> : null}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div style={{ flex: "1 1 280px", minWidth: 0, display: "flex", flexDirection: "column", gap: 12 }}>
        {puedeAsignar && contacto.estado !== "en_curso" ? (
          <div>
            <span style={etiqueta}>Ejecutivo a cargo</span>
            {contacto.asignado_a ? (
              <>
                <div style={{ fontSize: 12.5, lineHeight: 1.5, overflowWrap: "anywhere" }}>
                  <b>{contacto.asignado_nombre || contacto.asignado_a}</b>
                  <span style={{ color: "var(--text-muted)" }}> · desde el {fechaHora(contacto.asignado_at)}{contacto.asignado_por ? ` · lo asignó ${usuarioCorto(contacto.asignado_por)}` : ""}</span>
                </div>
                <div className="fc-acciones" style={{ marginTop: 6 }} role="radiogroup" aria-label="Seguimiento del ejecutivo">
                  {SEGUIMIENTOS.map((s) => {
                    const activo = contacto.seguimiento === s.clave;
                    return (
                      <button key={s.clave} type="button" role="radio" aria-checked={activo} className="fc-btn" disabled={ocupado || activo} onClick={() => onAccion("seguimiento", { seguimiento: s.clave })} title={s.ayuda} style={activo ? { background: s.bg, borderColor: s.color, color: s.color, opacity: 1 } : undefined}>{s.nombre}</button>
                    );
                  })}
                </div>
                <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginTop: 4, lineHeight: 1.45 }}>
                  {contacto.seguimiento ? `Seguimiento del ${fechaHora(contacto.seguimiento_at)}${contacto.seguimiento_nota ? `: «${contacto.seguimiento_nota}»` : ""}.` : "El ejecutivo todavía no anota en qué quedó."}
                </div>
                <div className="fc-acciones" style={{ marginTop: 6 }}>
                  <button type="button" className="fc-btn" disabled={ocupado} onClick={onAsignar}><UserPlus size={12} /> Reasignar</button>
                  <button type="button" className="fc-btn" disabled={ocupado} onClick={() => onAccion("quitar_asignacion")} title="Deja de estar a cargo de un ejecutivo (se borra su seguimiento)">Quitar asignación</button>
                </div>
              </>
            ) : (
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", fontSize: 12.5, color: "var(--text-soft)" }}>
                <span>Nadie lo tiene a cargo.</span>
                <button type="button" className="fc-btn fc-fuerte" disabled={ocupado} onClick={onAsignar}><UserPlus size={12} /> Asignar a ejecutivo</button>
              </div>
            )}
          </div>
        ) : null}
        {/* (2026-12-03) Lo que contestó por WhatsApp (envío automático) y por qué no salió, si falló. */}
        {contacto.whatsapp_respuesta ? (
          <div>
            <span style={etiqueta}>Respondió por WhatsApp · {fechaHora(contacto.whatsapp_respuesta_at)}</span>
            <div className="fc-respuesta">{contacto.whatsapp_respuesta}</div>
          </div>
        ) : null}
        {contacto.whatsapp_estado === "error" && contacto.whatsapp_error ? <Aviso tipo="error">{contacto.whatsapp_error}</Aviso> : null}
        <div>
          <span style={etiqueta}>Agregar una nota</span>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <input className="input" value={nota} onChange={(e) => setNota(e.target.value.slice(0, 1000))} onKeyDown={(e) => { if (e.key === "Enter") guardarNota(); }} placeholder="Ej.: pidió que le escriban en enero" disabled={ocupado || bloqueado} style={{ flex: "1 1 160px", minWidth: 0, height: 32 }} />
            <button type="button" className="btn btn-secondary btn-sm" onClick={guardarNota} disabled={ocupado || bloqueado || !nota.trim()}>Guardar nota</button>
          </div>
        </div>
        <div>
          <span style={etiqueta}>Teléfono</span>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <input className="input" value={telefono} onChange={(e) => setTelefono(e.target.value.slice(0, 30))} placeholder="+56 9 1234 5678" inputMode="tel" disabled={ocupado || bloqueado} style={{ flex: "1 1 160px", minWidth: 0, height: 32 }} />
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => onAccion("telefono", { telefono: telefono.trim() })} disabled={ocupado || bloqueado || !telefonoCambio || !telefono.trim()}>Guardar teléfono</button>
          </div>
          <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginTop: 4, lineHeight: 1.45 }}>
            {contacto.telefono_whatsapp ? `WhatsApp y llamada usan el +${contacto.telefono_whatsapp}.` : "Sin un teléfono utilizable no se le puede escribir por WhatsApp ni llamar."} El cambio vale solo para esta campaña.
          </div>
        </div>
        {mensaje && contacto.telefono_whatsapp ? (
          <div>
            <span style={etiqueta}>Mensaje de WhatsApp</span>
            <div style={{ fontSize: 12.5, background: "#dcfce7", border: "1px solid #bbf7d0", borderRadius: "10px 10px 10px 2px", padding: "7px 10px", color: "#14532d", whiteSpace: "pre-wrap", overflowWrap: "anywhere", lineHeight: 1.5 }}>{mensaje}</div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
