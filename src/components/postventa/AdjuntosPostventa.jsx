import { useState } from "react";
import { Paperclip, X } from "lucide-react";

/* ── Archivos adjuntos de Postventa (2026-12-10) ─────────────────────────────
   Pedido de Ariel: «toda solicitud de post venta, tanto en la creación como en
   los comentarios, permita agregar algún archivo». Se usa al crear la
   solicitud (plataforma y portal) y al comentar.

     · <ElegirAdjuntos> — botón «Adjuntar archivos» + la lista de lo elegido,
       hasta 5 de 10 MB (fotos, PDF, Excel, Word o video corto);
     · <ListaAdjuntos>  — los ya guardados; al pinchar uno, `onAbrir(adj)`.

   El servidor vuelve a validar todo (postventa.reglas.ts → validarAdjuntos).
   Los colores van con respaldo: el portal del cliente no usa las variables. */

export const ADJUNTOS_MAX = 5;
const MAX_BYTES = 10 * 1024 * 1024;
const EXTENSIONES = ["pdf", "png", "jpg", "jpeg", "webp", "gif", "heic", "xls", "xlsx", "csv", "doc", "docx", "txt", "mp4", "mov"];
const ACEPTA = EXTENSIONES.map((e) => `.${e}`).join(",");

export const pesoArchivo = (bytes) => {
  const b = Number(bytes) || 0;
  if (b >= 1024 * 1024) return `${(b / (1024 * 1024)).toLocaleString("es-CL", { maximumFractionDigits: 1 })} MB`;
  return `${Math.max(1, Math.round(b / 1024))} KB`;
};

function problemaDe(f) {
  const ext = f.name.includes(".") ? f.name.split(".").pop().toLowerCase() : "";
  if (!EXTENSIONES.includes(ext)) return `«${f.name}» no se puede adjuntar: sirven imágenes, PDF, Excel, Word o video.`;
  if (!f.size) return `«${f.name}» está vacío.`;
  if (f.size > MAX_BYTES) return `«${f.name}» supera los 10 MB.`;
  return "";
}

/* Arma el envío: sin archivos, JSON de siempre; con archivos, multipart con
   los datos en «datos» (el servidor lo lee con cuerpoMultipart). */
export function cuerpoConAdjuntos(datos, archivos) {
  if (!archivos?.length) return null;
  const fd = new FormData();
  fd.append("datos", JSON.stringify(datos));
  archivos.forEach((f) => fd.append("archivos", f));
  return fd;
}

const chip = {
  display: "inline-flex",
  alignItems: "center",
  gap: 5,
  maxWidth: "100%",
  minWidth: 0,
  padding: "3px 8px",
  border: "1px solid var(--border, #e2e8f0)",
  borderRadius: 999,
  background: "var(--bg, #f8fafc)",
  fontSize: 12,
  color: "var(--text-soft, #475569)",
  fontFamily: "inherit",
};
const nombreChip = { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" };

export function ElegirAdjuntos({ archivos, onCambiar, onError, disabled = false, compacto = false, etiqueta = "Adjuntar archivos", estiloBoton = null }) {
  function elegir(e) {
    const nuevos = [...(e.target.files || [])];
    e.target.value = ""; // permite volver a elegir el mismo archivo
    if (!nuevos.length) return;
    const problema = nuevos.map(problemaDe).find(Boolean);
    if (problema) { onError?.(problema); return; }
    const lista = [...archivos, ...nuevos.filter((n) => !archivos.some((a) => a.name === n.name && a.size === n.size))];
    if (lista.length > ADJUNTOS_MAX) { onError?.(`Puedes adjuntar hasta ${ADJUNTOS_MAX} archivos a la vez.`); return; }
    onError?.("");
    onCambiar(lista);
  }
  const lleno = archivos.length >= ADJUNTOS_MAX;

  return (
    <span className="adjuntos-postventa" style={{ display: "inline-flex", gap: 6, alignItems: "center", flexWrap: "wrap", minWidth: 0, maxWidth: "100%" }}>
      <label
        className={estiloBoton ? undefined : `btn btn-secondary${compacto ? " btn-sm" : ""}`}
        title={`Fotos, PDF, Excel, Word o video, hasta ${ADJUNTOS_MAX} archivos de 10 MB`}
        style={{ display: "inline-flex", alignItems: "center", gap: 6, cursor: disabled || lleno ? "not-allowed" : "pointer", opacity: disabled || lleno ? 0.6 : 1, flexShrink: 0, ...(estiloBoton || {}) }}
      >
        <Paperclip size={14} /> {archivos.length ? `${etiqueta} (${archivos.length}/${ADJUNTOS_MAX})` : etiqueta}
        <input type="file" multiple accept={ACEPTA} onChange={elegir} disabled={disabled || lleno} style={{ display: "none" }} />
      </label>
      {archivos.map((f, i) => (
        <span key={`${f.name}-${f.size}-${i}`} style={chip} title={`${f.name} · ${pesoArchivo(f.size)}`}>
          <span style={nombreChip}>{f.name}</span>
          <button
            type="button"
            onClick={() => onCambiar(archivos.filter((_, k) => k !== i))}
            disabled={disabled}
            aria-label={`Quitar ${f.name}`}
            title="Quitar el archivo"
            style={{ border: "none", background: "transparent", padding: 0, display: "inline-flex", cursor: disabled ? "default" : "pointer", color: "inherit", flexShrink: 0 }}
          >
            <X size={12} />
          </button>
        </span>
      ))}
    </span>
  );
}

/* Archivos guardados: un clic pide el enlace firmado y lo abre. */
export function ListaAdjuntos({ adjuntos, onAbrir, estilo = null }) {
  const [abriendo, setAbriendo] = useState(null);
  if (!adjuntos?.length) return null;
  async function abrir(a) {
    if (abriendo) return;
    setAbriendo(a.id);
    try {
      await onAbrir(a);
    } finally {
      setAbriendo(null);
    }
  }
  return (
    <div className="lista-adjuntos-postventa" style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 4, minWidth: 0, ...(estilo || {}) }}>
      {adjuntos.map((a) => (
        <button
          key={a.id}
          type="button"
          onClick={() => abrir(a)}
          disabled={abriendo === a.id}
          title={`Abrir ${a.nombre}${a.bytes ? ` · ${pesoArchivo(a.bytes)}` : ""}`}
          style={{ ...chip, cursor: "pointer", color: "var(--primary-dark, #0f766e)", fontWeight: 600 }}
        >
          <Paperclip size={12} style={{ flexShrink: 0 }} />
          <span style={nombreChip}>{abriendo === a.id ? "Abriendo…" : a.nombre}</span>
        </button>
      ))}
    </div>
  );
}

/* Fotos, PDF y videos se ven en el navegador: van en una pestaña nueva, que
   se abre ANTES de pedir el enlace (si no, el navegador la bloquea como
   ventana emergente). Excel, Word y el resto se descargan con su nombre. */
const SE_VE = /\.(pdf|png|jpe?g|webp|gif|mp4|mov|txt)$/i;

export async function abrirAdjunto(adjunto, pedirUrl, onError) {
  const ventana = SE_VE.test(adjunto?.nombre || "") ? window.open("", "_blank") : null;
  try {
    const r = await pedirUrl();
    if (!r?.url) throw new Error("No se pudo generar el enlace del archivo.");
    if (ventana) ventana.location.href = r.url;
    else window.location.assign(r.url);
  } catch (e) {
    ventana?.close();
    onError?.(e?.message || "No se pudo abrir el archivo.");
  }
}
