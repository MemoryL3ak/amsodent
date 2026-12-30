import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Clapperboard, ImagePlus, Link2, Trash2, X } from "lucide-react";
import { api } from "../../lib/api";
import DropdownSelect from "../ui/DropdownSelect";
import CampoFecha from "../ui/CampoFecha";
import ConfirmModal from "../ConfirmModal";
import ListaArchivos from "./ListaArchivos";
import VisorImagen from "./VisorImagen";
import { ACEPTA_ARCHIVOS, ESTADOS, MAX_ARCHIVO_MB, TIPOS, diasEntre, fechaCorta, fechaLarga, formularioArchivo, hacerMiniatura, rangoTexto, revisarArchivo, sumarDias } from "../../lib/audiovisual";

/* ── Nueva actividad / Editar actividad (2026-12-22) ─────────────────────────
   Una actividad dura un día o un rango de días. Al cambiar la fecha de una que
   ya existe se puede llevar también lo anotado en sus días.

   (2026-12-29) También se agregan imágenes, archivos y enlaces. Son del DÍA,
   igual que los que se suben al abrirlo; si la actividad dura varios días se
   elige en cuál quedan. Lo nuevo espera en `pendientes` y se sube al guardar:
   así «Cancelar» no deja nada suelto y al crear ya existe la actividad. */
const vacia = (fecha) => ({ titulo: "", tipo: "grabacion", estado: "planificada", fecha_inicio: fecha, fecha_fin: fecha, hora_inicio: "", hora_fin: "", lugar: "", responsable_email: "", participantes: "", detalle: "" });

