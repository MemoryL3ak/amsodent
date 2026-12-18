import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, ClipboardCheck, Loader2, MessageCircle, RefreshCw, UserPlus } from "lucide-react";
import { api } from "../lib/api";
import useAuth from "../hooks/useAuth";
import Toast from "../components/Toast";
import BotonLimpiarFiltros from "../components/BotonLimpiarFiltros";
import DropdownSelect from "../components/ui/DropdownSelect";
import { Aviso, EstilosFlujo, Ventana } from "../components/flujo-campana/Piezas";
import { NOMBRE_ACCION, SEGUIMIENTOS, fechaCorta, fechaHora, num, seguimientoDe, sinTildes, usuarioCorto } from "../components/flujo-campana/comun";

/* ── Contactos de campaña asignados (2026-12-17) ─────────────────────────────
   Pedido de Ariel: «Cuando finaliza el ciclo de campaña (Mailing, wsp,
   llamada, etc), debe dar la opción de asignar a ejecutivo. Debe levantar una
   alerta/notificación.»

   Lo que ve el ejecutivo: los contactos que le dejaron a cargo al terminar
   una campaña de Comunidad (el aviso de la campana trae aquí). Por cada uno:
   quién es, de qué campaña viene, cómo terminó (respondió por WhatsApp,
   interesado en la llamada, sin respuesta…), la nota de quien lo asignó y su
   historial. El ejecutivo anota en qué quedó —contactado, cotizó, compró o
   descartado— y eso alimenta el embudo de resultados de la campaña.

   Cada ejecutivo ve solo lo suyo. Quien tiene el módulo Comunidad (y los
   administradores) ve lo de todos, con filtro por ejecutivo. */

const POR_PAGINA = 12;
const etiqueta = { fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".4px", color: "var(--text-muted)", display: "block", marginBottom: 5 };
const OPCIONES_SEGUIMIENTO = [
  { value: "", label: "Todos" },
  { value: "__sin", label: "Sin gestionar" },
  ...SEGUIMIENTOS.map((s) => ({ value: s.clave, label: s.nombre, color: s.color })),
];

function VentanaSeguimiento({ contacto, onCerrar, onGuardar }) {
  const [seguimiento, setSeguimiento] = useState(contacto.seguimiento || "");
  const [nota, setNota] = useState("");
  const [guardando, setGuardando] = useState(false);

  async function guardar() {
    if (!seguimiento || guardando) return;
    setGuardando(true);
    const ok = await onGuardar({ seguimiento, nota: nota.trim() });
    if (!ok) setGuardando(false);
  }

  return (
    <Ventana
      titulo={`Seguimiento de ${contacto.nombre || contacto.email}`}
      Icono={ClipboardCheck}
      ancho={520}
      onCerrar={onCerrar}
      bloqueada={guardando}
      pie={
        <>
          <button type="button" className="btn btn-secondary" onClick={onCerrar} disabled={guardando}>Cancelar</button>
          <button type="button" className="btn btn-primary" onClick={guardar} disabled={!seguimiento || guardando} title={seguimiento ? "" : "Elige en qué quedó"} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            {guardando ? <Loader2 size={14} className="spin" /> : null} Guardar seguimiento
          </button>
        </>
      }
    >
      <div style={{ fontSize: 12.5, color: "var(--text-soft)", lineHeight: 1.5, overflowWrap: "anywhere" }}>
        Campaña «{contacto.campana}» · {contacto.como_termino}
      </div>
      <div>
        <span style={etiqueta}>¿En qué quedó?</span>
        <div className="fc-pildoras" role="radiogroup" aria-label="Seguimiento del contacto">
          {SEGUIMIENTOS.map((s) => (
            <button key={s.clave} type="button" role="radio" aria-checked={seguimiento === s.clave} className={`fc-pildora${seguimiento === s.clave ? " activo" : ""}`} style={{ "--fc-color": s.color, "--fc-bg": s.bg }} onClick={() => setSeguimiento(s.clave)} disabled={guardando}>
              <b>{s.nombre}</b>
              <span>{s.ayuda}</span>
            </button>
          ))}
        </div>
      </div>
      <label>
        <span style={etiqueta}>Nota (opcional)</span>
        <textarea className="input" rows={3} value={nota} onChange={(e) => setNota(e.target.value.slice(0, 1000))} disabled={guardando} placeholder="Ej.: cotización 5901 enviada; decide la próxima semana." style={{ width: "100%", resize: "vertical", minHeight: 70, fontSize: 13.5, lineHeight: 1.5 }} />
      </label>
    </Ventana>
  );
}

