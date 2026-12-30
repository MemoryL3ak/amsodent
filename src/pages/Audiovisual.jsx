import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useOutletContext, useSearchParams } from "react-router-dom";
import { Check, ChevronLeft, ChevronRight, Image, ListChecks, Plus, StickyNote } from "lucide-react";
import { api } from "../lib/api";
import Toast from "../components/Toast";
import DiaAudiovisual from "../components/audiovisual/DiaAudiovisual";
import VentanaActividad from "../components/audiovisual/VentanaActividad";
import { DERECHOS_COMPLETOS } from "../lib/soloCalendario";
import { DIAS, TIPOS, esFecha, estadoDe, fechaLarga, horario, hoyLocal, nombreMes, rangoTexto, repartirSemana, semanasDelMes, sumarMeses, tipoDe } from "../lib/audiovisual";

/* ── Audiovisual/RRSS (2026-12-22) ───────────────────────────────────────────
   Pedido de Ariel: «Generar módulo de "Audiovisual/RRSS". Este módulo debe
   permitir visualizar el calendario de grabación y eventos. Agregar
   actividades/eventos por día (rango). Debe permitir abrir el día y agregar
   detalles por cada día, pauta de grabación, observaciones, imágenes, etc.».

   El calendario del mes, con una barra por actividad (las de varios días cruzan
   todos los suyos). Un clic en un día lo abre (?dia=AAAA-MM-DD, el enlace se
   puede compartir); un clic en una barra abre esa actividad. Al pie de cada día
   se ve qué tiene anotado: pauta, observaciones e imágenes.

   (2026-12-30) Quien entra «solo al calendario» (MarcoCalendario) puede tener
   permiso solo para ver, o para ver y editar; ninguno de los dos elimina. */
const FILAS = 3;

