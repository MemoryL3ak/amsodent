import { useEffect, useLayoutEffect, useRef } from "react";
import { Bell, BellOff, BellRing, Check, ListChecks, MapPin, MapPinOff, PanelRightClose, PictureInPicture2, Star, Trash2 } from "lucide-react";
import {
  ADORNOS_NOTA,
  COLORES_NOTA,
  LETRAS_NOTA,
  MAX_CONTENIDO_NOTA,
  PAPELES_NOTA,
  SUJECIONES_NOTA,
  TAMANOS_NOTA,
  TINTAS_NOTA,
  aFechaLocal,
  alternarCasilla,
  atajosRecordatorio,
  casillaEnLinea,
  deFechaLocal,
  dibujoDeAdorno,
  enterEnCasilla,
  estadoRecordatorio,
  fechaCortaNota,
  giroDeNota,
  lineasDeNota,
  mismaPantalla,
  resumenCasillas,
  textoRecordatorio,
} from "../../lib/notasEstilos";
import CampoFecha from "../ui/CampoFecha";

/* (2026-11-27) Una nota adhesiva. Sirve para el tablero del panel
   (modo «panel», con barra de estilos al editar) y para las notas despegadas
   sobre la pantalla (modo «flotante», más compacta).
   - Un clic en el texto la deja en edición; «Listo», Esc o salir del foco la cierra.
   - La franja de arriba (cinta, chinche, clip) es de donde se toma para moverla:
     `agarre` trae los eventos del arrastre.
   (2026-12-03) Con `conMejoras` (el servidor ya los guarda) la nota suma:
   recordatorio con fecha y hora, color de tinta, tamaño (normal o ancha) y un
   sello en la esquina. `ahora` es el reloj del tablero: con él la campanita
   del pie sabe si el recordatorio ya venció. */

function Clip() {
  return (
    <svg className="postit-clip" viewBox="0 0 19 46" fill="none" aria-hidden="true">
      <path
        d="M5.5 33V11.5a4 4 0 0 1 8 0V35a6 6 0 0 1-12 0V13"
        stroke="#7b8794" strokeWidth="2.2" strokeLinecap="round"
      />
      <path
        d="M5.5 33V11.5a4 4 0 0 1 8 0V35a6 6 0 0 1-12 0V13"
        stroke="#e5e9ee" strokeWidth=".8" strokeLinecap="round" transform="translate(-.5 -.4)"
      />
    </svg>
  );
}

function Sujecion({ tipo }) {
  if (tipo === "cinta") return <span className="postit-cinta" />;
  if (tipo === "chinche") return <span className="postit-chinche" />;
  if (tipo === "clip") return <Clip />;
  return <span className="postit-agarre" />;
}