export default function VentanaActividad({ actividad, fecha, equipo, borrar: puedeBorrar = true, onCerrar, onGuardada, onEliminada, onCambio }) {
  // La que está guardada. Al crear parte vacía, y se llena si la actividad se
  // guardó pero un archivo no subió: reintentar no la crea dos veces.
  const [base, setBase] = useState(actividad || null);
  const editando = !!base;
  const [f, setF] = useState(() => (actividad ? Object.fromEntries(Object.keys(vacia("")).map((k) => [k, actividad[k] ?? ""])) : vacia(fecha)));
  const [mover, setMover] = useState(true);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState("");
  const [confirmar, setConfirmar] = useState(false);
  const [numDia, setNumDia] = useState(() => (actividad && fecha ? Math.max(0, diasEntre(actividad.fecha_inicio, fecha)) : 0)); // 0 = primer día
  const [guardados, setGuardados] = useState(null); // { dia, archivos } lo que ya tiene el día
  const [recarga, setRecarga] = useState(0);
  const [pendientes, setPendientes] = useState([]);
  const [preparando, setPreparando] = useState(false);
  const [subida, setSubida] = useState(null); // { hechos, total }
  const [enlace, setEnlace] = useState(null); // { url, nombre } con el formulario abierto
  const [encima, setEncima] = useState(false);
  const [viendo, setViendo] = useState(null);
  const [borrar, setBorrar] = useState(null);
  const inputRef = useRef(null);
  const clave = useRef(0);
  const vistas = useRef(new Set()); // miniaturas en memoria, se liberan al cerrar
  useEffect(() => { const v = vistas.current; return () => v.forEach((u) => URL.revokeObjectURL(u)); }, []);

  const poner = (cambios) => { setF((p) => ({ ...p, ...cambios })); setError(""); };
  const campo = (k, extra = {}) => ({ value: f[k], onChange: (e) => poner({ [k]: e.target.value }), className: "input", ...extra });

  // Al mover el inicio, el término se corre lo mismo: el rango conserva su largo.
  function cambiarInicio(v) {
    if (!v) return poner({ fecha_inicio: "" });
    const largo = f.fecha_inicio && f.fecha_fin ? Math.max(0, diasEntre(f.fecha_inicio, f.fecha_fin)) : 0;
    const fin = new Date(`${v}T00:00:00Z`);
    fin.setUTCDate(fin.getUTCDate() + largo);
    return poner({ fecha_inicio: v, fecha_fin: fin.toISOString().slice(0, 10) });
  }

  const dias = f.fecha_inicio && f.fecha_fin ? diasEntre(f.fecha_inicio, f.fecha_fin) + 1 : 0;
  const falta = f.titulo.trim().length < 3 ? "Falta el título" : !f.fecha_inicio || !f.fecha_fin ? "Falta la fecha" : dias < 1 ? "El término es anterior al inicio" : "";
  const cambioFecha = editando && !!f.fecha_inicio && f.fecha_inicio !== base.fecha_inicio;

  /* ── Imágenes, archivos y enlaces ── */
  const enRango = (n) => Math.min(n, Math.max(0, dias - 1)); // si el rango se acorta, pasan al último día
  const diaActual = enRango(numDia);
  const fechaDe = (n) => sumarDias(f.fecha_inicio, enRango(n));
  const destino = dias > 0 ? fechaDe(numDia) : "";
  // Lo ya guardado se muestra desde donde está hoy: si se va a mover con la
  // actividad, sigue en la fecha anterior hasta que se guarde.
  const seMueve = cambioFecha && mover && diaActual <= diasEntre(base.fecha_inicio, base.fecha_fin);
  const diaVer = editando && destino ? (seMueve ? sumarDias(base.fecha_inicio, diaActual) : destino) : "";
  useEffect(() => {
    if (!diaVer) return undefined;
    let vivo = true;
    api.get(`/audiovisual/dias/${diaVer}`)
      .then((r) => { if (vivo) setGuardados({ dia: diaVer, archivos: r?.archivos || [] }); })
      .catch((e) => { if (vivo) { setGuardados({ dia: diaVer, archivos: [] }); setError(e?.message || "No se pudieron cargar los archivos del día."); } });
    return () => { vivo = false; };
  }, [diaVer, recarga]);
  const cargandoArchivos = !!diaVer && guardados?.dia !== diaVer;
  const yaSubidos = diaVer && !cargandoArchivos ? guardados.archivos : [];
  const imagenes = yaSubidos.filter((a) => a.clase === "imagen");
  const lista = [...yaSubidos, ...pendientes.filter((p) => enRango(p.numDia) === diaActual)];
  const opcionesDia = Array.from({ length: Math.min(Math.max(dias, 0), 92) }, (_, i) => ({ value: String(i), label: `Día ${i + 1}: ${fechaCorta(sumarDias(f.fecha_inicio, i))}` }));

  const nuevoPendiente = (datos) => ({ id: `p${++clave.current}`, pendiente: true, numDia: diaActual, ...datos });
  async function agregarArchivos(files) {
    if (!files.length || ocupado || preparando) return;
    const fallas = [];
    setError("");
    setPreparando(true);
    for (const file of files) {
      const malo = revisarArchivo(file);
      if (malo) { fallas.push(`«${file.name}»: ${malo}`); continue; }
      const miniatura = await hacerMiniatura(file);
      const vista = miniatura ? URL.createObjectURL(miniatura) : null;
      if (vista) vistas.current.add(vista);
      const p = nuevoPendiente({ clase: miniatura ? "imagen" : "archivo", nombre: file.name, bytes: file.size, file, miniatura, vista });
      setPendientes((x) => [...x, p]);
    }
    setPreparando(false);
    if (fallas.length) setError(`No se agregó: ${fallas.join(". ")}`);
  }
  const enlacePendiente = () => nuevoPendiente({ clase: "enlace", nombre: enlace.nombre.trim() || enlace.url.trim(), url: enlace.url.trim(), titulo: enlace.nombre.trim() });
  function agregarEnlace() {
    if (!enlace?.url.trim() || ocupado) return;
    const p = enlacePendiente();
    setPendientes((x) => [...x, p]);
    setEnlace(null);
    setError("");
  }
  const enterEnEnlace = (e) => { if (e.key === "Enter") { e.preventDefault(); agregarEnlace(); } }; // sin esto, Enter guarda la actividad

  /* Sube de a uno lo que está en espera. Devuelve lo que no se pudo subir. */
  async function subirPendientes(porSubir) {
    const quedan = [];
    for (const [i, p] of porSubir.entries()) {
      setSubida({ hechos: i, total: porSubir.length });
      const ruta = `/audiovisual/dias/${fechaDe(p.numDia)}`;
      try {
        if (p.clase === "enlace") await api.post(`${ruta}/enlaces`, { url: p.url, nombre: p.titulo });
        else await api.postForm(`${ruta}/archivos`, formularioArchivo(p.file, p.miniatura));
      } catch (e) {
        quedan.push({ ...p, falla: e?.message || "no se pudo subir" });
      }
    }
    setSubida(null);
    return quedan;
  }
  async function descargar(a) {
    try {
      const r = await api.get(`/audiovisual/archivos/${a.id}/url`);
      if (r?.url) window.open(r.url, "_blank", "noopener");
    } catch (e) {
      setError(e?.message || "No se pudo abrir el archivo.");
    }
  }
  async function eliminarArchivo() {
    const { id } = borrar;
    setBorrar(null);
    setOcupado(true);
    setError("");
    try {
      await api.delete(`/audiovisual/archivos/${id}`);
      setGuardados((g) => (g ? { ...g, archivos: g.archivos.filter((a) => a.id !== id) } : g));
      onCambio();
    } catch (e) {
      setError(e?.message || "No se pudo eliminar.");
    }
    setOcupado(false);
  }

  const opcionesEquipo = useMemo(() => {
    const lista = (equipo || []).map((p) => ({ value: p.email, label: p.nombre }));
    if (f.responsable_email && !lista.some((o) => o.value === f.responsable_email)) lista.push({ value: f.responsable_email, label: f.responsable_email });
    return [{ value: "", label: "Sin responsable" }, ...lista];
  }, [equipo, f.responsable_email]);

  async function guardar(e) {
    e.preventDefault();
    if (falta || ocupado || preparando) return;
    setOcupado(true);
    setError("");
    let r;
    try {
      r = editando ? await api.put(`/audiovisual/actividades/${base.id}`, { ...f, mover_detalle: cambioFecha && mover }) : await api.post("/audiovisual/actividades", f);
    } catch (err) {
      setError(err?.message || "No se pudo guardar la actividad.");
      setOcupado(false);
      return;
    }
    // Un enlace escrito sin apretar «Agregar» también se guarda.
    const quedan = await subirPendientes(enlace?.url.trim() ? [...pendientes, enlacePendiente()] : pendientes);
    if (!quedan.length) return onGuardada(r);
    setBase(r.actividad);
    setPendientes(quedan);
    setEnlace(null);
    setRecarga((n) => n + 1);
    setOcupado(false);
    setError([r.aviso, `La actividad quedó guardada, pero no se subió: ${quedan.map((p) => `«${p.nombre}»: ${p.falla}`).join(". ")}`].filter(Boolean).join(" "));
    onCambio();
  }

  async function eliminar() {
    setConfirmar(false);
    setOcupado(true);
    try {
      await api.delete(`/audiovisual/actividades/${base.id}`);
      onEliminada(base);
    } catch (err) {
      setError(err?.message || "No se pudo eliminar la actividad.");
      setOcupado(false);
    }
  }

  return createPortal(
    <div
      className="av-fondo av-fondo-centro"
      // Con archivos en espera, un clic afuera no los descarta: hay que usar «Cancelar».
      onMouseDown={(e) => { if (e.target === e.currentTarget && !ocupado && !preparando && !pendientes.length) onCerrar(); }}
      onDragOver={(e) => { if ([...e.dataTransfer.types].includes("Files")) { e.preventDefault(); setEncima(true); } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setEncima(false); }}
      onDrop={(e) => { if (!e.dataTransfer.files.length) return; e.preventDefault(); setEncima(false); agregarArchivos([...e.dataTransfer.files]); }}
    >
      <form className="av-ventana" role="dialog" aria-modal="true" aria-label={editando ? "Editar actividad" : "Nueva actividad"} onSubmit={guardar}>
        <header className="av-ventana-cabeza">
          <strong><Clapperboard size={17} /> {editando ? "Editar actividad" : "Nueva actividad"}</strong>
          <button type="button" className="btn btn-ghost av-icono" onClick={onCerrar} disabled={ocupado} aria-label="Cerrar"><X size={17} /></button>
        </header>

        <div className="av-ventana-cuerpo">
          <label className="av-campo">
            <span>Título *</span>
            <input {...campo("titulo", { maxLength: 160, autoFocus: !editando, placeholder: "Ej.: Grabación en Clínica Providencia" })} />
          </label>
          <div className="av-dos">
            <div className="av-campo">
              <span>Tipo *</span>
              <DropdownSelect value={f.tipo} onChange={(v) => poner({ tipo: v })} options={TIPOS} minWidth={0} style={{ width: "100%" }} title="Tipo de actividad" />
            </div>
            <div className="av-campo">
              <span>Estado</span>
              <DropdownSelect value={f.estado} onChange={(v) => poner({ estado: v })} options={ESTADOS} minWidth={0} style={{ width: "100%" }} title="Estado de la actividad" />
            </div>
          </div>
          <div className="av-cuatro">
            <div className="av-campo">
              <span>Desde *</span>
              <CampoFecha value={f.fecha_inicio} onChange={(e) => cambiarInicio(e.target.value)} isClearable={false} style={{ width: "100%" }} title="Primer día" />
            </div>
            <div className="av-campo">
              <span>Hasta *</span>
              <CampoFecha value={f.fecha_fin} min={f.fecha_inicio} onChange={(e) => poner({ fecha_fin: e.target.value })} isClearable={false} style={{ width: "100%" }} title="Último día" />
            </div>
            <div className="av-campo">
              <span>Hora de inicio</span>
              <CampoFecha type="time" value={f.hora_inicio} onChange={(e) => poner({ hora_inicio: e.target.value, ...(e.target.value ? {} : { hora_fin: "" }) })} style={{ width: "100%" }} />
            </div>
            <div className="av-campo">
              <span>Hora de término</span>
              <CampoFecha type="time" value={f.hora_fin} onChange={(e) => poner({ hora_fin: e.target.value })} disabled={!f.hora_inicio} style={{ width: "100%" }} />
            </div>
          </div>
          <p className="av-nota">{dias > 1 ? `Dura ${dias} días${f.hora_inicio ? ", con el mismo horario cada día" : ""}.` : dias === 1 ? "Dura un día. Para un rango, cambia «Hasta»." : ""}{!f.hora_inicio && dias > 0 ? " Sin hora queda como todo el día." : ""}</p>
          {cambioFecha && (
            <label className="av-mover">
              <input type="checkbox" checked={mover} onChange={(e) => setMover(e.target.checked)} />
              <span>Mover también la pauta, las observaciones y las imágenes a la fecha nueva. <small>Si un día lo comparte con otra actividad, lo anotado ese día no se mueve.</small></span>
            </label>
          )}
          <div className="av-dos">
            <label className="av-campo">
              <span>Lugar</span>
              <input {...campo("lugar", { maxLength: 200 })} />
            </label>
            <div className="av-campo">
              <span>Responsable</span>
              <DropdownSelect value={f.responsable_email} onChange={(v) => poner({ responsable_email: v })} options={opcionesEquipo} minWidth={0} style={{ width: "100%" }} title="Responsable" />
            </div>
          </div>
          <label className="av-campo">
            <span>Participantes</span>
            <input {...campo("participantes", { maxLength: 300, placeholder: "Quiénes van o aparecen" })} />
          </label>
          <label className="av-campo">
            <span>Descripción</span>
            <textarea {...campo("detalle", { rows: 3, maxLength: 3000 })} />
          </label>

          <section className={`av-adjuntos av-archivos${encima ? " encima" : ""}`} aria-label="Imágenes, archivos y enlaces">
            <div className="av-seccion-cabeza">
              <h3>Imágenes, archivos y enlaces</h3>
              <div>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEnlace(enlace ? null : { url: "", nombre: "" })} disabled={ocupado} aria-expanded={!!enlace}><Link2 size={14} /> Agregar enlace</button>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => inputRef.current?.click()} disabled={ocupado || preparando}><ImagePlus size={14} /> {preparando ? "Preparando…" : "Agregar imágenes o archivos"}</button>
                <input ref={inputRef} type="file" multiple hidden accept={ACEPTA_ARCHIVOS} onChange={(e) => { const l = [...e.target.files]; e.target.value = ""; agregarArchivos(l); }} />
              </div>
            </div>
            {dias > 1 && (
              <div className="av-campo av-adjuntos-dia">
                <span>Día en que quedan</span>
                <DropdownSelect value={String(diaActual)} onChange={(v) => setNumDia(Number(v))} options={opcionesDia} minWidth={0} style={{ width: "100%" }} disabled={ocupado} title="Día en que quedan los archivos" />
              </div>
            )}
            {enlace && (
              <div className="av-enlace">
                <input className="input" value={enlace.url} onChange={(e) => setEnlace({ ...enlace, url: e.target.value })} onKeyDown={enterEnEnlace} placeholder="Pega el enlace (Drive, YouTube, Instagram…)" aria-label="Enlace" autoFocus />
                <input className="input" value={enlace.nombre} onChange={(e) => setEnlace({ ...enlace, nombre: e.target.value })} onKeyDown={enterEnEnlace} placeholder="Nombre (opcional)" aria-label="Nombre del enlace" maxLength={160} />
                <button type="button" className="btn btn-secondary" onClick={agregarEnlace} disabled={!enlace.url.trim() || ocupado}>Agregar</button>
              </div>
            )}
            <ListaArchivos archivos={lista} ocupado={ocupado} borrar={puedeBorrar} onVer={setViendo} onDescargar={descargar} onQuitar={(a) => (a.pendiente ? setPendientes((x) => x.filter((p) => p.id !== a.id)) : setBorrar(a))} />
            {cargandoArchivos ? <p className="av-vacio">Cargando…</p> : (
              <p className="av-vacio">
                {lista.length === 0 && `También puedes arrastrarlos hasta esta ventana. Hasta ${MAX_ARCHIVO_MB} MB cada uno; un video más largo va como enlace. `}
                {destino && `Quedan en el ${fechaLarga(destino)}: se ven al abrir ese día.`}
              </p>
            )}
          </section>
        </div>

        {/* Fuera de lo que se desplaza: se ve aunque se esté al principio del formulario. */}
        {error && <div className="av-error av-error-panel" role="alert"><span>{error}</span><button type="button" onClick={() => setError("")} aria-label="Cerrar el aviso"><X size={14} /></button></div>}

        <footer className="av-ventana-pie">
          {editando && puedeBorrar && <button type="button" className="btn btn-outline-danger" onClick={() => setConfirmar(true)} disabled={ocupado}><Trash2 size={14} /> Eliminar</button>}
          <span className="av-falta">{falta || (pendientes.length ? `${pendientes.length} por subir al guardar` : "")}</span>
          <button type="button" className="btn btn-secondary" onClick={onCerrar} disabled={ocupado}>Cancelar</button>
          <button type="submit" className="btn btn-primary" disabled={!!falta || ocupado || preparando}>{subida ? `Subiendo ${subida.hechos + 1} de ${subida.total}…` : ocupado ? "Guardando…" : editando ? "Guardar cambios" : "Agregar"}</button>
        </footer>
      </form>
      {confirmar && (
        <ConfirmModal
          open
          title="Eliminar la actividad"
          message={<>Se elimina «{base.titulo}» ({rangoTexto(base)}) del calendario. La pauta, las observaciones y las imágenes de {base.fecha_inicio === base.fecha_fin ? "ese día" : "esos días"} se conservan.</>}
          onConfirm={eliminar}
          onCancel={() => setConfirmar(false)}
        />
      )}
      {viendo && imagenes.length > 0 && <VisorImagen imagenes={imagenes} id={viendo} onVer={setViendo} onDescargar={descargar} onCerrar={() => setViendo(null)} />}
      {borrar && (
        <ConfirmModal
          open
          title={borrar.clase === "enlace" ? "Eliminar el enlace" : "Eliminar el archivo"}
          message={<>Se elimina «{borrar.nombre}» del día. No se puede deshacer.</>}
          onConfirm={eliminarArchivo}
          onCancel={() => setBorrar(null)}
        />
      )}
    </div>,
    document.body,
  );
}
