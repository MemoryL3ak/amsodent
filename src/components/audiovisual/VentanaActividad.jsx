import { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Clapperboard, Trash2, X } from "lucide-react";
import { api } from "../../lib/api";
import DropdownSelect from "../ui/DropdownSelect";
import CampoFecha from "../ui/CampoFecha";
import ConfirmModal from "../ConfirmModal";
import { ESTADOS, TIPOS, diasEntre, rangoTexto } from "../../lib/audiovisual";

/* ── Nueva actividad / Editar actividad (2026-12-22) ─────────────────────────
   Una actividad dura un día o un rango de días. Al cambiar la fecha de una que
   ya existe se puede llevar también lo anotado en sus días. */
const vacia = (fecha) => ({ titulo: "", tipo: "grabacion", estado: "planificada", fecha_inicio: fecha, fecha_fin: fecha, hora_inicio: "", hora_fin: "", lugar: "", responsable_email: "", participantes: "", detalle: "" });

export default function VentanaActividad({ actividad, fecha, equipo, onCerrar, onGuardada, onEliminada }) {
  const editando = !!actividad;
  const [f, setF] = useState(() => (editando ? Object.fromEntries(Object.keys(vacia("")).map((k) => [k, actividad[k] ?? ""])) : vacia(fecha)));
  const [mover, setMover] = useState(true);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState("");
  const [confirmar, setConfirmar] = useState(false);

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
  const cambioFecha = editando && !!f.fecha_inicio && f.fecha_inicio !== actividad.fecha_inicio;

  const opcionesEquipo = useMemo(() => {
    const lista = (equipo || []).map((p) => ({ value: p.email, label: p.nombre }));
    if (f.responsable_email && !lista.some((o) => o.value === f.responsable_email)) lista.push({ value: f.responsable_email, label: f.responsable_email });
    return [{ value: "", label: "Sin responsable" }, ...lista];
  }, [equipo, f.responsable_email]);

  async function guardar(e) {
    e.preventDefault();
    if (falta || ocupado) return;
    setOcupado(true);
    setError("");
    try {
      const r = editando ? await api.put(`/audiovisual/actividades/${actividad.id}`, { ...f, mover_detalle: cambioFecha && mover }) : await api.post("/audiovisual/actividades", f);
      onGuardada(r);
    } catch (err) {
      setError(err?.message || "No se pudo guardar la actividad.");
      setOcupado(false);
    }
  }

  async function eliminar() {
    setConfirmar(false);
    setOcupado(true);
    try {
      await api.delete(`/audiovisual/actividades/${actividad.id}`);
      onEliminada(actividad);
    } catch (err) {
      setError(err?.message || "No se pudo eliminar la actividad.");
      setOcupado(false);
    }
  }

  return createPortal(
    <div className="av-fondo av-fondo-centro" onMouseDown={(e) => { if (e.target === e.currentTarget && !ocupado) onCerrar(); }}>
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
          {error && <div className="av-error" role="alert">{error}</div>}
        </div>

        <footer className="av-ventana-pie">
          {editando && <button type="button" className="btn btn-outline-danger" onClick={() => setConfirmar(true)} disabled={ocupado}><Trash2 size={14} /> Eliminar</button>}
          <span className="av-falta">{falta}</span>
          <button type="button" className="btn btn-secondary" onClick={onCerrar} disabled={ocupado}>Cancelar</button>
          <button type="submit" className="btn btn-primary" disabled={!!falta || ocupado}>{ocupado ? "Guardando…" : editando ? "Guardar cambios" : "Agregar"}</button>
        </footer>
      </form>
      {confirmar && (
        <ConfirmModal
          open
          title="Eliminar la actividad"
          message={<>Se elimina «{actividad.titulo}» ({rangoTexto(actividad)}) del calendario. La pauta, las observaciones y las imágenes de {actividad.fecha_inicio === actividad.fecha_fin ? "ese día" : "esos días"} se conservan.</>}
          onConfirm={eliminar}
          onCancel={() => setConfirmar(false)}
        />
      )}
    </div>,
    document.body,
  );
}
