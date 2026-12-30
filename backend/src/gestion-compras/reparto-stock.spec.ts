import { decisionesVigentes, repartirStock, Asignacion, Demanda, Decisiones } from './reparto-stock';

const d = (ref: string, licitacion_id: number, clave: string, pendiente: number): Demanda<string> => ({ ref, licitacion_id, clave, pendiente });
const decisiones = (filas: [string, number, number][]): Decisiones => {
  const m: Decisiones = new Map();
  for (const [clave, lic, n] of filas) {
    if (!m.has(clave)) m.set(clave, new Map());
    (m.get(clave) as Map<number, number>).set(lic, n);
  }
  return m;
};
const cubiertos = (r: Map<string, Asignacion>) => Object.fromEntries([...r].map(([k, v]) => [k, v.cubierto]));
const asignados = (r: Map<string, Asignacion>) => Object.fromEntries([...r].map(([k, v]) => [k, v.asignado]));

describe('repartirStock', () => {
  const demandas = [d('A', 1, 'X', 10), d('B', 2, 'X', 10), d('C', 3, 'X', 10)];

  it('sin asignaciones nadie recibe stock, pero lo que hay en bodega no se compra', () => {
    const r = repartirStock(demandas, new Map([['X', 15]]), new Map());
    expect(cubiertos(r)).toEqual({ A: 10, B: 5, C: 0 });
    expect(asignados(r)).toEqual({ A: 0, B: 0, C: 0 });
  });

  it('la decisión del usuario manda sobre el orden de adjudicación', () => {
    const r = repartirStock(demandas, new Map([['X', 15]]), decisiones([['X', 1, 0], ['X', 2, 5], ['X', 3, 10]]));
    expect(cubiertos(r)).toEqual({ A: 0, B: 5, C: 10 });
    expect(asignados(r)).toEqual({ A: 0, B: 5, C: 10 });
  });

  it('el stock que el usuario no asignó no se le asigna a nadie: solo descuenta lo que hay que comprar', () => {
    // Decide solo C = 10; quedan 5 que van a la más antigua.
    const r = repartirStock(demandas, new Map([['X', 15]]), decisiones([['X', 3, 10]]));
    expect(cubiertos(r)).toEqual({ A: 5, B: 0, C: 10 });
    expect(asignados(r)).toEqual({ A: 0, B: 0, C: 10 });
  });

  it('el stock que llega después no queda sin usar', () => {
    const r = repartirStock(demandas, new Map([['X', 28]]), decisiones([['X', 1, 0], ['X', 2, 5], ['X', 3, 10]]));
    expect(cubiertos(r)).toEqual({ A: 10, B: 8, C: 10 });
  });

  it('nunca asigna más que lo pendiente ni más que el stock', () => {
    const r = repartirStock(demandas, new Map([['X', 12]]), decisiones([['X', 2, 99], ['X', 3, 99]]));
    expect(cubiertos(r)).toEqual({ A: 0, B: 10, C: 2 });
  });

  it('cada producto se reparte con su propio stock', () => {
    const r = repartirStock([d('A', 1, 'X', 4), d('B', 1, 'Y', 4), d('C', 2, 'Y', 4)], new Map([['X', 1], ['Y', 4]]), decisiones([['Y', 2, 4]]));
    expect(cubiertos(r)).toEqual({ A: 1, B: 0, C: 4 });
  });

  it('la decisión se consume entre dos líneas del mismo producto en una cotización', () => {
    const r = repartirStock([d('A1', 1, 'X', 4), d('A2', 1, 'X', 4), d('B', 2, 'X', 6)], new Map([['X', 6]]), decisiones([['X', 1, 5], ['X', 2, 1]]));
    expect(cubiertos(r)).toEqual({ A1: 4, A2: 1, B: 1 });
  });

  it('sin stock o sin producto de catálogo no asigna nada', () => {
    const r = repartirStock([d('A', 1, 'X', 4), d('B', 2, '', 4)], new Map(), decisiones([['X', 1, 4]]));
    expect(cubiertos(r)).toEqual({ A: 0, B: 0 });
  });
});

describe('decisionesVigentes: lo despachado consume lo asignado', () => {
  const guardadas = new Map([['X', new Map([[1, { cantidad: 5, base: 2 }], [2, { cantidad: 5, base: null }], [3, { cantidad: 4, base: 0 }]])]]);
  const vigentes = (despachado: [string, number][]) => Object.fromEntries(decisionesVigentes(guardadas, new Map(despachado)).get('X') as Map<number, number>);

  it('sin despachos nuevos queda igual', () => {
    expect(vigentes([['1|X', 2]])).toEqual({ 1: 5, 2: 5, 3: 4 });
  });
  it('descuenta solo lo que salió después de asignar, sin bajar de cero', () => {
    expect(vigentes([['1|X', 5], ['3|X', 9]])).toEqual({ 1: 2, 2: 5, 3: 0 });
  });
  it('una asignación antigua, sin ese dato, cuenta completa', () => {
    expect(vigentes([['2|X', 50]])['2']).toBe(5);
  });
  it('si se anula una guía la asignación vuelve, sin pasar de lo que se asignó', () => {
    expect(vigentes([['1|X', 0]])['1']).toBe(5);
  });
});
