import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, BarChart3, CheckCheck, ChevronDown, ChevronRight, Flag, ListChecks, Loader2, Lock, LockOpen, MessageCircle, Pencil, Phone, RefreshCw, Reply, RotateCcw, Send, Trash2, UserPlus, X } from "lucide-react";
import { api } from "../../lib/api";
import ConfirmModal from "../ConfirmModal";
import BotonLimpiarFiltros from "../BotonLimpiarFiltros";
import DropdownSelect from "../ui/DropdownSelect";
import EmbudoPasos from "./EmbudoPasos";
import FormularioCampana from "./FormularioCampana";
import VentanaLlamada from "./VentanaLlamada";
import VentanaAsignar from "./VentanaAsignar";
import ResultadosCampana from "./ResultadosCampana";
import DetalleContacto from "./DetalleContacto";
import { Aviso, ChipEstado, ChipPaso } from "./Piezas";
import { PanelWhatsapp, VentanaWhatsapp } from "./PanelWhatsapp";
import { ESTADOS_CONTACTO, ESTADO_WSP, NOMBRE_ACCION, esperaDe, fechaCorta, fechaHora, haceCuanto, nombreCorto, nombreRuta, num, pasoDe, pasosDe, seguimientoDe, siguientePaso, sinTildes, usuarioCorto } from "./comun";

/* ── Una campaña: embudo y bandeja de contactos (2026-12-03) ─────────────────
   Arriba, el embudo de los tres pasos (Mailing → WhatsApp → Llamada), que
   además filtra por paso. Abajo, la tabla paginada de contactos con sus
   acciones según el paso:
     · Mailing  → «Respondió» o «Pasar al siguiente» (si no, pasa solo a
                  WhatsApp al vencer los días de espera).
     · WhatsApp → «WhatsApp» abre el chat con el mensaje escrito y pregunta si
                  se envió; al marcarlo corre el plazo para pasar a Llamada.
                  Con el número de campañas conectado (Green API), la
                  plataforma lo envía sola: a los marcados («Enviar por
                  WhatsApp») o a todos con el envío automático activo
                  (PanelWhatsapp.jsx), y la respuesta marca «Respondió».
     · Llamada  → «Llamada» abre la ventana para registrar el resultado.
   Marcando filas, las mismas gestiones se aplican en lote. La fila se
   despliega para ver el historial, agregar una nota o corregir el teléfono.
   Abrir la campaña (o «Actualizar») aplica el avance automático.

   (2026-12-17) Fin del ciclo, pedido de Ariel: «Cuando finaliza el ciclo de
   campaña (Mailing, wsp, llamada, etc), debe dar la opción de asignar a
   ejecutivo. Debe levantar una alerta/notificación. Generar propuesta de
   embudo de campaña/resultados.»
     · Quien ya salió del flujo (respondió o se cerró) se puede «Asignar» a un
       ejecutivo, por fila o en lote (VentanaAsignar.jsx); al ejecutivo le
       llega el aviso y lo ve en «Contactos de campaña».
     · Cuando no queda nadie en curso, la franja «Ciclo terminado» ofrece
       asignar a los que respondieron (y el servidor avisa en la campana).
     · La pestaña «Resultados» muestra el embudo (ResultadosCampana.jsx). */

const POR_PAGINA = 12;
const ORDEN_PASO = { mailing: 0, whatsapp: 1, llamada: 2 };

