import { bajarPdfBsale, esPdfValido, repararPdfBsaleVacio } from './pdf-bsale';

const PDF = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(2000, 0x20)]);
const respuesta = (cuerpo: Buffer, ok = true) =>
  ({ ok, arrayBuffer: async () => cuerpo.buffer.slice(cuerpo.byteOffset, cuerpo.byteOffset + cuerpo.length) }) as any;
const sinEspera = async () => {};

describe('esPdfValido', () => {
  it('rechaza vacío, HTML y PDF truncado', () => {
    expect(esPdfValido(Buffer.alloc(0))).toBe(false);
    expect(esPdfValido(Buffer.from('<html>' + ' '.repeat(1000)))).toBe(false);
    expect(esPdfValido(Buffer.from('%PDF-1.4'))).toBe(false);
    expect(esPdfValido(PDF)).toBe(true);
  });
});

describe('bajarPdfBsale', () => {
  it('reintenta mientras Bsale entrega el cuerpo vacío (caso factura 1044)', async () => {
    const fetchFn = jest.fn()
      .mockResolvedValueOnce(respuesta(Buffer.alloc(0)))
      .mockResolvedValueOnce(respuesta(Buffer.alloc(0)))
      .mockResolvedValueOnce(respuesta(PDF));
    const buf = await bajarPdfBsale('https://bsale/x.pdf', { fetchFn, dormir: sinEspera });
    expect(buf?.length).toBe(PDF.length);
    expect(fetchFn).toHaveBeenCalledTimes(3);
  });

  it('devuelve null si nunca llega un PDF válido', async () => {
    const fetchFn = jest.fn().mockResolvedValue(respuesta(Buffer.alloc(0)));
    expect(await bajarPdfBsale('https://bsale/x.pdf', { fetchFn, esperas: [1, 1], dormir: sinEspera })).toBeNull();
    expect(fetchFn).toHaveBeenCalledTimes(3);
  });

  it('sin URL no llama a nada', async () => {
    const fetchFn = jest.fn();
    expect(await bajarPdfBsale(null, { fetchFn })).toBeNull();
    expect(fetchFn).not.toHaveBeenCalled();
  });
});

describe('repararPdfBsaleVacio', () => {
  function dbCon(doc: any) {
    const consulta: any = {};
    for (const m of ['select', 'eq', 'is', 'not', 'limit']) consulta[m] = () => consulta;
    consulta.maybeSingle = async () => ({ data: doc });
    const update = jest.fn(() => ({ eq: async () => ({}) }));
    const upload = jest.fn(async () => ({ error: null }));
    return { db: { from: () => ({ ...consulta, update }), storage: { from: () => ({ upload }) } }, update, upload };
  }

  it('si el archivo no es de Bsale o ya tiene tamaño, no hace nada', async () => {
    const { db, upload } = dbCon(null);
    expect(await repararPdfBsaleVacio(db, 'factura', '1/a.pdf')).toEqual({ estado: 'ok' });
    expect(upload).not.toHaveBeenCalled();
  });

  it('si Bsale sigue sin PDF, devuelve su enlace para abrirlo directo', async () => {
    const original = global.fetch;
    global.fetch = jest.fn().mockResolvedValue(respuesta(Buffer.alloc(0))) as any;
    try {
      const { db, upload } = dbCon({ id: 3219, numero: '1044', tipo: 'factura', bsale_url: 'https://bsale/1044.pdf' });
      jest.useFakeTimers();
      const p = repararPdfBsaleVacio(db, 'factura', '6750/x.pdf');
      await jest.runAllTimersAsync();
      expect(await p).toEqual({ estado: 'bsale', url: 'https://bsale/1044.pdf' });
      expect(upload).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
      global.fetch = original;
    }
  });

  it('si Bsale ya tiene el PDF, reemplaza el vacío y anota el tamaño', async () => {
    const original = global.fetch;
    global.fetch = jest.fn().mockResolvedValue(respuesta(PDF)) as any;
    try {
      const { db, upload, update } = dbCon({ id: 3219, numero: '1044', tipo: 'factura', bsale_url: 'https://bsale/1044.pdf' });
      expect(await repararPdfBsaleVacio(db, 'factura', '6750/x.pdf')).toEqual({ estado: 'ok' });
      expect(upload).toHaveBeenCalledWith('6750/x.pdf', expect.any(Buffer), { contentType: 'application/pdf', upsert: true });
      expect(update).toHaveBeenCalledWith({ size_bytes: PDF.length });
    } finally {
      global.fetch = original;
    }
  });
});