export default function NotaAdhesiva({
  nota,
  modo = "panel",
  editando = false,
  onEditar,
  onCerrarEdicion,
  onCambiar,
  onEliminar,
  onDespegar,
  onVolverAlPanel,
  onIrARuta,
  pantallaActual,
  sinGuardar,
  agarre,
  cerrarAlSalir = false,
  conMejoras = false,
  ahora = 0,
}) {
  const refTexto = useRef(null);
  const refCursor = useRef(null);
  const flotante = modo === "flotante";

  // El área de texto crece con lo escrito (sin barra de desplazamiento propia).
  useLayoutEffect(() => {
    const t = refTexto.current;
    if (!editando || !t) return;
    t.style.height = "auto";
    t.style.height = `${t.scrollHeight}px`;
    if (refCursor.current !== null) {
      t.setSelectionRange(refCursor.current, refCursor.current);
      refCursor.current = null;
    }
  }, [editando, nota.contenido, nota.letra]);

  useEffect(() => {
    const t = refTexto.current;
    if (!editando || !t) return;
    t.focus({ preventScroll: true });
    const fin = t.value.length;
    t.setSelectionRange(fin, fin);
    t.closest(".postit-marco")?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
  }, [editando]);

  const lineas = lineasDeNota(nota.contenido);
  const avance = resumenCasillas(nota.contenido);
  const vacia = !String(nota.contenido || "").trim();
  const largo = !flotante && (lineas.length > 11 || String(nota.contenido || "").length > 330);
  const ancladaAqui = Boolean(pantallaActual && mismaPantalla(nota.ruta, pantallaActual.ruta));
  const recordatorio = conMejoras ? estadoRecordatorio(nota, ahora) : null;
  const sello = conMejoras ? dibujoDeAdorno(nota.adorno) : "";
  const IconoRecordatorio = recordatorio === "vencido" ? BellRing : recordatorio === "visto" ? BellOff : Bell;

  function teclas(e) {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      onCerrarEdicion?.();
      return;
    }
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      onCerrarEdicion?.();
      return;
    }
    if (e.key === "Enter" && !e.shiftKey && !e.altKey) {
      const r = enterEnCasilla(e.currentTarget.value, e.currentTarget.selectionStart);
      if (r) {
        e.preventDefault();
        refCursor.current = r.cursor;
        onCambiar?.({ contenido: r.contenido });
      }
    }
  }

  function ponerCasilla() {
    const t = refTexto.current;
    const r = casillaEnLinea(nota.contenido, t ? t.selectionStart : String(nota.contenido || "").length);
    refCursor.current = r.cursor;
    onCambiar?.({ contenido: r.contenido });
    t?.focus({ preventScroll: true });
  }

  function anclar() {
    if (nota.ruta) onCambiar?.({ ruta: null, ruta_titulo: null }, true);
    else if (pantallaActual) onCambiar?.({ ruta: pantallaActual.ruta, ruta_titulo: pantallaActual.titulo }, true);
  }

  return (
    <article
      className="postit"
      data-color={nota.color}
      data-papel={nota.papel}
      data-letra={nota.letra}
      data-sujecion={nota.sujecion}
      data-tinta={conMejoras ? nota.tinta || "auto" : "auto"}
      data-recordatorio={recordatorio || "no"}
      style={{ "--giro": `${giroDeNota(nota.id)}deg` }}
    >
      <span className="postit-sombra" />

      <div className="postit-sujecion" title="Arrastra para mover la nota" {...(agarre || {})}>
        <Sujecion tipo={nota.sujecion} />
      </div>

      {nota.destacada && (
        <span className="postit-estrella" title="Destacada">
          <Star size={14} fill="currentColor" strokeWidth={1.5} />
        </span>
      )}
      {sello && <span className="postit-adorno" aria-hidden="true">{sello}</span>}

      <div className="postit-herramientas">
        {!flotante && (
          <button
            type="button"
            className="postit-btn"
            aria-pressed={Boolean(nota.destacada)}
            title={nota.destacada ? "Quitar de destacadas" : "Destacar: queda arriba del tablero"}
            onClick={() => onCambiar?.({ destacada: !nota.destacada }, true)}
          >
            <Star size={12} fill={nota.destacada ? "currentColor" : "none"} />
          </button>
        )}
        {!flotante && (
          <button type="button" className="postit-btn" title="Despegar: pegarla sobre la pantalla" onClick={() => onDespegar?.()}>
            <PictureInPicture2 size={12} />
          </button>
        )}
        {flotante && (
          <button type="button" className="postit-btn" title="Devolver al tablero" onClick={() => onVolverAlPanel?.()}>
            <PanelRightClose size={12} />
          </button>
        )}
        <button type="button" className="postit-btn" data-peligro="1" title="Eliminar nota" onClick={() => onEliminar?.()}>
          <Trash2 size={12} />
        </button>
      </div>

      <div className="postit-papel">
        {editando ? (
          <textarea
            ref={refTexto}
            className="postit-texto"
            value={nota.contenido || ""}
            maxLength={MAX_CONTENIDO_NOTA}
            placeholder="Escribe aquí…"
            spellCheck
            onChange={(e) => onCambiar?.({ contenido: e.target.value })}
            onKeyDown={teclas}
            onBlur={cerrarAlSalir ? () => onCerrarEdicion?.() : undefined}
            aria-label="Texto de la nota"
          />
        ) : (
          <div
            className="postit-cuerpo"
            data-largo={largo ? "1" : "0"}
            role="button"
            tabIndex={0}
            title="Clic para escribir"
            onClick={() => onEditar?.()}
            onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onEditar?.(); } }}
          >
            {vacia ? (
              <div className="postit-linea postit-vacia">Nota vacía: clic para escribir</div>
            ) : (
              lineas.map((l) =>
                l.casilla ? (
                  <div key={l.indice} className="postit-tarea" data-hecha={l.hecha ? "1" : "0"}>
                    <button
                      type="button"
                      className="postit-casilla"
                      role="checkbox"
                      aria-checked={l.hecha}
                      title={l.hecha ? "Marcar como pendiente" : "Marcar como hecha"}
                      onClick={(e) => { e.stopPropagation(); onCambiar?.({ contenido: alternarCasilla(nota.contenido, l.indice) }, true); }}
                      onKeyDown={(e) => e.stopPropagation()}
                    >
                      {l.hecha && <Check size={11} strokeWidth={3.4} />}
                    </button>
                    <span>{l.texto || " "}</span>
                  </div>
                ) : (
                  <div key={l.indice} className="postit-linea">{l.texto || " "}</div>
                ),
              )
            )}
          </div>
        )}

        {editando && !flotante && (
          <div className="postit-estilos" onMouseDown={(e) => { if (e.target.tagName !== "TEXTAREA") e.preventDefault(); }}>
            <div className="postit-fila">
              <span className="postit-rotulo">Color</span>
              {COLORES_NOTA.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className="postit-color"
                  style={{ "--muestra": c.muestra }}
                  aria-pressed={nota.color === c.id}
                  title={c.nombre}
                  aria-label={`Color ${c.nombre}`}
                  onClick={() => onCambiar?.({ color: c.id }, true)}
                />
              ))}
            </div>
            <div className="postit-fila">
              <span className="postit-rotulo">Papel</span>
              {PAPELES_NOTA.map((p) => (
                <button key={p.id} type="button" className="postit-op" aria-pressed={nota.papel === p.id} onClick={() => onCambiar?.({ papel: p.id }, true)}>
                  {p.nombre}
                </button>
              ))}
            </div>
            <div className="postit-fila">
              <span className="postit-rotulo">Letra</span>
              {LETRAS_NOTA.map((l) => (
                <button key={l.id} type="button" className="postit-op" data-letra={l.id} aria-pressed={nota.letra === l.id} onClick={() => onCambiar?.({ letra: l.id }, true)}>
                  {l.nombre}
                </button>
              ))}
            </div>
            <div className="postit-fila">
              <span className="postit-rotulo">Pegado</span>
              {SUJECIONES_NOTA.map((s) => (
                <button key={s.id} type="button" className="postit-op" aria-pressed={nota.sujecion === s.id} onClick={() => onCambiar?.({ sujecion: s.id }, true)}>
                  {s.nombre}
                </button>
              ))}
            </div>
            {conMejoras && (
              <>
                <div className="postit-fila">
                  <span className="postit-rotulo">Tinta</span>
                  {TINTAS_NOTA.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      className="postit-color postit-tinta"
                      data-auto={t.muestra ? "0" : "1"}
                      style={t.muestra ? { "--muestra": t.muestra } : undefined}
                      aria-pressed={(nota.tinta || "auto") === t.id}
                      title={`Tinta: ${t.nombre.toLowerCase()}`}
                      aria-label={`Tinta ${t.nombre.toLowerCase()}`}
                      onClick={() => onCambiar?.({ tinta: t.id }, true)}
                    >
                      {t.muestra ? "" : "A"}
                    </button>
                  ))}
                  <span className="postit-rotulo postit-rotulo-2">Tamaño</span>
                  {TAMANOS_NOTA.map((t) => (
                    <button key={t.id} type="button" className="postit-op" aria-pressed={(nota.tamano || "normal") === t.id} title={t.id === "ancha" ? "Ocupa todo el ancho del tablero" : "Tamaño normal"} onClick={() => onCambiar?.({ tamano: t.id }, true)}>
                      {t.nombre}
                    </button>
                  ))}
                </div>
                <div className="postit-fila">
                  <span className="postit-rotulo">Sello</span>
                  {ADORNOS_NOTA.map((a) => (
                    <button key={a.id} type="button" className="postit-op postit-op-sello" aria-pressed={(nota.adorno || "ninguno") === a.id} title={a.nombre} aria-label={`Sello: ${a.nombre.toLowerCase()}`} onClick={() => onCambiar?.({ adorno: a.id }, true)}>
                      {a.dibujo || "—"}
                    </button>
                  ))}
                </div>
                <div className="postit-fila postit-fila-recordar">
                  <span className="postit-rotulo">Avisar</span>
                  {atajosRecordatorio(ahora).map((a) => (
                    <button key={a.id} type="button" className="postit-op" title={`Recordar ${textoRecordatorio(a.iso, ahora)}`} onClick={() => onCambiar?.({ recordar_at: a.iso, recordado_at: null }, true)}>
                      {a.nombre}
                    </button>
                  ))}
                  <CampoFecha
                    type="datetime-local"
                    className="postit-cuando"
                    value={aFechaLocal(nota.recordar_at)}
                    onChange={(e) => { const iso = deFechaLocal(e.target.value); onCambiar?.({ recordar_at: iso, recordado_at: null }, true); }}
                    aria-label="Fecha y hora del recordatorio"
                    title="Fecha y hora en que la nota debe avisar"
                  />
                  {nota.recordar_at && (
                    <button type="button" className="postit-op" title="Quitar el recordatorio" onClick={() => onCambiar?.({ recordar_at: null, recordado_at: null }, true)}>
                      <BellOff size={13} /> Quitar
                    </button>
                  )}
                </div>
              </>
            )}
            <div className="postit-fila">
              <button type="button" className="postit-op" title="Convierte la línea en una tarea que se marca con un clic" onClick={ponerCasilla}>
                <ListChecks size={13} /> Casilla
              </button>
              {pantallaActual && (
                <button
                  type="button"
                  className="postit-op"
                  aria-pressed={Boolean(nota.ruta)}
                  title={nota.ruta ? "Quitar el ancla a la pantalla" : `Anclar a «${pantallaActual.titulo}»: la pestaña avisa cuando vuelvas a esa pantalla`}
                  onClick={anclar}
                >
                  {nota.ruta ? <MapPinOff size={13} /> : <MapPin size={13} />}
                  {nota.ruta ? "Quitar ancla" : "Anclar aquí"}
                </button>
              )}
              <span className="postit-cuenta">{String(nota.contenido || "").length}/{MAX_CONTENIDO_NOTA}</span>
              <button type="button" className="postit-listo" onClick={() => onCerrarEdicion?.()}>Listo</button>
            </div>
          </div>
        )}

        <footer className="postit-pie">
          {nota.ruta && (
            <button
              type="button"
              className="postit-ruta"
              title={ancladaAqui ? "Anclada a esta pantalla" : `Ir a ${nota.ruta_titulo || nota.ruta}`}
              onClick={() => onIrARuta?.(nota.ruta)}
            >
              <MapPin size={10} />
              <span>{nota.ruta_titulo || nota.ruta}</span>
            </button>
          )}
          {recordatorio && (
            <span
              className="postit-campana"
              data-estado={recordatorio}
              title={recordatorio === "vencido" ? `Recordatorio pendiente desde ${textoRecordatorio(nota.recordar_at, ahora)}` : recordatorio === "visto" ? `Recordatorio ya visto (${textoRecordatorio(nota.recordar_at, ahora)})` : `Avisará ${textoRecordatorio(nota.recordar_at, ahora)}`}
            >
              <IconoRecordatorio size={10} />
              <span>{textoRecordatorio(nota.recordar_at, ahora)}</span>
            </span>
          )}
          {avance.total > 0 && <span className="postit-avance">{avance.hechas}/{avance.total}</span>}
          {sinGuardar
            ? <span className="postit-sin-guardar postit-fecha" title={sinGuardar}>Sin guardar</span>
            : <span className="postit-fecha">{fechaCortaNota(nota.updated_at || nota.created_at)}</span>}
        </footer>
      </div>
    </article>
  );
}
