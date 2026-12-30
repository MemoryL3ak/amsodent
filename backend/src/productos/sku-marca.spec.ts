import { BsaleLibreService } from '../bsale/bsale-libre.service';
import { BsaleRecepcionesService } from '../bsale/bsale-recepciones.service';
import { ProductosService } from './productos.service';
import { filtroExacto, filtroParecido, skuMarcaUtil, unirPorCalce } from './sku-marca';

/* Base falsa que entiende lo justo: `or` con ilike/eq entre comillas, ilike, eq,
   not null, order y limit (el corte de filas importa en estas búsquedas). */
const like = (valor: any, patron: string) => {
  if (valor == null) return false;
  const re = patron.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*').replace(/_/g, '.');
  return new RegExp(`^${re}$`, 'is').test(String(valor));
};
function dbFalsa(productos: any[]) {
  const from = () => {
    let filas = [...productos];
    const fin = () => Promise.resolve({ data: filas, error: null });
    const q: any = {
      select: () => q,
      or: (f: string) => {
        const partes = [...f.matchAll(/(\w+)\.(ilike|eq)\."([^"]*)"/g)];
        expect(partes.map((m) => m[0]).join(',')).toBe(f); // nada queda fuera de las comillas
        filas = filas.filter((p) => partes.some(([, c, op, v]) => (op === 'eq' ? p[c] === v : like(p[c], v))));
        return q;
      },
      ilike: (c: string, v: string) => { filas = filas.filter((p) => like(p[c], v)); return q; },
      eq: (c: string, v: any) => { filas = filas.filter((p) => p[c] === v); return q; },
      not: (c: string) => { filas = filas.filter((p) => p[c] != null); return q; },
      order: (c: string) => { filas.sort((a, b) => (a[c] > b[c] ? 1 : a[c] < b[c] ? -1 : 0)); return q; },
      limit: (n: number) => { filas = filas.slice(0, n); return fin(); },
    };
    return q;
  };
  return { getClient: () => ({ from }) } as any;
}

const P = (id: number, sku: string | null, sku_marca: string | null, nombre: string, extra: any = {}) => ({ id, sku, sku_marca, nombre, codigo_barra: null, estado: 'Activo', ...extra });
const catalogo = [
  P(1, 'AB000493', '6510.060HPR', 'Fresa cilíndrica'),
  P(2, 'ADX0027', 'SE02 rose', 'Sonda exploradora'),
  P(3, 'PH00001', '-', 'Guante nitrilo M'),
  P(4, 'PH00002', 'N/D', 'Guante nitrilo S'),
  P(5, 'DSE1', 'DSE0001', 'Kit uno'),
  P(6, 'DSE2', 'DSE0001', 'Kit dos'),
  P(7, 'DSE3', 'DSE0001', 'Kit tres', { estado: 'Inactivo' }),
  P(8, 'XX77', 'ZZ1', 'Espejo'),
  P(9, 'ZZ1', 'QQ9', 'Pinza'),
  P(10, null, 'SOLOMARCA1', 'Transitorio'),
  P(11, 'BAR01', null, 'Con barra', { codigo_barra: '7801234567890' }),
];

const variantePorSku = jest.fn(async () => null);
const libre = (productos = catalogo) => new (BsaleLibreService as any)(dbFalsa(productos), { exigirRolGuia: async () => {}, variantePorSku }, {}, {}, {}) as BsaleLibreService;
const recepcion = (productos = catalogo) => new BsaleRecepcionesService(dbFalsa(productos), {} as any, {} as any, {} as any, {} as any);
const skus = (r: any[]) => r.map((p) => p.sku);

describe('SKU Marca: qué cuenta como código', () => {
  it('ignora lo que no es un código', () => {
    for (const v of ['-', '-----', '.', 'N/A', 'n/d', 'PENDIENTE', 'no aplica', '', null, undefined]) expect(skuMarcaUtil(v)).toBe('');
    for (const v of ['P1', '#16', '6510.060HPR', ' f ']) expect(skuMarcaUtil(v)).toBe(String(v).trim());
  });

  it('los signos que rompen el filtro quedan entre comillas o como comodín de un carácter', () => {
    expect(filtroExacto('a,b(c)"d%')).toBe('sku.ilike."a,b(c)_d_",codigo_barra.eq."a,b(c)_d_",sku_marca.ilike."a,b(c)_d_"');
    expect(filtroParecido('guante  m', true)).toContain('nombre.ilike."%guante%m%"');
    expect(filtroParecido('N/D')).not.toContain('sku_marca');
  });

  it('ordena código de barras, SKU, SKU Marca y el resto, sin repetir', () => {
    const r = unirPorCalce('zz1', [P(8, 'XX77', 'ZZ1', ''), P(9, 'ZZ1', 'QQ9', ''), P(20, 'B', null, '', { codigo_barra: 'ZZ1' })], [P(30, 'ZZ10', null, ''), P(9, 'ZZ1', 'QQ9', '')]);
    expect(r.map((p) => p.id)).toEqual([20, 9, 8, 30]);
  });
});

