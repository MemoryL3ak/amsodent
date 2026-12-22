/* Lectura y revisión de la planilla de «Carga Masiva de Productos».

   (2026-12-02) Sale de Productos.jsx a raíz de la carga de la marca Adicarex,
   que quedó mal dos veces sin que la pantalla avisara:
   1) Una planilla con las columnas en otro orden que la plantilla: el costo
      quedó vacío, la Lista 1 con el costo, la Lista 2 con la Lista 1 y el
      estado con un precio («2643»).
   2) Otra con los títulos «PRODUCTO», «Lista 1», «Lista 2» y «Pesos»: esas
      columnas se ignoraron en silencio y los precios siguieron corridos.

   Ahora: se reconocen esos títulos, se informa qué columnas NO se cargan, y
   un estado que no existe (la señal de columnas corridas) impide importar. */

import { costoDeLista } from "./listas";

export const COLUMNAS_PLANTILLA = ["sku", "sku_marca", "nombre", "categoria", "marca", "formato", "costo", "costo2", "lista1", "lista2", "estado", "peso", "alto", "largo", "ancho"];

// Estados que puede tener un producto (los mismos del filtro del catálogo).
export const ESTADOS_PRODUCTO = ["Activo", "Inactivo", "Transitorio", "Temporal", "Pendiente Aprobación"];

// Otros títulos con que suele venir cada columna (ya normalizados: minúsculas,
// sin tildes, sin lo que va entre paréntesis y con un solo espacio).
const ALIAS_COLUMNAS = {
  "sku marca": "sku_marca", "sku de marca": "sku_marca", "sku de la marca": "sku_marca", "codigo marca": "sku_marca",
  producto: "nombre", "nombre producto": "nombre", "nombre del producto": "nombre", descripcion: "nombre",
  "lista 1": "lista1", "lista 2": "lista2", "precio lista 1": "lista1", "precio lista 2": "lista2", "lista_1": "lista1", "lista_2": "lista2",
  costos: "costo", "costo neto": "costo", "costo unitario": "costo", "costo 1": "costo", costo1: "costo", "costo_1": "costo",
  // (2026-12-22) Costo 2: el de las listas de precios 2 y 3.
  "costo 2": "costo2", "costo_2": "costo2", "costo neto 2": "costo2", "costo 2 neto": "costo2",
  pesos: "peso", "peso kg": "peso",
  categorias: "categoria", marcas: "marca", formatos: "formato", estados: "estado",
};

const sinTildes = (s) => String(s).normalize("NFD").replace(/[̀-ͯ]/g, "");

export function claveColumna(titulo) {
  const k = sinTildes(titulo).toLowerCase().replace(/\([^)]*\)/g, " ").replace(/\s+/g, " ").trim();
  return ALIAS_COLUMNAS[k] || k;
}

// Numéricos con decimales (peso en kg, dimensiones en cm): "0,5" y "0.5" valen 0.5.
const COLUMNAS_DECIMALES = ["peso", "alto", "largo", "ancho"];
const COLUMNAS_PRECIO = ["costo", "costo2", "lista1", "lista2"];

