import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Lightbulb, Power, SlidersHorizontal, Snowflake, Sparkles, Wind, X } from "lucide-react";
import {
  EVENTO_RAFAGA,
  LUCES,
  NIEVES,
  fraseDelDia,
  guardarPrefsNavidad,
  leerPrefsNavidad,
  prefiereMenosMovimiento,
  sacudirNieve,
} from "../../lib/navidad";
import useNavidad from "../../hooks/useNavidad";
import Nieve from "./Nieve";
import "./navidad.css";

/* ── Adornos navideños de la plataforma (2026-12-03) ───────────────────────
   Todo lo que se ve entre el 1 de diciembre y el 6 de enero: nieve, guirnalda
   de luces, gorros, rama de pino y la tarjeta con la cuenta regresiva (desde
   la que cada persona ajusta o apaga los adornos). Fuera de temporada cada
   pieza devuelve `null`: no hay que retirar nada a mano en enero. */

// Mismo «azar» en cada dibujo: los adornos no saltan al volver a pintarse.
function azar(n) {
  const x = Math.sin(n * 12.9898 + 4.1414) * 43758.5453;
  return x - Math.floor(x);
}

function idLimpio(id) {
  return `nvd${id.replace(/[^a-zA-Z0-9]/g, "")}`;
}

/* ── Nieve ─────────────────────────────────────────────────────────────── */

export function NieveNavidad({ tono = "claro", dentro = false }) {
  const { conNieve, prefs } = useNavidad();
  if (!conNieve || prefiereMenosMovimiento()) return null;
  return <Nieve intensidad={prefs.nieve} tono={tono} dentro={dentro} />;
}

/* ── Gorro del Viejito Pascuero ────────────────────────────────────────── */

