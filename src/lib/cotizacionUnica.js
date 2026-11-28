/* (2026-11-28) Cotizaciones ÚNICAS para el Panel de Ejecutivos.
   Pedido de Ariel: «en panel ejecutivos, columna ingresadas debemos considerar
   solamente las cotizaciones únicas, no las que se duplican».

   Un mismo proceso de compra se ingresa más de una vez cuando se arma una
   alternativa: la plataforma no deja repetir el ID, así que la copia queda con
   el mismo ID y un sufijo («3561-585-COT26-1», «…-3», «… 1») o como cotización
   hija (madre_id). En noviembre de 2026 eran 157 de 760.

   Regla: las cotizaciones se agrupan por proceso y cuenta SOLO la primera que
   se ingresó (menor id) entre las que cuentan; las demás son duplicadas. */

/* Clave del proceso: el ID de la cotización madre si es hija; si el ID tiene
   forma de Mercado Público («1234-56-COT26»), esa parte sin el sufijo; si no
   (correlativo de cliente particular, texto libre), el ID completo. */
export function claveProceso(cot, porId) {
  const madre = cot?.madre_id != null && porId ? porId.get(Number(cot.madre_id)) : null;
  const ref = madre || cot;
  const id = String(ref?.id_licitacion ?? "").trim().toUpperCase();
  const mp = id.match(/^(\d+-\d+-[A-Z]+\d+)/);
  if (mp) return mp[1];
  return id || `id:${ref?.id}`;
}

/* Ids de las cotizaciones duplicadas: las que cuentan (`cuenta(cot)`) y tienen
   otra del mismo proceso, también contable, ingresada antes. Se le pasa la
   lista COMPLETA (no solo el período): una alternativa de este mes cuya
   original es del mes pasado sigue siendo una duplicada. */
export function idsDuplicadas(cotizaciones, cuenta = () => true) {
  const lista = Array.isArray(cotizaciones) ? cotizaciones : [];
  const porId = new Map(lista.map((c) => [Number(c.id), c]));
  const primera = new Map(); // clave → menor id que cuenta
  const claves = new Map(); // id → clave
  for (const c of lista) {
    if (!cuenta(c)) continue;
    const id = Number(c.id);
    const clave = claveProceso(c, porId);
    claves.set(id, clave);
    const previa = primera.get(clave);
    if (previa == null || id < previa) primera.set(clave, id);
  }
  const duplicadas = new Set();
  for (const [id, clave] of claves) if (primera.get(clave) !== id) duplicadas.add(id);
  return duplicadas;
}
