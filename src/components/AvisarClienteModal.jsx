import { useState } from "react";
import { createPortal } from "react-dom";
import { Mail, X } from "lucide-react";
import { api } from "../lib/api";

/* (2026-12-30) Reclamo de Ariel: «cada vez que se modifican las cotizaciones le
   llegan siempre estas notificaciones al cliente (…) las otras notificaciones
   por email deben ser disparadas manualmente». Guardar la cotización ya no le
   avisa al cliente del portal: se le avisa desde aquí, con el texto a la vista.
   `aviso` = GET /licitaciones/:id/aviso-cliente ({ pedido, para, contacto, mensaje }). */
export default function AvisarClienteModal({ idCotizacion, aviso, sinGuardar, onCerrar, onToast }) {
  const [mensaje, setMensaje] = useState(aviso.mensaje || "");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState("");

  async function enviar() {
    if (enviando || !mensaje.trim()) return;
    setEnviando(true);
    setError("");
    try {
      const r = await api.post(`/licitaciones/${idCotizacion}/aviso-cliente`, { mensaje: mensaje.trim() });
      onToast(
        r?.correo_enviado
          ? { type: "success", message: `Aviso enviado al cliente: correo a ${r.para} y mensaje en su portal (pedido N° ${r.pedido}).` }
          : { type: "warning", message: `El mensaje quedó en el portal del cliente (pedido N° ${r?.pedido}), pero ${r?.para ? `el correo a ${r.para} no salió` : "el pedido no tiene un correo de contacto"}.` },
      );
      onCerrar();
    } catch (e) {
      setError(e?.message || "No se pudo avisar al cliente.");
      setEnviando(false);
    }
  }

  return createPortal(
    <div
      onMouseDown={(e) => { if (e.target === e.currentTarget && !enviando) onCerrar(); }}
      style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,.55)", zIndex: 11000, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}
    >
      <div role="dialog" aria-modal="true" aria-label="Avisar al cliente" style={{ width: 520, maxWidth: "100%", maxHeight: "92vh", display: "flex", flexDirection: "column", background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius-lg)", boxShadow: "var(--shadow-lg)", overflow: "hidden" }}>
        <div style={{ padding: "12px 18px", borderBottom: "1px solid var(--border)", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
          <strong style={{ fontSize: 15, display: "inline-flex", alignItems: "center", gap: 8 }}><Mail size={17} style={{ color: "var(--primary)" }} /> Avisar al cliente</strong>
          <button type="button" onClick={onCerrar} disabled={enviando} className="btn btn-ghost" style={{ padding: 6 }} aria-label="Cerrar"><X size={18} /></button>
        </div>
        <div style={{ padding: "14px 18px", display: "flex", flexDirection: "column", gap: 12, overflowY: "auto", minHeight: 0 }}>
          <div style={{ fontSize: 13, color: "var(--text-soft)", lineHeight: 1.5, overflowWrap: "anywhere" }}>
            {aviso.para
              ? <>Le llega por correo a <strong>{aviso.para}</strong>{aviso.contacto ? ` (${aviso.contacto})` : ""} y como mensaje en su portal, en el pedido N° {aviso.pedido}.</>
              : <>El pedido N° {aviso.pedido} no tiene un correo de contacto: solo le quedará el mensaje en su portal.</>}
          </div>
          {sinGuardar && (
            <div style={{ fontSize: 12.5, color: "#92400e", background: "#fffbeb", border: "1px solid #fde68a", borderRadius: 8, padding: "8px 10px", lineHeight: 1.45 }}>
              Tienes cambios sin guardar: el cliente verá la última versión guardada.
            </div>
          )}
          <div className="field">
            <label className="field-label" htmlFor="aviso-cliente-mensaje">Mensaje</label>
            <textarea id="aviso-cliente-mensaje" className="input" rows={5} autoFocus value={mensaje} disabled={enviando} onChange={(e) => setMensaje(e.target.value.slice(0, 2000))} style={{ width: "100%", height: "auto", resize: "vertical", padding: "8px 10px", lineHeight: 1.45 }} />
          </div>
          {error && <div style={{ fontSize: 12.5, color: "#dc2626", fontWeight: 600 }}>{error}</div>}
        </div>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, flexWrap: "wrap", padding: "11px 18px", borderTop: "1px solid var(--border)", background: "var(--bg)" }}>
          <button type="button" className="btn btn-secondary" onClick={onCerrar} disabled={enviando}>Cancelar</button>
          <button type="button" className="btn btn-primary" onClick={enviar} disabled={enviando || !mensaje.trim()} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <Mail size={14} /> {enviando ? "Enviando…" : "Enviar aviso"}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
