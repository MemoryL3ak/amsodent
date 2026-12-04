import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Gift, Lightbulb, Play, Power, SlidersHorizontal, Snowflake, Sparkles, Wind, X } from "lucide-react";
import {
  EVENTO_RAFAGA,
  EVENTO_TRINEO,
  LUCES,
  NIEVES,
  NIVELES,
  ahoraNavidad,
  fraseDelDia,
  guardarPrefsNavidad,
  leerPrefsNavidad,
  llamarTrineo,
  objetivoCuenta,
  prefiereMenosMovimiento,
  sacudirNieve,
} from "../../lib/navidad";
import useNavidad from "../../hooks/useNavidad";
import { Cabana, Colgante, DientePascuero, MonoRojo, PinoNevado, Regalos, Trineo } from "./Dibujos";
import Nieve from "./Nieve";
import "./navidad.css";

/* ── Adornos navideños de la plataforma (2026-12-03) ───────────────────────
   Todo lo que se ve entre el 1 de diciembre y el 6 de enero: nieve, guirnalda
   de pino con luces y colgantes, gorros, la escena con la cuenta regresiva
   (desde la que cada persona ajusta o apaga los adornos), el paisaje nevado al
   pie de cada pantalla y el trineo que cruza de vez en cuando. Fuera de
   temporada cada pieza devuelve `null`: no hay que retirar nada en enero. */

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
  const { conNieve, quieto, prefs } = useNavidad();
  if (!conNieve || quieto) return null;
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

/* ── Guirnalda de pino con luces, moños y colgantes ────────────────────── */

const VERDES = ["#0f5c3a", "#17754a", "#22915c", "#2fae70"];
const COLGANTES = ["roja", "estrella", "teal", "baston", "diente", "dorada", "campana", "copo"];
const COLORES_LUZ = ["#ff4d4f", "#ffc23d", "#35c46f", "#28c7ca", "#5aa2ff", "#ff62ae"];

/* Un tramo cuelga de gancho a gancho: las agujas salen en abanico a ambos
   lados de la curva y las que miran hacia arriba llevan nieve en la punta. */
function tramoPino({ ancho, y0, caida, n, largo, semilla }) {
  const curva = (t) => y0 + caida * 4 * t * (1 - t);
  const inclinacion = (t) => Math.atan2(caida * 4 * (1 - 2 * t), ancho);
  const agujas = VERDES.map(() => "");
  let nieve = "";
  let tallo = "";
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    const x = t * ancho;
    const y = curva(t);
    const tang = inclinacion(t);
    tallo += `${i === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`;
    for (let k = 0; k < 4; k++) {
      const s = semilla + i * 7 + k * 131;
      const base = k % 2 ? tang : tang + Math.PI;
      const ang = base + (k < 2 ? 1 : -1) * (0.42 + azar(s) * 0.9);
      const l = largo[0] + azar(s + 3) * (largo[1] - largo[0]);
      const x2 = x + Math.cos(ang) * l;
      const y2 = y + Math.sin(ang) * l;
      agujas[Math.floor(azar(s + 5) * VERDES.length)] += `M${x.toFixed(1)} ${y.toFixed(1)}L${x2.toFixed(1)} ${y2.toFixed(1)}`;
      if (y2 < y - 2.5 && azar(s + 9) < 0.42) {
        const xm = x + Math.cos(ang) * l * 0.52;
        const ym = y + Math.sin(ang) * l * 0.52;
        nieve += `M${xm.toFixed(1)} ${ym.toFixed(1)}L${x2.toFixed(1)} ${y2.toFixed(1)}`;
      }
    }
  }
  return {
    ancho,
    alto: Math.ceil(y0 + caida + largo[1] + 2),
    agujas,
    nieve,
    tallo,
    en: (t) => ({ x: t * ancho, y: curva(t), giro: (inclinacion(t) * 180) / Math.PI }),
  };
}

