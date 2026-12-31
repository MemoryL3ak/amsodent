import { situacionEnQuiebre } from './quiebres';
import { GestionComprasService, INICIO_GESTION_COMPRAS } from './gestion-compras.service';

/* (2026-12-30) Un quiebre de stock no se cierra porque su cotización esté un
   momento «En espera» mientras la editan. */

const linea = (sku: string, por_despachar: number) => ({ sku, clave: sku, producto: sku, producto_id: null, por_despachar, cotizado: 10 });
const es = (sku: string) => (p: any) => p.sku === sku;

describe('situacionEnQuiebre', () => {
  it('con la cotización en el resumen manda lo que le queda por despachar', () => {
    expect(situacionEnQuiebre(10, { cerrada: false, productos: [linea('PH00031', 6)] }, undefined, es('PH00031'))).toEqual({ pendiente: 6, situacion: 'pendiente' });
    expect(situacionEnQuiebre(10, { cerrada: false, productos: [linea('PH00031', 0)] }, undefined, es('PH00031'))).toEqual({ pendiente: 0, situacion: 'despachada' });
  });
  it('si cambiaron el producto o tiene cierre forzado, ya no lo pide', () => {
    expect(situacionEnQuiebre(60, { cerrada: false, productos: [linea('AB000204', 60)] }, undefined, es('SOLV2004'))).toEqual({ pendiente: 0, situacion: 'ya_no_lo_pide' });
    expect(situacionEnQuiebre(2, { cerrada: true, productos: [linea('EQ00078', 2)] }, undefined, es('EQ00078'))).toEqual({ pendiente: 0, situacion: 'ya_no_lo_pide' });
  });
  it.each(['En espera', 'Pendiente Aprobación', 'Pendiente Aprobación Peso'])('fuera del resumen y «%s»: conserva lo pendiente, en pausa', (estado) => {
    expect(situacionEnQuiebre(10, undefined, estado, es('PH00031'))).toEqual({ pendiente: 10, situacion: 'en_pausa' });
  });
  it.each(['Adjudicada', undefined])('fuera del resumen y «%s» (filtro de fecha o estado sin leer): conserva lo pendiente', (estado) => {
    expect(situacionEnQuiebre(10, undefined, estado, es('PH00031'))).toEqual({ pendiente: 10, situacion: 'pendiente' });
  });
  it.each(['Cancelada', 'Perdida', 'Descartada', 'Desierta'])('fuera del resumen y «%s»: ya no lo pide', (estado) => {
    expect(situacionEnQuiebre(10, undefined, estado, es('PH00031'))).toEqual({ pendiente: 0, situacion: 'ya_no_lo_pide' });
  });
  it('una adjudicada sin ninguna línea no cuenta como despachada', () => {
    expect(situacionEnQuiebre(10, { cerrada: false, productos: [] }, undefined, es('PH00031'))).toEqual({ pendiente: 10, situacion: 'pendiente' });
  });
});

describe('el resumen completo', () => {
  const quiebre = (id: number, sku: string, ...cots: [number, number][]) => ({ id, clave: sku, sku, producto: sku, producto_id: null, cotizaciones: cots.map(([cid, pendiente]) => ({ id: cid, pendiente })) });
  const correr = async (quiebres: any[], cotizaciones: any[], estados: [number, string][], desde = INICIO_GESTION_COMPRAS) => {
    const cerrados: number[] = [];
    const extras: any = {
      proveedores: async () => [],
      asignaciones: async () => ({ listo: true, porClave: new Map() }),
      quiebresActivos: async () => ({ listo: true, quiebres }),
      pedidosGestionados: async () => ({ listo: true, registro: false, edicion: false, pedidos: [] }),
      retirosDePedidos: async () => ({}),
      estadosDeCotizaciones: async (ids: number[]) => new Map(estados.filter(([id]) => ids.includes(id))),
      resolver: async (ids: number[]) => { cerrados.push(...ids); return ids.length; },
    };
    const servicio: any = new (GestionComprasService as any)({}, {}, extras);
    const r = await servicio.conExtras({ cotizaciones, compras: [] }, desde);
    return { cerrados, quiebres: r.quiebres };
  };
  const cot = (id: number, ...productos: any[]) => ({ id, cerrada: false, productos });

  it('caso #7516 del 18-12: en espera mientras la editan, el quiebre sigue', async () => {
    const r = await correr([quiebre(13, 'PH00031', [7516, 10])], [cot(1, linea('X', 1))], [[7516, 'En espera']]);
    expect(r.cerrados).toEqual([]);
    expect(r.quiebres[0]).toMatchObject({ id: 13, pendiente: 10, cotizaciones: [{ id: 7516, pendiente: 10, situacion: 'en_pausa' }] });
  });
  it('caso #7516 del 30-12: despachada con la guía 1160, se cierra', async () => {
    const r = await correr([quiebre(21, 'PH00031', [7516, 6])], [cot(7516, linea('PH00031', 0))], []);
    expect(r.cerrados).toEqual([21]);
    expect(r.quiebres).toEqual([]);
  });
  it('una cancelada no lo sostiene, pero tampoco lo cierra si otra sigue pendiente', async () => {
    const q = quiebre(16, 'IME00059', [7740, 1], [7210, 1], [6371, 5]);
    const r = await correr([q], [cot(7740, linea('IME00059', 1)), cot(6371, linea('IME00059', 5))], [[7210, 'Cancelada']]);
    expect(r.cerrados).toEqual([]);
    expect(r.quiebres[0].pendiente).toBe(6);
    expect(r.quiebres[0].cotizaciones.map((c: any) => c.situacion)).toEqual(['pendiente', 'ya_no_lo_pide', 'pendiente']);
  });
  it('con filtro de fecha nunca se cierra nada', async () => {
    const r = await correr([quiebre(21, 'PH00031', [7516, 6])], [cot(7516, linea('PH00031', 0))], [], '2026-12-20');
    expect(r.cerrados).toEqual([]);
  });
});