// `inicial`: la campaña ya leída (la respuesta de crearla), para no pedirla de nuevo al abrir.
// `setToast` y `onCambio` deben ser estables: si cambian de identidad, la campaña se vuelve a leer.
export default function DetalleCampana({ id, inicial = null, setToast, onVolver, onCambio }) {
  const [datos, setDatos] = useState(() => (inicial?.campana && Number(inicial.campana.id) === Number(id) ? inicial : null));
  const yaLeida = useRef(!!datos);
  const [error, setError] = useState("");
  const [cargando, setCargando] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [fPaso, setFPaso] = useState("");
  const [fEstado, setFEstado] = useState("en_curso");
  const [buscar, setBuscar] = useState("");
  const [pagina, setPagina] = useState(1);
  const [marcadas, setMarcadas] = useState(() => new Set());
  const [abierto, setAbierto] = useState(null);
  const [llamada, setLlamada] = useState(null); // contacto al que se le registra la llamada
  const [wspAbierto, setWspAbierto] = useState(null); // contacto cuyo chat se acaba de abrir
  const [editando, setEditando] = useState(false);
  const [eliminando, setEliminando] = useState(false);
  // (2026-12-10) Lectura de las respuestas por correo en contacto@: resultado de la última revisión a mano.
  const [revisando, setRevisando] = useState(false);
  const [revision, setRevision] = useState(null);
  // (2026-12-03) WhatsApp automático: estado del número y de la cola; ventana Simular → Enviar/Activar.
  const [wsp, setWsp] = useState(null);
  const [cargandoWsp, setCargandoWsp] = useState(false);
  const [ventanaWsp, setVentanaWsp] = useState(null); // { ids: number[] | null }
  const [pausando, setPausando] = useState(false);
  // (2026-12-17) Fin del ciclo: asignar a ejecutivo y embudo de resultados.
  const [vista, setVista] = useState("seguimiento"); // 'seguimiento' | 'resultados'
  const [asignando, setAsignando] = useState(null); // contactos a los que se les elige ejecutivo
  const [equipo, setEquipo] = useState({ ejecutivos: [], cargando: true, error: "" });
  const [fEjecutivo, setFEjecutivo] = useState(""); // '' | '__sin' | correo del ejecutivo

  useEffect(() => {
    let activo = true;
    api.get("/comunidad/campanas-ejecutivos")
      .then((r) => { if (activo) setEquipo({ ejecutivos: Array.isArray(r?.ejecutivos) ? r.ejecutivos : [], cargando: false, error: "" }); })
      .catch((e) => { if (activo) setEquipo({ ejecutivos: [], cargando: false, error: e?.message || "No se pudo leer el equipo comercial." }); });
    return () => { activo = false; };
  }, []);

  const cargarWsp = useCallback(async () => {
    setCargandoWsp(true);
    try {
      setWsp(await api.get("/comunidad/campanas-whatsapp/estado"));
    } catch {
      setWsp(null); // sin el estado, el panel no se muestra y el flujo sigue a mano
    } finally {
      setCargandoWsp(false);
    }
  }, []);
  useEffect(() => { cargarWsp(); }, [cargarWsp]);

  const cargar = useCallback(async (forzar = false) => {
    setCargando(true);
    try {
      const r = forzar ? await api.post(`/comunidad/campanas/${id}/avanzar`, {}) : await api.get(`/comunidad/campanas/${id}`);
      setDatos(r);
      setError("");
      if (forzar && r?.listo !== false) {
        setToast?.({ type: "success", message: r.avanzados > 0 ? `${num(r.avanzados)} contacto(s) avanzaron al paso siguiente.` : "La campaña está al día: nadie tenía que avanzar." });
        if (r.avanzados > 0) onCambio?.();
      }
    } catch (e) {
      setError(e?.message || "No se pudo leer la campaña.");
    } finally {
      setCargando(false);
    }
  }, [id, setToast, onCambio]);

  /* Lee ya el buzón de contacto@ (y el de quien envió el mailing) y marca «Respondió»
     a quien contestó el correo. La plataforma también lo hace sola cada 10 minutos. */
  const revisarRespuestas = useCallback(async () => {
    setRevisando(true);
    try {
      const r = await api.post(`/comunidad/campanas/${id}/revisar-respuestas`, {});
      setRevision(r);
      const n = r?.marcados?.length || 0;
      const fallaron = (r?.buzones || []).filter((b) => !b.ok);
      if (r?.configurado === false || (fallaron.length && fallaron.length === (r?.buzones || []).length)) {
        setToast?.({ type: "error", message: "No se pudo leer el buzón: mira el aviso sobre la tabla." });
      } else {
        setToast?.({ type: "success", message: n > 0 ? `${num(n)} contacto(s) respondieron el correo: quedan como «Respondió».` : "Nadie más respondió el correo por ahora." });
      }
      if (n > 0) {
        await cargar();
        onCambio?.();
      }
    } catch (e) {
      setToast?.({ type: "error", message: e?.message || "No se pudieron revisar las respuestas." });
    } finally {
      setRevisando(false);
    }
  }, [id, setToast, cargar, onCambio]);

  useEffect(() => {
    // Recién creada, la campaña viene leída: la primera lectura se ahorra.
    if (yaLeida.current) { yaLeida.current = false; return; }
    cargar();
  }, [cargar]);
  useEffect(() => { setPagina(1); }, [fPaso, fEstado, buscar, fEjecutivo]);

  const campana = datos?.campana || null;
  const cerrada = campana?.estado === "cerrada";
  const contactos = useMemo(() => datos?.contactos || [], [datos]);

  const filtrados = useMemo(() => {
    const q = sinTildes(buscar.trim());
    return contactos
      .filter((c) => {
        if (fPaso && c.paso !== fPaso) return false;
        if (fEstado && c.estado !== fEstado) return false;
        // «Sin ejecutivo» mira solo a quienes ya salieron del flujo: son los que se pueden asignar.
        if (fEjecutivo === "__sin" ? c.estado === "en_curso" || !!c.asignado_a : fEjecutivo && c.asignado_a !== fEjecutivo) return false;
        if (q && !sinTildes([c.nombre, c.email, c.telefono, c.telefono_whatsapp, c.nota, c.asignado_nombre].join(" ")).includes(q)) return false;
        return true;
      })
      .sort((a, b) => {
        // En curso primero; dentro, por paso y lo que lleva más tiempo esperando arriba.
        const ea = a.estado === "en_curso" ? 0 : 1;
        const eb = b.estado === "en_curso" ? 0 : 1;
        if (ea !== eb) return ea - eb;
        if (ea === 1) return String(b.updated_at || "").localeCompare(String(a.updated_at || ""));
        if (a.paso !== b.paso) return ORDEN_PASO[a.paso] - ORDEN_PASO[b.paso];
        // En WhatsApp, a quienes falta escribirles van antes que quienes ya esperan respuesta.
        const wa = a.paso === "whatsapp" && a.whatsapp_enviado_at ? 1 : 0;
        const wb = b.paso === "whatsapp" && b.whatsapp_enviado_at ? 1 : 0;
        if (wa !== wb) return wa - wb;
        return String(a.paso_desde || "").localeCompare(String(b.paso_desde || ""));
      });
  }, [contactos, fPaso, fEstado, buscar, fEjecutivo]);

  const paginas = Math.max(1, Math.ceil(filtrados.length / POR_PAGINA));
  const paginaActual = Math.min(pagina, paginas);
  const enPagina = filtrados.slice((paginaActual - 1) * POR_PAGINA, paginaActual * POR_PAGINA);
  const paginaMarcada = enPagina.length > 0 && enPagina.every((c) => marcadas.has(c.id));
  const hayFiltros = buscar.trim() !== "" || fPaso !== "" || fEstado !== "en_curso" || fEjecutivo !== "";

  const alternar = (cid) => setMarcadas((prev) => { const s = new Set(prev); if (s.has(cid)) s.delete(cid); else s.add(cid); return s; });
  function alternarPagina() {
    setMarcadas((prev) => {
      const s = new Set(prev);
      for (const c of enPagina) { if (paginaMarcada) s.delete(c.id); else s.add(c.id); }
      return s;
    });
  }

  /* Una gestión sobre una fila o varias. Devuelve true si se aplicó a alguna. */
  async function accion(ids, clave, extra = {}) {
    if (!ids.length || ocupado) return false;
    setOcupado(true);
    try {
      const r = await api.post(`/comunidad/campanas/${id}/contactos/accion`, { ids, accion: clave, ...extra });
      const nuevos = new Map((r?.contactos || []).map((c) => [c.id, c]));
      // Vuelven solo los contactos que cambiaron: se mezclan con lo que hay (las aperturas del correo no cambian aquí).
      setDatos((prev) => (prev ? {
        ...prev,
        embudo: r?.embudo || prev.embudo,
        resultados: r?.resultados || prev.resultados,
        campana: r && "ciclo_fin_at" in r ? { ...prev.campana, ciclo_fin_at: r.ciclo_fin_at } : prev.campana,
        contactos: (prev.contactos || []).map((c) => (nuevos.has(c.id) ? { ...c, ...nuevos.get(c.id) } : c)),
      } : prev));
      const omitidos = Number(r?.omitidos_total) || 0;
      const unico = ids.length === 1 ? nuevos.get(ids[0]) : null;
      setToast?.({
        type: omitidos ? "info" : "success",
        message: unico
          ? `${NOMBRE_ACCION[clave] || "Gestión"}: ${unico.nombre || unico.email}.`
          : `${NOMBRE_ACCION[clave] || "Gestión"}: ${num(r?.aplicados)} contacto(s)${omitidos ? ` · ${num(omitidos)} se saltaron (${r.omitidos?.[0]?.motivo || "no aplicaba"})` : ""}.`,
      });
      if (ids.length > 1) setMarcadas(new Set());
      onCambio?.();
      return true;
    } catch (e) {
      setToast?.({ type: "error", message: e?.message || "No se pudo guardar la gestión." });
      return false;
    } finally {
      setOcupado(false);
    }
  }

  /* Tras encolar, activar o pausar: la campaña y el estado del número, de nuevo. */
  function trasWhatsapp() {
    setVentanaWsp(null);
    setMarcadas(new Set());
    cargar();
    cargarWsp();
    onCambio?.();
  }

  async function pausarAutomatico() {
    setPausando(false);
    if (ocupado) return;
    setOcupado(true);
    try {
      const r = await api.post(`/comunidad/campanas/${id}/whatsapp/automatico`, { activo: false });
      setToast?.({ type: "success", message: `Envío automático pausado${r?.quitados ? `: ${num(r.quitados)} contacto(s) salieron de la cola` : ""}. El WhatsApp de esta campaña vuelve a escribirse a mano.` });
      trasWhatsapp();
    } catch (e) {
      setToast?.({ type: "error", message: e?.message || "No se pudo pausar el envío automático." });
    } finally {
      setOcupado(false);
    }
  }

  async function quitarDeCola(ids) {
    if (!ids.length || ocupado) return;
    setOcupado(true);
    try {
      const r = await api.post(`/comunidad/campanas/${id}/whatsapp/quitar-cola`, { ids });
      const nuevos = new Map((r?.contactos || []).map((c) => [c.id, c]));
      setDatos((prev) => (prev ? { ...prev, embudo: r?.embudo || prev.embudo, contactos: (prev.contactos || []).map((c) => (nuevos.has(c.id) ? { ...c, ...nuevos.get(c.id) } : c)) } : prev));
      setToast?.({ type: "success", message: `${num(r?.quitados)} contacto(s) fuera de la cola: el envío automático ya no les escribirá.` });
      if (ids.length > 1) setMarcadas(new Set());
      cargarWsp();
    } catch (e) {
      setToast?.({ type: "error", message: e?.message || "No se pudo sacar de la cola." });
    } finally {
      setOcupado(false);
    }
  }

  async function cambiarEstadoCampana() {
    if (ocupado) return;
    setOcupado(true);
    try {
      const r = await api.put(`/comunidad/campanas/${id}`, { estado: cerrada ? "activa" : "cerrada" });
      setDatos(r);
      setToast?.({ type: "success", message: cerrada ? "Campaña reabierta: vuelve a avanzar y a admitir gestiones." : "Campaña cerrada: ya no avanza ni admite gestiones." });
      onCambio?.();
    } catch (e) {
      setToast?.({ type: "error", message: e?.message || "No se pudo cambiar el estado de la campaña." });
    } finally {
      setOcupado(false);
    }
  }

  async function eliminar() {
    setEliminando(false);
    try {
      await api.delete(`/comunidad/campanas/${id}`);
      setToast?.({ type: "success", message: "Campaña eliminada. El mailing y sus aperturas siguen en la pestaña «Mailing»." });
      onCambio?.();
      onVolver?.();
    } catch (e) {
      setToast?.({ type: "error", message: e?.message || "No se pudo eliminar la campaña." });
    }
  }

  const volver = (
    <button type="button" className="btn btn-ghost btn-sm" onClick={onVolver} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
      <ArrowLeft size={14} /> Campañas
    </button>
  );

  if (error && !datos) return <div style={{ display: "flex", flexDirection: "column", gap: 10, alignItems: "flex-start" }}>{volver}<Aviso tipo="error">{error}</Aviso></div>;
  if (!datos) return <div style={{ padding: 28, textAlign: "center", color: "var(--text-muted)", fontSize: 13 }}>Cargando la campaña…</div>;
  if (datos.listo === false) return <div style={{ display: "flex", flexDirection: "column", gap: 10, alignItems: "flex-start" }}>{volver}<Aviso>{datos.mensaje}</Aviso></div>;

  const ahora = Date.now();
  const enlace = { color: "var(--primary-dark, #1e9295)", textDecoration: "none" };
  const marcadasIds = [...marcadas];
  const wspListo = !!wsp?.configurado && wsp?.listo !== false;
  const marcadasEnCola = contactos.filter((c) => marcadas.has(c.id) && c.whatsapp_estado === "en_cola").map((c) => c.id);
  // (2026-12-17) Fin del ciclo y asignación.
  const e = datos.embudo || {};
  const puedeAsignar = datos.asignacion_lista !== false;
  const sinEjecutivo = contactos.filter((c) => c.estado === "respondio" && !c.asignado_a);
  const conEjecutivo = [...new Map(contactos.filter((c) => c.asignado_a).map((c) => [c.asignado_a, c.asignado_nombre || c.asignado_a])).entries()].sort((a, b) => a[1].localeCompare(b[1], "es"));
  const opcionesEjecutivo = [{ value: "", label: "Todos" }, { value: "__sin", label: "Sin ejecutivo", detalle: "Ya salieron del flujo" }, ...conEjecutivo.map(([value, label]) => ({ value, label }))];
  const verSinEjecutivo = () => { setVista("seguimiento"); setBuscar(""); setFPaso(""); setFEstado("respondio"); setFEjecutivo("__sin"); };

  return (
    <div className="fc-detalle-campana">
      <ConfirmModal
        open={eliminando}
        title="Eliminar la campaña"
        message={`¿Eliminar «${campana.nombre}» con el seguimiento de sus ${num(contactos.length)} contacto(s)? Se pierde el historial de WhatsApp y llamadas; el mailing y sus aperturas no se tocan. No se puede deshacer.`}
        confirmText="Eliminar"
        confirmTone="danger"
        onConfirm={eliminar}
        onCancel={() => setEliminando(false)}
      />
      {/* Tras abrir el chat: ¿se envió el mensaje? (La plataforma no puede saberlo.) */}
      <ConfirmModal
        open={!!wspAbierto}
        title="¿Le escribiste por WhatsApp?"
        message={wspAbierto ? `Se abrió el chat de ${wspAbierto.nombre || wspAbierto.email} con el mensaje escrito. Si lo enviaste, márcalo: desde ahora corren los ${campana.dias_whatsapp} día(s) de espera antes de ${siguientePaso("whatsapp", pasosDe(campana)) ? `pasar a ${pasoDe(siguientePaso("whatsapp", pasosDe(campana))).nombre}` : "cerrarlo sin respuesta"}.` : ""}
        confirmText="Sí, WhatsApp enviado"
        cancelText="Todavía no"
        confirmTone="success"
        onConfirm={() => { const c = wspAbierto; setWspAbierto(null); accion([c.id], "whatsapp_enviado"); }}
        onCancel={() => setWspAbierto(null)}
      />
      <ConfirmModal
        open={pausando}
        title="Pausar el envío automático"
        message="La plataforma deja de enviar sola el WhatsApp de esta campaña. Quienes esperaban en la cola salen de ella y quedan para escribirles a mano; lo ya enviado no cambia. Se puede volver a activar."
        confirmText="Pausar"
        onConfirm={pausarAutomatico}
        onCancel={() => setPausando(false)}
      />
      {ventanaWsp && (
        <VentanaWhatsapp campanaId={id} ids={ventanaWsp.ids} onCerrar={() => setVentanaWsp(null)} onHecho={trasWhatsapp} setToast={setToast} />
      )}
      {llamada && (
        <VentanaLlamada
          contacto={llamada}
          siguiente={siguientePaso("llamada", pasosDe(campana))}
          onCerrar={() => setLlamada(null)}
          onGuardar={async (d) => { const ok = await accion([llamada.id], "llamada", d); if (ok) setLlamada(null); return ok; }}
        />
      )}
      {asignando && (
        <VentanaAsignar
          contactos={asignando}
          ejecutivos={equipo.ejecutivos}
          cargandoEjecutivos={equipo.cargando}
          errorEjecutivos={equipo.error}
          onCerrar={() => setAsignando(null)}
          onGuardar={async (d) => { const ok = await accion(d.ids, "asignar", { ejecutivo: d.ejecutivo, nota: d.nota }); if (ok) { setAsignando(null); setMarcadas(new Set()); } return ok; }}
        />
      )}
      {editando && (
        <FormularioCampana
          campana={campana}
          onCerrar={() => setEditando(false)}
          onGuardada={(r) => { setEditando(false); if (r?.campana) setDatos(r); onCambio?.(); }}
          setToast={setToast}
        />
      )}

      {/* ── Cabecera ── */}
      <div style={{ display: "flex", justifyContent: "space-between", gap: "8px 12px", flexWrap: "wrap", alignItems: "flex-start", marginBottom: 12 }}>
        <div style={{ display: "flex", gap: 10, alignItems: "flex-start", minWidth: 0, flex: "1 1 320px" }}>
          {volver}
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 15.5, fontWeight: 800, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <span style={{ overflowWrap: "anywhere", minWidth: 0 }}>{campana.nombre}</span>
              <span className={`badge ${cerrada ? "badge-neutral" : "badge-success"}`}>{cerrada ? "Cerrada" : "Activa"}</span>
            </div>
            <div style={{ fontSize: 12.5, color: "var(--text-soft)", overflowWrap: "anywhere" }}>
              Ruta: <b style={{ color: "var(--text)" }}>{nombreRuta(pasosDe(campana))}</b> · Mailing «{campana.envio?.asunto || `envío ${campana.envio_id}`}»{campana.envio?.creado_at ? ` · enviado el ${fechaHora(campana.envio.creado_at)}` : ""} · {num(contactos.length)} contacto{contactos.length === 1 ? "" : "s"}
            </div>
          </div>
        </div>
        <div className="btn-row" style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => cargar(true)} disabled={cargando || ocupado} title="Aplica el avance automático ahora: quien venció su plazo pasa al paso siguiente" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            {cargando ? <Loader2 size={14} className="spin" /> : <RefreshCw size={14} />} Actualizar
          </button>
          {!cerrada && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={revisarRespuestas} disabled={revisando || cargando || ocupado} title="Revisa ahora el correo contacto@ y marca «Respondió» a quienes contestaron el mailing (la plataforma también lo revisa sola cada 10 minutos)" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              {revisando ? <Loader2 size={14} className="spin" /> : <Reply size={14} />} Revisar respuestas
            </button>
          )}
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEditando(true)} disabled={ocupado} title="Cambiar el nombre, el mensaje de WhatsApp o los días de espera" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <Pencil size={14} /> Editar
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={cambiarEstadoCampana} disabled={ocupado} title={cerrada ? "Vuelve a avanzar y a admitir gestiones" : "Deja de avanzar y de admitir gestiones (se puede reabrir)"} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            {cerrada ? <LockOpen size={14} /> : <Lock size={14} />} {cerrada ? "Reabrir campaña" : "Cerrar campaña"}
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEliminando(true)} disabled={ocupado} title="Eliminar la campaña" aria-label="Eliminar la campaña" style={{ padding: 6, color: "#b91c1c" }}>
            <Trash2 size={15} />
          </button>
        </div>
      </div>

      {error && <div style={{ marginBottom: 10 }}><Aviso tipo="error">{error}</Aviso></div>}
      {revision && (revision.configurado === false || (revision.buzones || []).some((b) => !b.ok)) && (
        <div style={{ marginBottom: 10 }}>
          <Aviso tipo={revision.configurado === false || (revision.buzones || []).every((b) => !b.ok) ? "error" : "alerta"}>
            {revision.mensaje && <div>{revision.mensaje}</div>}
            {(revision.buzones || []).map((b) => (
              <div key={b.email}>{b.ok ? `${b.email}: leído (${num(b.correos)} correo${b.correos === 1 ? "" : "s"} de contactos de la campaña).` : b.error}</div>
            ))}
          </Aviso>
        </div>
      )}
      {cerrada && <div style={{ marginBottom: 10 }}><Aviso>La campaña está cerrada: los contactos no avanzan y no se pueden registrar gestiones. «Reabrir campaña» la reactiva.</Aviso></div>}

      {/* (2026-12-17) Ya no queda nadie en curso: toca asignar a los que respondieron. */}
      {e.terminado && (
        <div className="fc-fin" role="status">
          <div style={{ minWidth: 0, flex: "1 1 360px" }}>
            <b style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><Flag size={14} /> Ciclo terminado{campana.ciclo_fin_at ? ` el ${fechaCorta(campana.ciclo_fin_at)}` : ""}</b>
            <div>
              {num(e.respondieron)} respondi{e.respondieron === 1 ? "ó" : "eron"} y {num(e.cerrados)} quedaron sin respuesta.{" "}
              {!puedeAsignar
                ? "Para asignarlos a un ejecutivo falta aplicar la migración 20261218_campanas_flujo_asignacion.sql en Supabase."
                : sinEjecutivo.length > 0
                  ? `${num(sinEjecutivo.length)} de los que respondieron todavía no tiene${sinEjecutivo.length === 1 ? "" : "n"} ejecutivo.`
                  : e.respondieron > 0 ? "Todos los que respondieron ya tienen ejecutivo." : "Nadie respondió: puedes asignar igual a los cerrados para que un ejecutivo insista."}
            </div>
          </div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {puedeAsignar && sinEjecutivo.length > 0 && (
              <>
                <button type="button" className="btn btn-secondary btn-sm" onClick={verSinEjecutivo} title="Filtra la tabla a los que respondieron y no tienen ejecutivo">Ver quiénes</button>
                <button type="button" className="btn btn-primary btn-sm" disabled={ocupado} onClick={() => setAsignando(sinEjecutivo)} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><UserPlus size={14} /> Asignar a ejecutivo ({num(sinEjecutivo.length)})</button>
              </>
            )}
            {vista !== "resultados" && <button type="button" className="btn btn-secondary btn-sm" onClick={() => setVista("resultados")} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><BarChart3 size={14} /> Ver resultados</button>}
          </div>
        </div>
      )}

      <div className="fc-pestanas" role="tablist" aria-label="Vista de la campaña">
        <button type="button" role="tab" aria-selected={vista === "seguimiento"} className={vista === "seguimiento" ? "activo" : ""} onClick={() => setVista("seguimiento")}><ListChecks size={14} /> Seguimiento</button>
        <button type="button" role="tab" aria-selected={vista === "resultados"} className={vista === "resultados" ? "activo" : ""} onClick={() => setVista("resultados")} title="Embudo de resultados: de los contactos a los que compraron"><BarChart3 size={14} /> Resultados</button>
      </div>

      {vista === "resultados" ? (
        <ResultadosCampana resultados={datos.resultados} campana={campana} />
      ) : (
      <>
      <PanelWhatsapp
        campana={campana}
        estado={wsp}
        cargando={cargandoWsp}
        ocupado={ocupado}
        cerrada={cerrada}
        onActivar={() => setVentanaWsp({ ids: null })}
        onPausar={() => setPausando(true)}
      />

      <EmbudoPasos
        embudo={datos.embudo}
        campana={campana}
        paso={fPaso}
        estado={fEstado}
        onPaso={setFPaso}
        onRespondieron={() => { if (fEstado === "respondio" && !fPaso) setFEstado("en_curso"); else { setFPaso(""); setFEstado("respondio"); } }}
      />

      {/* ── Filtros ── */}
      <div className="filter-bar" style={{ marginBottom: 12 }}>
        <div className="filter-field filter-field-ancho">
          <label className="filter-label">Buscar</label>
          <input className="input" placeholder="Nombre, correo, teléfono o nota…" value={buscar} onChange={(e) => setBuscar(e.target.value)} />
        </div>
        <div className="filter-field">
          <label className="filter-label">Estado</label>
          <DropdownSelect value={fEstado} onChange={setFEstado} options={ESTADOS_CONTACTO} minWidth={220} />
        </div>
        <div className="filter-field">
          <label className="filter-label">Paso</label>
          <DropdownSelect value={fPaso} onChange={setFPaso} minWidth={180} options={[{ value: "", label: "Todos los pasos" }, ...pasosDe(campana).map((p) => ({ value: p, label: pasoDe(p).nombre }))]} />
        </div>
        {puedeAsignar && (
          <div className="filter-field">
            <label className="filter-label">Ejecutivo</label>
            <DropdownSelect value={fEjecutivo} onChange={(v) => { setFEjecutivo(v); if (v && fEstado === "en_curso") setFEstado(""); }} options={opcionesEjecutivo} minWidth={180} title="Contactos a cargo de un ejecutivo" />
          </div>
        )}
        <BotonLimpiarFiltros hay={hayFiltros} onLimpiar={() => { setBuscar(""); setFPaso(""); setFEstado("en_curso"); setFEjecutivo(""); }} />
      </div>

      {/* ── Gestiones en lote: aparece al marcar filas ── */}
      {marcadas.size > 0 && (
        <div className="fc-lote" style={{ display: "flex", gap: "8px 10px", flexWrap: "wrap", alignItems: "center", padding: "9px 14px", marginBottom: 12, border: "1px solid var(--primary)", background: "var(--primary-light)", borderRadius: 10, fontSize: 13 }}>
          <strong>{num(marcadas.size)} contacto{marcadas.size === 1 ? "" : "s"} marcado{marcadas.size === 1 ? "" : "s"}</strong>
          {wspListo && (
            <button type="button" className="btn btn-primary btn-sm" disabled={ocupado || cerrada} onClick={() => setVentanaWsp({ ids: marcadasIds })} title="Simula y luego los pone en la cola: la plataforma les escribe desde el número de campañas (solo a los que están en el paso WhatsApp)" style={{ display: "inline-flex", alignItems: "center", gap: 5 }}><Send size={13} /> Enviar por WhatsApp</button>
          )}
          {marcadasEnCola.length > 0 && (
            <button type="button" className="btn btn-secondary btn-sm" disabled={ocupado} onClick={() => quitarDeCola(marcadasEnCola)} title="Los saca de la cola del envío automático: no se les escribirá solo" style={{ display: "inline-flex", alignItems: "center", gap: 5 }}><X size={13} /> Quitar de la cola ({num(marcadasEnCola.length)})</button>
          )}
          <button type="button" className="btn btn-secondary btn-sm" disabled={ocupado || cerrada} onClick={() => accion(marcadasIds, "whatsapp_enviado")} title="Marca que ya se les escribió (solo a los que están en el paso WhatsApp)" style={{ display: "inline-flex", alignItems: "center", gap: 5 }}><CheckCheck size={13} /> WhatsApp enviado</button>
          <button type="button" className="btn btn-secondary btn-sm" disabled={ocupado || cerrada} onClick={() => accion(marcadasIds, "respondio")} title="Respondieron o interactuaron: salen del flujo como respondidos" style={{ display: "inline-flex", alignItems: "center", gap: 5 }}><Reply size={13} /> Respondieron</button>
          <button type="button" className="btn btn-secondary btn-sm" disabled={ocupado || cerrada} onClick={() => accion(marcadasIds, "siguiente")} title="Los pasa ya al paso siguiente, sin esperar los días" style={{ display: "inline-flex", alignItems: "center", gap: 5 }}><ArrowRight size={13} /> Pasar al siguiente</button>
          <button type="button" className="btn btn-secondary btn-sm" disabled={ocupado || cerrada} onClick={() => accion(marcadasIds, "reabrir")} title="Devuelve a «en curso» a los cerrados o respondidos" style={{ display: "inline-flex", alignItems: "center", gap: 5 }}><RotateCcw size={13} /> Reabrir</button>
          {puedeAsignar && (
            <button type="button" className="btn btn-secondary btn-sm" disabled={ocupado} onClick={() => setAsignando(contactos.filter((c) => marcadas.has(c.id)))} title="Deja a un ejecutivo a cargo de los que ya respondieron o se cerraron (le llega un aviso)" style={{ display: "inline-flex", alignItems: "center", gap: 5 }}><UserPlus size={13} /> Asignar a ejecutivo</button>
          )}
          {filtrados.length > marcadas.size && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setMarcadas(new Set(filtrados.map((c) => c.id)))} disabled={ocupado}>Marcar los {num(filtrados.length)} del filtro</button>
          )}
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setMarcadas(new Set())} disabled={ocupado}>Quitar marcas</button>
        </div>
      )}

      {/* ── Contactos ── */}
      <div className="table-wrap">
        <table className="data-table tabla-compacta tabla-texto fc-tabla-contactos" style={{ width: "100%", minWidth: 900, tableLayout: "fixed" }}>
          <thead>
            <tr>
              <th style={{ width: 34 }}><input type="checkbox" checked={paginaMarcada} onChange={alternarPagina} title="Marcar o desmarcar las filas de esta página" aria-label="Marcar la página" /></th>
              <th style={{ width: 28 }} />
              <th style={{ textAlign: "left" }}>Contacto</th>
              <th style={{ textAlign: "left", width: 124 }}>Correo</th>
              <th style={{ textAlign: "left", width: 180 }}>Paso</th>
              <th style={{ textAlign: "left", width: 146 }}>Última gestión</th>
              <th style={{ textAlign: "left", width: 200 }}>Acciones</th>
            </tr>
          </thead>
          <tbody>
            {filtrados.length === 0 && (
              <tr><td colSpan={7} style={{ textAlign: "center", padding: 26, color: "var(--text-muted)" }}>
                {contactos.length === 0
                  ? "Esta campaña no tiene contactos."
                  : !hayFiltros
                    ? "No queda nadie en curso: todos respondieron o se cerraron. Cambia el estado del filtro para verlos."
                    : fEstado === "en_curso" && fPaso && !buscar.trim()
                      ? `No hay contactos en curso en el paso ${pasoDe(fPaso).nombre}.`
                      : "Sin contactos para el filtro aplicado."}
              </td></tr>
            )}
            {enPagina.map((c) => {
              const expandido = abierto === c.id;
              const espera = esperaDe(c, campana, ahora);
              const ultima = (c.historial || [])[(c.historial || []).length - 1] || null;
              const sig = siguientePaso(c.paso, pasosDe(campana));
              const enCurso = c.estado === "en_curso";
              return (
                <Fragment key={c.id}>
                  <tr style={{ background: expandido ? "#f8fafc" : undefined }}>
                    <td><input type="checkbox" checked={marcadas.has(c.id)} onChange={() => alternar(c.id)} aria-label={`Marcar a ${c.nombre || c.email}`} /></td>
                    <td style={{ paddingLeft: 0, paddingRight: 0, textAlign: "center" }}>
                      <button type="button" onClick={() => setAbierto(expandido ? null : c.id)} aria-expanded={expandido} title={expandido ? "Ocultar el historial" : "Ver el historial, agregar una nota o corregir el teléfono"} style={{ background: "none", border: "none", padding: 4, cursor: "pointer", color: "var(--text-muted)", display: "inline-flex" }}>
                        {expandido ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                      </button>
                    </td>
                    <td style={{ fontSize: 12.5 }}>
                      <div style={{ fontWeight: 600, fontSize: 13, overflowWrap: "anywhere" }}>{c.nombre || c.email}</div>
                      {c.nombre ? <a href={`mailto:${c.email}`} style={{ ...enlace, overflowWrap: "anywhere" }}>{c.email}</a> : null}
                      <div>
                        {c.telefono_whatsapp
                          ? <a href={`tel:+${c.telefono_whatsapp}`} style={{ ...enlace, color: "var(--text-soft)" }} title="Llamar">{c.telefono || `+${c.telefono_whatsapp}`}</a>
                          : <span style={{ color: "#b45309" }} title="Sin un teléfono utilizable no puede pasar a WhatsApp: corrígelo en el detalle de la fila">{c.telefono ? `${c.telefono} (no sirve)` : "Sin teléfono"}</span>}
                      </div>
                    </td>
                    <td style={{ fontSize: 12.5 }}>
                      {c.fallo ? (
                        <span style={{ color: "#b91c1c" }} title={c.fallo}>No entregado</span>
                      ) : c.abierto_at ? (
                        <>
                          <span style={{ color: "#15803d", fontWeight: 600 }}>Abrió {c.aperturas > 1 ? `${num(c.aperturas)} veces` : "el correo"}</span>
                          <div style={{ fontSize: 11, color: "var(--text-muted)" }} title="La apertura es aproximada: algunos programas de correo cargan las imágenes por su cuenta">{fechaCorta(c.ultima_apertura_at || c.abierto_at)}</div>
                        </>
                      ) : (
                        <>
                          <span>Enviado</span>
                          <div style={{ fontSize: 11, color: "var(--text-muted)" }}>{c.enviado_at ? `${fechaCorta(c.enviado_at)} · sin abrir` : "sin abrir"}</div>
                        </>
                      )}
                    </td>
                    <td style={{ fontSize: 12.5 }}>
                      <div style={{ display: "flex", gap: 4, flexWrap: "wrap", alignItems: "center" }}>
                        <ChipPaso paso={enCurso ? c.paso : c.respondio_en || c.paso} />
                        <ChipEstado contacto={c} />
                        {c.whatsapp_estado && ESTADO_WSP[c.whatsapp_estado] && (enCurso || c.whatsapp_estado === "error") ? (
                          <span className="fc-chip" style={{ background: ESTADO_WSP[c.whatsapp_estado].bg, color: ESTADO_WSP[c.whatsapp_estado].color }} title={c.whatsapp_estado === "error" && c.whatsapp_error ? c.whatsapp_error : ESTADO_WSP[c.whatsapp_estado].ayuda}>{ESTADO_WSP[c.whatsapp_estado].texto}</span>
                        ) : null}
                        {enCurso ? <span style={{ color: "var(--text-muted)", fontSize: 11.5 }} title={`En este paso desde el ${fechaHora(c.paso_desde)}`}>{haceCuanto(c.paso_desde, ahora)}</span> : null}
                        {!enCurso && c.asignado_a ? <span className="fc-chip fc-ejecutivo" title={`A cargo de ${c.asignado_nombre || c.asignado_a} desde el ${fechaHora(c.asignado_at)}${c.asignado_por ? ` (lo asignó ${usuarioCorto(c.asignado_por)})` : ""}`}><UserPlus size={11} /> {nombreCorto(c.asignado_nombre, c.asignado_a)}</span> : null}
                        {!enCurso && c.asignado_a && seguimientoDe(c.seguimiento) ? <span className="fc-chip" style={{ background: seguimientoDe(c.seguimiento).bg, color: seguimientoDe(c.seguimiento).color }} title={`Seguimiento del ejecutivo, ${fechaHora(c.seguimiento_at)}${c.seguimiento_nota ? `: ${c.seguimiento_nota}` : ""}`}>{seguimientoDe(c.seguimiento).nombre}</span> : null}
                      </div>
                      {espera ? (
                        <div style={{ fontSize: 11.5, marginTop: 2, color: espera.pendiente ? "#b45309" : "var(--text-soft)", fontWeight: espera.pendiente ? 600 : 400 }} title={espera.fecha ? `Avanza solo el ${fechaHora(espera.fecha)}` : ""}>{espera.texto}</div>
                      ) : (
                        <div style={{ fontSize: 11.5, marginTop: 2, color: "var(--text-muted)" }}>{fechaHora(c.respondio_at || c.llamada_at || c.updated_at)}</div>
                      )}
                    </td>
                    <td style={{ fontSize: 12 }}>
                      {ultima ? (
                        <>
                          <div style={{ fontWeight: 600 }}>{NOMBRE_ACCION[ultima.accion] || ultima.accion}</div>
                          <div style={{ fontSize: 11, color: "var(--text-muted)" }}>{fechaHora(ultima.fecha)}{ultima.usuario ? ` · ${usuarioCorto(ultima.usuario)}` : ""}</div>
                        </>
                      ) : "—"}
                      {c.whatsapp_respuesta ? <div style={{ fontSize: 11.5, color: "#15803d", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }} title={`Respondió por WhatsApp el ${fechaHora(c.whatsapp_respuesta_at)}: ${c.whatsapp_respuesta}`}>«{c.whatsapp_respuesta}»</div> : null}
                      {c.nota ? <div style={{ fontSize: 11.5, color: "var(--text-soft)", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }} title={c.nota}>«{c.nota}»</div> : null}
                    </td>
                    <td>
                      <div className="fc-acciones">
                        {!enCurso ? (
                          <>
                            {puedeAsignar && (
                              <button type="button" className={`fc-btn${c.asignado_a ? "" : " fc-fuerte"}`} disabled={ocupado} onClick={() => setAsignando([c])} title={c.asignado_a ? `A cargo de ${c.asignado_nombre || c.asignado_a}: pasarlo a otro ejecutivo` : "Dejarlo a cargo de un ejecutivo (le llega un aviso)"}><UserPlus size={12} /> {c.asignado_a ? "Reasignar" : "Asignar"}</button>
                            )}
                            <button type="button" className={`fc-btn${puedeAsignar ? " fc-icono" : ""}`} disabled={ocupado || cerrada} onClick={() => accion([c.id], "reabrir")} title="Reabrir: devolverlo a «en curso» en su paso" aria-label="Reabrir"><RotateCcw size={12} />{puedeAsignar ? null : " Reabrir"}</button>
                          </>
                        ) : (
                          <>
                            {c.paso === "whatsapp" && c.whatsapp_estado === "en_cola" && !c.whatsapp_enviado_at ? (
                              <button type="button" className="fc-btn" disabled={ocupado} onClick={() => quitarDeCola([c.id])} title="Sacarlo de la cola del envío automático (no se le escribirá solo)"><X size={12} /> Quitar de cola</button>
                            ) : c.paso === "whatsapp" && c.whatsapp_estado === "enviando" ? (
                              <span className="fc-btn" aria-disabled="true" style={{ cursor: "default", opacity: 0.7 }}><Loader2 size={12} className="spin" /> Enviando</span>
                            ) : c.paso === "whatsapp" && (
                              c.enlace_whatsapp && !cerrada ? (
                                <a className="fc-btn fc-wsp" href={c.enlace_whatsapp} target="_blank" rel="noopener noreferrer" onClick={() => setWspAbierto(c)} title="Abre el chat de WhatsApp con el mensaje de la campaña ya escrito">
                                  <MessageCircle size={12} /> {c.whatsapp_enviado_at ? "Reescribir" : "WhatsApp"}
                                </a>
                              ) : (
                                <button type="button" className="fc-btn" disabled title={cerrada ? "La campaña está cerrada" : "Sin un teléfono utilizable: corrígelo en el detalle de la fila"}><MessageCircle size={12} /> WhatsApp</button>
                              )
                            )}
                            {c.paso === "whatsapp" && !c.whatsapp_enviado_at && c.whatsapp_estado !== "en_cola" && c.whatsapp_estado !== "enviando" && (
                              <button type="button" className="fc-btn fc-icono" disabled={ocupado || cerrada} onClick={() => accion([c.id], "whatsapp_enviado")} title="WhatsApp enviado: ya le escribí" aria-label="WhatsApp enviado"><CheckCheck size={13} /></button>
                            )}
                            {c.paso === "llamada" && (
                              <button type="button" className="fc-btn fc-fuerte" disabled={ocupado || cerrada} onClick={() => setLlamada(c)} title="Registrar el resultado de la llamada"><Phone size={12} /> Llamada</button>
                            )}
                            {c.paso === "mailing" ? (
                              <button type="button" className="fc-btn" disabled={ocupado || cerrada} onClick={() => accion([c.id], "respondio")} title="Respondió el correo: sale del flujo como respondido"><Reply size={12} /> Respondió</button>
                            ) : (
                              <button type="button" className="fc-btn fc-icono" disabled={ocupado || cerrada} onClick={() => accion([c.id], "respondio")} title="Respondió o interactuó: sale del flujo como respondido" aria-label="Respondió"><Reply size={13} /></button>
                            )}
                            {sig && (
                              <button type="button" className="fc-btn fc-icono" disabled={ocupado || cerrada} onClick={() => accion([c.id], "siguiente")} title={`Pasar ahora a ${pasoDe(sig).nombre}, sin esperar los días`} aria-label={`Pasar a ${pasoDe(sig).nombre}`}><ArrowRight size={13} /></button>
                            )}
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                  {expandido && (
                    <tr>
                      <td colSpan={7} style={{ padding: 0 }}>
                        <DetalleContacto contacto={c} campana={campana} ocupado={ocupado} bloqueado={cerrada} puedeAsignar={puedeAsignar} onAsignar={() => setAsignando([c])} onAccion={(clave, extra) => accion([c.id], clave, extra)} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>

      {filtrados.length > 0 && (
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap", padding: "10px 4px", fontSize: 12.5, color: "var(--text-soft)" }}>
          <span>
            {(paginaActual - 1) * POR_PAGINA + 1}–{Math.min(paginaActual * POR_PAGINA, filtrados.length)} de {num(filtrados.length)}
            {filtrados.length !== contactos.length ? ` (de ${num(contactos.length)} en la campaña)` : ""}
          </span>
          {filtrados.length > POR_PAGINA && (
            <span style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
              <button type="button" className="btn btn-secondary btn-sm" disabled={paginaActual <= 1} onClick={() => setPagina(paginaActual - 1)}>Anterior</button>
              <span>Página {paginaActual} de {paginas}</span>
              <button type="button" className="btn btn-secondary btn-sm" disabled={paginaActual >= paginas} onClick={() => setPagina(paginaActual + 1)}>Siguiente</button>
            </span>
          )}
        </div>
      )}
      </>
      )}
    </div>
  );
}