const PINO_ARRIBA = tramoPino({ ancho: 176, y0: 6, caida: 13, n: 46, largo: [6.5, 10.5], semilla: 11 });
// Intensidad normal: más angosta y sin colgantes, para no quitarle alto a la pantalla.
const PINO_COMPACTO = tramoPino({ ancho: 150, y0: 4, caida: 6, n: 40, largo: [4.5, 7.5], semilla: 23 });
const PINO_MENU = tramoPino({ ancho: 128, y0: 5, caida: 8, n: 34, largo: [5, 8.5], semilla: 57 });

function TiraPino({ geo, tramos, puntos, colgantes = false }) {
  const id = idLimpio(useId());
  return (
    <>
      <svg className="nvd-pino-molde" width="0" height="0" aria-hidden="true">
        <defs>
          <g id={`${id}p`} fill="none" strokeLinecap="round">
            <path d={geo.tallo} stroke="#3d2a17" strokeWidth="2.4" />
            <g strokeWidth="1.7">
              {geo.agujas.map((d, i) => (
                <path key={i} d={d} stroke={VERDES[i]} />
              ))}
            </g>
            <path d={geo.nieve} stroke="#ffffff" strokeWidth="2" opacity=".95" />
          </g>
        </defs>
      </svg>
      <div className="nvd-guirnalda-fila">
        {Array.from({ length: tramos }, (_, t) => {
          const centro = geo.en(0.5);
          return (
            <div className="nvd-tramo" key={t} style={{ width: geo.ancho, height: geo.alto }}>
              <svg className="nvd-pino" width={geo.ancho} height={geo.alto} viewBox={`0 0 ${geo.ancho} ${geo.alto}`}>
                <use href={`#${id}p`} />
              </svg>
              {puntos.map((p, k) => {
                const n = t * puntos.length + k;
                const lugar = geo.en(p);
                return (
                  <i
                    key={k}
                    className="nvd-luz"
                    style={{
                      "--c": COLORES_LUZ[n % COLORES_LUZ.length],
                      "--x": `${lugar.x.toFixed(1)}px`,
                      "--y": `${(lugar.y + 1).toFixed(1)}px`,
                      "--giro": `${(-lugar.giro * 0.7 + (azar(n) - 0.5) * 10).toFixed(1)}deg`,
                      "--dura": `${(1.9 + azar(n + 7) * 2.2).toFixed(2)}s`,
                      "--espera": `${(-azar(n + 19) * 4).toFixed(2)}s`,
                      "--turno": n % 6,
                    }}
                  />
                );
              })}
              {colgantes ? (
                <span
                  className="nvd-colgante"
                  style={{
                    "--x": `${centro.x}px`,
                    "--y": `${(centro.y + 3).toFixed(1)}px`,
                    "--hilo": `${Math.round(4 + azar(t + 3) * 8)}px`,
                    "--dura": `${(3.4 + azar(t + 31) * 2.4).toFixed(2)}s`,
                    "--espera": `${(-azar(t + 47) * 5).toFixed(2)}s`,
                  }}
                >
                  <Colgante tipo={COLGANTES[t % COLGANTES.length]} />
                </span>
              ) : null}
              <MonoRojo className="nvd-mono" />
            </div>
          );
        })}
      </div>
    </>
  );
}

// Al sacudir la nieve, las luces parpadean un momento.
function useDestello(activo) {
  const [destello, setDestello] = useState(false);
  useEffect(() => {
    if (!activo) return undefined;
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
  }, [activo]);
  return destello;
}

/** Guirnalda grande: cuelga sobre el contenido (y sobre el login).
    `sobria`: siempre la de intensidad normal (portal del cliente). */
