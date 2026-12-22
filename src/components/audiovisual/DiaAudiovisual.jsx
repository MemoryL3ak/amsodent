import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronLeft, ChevronRight, Clock, Download, ExternalLink, FileText, ImagePlus, Link2, MapPin, Pencil, Plus, Trash2, User, X } from "lucide-react";
import { api } from "../../lib/api";
import CampoFecha from "../ui/CampoFecha";
import ConfirmModal from "../ConfirmModal";
import VisorImagen from "./VisorImagen";
import { ACEPTA_ARCHIVOS, MAX_ARCHIVO_MB, diasEntre, estadoDe, fechaLarga, hacerMiniatura, horario, pesoTexto, revisarArchivo, sumarDias, tipoDe } from "../../lib/audiovisual";

/* ── Un día del calendario Audiovisual/RRSS (2026-12-22) ─────────────────────
   Pedido de Ariel: «Debe permitir abrir el día y agregar detalles por cada día,
   pauta de grabación, observaciones, imágenes, etc.».

   Todo se guarda al momento, salvo las observaciones, que tienen su botón: si
   quedan sin guardar, al cerrar o cambiar de día se pregunta. */
const puntoVacio = { hora: "", titulo: "", detalle: "" };
const ordenar = (lista) => [...lista].sort((a, b) => String(a.hora || "99").localeCompare(String(b.hora || "99")) || a.id - b.id);

