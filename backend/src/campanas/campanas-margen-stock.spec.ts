import { BadRequestException } from '@nestjs/common';
import { CampanasMargenService, aplicaConStock, modoStockDe } from './campanas-margen.service';
import { mejorOferta, ofertaDeCampana } from '../stock-clientes/ofertas-portal.service';

/* (2026-12-10) Pedido de Ariel: «permitir que se pueda ofertar independiente
   de que tenga stock o no (…) Hasta agotar stock, número fijo límite, vender
   aunque no tenga stock». */

describe('modoStockDe', () => {
  it('respeta el modo guardado', () => {
    expect(modoStockDe({ modo_stock: 'hasta_agotar_stock' })).toBe('hasta_agotar_stock');
    expect(modoStockDe({ modo_stock: 'limite_fijo', limite_unidades: 5 })).toBe('limite_fijo');
    expect(modoStockDe({ modo_stock: 'vender_sin_stock' })).toBe('vender_sin_stock');
  });

  it('las campañas anteriores siguen sin mirar el stock: con cupo «límite fijo», sin cupo «vender aunque no tenga stock»', () => {
    expect(modoStockDe({ limite_unidades: 10 })).toBe('limite_fijo');
    expect(modoStockDe({ limite_unidades: null })).toBe('vender_sin_stock');
    expect(modoStockDe({})).toBe('vender_sin_stock');
    expect(modoStockDe({ modo_stock: 'cualquiera' })).toBe('vender_sin_stock');
  });
});

describe('aplicaConStock', () => {
  const hasta = { modo_stock: 'hasta_agotar_stock' };
  it('«hasta agotar stock» solo aplica con stock', () => {
    expect(aplicaConStock({ stock: 3 }, hasta)).toBe(true);
    expect(aplicaConStock({ stock: 0 }, hasta)).toBe(false);
    expect(aplicaConStock({ stock: null }, hasta)).toBe(false);
    expect(aplicaConStock({ stock: -2 }, hasta)).toBe(false);
  });
  it('sin el dato de stock no se bloquea', () => {
    expect(aplicaConStock({ sku: 'A' }, hasta)).toBe(true);
  });
  it('los otros modos aplican aunque no haya stock', () => {
    expect(aplicaConStock({ stock: 0 }, { modo_stock: 'vender_sin_stock' })).toBe(true);
    expect(aplicaConStock({ stock: 0 }, { modo_stock: 'limite_fijo', limite_unidades: 4 })).toBe(true);
    expect(aplicaConStock({ stock: 0 }, {})).toBe(true);
  });
});

describe('ofertas del portal y stock', () => {
  const base = { marcas: [], categorias: [], skus: [], skus_excluidos: [], desde: '2026-12-01', hasta: '2026-12-31', nombre: 'x' };
  const hasta = ofertaDeCampana({ ...base, id: 1, margen_pct: 30, modo_stock: 'hasta_agotar_stock' });
  const siempre = ofertaDeCampana({ ...base, id: 2, margen_pct: 10 });

  it('ofertaDeCampana lleva el modo (deducido en las anteriores)', () => {
    expect(hasta.modo_stock).toBe('hasta_agotar_stock');
    expect(siempre.modo_stock).toBe('vender_sin_stock');
  });

  it('un producto sin stock no recibe la oferta «hasta agotar stock», pero sí otra que vende sin stock', () => {
    expect(mejorOferta({ sku: 'A1', stock: 5 }, [hasta, siempre])?.id).toBe(1);
    expect(mejorOferta({ sku: 'A1', stock: 0 }, [hasta, siempre])?.id).toBe(2);
    expect(mejorOferta({ sku: 'A1', stock: 0 }, [hasta])).toBeNull();
  });
});

/* Guardado: el modo se valida y se tolera que falte la migración 20261210. */
describe('CampanasMargenService guardando el modo de stock', () => {
  const cuerpo = { nombre: 'Prueba', lista_precios: 1, margen_pct: 10, desde: '2026-12-10', hasta: '2026-12-31' };

  function servicio(sinColumna = false) {
    const filas: any[] = [];
    const db = {
      from: () => ({
        insert: (fila: any) => ({
          select: () => ({
            single: async () => {
              filas.push(fila);
              if (sinColumna && 'modo_stock' in fila) {
                return { data: null, error: { code: 'PGRST204', message: "Could not find the 'modo_stock' column of 'campanas_margen' in the schema cache" } };
              }
              return { data: { id: 1, ...fila }, error: null };
            },
          }),
        }),
      }),
    };
    const svc = new CampanasMargenService({ getClient: () => db } as any);
    return { svc, filas };
  }

  it('sin modo: se deduce como antes', async () => {
    const { svc, filas } = servicio();
    await svc.crear({ ...cuerpo });
    expect(filas[0].modo_stock).toBe('vender_sin_stock');
    await svc.crear({ ...cuerpo, limite_unidades: 7 });
    expect(filas[1].modo_stock).toBe('limite_fijo');
    expect(filas[1].limite_unidades).toBe(7);
  });

  it('«número fijo límite» exige el tope; los otros modos borran el cupo', async () => {
    const { svc, filas } = servicio();
    await expect(svc.crear({ ...cuerpo, modo_stock: 'limite_fijo' })).rejects.toBeInstanceOf(BadRequestException);
    await svc.crear({ ...cuerpo, modo_stock: 'hasta_agotar_stock', limite_unidades: 9 });
    expect(filas[0].limite_unidades).toBeNull();
    await expect(svc.crear({ ...cuerpo, modo_stock: 'otro' })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('sin la migración: guarda lo de siempre y rechaza «hasta agotar stock» con un aviso claro', async () => {
    const a = servicio(true);
    const r = await a.svc.crear({ ...cuerpo, modo_stock: 'vender_sin_stock' });
    expect(r).toBeTruthy();
    expect('modo_stock' in a.filas[a.filas.length - 1]).toBe(false);

    const b = servicio(true);
    await expect(b.svc.crear({ ...cuerpo, modo_stock: 'hasta_agotar_stock' })).rejects.toThrow(/20261210/);
  });
});