export function GorroNavidad({ className = "" }) {
  const { conDetalles } = useNavidad();
  const id = idLimpio(useId());
  if (!conDetalles) return null;
  return (
    <svg className={`nvd-gorro ${className}`} viewBox="0 0 68 56" aria-hidden="true" data-html2canvas-ignore="true">
      <defs>
        <linearGradient id={`${id}r`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ff5a5f" />
          <stop offset=".55" stopColor="#e02b35" />
          <stop offset="1" stopColor="#a50f1d" />
        </linearGradient>
        <linearGradient id={`${id}b`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#dcebf3" />
        </linearGradient>
      </defs>
      {/* Cuerpo: sube hacia la punta y cae hacia la derecha */}
      <path d="M9 42 C9 22 22 7 37 7 C51 7 60 17 62 32 C57 25 50 23 45 25 C48 31 50 37 50 42 Z" fill={`url(#${id}r)`} />
      <path d="M37 7 C51 7 60 17 62 32 C57 25 50 23 45 25 C46 17 43 11 37 7 Z" fill="#7d0b16" opacity=".32" />
      <path d="M14 36 C15 24 23 14 33 11" fill="none" stroke="#ffb3b3" strokeWidth="2.2" strokeLinecap="round" opacity=".55" />
      {/* Pompón */}
      <circle cx="62" cy="35" r="6" fill={`url(#${id}b)`} stroke="#c9dde8" strokeWidth=".8" />
      {/* Borde de piel */}
      <rect x="4" y="38" width="51" height="13" rx="6.5" fill={`url(#${id}b)`} stroke="#c9dde8" strokeWidth=".8" />
      <path d="M12 43.5 h8 M26 46 h9 M41 43.5 h7" stroke="#c9dde8" strokeWidth="1.3" strokeLinecap="round" opacity=".8" />
    </svg>
  );
}

/* ── Rama de pino con bayas (bajo el logo del menú) ────────────────────── */

const VERDES = ["#176b43", "#1f8a57", "#2fa866", "#14603c"];

function agujasDePino() {
  const lineas = [];
  for (let i = 0; i < 22; i++) {
    const x = 1 + i * 2.95;
    const y = 10 + Math.sin((x / 64) * Math.PI * 2) * 1.8;
    const largo = 5.2 + azar(i) * 2.6;
    const abre = 4.6 + azar(i + 40) * 2.4;
    lineas.push({ x1: x, y1: y, x2: x - largo, y2: y - abre, color: VERDES[i % 4] });
    lineas.push({ x1: x, y1: y, x2: x - largo, y2: y + abre, color: VERDES[(i + 2) % 4] });
  }
  return lineas;
}
const AGUJAS = agujasDePino();

export function RamaNavidad() {
  const { conDetalles } = useNavidad();
  const id = idLimpio(useId());
  if (!conDetalles) return null;
  return (
    <svg className="nvd-rama" width="100%" height="22" aria-hidden="true" data-html2canvas-ignore="true">
      <defs>
        <pattern id={`${id}p`} patternUnits="userSpaceOnUse" width="64" height="22">
          {/* Las agujas se repiten a los lados para que el empalme no se note. */}
          {[-64, 0, 64].map((corrido) => (
            <g key={corrido} transform={`translate(${corrido} 0)`} strokeLinecap="round" strokeWidth="1.5">
              {AGUJAS.map((a, i) => (
                <line key={i} x1={a.x1} y1={a.y1} x2={a.x2} y2={a.y2} stroke={a.color} />
              ))}
            </g>
          ))}
          <path d="M0 10 C16 6.6 16 6.6 32 10 S48 13.4 64 10" fill="none" stroke="#5b3d24" strokeWidth="1.3" />
          {/* Bayas */}
          <circle cx="15" cy="11.5" r="2.5" fill="#d7263d" />
          <circle cx="19" cy="9.2" r="2.2" fill="#ef3e4a" />
          <circle cx="14.2" cy="10.7" r=".7" fill="#ffd0d0" />
          {/* Bolita dorada */}
          <circle className="nvd-rama-oro" cx="47" cy="12" r="2.6" fill="#f4b942" />
          <circle cx="46.2" cy="11.1" r=".8" fill="#fff3cf" />
        </pattern>
      </defs>
      <rect width="100%" height="22" fill={`url(#${id}p)`} />
    </svg>
  );
}

/* ── Guirnalda de luces ────────────────────────────────────────────────── */

const COLORES_LUZ = ["#e5383b", "#f4b942", "#2fa866", "#28aeb1", "#4a90e2", "#e0559c"];
const TRAMO = 132; // px entre gancho y gancho
// Dónde cuelga cada ampolleta dentro del tramo (sobre la curva del cable).
const CUELGUES = [
  { x: 22, y: 4.3, giro: -9 },
  { x: 66, y: 6.5, giro: 0 },
  { x: 110, y: 4.3, giro: 9 },
];

export function GuirnaldaLuces({ className = "" }) {
  const { conLuces, prefs } = useNavidad();
  const cajaRef = useRef(null);
  const [tramos, setTramos] = useState(12);
  const [destello, setDestello] = useState(false);

  useLayoutEffect(() => {
    const caja = cajaRef.current;
    if (!caja) return undefined;
    const medir = () => setTramos(Math.max(2, Math.ceil(caja.clientWidth / TRAMO) + 1));
    medir();
    if (typeof ResizeObserver === "undefined") return undefined;
    const observador = new ResizeObserver(medir);
    observador.observe(caja);
    return () => observador.disconnect();
  }, [conLuces]);

  // Al sacudir la nieve, las luces parpadean un momento.
  useEffect(() => {
    if (!conLuces) return undefined;
    let reloj = 0;
    const alRafaga = () => {
      setDestello(true);
      clearTimeout(reloj);
      reloj = setTimeout(() => setDestello(false), 2600);
    };
    window.addEventListener(EVENTO_RAFAGA, alRafaga);
    return () => {
      clearTimeout(reloj);
      window.removeEventListener(EVENTO_RAFAGA, alRafaga);
    };
  }, [conLuces]);

  if (!conLuces) return null;
  return (
    <div
      ref={cajaRef}
      className={`nvd-guirnalda ${destello ? "es-destello" : ""} ${className}`}
      data-luces={prefs.luces}
      aria-hidden="true"
      data-html2canvas-ignore="true"
    >
      <div className="nvd-guirnalda-fila">
        {Array.from({ length: tramos }, (_, t) => (
          <div className="nvd-tramo" key={t}>
            <svg className="nvd-cable" viewBox={`0 0 ${TRAMO} 22`} width={TRAMO} height="22">
              <path d={`M0 2 Q${TRAMO / 2} 12 ${TRAMO} 2`} />
            </svg>
            <span className="nvd-gancho" />
            {CUELGUES.map((c, k) => {
              const n = t * 3 + k;
              return (
                <i
                  key={k}
                  className="nvd-luz"
                  style={{
                    "--c": COLORES_LUZ[n % COLORES_LUZ.length],
                    "--x": `${c.x}px`,
                    "--y": `${c.y}px`,
                    "--giro": `${c.giro + (azar(n) - 0.5) * 8}deg`,
                    "--dura": `${(1.9 + azar(n + 7) * 2.2).toFixed(2)}s`,
                    "--espera": `${(-azar(n + 19) * 4).toFixed(2)}s`,
                    "--turno": n % 6,
                  }}
                />
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

/* ── Arbolito ──────────────────────────────────────────────────────────── */

function puntosEstrella(cx, cy, afuera, adentro) {
  const p = [];
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? afuera : adentro;
    const a = (Math.PI / 5) * i - Math.PI / 2;
    p.push(`${(cx + Math.cos(a) * r).toFixed(2)},${(cy + Math.sin(a) * r).toFixed(2)}`);
  }
  return p.join(" ");
}

const ESFERAS = [
  { x: 18.5, y: 17, c: "#ff5a5f" },
  { x: 26, y: 25.5, c: "#ffd166" },
  { x: 16, y: 27.5, c: "#6cc4ff" },
  { x: 22.5, y: 35.5, c: "#ff5a5f" },
  { x: 30.5, y: 37, c: "#ffffff" },
  { x: 12.5, y: 38, c: "#ffd166" },
];

export function ArbolNavidad({ className = "" }) {
  const id = idLimpio(useId());
  return (
    <svg className={`nvd-arbol ${className}`} viewBox="0 0 44 52" aria-hidden="true">
      <defs>
        <linearGradient id={`${id}v`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#4fd08a" />
          <stop offset=".5" stopColor="#23995f" />
          <stop offset="1" stopColor="#136a40" />
        </linearGradient>
      </defs>
      <ellipse cx="22" cy="48.5" rx="15" ry="2.8" fill="#ffffff" opacity=".92" />
      <rect x="19" y="41" width="6" height="7" rx="1.2" fill="#8a5a3b" />
      <path d="M22 22 L37.5 41 Q22 46 6.5 41 Z" fill={`url(#${id}v)`} />
      <path d="M22 14 L33.5 30 Q22 34 10.5 30 Z" fill={`url(#${id}v)`} />
      <path d="M22 7 L30.5 20 Q22 23 13.5 20 Z" fill={`url(#${id}v)`} />
      {/* Guirnaldas */}
      <g fill="none" stroke="#ffe29a" strokeWidth="1" strokeLinecap="round" opacity=".9">
        <path d="M15 18.6 Q22 21.6 28.6 16.6" />
        <path d="M12 28.4 Q22 32.6 31.6 25.4" />
        <path d="M8.6 39 Q22 44.6 35 35.6" />
      </g>
      {ESFERAS.map((e, i) => (
        <circle key={i} className="nvd-arbol-esfera" cx={e.x} cy={e.y} r="1.9" fill={e.c} style={{ "--espera": `${-i * 0.45}s` }} />
      ))}
      <polygon className="nvd-arbol-estrella" points={puntosEstrella(22, 6.4, 5.6, 2.3)} fill="#ffd166" stroke="#f4a917" strokeWidth=".5" />
    </svg>
  );
}

/* ── Saludo (login) ────────────────────────────────────────────────────── */

export function SaludoNavidad() {
  const { activo, temporada } = useNavidad();
  if (!activo) return null;
  const texto = temporada.numero ? "¡Felices fiestas!" : temporada.titulo;
  return (
    <div className="nvd-saludo">
      <ArbolNavidad />
      <span>{texto}</span>
      <small>{temporada.numero ? fraseDelDia(temporada) : temporada.detalle}</small>
    </div>
  );
}

/* ── Controles del panel ───────────────────────────────────────────────── */

function Segmentos({ opciones, valor, onChange, etiqueta }) {
  return (
    <div className="nvd-segmentos" role="radiogroup" aria-label={etiqueta}>
      {opciones.map((o) => (
        <button
          key={o.id}
          type="button"
          role="radio"
          aria-checked={valor === o.id}
          className={valor === o.id ? "es-elegido" : ""}
          onClick={() => onChange(o.id)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function PanelAdornos({ ancla, temporada, prefs, nombre, onCerrar }) {
  const panelRef = useRef(null);
  const [lugar, setLugar] = useState(null);

  // Se ubica junto a la tarjeta del menú; en pantallas angostas, debajo.
  useLayoutEffect(() => {
    function ubicar() {
      const r = ancla.current?.getBoundingClientRect();
      const alto = panelRef.current?.offsetHeight || 420;
      const ancho = Math.min(318, window.innerWidth - 24);
      if (!r) return;
      const cabeAlLado = r.right + 14 + ancho <= window.innerWidth - 8;
      const left = cabeAlLado ? r.right + 14 : Math.max(12, Math.min(r.left, window.innerWidth - ancho - 12));
      const topDeseado = cabeAlLado ? r.top - 6 : r.bottom + 10;
      const top = Math.max(12, Math.min(topDeseado, window.innerHeight - alto - 12));
      setLugar({ left, top, width: ancho, alLado: cabeAlLado });
    }
    ubicar();
    window.addEventListener("resize", ubicar);
    return () => window.removeEventListener("resize", ubicar);
  }, [ancla]);

  useEffect(() => {
    const alTeclear = (e) => { if (e.key === "Escape") onCerrar(); };
    const alPulsar = (e) => {
      if (panelRef.current?.contains(e.target) || ancla.current?.contains(e.target)) return;
      onCerrar();
    };
    document.addEventListener("keydown", alTeclear);
    document.addEventListener("pointerdown", alPulsar);
    return () => {
      document.removeEventListener("keydown", alTeclear);
      document.removeEventListener("pointerdown", alPulsar);
    };
  }, [ancla, onCerrar]);

  const primerNombre = nombre && !nombre.includes("@") ? nombre.trim().split(/\s+/)[0] : "";
  const sinMovimiento = prefiereMenosMovimiento();

  return createPortal(
    <div
      ref={panelRef}
      className={`nvd-panel ${lugar?.alLado ? "es-al-lado" : ""}`}
      role="dialog"
      aria-label="Adornos navideños"
      style={lugar ? { left: lugar.left, top: lugar.top, width: lugar.width } : { visibility: "hidden" }}
      data-html2canvas-ignore="true"
    >
      <div className="nvd-panel-cabecera">
        <ArbolNavidad className="nvd-panel-arbol" />
        <div className="nvd-panel-titulos">
          <strong>{primerNombre ? `¡Felices fiestas, ${primerNombre}!` : "¡Felices fiestas!"}</strong>
          <span>{fraseDelDia(temporada)}</span>
        </div>
        <button type="button" className="nvd-panel-cerrar" onClick={onCerrar} aria-label="Cerrar">
          <X size={15} />
        </button>
      </div>

      <div className="nvd-panel-cuerpo">
        <p className="nvd-panel-nota">
          La plataforma se vistió de Navidad. Deja los adornos a tu gusto: el ajuste queda guardado en este navegador.
        </p>

        <div className="nvd-opcion">
          <div className="nvd-opcion-nombre"><Snowflake size={14} /> Nieve</div>
          <Segmentos etiqueta="Nieve" opciones={NIEVES} valor={prefs.nieve} onChange={(nieve) => guardarPrefsNavidad({ nieve })} />
          {sinMovimiento && <small className="nvd-opcion-aviso">Tu equipo pide menos movimiento: la nieve no se muestra.</small>}
        </div>

        <div className="nvd-opcion">
          <div className="nvd-opcion-nombre"><Lightbulb size={14} /> Luces</div>
          <Segmentos etiqueta="Luces" opciones={LUCES} valor={prefs.luces} onChange={(luces) => guardarPrefsNavidad({ luces })} />
        </div>

        <div className="nvd-opcion nvd-opcion-fila">
          <div className="nvd-opcion-nombre"><Sparkles size={14} /> Gorros, pino y esferas</div>
          <button
            type="button"
            role="switch"
            aria-checked={prefs.detalles}
            aria-label="Gorros, pino y esferas"
            className={`nvd-interruptor ${prefs.detalles ? "es-encendido" : ""}`}
            onClick={() => guardarPrefsNavidad({ detalles: !prefs.detalles })}
          >
            <span />
          </button>
        </div>

        <div className="nvd-panel-acciones">
          <button type="button" className="nvd-boton nvd-boton-fiesta" onClick={sacudirNieve} disabled={prefs.nieve === "no" || sinMovimiento}>
            <Wind size={14} /> Sacudir la nieve
          </button>
          <button
            type="button"
            className="nvd-boton nvd-boton-apagar"
            onClick={() => { guardarPrefsNavidad({ activo: false }); onCerrar(); }}
          >
            <Power size={14} /> Apagar adornos
          </button>
        </div>
        <p className="nvd-panel-pie">Los adornos se retiran solos el 7 de enero.</p>
      </div>
    </div>,
    document.body,
  );
}

/* ── Tarjeta del menú: cuenta regresiva + acceso al panel ──────────────── */

export function TarjetaNavidad({ nombre }) {
  const { temporada, prefs, activo } = useNavidad();
  const tarjetaRef = useRef(null);
  const [abierto, setAbierto] = useState(false);
  const anio = temporada?.anio || 0;

  // La primera vez de la temporada el panel se abre solo: saluda y muestra
  // dónde se ajustan (o se apagan) los adornos. Solo si la tarjeta está a la
  // vista (en pantallas chicas el menú parte cerrado).
  useEffect(() => {
    if (!activo || !anio || leerPrefsNavidad().saludoVisto === anio) return undefined;
    const reloj = setTimeout(() => {
      const r = tarjetaRef.current?.getBoundingClientRect();
      if (!r || r.width < 8 || r.right <= 0) return;
      guardarPrefsNavidad({ saludoVisto: anio });
      setAbierto(true);
    }, 1100);
    return () => clearTimeout(reloj);
  }, [activo, anio]);

  if (!temporada) return null;

  if (!prefs.activo) {
    return (
      <button
        type="button"
        className="nvd-tarjeta nvd-tarjeta-apagada"
        onClick={() => guardarPrefsNavidad({ activo: true })}
        title="Encender los adornos navideños"
      >
        <Snowflake size={15} className="nvd-tarjeta-copo" />
        <span className="nvd-tarjeta-apagada-texto">Adornos navideños apagados</span>
        <span className="nvd-tarjeta-encender">Encender</span>
      </button>
    );
  }

  const frase = fraseDelDia(temporada);
  return (
    <>
      <div ref={tarjetaRef} className={`nvd-tarjeta ${abierto ? "es-abierta" : ""}`} data-fase={temporada.fase} data-html2canvas-ignore="true">
        <span className="nvd-tarjeta-brillo" aria-hidden="true" />
        <button type="button" className="nvd-tarjeta-arbol" onClick={sacudirNieve} title="Sacudir la nieve" aria-label="Sacudir la nieve">
          <ArbolNavidad />
          {temporada.numero ? <span className="nvd-tarjeta-globo">{temporada.numero}</span> : null}
        </button>
        <div className="nvd-tarjeta-texto" title={frase}>
          {temporada.numero ? <span className="nvd-tarjeta-numero">{temporada.numero}</span> : null}
          <span className="nvd-tarjeta-lineas">
            <b>{temporada.titulo}</b>
            <small>{temporada.detalle}</small>
          </span>
        </div>
        <button
          type="button"
          className="nvd-tarjeta-ajustes"
          onClick={() => setAbierto((v) => !v)}
          title="Adornos navideños"
          aria-label="Ajustar los adornos navideños"
          aria-expanded={abierto}
        >
          <SlidersHorizontal size={14} />
        </button>
      </div>
      {abierto && (
        <PanelAdornos ancla={tarjetaRef} temporada={temporada} prefs={prefs} nombre={nombre} onCerrar={() => setAbierto(false)} />
      )}
    </>
  );
}