export default function Audiovisual() {
  const { editar, borrar } = useOutletContext()?.derechos || DERECHOS_COMPLETOS;
  const [params, setParams] = useSearchParams();
  const diaAbierto = esFecha(params.get("dia")) ? params.get("dia") : null;
  const hoy = hoyLocal();
  const [mes, setMes] = useState(() => (diaAbierto || hoy).slice(0, 7));
  const [datos, setDatos] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [equipo, setEquipo] = useState([]);
  const [tipos, setTipos] = useState([]); // vacío = todos
  const [ventana, setVentana] = useState(null); // { actividad, fecha? } | { fecha }
  const [version, setVersion] = useState(0); // vuelve a leer el día abierto
  const [toast, setToast] = useState(null);
  const cerrarToast = useCallback(() => setToast(null), []);

  const semanas = useMemo(() => semanasDelMes(mes), [mes]);
  const desde = semanas[0][0];
  const hasta = semanas[semanas.length - 1][6];

  const pedido = useRef(0);
  const cargar = useCallback(async () => {
    const n = ++pedido.current;
    setCargando(true);
    try {
      const r = await api.get(`/audiovisual/calendario?desde=${desde}&hasta=${hasta}`);
      if (n === pedido.current) setDatos(r); // si ya se cambió de mes, se descarta
    } catch (e) {
      if (n === pedido.current) setToast({ type: "error", message: e?.message || "No se pudo cargar el calendario." });
    } finally {
      if (n === pedido.current) setCargando(false);
    }
  }, [desde, hasta]);
  useEffect(() => { cargar(); }, [cargar]);
  useEffect(() => { api.get("/audiovisual/equipo").then((r) => setEquipo(Array.isArray(r) ? r : [])).catch(() => {}); }, []);

  const abrirDia = useCallback((fecha) => {
    setParams((p) => { if (fecha) p.set("dia", fecha); else p.delete("dia"); return p; }, { replace: !fecha });
    if (fecha) setMes(fecha.slice(0, 7));
  }, [setParams]);

  const bloqueo = datos?.listo === false ? datos.mensaje : null;
  const todas = useMemo(() => datos?.actividades || [], [datos]);
  const visibles = useMemo(() => (tipos.length ? todas.filter((a) => tipos.includes(a.tipo)) : todas), [todas, tipos]);
  const delMes = visibles.filter((a) => a.fecha_inicio.slice(0, 7) <= mes && a.fecha_fin.slice(0, 7) >= mes);
  const alternarTipo = (v) => setTipos((p) => (p.includes(v) ? p.filter((x) => x !== v) : [...p, v]));

  function guardada(r) {
    const nueva = !ventana?.actividad;
    setVentana(null);
    setToast(r?.aviso ? { type: "warning", message: r.aviso } : { type: "success", message: nueva ? "Actividad agregada al calendario." : "Actividad actualizada." });
    // La actividad recién guardada tiene que quedar a la vista.
    if (r?.actividad && !diaAbierto && (r.actividad.fecha_fin < desde || r.actividad.fecha_inicio > hasta)) setMes(r.actividad.fecha_inicio.slice(0, 7));
    else cargar();
    setVersion((v) => v + 1);
  }

  return (
    <div className="page av-pagina">
      {toast && <Toast type={toast.type} message={toast.message} onClose={cerrarToast} />}
      <div className="page-header">
        <div>
          <h1 className="page-title">Audiovisual y RRSS</h1>
          <p className="page-subtitle">Calendario de grabaciones, eventos y publicaciones. Abre un día para {editar ? "ver o anotar" : "ver"} su pauta, observaciones e imágenes.</p>
        </div>
        {editar && (
          <div className="page-actions">
            <button type="button" className="btn btn-primary" onClick={() => setVentana({ fecha: hoy.slice(0, 7) === mes ? hoy : `${mes}-01` })} disabled={!!bloqueo}>
              <Plus size={15} /> Nueva actividad
            </button>
          </div>
        )}
      </div>

      {bloqueo && <div className="av-aviso" role="alert">{bloqueo}</div>}

      <section className="surface av-calendario" aria-busy={cargando}>
        <div className="av-barra">
          <div className="av-mes">
            <button type="button" className="btn btn-secondary btn-sm av-icono" onClick={() => setMes(sumarMeses(mes, -1))} aria-label="Mes anterior"><ChevronLeft size={16} /></button>
            <h2>{nombreMes(mes)}</h2>
            <button type="button" className="btn btn-secondary btn-sm av-icono" onClick={() => setMes(sumarMeses(mes, 1))} aria-label="Mes siguiente"><ChevronRight size={16} /></button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setMes(hoy.slice(0, 7))} disabled={mes === hoy.slice(0, 7)}>Hoy</button>
          </div>
          <div className="av-tipos" role="group" aria-label="Filtrar por tipo">
            {TIPOS.map((t) => (
              <button key={t.value} type="button" className={`av-tipo${tipos.includes(t.value) ? " activo" : ""}`} style={{ "--av-color": t.color, "--av-fondo": t.fondo }} aria-pressed={tipos.includes(t.value)} onClick={() => alternarTipo(t.value)}>
                <i /> {t.label}
              </button>
            ))}
            {tipos.length > 0 && <button type="button" className="av-todos" onClick={() => setTipos([])}>Ver todos</button>}
          </div>
        </div>

        <div className="av-nombres" aria-hidden="true">{DIAS.map((d) => <span key={d}><b>{d.slice(0, 3)}</b><em>{d.slice(3)}</em></span>)}</div>
        {semanas.map((semana) => (
          <Semana key={semana[0]} semana={semana} mes={mes} hoy={hoy} actividades={visibles} dias={datos?.dias || {}} onDia={abrirDia} onActividad={(actividad, fecha) => (editar ? setVentana({ actividad }) : abrirDia(fecha))} />
        ))}
      </section>

      {/* En el teléfono las barras no llevan texto: la lista del mes va debajo. */}
      <section className="surface av-lista" aria-label={`Actividades de ${nombreMes(mes)}`}>
        {delMes.length === 0 && <p className="av-vacio">{cargando ? "Cargando…" : "No hay actividades este mes."}</p>}
        {delMes.map((a) => (
          <button key={a.id} type="button" onClick={() => abrirDia(a.fecha_inicio)} style={{ "--av-color": tipoDe(a.tipo).color }}>
            <strong className={a.estado === "cancelada" ? "av-tachado" : ""}>{a.titulo}</strong>
            <span>{rangoTexto(a)} · {horario(a)}</span>
          </button>
        ))}
      </section>

      {diaAbierto && (
        <DiaAudiovisual
          key={diaAbierto}
          fecha={diaAbierto}
          version={version}
          equipo={equipo}
          editar={editar}
          borrar={borrar}
          onIrA={abrirDia}
          onCerrar={() => abrirDia(null)}
          onCambio={cargar}
          onNueva={() => setVentana({ fecha: diaAbierto })}
          onEditar={(actividad) => setVentana({ actividad, fecha: diaAbierto })}
        />
      )}
      {ventana && (
        <VentanaActividad
          actividad={ventana.actividad}
          fecha={ventana.fecha}
          equipo={equipo}
          borrar={borrar}
          onCerrar={() => setVentana(null)}
          onGuardada={guardada}
          onCambio={() => { cargar(); setVersion((v) => v + 1); }}
          onEliminada={(a) => { setVentana(null); setToast({ type: "success", message: `Se eliminó «${a.titulo}» del calendario.` }); cargar(); setVersion((v) => v + 1); }}
        />
      )}
    </div>
  );
}

