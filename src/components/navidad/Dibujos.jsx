import { useId } from "react";

/* ── Dibujos de los adornos navideños (2026-12-03) ─────────────────────────
   Piezas sueltas en SVG, hechas a mano para Amsodent: moño, colgantes de la
   guirnalda, pino nevado, cabaña, regalos, trineo y la mascota de la casa
   (un diente con gorro y bufanda). Solo dibujan: dónde van y cómo se mueven
   lo decide `navidad.css`. */

function idLimpio(id) {
  return `nvd${id.replace(/[^a-zA-Z0-9]/g, "")}`;
}

function puntosEstrella(cx, cy, afuera, adentro) {
  const p = [];
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? afuera : adentro;
    const a = (Math.PI / 5) * i - Math.PI / 2;
    p.push(`${(cx + Math.cos(a) * r).toFixed(2)},${(cy + Math.sin(a) * r).toFixed(2)}`);
  }
  return p.join(" ");
}

/* ── Moño rojo ─────────────────────────────────────────────────────────── */

export function MonoRojo({ className = "" }) {
  const id = idLimpio(useId());
  return (
    <svg className={className} viewBox="0 0 40 36" aria-hidden="true">
      <defs>
        <linearGradient id={`${id}m`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ff6368" />
          <stop offset=".6" stopColor="#e02b35" />
          <stop offset="1" stopColor="#b3141f" />
        </linearGradient>
      </defs>
      {/* Cintas que cuelgan */}
      <path d="M18 13 L9 33 L14.5 30 L18.5 35 L21.5 15 Z" fill="#b3141f" />
      <path d="M22 13 L31 33 L25.5 30 L21.5 35 L18.5 15 Z" fill="#c81e2d" />
      {/* Lazos */}
      <path d="M20 12 C13 1 2 1 3 11 C4 20 13 18 20 13 Z" fill={`url(#${id}m)`} />
      <path d="M20 12 C27 1 38 1 37 11 C36 20 27 18 20 13 Z" fill={`url(#${id}m)`} />
      <path d="M17 11.5 C12 6 7 6 6.5 10.5" fill="none" stroke="#ffb3b3" strokeWidth="1.3" strokeLinecap="round" opacity=".7" />
      <path d="M23 11.5 C28 6 33 6 33.5 10.5" fill="none" stroke="#ffb3b3" strokeWidth="1.3" strokeLinecap="round" opacity=".7" />
      {/* Nudo */}
      <rect x="16" y="8" width="8" height="9" rx="3.4" fill="#e5383b" stroke="#a50f1d" strokeWidth=".7" />
    </svg>
  );
}

/* ── Colgantes de la guirnalda ─────────────────────────────────────────── */

const ESFERAS = {
  roja: ["#ff9a9a", "#e5383b", "#9c0f1c"],
  teal: ["#a6f0ee", "#28aeb1", "#12686b"],
  dorada: ["#fff3cf", "#f4b942", "#b87a08"],
};

export function Colgante({ tipo = "roja", className = "" }) {
  const id = idLimpio(useId());
  if (ESFERAS[tipo]) {
    const [luz, medio, sombra] = ESFERAS[tipo];
    return (
      <svg className={className} viewBox="0 0 22 27" aria-hidden="true">
        <defs>
          <radialGradient id={`${id}e`} cx=".34" cy=".3" r=".8">
            <stop offset="0" stopColor={luz} />
            <stop offset=".5" stopColor={medio} />
            <stop offset="1" stopColor={sombra} />
          </radialGradient>
        </defs>
        <rect x="8" y="1" width="6" height="4.6" rx="1" fill="#d9a521" />
        <rect x="8" y="2.4" width="6" height="1.1" fill="#fff0b8" opacity=".8" />
        <circle cx="11" cy="16" r="10" fill={`url(#${id}e)`} />
        {/* Franja de la casa: un zigzag blanco */}
        <path d="M1.6 15 L4.7 17.6 L7.8 15 L11 17.6 L14.2 15 L17.3 17.6 L20.4 15" fill="none" stroke="#ffffff" strokeWidth="1.1" strokeLinejoin="round" opacity=".78" />
        <ellipse cx="7.4" cy="11" rx="2.6" ry="1.7" fill="#ffffff" opacity=".7" transform="rotate(-32 7.4 11)" />
      </svg>
    );
  }
  if (tipo === "estrella") {
    return (
      <svg className={className} viewBox="0 0 24 27" aria-hidden="true">
        <polygon points={puntosEstrella(12, 15, 11.5, 5)} fill="#ffd166" stroke="#e6a20f" strokeWidth=".9" strokeLinejoin="round" />
        <polygon points={puntosEstrella(12, 15, 5.4, 2.4)} fill="#fff3cf" opacity=".9" />
      </svg>
    );
  }
  if (tipo === "baston") {
    return (
      <svg className={className} viewBox="0 0 20 28" aria-hidden="true">
        <path d="M6 25 V9.5 a5 5 0 0 1 10 0 V12" fill="none" stroke="#c9d6dd" strokeWidth="5.6" strokeLinecap="round" />
        <path d="M6 25 V9.5 a5 5 0 0 1 10 0 V12" fill="none" stroke="#ffffff" strokeWidth="4.4" strokeLinecap="round" />
        <path d="M6 25 V9.5 a5 5 0 0 1 10 0 V12" fill="none" stroke="#e02b35" strokeWidth="4.4" strokeDasharray="3 3.6" />
      </svg>
    );
  }
  if (tipo === "campana") {
    return (
      <svg className={className} viewBox="0 0 22 27" aria-hidden="true">
        <defs>
          <linearGradient id={`${id}c`} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#c98c0c" />
            <stop offset=".45" stopColor="#ffe08a" />
            <stop offset="1" stopColor="#d99a14" />
          </linearGradient>
        </defs>
        <circle cx="11" cy="23.4" r="2.6" fill="#b87a08" />
        <path d="M11 3 C5.6 4.6 5.6 12 4.6 17 C4.2 19 3 20 2 21 H20 C19 20 17.8 19 17.4 17 C16.4 12 16.4 4.6 11 3 Z" fill={`url(#${id}c)`} stroke="#b87a08" strokeWidth=".7" />
        <path d="M2 21 H20" stroke="#fff0b8" strokeWidth="1.4" strokeLinecap="round" />
        <circle cx="8" cy="3.8" r="2.3" fill="#e02b35" />
        <circle cx="14" cy="3.8" r="2.3" fill="#e02b35" />
        <circle cx="11" cy="4" r="1.6" fill="#b3141f" />
      </svg>
    );
  }
  if (tipo === "copo") {
    return (
      <svg className={className} viewBox="0 0 24 27" aria-hidden="true">
        <g transform="translate(12 15)" stroke="#5fb4d6" strokeWidth="1.7" strokeLinecap="round" fill="none">
          {[0, 60, 120, 180, 240, 300].map((a) => (
            <g key={a} transform={`rotate(${a})`}>
              <path d="M0 0 V-11 M0 -6.5 L-3 -9.5 M0 -6.5 L3 -9.5" />
            </g>
          ))}
        </g>
        <circle cx="12" cy="15" r="2.1" fill="#e9f7fc" stroke="#5fb4d6" strokeWidth="1.1" />
      </svg>
    );
  }
  // «diente»: el adorno de la casa
  return (
    <svg className={className} viewBox="0 0 22 28" aria-hidden="true">
      <rect x="8" y="1" width="6" height="4.2" rx="1" fill="#d9a521" />
      <path
        d="M4.6 7.4 C6.6 5.2 9.2 6.2 11 7.2 C12.8 6.2 15.4 5.2 17.4 7.4 C20 10.2 19 14.6 18 17.6 C17 20.8 17 24.4 15.4 26.4 C14.4 27.4 13.2 26.4 13.2 24.4 C13.2 21.4 12.2 19.6 11 19.6 C9.8 19.6 8.8 21.4 8.8 24.4 C8.8 26.4 7.6 27.4 6.6 26.4 C5 24.4 5 20.8 4 17.6 C3 14.6 2 10.2 4.6 7.4 Z"
        fill="#ffffff"
        stroke="#9fc6d8"
        strokeWidth="1"
      />
      <path d="M6.4 10 C7.4 8.6 9 8.8 10 9.6" fill="none" stroke="#cfe6f0" strokeWidth="1.2" strokeLinecap="round" />
    </svg>
  );
}

/* ── Pino nevado ───────────────────────────────────────────────────────── */

export function PinoNevado({ className = "", ...resto }) {
  return (
    <svg className={className} {...resto} viewBox="0 0 40 58" aria-hidden="true">
      <rect x="17.5" y="46" width="5" height="10" rx="1" fill="#6b4428" />
      <path d="M20 21 L38 49 Q20 53 2 49 Z" fill="#17694a" />
      <path d="M20 11 L33 34 Q20 37.5 7 34 Z" fill="#1c7d57" />
      <path d="M20 2 L29 21 Q20 23.5 11 21 Z" fill="#259466" />
      {/* Nieve posada en cada piso */}
      <g fill="#ffffff">
        <path d="M20 2 L25.2 13 C23.6 11.6 22.4 14 20.8 12.6 C19.4 14.2 17.8 11.8 14.8 13 Z" />
        <path d="M13.6 24 L26.4 24 L31 31.6 C28.6 29.8 27 33 24.6 31 C22.6 33.4 20.4 30.4 18 32.4 C15.6 30.2 12.8 32.6 9.4 30.8 Z" opacity=".96" />
        <path d="M9.6 37.6 L30.4 37.6 L35.6 46 C32.8 44 30.6 47.6 27.6 45.4 C25 48 22.2 44.8 19.4 47 C16.4 44.6 13.6 47.8 10.4 45.6 C8.4 47.2 6 45.4 4.6 45.8 Z" opacity=".94" />
      </g>
    </svg>
  );
}

/* ── Cabaña con la ventana encendida ───────────────────────────────────── */

export function Cabana({ className = "", ...resto }) {
  return (
    <svg className={className} overflow="visible" {...resto} viewBox="0 0 68 60" aria-hidden="true">
      {/* Humo de la chimenea */}
      <g fill="#ffffff">
        <circle className="nvd-humo" cx="47" cy="6" r="3" style={{ "--espera": "0s" }} />
        <circle className="nvd-humo" cx="47" cy="6" r="3.6" style={{ "--espera": "-1.3s" }} />
        <circle className="nvd-humo" cx="47" cy="6" r="2.6" style={{ "--espera": "-2.6s" }} />
      </g>
      <rect x="43" y="10" width="8" height="16" fill="#8b4a3a" />
      <rect x="41.5" y="7.6" width="11" height="4" rx="2" fill="#ffffff" stroke="#c5dcea" strokeWidth=".6" />
      {/* Muros de troncos */}
      <rect x="11" y="30" width="46" height="26" rx="1.5" fill="#9a5b3c" />
      <path d="M11 36.5 H57 M11 43 H57 M11 49.5 H57" stroke="#7d4529" strokeWidth="1" />
      <path d="M6 32 L34 9 L62 32 Z" fill="#6e2f2a" />
      {/* Techo nevado con estalactitas */}
      <path
        d="M3 33 L34 6 L65 33 L61.5 36 C60.5 33 59 37.5 57.5 34 C56 36.5 54.6 33.6 53.6 31.6 L34 14.6 L14.4 31.6 C13.4 33.6 12 36.5 10.5 34 C9 37.5 7.5 33 6.5 36 Z"
        fill="#ffffff"
        stroke="#c5dcea"
        strokeWidth=".7"
        strokeLinejoin="round"
      />
      {/* Puerta con corona */}
      <rect x="29.5" y="39" width="10" height="17" rx="1.2" fill="#5b2f1c" />
      <circle cx="37.3" cy="48" r=".9" fill="#ffd166" />
      <circle cx="34.5" cy="43.6" r="2.6" fill="none" stroke="#2fa866" strokeWidth="1.5" />
      <circle cx="34.5" cy="46" r=".9" fill="#e02b35" />
      {/* Ventanas */}
      <g className="nvd-ventana">
        <rect x="15" y="37" width="10" height="10" rx="1" fill="#ffd166" stroke="#5b2f1c" strokeWidth="1.1" />
        <rect x="44" y="37" width="10" height="10" rx="1" fill="#ffd166" stroke="#5b2f1c" strokeWidth="1.1" />
      </g>
      <path d="M20 37 V47 M15 42 H25 M49 37 V47 M44 42 H54" stroke="#5b2f1c" strokeWidth=".9" />
      <path d="M14 47.6 H26 M43 47.6 H55" stroke="#ffffff" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

/* ── La mascota: un diente con gorro y bufanda ─────────────────────────── */

export function DientePascuero({ className = "", ...resto }) {
  const id = idLimpio(useId());
  return (
    <svg className={className} {...resto} viewBox="0 0 52 64" aria-hidden="true">
      <defs>
        <linearGradient id={`${id}d`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#dcecf4" />
        </linearGradient>
        <linearGradient id={`${id}g`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ff5a5f" />
          <stop offset="1" stopColor="#a50f1d" />
        </linearGradient>
      </defs>
      {/* Brazos de ramita: el derecho saluda */}
      <path d="M11 39 L3 33 M5.4 34.8 L3.2 37.4" stroke="#6b4428" strokeWidth="1.7" strokeLinecap="round" fill="none" />
      <g className="nvd-diente-brazo">
        <path d="M41 39 L49 30 M46.6 32.8 L50 34" stroke="#6b4428" strokeWidth="1.7" strokeLinecap="round" fill="none" />
      </g>
      {/* Cuerpo */}
      <path
        d="M14 22 C18 18 23 20 26 22 C29 20 34 18 38 22 C43 27 41 36 39 42 C37 48 37 56 34 60 C32 62 30 60 30 56 C30 50 28 46 26 46 C24 46 22 50 22 56 C22 60 20 62 18 60 C15 56 15 48 13 42 C11 36 9 27 14 22 Z"
        fill={`url(#${id}d)`}
        stroke="#9fc6d8"
        strokeWidth="1.3"
        strokeLinejoin="round"
      />
      <path d="M16.6 26.4 C18.6 23.8 21.6 24 23.6 25.4" fill="none" stroke="#ffffff" strokeWidth="1.8" strokeLinecap="round" />
      {/* Cara */}
      <circle cx="21" cy="32" r="1.9" fill="#17333d" />
      <circle cx="31" cy="32" r="1.9" fill="#17333d" />
      <circle cx="21.6" cy="31.3" r=".6" fill="#ffffff" />
      <circle cx="31.6" cy="31.3" r=".6" fill="#ffffff" />
      <path d="M22.4 36.2 Q26 39.8 29.6 36.2" fill="none" stroke="#17333d" strokeWidth="1.4" strokeLinecap="round" />
      <circle cx="17.4" cy="35.6" r="2.2" fill="#ff9aa2" opacity=".65" />
      <circle cx="34.6" cy="35.6" r="2.2" fill="#ff9aa2" opacity=".65" />
      {/* Bufanda */}
      <path d="M12.6 40 Q26 46 39.4 40 L40 44.6 Q26 50.6 12 44.6 Z" fill="#e02b35" />
      <path d="M17 42.4 L17.6 46.8 M23 44 L23.2 48.6 M29 44 L28.8 48.6 M35 42.4 L34.4 46.8" stroke="#ffffff" strokeWidth="1.3" opacity=".85" />
      <path d="M32 46 L36.4 56 L31.4 54.4 L29.6 47.6 Z" fill="#c81e2d" />
      {/* Gorro */}
      <g transform="translate(9.5 1.5) rotate(-8 17 20)">
        <path d="M4 20 C4 9 10 2 18 2 C25 2 30 7 31 15 C28 11.6 24.6 10.6 22 11.6 C23.6 14.6 24.6 17.6 24.6 20 Z" fill={`url(#${id}g)`} />
        <circle cx="31" cy="16.6" r="3.4" fill="#ffffff" stroke="#c9dde8" strokeWidth=".6" />
        <rect x="1.6" y="18" width="26" height="7" rx="3.5" fill="#ffffff" stroke="#c9dde8" strokeWidth=".6" />
      </g>
    </svg>
  );
}

/* ── Regalos ───────────────────────────────────────────────────────────── */

export function Regalos({ className = "", ...resto }) {
  return (
    <svg className={className} {...resto} viewBox="0 0 50 34" aria-hidden="true">
      {/* Caja roja */}
      <rect x="3" y="14" width="22" height="18" rx="1.4" fill="#d7263d" />
      <rect x="1.4" y="10.6" width="25.2" height="5.4" rx="1.4" fill="#ef3e4a" />
      <rect x="11.6" y="10.6" width="4.8" height="21.4" fill="#ffd166" />
      <path d="M14 10.6 C10 3 3.6 5.6 6.6 9 C8.6 11 12 10.8 14 10.6 Z M14 10.6 C18 3 24.4 5.6 21.4 9 C19.4 11 16 10.8 14 10.6 Z" fill="#ffd166" stroke="#e6a20f" strokeWidth=".6" />
      {/* Caja de la casa */}
      <rect x="28" y="19" width="19" height="13" rx="1.4" fill="#1e9295" />
      <rect x="26.6" y="16" width="21.8" height="4.6" rx="1.3" fill="#28aeb1" />
      <rect x="35.4" y="16" width="4.2" height="16" fill="#ffffff" />
      <path d="M37.5 16 C34.6 10.6 30 12.6 32 15 C33.4 16.2 36 16.1 37.5 16 Z M37.5 16 C40.4 10.6 45 12.6 43 15 C41.6 16.2 39 16.1 37.5 16 Z" fill="#ffffff" stroke="#c5dcea" strokeWidth=".6" />
    </svg>
  );
}

/* ── Trineo con renos (silueta; toma el color del texto) ───────────────── */

function Reno({ x, y, guia = false }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <ellipse cx="12" cy="22" rx="9.4" ry="4.4" />
      <path d="M17.6 21 L21.6 12.4 L26.4 11 L27.6 13.6 L23.6 15.4 L21.6 24 Z" />
      <path d="M22.4 12.4 L21 5.6 M21.7 9 L18.6 7.2 M23 12 L25.6 6 M24.3 9 L27.2 8" fill="none" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" />
      <path d="M17.6 24.6 L24.4 30.6 M15 25.6 L18.6 33.6 M6.4 24.6 L-.6 30.6 M8.6 25.6 L5 33.6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M3.4 20.4 L.6 18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      {guia ? <circle className="nvd-nariz" cx="27.8" cy="12.2" r="1.7" fill="#ff3b3b" /> : null}
    </g>
  );
}

export function Trineo({ className = "", ...resto }) {
  return (
    <svg className={className} {...resto} viewBox="-46 -8 200 60" aria-hidden="true" fill="currentColor">
      {/* Estela de polvo de estrellas */}
      <g fill="#ffd166">
        {[[-6, 30, 1.9], [-15, 26, 1.4], [-22, 33, 1.7], [-31, 29, 1.1], [-38, 35, 1.4], [-12, 37, 1], [-27, 39, .9]].map(([cx, cy, r], i) => (
          <circle key={i} className="nvd-estela" cx={cx} cy={cy} r={r} style={{ "--espera": `${-i * 0.17}s` }} />
        ))}
      </g>
      {/* Trineo */}
      <path d="M4 22 Q4 37 18 37 H40 Q44.6 37 43.4 32 L41 23 H31 Q27.6 23 26.6 18 Q24.6 13 16 13 Q10 13 9 18 Q8 22 4 22 Z" />
      <path d="M2 42.6 H42 Q49 42.6 49 35.6 M12 37 V42.6 M34 37 V42.6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      {/* Saco y Viejito */}
      <circle cx="13" cy="13" r="7.4" />
      <circle cx="26" cy="15" r="7" />
      <circle cx="29" cy="6.4" r="3.8" />
      <path d="M25.4 5.4 Q27.4 -3.6 35.4 1.6 Q31 2 32.6 6 Z" />
      <circle cx="35.6" cy="2" r="1.6" />
      {/* Riendas */}
      <path d="M31 15 Q70 24 86 20 Q104 16 118 14 Q130 12 140 9" fill="none" stroke="currentColor" strokeWidth=".9" />
      <Reno x={56} y={3} />
      <Reno x={88} y={-1} />
      <Reno x={119} y={-5} guia />
    </svg>
  );
}
