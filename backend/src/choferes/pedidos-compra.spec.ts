import { agruparPedidosCompra } from './pedidos-compra';

/* (2026-12-17) Retiro asignado a un pedido de compra: el registro de Gestión
   de compras trae una fila por cotización × producto; el retiro necesita cada
   producto una vez con su cantidad total. */
describe('agruparPedidosCompra', () => {
  const fila = (numero: any, lic: number, clave: string, cantidad: any, extra: any = {}) => ({
    numero_pedido: numero, licitacion_id: lic, clave, sku: clave.toUpperCase(), producto: `Producto ${clave}`, cantidad, proveedor_id: 7, gestionado_at: '2026-12-17T15:00:00Z', ...extra,
  });

  it('suma el mismo producto pedido para varias cotizaciones', () => {
    const p = agruparPedidosCompra([fila(12, 100, 'a1', 4), fila(12, 101, 'a1', 6), fila(12, 101, 'b2', 3)], new Map([[7, 'Biotech Dental']])).get(12)!;
    expect(p.productos).toEqual([
      { sku: 'A1', producto: 'Producto a1', cantidad: 10 },
      { sku: 'B2', producto: 'Producto b2', cantidad: 3 },
    ]);
    expect(p.unidades).toBe(13);
    expect(p.cotizaciones).toEqual([100, 101]);
    expect(p.proveedor_id).toBe(7);
    expect(p.proveedor_nombre).toBe('Biotech Dental');
  });

  it('separa los pedidos por su número y conserva el orden en que llegan', () => {
    const m = agruparPedidosCompra([fila(13, 200, 'x', 1), fila(12, 100, 'a1', 4), fila(13, 201, 'y', 2)]);
    expect([...m.keys()]).toEqual([13, 12]);
    expect(m.get(13)!.productos.map((x) => x.sku)).toEqual(['X', 'Y']);
    expect(m.get(12)!.proveedor_nombre).toBeNull();
  });

  it('ignora las filas sin número y trata la cantidad vacía como cero', () => {
    const m = agruparPedidosCompra([fila(null, 1, 'a', 5), fila(0, 1, 'a', 5), fila('14', 300, 'z', null), null]);
    expect([...m.keys()]).toEqual([14]);
    expect(m.get(14)!.productos).toEqual([{ sku: 'Z', producto: 'Producto z', cantidad: 0 }]);
    expect(m.get(14)!.unidades).toBe(0);
  });

  it('no falla con datos que no son una lista', () => {
    expect(agruparPedidosCompra(undefined as any).size).toBe(0);
  });
});
