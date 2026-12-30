import { useCallback, useEffect, useRef, useState } from "react";
import { Image as ImageIcon, Loader2, RefreshCw } from "lucide-react";
import { api } from "../lib/api";
import { PORTADA_SUBIR_MAX_MB, blobDeDataUrl, prepararPortada } from "../lib/portadaVideo";

/* ── Portada de cada video de la plantilla (2026-12-29) ──────────────────────
   Ariel: «no se ve la imagen del video, se ve solamente esta imagen vacía».
   Al pegar el link la portada se busca sola (la consigue el servidor); si el
   sitio no la entrega, se dice por qué y se puede subir una imagen. En los dos
   casos queda guardada en la plataforma, con el símbolo de reproducir.

   En la ficha del video quedan `portada` (la dirección de la imagen) y
   `portada_de` (el link del que salió; vacío si la subió la persona). La del
   link se descarta al cambiar el link; la subida a mano se respeta. */

const esLink = (v) => /^(https?:\/\/)?[^\s/]+\.[^\s/]{2,}(\/\S*)?$/i.test(String(v || "").trim());

async function guardar(blob) {
  const lista = await prepararPortada(blob);
  if (!lista) return null;
  const fd = new FormData();
  fd.append("imagen", lista, "portada.jpg");
  return (await api.postForm("/comunidad/mailing/videos/portada/subir", fd))?.url || null;
}

/* `onEncontrada(enlace, url)` y `onSubida(url)` anotan la portada en la ficha; `onQuitar()` la vacía. */
export default function PortadaVideo({ etiqueta, video, onEncontrada, onSubida, onQuitar, disabled }) {
  const enlace = String(video?.enlace || "").trim();
  const portada = video?.portada || "";
  const [buscando, setBuscando] = useState("");
  const [subiendo, setSubiendo] = useState(false);
  const [aviso, setAviso] = useState(null); // { enlace, texto }
  const entrada = useRef(null);
  const encontrada = useRef(onEncontrada);
  useEffect(() => { encontrada.current = onEncontrada; });

  const buscar = useCallback(async (link, sigue) => {
    setBuscando(link);
    setAviso(null);
    let texto = "";
    try {
      const r = await api.post("/comunidad/mailing/videos/portada", { enlace: link });
      const url = r?.imagen ? await guardar(blobDeDataUrl(r.imagen)) : null;
      if (!sigue()) return;
      if (url) encontrada.current(link, url);
      else texto = r?.motivo || "Ese sitio no entrega la portada del video. Sube una imagen, por ejemplo una captura del video.";
    } catch (e) {
      texto = `No se pudo traer la portada: ${e?.message || "error de conexión"}`;
    }
    if (!sigue()) return;
    if (texto) setAviso({ enlace: link, texto });
    setBuscando("");
  }, []);

  // Se busca cuando el link deja de cambiar; un link que ya falló no se reintenta solo.
  const [intento, setIntento] = useState(0);
  useEffect(() => {
    if (portada || !esLink(enlace)) { setBuscando(""); return undefined; }
    let vivo = true;
    const t = setTimeout(() => buscar(enlace, () => vivo), 700);
    return () => { vivo = false; clearTimeout(t); };
  }, [enlace, portada, intento, buscar]);

  async function subir(file) {
    if (entrada.current) entrada.current.value = "";
    if (!file) return;
    if (!/^image\//.test(file.type) || file.size > PORTADA_SUBIR_MAX_MB * 1024 * 1024) {
      setAviso({ enlace, texto: `Elige una imagen (JPG, PNG o WEBP) de hasta ${PORTADA_SUBIR_MAX_MB} MB.` });
      return;
    }
    setSubiendo(true);
    setAviso(null);
    try {
      const url = await guardar(file);
      if (url) onSubida(url);
      else setAviso({ enlace, texto: "Esa imagen no se puede usar: es muy pequeña o el navegador no la reconoce. Prueba con un JPG o PNG." });
    } catch (e) {
      setAviso({ enlace, texto: e?.message || "No se pudo subir la imagen." });
    } finally {
      setSubiendo(false);
    }
  }

  const activo = subiendo || (!!buscando && buscando === enlace);
  const avisoVigente = !activo && aviso && aviso.enlace === enlace ? aviso.texto : "";
  const aMano = !!portada && !video?.portada_de;
  // Mientras no haya una, el correo lleva una portada de Amsodent (la pone el servidor).
  const estado = subiendo ? "Subiendo la imagen…" : activo ? "Buscando la portada del video…"
    : (avisoVigente && (portada ? avisoVigente : `${avisoVigente} Mientras tanto va una portada de Amsodent.`)) || (portada ? (aMano ? "Imagen subida por ti." : "Portada del video.") : "Se busca sola al pegar el link del video.");
  const boton = { display: "inline-flex", alignItems: "center", gap: 6 };
  return (
    <div className="portada-video-mailing" style={{ flex: "1 1 100%", minWidth: 0 }}>
      <span style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".4px", color: "var(--text-muted)", display: "block", marginBottom: 5 }}>{etiqueta}</span>
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <span style={{ width: 128, height: 72, flexShrink: 0, borderRadius: 8, overflow: "hidden", border: "1px solid var(--border)", background: "var(--bg)", color: "var(--text-muted)", display: "flex", alignItems: "center", justifyContent: "center" }}>
          {activo ? <Loader2 size={18} className="spin" /> : portada ? <img src={portada} alt="Portada del video" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} /> : <ImageIcon size={18} />}
        </span>
        <div style={{ flex: "1 1 190px", minWidth: 0 }}>
          <div role="status" style={{ fontSize: 12, lineHeight: 1.45, color: avisoVigente ? "#92400e" : "var(--text-muted)", overflowWrap: "anywhere" }}>{estado}</div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 6 }}>
            <input ref={entrada} type="file" accept="image/png,image/jpeg,image/webp,image/gif" style={{ display: "none" }} onChange={(e) => subir(e.target.files?.[0])} />
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => entrada.current?.click()} disabled={disabled || subiendo} style={boton}>
              <ImageIcon size={14} /> {portada ? "Cambiar imagen" : "Subir imagen"}
            </button>
            {aMano && esLink(enlace) ? (
              <button type="button" className="btn btn-ghost btn-sm" onClick={onQuitar} disabled={disabled || subiendo} title="Quita tu imagen y busca la portada del video" style={boton}><RefreshCw size={14} /> Usar la del video</button>
            ) : avisoVigente && esLink(enlace) && !portada ? (
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setIntento((n) => n + 1)} disabled={disabled} style={boton}><RefreshCw size={14} /> Reintentar</button>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
