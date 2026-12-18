import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowRight, Mail, MessageCircle, Phone, Plus, RefreshCw, Trash2, Workflow } from "lucide-react";
import { api } from "../lib/api";
import ConfirmModal from "./ConfirmModal";
import DetalleCampana from "./flujo-campana/DetalleCampana";
import FormularioCampana from "./flujo-campana/FormularioCampana";
import { Aviso, EstilosFlujo } from "./flujo-campana/Piezas";
import { fechaHora, nombreRuta, num, pasoDe, pasosDe, usuarioCorto } from "./flujo-campana/comun";

/* ── Flujo de campaña: Mailing → WhatsApp → Llamada (2026-12-03) ─────────────
   Pedido de Ariel: «Generar flujo de campaña tomando como punto de partida el
   "Mailing". En el caso de que no exista una respuesta, ellos deban pasar al
   siguiente step de "WhatsApp", luego si no existe interacción, pasar al
   siguiente step de "Llamada".»

   Pestaña «Flujo de campaña» de Comunidad. Sobre un mailing ya enviado se
   arma una campaña de seguimiento, con un contacto por destinatario:
     1. Mailing  → se espera la respuesta del correo unos días.
     2. WhatsApp → a quien no respondió se le escribe (el chat se abre con el
                   mensaje de la campaña ya escrito) y se marca como enviado.
     3. Llamada  → a quien tampoco interactuó se le llama y se registra el
                   resultado.
   Aquí va la lista de campañas (tabla paginada con su mini-embudo) y, al
   abrir una, su embudo y la bandeja de contactos (flujo-campana/
   DetalleCampana.jsx). (2026-12-17) Cuando ya no queda nadie en curso la
   lista dice «Ciclo terminado» y cuántos faltan por asignar a un ejecutivo. La plataforma no envía WhatsApp ni llama: deja el
   enlace listo y registra cada gestión. El avance entre pasos lo calcula el
   servidor al abrir la campaña (backend/src/comunidad/campanas-flujo.ts).

   `pedido` llega desde el historial de la pestaña Mailing: { campana_id }
   abre esa campaña; { envio_id } abre «Nueva campaña» con ese mailing. */

const POR_PAGINA = 12;
const ICONOS = { mailing: Mail, whatsapp: MessageCircle, llamada: Phone };

function MiniEmbudo({ embudo, campana }) {
  return (
    <span className="fc-mini" aria-label="Contactos en curso por paso" title={`Ruta: ${nombreRuta(pasosDe(campana))}`}>
      {pasosDe(campana).map(pasoDe).map((p, i) => {
        const Icono = ICONOS[p.clave];
        const n = embudo?.pasos?.[p.clave]?.en_curso || 0;
        return [
          i > 0 ? <ArrowRight key={`${p.clave}-f`} size={11} style={{ color: "var(--text-muted)" }} aria-hidden="true" /> : null,
          <span key={p.clave} style={{ background: n ? p.bg : "var(--neutral-bg)", color: n ? p.color : "var(--text-muted)" }} title={`${p.nombre}: ${num(n)} en curso`}>
            <Icono size={11} /> {num(n)}
          </span>,
        ];
      })}
    </span>
  );
}

