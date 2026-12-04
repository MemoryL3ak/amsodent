import { useEffect, useRef } from "react";
import { EVENTO_RAFAGA } from "../../lib/navidad";

/* Nieve dibujada en un lienzo: copos lejanos (puntos suaves) y cristales de
   seis brazos que giran al caer. No recibe clics (pasa todo a la pantalla),
   se aparta del puntero y se detiene con la pestaña oculta.
   - `tono`: "claro" (sobre la plataforma, copos celestes) u "oscuro" (sobre
     el panel oscuro del login, copos blancos).
   - `dentro`: ocupa a su contenedor en vez de la ventana. */

const TONOS = {
  // Sobre fondo claro el copo es celeste: blanco no se vería sobre las tarjetas.
  claro: { cristal: "78, 156, 196", punto: "150, 204, 230", borde: "150, 204, 230" },
  oscuro: { cristal: "255, 255, 255", punto: "255, 255, 255", borde: "255, 255, 255" },
};

// Un copo por cada tantos px² de pantalla, y su tope.
const DENSIDAD = {
  suave: { area: 34000, tope: 56 },
  nevazon: { area: 8500, tope: 270 },
};

const RADIO_BASE = 18; // radio con que se dibuja cada cristal de muestra

function dibujarCristal(ctx, r, variante) {
  ctx.lineCap = "round";
  const ramas = [[0.42, 0.7], [0.58], [0.32, 0.56, 0.8]][variante];
  for (let i = 0; i < 6; i++) {
    ctx.save();
    ctx.rotate((Math.PI / 3) * i);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -r);
    for (const p of ramas) {
      const largo = r * (variante === 1 ? 0.36 : 0.27) * (1 - p * 0.3);
      ctx.moveTo(0, -r * p);
      ctx.lineTo(-largo, -r * p - largo);
      ctx.moveTo(0, -r * p);
      ctx.lineTo(largo, -r * p - largo);
    }
    ctx.stroke();
    ctx.restore();
  }
  if (variante === 1) {
    // Hexágono al centro
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI / 3) * i;
      const x = Math.sin(a) * r * 0.26;
      const y = -Math.cos(a) * r * 0.26;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.stroke();
  }
}

function crearMuestras(tono) {
  const lado = (RADIO_BASE + 3) * 2;
  const cristales = [0, 1, 2].map((variante) => {
    const c = document.createElement("canvas");
    c.width = lado * 2;
    c.height = lado * 2;
    const ctx = c.getContext("2d");
    ctx.scale(2, 2);
    ctx.translate(lado / 2, lado / 2);
    ctx.strokeStyle = `rgb(${tono.cristal})`;
    ctx.lineWidth = 2.1;
    dibujarCristal(ctx, RADIO_BASE, variante);
    return c;
  });
  const punto = document.createElement("canvas");
  punto.width = 32;
  punto.height = 32;
  const ctx = punto.getContext("2d");
  const g = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
  g.addColorStop(0, `rgba(${tono.punto}, 1)`);
  g.addColorStop(0.4, `rgba(${tono.punto}, .92)`);
  g.addColorStop(0.7, `rgba(${tono.borde}, .4)`);
  g.addColorStop(1, `rgba(${tono.borde}, 0)`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 32, 32);
  return { cristales, punto };
}

function crearCopo(ancho, alto, desdeArriba, pasajero) {
  const cerca = Math.random(); // 0 lejos, 1 cerca
  const cristal = Math.random() < 0.3;
  return {
    x: Math.random() * ancho,
    y: desdeArriba ? -24 - Math.random() * alto * 0.35 : Math.random() * alto,
    cristal,
    variante: Math.floor(Math.random() * 3),
    tam: cristal ? 7 + cerca * 10 : 2.6 + cerca * 3.6,
    cerca,
    cae: 16 + cerca * 30 + Math.random() * 10,
    vaiven: 6 + Math.random() * 16,
    fase: Math.random() * Math.PI * 2,
    ritmo: 0.5 + Math.random() * 0.9,
    giro: Math.random() * Math.PI * 2,
    vgiro: (Math.random() - 0.5) * 0.8,
    // Los cristales van más tenues: pasan por encima de textos y tablas.
    alfa: cristal ? 0.36 + cerca * 0.42 : 0.52 + cerca * 0.44,
    ex: 0,
    ey: 0,
    pasajero,
  };
}

