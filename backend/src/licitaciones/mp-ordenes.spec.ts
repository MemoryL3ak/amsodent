import { MpOrdenesService } from './mp-ordenes.service';

/* (2026-12-30) Barrido de OC emitidas: con cotizaciones hijas no se adjudica
   sola, aunque el monto calce; sin hijas, igual que siempre. */
describe('barrer: OC de un proceso con hijas', () => {
  const filas = [
    { id: 1, id_licitacion: '2085-530-COT26', estado: 'En espera', total_con_iva: 431563, total_sin_iva: 362658 },
    { id: 2, id_licitacion: '2085-530-COT26-1', estado: 'En espera', total_con_iva: 525447, total_sin_iva: 441552 },
  ];
  function servicio(conHijas: boolean) {
    const llamadas: any = { frenar: [], aplicar: [], avisar: 0 };
    const adj: any = {
      frenarPorHijas: async (id: number, ev: any) => { llamadas.frenar.push([id, ev]); return conHijas; },
      hijasPorDecidir: async () => ({ yo: filas[0], otras: conHijas ? [filas[0]] : [] }),
      versionesHermanas: async () => ({ hermanas: [] }),
      aplicarEstado: async (b: any) => { llamadas.aplicar.push(b.cambios[0]); return { ids: [b.cambios[0].id], descartadas: [] }; },
      avisarVendedor: async () => { llamadas.avisar += 1; },
    };
    const tabla = (nombre: string) => {
      const q: any = { then: (ok: any) => Promise.resolve({ data: nombre === 'licitaciones' ? filas : [], error: null }).then(ok) };
      for (const m of ['select', 'eq', 'ilike', 'limit', 'gte', 'order']) q[m] = () => q;
      return q;
    };
    const s = new MpOrdenesService({ getClient: () => ({ from: tabla }) } as any, adj);
    s.pausaMs = 0;
    s.fetchFn = async (url: string) => ({ ok: true, status: 200, json: async () => ({ Listado: /fecha=/.test(url)
      ? [{ Codigo: '2085-99-AG26' }]
      : [{ Total: 525447, TotalNeto: 441552, Estado: 'Aceptada', Nombre: 'OC desde 2085-530-COT26', Fechas: { FechaAceptacion: '2026-12-29T10:00:00' }, Comprador: { NombreOrganismo: 'Hospital X' } }] }) });
    return { s, llamadas };
  }
  const antes = process.env.MERCADO_PUBLICO_TICKET;
  beforeAll(() => { process.env.MERCADO_PUBLICO_TICKET = 'prueba'; });
  afterAll(() => { if (antes === undefined) delete process.env.MERCADO_PUBLICO_TICKET; else process.env.MERCADO_PUBLICO_TICKET = antes; });

  it('con hijas: no cambia estados y pasa el N° y el monto de la OC al aviso', async () => {
    const { s, llamadas } = servicio(true);
    const r = await s.barrer({ dias: 1 });
    expect(r.errores).toEqual([]);
    expect(llamadas.frenar).toEqual([[2, { oc: '2085-99-AG26', monto: 525447, origen: 'oc_mercado_publico' }]]);
    expect(llamadas.aplicar).toEqual([]);
    expect(r.adjudicadas).toEqual([]);
    expect(r.por_elegir).toEqual([{ oc: '2085-99-AG26', licitacion_id: 2, codigo: '2085-530-COT26-1', total: 525447 }]);
  });
  it('simulado: lo muestra sin avisar', async () => {
    const { s, llamadas } = servicio(true);
    const r = await s.barrer({ dias: 1, simular: true });
    expect(r.por_elegir).toHaveLength(1);
    expect(llamadas.frenar).toEqual([]);
  });
  it('sin hijas: se adjudica sola', async () => {
    const { s, llamadas } = servicio(false);
    const r = await s.barrer({ dias: 1 });
    expect(llamadas.aplicar[0]).toMatchObject({ id: 2, estado: 'Adjudicada', fecha: '2026-12-29' });
    expect(r.adjudicadas).toHaveLength(1);
    expect(llamadas.avisar).toBe(1);
  });
});
