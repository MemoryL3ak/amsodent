import { MINIMO_TEXTO_PRODUCTO, largoTexto } from "../utils/minimoTextoProducto";

/* Contador bajo cada texto del producto (2026-12-03): cuántos caracteres lleva
   y el mínimo de 30. En la edición (`enEdicion`), un texto que no se ha tocado
   no se exige: se muestra en gris aunque sea corto. */
export default function ContadorMinimoTexto({ valor, original, enEdicion = false }) {
  const largo = largoTexto(valor);
  const cumple = largo >= MINIMO_TEXTO_PRODUCTO;
  const sinTocar = enEdicion && String(valor ?? "").replace(/\s+/g, " ").trim() === String(original ?? "").replace(/\s+/g, " ").trim();
  const exigido = enEdicion ? !sinTocar && largo > 0 : true;
  const color = cumple ? "#15803d" : exigido && largo > 0 ? "#b91c1c" : "var(--text-muted, #64748b)";
  return (
    <div className="contador-minimo-texto" aria-live="polite" style={{ fontSize: 11, marginTop: 3, color, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>
      {cumple
        ? `${largo} caracteres`
        : exigido
          ? `${largo} de ${MINIMO_TEXTO_PRODUCTO} caracteres como mínimo${largo > 0 ? ` · faltan ${MINIMO_TEXTO_PRODUCTO - largo}` : ""}`
          : `${largo} caracteres · al modificarlo, mínimo ${MINIMO_TEXTO_PRODUCTO}`}
    </div>
  );
}
