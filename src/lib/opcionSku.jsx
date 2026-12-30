import SkuMarcaCalce from "../components/SkuMarcaCalce";

/* (2026-12-30) Opción del selector de SKU de una cotización (`formatOptionLabel`
   de react-select): el SKU y, si apareció por su SKU Marca, ese código debajo. */
export function etiquetaOpcionSku(opcion, { context, inputValue } = {}) {
  if (context !== "menu" || !inputValue || !opcion.sku_marca) return opcion.label;
  return <>{opcion.label}<SkuMarcaCalce producto={opcion} texto={inputValue} /></>;
}