export default function Nieve({ intensidad = "suave", tono = "claro", dentro = false }) {
  const lienzoRef = useRef(null);
  const intensidadRef = useRef(intensidad);
  intensidadRef.current = intensidad;

  useEffect(() => {
    const lienzo = lienzoRef.current;
    if (!lienzo) return undefined;
    const ctx = lienzo.getContext("2d");
    const muestras = crearMuestras(TONOS[tono] || TONOS.claro);
    const padre = dentro ? lienzo.parentElement : null;

    let ancho = 0;
    let alto = 0;
    let dpr = 1;
    let copos = [];
    let cuadro = 0;
    let antes = 0;
    let viento = 0;
    let rafagaHasta = 0;
    let rafagaLado = 1;
    const puntero = { x: -9999, y: -9999 };

    function medir() {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      ancho = dentro ? padre.clientWidth : window.innerWidth;
      alto = dentro ? padre.clientHeight : window.innerHeight;
      lienzo.width = Math.max(1, Math.round(ancho * dpr));
      lienzo.height = Math.max(1, Math.round(alto * dpr));
    }

    function meta() {
      const d = DENSIDAD[intensidadRef.current] || DENSIDAD.suave;
      return Math.min(d.tope, Math.round((ancho * alto) / d.area));
    }

    function paso(ahora) {
      cuadro = requestAnimationFrame(paso);
      const dt = Math.min(0.05, (ahora - antes) / 1000 || 0.016);
      antes = ahora;

      const enRafaga = ahora < rafagaHasta;
      viento += ((enRafaga ? 95 * rafagaLado : 7) - viento) * Math.min(1, dt * 1.6);

      // Ajusta la cantidad a la intensidad elegida (y a la ráfaga).
      const fijos = copos.reduce((n, c) => n + (c.pasajero ? 0 : 1), 0);
      const quiero = meta();
      if (fijos < quiero) for (let i = fijos; i < quiero; i++) copos.push(crearCopo(ancho, alto, antes > 0 && fijos > 0, false));
      else if (fijos > quiero) {
        let sobran = fijos - quiero;
        copos = copos.filter((c) => c.pasajero || sobran-- <= 0);
      }
      if (enRafaga && copos.length < 320) {
        for (let i = 0; i < 3; i++) copos.push(crearCopo(ancho, alto, true, true));
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, ancho, alto);

      const freno = Math.pow(0.03, dt);
      for (let i = copos.length - 1; i >= 0; i--) {
        const c = copos[i];
        c.fase += c.ritmo * dt;
        c.giro += c.vgiro * dt;

        // El puntero aparta los copos cercanos.
        const dx = c.x - puntero.x;
        const dy = c.y - puntero.y;
        const d2 = dx * dx + dy * dy;
        if (d2 < 12100 && d2 > 1) {
          const d = Math.sqrt(d2);
          const empuje = (1 - d / 110) * 520 * dt;
          c.ex += (dx / d) * empuje;
          c.ey += (dy / d) * empuje;
        }
        c.ex *= freno;
        c.ey *= freno;

        c.x += (viento * (0.35 + c.cerca * 0.9) + Math.sin(c.fase) * c.vaiven + c.ex) * dt;
        c.y += (c.cae * (enRafaga ? 1.5 : 1) + c.ey) * dt;

        if (c.y > alto + 24) {
          if (c.pasajero) { copos.splice(i, 1); continue; }
          c.y = -20 - Math.random() * 40;
          c.x = Math.random() * ancho;
        }
        if (c.x > ancho + 24) c.x = -20;
        else if (c.x < -24) c.x = ancho + 20;

        // Los cristales grandes son de la nevazón: en «suave» todo copo es un
        // punto chico y tenue, para no tapar textos ni tablas.
        const nevazon = intensidadRef.current === "nevazon";
        ctx.globalAlpha = nevazon ? c.alfa : c.alfa * 0.72;
        if (c.cristal && nevazon) {
          const cos = Math.cos(c.giro) * dpr;
          const sin = Math.sin(c.giro) * dpr;
          ctx.setTransform(cos, sin, -sin, cos, c.x * dpr, c.y * dpr);
          const lado = c.tam * 2 * ((RADIO_BASE + 3) / RADIO_BASE);
          ctx.drawImage(muestras.cristales[c.variante], -lado / 2, -lado / 2, lado, lado);
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        } else {
          const r = c.cristal ? 2.4 + c.cerca * 2.6 : c.tam;
          ctx.drawImage(muestras.punto, c.x - r, c.y - r, r * 2, r * 2);
        }
      }
      ctx.globalAlpha = 1;
    }

    function arrancar() {
      if (cuadro) return;
      antes = performance.now();
      cuadro = requestAnimationFrame(paso);
    }
    function detener() {
      cancelAnimationFrame(cuadro);
      cuadro = 0;
    }

    const alMover = (e) => {
      if (dentro) {
        const r = lienzo.getBoundingClientRect();
        puntero.x = e.clientX - r.left;
        puntero.y = e.clientY - r.top;
      } else {
        puntero.x = e.clientX;
        puntero.y = e.clientY;
      }
    };
    const alSalir = () => { puntero.x = -9999; puntero.y = -9999; };
    const alVisibilidad = () => (document.hidden ? detener() : arrancar());
    const alRafaga = () => {
      rafagaHasta = performance.now() + 5200;
      rafagaLado = Math.random() < 0.5 ? -1 : 1;
    };

    medir();
    arrancar();
    window.addEventListener("pointermove", alMover, { passive: true });
    document.addEventListener("pointerleave", alSalir);
    document.addEventListener("visibilitychange", alVisibilidad);
    window.addEventListener(EVENTO_RAFAGA, alRafaga);
    let observador = null;
    if (dentro && typeof ResizeObserver !== "undefined") {
      observador = new ResizeObserver(medir);
      observador.observe(padre);
    } else {
      window.addEventListener("resize", medir);
    }

    return () => {
      detener();
      window.removeEventListener("pointermove", alMover);
      document.removeEventListener("pointerleave", alSalir);
      document.removeEventListener("visibilitychange", alVisibilidad);
      window.removeEventListener(EVENTO_RAFAGA, alRafaga);
      window.removeEventListener("resize", medir);
      if (observador) observador.disconnect();
    };
  }, [tono, dentro]);

  return (
    <canvas
      ref={lienzoRef}
      className={`nvd-nieve ${dentro ? "nvd-nieve-dentro" : ""}`}
      aria-hidden="true"
      data-html2canvas-ignore="true"
    />
  );
}
