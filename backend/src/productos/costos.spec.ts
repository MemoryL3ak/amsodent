import { campoCostoDeLista, columnasCosto, costoDeLista, errorDeCosto2, hayCosto2, MIGRACION_COSTO2, numeroDeLista, olvidarCosto2 } from './costos';
import { ProductosService } from './productos.service';

const db = (error: any, contar?: () => void) => ({ from: () => ({ select: () => ({ limit: async () => { contar?.(); return { error }; } }) }) });

describe('costo 1 y costo 2', () => {
  it('el costo 1 es solo de la lista 1; el costo 2, de la 2 y la 3', () => {
    const p = { costo: 100, costo2: 80 };
    expect(costoDeLista(p, 1)).toBe(100);
    expect(costoDeLista(p, 2)).toBe(80);
    expect(costoDeLista(p, 3)).toBe(80);
    expect(campoCostoDeLista('lista3')).toBe('costo2');
    expect(campoCostoDeLista('lista1')).toBe('costo');
  });
  it('acepta la lista escrita de cualquier forma; sin lista, costo 1', () => {
    const p = { costo: '100', costo2: '80.5' };
    expect(costoDeLista(p, 'lista2')).toBe(80.5);
    expect(costoDeLista(p, '2')).toBe(80.5);
    expect(costoDeLista(p, 'Lista 3')).toBe(80.5);
    expect(costoDeLista(p, null)).toBe(100);
    expect(costoDeLista(p, '')).toBe(100);
    expect(numeroDeLista(undefined)).toBe(0);
  });
  it('sin costo 2 (vacío, cero o sin la columna) usa el costo 1; sin nada, 0', () => {
    expect(costoDeLista({ costo: 100 }, 2)).toBe(100);
    expect(costoDeLista({ costo: 100, costo2: null }, 3)).toBe(100);
    expect(costoDeLista({ costo: 100, costo2: 0 }, 2)).toBe(100);
    expect(costoDeLista(null, 2)).toBe(0);
    // Tener solo costo 2 no le inventa costo a la lista 1.
    expect(costoDeLista({ costo2: 80 }, 1)).toBe(0);
  });
});

describe('sin la migración', () => {
  beforeEach(olvidarCosto2);
  it('el select queda sin costo2 y no vuelve a preguntar enseguida', async () => {
    let veces = 0;
    const d = db({ code: '42703', message: 'column productos.costo2 does not exist' }, () => veces++);
    expect(await columnasCosto(d)).toBe('costo');
    expect(await columnasCosto(d)).toBe('costo');
    expect(veces).toBe(1);
  });
  it('con la columna, se recuerda para siempre', async () => {
    let veces = 0;
    const d = db(null, () => veces++);
    expect(await columnasCosto(d)).toBe('costo, costo2');
    expect(await hayCosto2(d)).toBe(true);
    expect(veces).toBe(1);
  });
  it('una caída de conexión no se recuerda como «no existe»', async () => {
    expect(await hayCosto2(db({ message: 'fetch failed' }))).toBe(false);
    expect(await hayCosto2(db(null))).toBe(true);
  });
  it('explica el error al guardar', () => {
    expect(errorDeCosto2({ message: "Could not find the 'costo2' column of 'productos' in the schema cache" })).toBe(MIGRACION_COSTO2);
    expect(errorDeCosto2({ message: 'otra cosa' })).toBeNull();
  });
});

/* (2026-12-29) «Agregar Costo 2» es a pedido: al quitarlo, la ficha manda null
   y las cotizaciones sin costo se completan con el costo 1, no con el que tenía. */
describe('quitar el costo 2 de un producto', () => {
  const completar = async (anterior: any, guardado: any) => {
    const escritos: any[] = [];
    const cadena = (v?: any): any => new Proxy({}, { get: (_t, k) => (k === 'then' ? (ok: any) => ok({ data: [{ id: 1 }], error: null }) : (a: any) => { if (k === 'update' && 'costo' in a) escritos.push(a.costo); return cadena(v); }) });
    const s = new ProductosService({ getClient: () => ({ from: () => cadena() }) } as any);
    await (s as any).propagarAItems(anterior, guardado);
    return escritos;
  };
  it('null = se quitó: todas las listas con el costo 1', async () => {
    const r = await completar({ sku: 'A1', nombre: 'X', costo: 100, costo2: 80 }, { sku: 'A1', nombre: 'X', costo: 120, costo2: null });
    expect(new Set(r)).toEqual(new Set([120]));
  });
  it('si el guardado no trae el campo, vale el que tenía', async () => {
    const s = new ProductosService({ getClient: () => ({ from: () => ({}) }) } as any);
    const visto: any[] = [];
    (s as any).completarCostoPorLista = async (_f: any, costos: any) => { visto.push(costos); return []; };
    (s as any).supabase = { getClient: () => ({ from: () => ({ update: () => ({ in: () => ({ or: () => ({ select: async () => ({ data: [], error: null }) }) }) }) }) }) };
    await (s as any).propagarAItems({ sku: 'A1', nombre: 'X', costo: 100, costo2: 80 }, { sku: 'A1', nombre: 'X', costo: 120 });
    expect(visto).toEqual([{ costo: 120, costo2: 80 }]);
  });
});
