/* ── Imágenes del mailing en la vista previa (2026-12-29) ────────────────────
   Las plantillas piden sus imágenes (public/mailing/) a la página publicada,
   porque el correo se abre fuera de la plataforma. Si una imagen es nueva y
   todavía no se publica, la vista previa mostraba cuadros rotos: aquí se piden
   al mismo sitio donde está abierta la plataforma. El correo real no cambia. */
const RE_PROPIAS = /(\ssrc=")https?:\/\/[^/"\s]+(\/mailing\/[\w-]+\.(?:png|jpg)")/g;

export const conImagenesDelSitio = (html, origen = window.location.origin) =>
  String(html || "").replace(RE_PROPIAS, (_, antes, ruta) => `${antes}${origen}${ruta}`);
