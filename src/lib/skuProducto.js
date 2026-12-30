/* ── Buscar productos por SKU y por SKU Marca (2026-12-30) ───────────────────
   Pedido de Ariel: «cuando se buscan productos a través del campo SKU, este
   campo debe integrar el campo SKU, como también el campo SKU Marca».

   El SKU es el código nuestro; el SKU Marca, el del fabricante. Todos los
   buscadores de productos usan estas funciones, para que calcen igual. Dos
   cuidados con los datos del catálogo:
     · hay SKU Marca que no son un código («-», «N/D», «N/A», «PENDIENTE»…): se
       tratan como vacíos;
     · hay códigos de fabricante repetidos en varios productos: con la pistola o
       Enter solo se toma el producto si es uno; si son varios, elige la persona.
   La misma regla vive en el servidor: backend/src/productos/sku-marca.ts. */

const SIN_CODIGO = new Set(["NA", "ND", "NOAPLICA", "PENDIENTE", "SINSKU", "SINCODIGO"]);
const soloLetrasYNumeros = (v) => String(v ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const sinEspacios = (v) => String(v ?? "").replace(/\s+/g, "").toUpperCase();

/* El SKU Marca del producto, o "" si lo guardado no es un código. */
export function skuMarcaDe(p) {
  const clave = soloLetrasYNumeros(p?.sku_marca);
  return !clave || SIN_CODIGO.has(clave) ? "" : String(p.sku_marca).trim();
}

/* ¿Lo escrito está dentro del SKU Marca? Sin distinguir mayúsculas, espacios,
   puntos ni guiones («651006» encuentra «6510.060HPR»). */
export function calzaSkuMarca(p, texto) {
  const t = soloLetrasYNumeros(texto);
  return !!t && soloLetrasYNumeros(skuMarcaDe(p)).includes(t);
}

/* El SKU Marca cuando fue ese código, y no el SKU, lo que calzó con lo escrito;
   si no, "". Sirve para mostrar en el resultado por qué aparece ese producto. */
export function skuMarcaSiCalza(p, texto) {
  const escrito = String(texto ?? "").trim();
  if (!escrito) return "";
  const marca = soloLetrasYNumeros(skuMarcaDe(p));
  if (!marca) return "";
  const sku = soloLetrasYNumeros(p?.sku);
  // Lo escrito completo o, si son varias palabras, la que parece un código.
  const partes = [escrito, ...escrito.split(/\s+/).filter((x) => /\d/.test(x) && x.length >= 3)].map(soloLetrasYNumeros).filter(Boolean);
  return partes.some((t) => marca.includes(t) && !sku.includes(t)) ? skuMarcaDe(p) : "";
}

/* Producto de un código leído con la pistola o confirmado con Enter: primero el
   código de barras, después el SKU y al final el SKU Marca. `repetidos` = cuántos
   productos comparten ese SKU Marca cuando son varios (y entonces no se elige). */
export function productoPorCodigo(lista, codigo) {
  const c = sinEspacios(codigo);
  const productos = Array.isArray(lista) ? lista : [];
  if (!c) return { producto: null, repetidos: 0 };
  const directo =
    productos.find((p) => sinEspacios(p.codigo_barra) === c) ||
    productos.find((p) => sinEspacios(p.sku) === c);
  if (directo) return { producto: directo, repetidos: 0 };
  const porMarca = productos.filter((p) => String(p.estado || "") !== "Inactivo" && sinEspacios(skuMarcaDe(p)) === c);
  return porMarca.length === 1 ? { producto: porMarca[0], repetidos: 0 } : { producto: null, repetidos: porMarca.length };
}

export const avisoSkuMarcaRepetido = (codigo, n) => `${n} productos tienen el SKU Marca «${codigo}». Escríbelo en el buscador y elige cuál es.`;
