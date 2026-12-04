import { useCallback, useEffect, useState } from "react";
import { Loader2, MessageCircle, Pause, Play, Send } from "lucide-react";
import { api } from "../../lib/api";
import { Aviso, Ventana } from "./Piezas";
import { fechaHora, num, usuarioCorto } from "./comun";

/* ── Flujo de campaña: WhatsApp automático (2026-12-03) ──────────────────────
   La plataforma envía el WhatsApp del paso 2 desde un número APARTE (no el
   del Chat Grupal), conectado por Green API. El envío es de a uno, con pausas
   al azar, solo en el horario de envío y con un tope diario: así WhatsApp no
   bloquea el número. Cuando la persona contesta, queda «Respondió» sola.
     · PanelWhatsapp   → estado del número y de la cola, y el interruptor del
                         envío automático de ESTA campaña.
     · VentanaWhatsapp → «Simular» (a quiénes, con qué mensaje y en cuántos
                         días) junto a la acción real: enviar a los marcados o
                         activar el envío automático. */

const sufijoDias = (n) => (n > 0 ? ` (≈ ${num(n)} día${n === 1 ? "" : "s"} de envío)` : "");

export function PanelWhatsapp({ campana, estado, cargando, ocupado, cerrada, onActivar, onPausar }) {
  if (!estado && cargando) return null;
  if (!estado) return null;
  if (!estado.configurado) {
    return (
      <div className="fc-wsp-panel fc-wsp-off">
        <MessageCircle size={15} style={{ flexShrink: 0, color: "var(--text-muted)" }} />
        <span>
          <b>WhatsApp automático sin configurar:</b> por ahora el WhatsApp se escribe a mano con el botón «WhatsApp» de cada fila. Para que lo envíe la plataforma hay que conectar un número de campañas (ver Centro de Ayuda › Comunidad).
        </span>
      </div>
    );
  }
  if (estado.listo === false) return <div style={{ marginBottom: 10 }}><Aviso>{estado.aviso}</Aviso></div>;
  const conectado = !!estado.conexion?.conectado;
  const activo = !!campana?.whatsapp_auto;
  return (
    <div className="fc-wsp-panel">
      <div className="fc-wsp-fila">
        <span className="fc-wsp-titulo"><MessageCircle size={15} /> WhatsApp automático</span>
        <span className="fc-chip" style={activo ? { background: "#dcfce7", color: "#15803d" } : { background: "#f1f5f9", color: "#475569" }} title={activo && campana.whatsapp_auto_at ? `Activado el ${fechaHora(campana.whatsapp_auto_at)}${campana.whatsapp_auto_por ? ` por ${usuarioCorto(campana.whatsapp_auto_por)}` : ""}` : "Solo salen los que se marquen y se envíen a mano"}>
          {activo ? "Activo en esta campaña" : "Apagado en esta campaña"}
        </span>
        <span className="fc-wsp-dato" title={estado.conexion?.texto || ""}>
          <i className="fc-punto" style={{ background: conectado ? "#16a34a" : "#dc2626" }} />
          {conectado ? "Número conectado" : "Número sin conexión"}
        </span>
        <span className="fc-wsp-dato" title="Mensajes enviados hoy por el número de campañas, de todas las campañas">Hoy {num(estado.enviados_hoy)} de {num(estado.tope_diario)}</span>
        <span className="fc-wsp-dato" title="Mensajes esperando su turno, de todas las campañas">{num(estado.en_cola)} en cola{sufijoDias(estado.dias_estimados)}</span>
        <span className="fc-wsp-dato" title={`Pausa al azar de ${estado.pausa_seg?.[0]} a ${estado.pausa_seg?.[1]} segundos entre mensajes; máximo ${estado.dias_seguidos} días seguidos`}>{estado.horario}</span>
        <span style={{ flex: "1 1 auto" }} />
        {activo ? (
          <button type="button" className="btn btn-secondary btn-sm" disabled={ocupado} onClick={onPausar} title="Deja de enviar solo; lo que esperaba en la cola de esta campaña vuelve a quedar para escribir a mano" style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
            <Pause size={13} /> Pausar
          </button>
        ) : (
          <button type="button" className="btn btn-primary btn-sm" disabled={ocupado || cerrada} onClick={onActivar} title={cerrada ? "La campaña está cerrada" : "Simula y luego activa: la plataforma le escribirá a cada persona que llegue al paso WhatsApp"} style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
            <Play size={13} /> Activar envío automático
          </button>
        )}
      </div>
      {estado.espera && Number(estado.en_cola) > 0 ? <div className="fc-wsp-espera">Ahora no sale: {estado.espera}</div> : null}
      {!conectado ? <div className="fc-wsp-espera">{estado.conexion?.texto}</div> : null}
      {!estado.webhook ? <div className="fc-wsp-espera">Falta WHATSAPP_CAMPANAS_WEBHOOK_SECRET: el envío funciona, pero las respuestas no se marcan solas.</div> : null}
    </div>
  );
}