export function parseDecimal(valor) {
  let s = String(valor).replace(/[^\d.,-]/g, "");
  if (s === "") return null;
  // Con punto Y coma → punto = miles, coma = decimal ("1.234,5" → 1234.5).
  if (s.includes(".") && s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  else s = s.replace(",", ".");
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

const estadoCanonico = (valor) => {
  const k = sinTildes(valor).toLowerCase().replace(/\s+/g, " ").trim();
  return ESTADOS_PRODUCTO.find((e) => sinTildes(e).toLowerCase() === k) || null;
};

/* `raw`: filas de XLSX.utils.sheet_to_json(hoja, { defval: "", raw: false }).
   Devuelve las filas listas para /productos/bulk-upsert y lo que hay que
   mostrarle a quien carga antes de importar. */
export function leerPlanillaProductos(raw) {
  const lista = Array.isArray(raw) ? raw : [];
  // Títulos del archivo, en su orden. Los «__EMPTY» son columnas sin título.
  const titulos = [];
  for (const fila of lista) for (const t of Object.keys(fila || {})) if (!titulos.includes(t)) titulos.push(t);
  const conDatos = (t) => lista.some((f) => String(f?.[t] ?? "").trim() !== "");
  const reconocidas = [];
  const ignoradas = [];
  for (const t of titulos) {
    const clave = claveColumna(t);
    if (COLUMNAS_PLANTILLA.includes(clave)) reconocidas.push({ titulo: String(t).trim(), clave });
    else if (!/^__EMPTY/.test(t) && conDatos(t)) ignoradas.push(String(t).trim());
  }

  const estadosInvalidos = [];
  // (2026-12-10) Celdas de precio o medida que no se entienden como número: la
  // carga las salta en silencio; la simulación las muestra.
  const valoresIgnorados = [];
  // SheetJS deja en cada fila su posición real en la hoja (`__rowNum__`, desde 0).
  const filaDe = (row, i) => (Number.isInteger(row?.__rowNum__) ? row.__rowNum__ + 1 : i + 2);
  const skuDe = (row) => String(row?.[titulos.find((t) => claveColumna(t) === "sku")] ?? "").trim();
  const leidas = lista.map((row, i) => {
    const out = {};
    for (const [k, v] of Object.entries(row || {})) {
      const key = claveColumna(k);
      if (!COLUMNAS_PLANTILLA.includes(key)) continue;
      if (out[key] !== undefined) continue; // dos títulos para la misma columna: vale el primero con dato
      let val = typeof v === "string" ? v.trim() : v;
      if (val === "" || val == null) continue;
      // Precios: quitar símbolos ($, espacios, NBSP, letras) y luego puntos de
      // miles y comas decimales. Así "$23.482" → 23482.
      if (COLUMNAS_PRECIO.includes(key)) {
        const limpioNum = String(val).replace(/[^\d.,-]/g, "");
        if (limpioNum === "") { valoresIgnorados.push({ sku: skuDe(row), columna: key, valor: String(val), fila: filaDe(row, i) }); continue; }
        const n = Number(limpioNum.replace(/\./g, "").replace(",", "."));
        if (!Number.isFinite(n)) { valoresIgnorados.push({ sku: skuDe(row), columna: key, valor: String(val), fila: filaDe(row, i) }); continue; }
        val = Math.round(n);
      }
      if (COLUMNAS_DECIMALES.includes(key)) {
        const n = parseDecimal(val);
        if (n == null || n < 0) { valoresIgnorados.push({ sku: skuDe(row), columna: key, valor: String(val), fila: filaDe(row, i) }); continue; }
        val = n;
      }
      if (key === "estado") {
        const canon = estadoCanonico(val);
        if (!canon) { estadosInvalidos.push({ sku: skuDe(row), valor: String(val) }); continue; }
        val = canon;
      }
      out[key] = val;
    }
    return { out, fila: filaDe(row, i) };
  }).filter((x) => x.out.sku);
  const filas = leidas.map((x) => x.out);
  // (2026-12-10) N° de fila en la planilla (la 1 son los títulos), en el mismo orden que `filas`.
  const numerosFila = leidas.map((x) => x.fila);

  // SKU repetidos dentro del archivo: la base no los permite y uno solo hace
  // fallar el lote completo.
  const conteo = new Map();
  for (const r of filas) {
    const key = String(r.sku).trim().toUpperCase();
    if (!conteo.has(key)) conteo.set(key, { sku: String(r.sku).trim(), nombres: [] });
    conteo.get(key).nombres.push(r.nombre || "(sin nombre)");
  }
  const duplicados = [...conteo.values()].filter((x) => x.nombres.length > 1);

  // Lista de precios menor o igual al costo: casi siempre es una columna corrida.
  // Cada lista contra su costo: la 1 con el Costo 1, la 2 con el Costo 2 (o el 1 si la planilla no trae el 2).
  const bajo = (r, lista) => r[lista] != null && costoDeLista(r, lista) > 0 && r[lista] <= costoDeLista(r, lista);
  const bajoCosto = filas
    .filter((r) => bajo(r, "lista1") || bajo(r, "lista2"))
    .map((r) => ({ sku: r.sku, costo: r.costo ?? null, costo2: r.costo2 ?? null, lista1: r.lista1 ?? null, lista2: r.lista2 ?? null }));

  const claves = new Set(reconocidas.map((c) => c.clave));
  return {
    filas,
    numerosFila,
    valoresIgnorados: valoresIgnorados.filter((v) => v.sku),
    reconocidas,
    ignoradas,
    faltantes: COLUMNAS_PLANTILLA.filter((c) => !claves.has(c)),
    duplicados,
    estadosInvalidos: estadosInvalidos.filter((e) => e.sku),
    bajoCosto,
  };
}
