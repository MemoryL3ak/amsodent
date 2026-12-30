/* ── Portada de un video para el mailing (2026-12-29) ────────────────────────
   Pedido de Ariel: que en el correo se vea la imagen del video.

   Los correos no reproducen videos ni dejan poner una cosa encima de otra: el
   símbolo de reproducir tiene que venir dibujado en la imagen. Aquí se arma,
   en el navegador, un JPG de 16:9 con ese símbolo; sirve igual para la portada
   que encontró el servidor y para la foto que sube la persona. */

export const ANCHO_PORTADA = 960;
export const ALTO_PORTADA = 540;
export const PORTADA_SUBIR_MAX_MB = 15;

/* Un `data:` a Blob, sin fetch. */
export function blobDeDataUrl(dataUrl) {
  const [cabeza, cuerpo] = String(dataUrl || "").split(",");
  const binario = atob(cuerpo || "");
  const bytes = new Uint8Array(binario.length);
  for (let i = 0; i < binario.length; i += 1) bytes[i] = binario.charCodeAt(i);
  return new Blob([bytes], { type: /^data:([^;]+)/.exec(cabeza)?.[1] || "image/jpeg" });
}

/* Dónde va la imagen: las apaisadas llenan el cuadro (se recorta el borde);
   las verticales (reels, shorts, historias) van enteras al centro. */
export function encuadre(ancho, alto) {
  const llena = ancho / alto >= 1.2;
  const escala = (llena ? Math.max : Math.min)(ANCHO_PORTADA / ancho, ALTO_PORTADA / alto);
  const w = ancho * escala;
  const h = alto * escala;
  return { llena, x: (ANCHO_PORTADA - w) / 2, y: (ALTO_PORTADA - h) / 2, w, h };
}

function dibujarReproducir(ctx) {
  const x = ANCHO_PORTADA / 2;
  const y = ALTO_PORTADA / 2;
  const radio = 58;
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,.35)";
  ctx.shadowBlur = 22;
  ctx.fillStyle = "rgba(255,255,255,.95)";
  ctx.beginPath();
  ctx.arc(x, y, radio, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.fillStyle = "#1e9295";
  ctx.beginPath();
  // Corrido 5 px a la derecha: así el triángulo se ve centrado en el círculo.
  ctx.moveTo(x - 17, y - 27);
  ctx.lineTo(x + 29, y);
  ctx.lineTo(x - 17, y + 27);
  ctx.closePath();
  ctx.fill();
}

/** El JPG listo para el correo, o null si el archivo no es una imagen que se pueda usar. */
export async function prepararPortada(blob) {
  let img;
  try {
    img = await createImageBitmap(blob);
  } catch {
    return null;
  }
  // Un ícono o un píxel de seguimiento no es la portada de nada.
  if (img.width < 160 || img.height < 90) { img.close?.(); return null; }
  const lienzo = document.createElement("canvas");
  lienzo.width = ANCHO_PORTADA;
  lienzo.height = ALTO_PORTADA;
  const ctx = lienzo.getContext("2d");
  ctx.imageSmoothingQuality = "high";
  ctx.fillStyle = "#0f172a";
  ctx.fillRect(0, 0, ANCHO_PORTADA, ALTO_PORTADA);
  const e = encuadre(img.width, img.height);
  if (!e.llena) {
    // Fondo: la misma imagen, ampliada, borrosa y oscura.
    const escala = Math.max(ANCHO_PORTADA / img.width, ALTO_PORTADA / img.height) * 1.1;
    const w = img.width * escala;
    const h = img.height * escala;
    ctx.save();
    ctx.globalAlpha = 0.45;
    if ("filter" in ctx) ctx.filter = "blur(24px)";
    ctx.drawImage(img, (ANCHO_PORTADA - w) / 2, (ALTO_PORTADA - h) / 2, w, h);
    ctx.restore();
  }
  ctx.drawImage(img, e.x, e.y, e.w, e.h);
  img.close?.();
  dibujarReproducir(ctx);
  return await new Promise((ok) => lienzo.toBlob(ok, "image/jpeg", 0.84));
}