export default function DiaAudiovisual({ fecha, version, equipo, onIrA, onCerrar, onCambio, onNueva, onEditar }) {
  const [dia, setDia] = useState(null);
  const [error, setError] = useState("");
  const [obs, setObs] = useState("");
  const [guardandoObs, setGuardandoObs] = useState(false);
  const [nuevo, setNuevo] = useState(puntoVacio);
  const [editando, setEditando] = useState(null); // punto de la pauta en edición
  const [ocupado, setOcupado] = useState(false);
  const [subida, setSubida] = useState(null); // { hechos, total }
  const [encima, setEncima] = useState(false);
  const [enlace, setEnlace] = useState(null); // { url, nombre } con el formulario abierto
  const [borrar, setBorrar] = useState(null); // { que: "punto" | "archivo", item }
  const [salida, setSalida] = useState(null); // acción en espera por observaciones sin guardar
  const [viendo, setViendo] = useState(null);
  const inputRef = useRef(null);
  const obsRef = useRef({ guardada: "", texto: "" });
  useEffect(() => { obsRef.current.texto = obs; }, [obs]);

  const cargar = useCallback(async () => {
    try {
      const r = await api.get(`/audiovisual/dias/${fecha}`);
      // Al volver a leer el día no se pierde lo que se estaba escribiendo; se conserva
      // también su versión, para que el servidor avise si otra persona guardó entremedio.
      const sinTocar = obsRef.current.texto === obsRef.current.guardada;
      setDia((d) => (sinTocar || !d ? r : { ...r, observaciones: d.observaciones, observaciones_version: d.observaciones_version, observaciones_por: d.observaciones_por }));
      if (sinTocar) {
        setObs(r.observaciones || "");
        obsRef.current.guardada = r.observaciones || "";
      }
      setError("");
    } catch (e) {
      setError(e?.message || "No se pudo abrir el día.");
    }
  }, [fecha]);
  useEffect(() => { cargar(); }, [cargar, version]);

  const obsPendiente = !!dia && obs.trim() !== (dia.observaciones || "").trim();
  const pendiente = obsPendiente || !!nuevo.titulo.trim() || !!editando;
  const salir = useCallback((accion) => { if (pendiente) setSalida(() => accion); else accion(); }, [pendiente]);

  // Escape cierra el día, si no hay otra ventana encima.
  useEffect(() => {
    const tecla = (e) => {
      if (e.key !== "Escape" || viendo || borrar || salida || e.defaultPrevented) return;
      if (document.querySelector(".av-ventana, .react-datepicker")) return;
      salir(onCerrar);
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [salir, onCerrar, viendo, borrar, salida]);

  const cambiar = (cambios) => setDia((d) => ({ ...d, ...cambios }));
  const intentar = async (tarea, porDefecto) => {
    setOcupado(true);
    setError("");
    try {
      await tarea();
      onCambio();
      return true;
    } catch (e) {
      setError(e?.message || porDefecto);
      return false;
    } finally {
      setOcupado(false);
    }
  };

  /* ── Pauta ── */
  async function agregarPunto(e) {
    e.preventDefault();
    if (!nuevo.titulo.trim() || ocupado) return;
    await intentar(async () => {
      const r = await api.post(`/audiovisual/dias/${fecha}/pauta`, nuevo);
      setDia((d) => ({ ...d, pauta: ordenar([...d.pauta, r.punto]) }));
      setNuevo(puntoVacio);
    }, "No se pudo agregar a la pauta.");
  }
  const reemplazar = (punto) => setDia((d) => ({ ...d, pauta: ordenar(d.pauta.map((p) => (p.id === punto.id ? punto : p))) }));
  async function guardarPunto(e) {
    e.preventDefault();
    if (!editando.titulo.trim() || ocupado) return;
    await intentar(async () => {
      const r = await api.put(`/audiovisual/pauta/${editando.id}`, { hora: editando.hora, titulo: editando.titulo, detalle: editando.detalle });
      reemplazar(r.punto);
      setEditando(null);
    }, "No se pudo guardar el punto.");
  }
  async function marcar(p) {
    reemplazar({ ...p, listo: !p.listo }); // se ve al tiro; si falla, vuelve atrás
    if (!(await intentar(() => api.put(`/audiovisual/pauta/${p.id}`, { listo: !p.listo }), "No se pudo marcar el punto."))) reemplazar(p);
  }

  /* ── Observaciones ── */
  async function guardarObs() {
    setGuardandoObs(true);
    const ok = await intentar(async () => {
      const r = await api.put(`/audiovisual/dias/${fecha}/observaciones`, { observaciones: obs, version: dia.observaciones_version });
      obsRef.current.guardada = r.observaciones;
      cambiar(r);
      setObs(r.observaciones);
    }, "No se pudieron guardar las observaciones.");
    setGuardandoObs(false);
    return ok;
  }

  /* ── Imágenes, archivos y enlaces ── */
  async function subir(lista) {
    const files = [...(lista || [])];
    if (!files.length || subida) return;
    const fallas = [];
    setError("");
    setSubida({ hechos: 0, total: files.length });
    // De a uno: así una foto que falla no detiene al resto.
    for (const [i, f] of files.entries()) {
      const malo = revisarArchivo(f);
      if (malo) fallas.push(`«${f.name}»: ${malo}`);
      else {
        try {
          const fd = new FormData();
          fd.append("archivo", f);
          const mini = await hacerMiniatura(f);
          if (mini) fd.append("miniatura", mini, "miniatura.jpg");
          const r = await api.postForm(`/audiovisual/dias/${fecha}/archivos`, fd);
          setDia((d) => ({ ...d, archivos: [...d.archivos, r.archivo] }));
        } catch (e) {
          fallas.push(`«${f.name}»: ${e?.message || "no se pudo subir"}`);
        }
      }
      setSubida({ hechos: i + 1, total: files.length });
    }
    setSubida(null);
    if (fallas.length) setError(`No se subió: ${fallas.join(". ")}`);
    if (fallas.length < files.length) onCambio();
  }
  async function agregarEnlace(e) {
    e.preventDefault();
    if (!enlace.url.trim() || ocupado) return;
    await intentar(async () => {
      const r = await api.post(`/audiovisual/dias/${fecha}/enlaces`, enlace);
      setDia((d) => ({ ...d, archivos: [...d.archivos, r.archivo] }));
      setEnlace(null);
    }, "No se pudo agregar el enlace.");
  }
  async function descargar(a) {
    try {
      const r = await api.get(`/audiovisual/archivos/${a.id}/url`);
      if (r?.url) window.open(r.url, "_blank", "noopener");
    } catch (e) {
      setError(e?.message || "No se pudo abrir el archivo.");
    }
  }

  async function confirmarBorrado() {
    const { que, item } = borrar;
    setBorrar(null);
    await intentar(async () => {
      await api.delete(que === "punto" ? `/audiovisual/pauta/${item.id}` : `/audiovisual/archivos/${item.id}`);
      setDia((d) => (que === "punto" ? { ...d, pauta: d.pauta.filter((p) => p.id !== item.id) } : { ...d, archivos: d.archivos.filter((x) => x.id !== item.id) }));
    }, "No se pudo eliminar.");
  }

  const nombreDe = (email) => (equipo || []).find((p) => p.email === email)?.nombre || email;
  const imagenes = (dia?.archivos || []).filter((a) => a.clase === "imagen");
  const otros = (dia?.archivos || []).filter((a) => a.clase !== "imagen");
  const listos = (dia?.pauta || []).filter((p) => p.listo).length;

  return createPortal(
    <div className="av-fondo av-fondo-lado" onMouseDown={(e) => { if (e.target === e.currentTarget) salir(onCerrar); }}>
      <aside
        className="av-panel"
        role="dialog"
        aria-modal="true"
        aria-label={fechaLarga(fecha)}
        onDragOver={(e) => { if ([...e.dataTransfer.types].includes("Files")) { e.preventDefault(); setEncima(true); } }}
        onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setEncima(false); }}
        onDrop={(e) => { if (!e.dataTransfer.files.length) return; e.preventDefault(); setEncima(false); if (dia) subir(e.dataTransfer.files); }}
      >
        <header className="av-panel-cabeza">
          <button type="button" className="btn btn-secondary btn-sm av-icono" onClick={() => salir(() => onIrA(sumarDias(fecha, -1)))} aria-label="Día anterior"><ChevronLeft size={16} /></button>
          <h2>{fechaLarga(fecha)}</h2>
          <button type="button" className="btn btn-secondary btn-sm av-icono" onClick={() => salir(() => onIrA(sumarDias(fecha, 1)))} aria-label="Día siguiente"><ChevronRight size={16} /></button>
          <button type="button" className="btn btn-ghost av-icono av-cerrar" onClick={() => salir(onCerrar)} aria-label="Cerrar"><X size={18} /></button>
        </header>

        {/* Fuera de lo que se desplaza: se ve aunque se esté al final del día. */}
        {error && <div className="av-error av-error-panel" role="alert"><span>{error}</span><button type="button" onClick={() => setError("")} aria-label="Cerrar el aviso"><X size={14} /></button></div>}
        <div className="av-panel-cuerpo">
          {!dia && !error && <p className="av-vacio">Cargando…</p>}
          {dia && (
            <>
              <section className="av-seccion">
                <div className="av-seccion-cabeza">
                  <h3>Actividades</h3>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={onNueva}><Plus size={14} /> Agregar actividad</button>
                </div>
                {dia.actividades.length === 0 && <p className="av-vacio">Sin actividades este día.</p>}
                {dia.actividades.map((a) => {
                  const t = tipoDe(a.tipo);
                  const largo = diasEntre(a.fecha_inicio, a.fecha_fin) + 1;
                  return (
                    <article key={a.id} className="av-actividad" style={{ "--av-color": t.color }}>
                      <div>
                        <strong className={a.estado === "cancelada" ? "av-tachado" : ""}>{a.titulo}</strong>
                        <p className="av-datos">
                          <span className="av-datos-tipo">{t.label}</span>
                          <span><Clock size={12} /> {horario(a)}</span>
                          {largo > 1 && <span>Día {diasEntre(a.fecha_inicio, fecha) + 1} de {largo}</span>}
                          {a.lugar && <span><MapPin size={12} /> {a.lugar}</span>}
                          {(a.responsable_email || a.participantes) && <span><User size={12} /> {[a.responsable_email && nombreDe(a.responsable_email), a.participantes].filter(Boolean).join(" · ")}</span>}
                        </p>
                        {a.detalle && <p className="av-texto">{a.detalle}</p>}
                      </div>
                      <span className={`badge ${estadoDe(a.estado).clase}`}>{estadoDe(a.estado).label}</span>
                      <button type="button" className="btn btn-ghost btn-sm av-icono" onClick={() => onEditar(a)} title="Editar la actividad" aria-label={`Editar ${a.titulo}`}><Pencil size={14} /></button>
                    </article>
                  );
                })}
              </section>

              <section className="av-seccion">
                <div className="av-seccion-cabeza">
                  <h3>Pauta de grabación</h3>
                  {dia.pauta.length > 0 && <span className="av-cuenta">{listos} de {dia.pauta.length} {dia.pauta.length === 1 ? "listo" : "listos"}</span>}
                </div>
                {dia.pauta.length > 0 && (
                  <ol className="av-pauta">
                    {dia.pauta.map((p) =>
                      editando?.id === p.id ? (
                        <li key={p.id} className="editando">
                          <FormPunto punto={editando} onPunto={setEditando} onGuardar={guardarPunto} ocupado={ocupado} texto="Guardar" onCancelar={() => setEditando(null)} />
                        </li>
                      ) : (
                        <li key={p.id} className={p.listo ? "listo" : ""}>
                          <button type="button" role="checkbox" aria-checked={p.listo} className="av-check" onClick={() => marcar(p)} disabled={ocupado} aria-label={`${p.titulo}: marcar como ${p.listo ? "pendiente" : "listo"}`}>{p.listo && <Check size={13} strokeWidth={3} />}</button>
                          <time>{p.hora || ""}</time>
                          <div>
                            <span className="av-punto">{p.titulo}</span>
                            {p.detalle && <p className="av-texto">{p.detalle}</p>}
                          </div>
                          <span className="av-acciones">
                            <button type="button" className="btn btn-ghost btn-sm av-icono" onClick={() => setEditando({ id: p.id, hora: p.hora || "", titulo: p.titulo, detalle: p.detalle || "" })} disabled={ocupado} title="Editar" aria-label={`Editar ${p.titulo}`}><Pencil size={13} /></button>
                            <button type="button" className="btn btn-ghost btn-sm av-icono" onClick={() => setBorrar({ que: "punto", item: p })} disabled={ocupado} title="Eliminar" aria-label={`Eliminar ${p.titulo}`}><Trash2 size={13} /></button>
                          </span>
                        </li>
                      ),
                    )}
                  </ol>
                )}
                <FormPunto punto={nuevo} onPunto={setNuevo} onGuardar={agregarPunto} ocupado={ocupado} texto="Agregar" />
              </section>

              <section className="av-seccion">
                <div className="av-seccion-cabeza"><h3>Observaciones</h3></div>
                <textarea className="input av-obs" rows={4} maxLength={8000} value={obs} onChange={(e) => setObs(e.target.value)} aria-label="Observaciones del día" />
                <div className="av-obs-pie">
                  <span>{obsPendiente ? "Sin guardar" : dia.observaciones && dia.observaciones_por ? `Última edición: ${nombreDe(dia.observaciones_por)}` : ""}</span>
                  <button type="button" className="btn btn-primary btn-sm" onClick={guardarObs} disabled={!obsPendiente || guardandoObs}>{guardandoObs ? "Guardando…" : "Guardar observaciones"}</button>
                </div>
              </section>

              <section className={`av-seccion av-archivos${encima ? " encima" : ""}`}>
                <div className="av-seccion-cabeza">
                  <h3>Imágenes, archivos y enlaces</h3>
                  <div>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEnlace(enlace ? null : { url: "", nombre: "" })} aria-expanded={!!enlace}><Link2 size={14} /> Agregar enlace</button>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => inputRef.current?.click()} disabled={!!subida}><ImagePlus size={14} /> {subida ? `Subiendo ${Math.min(subida.hechos + 1, subida.total)} de ${subida.total}…` : "Subir imágenes o archivos"}</button>
                    <input ref={inputRef} type="file" multiple hidden accept={ACEPTA_ARCHIVOS} onChange={(e) => { const l = [...e.target.files]; e.target.value = ""; subir(l); }} />
                  </div>
                </div>
                {enlace && (
                  <form className="av-enlace" onSubmit={agregarEnlace}>
                    <input className="input" value={enlace.url} onChange={(e) => setEnlace({ ...enlace, url: e.target.value })} placeholder="Pega el enlace (Drive, YouTube, Instagram…)" aria-label="Enlace" autoFocus />
                    <input className="input" value={enlace.nombre} onChange={(e) => setEnlace({ ...enlace, nombre: e.target.value })} placeholder="Nombre (opcional)" aria-label="Nombre del enlace" maxLength={160} />
                    <button type="submit" className="btn btn-primary" disabled={!enlace.url.trim() || ocupado}>Agregar</button>
                  </form>
                )}
                {dia.archivos.length === 0 && !enlace && <p className="av-vacio">También puedes arrastrar los archivos hasta esta ventana. Hasta {MAX_ARCHIVO_MB} MB cada uno; un video más largo va como enlace.</p>}
                {imagenes.length > 0 && (
                  <ul className="av-imagenes">
                    {imagenes.map((a) => (
                      <li key={a.id}>
                        <button type="button" onClick={() => setViendo(a.id)} title={a.nombre} aria-label={`Ver ${a.nombre}`}>{a.vista ? <img src={a.vista} alt="" loading="lazy" /> : <FileText size={22} />}</button>
                        <button type="button" className="av-quitar" onClick={() => setBorrar({ que: "archivo", item: a })} disabled={ocupado} title="Eliminar" aria-label={`Eliminar ${a.nombre}`}><Trash2 size={13} /></button>
                      </li>
                    ))}
                  </ul>
                )}
                {otros.length > 0 && (
                  <ul className="av-otros">
                    {otros.map((a) => (
                      <li key={a.id}>
                        {a.clase === "enlace" ? (
                          <a href={a.url} target="_blank" rel="noopener noreferrer"><ExternalLink size={14} /> <span>{a.nombre}</span></a>
                        ) : (
                          <button type="button" onClick={() => descargar(a)}><Download size={14} /> <span>{a.nombre}</span></button>
                        )}
                        <small>{a.clase === "enlace" ? "Enlace" : pesoTexto(a.bytes)}</small>
                        <button type="button" className="btn btn-ghost btn-sm av-icono" onClick={() => setBorrar({ que: "archivo", item: a })} disabled={ocupado} title="Eliminar" aria-label={`Eliminar ${a.nombre}`}><Trash2 size={13} /></button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </>
          )}
        </div>
      </aside>

      {viendo && imagenes.length > 0 && <VisorImagen imagenes={imagenes} id={viendo} onVer={setViendo} onDescargar={descargar} onCerrar={() => setViendo(null)} />}
      {borrar && (
        <ConfirmModal
          open
          title={borrar.que === "punto" ? "Eliminar de la pauta" : borrar.item.clase === "enlace" ? "Eliminar el enlace" : "Eliminar el archivo"}
          message={<>Se elimina «{borrar.que === "punto" ? borrar.item.titulo : borrar.item.nombre}». No se puede deshacer.</>}
          onConfirm={confirmarBorrado}
          onCancel={() => setBorrar(null)}
        />
      )}
      {salida && (
        <ConfirmModal
          open
          title="Hay cambios sin guardar"
          message={[obsPendiente && "las observaciones", (nuevo.titulo.trim() || editando) && "un punto de la pauta"].filter(Boolean).join(" y ").replace(/^./, (c) => c.toUpperCase()) + " de este día no se han guardado."}
          confirmText="Salir sin guardar"
          cancelText="Seguir editando"
          confirmTone="warning"
          onConfirm={() => { const accion = salida; setSalida(null); accion(); }}
          onCancel={() => setSalida(null)}
        />
      )}
    </div>,
    document.body,
  );
}

function FormPunto({ punto, onPunto, onGuardar, onCancelar, ocupado, texto }) {
  const poner = (k) => (e) => onPunto({ ...punto, [k]: e.target.value });
  return (
    <form className="av-form-punto" onSubmit={onGuardar}>
      <CampoFecha type="time" value={punto.hora} onChange={poner("hora")} placeholder="Hora" title="Hora (opcional)" />
      <input className="input" value={punto.titulo} onChange={poner("titulo")} maxLength={200} placeholder="Qué se graba" aria-label="Qué se graba" autoFocus={!!onCancelar} />
      <textarea className="input" rows={1} value={punto.detalle} onChange={poner("detalle")} maxLength={2000} placeholder="Detalle: toma, guion, quién aparece… (opcional)" aria-label="Detalle del punto" />
      <span>
        {onCancelar && <button type="button" className="btn btn-secondary btn-sm" onClick={onCancelar} disabled={ocupado}>Cancelar</button>}
        <button type="submit" className="btn btn-primary btn-sm" disabled={!punto.titulo.trim() || ocupado}>{texto}</button>
      </span>
    </form>
  );
}