/* `ids` = los marcados (enviar a esos); null = activar el envío automático de la campaña. */
export function VentanaWhatsapp({ campanaId, ids = null, onCerrar, onHecho, setToast }) {
  const automatico = !ids;
  const [sim, setSim] = useState(null);
  const [error, setError] = useState("");
  const [enviando, setEnviando] = useState(""); // '' | 'simular' | 'confirmar'

  const simular = useCallback(async () => {
    setEnviando("simular");
    setError("");
    try {
      setSim(await api.post(`/comunidad/campanas/${campanaId}/whatsapp/simular`, automatico ? {} : { ids }));
    } catch (e) {
      setSim(null);
      setError(e?.message || "No se pudo simular.");
    } finally {
      setEnviando("");
    }
  }, [campanaId, automatico, ids]);

  // La simulación corre sola al abrir: es el paso previo obligatorio.
  useEffect(() => { simular(); }, [simular]);

  async function confirmar() {
    setEnviando("confirmar");
    setError("");
    try {
      const r = automatico
        ? await api.post(`/comunidad/campanas/${campanaId}/whatsapp/automatico`, { activo: true })
        : await api.post(`/comunidad/campanas/${campanaId}/whatsapp/encolar`, { ids });
      setToast?.({
        type: "success",
        message: automatico
          ? `Envío automático activado${r?.encolados ? `: ${num(r.encolados)} contacto(s) a la cola` : ""}. Los que lleguen al paso WhatsApp se irán sumando solos.`
          : `${num(r?.encolados)} contacto(s) a la cola de WhatsApp${r?.omitidos_total ? ` · ${num(r.omitidos_total)} se saltaron` : ""}.`,
      });
      onHecho?.(r);
    } catch (e) {
      setError(e?.message || "No se pudo completar.");
      setEnviando("");
    }
  }

  const listo = !!sim && sim.listo !== false && sim.configurado;
  const puede = listo && !enviando && (automatico || sim.encolables > 0);
  const titulo = automatico ? "Activar el envío automático de WhatsApp" : `Enviar por WhatsApp a ${num(ids.length)} marcado${ids.length === 1 ? "" : "s"}`;

  return (
    <Ventana
      titulo={titulo}
      Icono={MessageCircle}
      ancho={600}
      onCerrar={onCerrar}
      bloqueada={enviando === "confirmar"}
      pie={
        <>
          <button type="button" className="btn btn-ghost" onClick={onCerrar} disabled={enviando === "confirmar"}>Cancelar</button>
          <button type="button" className="btn btn-secondary" onClick={simular} disabled={!!enviando} title="Muestra a quiénes y con qué mensaje. No envía nada." style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            {enviando === "simular" ? <Loader2 size={14} className="spin" /> : null} {sim ? "Simular de nuevo" : "1. Simular"}
          </button>
          <button type="button" className="btn btn-primary" onClick={confirmar} disabled={!puede} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            {enviando === "confirmar" ? <Loader2 size={14} className="spin" /> : automatico ? <Play size={14} /> : <Send size={14} />}
            {automatico ? "2. Activar" : `2. Enviar a ${num(sim?.encolables || 0)}`}
          </button>
        </>
      }
    >
      {error ? <Aviso tipo="error">{error}</Aviso> : null}
      {!sim && !error ? <div style={{ fontSize: 13, color: "var(--text-muted)" }}>Simulando…</div> : null}
      {sim && !sim.configurado ? <Aviso>{sim.aviso}</Aviso> : null}
      {sim && sim.configurado && sim.listo === false ? <Aviso>{sim.aviso}</Aviso> : null}
      {listo ? (
        <>
          <div style={{ fontSize: 13, lineHeight: 1.55 }}>
            {automatico ? (
              <>
                Al activarlo, la plataforma le escribe sola a cada persona que esté o llegue al paso WhatsApp.{" "}
                <b>Ahora entrarían {num(sim.encolables)}</b> a la cola; los demás se suman a medida que venza su plazo del correo.
              </>
            ) : (
              <>
                <b>{num(sim.encolables)} de {num(ids.length)}</b> marcado{ids.length === 1 ? "" : "s"} entra{sim.encolables === 1 ? "" : "n"} a la cola.
              </>
            )}{" "}
            Salen de a uno desde el número de campañas, {sim.horario}, con una pausa al azar de {sim.pausa_seg?.[0]} a {sim.pausa_seg?.[1]} segundos y hasta {num(sim.tope_diario)} al día
            {sim.ya_en_cola ? ` (ya hay ${num(sim.ya_en_cola)} esperando antes)` : ""}
            {sim.dias_estimados ? `: la cola completa tarda ≈ ${num(sim.dias_estimados)} día${sim.dias_estimados === 1 ? "" : "s"} de envío.` : "."}
          </div>
          {sim.conexion && !sim.conexion.conectado ? <Aviso>{sim.conexion.texto} Mientras tanto la cola espera.</Aviso> : null}
          {sim.ejemplos?.length ? (
            <div>
              <div style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".4px", color: "var(--text-muted)", marginBottom: 6 }}>Así le llega a {sim.ejemplos.length === 1 ? "esta persona" : `las primeras ${sim.ejemplos.length}`}</div>
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {sim.ejemplos.map((e, i) => (
                  <div key={i} style={{ fontSize: 12.5 }}>
                    <div style={{ color: "var(--text-soft)", marginBottom: 3 }}><b>{e.nombre}</b> · {e.numero}</div>
                    <div style={{ background: "#dcfce7", border: "1px solid #bbf7d0", borderRadius: "10px 10px 10px 2px", padding: "7px 10px", color: "#14532d", whiteSpace: "pre-wrap", overflowWrap: "anywhere", lineHeight: 1.5 }}>{e.mensaje}</div>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
          {sim.omitidos?.length ? (
            <div>
              <div style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".4px", color: "var(--text-muted)", marginBottom: 6 }}>No entran ({num(sim.omitidos_total)})</div>
              <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12.5, color: "var(--text-soft)", lineHeight: 1.55 }}>
                {sim.omitidos.slice(0, 6).map((o) => <li key={o.motivo}>{num(o.cantidad)} · {o.motivo}</li>)}
              </ul>
            </div>
          ) : null}
          <div style={{ fontSize: 12, color: "var(--text-muted)", lineHeight: 1.5 }}>
            Si la persona contesta, queda «Respondió» y le llega un aviso a quien creó la campaña. Si responde BAJA, no se le escribe más. Quien no tiene WhatsApp pasa directo a Llamada.
          </div>
        </>
      ) : null}
    </Ventana>
  );
}