export default function ContactosCampana() {
  const { user, rol, puede, cargando: cargandoSesion } = useAuth();
  const yo = String(user?.email || "").trim().toLowerCase();
  const rolNorm = String(rol || "").trim().toLowerCase();
  const veTodos = rolNorm === "admin" || rolNorm === "administrador" || puede("comunidad");

  const [datos, setDatos] = useState(null); // { listo, mensaje, contactos }
  const [error, setError] = useState("");
  const [cargando, setCargando] = useState(false);
  const [toast, setToast] = useState(null);
  const [buscar, setBuscar] = useState("");
  const [fSeguimiento, setFSeguimiento] = useState("");
  const [fCampana, setFCampana] = useState(() => {
    const n = Number(new URLSearchParams(window.location.search).get("campana"));
    return Number.isInteger(n) && n > 0 ? String(n) : "";
  });
  const [fEjecutivo, setFEjecutivo] = useState("");
  const [pagina, setPagina] = useState(1);
  const [abierto, setAbierto] = useState(null);
  const [registrando, setRegistrando] = useState(null);

  const cargar = useCallback(async () => {
    setCargando(true);
    try {
      const r = await api.get(veTodos ? "/comunidad/campanas-asignados" : "/comunidad/campanas-asignados/mios");
      setDatos({ contactos: [], ...r });
      setError("");
    } catch (e) {
      setError(e?.message || "No se pudieron leer los contactos asignados.");
    } finally {
      setCargando(false);
    }
  }, [veTodos]);
  useEffect(() => { if (!cargandoSesion) cargar(); }, [cargar, cargandoSesion]);
  useEffect(() => { setPagina(1); }, [buscar, fSeguimiento, fCampana, fEjecutivo]);

  const contactos = useMemo(() => datos?.contactos || [], [datos]);
  const campanas = useMemo(() => [...new Map(contactos.map((c) => [String(c.campana_id), c.campana])).entries()], [contactos]);
  const ejecutivos = useMemo(() => [...new Map(contactos.map((c) => [c.asignado_a, c.asignado_nombre || c.asignado_a])).entries()].sort((a, b) => a[1].localeCompare(b[1], "es")), [contactos]);

  // Los filtros de campaña y ejecutivo definen el universo; el resumen de arriba cuenta sobre él.
  const universo = useMemo(() => contactos.filter((c) => (!fCampana || String(c.campana_id) === fCampana) && (!fEjecutivo || c.asignado_a === fEjecutivo)), [contactos, fCampana, fEjecutivo]);
  const resumen = useMemo(() => {
    const r = { total: universo.length, __sin: 0, contactado: 0, cotizo: 0, compro: 0, descartado: 0 };
    for (const c of universo) r[c.seguimiento || "__sin"] = (r[c.seguimiento || "__sin"] || 0) + 1;
    return r;
  }, [universo]);
  const filtrados = useMemo(() => {
    const q = sinTildes(buscar.trim());
    return universo.filter((c) => {
      if (fSeguimiento === "__sin" ? !!c.seguimiento : fSeguimiento && c.seguimiento !== fSeguimiento) return false;
      if (q && !sinTildes([c.nombre, c.email, c.telefono, c.campana, c.nota, c.seguimiento_nota, c.asignado_nombre].join(" ")).includes(q)) return false;
      return true;
    });
  }, [universo, buscar, fSeguimiento]);

  const paginas = Math.max(1, Math.ceil(filtrados.length / POR_PAGINA));
  const paginaActual = Math.min(pagina, paginas);
  const enPagina = filtrados.slice((paginaActual - 1) * POR_PAGINA, paginaActual * POR_PAGINA);
  const hayFiltros = buscar.trim() !== "" || fSeguimiento !== "" || fCampana !== "" || fEjecutivo !== "";

  /* El ejecutivo guarda por su propia ruta (solo lo suyo); quien lleva Comunidad corrige lo de otro por la de la campaña. */
  async function guardarSeguimiento(c, d) {
    try {
      if (c.asignado_a === yo) {
        const r = await api.post(`/comunidad/campanas-asignados/${c.id}/seguimiento`, d);
        if (r?.contacto) setDatos((prev) => (prev ? { ...prev, contactos: prev.contactos.map((x) => (x.id === c.id ? r.contacto : x)) } : prev));
      } else {
        const r = await api.post(`/comunidad/campanas/${c.campana_id}/contactos/accion`, { ids: [c.id], accion: "seguimiento", ...d });
        const nuevo = (r?.contactos || [])[0];
        if (nuevo) setDatos((prev) => (prev ? { ...prev, contactos: prev.contactos.map((x) => (x.id === c.id ? { ...x, seguimiento: nuevo.seguimiento, seguimiento_nombre: nuevo.seguimiento_nombre, seguimiento_at: nuevo.seguimiento_at, seguimiento_nota: nuevo.seguimiento_nota, historial: nuevo.historial || x.historial } : x)) } : prev));
      }
      setToast({ type: "success", message: `Seguimiento guardado: ${c.nombre || c.email} quedó como «${seguimientoDe(d.seguimiento)?.nombre || d.seguimiento}».` });
      return true;
    } catch (e) {
      setToast({ type: "error", message: e?.message || "No se pudo guardar el seguimiento." });
      return false;
    }
  }

  const enlace = { color: "var(--primary-dark, #1e9295)", textDecoration: "none" };
  const columnas = veTodos ? 7 : 6;

  return (
    <div className="page">
      <EstilosFlujo />
      {toast && <Toast type={toast.type} message={toast.message} onClose={() => setToast(null)} />}
      {registrando && (
        <VentanaSeguimiento
          contacto={registrando}
          onCerrar={() => setRegistrando(null)}
          onGuardar={async (d) => { const ok = await guardarSeguimiento(registrando, d); if (ok) setRegistrando(null); return ok; }}
        />
      )}

      <div className="page-header">
        <div>
          <h1 className="page-title" style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <UserPlus size={22} style={{ color: "var(--primary)" }} /> Contactos de campaña
          </h1>
          <p className="page-subtitle">
            {veTodos
              ? "Contactos que quedaron a cargo de un ejecutivo al terminar una campaña de Comunidad, y en qué va cada uno."
              : "Los contactos que te dejaron a cargo al terminar una campaña. Anota en qué quedó cada uno: contactado, cotizó, compró o descartado."}
          </p>
        </div>
        <div className="page-actions">
          <button type="button" className="btn btn-secondary btn-sm" onClick={cargar} disabled={cargando} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            {cargando ? <Loader2 size={14} className="spin" /> : <RefreshCw size={14} />} Actualizar
          </button>
        </div>
      </div>

      {error && <div style={{ marginBottom: 12 }}><Aviso tipo="error">{error}</Aviso></div>}
      {datos?.listo === false && <div style={{ marginBottom: 12 }}><Aviso>{datos.mensaje}</Aviso></div>}

      {/* ── Resumen: cada cifra filtra la tabla ── */}
      <div className="fc-acciones" role="group" aria-label="Resumen del seguimiento: filtra la tabla" style={{ marginBottom: 12, gap: 6 }}>
        {[
          { clave: "", nombre: "Asignados", n: resumen.total, color: "#5b21b6", bg: "#ede9fe" },
          { clave: "__sin", nombre: "Sin gestionar", n: resumen.__sin, color: "#b45309", bg: "#fef3c7" },
          ...SEGUIMIENTOS.map((s) => ({ clave: s.clave, nombre: s.nombre, n: resumen[s.clave] || 0, color: s.color, bg: s.bg })),
        ].map((k) => {
          const activo = fSeguimiento === k.clave;
          return (
            <button key={k.clave || "todos"} type="button" aria-pressed={activo} onClick={() => setFSeguimiento(activo ? "" : k.clave)} className="fc-btn" style={{ height: 30, padding: "0 11px", fontSize: 12.5, background: activo ? k.bg : undefined, borderColor: activo ? k.color : undefined, color: activo ? k.color : undefined }}>
              {k.nombre} <b style={{ fontVariantNumeric: "tabular-nums", color: k.color }}>{num(k.n)}</b>
            </button>
          );
        })}
      </div>

      <div className="filter-bar" style={{ marginBottom: 12 }}>
        <div className="filter-field filter-field-ancho">
          <label className="filter-label">Buscar</label>
          <input className="input" placeholder="Nombre, correo, teléfono, campaña o nota…" value={buscar} onChange={(e) => setBuscar(e.target.value)} />
        </div>
        <div className="filter-field">
          <label className="filter-label">Seguimiento</label>
          <DropdownSelect value={fSeguimiento} onChange={setFSeguimiento} options={OPCIONES_SEGUIMIENTO} minWidth={180} />
        </div>
        <div className="filter-field">
          <label className="filter-label">Campaña</label>
          <DropdownSelect value={fCampana} onChange={setFCampana} minWidth={200} options={[{ value: "", label: "Todas las campañas" }, ...campanas.map(([value, label]) => ({ value, label }))]} />
        </div>
        {veTodos && (
          <div className="filter-field">
            <label className="filter-label">Ejecutivo</label>
            <DropdownSelect value={fEjecutivo} onChange={setFEjecutivo} minWidth={190} options={[{ value: "", label: "Todos" }, ...ejecutivos.map(([value, label]) => ({ value, label }))]} />
          </div>
        )}
        <BotonLimpiarFiltros hay={hayFiltros} onLimpiar={() => { setBuscar(""); setFSeguimiento(""); setFCampana(""); setFEjecutivo(""); }} />
      </div>

      <div className="table-wrap">
        <table className="data-table tabla-compacta tabla-texto" style={{ width: "100%", minWidth: 880, tableLayout: "fixed", fontSize: 12.5 }}>
          <thead>
            <tr>
              <th style={{ width: 28 }} />
              <th style={{ textAlign: "left" }}>Contacto</th>
              <th style={{ textAlign: "left", width: veTodos ? "18%" : "21%" }}>Campaña</th>
              {veTodos && <th style={{ textAlign: "left", width: "12%" }}>Ejecutivo</th>}
              <th style={{ textAlign: "left", width: veTodos ? "14%" : "20%" }}>Asignado</th>
              <th style={{ textAlign: "left", width: veTodos ? "13%" : "16%" }}>Seguimiento</th>
              <th style={{ textAlign: "left", width: 176 }}>Acciones</th>
            </tr>
          </thead>
          <tbody>
            {!datos && !error && <tr><td colSpan={columnas} style={{ textAlign: "center", padding: 26, color: "var(--text-muted)" }}>Cargando…</td></tr>}
            {datos && filtrados.length === 0 && (
              <tr><td colSpan={columnas} style={{ textAlign: "center", padding: 26, color: "var(--text-muted)" }}>
                {contactos.length === 0
                  ? veTodos
                    ? "Todavía no hay contactos asignados. Se asignan en Comunidad → Flujo de campaña, cuando un contacto responde o termina su ruta."
                    : "No tienes contactos de campaña asignados. Cuando te asignen alguno te llegará un aviso."
                  : "Sin contactos para el filtro aplicado."}
              </td></tr>
            )}
            {enPagina.map((c) => {
              const expandido = abierto === c.id;
              const s = seguimientoDe(c.seguimiento);
              const historial = [...(c.historial || [])].reverse();
              return (
                <Fragment key={c.id}>
                  <tr style={{ background: expandido ? "#f8fafc" : undefined }}>
                    <td style={{ paddingLeft: 0, paddingRight: 0, textAlign: "center" }}>
                      <button type="button" onClick={() => setAbierto(expandido ? null : c.id)} aria-expanded={expandido} title={expandido ? "Ocultar el historial" : "Ver el historial de la campaña"} style={{ background: "none", border: "none", padding: 4, cursor: "pointer", color: "var(--text-muted)", display: "inline-flex" }}>
                        {expandido ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                      </button>
                    </td>
                    <td>
                      <div style={{ fontWeight: 600, fontSize: 13, overflowWrap: "anywhere" }}>{c.nombre || c.email}</div>
                      {c.nombre ? <a href={`mailto:${c.email}`} style={{ ...enlace, overflowWrap: "anywhere" }}>{c.email}</a> : null}
                      <div>
                        {c.telefono_whatsapp
                          ? <a href={`tel:+${c.telefono_whatsapp}`} style={{ ...enlace, color: "var(--text-soft)" }} title="Llamar">{c.telefono || `+${c.telefono_whatsapp}`}</a>
                          : <span style={{ color: "#b45309" }}>{c.telefono ? `${c.telefono} (no sirve)` : "Sin teléfono"}</span>}
                      </div>
                    </td>
                    <td>
                      <div style={{ overflowWrap: "anywhere" }}>{c.campana}</div>
                      <span className="fc-chip" style={{ marginTop: 2, background: c.estado === "respondio" ? "#dcfce7" : "#f1f5f9", color: c.estado === "respondio" ? "#15803d" : "#475569", whiteSpace: "normal" }}>{c.como_termino}</span>
                    </td>
                    {veTodos && <td style={{ overflowWrap: "anywhere" }}>{c.asignado_nombre || c.asignado_a}</td>}
                    <td>
                      <div>{fechaCorta(c.asignado_at)}{c.asignado_por ? <span style={{ color: "var(--text-muted)" }}> · {usuarioCorto(c.asignado_por)}</span> : null}</div>
                      {c.nota ? <div style={{ fontSize: 11.5, color: "var(--text-soft)", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }} title={c.nota}>«{c.nota}»</div> : null}
                    </td>
                    <td>
                      {s ? (
                        <>
                          <span className="fc-chip" style={{ background: s.bg, color: s.color }}>{s.nombre}</span>
                          <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 2 }}>{fechaCorta(c.seguimiento_at)}</div>
                          {c.seguimiento_nota ? <div style={{ fontSize: 11.5, color: "var(--text-soft)", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }} title={c.seguimiento_nota}>«{c.seguimiento_nota}»</div> : null}
                        </>
                      ) : (
                        <span style={{ color: "#b45309", fontWeight: 600 }}>Sin gestionar</span>
                      )}
                    </td>
                    <td>
                      <div className="fc-acciones">
                        <button type="button" className={`fc-btn${s ? "" : " fc-fuerte"}`} onClick={() => setRegistrando(c)} title="Anotar en qué quedó: contactado, cotizó, compró o descartado"><ClipboardCheck size={12} /> {s ? "Cambiar" : "Seguimiento"}</button>
                        {c.telefono_whatsapp ? (
                          <a className="fc-btn fc-icono fc-wsp" href={`https://wa.me/${c.telefono_whatsapp}`} target="_blank" rel="noopener noreferrer" title="Escribirle por WhatsApp" aria-label={`Escribir por WhatsApp a ${c.nombre || c.email}`}><MessageCircle size={13} /></a>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                  {expandido && (
                    <tr>
                      <td colSpan={columnas} style={{ padding: 0 }}>
                        <div style={{ padding: "12px 14px", background: "var(--bg)", display: "flex", gap: "14px 24px", flexWrap: "wrap", alignItems: "flex-start" }}>
                          <div style={{ flex: "2 1 380px", minWidth: 0 }}>
                            <span style={etiqueta}>Historial en la campaña</span>
                            {historial.length === 0 ? (
                              <div style={{ fontSize: 12.5, color: "var(--text-muted)" }}>Sin gestiones registradas.</div>
                            ) : (
                              <ul className="fc-historial">
                                {historial.map((h, i) => (
                                  <li key={`${h.fecha}-${i}`}>
                                    <time dateTime={h.fecha}>{fechaHora(h.fecha)}</time>
                                    <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>
                                      <b>{NOMBRE_ACCION[h.accion] || h.accion}</b>
                                      <span style={{ color: "var(--text-muted)" }}> · {h.usuario ? usuarioCorto(h.usuario) : "automático"}</span>
                                      {h.detalle ? <span style={{ display: "block", color: "var(--text-soft)", whiteSpace: "pre-wrap" }}>{h.detalle}</span> : null}
                                    </span>
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>
                          {c.whatsapp_respuesta || c.nota ? (
                            <div style={{ flex: "1 1 260px", minWidth: 0, display: "flex", flexDirection: "column", gap: 12 }}>
                              {c.whatsapp_respuesta ? <div><span style={etiqueta}>Lo que respondió por WhatsApp</span><div className="fc-respuesta">{c.whatsapp_respuesta}</div></div> : null}
                              {c.nota ? <div><span style={etiqueta}>Última nota de la campaña</span><div style={{ fontSize: 12.5, lineHeight: 1.5, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{c.nota}</div></div> : null}
                            </div>
                          ) : null}
                        </div>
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
            {filtrados.length !== contactos.length ? ` (de ${num(contactos.length)} asignados)` : ""}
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
    </div>
  );
}
