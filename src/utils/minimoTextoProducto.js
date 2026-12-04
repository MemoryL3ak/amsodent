/* ── Mínimo de 30 caracteres en los textos del producto (2026-12-03) ─────────
   Pedido de Ariel: «Cada campo de la sección productos debe tener un mínimo
   de 30 caracteres», y precisó: «en la edición/creación de productos, con
   excepción del SKU, ID y nombre del producto».

   Se aplica a los textos descriptivos del producto, que son los 8 de la ficha
   técnica (los mismos de utils/fichaTecnicaCompleta.js): no se aceptan
   respuestas de relleno como «N/A» o «sí». No se aplica a los datos cortos
   por naturaleza (marca, SKU de la marca, formato, código de barras,
   categoría, enlace) ni a los números (peso, medidas, costo, precios).

   · Al CREAR: los 8 textos deben tener al menos 30 caracteres.
   · Al EDITAR: se exige solo en los textos que se modificaron en esa edición
     (los productos antiguos con textos cortos se pueden seguir guardando, por
     ejemplo para corregir otro dato); dejar un texto vacío sigue permitido,
     como antes. */

export const MINIMO_TEXTO_PRODUCTO = 30;

export const CAMPOS_TEXTO_MINIMO = [
  { clave: "presentacion", nombre: "Presentación" },
  { clave: "descripcion", nombre: "Descripción" },
  { clave: "composicion", nombre: "Composición" },
  { clave: "uso_indicaciones", nombre: "Uso/Indicaciones" },
  { clave: "beneficios", nombre: "Beneficios" },
  { clave: "modo_uso", nombre: "Modo de uso" },
  { clave: "almacenamiento", nombre: "Almacenamiento" },
  { clave: "datos_clave", nombre: "Datos Clave" },
];

const limpio = (v) => String(v ?? "").replace(/\s+/g, " ").trim();
/** Largo que cuenta: sin espacios a los lados y con los espacios repetidos como uno. */
export const largoTexto = (v) => limpio(v).length;

/**
 * Textos que no llegan al mínimo. Con `originales` (edición) solo cuentan los
 * que cambiaron respecto de lo guardado y no quedaron vacíos.
 */
export function textosCortos(valores, originales = null) {
  return CAMPOS_TEXTO_MINIMO.flatMap((c) => {
    const largo = largoTexto(valores?.[c.clave]);
    if (largo >= MINIMO_TEXTO_PRODUCTO) return [];
    if (originales) {
      if (largo === 0) return [];
      if (limpio(valores?.[c.clave]) === limpio(originales?.[c.clave])) return [];
    }
    return [{ ...c, largo }];
  });
}

/** Mensaje para el aviso al guardar, o "" si todo cumple. */
export function mensajeTextosCortos(cortos) {
  if (!cortos?.length) return "";
  const lista = cortos.map((c) => `${c.nombre} (${c.largo})`).join(", ");
  return `${cortos.length === 1 ? "Este campo necesita" : "Estos campos necesitan"} al menos ${MINIMO_TEXTO_PRODUCTO} caracteres: ${lista}.`;
}
