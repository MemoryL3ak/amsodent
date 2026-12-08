import { ArrowRight, CheckCircle2, Mail, MessageCircle, Phone } from "lucide-react";
import { NOMBRE_RESULTADO, pasoDe, pasosDe, num, siguientePaso } from "./comun";

/* ── Embudo del flujo de campaña (2026-12-03) ────────────────────────────────
   Los tres pasos en fila, con flechas: cuántos contactos siguen en curso en
   cada uno y cuántos respondieron ahí; a la derecha, el resultado total.
   Cada tarjeta filtra la tabla de abajo (otro clic quita el filtro). Las
   cuatro tarjetas van siempre en una fila; en pantallas angostas se apilan. */

const ICONOS = { mailing: Mail, whatsapp: MessageCircle, llamada: Phone };

export default function EmbudoPasos({ embudo, campana, paso, estado, onPaso, onRespondieron }) {
  const e = embudo || { pasos: {}, por_resultado: {} };
  const dias = (n) => `${n} día${Number(n) === 1 ? "" : "s"}`;
  // (2026-12-08) Solo los pasos de la ruta de esta campaña, en su orden.
  const pasos = pasosDe(campana).map(pasoDe);
  const sub = {
    mailing: `Espera la respuesta del correo ${dias(campana?.dias_mailing ?? 3)}`,
    whatsapp: e.whatsapp_por_escribir > 0 ? `${num(e.whatsapp_por_escribir)} por escribir · luego espera ${dias(campana?.dias_whatsapp ?? 2)}` : `Tras escribirle, espera ${dias(campana?.dias_whatsapp ?? 2)}`,
    llamada: siguientePaso("llamada", pasosDe(campana)) ? "Se llama; quien no contesta sigue al paso siguiente" : "Se llama y se registra el resultado",
  };
  const columnas = [...pasos.map(() => "minmax(0,1fr) auto"), "minmax(0,1fr)"].join(" ");
  const cerrados = Object.entries(e.por_resultado || {}).sort((a, b) => b[1] - a[1]);
  const viendoRespondieron = estado === "respondio" && !paso;

  return (
    <div className="fc-embudo" role="group" aria-label="Embudo de la campaña: filtra los contactos por paso" style={{ "--fc-cols": columnas }}>
      {pasos.map((p, i) => {
        const Icono = ICONOS[p.clave];
        const d = e.pasos?.[p.clave] || { en_curso: 0, respondieron: 0 };
        const activo = paso === p.clave;
        return [
          <button
            key={p.clave}
            type="button"
            className={`fc-paso${activo ? " activo" : ""}`}
            style={{ "--fc-color": p.color, "--fc-bg": p.bg }}
            aria-pressed={activo}
            onClick={() => onPaso(activo ? "" : p.clave)}
            title={activo ? "Quitar el filtro por paso" : `Ver los contactos del paso ${p.nombre}`}
          >
            <span className="fc-paso-titulo"><Icono size={14} style={{ flexShrink: 0 }} /> {i + 1}. {p.nombre}</span>
            <span className="fc-paso-n">{num(d.en_curso)}<small>en curso</small></span>
            <span className="fc-paso-sub"><b style={{ color: "#15803d" }}>{num(d.respondieron)}</b> respondi{d.respondieron === 1 ? "ó" : "eron"} aquí · {sub[p.clave]}</span>
          </button>,
          <span key={`${p.clave}-flecha`} className="fc-flecha" aria-hidden="true"><ArrowRight size={18} /></span>,
        ];
      })}
      <button
        type="button"
        className={`fc-paso${viendoRespondieron ? " activo" : ""}`}
        style={{ "--fc-color": "#15803d", "--fc-bg": "#f0fdf4" }}
        aria-pressed={viendoRespondieron}
        onClick={onRespondieron}
        title={viendoRespondieron ? "Volver a los contactos en curso" : "Ver a quienes respondieron"}
      >
        <span className="fc-paso-titulo"><CheckCircle2 size={14} style={{ flexShrink: 0 }} /> Respondieron</span>
        <span className="fc-paso-n">{num(e.respondieron)}<small>{e.tasa_respuesta == null ? `de ${num(e.total)}` : `· ${e.tasa_respuesta} % de respuesta`}</small></span>
        <span className="fc-paso-sub">
          {e.cerrados > 0
            ? <>{num(e.cerrados)} cerrado{e.cerrados === 1 ? "" : "s"} sin respuesta: {cerrados.map(([k, n]) => `${(NOMBRE_RESULTADO[k] || k).toLowerCase()} ${num(n)}`).join(", ")}</>
            : `De ${num(e.total)} contacto${e.total === 1 ? "" : "s"}; ninguno cerrado sin respuesta`}
        </span>
      </button>
    </div>
  );
}
