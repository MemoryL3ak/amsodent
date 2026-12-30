import { Download, ExternalLink, FileText, Trash2, X } from "lucide-react";
import { pesoTexto } from "../../lib/audiovisual";

/* Imágenes en grilla y, debajo, los archivos y enlaces. La usan el día y la
   ventana de la actividad. Los que traen `pendiente` todavía no se suben: se
   ven, pero no se abren ni se descargan. Sin `borrar`, los ya guardados no
   llevan botón de eliminar. */
export default function ListaArchivos({ archivos, ocupado, borrar = true, onVer, onDescargar, onQuitar }) {
  const imagenes = archivos.filter((a) => a.clase === "imagen");
  const otros = archivos.filter((a) => a.clase !== "imagen");
  const quitar = (a) => ({
    type: "button",
    onClick: () => onQuitar(a),
    disabled: ocupado,
    title: a.pendiente ? "Quitar" : "Eliminar",
    "aria-label": `${a.pendiente ? "Quitar" : "Eliminar"} ${a.nombre}`,
  });

  return (
    <>
      {imagenes.length > 0 && (
        <ul className="av-imagenes">
          {imagenes.map((a) => (
            <li key={a.id} className={a.pendiente ? "pendiente" : ""}>
              <button type="button" onClick={() => onVer(a.id)} disabled={a.pendiente} title={a.nombre} aria-label={a.pendiente ? `${a.nombre}, por subir` : `Ver ${a.nombre}`}>{a.vista ? <img src={a.vista} alt="" loading="lazy" /> : <FileText size={22} />}</button>
              {a.pendiente && <span className="av-por-subir">Por subir</span>}
              {(a.pendiente || borrar) && <button {...quitar(a)} className="av-quitar">{a.pendiente ? <X size={14} /> : <Trash2 size={13} />}</button>}
            </li>
          ))}
        </ul>
      )}
      {otros.length > 0 && (
        <ul className="av-otros">
          {otros.map((a) => (
            <li key={a.id}>
              {a.pendiente ? (
                <span className="av-otro-pendiente">{a.clase === "enlace" ? <ExternalLink size={14} /> : <FileText size={14} />} <span>{a.nombre}</span></span>
              ) : a.clase === "enlace" ? (
                <a href={a.url} target="_blank" rel="noopener noreferrer"><ExternalLink size={14} /> <span>{a.nombre}</span></a>
              ) : (
                <button type="button" onClick={() => onDescargar(a)}><Download size={14} /> <span>{a.nombre}</span></button>
              )}
              <small>{[a.clase === "enlace" ? "Enlace" : pesoTexto(a.bytes), a.pendiente && (a.clase === "enlace" ? "por guardar" : "por subir")].filter(Boolean).join(" · ")}</small>
              {(a.pendiente || borrar) && <button {...quitar(a)} className="btn btn-ghost btn-sm av-icono">{a.pendiente ? <X size={14} /> : <Trash2 size={13} />}</button>}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
