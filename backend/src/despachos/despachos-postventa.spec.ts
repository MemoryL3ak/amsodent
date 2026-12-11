import { empresaDespachoPv, esDespachoInterno, estadoDespachoAdicional, seguimientoPv } from './despachos-postventa.service';

describe('despacho Post Venta pedido desde Postventa (2026-12-10)', () => {
  it('sin chofer espera en «Por despachar»', () => {
    expect(estadoDespachoAdicional({ viaje_id: null })).toBe('Por despachar');
  });

  it('quitado del listado sin chofer', () => {
    expect(estadoDespachoAdicional({ viaje_id: null, descartado_at: '2026-12-10T10:00:00Z' })).toBe('Quitado del listado');
  });

  it('con chofer muestra el estado del viaje', () => {
    expect(estadoDespachoAdicional({ viaje_id: 'v1' }, { estado: 'En ruta' })).toBe('En ruta');
    expect(estadoDespachoAdicional({ viaje_id: 'v1' }, null)).toBe('Asignado');
  });

  describe('tipo de despacho y N° de seguimiento', () => {
    it('sin tipo es interno; el tipo se normaliza a la lista', () => {
      expect(empresaDespachoPv('')).toBe('Despacho interno');
      expect(empresaDespachoPv(undefined)).toBe('Despacho interno');
      expect(empresaDespachoPv('starken')).toBe('Starken');
      expect(empresaDespachoPv(' Blue Express ')).toBe('Blue Express');
      expect(() => empresaDespachoPv('Correos de Chile')).toThrow(/no válido/);
    });

    it('NULL guardado (pedidos anteriores) cuenta como interno', () => {
      expect(esDespachoInterno(null)).toBe(true);
      expect(esDespachoInterno('Despacho interno')).toBe(true);
      expect(esDespachoInterno('Starken')).toBe(false);
    });

    it('el interno y la entrega inmediata no llevan N° de seguimiento', () => {
      expect(seguimientoPv('Despacho interno', '123')).toBeNull();
      expect(seguimientoPv('Entrega inmediata', '123')).toBeNull();
      expect(seguimientoPv('Starken', '  987654 ')).toBe('987654');
      expect(seguimientoPv('Starken', '')).toBeNull();
    });

    it('un externo no espera chofer: enviado con N° o falta el N°', () => {
      expect(estadoDespachoAdicional({ viaje_id: null, empresa_despacho: 'Starken', n_seguimiento: '987654' })).toBe('Enviado');
      expect(estadoDespachoAdicional({ viaje_id: null, empresa_despacho: 'Blue Express', n_seguimiento: null })).toBe('Falta N° de seguimiento');
      expect(estadoDespachoAdicional({ viaje_id: null, empresa_despacho: 'Entrega inmediata' })).toBe('Entrega inmediata');
      expect(estadoDespachoAdicional({ viaje_id: null, empresa_despacho: 'Despacho interno' })).toBe('Por despachar');
    });
  });
});
