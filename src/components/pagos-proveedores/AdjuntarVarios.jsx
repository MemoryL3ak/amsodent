import { Paperclip, X } from "lucide-react";
import { ACEPTA_ARCHIVO, RESPALDOS_MAX, revisarArchivo } from "./pagosComun";

/* ── Varios archivos de respaldo (2026-12-22) ────────────────────────────────
   Pedido de Ariel: «En nueva solicitud de pago, permitir agregar más de 1
   archivo». Se pueden elegir varios de una vez o ir sumando; cada uno se quita
   por separado. Mismas reglas que <AdjuntarArchivo>: PDF, imagen o Excel, hasta
   10 MB cada uno. */
const peso = (bytes) => (bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toLocaleString("es-CL", { maximumFractionDigits: 1 })} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

export default function AdjuntarVarios({ archivos, onCambiar, onError, disabled = false }) {
  const lleno = archivos.length >= RESPALDOS_MAX;

  function elegir(e) {
    const elegidos = [...(e.target.files || [])];
    e.target.value = ""; // permite volver a elegir el mismo archivo
    if (!elegidos.length) return;
    const malo = elegidos.find((f) => revisarArchivo(f));
    if (malo) {
      onError?.(`«${malo.name}»: ${revisarArchivo(malo)}`);
      return;
    }
    const nuevos = elegidos.filter((n) => !archivos.some((a) => a.name === n.name && a.size === n.size));
    if (archivos.length + nuevos.length > RESPALDOS_MAX) {
      onError?.(`Puedes adjuntar hasta ${RESPALDOS_MAX} archivos por solicitud.`);
      return;
    }
    onError?.("");
    onCambiar?.([...archivos, ...nuevos]);
  }

  return (
    <div className="pp-adjuntar-varios" style={{ display: "flex", flexDirection: "column", gap: 8, alignItems: "flex-start", minWidth: 0 }}>
      <label
        className="btn btn-secondary"
        title={lleno ? `Ya hay ${RESPALDOS_MAX} archivos, el máximo por solicitud` : "Puedes elegir varios a la vez"}
        style={{ display: "inline-flex", alignItems: "center", gap: 6, cursor: disabled || lleno ? "not-allowed" : "pointer", opacity: disabled || lleno ? 0.6 : 1 }}
      >
        <Paperclip size={14} /> {archivos.length ? "Agregar más archivos" : "Adjuntar archivos"}
        <input type="file" multiple accept={ACEPTA_ARCHIVO} onChange={elegir} disabled={disabled || lleno} style={{ display: "none" }} />
      </label>
      {archivos.length > 0 && (
        <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 4, width: "100%" }}>
          {archivos.map((f, i) => (
            <li key={`${f.name}-${f.size}`} style={{ display: "flex", alignItems: "center", gap: 8, border: "1px solid var(--border)", borderRadius: 8, padding: "4px 6px 4px 10px", background: "var(--bg)", fontSize: 12.5, minWidth: 0 }}>
              <span style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>{f.name}</span>
              <span style={{ color: "var(--text-muted)", fontSize: 11.5, whiteSpace: "nowrap" }}>{peso(f.size)}</span>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => onCambiar?.(archivos.filter((_, k) => k !== i))} disabled={disabled} title="Quitar el archivo" aria-label={`Quitar ${f.name}`} style={{ padding: "2px 5px", flexShrink: 0 }}>
                <X size={13} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