describe('Venta directa y documentos libres: buscar productos', () => {
  it('encuentra por SKU Marca, completo o en parte, y lo devuelve', async () => {
    const r = await libre().buscarProductos('u', '6510.060hpr');
    expect(r[0]).toMatchObject({ sku: 'AB000493', sku_marca: '6510.060HPR' });
    expect(skus(await libre().buscarProductos('u', '6510'))).toEqual(['AB000493']);
    expect(skus(await libre().buscarProductos('u', 'SE02 rose'))).toEqual(['ADX0027']);
  });

  it('sigue encontrando por SKU, nombre y código de barras; el SKU exacto gana', async () => {
    expect(skus(await libre().buscarProductos('u', 'PH00001'))).toEqual(['PH00001']);
    expect(skus(await libre().buscarProductos('u', 'guante nitrilo'))).toEqual(['PH00001', 'PH00002']);
    expect(skus(await libre().buscarProductos('u', '7801234567890'))).toEqual(['BAR01']);
    expect(skus(await libre().buscarProductos('u', 'ZZ1'))).toEqual(['ZZ1', 'XX77']);
  });

  it('no trae los «N/D», los inactivos ni los que no tienen SKU', async () => {
    expect(await libre().buscarProductos('u', 'N/D')).toEqual([]);
    expect(skus(await libre().buscarProductos('u', 'DSE0001'))).toEqual(['DSE1', 'DSE2']);
    expect(await libre().buscarProductos('u', 'SOLOMARCA1')).toEqual([]);
  });

  it('un código corto no se pierde entre cientos de parecidos', async () => {
    const muchos = Array.from({ length: 300 }, (_, i) => P(100 + i, `CP1${i}`, null, `Producto P1 ${i}`));
    const r = await libre([...muchos, P(9999, 'ADX9', 'P1', 'Punta uno')]).buscarProductos('u', 'P1');
    expect(r[0].sku).toBe('ADX9');
    expect(r).toHaveLength(15);
  });

  it('la variante que solo está en Bsale sigue llegando primera', async () => {
    variantePorSku.mockResolvedValueOnce({ id: 5, code: 'DSE0001', product: { name: 'En Bsale' } } as any);
    expect(skus(await libre().buscarProductos('u', 'DSE0001'))).toEqual(['DSE0001', 'DSE1', 'DSE2']);
  });
});

describe('Recepción de stock: buscar productos', () => {
  it('encuentra por SKU Marca y pone primero el calce exacto', async () => {
    const r = await recepcion().buscarProductos('6510.060HPR');
    expect(r[0]).toMatchObject({ id: 1, sku: 'AB000493', sku_marca: '6510.060HPR' });
    expect(skus(await recepcion().buscarProductos('zz1'))).toEqual(['ZZ1', 'XX77']);
  });

  it('por nombre, con palabras salteadas y ordenado', async () => {
    expect(skus(await recepcion().buscarProductos('guante m'))).toEqual(['PH00001']);
    expect(skus(await recepcion().buscarProductos('guante'))).toEqual(['PH00001', 'PH00002']);
  });
});

describe('Pistola en la cotización: producto por código', () => {
  const buscar = (c: string) => (new (ProductosService as any)(dbFalsa(catalogo)) as ProductosService).porCodigoBarra(c) as Promise<any>;
  it('código de barras, SKU y al final SKU Marca', async () => {
    expect(await buscar('7801234567890')).toMatchObject({ por: 'codigo_barra', producto: { id: 11 } });
    expect(await buscar('zz1')).toMatchObject({ por: 'sku', producto: { id: 9 } });
    expect(await buscar('6510.060hpr')).toMatchObject({ por: 'sku_marca', producto: { id: 1 } });
  });
  it('si varios comparten el SKU Marca no elige, y lo avisa', async () => {
    expect(await buscar('DSE0001')).toEqual({ producto: null, por: 'sku_marca', repetido: true, coincidencias: 2 });
    expect(await buscar('N/D')).toEqual({ producto: null, por: null, repetido: false });
  });
});
