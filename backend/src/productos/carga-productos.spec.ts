import { estadoProductoCanonico, motivoFilaNoCargable } from './carga-productos';

/* (2026-12-02) Carga de la marca Adicarex: columnas en otro orden que sus
   títulos (el estado quedó con un precio) y productos nuevos sin nombre. */
describe('carga masiva de productos · revisión de la fila', () => {
  it('reconoce los estados sin importar mayúsculas ni tildes', () => {
    expect(estadoProductoCanonico('activo')).toBe('Activo');
    expect(estadoProductoCanonico(' INACTIVO ')).toBe('Inactivo');
    expect(estadoProductoCanonico('pendiente aprobacion')).toBe('Pendiente Aprobación');
    expect(estadoProductoCanonico('2643')).toBeNull();
    expect(estadoProductoCanonico('Operatoria')).toBeNull();
  });

  it('rechaza la fila cuyo estado es un precio (columnas corridas)', () => {
    const fila = { sku: 'ADX0001', lista1: 805, lista2: 2798, estado: '2643' };
    expect(motivoFilaNoCargable(fila, true)).toContain('no es un estado de producto');
    expect(motivoFilaNoCargable({ ...fila }, false)).toContain('ADX0001');
  });

  it('deja el estado con su forma oficial', () => {
    const fila: any = { sku: 'A1', nombre: 'Uno', estado: 'activo' };
    expect(motivoFilaNoCargable(fila, false)).toBeNull();
    expect(fila.estado).toBe('Activo');
  });

  it('un producto nuevo necesita nombre; uno existente no', () => {
    expect(motivoFilaNoCargable({ sku: 'ADX0108', costo: 3065 }, false)).toContain('no trae nombre');
    expect(motivoFilaNoCargable({ sku: 'ADX0108', nombre: '   ' }, false)).toContain('no trae nombre');
    expect(motivoFilaNoCargable({ sku: 'ADX0001', costo: 805 }, true)).toBeNull();
    expect(motivoFilaNoCargable({ sku: 'ADX0108', nombre: 'Cuñas' }, false)).toBeNull();
  });

  it('sin columna estado no opina del estado', () => {
    expect(motivoFilaNoCargable({ sku: 'A1', lista1: 100 }, true)).toBeNull();
  });
});