export function GuirnaldaLuces({ className = "", sobria = false }) {
  const navidad = useNavidad();
  const { conLuces, prefs } = navidad;
  const aTope = navidad.aTope && !sobria;
  const geo = aTope ? PINO_ARRIBA : PINO_COMPACTO;
  const cajaRef = useRef(null);
  const [tramos, setTramos] = useState(11);
  const destello = useDestello(conLuces);

  useLayoutEffect(() => {
    const caja = cajaRef.current;
    if (!caja) return undefined;
    const medir = () => setTramos(Math.max(2, Math.ceil(caja.clientWidth / geo.ancho) + 1));
    medir();
    if (typeof ResizeObserver === "undefined") return undefined;
    const observador = new ResizeObserver(medir);
    observador.observe(caja);
    return () => observador.disconnect();
  }, [conLuces, geo]);

  if (!conLuces) return null;
  return (
    <div
      ref={cajaRef}
      className={`nvd-guirnalda ${destello ? "es-destello" : ""} ${className}`}
      data-luces={prefs.luces}
      data-nivel={aTope ? "full" : "festivo"}
      aria-hidden="true"
      data-html2canvas-ignore="true"
    >
      <TiraPino geo={geo} tramos={tramos} puntos={[0.15, 0.33, 0.67, 0.85]} colgantes={aTope} />
    </div>
  );
}

