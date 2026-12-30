import { skuMarcaSiCalza } from "../lib/skuProducto";

/* (2026-12-30) «SKU Marca XA009» junto al resultado de una búsqueda, solo cuando
   el producto aparece por su SKU Marca y no por su SKU: sin esto se veía un SKU
   que no se parece en nada a lo escrito. `enLinea` va a continuación del SKU;
   si no, en una línea propia bajo él. */
export default function SkuMarcaCalce({ producto, texto, enLinea = false }) {
  const marca = skuMarcaSiCalza(producto, texto);
  if (!marca) return null;
  const estilo = { fontSize: 11, fontWeight: 500, color: "var(--text-muted)", fontFamily: "inherit" };
  return enLinea
    ? <span className="sku-marca-calce" style={estilo}> · SKU Marca {marca}</span>
    : <span className="sku-marca-calce" title={`SKU Marca ${marca}`} style={{ ...estilo, display: "block", whiteSpace: "normal", overflowWrap: "anywhere", lineHeight: 1.25 }}>SKU Marca {marca}</span>;
}