function Semana({ semana, mes, hoy, actividades, dias, onDia, onActividad }) {
  const { barras, ocultas } = repartirSemana(actividades, semana, FILAS);
  return (
    <div className="av-semana">
      {semana.map((f, i) => {
        const r = dias[f];
        const n = barras.filter((b) => b.col <= i && b.col + b.span > i).length + ocultas[i];
        const anotado = [r?.pauta ? `pauta ${r.pauta_lista} de ${r.pauta}` : "", r?.observaciones ? "con observaciones" : "", r?.archivos ? `${r.archivos} ${r.archivos === 1 ? "archivo" : "archivos"}` : ""].filter(Boolean);
        return (
          <button
            key={f}
            type="button"
            className={`av-dia${f.slice(0, 7) !== mes ? " otro-mes" : ""}${f === hoy ? " hoy" : ""}`}
            style={{ gridColumn: i + 1 }}
            onClick={() => onDia(f)}
            aria-label={`Abrir ${fechaLarga(f)}: ${[n ? `${n} ${n === 1 ? "actividad" : "actividades"}` : "sin actividades", ...anotado].join(", ")}`}
          >
            <span className="av-tope">
              {ocultas[i] > 0 && <b>+{ocultas[i]} más</b>}
              <span className="av-numero">{Number(f.slice(8))}</span>
            </span>
            <span className="av-pie">
              {r?.pauta > 0 && <span title={`Pauta de grabación: ${r.pauta_lista} de ${r.pauta} listos`}><ListChecks size={12} />{r.pauta_lista}/{r.pauta}</span>}
              {r?.observaciones && <span title="Tiene observaciones"><StickyNote size={12} /></span>}
              {r?.archivos > 0 && <span title="Imágenes, archivos y enlaces"><Image size={12} />{r.archivos}</span>}
            </span>
          </button>
        );
      })}
      {barras.map(({ actividad: a, fila, col, span, sigueAntes, sigueDespues }) => {
        const t = tipoDe(a.tipo);
        return (
          <button
            key={a.id}
            type="button"
            className={`av-barra-act ${a.estado}${sigueAntes ? " antes" : ""}${sigueDespues ? " despues" : ""}`}
            style={{ gridColumn: `${col + 1} / span ${span}`, gridRow: fila + 2, "--av-color": t.color, "--av-fondo": t.fondo }}
            title={`${a.titulo}\n${t.label} · ${estadoDe(a.estado).label}\n${rangoTexto(a)} · ${horario(a)}${a.lugar ? `\n${a.lugar}` : ""}`}
            onClick={() => onActividad(a, semana[col])}
          >
            {a.estado === "realizada" && <Check size={12} aria-label="Realizada" />}
            {a.hora_inicio && !sigueAntes && <em>{a.hora_inicio}</em>}
            <span>{a.titulo}</span>
          </button>
        );
      })}
    </div>
  );
}
