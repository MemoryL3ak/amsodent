import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ClipboardCheck, Trash2, Upload, X } from "lucide-react";
import { api } from "../lib/api";
import ConfirmModal from "./ConfirmModal";
import CampoFecha from "./ui/CampoFecha";

/* (2026-12-03) «Recepción Conforme» de los despachos internos.
   Pedido de Ariel: en Trazabilidad, las guías que reparte Amsodent (transporte
   «Despacho interno», p. ej. la guía 719) necesitan un botón para agregar el
   documento con que el cliente firma la recepción.

   Es un documento más de la cotización (tipo `recepcion_conforme`) que cuelga
   de su guía (`deriva_de_id`). La fecha de recepción va en `fecha_oc` y quién
   recibió, en `descripcion`. El servidor rechaza la carga si la guía no es de
   despacho interno (backend: licitaciones/recepcion-conforme.ts). */

const TIPO_RECEPCION_CONFORME = "recepcion_conforme";
const BUCKET = "guia-despacho";
const MAX_BYTES = 15 * 1024 * 1024;
const EXTENSIONES = ["pdf", "png", "jpg", "jpeg", "webp"];

const esDespachoInterno = (doc) => String(doc?.empresa_despacho || "").trim().toLowerCase() === "despacho interno";

/** Recepciones conformes cargadas para una guía (la más reciente primero). */
function recepcionesDeGuia(docs, guiaId) {
  return (docs || [])
    .filter((d) => d?.tipo === TIPO_RECEPCION_CONFORME && guiaId != null && Number(d.deriva_de_id) === Number(guiaId))
    .sort((a, b) => String(b.created_at || "").localeCompare(String(a.created_at || "")));
}

const hoy = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const fechaCorta = (v) => {
  const m = String(v || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : "";
};
const nombreGuia = (guia) =>
  guia?.tipo === "info_despacho" ? "el despacho" : `la guía${guia?.numero ? ` N° ${guia.numero}` : ""}`;

/* Lo que va en la celda «Guía Despacho» de una guía de despacho interno (en la
   vista de cliente particular no hay esa columna y va en «Tracking Envío»):
   el botón para agregar la recepción conforme o, si ya está, el documento
   (se abre con un clic) y su basurero. No pinta nada en guías de courier. */
export default function RecepcionConformeGuia({ guia, docs, soloLectura = false, onCambio, onAviso }) {
  const [cargando, setCargando] = useState(false); // ventana de carga abierta
  const [porEliminar, setPorEliminar] = useState(null);
  const [eliminando, setEliminando] = useState(false);

  if (!guia?.id || !esDespachoInterno(guia)) return null;
  const recepciones = recepcionesDeGuia(docs, guia.id);
  const avisar = (type, message) => onAviso?.({ type, message });

  async function abrir(doc) {
    if (!doc?.bucket || !doc?.storage_path) return avisar("error", "La recepción conforme no tiene archivo.");
    try {
      const r = await api.get(`/licitaciones/storage/signed-url?bucket=${encodeURIComponent(doc.bucket)}&path=${encodeURIComponent(doc.storage_path)}`);
      if (!r?.signedUrl) throw new Error("sin enlace");
      window.open(r.signedUrl, "_blank", "noopener,noreferrer");
    } catch {
      avisar("error", "No se pudo abrir la recepción conforme.");
    }
  }

  async function eliminar(doc) {
    if (!doc?.id || eliminando) return;
    setEliminando(true);
    try {
      await api.delete(`/licitaciones/documentos/${doc.id}`);
      if (doc.bucket && doc.storage_path) {
        try {
          await api.delete(`/licitaciones/storage/file?bucket=${encodeURIComponent(doc.bucket)}&path=${encodeURIComponent(doc.storage_path)}`);
        } catch (e) {
          console.error("Recepción conforme: el archivo no se pudo borrar del almacenamiento:", e);
        }
      }
      avisar("success", "Recepción conforme eliminada.");
      await onCambio?.();
    } catch (e) {
      avisar("error", `No se pudo eliminar la recepción conforme.${e?.message ? ` ${e.message}` : ""}`);
    } finally {
      setEliminando(false);
    }
  }

  return (
    <div className="recepcion-conforme" style={{ marginTop: 5, display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 4, minWidth: 0 }}>
      {recepciones.map((r) => (
        <div key={r.id} style={{ minWidth: 0, maxWidth: "100%" }}>
          <button
            type="button"
            onClick={() => abrir(r)}
            title={`Ver la recepción conforme de ${nombreGuia(guia)}${r.file_name ? ` (${r.file_name})` : ""}`}
            style={{
              display: "inline-flex", alignItems: "center", gap: 4, minWidth: 0, maxWidth: "100%",
              padding: "3px 7px", borderRadius: 6, border: "1px solid #86efac", background: "#f0fdf4",
              color: "#15803d", fontSize: 11, fontWeight: 700, lineHeight: 1.2, cursor: "pointer",
              fontFamily: "inherit", textAlign: "left", whiteSpace: "normal",
            }}
          >
            <ClipboardCheck size={12} className="rc-ico" /> Recepción conforme
          </button>
          {/* Fecha y basurero en una línea propia: junto a la etiqueta no caben en un notebook de 13". */}
          {(r.fecha_oc || !soloLectura) && (
            <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: "2px 5px", marginTop: 3, color: "var(--text-muted)", fontSize: 10.5, lineHeight: 1.3 }}>
              {r.fecha_oc && <span style={{ whiteSpace: "nowrap" }}>{fechaCorta(r.fecha_oc)}</span>}
              {!soloLectura && (
                <button
                  type="button"
                  onClick={() => setPorEliminar(r)}
                  disabled={eliminando}
                  title="Eliminar la recepción conforme"
                  aria-label="Eliminar la recepción conforme"
                  style={{ background: "none", border: "none", cursor: "pointer", color: "#ef4444", padding: 0, flexShrink: 0, display: "inline-flex" }}
                >
                  <Trash2 size={12} />
                </button>
              )}
            </div>
          )}
          {String(r.descripcion || "").trim() && (
            <div style={{ color: "var(--text-muted)", fontSize: 10.5, lineHeight: 1.3, marginTop: 1, overflowWrap: "anywhere" }} title="Quién recibió">
              {String(r.descripcion).trim()}
            </div>
          )}
        </div>
      ))}

      {recepciones.length === 0 && (soloLectura ? (
        <span style={{ fontSize: 10.5, fontWeight: 600, color: "#b45309", lineHeight: 1.25 }}>Sin recepción conforme</span>
      ) : (
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => setCargando(true)}
          title={`Agregar la recepción conforme de ${nombreGuia(guia)}: el documento con que el cliente firma que recibió el despacho`}
          style={{ height: "auto", minHeight: 26, padding: "3px 7px", fontSize: 11, lineHeight: 1.2, whiteSpace: "normal", textAlign: "left", gap: 4, maxWidth: "100%" }}
        >
          <Upload size={12} className="rc-ico" /> Recepción conforme
        </button>
      ))}

      {cargando && (
        <ModalRecepcionConforme
          guia={guia}
          onCerrar={() => setCargando(false)}
          onGuardada={async () => {
            setCargando(false);
            avisar("success", `Recepción conforme de ${nombreGuia(guia)} cargada.`);
            await onCambio?.();
          }}
        />
      )}

      <ConfirmModal
        open={!!porEliminar}
        title="Eliminar recepción conforme"
        message={`Vas a eliminar la recepción conforme de ${nombreGuia(guia)}${porEliminar?.file_name ? ` (${porEliminar.file_name})` : ""}. Esta acción no se puede deshacer.`}
        onCancel={() => setPorEliminar(null)}
        onConfirm={async () => {
          const doc = porEliminar;
          setPorEliminar(null);
          await eliminar(doc);
        }}
      />
    </div>
  );
}

