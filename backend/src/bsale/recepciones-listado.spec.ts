import { BsaleRecepcionesService } from './bsale-recepciones.service';

/* (2026-12-30) El listado trae TODAS las recepciones aunque Supabase entregue de a
   1.000 filas: el filtro por fechas de la pantalla trabaja sobre lo que llega. */
function dbFalsa(tablas: Record<string, any[]>) {
  const consultas: string[] = [];
  const from = (tabla: string) => {
    let filas = [...(tablas[tabla] || [])];
    const q: any = {
      select: () => q,
      neq: (c: string, v: any) => { filas = filas.filter((f) => f[c] !== v); return q; },
      in: (c: string, v: any[]) => { const s = new Set(v); filas = filas.filter((f) => s.has(f[c])); return q; },
      order: (c: string, o: any) => { filas.sort((a, b) => (o?.ascending ? a[c] - b[c] : b[c] - a[c])); return q; },
      range: (a: number, b: number) => { consultas.push(tabla); return Promise.resolve({ data: filas.slice(a, Math.min(b + 1, a + 1000)), error: null }); },
    };
    return q;
  };
  return { cliente: { from }, consultas };
}
const servicio = (cliente: any) => new BsaleRecepcionesService({ getClient: () => cliente } as any, {} as any, {} as any, {} as any, {} as any);
const recepciones = (n: number) => Array.from({ length: n }, (_, i) => ({ id: i + 1, estado: 'registrada', tipo_documento: 'guia', created_at: '2026-12-01T12:00:00Z' }));

describe('Recepción de stock: listado', () => {
  it('pasa de las 300 y de las 1.000, de la más nueva a la más antigua', async () => {
    const { cliente } = dbFalsa({ recepciones_stock: recepciones(2300), recepcion_stock_lineas: [] });
    const r = await servicio(cliente).listar();
    expect(r.recepciones).toHaveLength(2300);
    expect(r.recepciones[0].id).toBe(2300);
    expect(new Set(r.recepciones.map((x: any) => x.id)).size).toBe(2300);
  });

  it('no pierde líneas cuando una tanda trae más de 1.000', async () => {
    const lineas = Array.from({ length: 2450 }, (_, i) => ({ id: i + 1, recepcion_id: (i % 100) + 1, producto_id: 1, cantidad: 1, costo_unitario: 1 }));
    const { cliente } = dbFalsa({ recepciones_stock: recepciones(100), recepcion_stock_lineas: lineas });
    const r = await servicio(cliente).listar();
    expect((r.recepciones as any[]).reduce((a, x) => a + x.lineas.length, 0)).toBe(2450);
  });

  it('con pocas hace una sola consulta y deja fuera las que están en proceso', async () => {
    const { cliente, consultas } = dbFalsa({ recepciones_stock: [...recepciones(3), { id: 9, estado: 'en_proceso' }], recepcion_stock_lineas: [] });
    expect((await servicio(cliente).listar()).recepciones.map((x: any) => x.id)).toEqual([3, 2, 1]);
    expect(consultas).toEqual(['recepciones_stock', 'recepcion_stock_lineas']);
  });

  it('respeta el límite que se pida', async () => {
    const { cliente } = dbFalsa({ recepciones_stock: recepciones(50), recepcion_stock_lineas: [] });
    expect((await servicio(cliente).listar(10)).recepciones).toHaveLength(10);
  });
});
