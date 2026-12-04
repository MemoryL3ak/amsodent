import { documentoDelIntento, ESPERA_INCIERTA_MS, planIncierta } from './emision-incierta';

describe('emisión incierta: qué se hace antes de reintentar', () => {
  const ahora = Date.parse('2026-12-02T21:30:00Z');
  const emision = 1796083200; // 2026-12-01
  const hace = (ms: number) => new Date(ahora - ms).toISOString();

  it('guía con más de 3 minutos: se busca en Bsale alrededor de su fecha de emisión', () => {
    const plan = planIncierta({ tipo: 'guia', solicitud: { emissionDate: emision }, updated_at: hace(20 * 60 * 1000) }, ahora);
    expect(plan).toEqual({ accion: 'buscar', desde: emision - 86400, hasta: emision + 2 * 86400 });
  });

  it('intento recién hecho: se espera (Bsale puede seguir procesando)', () => {
    const plan = planIncierta({ tipo: 'guia', solicitud: { emissionDate: emision }, updated_at: hace(60 * 1000) }, ahora);
    expect(plan).toEqual({ accion: 'esperar', segundos: (ESPERA_INCIERTA_MS - 60 * 1000) / 1000 });
  });

  it('factura y boleta también se comprueban', () => {
    for (const tipo of ['factura', 'boleta']) {
      expect(planIncierta({ tipo, solicitud: { emissionDate: emision }, updated_at: hace(10 * 60 * 1000) }, ahora).accion).toBe('buscar');
    }
  });

  it('nota de crédito (Bsale no devuelve su salesId) y tipos sin comprobar: a mano', () => {
    for (const tipo of ['nota_credito', 'nota_debito', 'nota_venta', 'guia_traslado', '', undefined]) {
      expect(planIncierta({ tipo, solicitud: { emissionDate: emision }, updated_at: hace(10 * 60 * 1000) }, ahora)).toEqual({ accion: 'manual' });
    }
  });

  it('sin fecha de emisión guardada o sin hora del intento: a mano', () => {
    expect(planIncierta({ tipo: 'guia', solicitud: {}, updated_at: hace(10 * 60 * 1000) }, ahora)).toEqual({ accion: 'manual' });
    expect(planIncierta({ tipo: 'guia', solicitud: null, updated_at: hace(10 * 60 * 1000) }, ahora)).toEqual({ accion: 'manual' });
    expect(planIncierta({ tipo: 'guia', solicitud: { emissionDate: emision }, updated_at: null }, ahora).accion).not.toBe('buscar');
    expect(planIncierta({ tipo: 'guia', solicitud: { emissionDate: emision }, updated_at: 'no es fecha' }, ahora)).toEqual({ accion: 'manual' });
  });
});

describe('emisión incierta: reconocer el documento por su salesId', () => {
  const docs = [
    { id: 1468, number: 1062, salesId: 'AMS-G-6267-3155-0', state: 0 },
    { id: 1471, number: 1063, salesId: 'AMS-G-7195-3265-0', state: 0 },
    { id: 1500, number: 210, salesId: '', state: 0 },
    { id: 1501, number: 5, salesId: null, state: 0 },
  ];

  it('no está: el intento no se emitió', () => {
    expect(documentoDelIntento(docs, 'AMS-G-6793-3159-0')).toBeNull();
  });

  it('está: devuelve el documento', () => {
    expect(documentoDelIntento(docs, 'AMS-G-7195-3265-0')?.number).toBe(1063);
  });

  it('un salesId vacío nunca calza con los documentos sin salesId', () => {
    expect(documentoDelIntento(docs, '')).toBeNull();
    expect(documentoDelIntento(docs, null as any)).toBeNull();
  });

  it('prefiere el vigente al anulado', () => {
    const dos = [{ id: 1, number: 10, salesId: 'X-0', state: 1 }, { id: 2, number: 11, salesId: 'X-0', state: 0 }];
    expect(documentoDelIntento(dos, 'X-0')?.number).toBe(11);
    expect(documentoDelIntento([dos[0]], 'X-0')?.number).toBe(10);
  });

  it('lista vacía o nula', () => {
    expect(documentoDelIntento([], 'X-0')).toBeNull();
    expect(documentoDelIntento(null as any, 'X-0')).toBeNull();
  });
});