/* Ventana para cargar la recepción conforme: archivo (PDF o foto), fecha en
   que el cliente recibió y, si se sabe, quién recibió. */
function ModalRecepcionConforme({ guia, onCerrar, onGuardada }) {
  const [file, setFile] = useState(null);
  const [fecha, setFecha] = useState(hoy());
  const [recibidoPor, setRecibidoPor] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  const [sobre, setSobre] = useState(false); // archivo arrastrado encima
  const inputRef = useRef(null);

  function elegir(f) {
    setError("");
    if (!f) return;
    const ext = (f.name.split(".").pop() || "").toLowerCase();
    if (!EXTENSIONES.includes(ext)) {
      setError("El archivo debe ser un PDF o una imagen (JPG, PNG o WEBP).");
      return;
    }
    if (f.size > MAX_BYTES) {
      setError("El archivo pesa más de 15 MB.");
      return;
    }
    setFile(f);
  }

  async function guardar() {
    if (guardando) return;
    if (!file) return setError("Adjunta el documento de la recepción conforme.");
    if (!fecha) return setError("Indica la fecha en que se recibió el despacho.");
    setError("");
    setGuardando(true);
    const ext = (file.name.split(".").pop() || "pdf").toLowerCase();
    const storagePath = `${guia.licitacion_id}/recepcion-conforme-${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
    try {
      const formData = new FormData();
      formData.append("file", file);
      await api.postForm(`/licitaciones/storage/upload?bucket=${BUCKET}&path=${encodeURIComponent(storagePath)}`, formData);
      try {
        await api.post("/licitaciones/documentos", {
          licitacion_id: Number(guia.licitacion_id),
          tipo: TIPO_RECEPCION_CONFORME,
          numero: null,
          monto: null,
          fecha_oc: fecha,
          deriva_de_id: Number(guia.id),
          descripcion: recibidoPor.trim() || null,
          bucket: BUCKET,
          storage_path: storagePath,
          file_name: file.name,
          mime_type: file.type || (ext === "pdf" ? "application/pdf" : `image/${ext === "jpg" ? "jpeg" : ext}`),
          size_bytes: Number(file.size || 0),
        });
      } catch (e) {
        // El documento no quedó registrado: el archivo no debe quedar suelto.
        await api.delete(`/licitaciones/storage/file?bucket=${BUCKET}&path=${encodeURIComponent(storagePath)}`).catch(() => {});
        throw e;
      }
      await onGuardada?.();
    } catch (e) {
      setError(`No se pudo cargar la recepción conforme.${e?.message ? ` ${e.message}` : ""}`);
      setGuardando(false);
    }
  }

  const cerrar = () => { if (!guardando) onCerrar?.(); };

  return createPortal(
    <div
      onMouseDown={(e) => { if (e.target === e.currentTarget) cerrar(); }}
      style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,.55)", zIndex: 12000, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Agregar recepción conforme"
        style={{ width: 460, maxWidth: "100%", maxHeight: "100%", overflowY: "auto", background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius-lg)", boxShadow: "var(--shadow-lg)", padding: 22, textAlign: "left" }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 6 }}>
          <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, display: "flex", alignItems: "center", gap: 8 }}>
            <ClipboardCheck size={17} style={{ color: "#15803d" }} /> Recepción conforme
          </h3>
          <button type="button" className="btn btn-ghost" onClick={cerrar} style={{ padding: 6 }} disabled={guardando} aria-label="Cerrar"><X size={18} /></button>
        </div>
        <p style={{ fontSize: 12.5, color: "var(--text-muted)", marginTop: 2, marginBottom: 14, lineHeight: 1.45 }}>
          Documento con que el cliente firma que recibió {nombreGuia(guia)}
          {guia?.n_seguimiento ? <> (despacho interno <strong>{guia.n_seguimiento}</strong>)</> : " (despacho interno)"}.
        </p>

        <div className="field" style={{ marginBottom: 12 }}>
          <label className="field-label">Documento *</label>
          <div
            onClick={() => !guardando && inputRef.current?.click()}
            onDragOver={(e) => { e.preventDefault(); if (!guardando) setSobre(true); }}
            onDragLeave={() => setSobre(false)}
            onDrop={(e) => { e.preventDefault(); setSobre(false); if (!guardando) elegir(e.dataTransfer?.files?.[0]); }}
            style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 5, border: `2px dashed ${sobre ? "var(--primary)" : "var(--border)"}`, borderRadius: 10, padding: "16px 14px", textAlign: "center", cursor: guardando ? "default" : "pointer", background: "var(--bg)" }}
          >
            <Upload size={18} style={{ color: "var(--text-muted)" }} />
            <div style={{ fontSize: 12.5, overflowWrap: "anywhere" }}>
              {file ? <strong>{file.name}</strong> : "Haz clic o arrastra el documento firmado (PDF o foto)"}
            </div>
            <input
              ref={inputRef}
              type="file"
              accept=".pdf,.png,.jpg,.jpeg,.webp,application/pdf,image/*"
              style={{ display: "none" }}
              onChange={(e) => { elegir(e.target.files?.[0] || null); e.target.value = ""; }}
            />
          </div>
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", gap: 12, marginBottom: 14 }}>
          <div className="field" style={{ flex: "0 1 160px", minWidth: 140 }}>
            <label className="field-label">Fecha de recepción *</label>
            <CampoFecha type="date" className="input" value={fecha} max={hoy()} onChange={(e) => setFecha(e.target.value)} disabled={guardando} style={{ width: "100%" }} />
          </div>
          <div className="field" style={{ flex: "1 1 200px", minWidth: 0 }}>
            <label className="field-label">Recibido por (opcional)</label>
            <input
              type="text"
              className="input"
              value={recibidoPor}
              maxLength={120}
              onChange={(e) => setRecibidoPor(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") guardar(); }}
              placeholder="Nombre de quien firmó"
              disabled={guardando}
              style={{ width: "100%" }}
            />
          </div>
        </div>

        {error && (
          <div role="alert" style={{ fontSize: 12.5, color: "#b91c1c", background: "#fef2f2", border: "1px solid #fecaca", borderRadius: 8, padding: "7px 10px", marginBottom: 12 }}>
            {error}
          </div>
        )}

        <div style={{ display: "flex", justifyContent: "flex-end", flexWrap: "wrap", gap: 8 }}>
          <button type="button" className="btn btn-secondary" onClick={cerrar} disabled={guardando}>Cancelar</button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={guardar}
            disabled={guardando || !file || !fecha}
            title={!file ? "Adjunta el documento para continuar" : undefined}
            style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
          >
            <ClipboardCheck size={15} /> {guardando ? "Guardando…" : "Guardar"}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