/** Guirnalda chica: bajo el logo del menú. */
export function RamaNavidad() {
  const { conDetalles, prefs } = useNavidad();
  const destello = useDestello(conDetalles);
  if (!conDetalles) return null;
  return (
    <div
      className={`nvd-guirnalda nvd-guirnalda-menu ${destello ? "es-destello" : ""}`}
      data-luces={prefs.luces}
      aria-hidden="true"
      data-html2canvas-ignore="true"
    >
      <TiraPino geo={PINO_MENU} tramos={2} puntos={[0.2, 0.5, 0.8]} />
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

export function ArbolNavidad({ className = "", ...resto }) {
  const id = idLimpio(useId());
  return (
    <svg className={`nvd-arbol ${className}`} viewBox="0 0 44 52" aria-hidden="true" {...resto}>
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

/* ── Cuenta regresiva en vivo ──────────────────────────────────────────── */

function CuentaViva({ objetivo, enLinea = false }) {
  const [ahora, setAhora] = useState(() => ahoraNavidad().getTime());
  useEffect(() => {
    const reloj = setInterval(() => setAhora(ahoraNavidad().getTime()), 1000);
    return () => clearInterval(reloj);
  }, []);
  const seg = Math.max(0, Math.floor((objetivo.getTime() - ahora) / 1000));
  const dias = Math.floor(seg / 86400);
  const cajas = [
    [Math.floor(seg / 3600) % 24, "hrs"],
    [Math.floor(seg / 60) % 60, "min"],
    [seg % 60, "seg"],
  ];
  if (enLinea) {
    // Intensidad normal: una línea quieta, sin segundos corriendo a la vista.
    const horas = `${cajas[0][0]} h ${String(cajas[1][0]).padStart(2, "0")} min`;
    return (
      <span className="nvd-cuenta-linea" role="timer" aria-live="off">
        {dias > 0 ? <b>{dias} {dias === 1 ? "día" : "días"}</b> : null}
        <span>{horas}</span>
      </span>
    );
  }
  if (dias > 0) cajas.unshift([dias, dias === 1 ? "día" : "días"]);
  return (
    <div className="nvd-cuenta" role="timer" aria-live="off">
      {cajas.map(([valor, nombre], i) => (
        <span className={`nvd-cuenta-caja ${i === 0 && dias > 0 ? "es-dias" : ""}`} key={nombre}>
          <b>{String(valor).padStart(2, "0")}</b>
          <small>{nombre}</small>
        </span>
      ))}
    </div>
  );
}

function tituloEscena(temporada) {
  if (temporada.fase === "adviento") return "Ya viene la Navidad";
  if (temporada.fase === "fin_de_anio") return `Ya viene el ${temporada.anio + 1}`;
  return temporada.titulo;
}

/* ── Escena de la tarjeta: noche con aurora, luna, cabaña y trineo ─────── */

const ESTRELLAS = [
  [14, 84, 0.9], [30, 98, 0.7], [52, 88, 1.1], [74, 102, 0.7], [92, 90, 0.9], [118, 96, 0.7], [140, 86, 1],
  [160, 100, 0.7], [214, 88, 0.9], [224, 110, 0.7], [44, 112, 0.6], [128, 110, 0.6], [200, 124, 0.6], [8, 116, 0.7],
];

function EscenaNoche() {
  const id = idLimpio(useId());
  return (
    <svg className="nvd-escena-fondo" viewBox="0 0 232 190" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
      <defs>
        <linearGradient id={`${id}c`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#051427" />
          <stop offset=".55" stopColor="#0a3240" />
          <stop offset="1" stopColor="#147274" />
        </linearGradient>
        <radialGradient id={`${id}h`}>
          <stop offset="0" stopColor="#fff4cf" stopOpacity=".55" />
          <stop offset="1" stopColor="#fff4cf" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${id}n`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#d5ebf3" />
        </linearGradient>
        <filter id={`${id}f`} x="-20%" y="-80%" width="140%" height="260%">
          <feGaussianBlur stdDeviation="7" />
        </filter>
      </defs>
      <rect width="232" height="190" fill={`url(#${id}c)`} />
      {/* Aurora en el verde de la casa */}
      <g filter={`url(#${id}f)`} fill="none" strokeLinecap="round">
        <path className="nvd-aurora" d="M-20 112 C30 82 80 124 130 98 S210 84 252 108" stroke="#3fe0c8" strokeWidth="20" opacity=".34" />
        <path className="nvd-aurora nvd-aurora-2" d="M-20 96 C40 118 90 78 150 104 S220 116 252 92" stroke="#8dffb6" strokeWidth="13" opacity=".22" />
      </g>
      {ESTRELLAS.map(([x, y, r], i) => (
        <circle key={i} className="nvd-estrella" cx={x} cy={y} r={r} fill="#ffffff" style={{ "--espera": `${-(i * 0.53) % 4}s` }} />
      ))}
      {/* Luna, y el trineo que la cruza */}
      <g>
        <circle cx="190" cy="108" r="30" fill={`url(#${id}h)`} />
        <circle cx="190" cy="108" r="15" fill="#fff4cf" />
        <circle cx="184" cy="103" r="3" fill="#f1e2ae" />
        <circle cx="194" cy="114" r="2.2" fill="#f1e2ae" />
        <circle cx="196" cy="102" r="1.4" fill="#f1e2ae" />
        <g className="nvd-escena-trineo">
          <Trineo x="-60" y="96" width="60" height="18" style={{ color: "#071c2b" }} />
        </g>
      </g>
      {/* Cerro del fondo con pinos */}
      <path d="M0 142 C40 122 82 138 122 130 S198 114 232 132 V190 H0 Z" fill="#b9dfeb" />
      <PinoNevado x="62" y="112" width="15" height="22" opacity=".9" />
      <PinoNevado x="78" y="118" width="11" height="16" opacity=".8" />
      <PinoNevado x="208" y="108" width="17" height="25" opacity=".9" />
      {/* Cerro de adelante */}
      <path d="M0 158 C52 142 110 156 152 150 S210 142 232 152 V190 H0 Z" fill={`url(#${id}n)`} />
      <Cabana x="96" y="114" width="52" height="46" />
      <DientePascuero x="153" y="132" width="23" height="28" />
      <Regalos x="58" y="158" width="27" height="18" />
    </svg>
  );
}

/* ── Paisaje nevado al pie de cada pantalla ────────────────────────────── */

const PIEZAS = { pino: PinoNevado, cabana: Cabana, diente: DientePascuero, regalos: Regalos, arbol: ArbolNavidad };

// [pieza, % desde la izquierda, ancho px, alto sobre el suelo px, clases]
const PAISAJE_PLATAFORMA = [
  ["pino", 1.5, 34, 58, "es-lejos"],
  ["pino", 4.5, 52, 30, ""],
  ["diente", 13, 46, 20, ""],
  ["regalos", 17.6, 46, 16, ""],
  ["pino", 26, 30, 62, "es-lejos nvd-solo-ancho"],
  ["arbol", 33, 62, 24, ""],
  ["pino", 44, 26, 64, "es-lejos"],
  ["pino", 47, 40, 44, "nvd-solo-ancho"],
  ["cabana", 58, 98, 26, ""],
  ["pino", 66.5, 56, 28, ""],
  ["pino", 78, 30, 60, "es-lejos nvd-solo-ancho"],
  ["regalos", 82, 38, 18, "nvd-solo-ancho"],
  ["pino", 88, 58, 26, ""],
  ["pino", 94.5, 36, 52, "es-lejos"],
];

// En el login el texto ocupa el centro: las piezas van a los lados.
// Login con intensidad normal: solo cerros y pinos.
const PAISAJE_LOGIN_SOBRIO = [
  ["pino", 2, 40, 30, ""],
  ["pino", 10, 26, 54, "es-lejos"],
  ["pino", 74, 30, 56, "es-lejos"],
  ["pino", 82, 50, 28, ""],
  ["pino", 92, 32, 52, "es-lejos"],
];

const PAISAJE_LOGIN = [
  ["pino", 1, 40, 30, ""],
  ["pino", 9, 26, 54, "es-lejos"],
  ["diente", 61, 44, 20, ""],
  ["cabana", 70, 92, 26, ""],
  ["pino", 86, 52, 26, ""],
  ["pino", 93, 30, 54, "es-lejos"],
];

function Paisaje({ piezas, className = "" }) {
  const id = idLimpio(useId());
  return (
    <div className={`nvd-paisaje ${className}`} aria-hidden="true" data-html2canvas-ignore="true">
      <svg className="nvd-paisaje-cerros" viewBox="0 0 1200 130" preserveAspectRatio="none">
        <defs>
          <linearGradient id={`${id}s`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#ffffff" />
            <stop offset="1" stopColor="#e3f1f7" />
          </linearGradient>
        </defs>
        <path className="nvd-cerro-lejos" d="M0 62 C120 22 250 72 390 48 S650 14 810 46 S1090 76 1200 34 V130 H0 Z" />
        <path className="nvd-cerro-cerca" d="M0 92 C150 66 300 100 470 84 S760 62 930 88 S1120 96 1200 78 V130 H0 Z" fill={`url(#${id}s)`} />
      </svg>
      {piezas.map(([tipo, izquierda, ancho, suelo, clases], i) => {
        const Pieza = PIEZAS[tipo];
        return (
          <Pieza
            key={i}
            className={`nvd-pieza nvd-pieza-${tipo} ${clases}`}
            style={{ left: `${izquierda}%`, width: `calc(${ancho}px * var(--nvd-escala, 1))`, bottom: `calc(${suelo}px * var(--nvd-escala, 1))` }}
          />
        );
      })}
    </div>
  );
}

export function PaisajeNavidad({ variante = "plataforma" }) {
  const { conDetalles, aTope } = useNavidad();
  if (!conDetalles) return null;
  // Portal del cliente (login, clave y acuerdo): cerros y pinos sobrios, de día.
  if (variante === "portal") return <Paisaje piezas={PAISAJE_LOGIN_SOBRIO} className="nvd-paisaje-portal" />;
  // En la plataforma el paisaje es de la intensidad máxima: con la normal el
  // pie de cada pantalla queda como siempre.
  if (variante !== "login") return aTope ? <Paisaje piezas={PAISAJE_PLATAFORMA} /> : null;
  return (
    <>
      <span className="nvd-luna" aria-hidden="true" />
      <Paisaje piezas={aTope ? PAISAJE_LOGIN : PAISAJE_LOGIN_SOBRIO} className="nvd-paisaje-login" />
    </>
  );
}

/* ── Trineo que cruza la pantalla ──────────────────────────────────────── */

export function TrineoNavidad({ dentro = false }) {
  const { conDetalles, quieto, aTope } = useNavidad();
  const [vuelo, setVuelo] = useState(0);

  // Con la intensidad normal solo pasa si se le llama desde el panel: cruzar
  // encima del trabajo distrae. Con la máxima pasa solo a poco de entrar y
  // después cada varios minutos.
  useEffect(() => {
    if (!conDetalles) return undefined;
    const volar = () => { if (!document.hidden) setVuelo((v) => v + 1); };
    window.addEventListener(EVENTO_TRINEO, volar);
    const solo = !quieto && aTope;
    const primero = solo ? setTimeout(volar, 5000) : 0;
    const cada = solo ? setInterval(volar, 4 * 60 * 1000) : 0;
    return () => {
      window.removeEventListener(EVENTO_TRINEO, volar);
      clearTimeout(primero);
      clearInterval(cada);
    };
  }, [conDetalles, quieto, aTope]);

  if (!conDetalles || !vuelo) return null;
  return (
    <div key={vuelo} className={`nvd-vuelo ${dentro ? "es-dentro" : ""}`} aria-hidden="true" data-html2canvas-ignore="true">
      <Trineo className="nvd-vuelo-trineo" />
    </div>
  );
}

/* ── Saludo (login) ────────────────────────────────────────────────────── */

export function SaludoNavidad({ className = "", sobria = false }) {
  const { activo, temporada, aTope } = useNavidad();
  if (!activo) return null;
  const texto = temporada.numero ? "¡Felices fiestas!" : temporada.titulo;
  return (
    <div className={`nvd-saludo ${aTope && !sobria ? "" : "es-sobrio"} ${className}`} data-html2canvas-ignore="true">
      <ArbolNavidad />
      <span className="nvd-saludo-texto">
        <b>{texto}</b>
        <small>{temporada.numero ? fraseDelDia(temporada) : temporada.detalle}</small>
      </span>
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

function Interruptor({ encendido, etiqueta, onChange }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={encendido}
      aria-label={etiqueta}
      className={`nvd-interruptor ${encendido ? "es-encendido" : ""}`}
      onClick={() => onChange(!encendido)}
    >
      <span />
    </button>
  );
}

/* `simple` (portal del cliente): sin «Intensidad» ni trineo, siempre sobrio.
   `debajo`: se abre bajo el botón que lo llama, alineado a su borde derecho. */
function PanelAdornos({ ancla, temporada, prefs, quieto, aTope, nombre, onCerrar, simple = false, debajo = false }) {
  const panelRef = useRef(null);
  const [lugar, setLugar] = useState(null);
  const pideQuietud = prefiereMenosMovimiento();

  // Se ubica junto a la tarjeta del menú; en pantallas angostas, debajo.
  useLayoutEffect(() => {
    function ubicar() {
      const r = ancla.current?.getBoundingClientRect();
      const alto = panelRef.current?.offsetHeight || 300;
      const ancho = Math.min(292, window.innerWidth - 24);
      if (!r) return;
      const cabeAlLado = !debajo && r.right + 14 + ancho <= window.innerWidth - 8;
      const izquierda = debajo ? r.right - ancho : r.left;
      const left = cabeAlLado ? r.right + 14 : Math.max(12, Math.min(izquierda, window.innerWidth - ancho - 12));
      const topDeseado = cabeAlLado ? r.top - 6 : r.bottom + 10;
      const top = Math.max(12, Math.min(topDeseado, window.innerHeight - alto - 12));
      setLugar({ left, top, width: ancho, alLado: cabeAlLado });
    }
    ubicar();
    window.addEventListener("resize", ubicar);
    return () => window.removeEventListener("resize", ubicar);
  }, [ancla, pideQuietud, debajo]);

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

  return createPortal(
    <div
      ref={panelRef}
      className={`nvd-panel ${lugar?.alLado ? "es-al-lado" : ""} ${aTope ? "" : "es-sobrio"}`}
      role="dialog"
      aria-label="Adornos navideños"
      style={lugar ? { left: lugar.left, top: lugar.top, width: lugar.width } : { visibility: "hidden" }}
      data-html2canvas-ignore="true"
    >
      <div className="nvd-panel-cabecera">
        {aTope ? <DientePascuero className="nvd-panel-mascota" /> : null}
        <div className="nvd-panel-titulos">
          <strong>{aTope ? (primerNombre ? `¡Felices fiestas, ${primerNombre}!` : "¡Felices fiestas!") : "Adornos navideños"}</strong>
          <span>{fraseDelDia(temporada)}</span>
        </div>
        <button type="button" className="nvd-panel-cerrar" onClick={onCerrar} aria-label="Cerrar">
          <X size={15} />
        </button>
      </div>

      <div className="nvd-panel-cuerpo">
        {pideQuietud && (
          <div className="nvd-fila nvd-fila-aviso" title="Tu equipo tiene las animaciones apagadas: sin esto los adornos quedan quietos y sin nieve.">
            <span className="nvd-fila-nombre"><Play size={13} /> Animar igual</span>
            <Interruptor
              encendido={prefs.movimiento === true}
              etiqueta="Animar los adornos"
              onChange={(movimiento) => guardarPrefsNavidad({ movimiento })}
            />
          </div>
        )}

        {simple ? null : (
          <div className="nvd-fila" title="Normal: deja libre el área de trabajo. Máxima: guirnalda grande con colgantes y trineo que pasa solo.">
            <span className="nvd-fila-nombre"><Sparkles size={13} /> Intensidad</span>
            <Segmentos etiqueta="Intensidad de los adornos" opciones={NIVELES} valor={prefs.nivel} onChange={(nivel) => guardarPrefsNavidad({ nivel })} />
          </div>
        )}

        <div className="nvd-fila">
          <span className="nvd-fila-nombre"><Snowflake size={13} /> Nieve</span>
          <Segmentos etiqueta="Nieve" opciones={NIEVES} valor={prefs.nieve} onChange={(nieve) => guardarPrefsNavidad({ nieve })} />
        </div>

        <div className="nvd-fila nvd-fila-apilada">
          <span className="nvd-fila-nombre"><Lightbulb size={13} /> Luces</span>
          <Segmentos etiqueta="Luces" opciones={LUCES} valor={prefs.luces} onChange={(luces) => guardarPrefsNavidad({ luces })} />
        </div>

        <div className="nvd-fila">
          <span className="nvd-fila-nombre"><Gift size={13} /> Gorros y detalles</span>
          <Interruptor
            encendido={prefs.detalles}
            etiqueta="Gorros y detalles"
            onChange={(detalles) => guardarPrefsNavidad({ detalles })}
          />
        </div>

        <div className="nvd-panel-acciones">
          <button type="button" className="nvd-boton nvd-boton-fiesta" onClick={sacudirNieve} disabled={prefs.nieve === "no" || quieto} title="Sacudir la nieve">
            <Wind size={13} /> Sacudir
          </button>
          {aTope ? (
            <button type="button" className="nvd-boton nvd-boton-trineo" onClick={llamarTrineo} disabled={!prefs.detalles} title="Llamar al trineo">
              <Gift size={13} /> Trineo
            </button>
          ) : null}
          <button
            type="button"
            className="nvd-boton nvd-boton-apagar"
            onClick={() => { guardarPrefsNavidad({ activo: false }); onCerrar(); }}
            title="Apagar los adornos (se retiran solos el 7 de enero)"
          >
            <Power size={13} /> Apagar
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/* ── Tarjeta del menú: escena con la cuenta regresiva + acceso al panel ── */

export function TarjetaNavidad({ nombre, contraido = false }) {
  const { temporada, prefs, activo, quieto, aTope } = useNavidad();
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
  const objetivo = objetivoCuenta();
  // Con el menú contraído (riel de iconos) la tarjeta es una sola ficha con el
  // arbolito: ahí el clic abre el panel en vez de sacudir la nieve.
  const enRiel = () => Boolean(tarjetaRef.current?.closest(".app-shell.is-collapsed")) && window.innerWidth > 1100;
  const alArbol = () => (enRiel() ? setAbierto((v) => !v) : sacudirNieve());
  return (
    <>
      <div
        ref={tarjetaRef}
        className={`nvd-tarjeta ${aTope ? "" : "nvd-tarjeta-sobria"} ${abierto ? "es-abierta" : ""}`}
        data-fase={temporada.fase}
        data-html2canvas-ignore="true"
      >
        {aTope ? (
          <>
            <EscenaNoche />
            <span className="nvd-tarjeta-nevada" aria-hidden="true" />
            <div className="nvd-tarjeta-texto" title={frase}>
              <b className="nvd-tarjeta-titulo">{tituloEscena(temporada)}</b>
              {objetivo ? <CuentaViva objetivo={objetivo} /> : <small className="nvd-tarjeta-detalle">{temporada.detalle}</small>}
            </div>
          </>
        ) : (
          <div className="nvd-tarjeta-texto" title={frase}>
            <small className="nvd-tarjeta-rotulo">
              {objetivo ? (objetivo.getMonth() === 11 ? "Faltan para Navidad" : `Faltan para el ${objetivo.getFullYear()}`) : temporada.detalle}
            </small>
            {objetivo ? <CuentaViva objetivo={objetivo} enLinea /> : <b className="nvd-tarjeta-saludo">{temporada.titulo}</b>}
          </div>
        )}
        <button
          type="button"
          className="nvd-tarjeta-arbol"
          onClick={alArbol}
          title={contraido ? `Adornos navideños · ${frase}` : "Sacudir la nieve"}
          aria-label={contraido ? "Adornos navideños" : "Sacudir la nieve"}
        >
          <ArbolNavidad />
          {temporada.numero ? <span className="nvd-tarjeta-globo">{temporada.numero}</span> : null}
        </button>
        <button
          type="button"
          className="nvd-tarjeta-ajustes"
          onClick={() => setAbierto((v) => !v)}
          title="Adornos navideños"
          aria-label="Ajustar los adornos navideños"
          aria-expanded={abierto}
        >
          <SlidersHorizontal size={13} />
        </button>
      </div>
      {abierto && (
        <PanelAdornos ancla={tarjetaRef} temporada={temporada} prefs={prefs} quieto={quieto} aTope={aTope} nombre={nombre} onCerrar={() => setAbierto(false)} />
      )}
    </>
  );
}

/* ── Saludo de la barra del portal del cliente (2026-12-04) ────────────────
   Cara al cliente: una ficha sobria con el arbolito, el saludo y la cuenta de
   días; el clic abre el panel de adornos (sin «Intensidad»: el portal siempre
   va en la normal). Apagados, queda solo un copo para volver a encenderlos. */

export function ChipNavidad() {
  const { temporada, prefs, quieto } = useNavidad();
  const chipRef = useRef(null);
  const [abierto, setAbierto] = useState(false);
  if (!temporada) return null;

  if (!prefs.activo) {
    return (
      <button
        type="button"
        className="nvd-chip nvd-chip-apagado"
        onClick={() => guardarPrefsNavidad({ activo: true })}
        title="Encender los adornos navideños"
        aria-label="Encender los adornos navideños"
        data-html2canvas-ignore="true"
      >
        <Snowflake size={15} />
      </button>
    );
  }

  const titulo = temporada.numero ? "¡Felices fiestas!" : temporada.titulo;
  const detalle = temporada.numero ? fraseDelDia(temporada) : temporada.detalle;
  return (
    <>
      <button
        ref={chipRef}
        type="button"
        className={`nvd-chip ${abierto ? "es-abierto" : ""}`}
        onClick={() => setAbierto((v) => !v)}
        title={`${titulo} ${detalle} · Adornos navideños`}
        aria-label="Adornos navideños"
        aria-expanded={abierto}
        data-html2canvas-ignore="true"
      >
        <ArbolNavidad />
        <span className="nvd-chip-texto">
          <b>{titulo}</b>
          <span>{detalle}</span>
        </span>
      </button>
      {abierto && (
        <PanelAdornos ancla={chipRef} temporada={temporada} prefs={prefs} quieto={quieto} aTope={false} simple debajo onCerrar={() => setAbierto(false)} />
      )}
    </>
  );
}
