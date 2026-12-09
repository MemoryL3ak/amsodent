/* (2026-12-09) PDF de los documentos de Bsale.

   Bsale a veces responde 200 con «application/pdf» pero el cuerpo VACÍO: el
   PDF todavía no está generado. Se guardaba igual (0 bytes) y el «ojo» de
   Trazabilidad abría un archivo que el navegador no puede mostrar (18 casos
   entre octubre y diciembre, entre ellos la factura 1044). Aquí se valida que
   sea un PDF de verdad y, si un documento quedó con el archivo vacío, se baja
   de nuevo al abrirlo. */

const ESPERAS_MS = [2000, 3000, 4000, 5000];

export function esPdfValido(buf: Buffer | null | undefined): buf is Buffer {
  return !!buf && buf.length > 500 && buf.subarray(0, 5).toString('latin1') === '%PDF-';
}

/** Baja el PDF desde la URL de Bsale. Devuelve null si tras los reintentos no llegó uno válido. */
export async function bajarPdfBsale(
  url: string | null | undefined,
  opciones: { esperas?: number[]; fetchFn?: typeof fetch; dormir?: (ms: number) => Promise<void> } = {},
): Promise<Buffer | null> {
  if (!url) return null;
  const esperas = opciones.esperas ?? ESPERAS_MS;
  const fetchFn = opciones.fetchFn ?? fetch;
  const dormir = opciones.dormir ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  for (let intento = 0; intento <= esperas.length; intento++) {
    try {
      const r = await fetchFn(String(url));
      if (r.ok) {
        const buf = Buffer.from(await r.arrayBuffer());
        if (esPdfValido(buf)) return buf;
      }
    } catch {
      /* se reintenta */
    }
    if (intento < esperas.length) await dormir(esperas[intento]);
  }
  return null;
}

/** Si el archivo (bucket, path) es el PDF de un documento de Bsale que quedó
    vacío, lo baja de nuevo y lo reemplaza. Devuelve:
    - 'ok'        el archivo está (o quedó) bien;
    - 'bsale'     sigue vacío: conviene abrir directo `url` de Bsale. */
export async function repararPdfBsaleVacio(
  db: any,
  bucket: string,
  path: string,
  logger?: { log: (m: string) => void; warn: (m: string) => void },
): Promise<{ estado: 'ok' } | { estado: 'bsale'; url: string }> {
  /* El PDF vacío quedó registrado con size_bytes nulo (0 || null). Los subidos
     a mano siempre traen tamaño, así que esta consulta solo toca los de Bsale. */
  const { data: doc } = await db
    .from('licitacion_documentos')
    .select('id, numero, tipo, bsale_url')
    .eq('bucket', bucket)
    .eq('storage_path', path)
    .is('size_bytes', null)
    .not('bsale_url', 'is', null)
    .limit(1)
    .maybeSingle();
  if (!doc?.bsale_url) return { estado: 'ok' };

  const buf = await bajarPdfBsale(doc.bsale_url, { esperas: [1500] });
  if (!buf) {
    logger?.warn(`PDF de Bsale del documento ${doc.id} (${doc.tipo} ${doc.numero}) sigue vacío; se abre el enlace de Bsale.`);
    return { estado: 'bsale', url: String(doc.bsale_url) };
  }
  // upsert acotado: solo esta ruta, que el servidor ya verificó como el PDF vacío de un documento de Bsale.
  const { error } = await db.storage.from(bucket).upload(path, buf, { contentType: 'application/pdf', upsert: true });
  if (error) {
    logger?.warn(`No se pudo reemplazar el PDF vacío del documento ${doc.id}: ${error.message}`);
    return { estado: 'bsale', url: String(doc.bsale_url) };
  }
  await db.from('licitacion_documentos').update({ size_bytes: buf.length }).eq('id', doc.id);
  logger?.log(`PDF vacío del documento ${doc.id} (${doc.tipo} ${doc.numero}) recuperado desde Bsale (${buf.length} bytes).`);
  return { estado: 'ok' };
}
