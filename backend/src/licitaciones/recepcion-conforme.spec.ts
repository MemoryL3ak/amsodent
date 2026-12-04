import { esDespachoInterno, motivoRecepcionNoValida, nombreRecepcionConforme } from './recepcion-conforme';

describe('Recepción conforme de los despachos internos', () => {
  const guia = (extra: Record<string, any> = {}) => ({
    id: 3184,
    licitacion_id: 2657,
    tipo: 'guia_despacho',
    numero: '719',
    empresa_despacho: 'Despacho interno',
    ...extra,
  });
  const recepcion = { licitacion_id: 2657, deriva_de_id: 3184 };

  it('reconoce el despacho interno aunque venga escrito distinto', () => {
    expect(esDespachoInterno('Despacho interno')).toBe(true);
    expect(esDespachoInterno('  DESPACHO INTERNO ')).toBe(true);
    expect(esDespachoInterno('Starken')).toBe(false);
    expect(esDespachoInterno('Entrega inmediata')).toBe(false);
    expect(esDespachoInterno(null)).toBe(false);
  });

  it('la guía de despacho interno de la misma cotización acepta su recepción conforme', () => {
    expect(motivoRecepcionNoValida(recepcion, guia())).toBeNull();
  });

  it('la información de despacho (cliente particular) con despacho interno también', () => {
    expect(motivoRecepcionNoValida(recepcion, guia({ tipo: 'info_despacho', numero: null }))).toBeNull();
  });

  it('una guía enviada por courier no lleva recepción conforme', () => {
    expect(motivoRecepcionNoValida(recepcion, guia({ empresa_despacho: 'Starken' }))).toMatch(/despachos internos/);
    expect(motivoRecepcionNoValida(recepcion, guia({ empresa_despacho: null }))).toMatch(/despachos internos/);
  });

  it('no se cuelga de una guía de otra cotización ni de otro tipo de documento', () => {
    expect(motivoRecepcionNoValida(recepcion, guia({ licitacion_id: 9 }))).toMatch(/otra cotización/);
    expect(motivoRecepcionNoValida(recepcion, guia({ tipo: 'factura' }))).toMatch(/guía de despacho/);
  });

  it('exige la guía y la cotización', () => {
    expect(motivoRecepcionNoValida({ licitacion_id: 2657 }, guia())).toMatch(/Indica la guía/);
    expect(motivoRecepcionNoValida({ deriva_de_id: 3184 }, guia())).toMatch(/Falta la cotización/);
    expect(motivoRecepcionNoValida(recepcion, null)).toMatch(/ya no existe/);
  });

  it('nombra el documento para el historial de acciones', () => {
    expect(nombreRecepcionConforme(guia())).toBe('la recepción conforme de la guía N° 719');
    expect(nombreRecepcionConforme(guia({ numero: '' }))).toBe('la recepción conforme de la guía');
    expect(nombreRecepcionConforme(guia({ tipo: 'info_despacho', numero: null }))).toBe('la recepción conforme del despacho');
    expect(nombreRecepcionConforme(null)).toBe('la recepción conforme de la guía');
  });
});
