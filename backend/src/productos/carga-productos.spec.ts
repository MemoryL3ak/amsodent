import { duplicadosDeCarga, estadoProductoCanonico, limpiarFilaCarga, motivoFilaNoCargable, simularCargaProductos } from './carga-productos';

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

/* (2026-12-10) Punto 17: «Simular» la carga masiva antes de cargarla. */
describe('carga masiva de productos · simulación', () => {
  const catalogo = new Map<string, Record<string, any>>([
    ['ADX0001', { id: 1, sku: 'ADX0001', nombre: 'Uno', marca: 'Adicarex', costo: 1000, lista1: 2000, lista2: 2500, estado: 'Activo' }],
    ['ADX0002', { id: 2, sku: 'ADX0002', nombre: 'Dos', marca: 'Adicarex', costo: 500, lista1: 900, lista2: 1000, estado: 'Activo' }],
    ['abc-9', { id: 9, sku: 'abc-9', nombre: 'Minúsculas', costo: 10, lista1: 20 }],
  ]);
  const mayus = new Map([...catalogo.values()].map((p) => [String(p.sku).toUpperCase(), p]));

  it('limpia celdas vacías sin tocar ceros', () => {
    expect(limpiarFilaCarga({ sku: 'A', nombre: '  ', costo: 0, lista1: null, marca: undefined })).toEqual({ sku: 'A', costo: 0 });
  });

  it('encuentra SKU repetidos sin distinguir mayúsculas', () => {
    expect(duplicadosDeCarga([{ sku: 'A1' }, { sku: 'b2' }, { sku: 'a1 ' }, { sku: '' }])).toEqual([{ sku: 'A1', posiciones: [0, 2] }]);
    expect(duplicadosDeCarga([{ sku: 'A1' }, { sku: 'A2' }])).toEqual([]);
  });

  it('dice qué se crea, qué se actualiza y qué queda igual', () => {
    const r = simularCargaProductos(
      [
        { sku: 'ADX0001', lista1: 2100 },
        { sku: 'ADX0002', lista1: 900, marca: 'ADICAREX' },
        { sku: 'NUEVO1', nombre: 'Nuevo', costo: 100, lista1: 200 },
      ],
      catalogo,
      mayus,
    );
    expect(r.filas.map((f) => f.accion)).toEqual(['actualizar', 'sin_cambios', 'crear']);
    expect(r.filas[0].cambios).toEqual([{ campo: 'lista1', antes: 2000, despues: 2100 }]);
    expect(r.filas[0].nombre).toBe('Uno');
    expect(r.resumen).toMatchObject({ total: 3, crear: 1, actualizar: 1, sin_cambios: 1, error: 0, duplicados: 0 });
  });

  it('marca como error los duplicados, el estado corrido, el nuevo sin nombre y los números inválidos', () => {
    const r = simularCargaProductos(
      [
        { sku: 'R1', nombre: 'a' },
        { sku: 'r1', nombre: 'b' },
        { sku: 'ADX0001', estado: '2643' },
        { sku: 'SIN-NOMBRE', costo: 10 },
        { sku: 'ADX0002', lista1: -5 },
        { nombre: 'sin sku' },
      ],
      catalogo,
      mayus,
    );
    expect(r.filas.map((f) => f.accion)).toEqual(['error', 'error', 'error', 'error', 'error', 'ignorada']);
    expect(r.filas[0].motivo).toContain('SKU repetido');
    expect(r.filas[2].motivo).toContain('no es un estado');
    expect(r.filas[3].motivo).toContain('no trae nombre');
    expect(r.filas[4].motivo).toContain('no es un número válido');
    expect(r.resumen).toMatchObject({ error: 5, ignoradas: 1, duplicados: 1 });
  });

  it('avisa precios en 0, listas bajo el costo, nuevos sin precio y SKU con otras mayúsculas', () => {
    const r = simularCargaProductos(
      [
        { sku: 'ADX0001', lista1: 0 },
        { sku: 'ADX0002', lista2: 400 },
        { sku: 'ABC-9', nombre: 'Otro' },
      ],
      catalogo,
      mayus,
    );
    expect(r.filas[0].avisos.join(' ')).toContain('Lista 1 en 0');
    expect(r.filas[1].avisos.join(' ')).toContain('menor o igual al costo');
    expect(r.filas[2].accion).toBe('crear');
    expect(r.filas[2].avisos.join(' ')).toContain('«abc-9»');
    expect(r.filas[2].avisos.join(' ')).toContain('sin precio de lista 1');
    expect(r.resumen.con_avisos).toBe(3);
  });

  it('la carga real también rechaza un precio negativo', () => {
    expect(motivoFilaNoCargable({ sku: 'A1', lista1: -1 }, true)).toContain('Lista 1');
    expect(motivoFilaNoCargable({ sku: 'A1', peso: 0.5, lista1: 0 }, true)).toBeNull();
  });
});

describe('carga masiva con Costo 2 (2026-12-22)', () => {
  const previo = { id: 1, sku: 'A-1', nombre: 'Uno', costo: 1000, costo2: 800, lista1: 2000, lista2: 1500, estado: 'Activo' };
  const simular = (fila: any, p: any = previo) => simularCargaProductos([{ sku: 'A-1', ...fila }], new Map([['A-1', p]])).filas[0];

  it('el costo 2 entra como cambio y se valida como número', () => {
    expect(simular({ costo2: 900 }).cambios).toEqual([{ campo: 'costo2', antes: 800, despues: 900 }]);
    expect(simular({ costo2: 'abc' }).motivo).toContain('«Costo 2» trae «abc»');
  });
  it('la lista 2 se compara con el costo 2 y la lista 1 con el costo 1', () => {
    expect(simular({ lista2: 900 }).avisos).toEqual([]); // sobre el costo 2 (800), aunque bajo el costo 1
    expect(simular({ lista2: 790 }).avisos).toEqual(['Lista 2 menor o igual al costo']);
    expect(simular({ lista1: 900 }).avisos).toEqual(['Lista 1 menor o igual al costo']);
    expect(simular({ lista2: 900 }, { ...previo, costo2: null }).avisos).toEqual(['Lista 2 menor o igual al costo']);
  });
  it('avisa cuando la planilla cambia solo el costo 1', () => {
    expect(simular({ costo: 1100 }).avisos.join()).toContain('siguen con el Costo 2 de hoy (800)');
    expect(simular({ costo: 1100, costo2: 850 }).avisos).toEqual([]);
    expect(simular({ costo: 1000 }).avisos).toEqual([]);
  });
});
