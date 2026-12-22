import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, Download, X } from "lucide-react";
import { api } from "../../lib/api";

/* Imagen en grande, con anterior y siguiente. Muestra la miniatura mientras
   llega la completa. */
export default function VisorImagen({ imagenes, id, onVer, onDescargar, onCerrar }) {
  const i = Math.max(0, imagenes.findIndex((a) => a.id === id));
  const actual = imagenes[i];
  const [completa, setCompleta] = useState({ id: null, url: "" });
  const otra = (n) => onVer(imagenes[(i + n + imagenes.length) % imagenes.length].id);

  useEffect(() => {
    let vivo = true;
    api.get(`/audiovisual/archivos/${actual.id}/url?ver=1`).then((r) => vivo && r?.url && setCompleta({ id: actual.id, url: r.url })).catch(() => {});
    return () => { vivo = false; };
  }, [actual.id]);

  useEffect(() => {
    const tecla = (e) => {
      if (e.key === "Escape") onCerrar();
      else if (e.key === "ArrowLeft") otra(-1);
      else if (e.key === "ArrowRight") otra(1);
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  });

  return createPortal(
    <div className="av-visor" role="dialog" aria-modal="true" aria-label={actual.nombre} onMouseDown={(e) => { if (e.target === e.currentTarget) onCerrar(); }}>
      <header>
        <span>{actual.nombre}{imagenes.length > 1 ? ` · ${i + 1} de ${imagenes.length}` : ""}</span>
        <button type="button" onClick={() => onDescargar(actual)} title="Descargar" aria-label="Descargar"><Download size={18} /></button>
        <button type="button" onClick={onCerrar} title="Cerrar" aria-label="Cerrar"><X size={20} /></button>
      </header>
      <img src={completa.id === actual.id ? completa.url : actual.vista || undefined} alt={actual.nombre} />
      {imagenes.length > 1 && (
        <>
          <button type="button" className="izq" onClick={() => otra(-1)} aria-label="Imagen anterior"><ChevronLeft size={26} /></button>
          <button type="button" className="der" onClick={() => otra(1)} aria-label="Imagen siguiente"><ChevronRight size={26} /></button>
        </>
      )}
    </div>,
    document.body,
  );
}