export default function FlujoCampana({ setToast, pedido = null, onPedidoAtendido }) {
  const [lista, setLista] = useState(null); // { listo, mensaje, campanas }
  const [envios, setEnvios] = useState([]);
  const [cargando, setCargando] = useState(false);
  const [abierta, setAbierta] = useState(null); // id de la campaña que se está viendo
  const [recienCreada, setRecienCreada] = useState(null); // la respuesta de crearla: ya trae la campaña leída
  const [nueva, setNueva] = useState(null); // { envio_id } mientras está abierta la ventana «Nueva campaña»
  const [aEliminar, setAEliminar] = useState(null);
  const [pagina, setPagina] = useState(1);

  // Estable (sin dependencias): DetalleCampana la recibe como `onCambio` y recarga si cambia de identidad.
  const cargar = useCallback(async () => {
    setCargando(true);
    try {
      const [campanas, mailings] = await Promise.all([
        api.get("/comunidad/campanas"),
        api.get("/comunidad/mailing/envios").catch(() => null),
      ]);
      setLista({ campanas: [], ...campanas });
      setEnvios(Array.isArray(mailings?.envios) ? mailings.envios : []);
    } catch (e) {
      setLista({ listo: true, error: e?.message || "No se pudieron leer las campañas.", campanas: [] });
    } finally {
      setCargando(false);
    }
  }, []);
  useEffect(() => { cargar(); }, [cargar]);

  // Lo que pidió la pestaña Mailing: abrir la campaña de un envío, o crearla.
  useEffect(() => {
    if (!pedido || !lista) return;
    const existente = pedido.campana_id || (lista.campanas || []).find((c) => Number(c.envio_id) === Number(pedido.envio_id))?.id;
    if (existente) { setNueva(null); setAbierta(Number(existente)); }
    else if (pedido.envio_id && lista.listo !== false) { setAbierta(null); setNueva({ envio_id: Number(pedido.envio_id) }); }
    onPedidoAtendido?.();
  }, [pedido, lista, onPedidoAtendido]);

  const campanas = useMemo(() => lista?.campanas || [], [lista]);
  // Mailings que pueden partir una campaña: ya despachados, con correos enviados y sin flujo todavía.
  const enviosLibres = useMemo(() => {
    const conFlujo = new Set(campanas.map((c) => Number(c.envio_id)));
    return envios.filter((e) => e.estado !== "enviando" && Number(e.enviados) > 0 && !conFlujo.has(Number(e.id)));
  }, [envios, campanas]);

  const paginas = Math.max(1, Math.ceil(campanas.length / POR_PAGINA));
  const paginaActual = Math.min(pagina, paginas);
  const enPagina = campanas.slice((paginaActual - 1) * POR_PAGINA, paginaActual * POR_PAGINA);

  async function eliminar() {
    const c = aEliminar;
    setAEliminar(null);
    if (!c) return;
    try {
      await api.delete(`/comunidad/campanas/${c.id}`);
      setToast?.({ type: "success", message: "Campaña eliminada. El mailing y sus aperturas siguen en la pestaña «Mailing»." });
      cargar();
    } catch (e) {
      setToast?.({ type: "error", message: e?.message || "No se pudo eliminar la campaña." });
    }
  }

  if (abierta) {
    return (
      <div className="flujo-campana">
        <EstilosFlujo />
        <DetalleCampana key={abierta} id={abierta} inicial={recienCreada} setToast={setToast} onVolver={() => { setAbierta(null); setRecienCreada(null); }} onCambio={cargar} />
      </div>
    );
  }

  const sinMigracion = lista?.listo === false;

  return (
    <div className="flujo-campana">
      <EstilosFlujo />
      <ConfirmModal
        open={!!aEliminar}
        title="Eliminar la campaña"
        message={aEliminar ? `¿Eliminar «${aEliminar.nombre}» con el seguimiento de sus ${num(aEliminar.embudo?.total)} contacto(s)? Se pierde el historial de WhatsApp y llamadas; el mailing y sus aperturas no se tocan. No se puede deshacer.` : ""}
        confirmText="Eliminar"
        confirmTone="danger"
        onConfirm={eliminar}
        onCancel={() => setAEliminar(null)}
      />
      {nueva && (
        <FormularioCampana
          envios={enviosLibres}
          envioInicial={nueva.envio_id || null}
          onCerrar={() => setNueva(null)}
          onGuardada={(r) => { setNueva(null); cargar(); if (r?.campana?.id) { setRecienCreada(r); setAbierta(Number(r.campana.id)); } }}
          setToast={setToast}
        />
      )}

      <div style={{ display: "flex", justifyContent: "space-between", gap: "8px 14px", flexWrap: "wrap", alignItems: "flex-start", marginBottom: 12 }}>
        <div style={{ flex: "1 1 420px", minWidth: 0, fontSize: 12.5, color: "var(--text-soft)", lineHeight: 1.55 }}>
          <b style={{ color: "var(--text)", fontSize: 13.5, display: "inline-flex", alignItems: "center", gap: 7 }}><Workflow size={15} style={{ color: "var(--primary-dark)" }} /> Seguimiento de un mailing en tres pasos</b>
          <div>
            Parte de un <b>Mailing</b> ya enviado. Quien no responde el correo pasa a <b>WhatsApp</b>; quien no interactúa por WhatsApp pasa a <b>Llamada</b>. El paso cambia solo al vencer los días de espera de cada campaña.
          </div>
        </div>
        <div className="btn-row" style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          <button type="button" className="btn btn-ghost btn-sm" onClick={cargar} disabled={cargando} title="Actualizar" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <RefreshCw size={14} style={cargando ? { opacity: 0.4 } : undefined} /> Actualizar
          </button>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setNueva({})} disabled={!lista || sinMigracion} title={sinMigracion ? "Falta aplicar la migración del flujo de campaña" : "Armar el seguimiento de un mailing ya enviado"} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <Plus size={14} /> Nueva campaña
          </button>
        </div>
      </div>

      {sinMigracion && <div style={{ marginBottom: 12 }}><Aviso>{lista.mensaje || "Falta aplicar la migración 20261203_campanas_flujo.sql en Supabase."}</Aviso></div>}
      {lista?.error && <div style={{ marginBottom: 12 }}><Aviso tipo="error">{lista.error}</Aviso></div>}

      <div className="table-wrap">
        <table className="data-table tabla-compacta tabla-texto fc-tabla-campanas" style={{ width: "100%", minWidth: 880, tableLayout: "fixed", fontSize: 12.5 }}>
          <thead>
            <tr>
              <th style={{ textAlign: "left" }}>Campaña</th>
              <th style={{ textAlign: "left", width: "24%" }}>Mailing de origen</th>
              <th style={{ textAlign: "right", width: 84 }}>Contactos</th>
              <th style={{ textAlign: "left", width: 172 }}>En curso por paso</th>
              <th style={{ textAlign: "right", width: 112 }}>Respondieron</th>
              <th style={{ textAlign: "left", width: 86 }}>Estado</th>
              <th style={{ width: 96 }} />
            </tr>
          </thead>
          <tbody>
            {!lista && <tr><td colSpan={7} style={{ textAlign: "center", padding: 26, color: "var(--text-muted)" }}>Cargando…</td></tr>}
            {lista && campanas.length === 0 && (
              <tr><td colSpan={7} style={{ textAlign: "center", padding: 26, color: "var(--text-muted)" }}>
                {sinMigracion
                  ? "El flujo de campaña estará disponible cuando se aplique la migración."
                  : lista.error
                    ? "No se pudieron leer las campañas."
                    : enviosLibres.length > 0
                      ? "Todavía no hay campañas. «Nueva campaña» arma el seguimiento de un mailing ya enviado."
                      : "Todavía no hay campañas. Primero envía un mailing desde la pestaña «Mailing»: el flujo parte de ahí."}
              </td></tr>
            )}
            {enPagina.map((c) => {
              const e = c.embudo || {};
              return (
                <tr key={c.id} onClick={() => setAbierta(c.id)} style={{ cursor: "pointer" }} title="Abrir la campaña">
                  <td>
                    <div style={{ fontWeight: 600, fontSize: 13, overflowWrap: "anywhere" }}>{c.nombre}</div>
                    <div style={{ fontSize: 11, color: "var(--text-muted)", overflowWrap: "anywhere" }}>Creada el {fechaHora(c.created_at)}{c.creado_por ? ` · ${usuarioCorto(c.creado_por)}` : ""}</div>
                  </td>
                  <td>
                    <div style={{ overflowWrap: "anywhere" }}>{c.envio?.asunto || `Envío ${c.envio_id}`}</div>
                    <div style={{ fontSize: 11, color: "var(--text-muted)" }}>{c.envio?.creado_at ? fechaHora(c.envio.creado_at) : ""}</div>
                  </td>
                  <td style={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>
                    <b>{num(e.total)}</b>
                    {e.cerrados > 0 ? <div style={{ fontSize: 11, color: "var(--text-muted)" }}>{num(e.cerrados)} cerrado{e.cerrados === 1 ? "" : "s"}</div> : null}
                  </td>
                  <td>
                    <MiniEmbudo embudo={e} campana={c} />
                    {e.whatsapp_por_escribir > 0 && c.estado !== "cerrada" ? (
                      c.whatsapp_auto
                        ? <div style={{ fontSize: 11, color: "#15803d", fontWeight: 600, marginTop: 2 }} title="La plataforma les escribe sola desde el número de campañas">{num(e.whatsapp_por_escribir)} por enviar (automático)</div>
                        : <div style={{ fontSize: 11, color: "#b45309", fontWeight: 600, marginTop: 2 }}>{num(e.whatsapp_por_escribir)} por escribir</div>
                    ) : null}
                  </td>
                  <td style={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>
                    <b style={{ color: e.respondieron ? "#15803d" : undefined }}>{num(e.respondieron)}</b>{e.tasa_respuesta != null ? ` · ${e.tasa_respuesta} %` : ""}
                    {/* (2026-12-17) Cuántos ya tienen ejecutivo, o cuántos de los que respondieron faltan por asignar. */}
                    {e.respondieron_sin_asignar > 0 && e.terminado
                      ? <div style={{ fontSize: 11, color: "#5b21b6", fontWeight: 600 }}>{num(e.respondieron_sin_asignar)} por asignar</div>
                      : e.asignados > 0 ? <div style={{ fontSize: 11, color: "var(--text-muted)" }}>{num(e.asignados)} con ejecutivo</div> : null}
                  </td>
                  <td>
                    <span className={`badge ${c.estado === "cerrada" ? "badge-neutral" : "badge-success"}`}>{c.estado === "cerrada" ? "Cerrada" : "Activa"}</span>
                    {e.terminado && c.estado !== "cerrada" ? <div style={{ fontSize: 11, color: "#5b21b6", fontWeight: 600, marginTop: 2 }} title="Ya no queda nadie en curso: toca asignar a los que respondieron">Ciclo terminado</div> : null}
                  </td>
                  <td>
                    <div style={{ display: "flex", gap: 4, justifyContent: "flex-end", alignItems: "center" }}>
                      <button type="button" className="fc-btn" onClick={(ev) => { ev.stopPropagation(); setAbierta(c.id); }}>Abrir</button>
                      <button type="button" className="fc-btn fc-icono" onClick={(ev) => { ev.stopPropagation(); setAEliminar(c); }} title="Eliminar la campaña" aria-label={`Eliminar la campaña ${c.nombre}`} style={{ color: "#b91c1c" }}><Trash2 size={13} /></button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {campanas.length > POR_PAGINA && (
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap", padding: "10px 4px", fontSize: 12.5, color: "var(--text-soft)" }}>
          <span>{(paginaActual - 1) * POR_PAGINA + 1}–{Math.min(paginaActual * POR_PAGINA, campanas.length)} de {num(campanas.length)}</span>
          <span style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
            <button type="button" className="btn btn-secondary btn-sm" disabled={paginaActual <= 1} onClick={() => setPagina(paginaActual - 1)}>Anterior</button>
            <span>Página {paginaActual} de {paginas}</span>
            <button type="button" className="btn btn-secondary btn-sm" disabled={paginaActual >= paginas} onClick={() => setPagina(paginaActual + 1)}>Siguiente</button>
          </span>
        </div>
      )}
    </div>
  );
}
