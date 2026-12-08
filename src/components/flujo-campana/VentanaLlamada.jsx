import { useState } from "react";
import { Loader2, Phone } from "lucide-react";
import { Ventana } from "./Piezas";
import { RESULTADOS_LLAMADA, pasoDe } from "./comun";

/* ── Registrar el resultado de una llamada (2026-12-03) ──────────────────────
   Último paso del flujo: se llama a la persona (el teléfono es un enlace
   `tel:`) y se anota cómo resultó, con una nota opcional. «Interesado» cuenta
   como que respondió; los otros tres resultados cierran el contacto. */

const etiqueta = { fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".4px", color: "var(--text-muted)", display: "block", marginBottom: 5 };

/* (2026-12-08) `siguiente`: el paso que sigue a la Llamada en la ruta de la
   campaña (p. ej. Llamada → WhatsApp). Con él, «No contesta» no cierra: pasa ahí. */
export default function VentanaLlamada({ contacto, siguiente = null, onCerrar, onGuardar }) {
  const [resultado, setResultado] = useState("");
  const [nota, setNota] = useState("");
  const [guardando, setGuardando] = useState(false);

  async function guardar() {
    if (!resultado || guardando) return;
    setGuardando(true);
    const ok = await onGuardar({ resultado, nota: nota.trim() });
    // Si se guardó, la ventana ya la cerró quien la abrió.
    if (!ok) setGuardando(false);
  }

  return (
    <Ventana
      titulo={`Llamada a ${contacto.nombre || contacto.email}`}
      Icono={Phone}
      ancho={520}
      onCerrar={onCerrar}
      bloqueada={guardando}
      pie={
        <>
          <button type="button" className="btn btn-secondary" onClick={onCerrar} disabled={guardando}>Cancelar</button>
          <button type="button" className="btn btn-primary" onClick={guardar} disabled={!resultado || guardando} title={resultado ? "" : "Elige cómo resultó la llamada"} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            {guardando ? <Loader2 size={14} className="spin" /> : null} Guardar resultado
          </button>
        </>
      }
    >
      <div style={{ display: "flex", gap: "6px 14px", flexWrap: "wrap", alignItems: "center", fontSize: 13 }}>
        {contacto.telefono_whatsapp ? (
          <a href={`tel:+${contacto.telefono_whatsapp}`} className="btn btn-secondary btn-sm" style={{ display: "inline-flex", alignItems: "center", gap: 6, textDecoration: "none" }} title="Llamar desde este equipo">
            <Phone size={14} /> {contacto.telefono || `+${contacto.telefono_whatsapp}`}
          </a>
        ) : (
          <span style={{ color: "#b45309", fontWeight: 600 }}>Sin teléfono utilizable: corrígelo en el detalle del contacto.</span>
        )}
        <span style={{ color: "var(--text-soft)", overflowWrap: "anywhere", minWidth: 0 }}>{contacto.email}</span>
      </div>

      <div>
        <span style={etiqueta}>¿Cómo resultó?</span>
        <div className="fc-pildoras" role="radiogroup" aria-label="Resultado de la llamada">
          {RESULTADOS_LLAMADA.map((r) => (
            <button key={r.clave} type="button" role="radio" aria-checked={resultado === r.clave} className={`fc-pildora${resultado === r.clave ? " activo" : ""}`} style={{ "--fc-color": r.color, "--fc-bg": r.bg }} onClick={() => setResultado(r.clave)} disabled={guardando}>
              <b>{r.nombre}</b>
              <span>{r.clave === "no_contesta" && siguiente ? `Pasa a ${pasoDe(siguiente).nombre}` : r.ayuda}</span>
            </button>
          ))}
        </div>
      </div>

      <label>
        <span style={etiqueta}>Nota (opcional)</span>
        <textarea className="input" rows={3} value={nota} onChange={(e) => setNota(e.target.value.slice(0, 1000))} disabled={guardando} placeholder="Ej.: pidió que le envíen la lista de precios; volver a llamar el lunes." style={{ width: "100%", resize: "vertical", minHeight: 70, fontSize: 13.5, lineHeight: 1.5 }} />
      </label>
    </Ventana>
  );
}
