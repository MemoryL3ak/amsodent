import { Paperclip, X } from "lucide-react";
import { ACEPTA_ARCHIVO, revisarArchivo } from "./pagosComun";

/* ── Botón «Adjuntar archivo» de Pagos a proveedores (2026-12-03) ────────────
   Un archivo opcional (PDF, imagen o Excel, hasta 10 MB): el respaldo de la
   solicitud, el comprobante del pago o el adjunto de un comentario. Si el
   archivo no sirve se avisa con `onError` y no se toma. */
export default function AdjuntarArchivo({ archivo, onCambiar, onError, disabled = false, etiqueta = "Adjuntar archivo", compacto = false }) {
  function elegir(e) {
    const f = e.target.files?.[0] || null;
    e.target.value = ""; // permite volver a elegir el mismo archivo
    if (!f) return;
    const problema = revisarArchivo(f);
    if (problema) {
      onError?.(problema);
      return;
    }
    onError?.("");
    onCambiar?.(f);
  }

  return (
    <span className="pp-adjuntar" style={{ display: "inline-flex", gap: 8, alignItems: "center", flexWrap: "wrap", minWidth: 0, maxWidth: "100%" }}>
      <label
        className={`btn btn-secondary${compacto ? " btn-sm" : ""}`}
        title="PDF, imagen o Excel, hasta 10 MB"
        style={{ display: "inline-flex", alignItems: "center", gap: 6, cursor: disabled ? "not-allowed" : "pointer", opacity: disabled ? 0.6 : 1, flexShrink: 0 }}
      >
        <Paperclip size={14} /> {archivo ? "Cambiar archivo" : etiqueta}
        <input type="file" accept={ACEPTA_ARCHIVO} onChange={elegir} disabled={disabled} style={{ display: "none" }} />
      </label>
      {archivo && (
        <span style={{ fontSize: 12.5, color: "var(--text-soft)", display: "inline-flex", alignItems: "center", gap: 4, minWidth: 0, overflowWrap: "anywhere" }}>
          {archivo.name}
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => onCambiar?.(null)} disabled={disabled} title="Quitar el archivo" aria-label="Quitar el archivo" style={{ padding: "2px 5px" }}>
            <X size={13} />
          </button>
        </span>
      )}
    </span>
  );
}
