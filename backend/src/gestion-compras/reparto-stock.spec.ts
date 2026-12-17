import { repartirStock, Demanda, Decisiones } from './reparto-stock';

const d = (ref: string, licitacion_id: number, clave: string, pendiente: number): Demanda<string> => ({ ref, licitacion_id, clave, pendiente });
const decisiones = (filas: [string, number, number][]): Decisiones => {
  const m: Decisiones = new Map();
  for (const [clave, lic, n] of filas) {
    if (!m.has(clave)) m.set(clave, new Map());
    (m.get(clave) as Map<number, number>).set(lic, n);
  }
  return m;
};
const asignados = (r: Map<string, { asignado: number; manual: boolean }>) => Object.fromEntries([...r].map(([k, v]) => [k, v.asignado]));

describe('repartirStock', () => {
  const demandas = [d('A', 1, 'X', 10), d('B', 2, 'X', 10), d('C', 3, 'X', 10)];

  it('sin decisiones reparte por orden de adjudicación', () => {
    const r = repartirStock(demandas, new Map([['X', 15]]), new Map());
    expect(asignados(r)).toEqual({ A: 10, B: 5, C: 0 });
    expect([...r.values()].some((x) => x.manual)).toBe(false);
  });

  it('la decisión del usuario manda sobre el orden de adjudicación', () => {
    const r = repartirStock(demandas, new Map([['X', 15]]), decisiones([['X', 1, 0], ['X', 2, 5], ['X', 3, 10]]));
    expect(asignados(r)).toEqual({ A: 0, B: 5, C: 10 });
    expect(r.get('C')).toEqual({ asignado: 10, manual: true });
  });

  it('lo que el usuario no asignó sigue por orden de adjudicación', () => {
    // Decide solo C = 10; quedan 5 que van a la más antigua.
    const r = repartirStock(demandas, new Map([['X', 15]]), decisiones([['X', 3, 10]]));
    expect(asignados(r)).toEqual({ A: 5, B: 0, C: 10 });
    expect(r.get('A')).toEqual({ asignado: 5, manual: false });
  });

  it('el stock que llega después no queda sin usar', () => {
    const r = repartirStock(demandas, new Map([['X', 28]]), decisiones([['X', 1, 0], ['X', 2, 5], ['X', 3, 10]]));
    expect(asignados(r)).toEqual({ A: 10, B: 8, C: 10 });
  });

  it('nunca asigna más que lo pendiente ni más que el stock', () => {
    const r = repartirStock(demandas, new Map([['X', 12]]), decisiones([['X', 2, 99], ['X', 3, 99]]));
    expect(asignados(r)).toEqual({ A: 0, B: 10, C: 2 });
  });

  it('cada producto se reparte con su propio stock', () => {
    const r = repartirStock([d('A', 1, 'X', 4), d('B', 1, 'Y', 4), d('C', 2, 'Y', 4)], new Map([['X', 1], ['Y', 4]]), decisiones([['Y', 2, 4]]));
    expect(asignados(r)).toEqual({ A: 1, B: 0, C: 4 });
  });

  it('la decisión se consume entre dos líneas del mismo producto en una cotización', () => {
    const r = repartirStock([d('A1', 1, 'X', 4), d('A2', 1, 'X', 4), d('B', 2, 'X', 6)], new Map([['X', 6]]), decisiones([['X', 1, 5], ['X', 2, 1]]));
    expect(asignados(r)).toEqual({ A1: 4, A2: 1, B: 1 });
  });

  it('sin stock o sin producto de catálogo no asigna nada', () => {
    const r = repartirStock([d('A', 1, 'X', 4), d('B', 2, '', 4)], new Map(), decisiones([['X', 1, 4]]));
    expect(asignados(r)).toEqual({ A: 0, B: 0 });
  });
});
