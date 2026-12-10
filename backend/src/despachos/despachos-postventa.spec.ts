import { estadoDespachoAdicional } from './despachos-postventa.service';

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
});
