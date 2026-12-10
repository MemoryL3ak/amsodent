import { CambioCatalogo, CotizacionAbierta, ItemCotizacion, detalleAccion, motivoExclusion, planificarCotizaciones, precioDeLista, redondear } from './precios-cotizaciones';

/* (2026-12-10) Punto 16: un cambio de precio o de costo llega a las cotizaciones abiertas. */
describe('precios → cotizaciones abiertas', () => {
  const ahora = new Date('2026-12-10T12:00:00-03:00');
  const cambio = (extra: Partial<CambioCatalogo> = {}): CambioCatalogo => ({
    producto_id: 1,
    sku: 'ADX0001',
    nombre: 'Guantes',
    antes: { costo: 1000, lista1: 2000, lista2: 2500, lista3: 0 },
    ahora: { costo: 1200, lista1: 2200, lista2: 2600, lista3: 0 },
    ...extra,
  });
  const cot = (extra: Partial<CotizacionAbierta> = {}): CotizacionAbierta => ({
    id: 10, id_licitacion: '10', nombre_entidad: 'Clínica', estado: 'En espera', tipo_cliente: 'Cliente particular',
    lista_precios: 1, flete_estimado: 0, created_at: '2026-12-01', margen_aprobado: false, ...extra,
  });
  const item = (extra: Partial<ItemCotizacion> = {}): ItemCotizacion => ({
    id: 100, licitacion_id: 10, sku: 'ADX0001', producto: 'Guantes', cantidad: 2, valor_unitario: 2000, costo: 1000, total: 4000, ...extra,
  });
  const plan = (cots: CotizacionAbierta[], items: ItemCotizacion[], cambios = [cambio()], documentos = new Map<number, string[]>(), verCostos = true) =>
    planificarCotizaciones(cots, items, cambios, { ahora, documentos, verCostos });

  it('redondea como la cotización y calcula la lista 3', () => {
    expect(redondear(2.5)).toBe(3);
    expect(redondear(2.49)).toBe(2);
    expect(precioDeLista({ lista2: 1000, lista3: 0 }, 3)).toBe(1080);
    expect(precioDeLista({ lista2: 1000, lista3: 1200 }, 3)).toBe(1200);
    expect(precioDeLista({ lista1: 500 }, 1)).toBe(500);
    expect(precioDeLista({}, 2)).toBeNull();
  });

  it('actualiza precio, costo y totales de una cotización abierta con el precio de lista', () => {
    const r = plan([cot()], [item(), item({ id: 101, sku: 'OTRO', valor_unitario: 500, costo: 100, total: 500, cantidad: 1 })]);
    expect(r.excluidas).toEqual([]);
    expect(r.cotizaciones).toHaveLength(1);
    const c = r.cotizaciones[0];
    expect(c.lineas).toEqual([expect.objectContaining({ item_id: 100, precio_antes: 2000, precio_despues: 2200, costo_antes: 1000, costo_despues: 1200 })]);
    expect(c.escrituras.items).toEqual([{ id: 100, valor_unitario: 2200, total: 4400, costo: 1200 }]);
    expect(c.escrituras.totales).toEqual({ total_sin_iva: 4900, total_iva: 931, total_con_iva: 5831 });
    expect(c.neto_antes).toBe(4500);
    expect(c.sugerida).toBe(true);
  });

  it('respeta el flete prorrateado en el valor unitario', () => {
    // Flete 1000 / 2 unidades = 500 por unidad: el valor guardado es 2000 + 500.
    const r = plan([cot({ flete_estimado: 1000 })], [item({ valor_unitario: 2500, total: 5000 })]);
    expect(r.cotizaciones[0].escrituras.items[0]).toMatchObject({ valor_unitario: 2700, total: 5400 });
  });

  it('no toca un precio puesto a mano ni uno de campaña, pero sí el costo', () => {
    const r = plan([cot()], [item({ valor_unitario: 1800, total: 3600 })]);
    const l = r.cotizaciones[0].lineas[0];
    expect(l.precio_despues).toBeNull();
    expect(l.costo_despues).toBe(1200);
    expect(l.nota).toContain('puesto a mano');
    expect(r.cotizaciones[0].escrituras.totales).toBeNull();

    const camp = plan([cot()], [item({ campana_margen_id: 7 })]);
    expect(camp.cotizaciones[0].lineas[0].nota).toContain('campaña');
  });

  it('no toca un costo escrito a mano; si nada cambia, la cotización queda fuera con su motivo', () => {
    const r = plan([cot()], [item({ valor_unitario: 1800, total: 3600, costo: 900 })]);
    expect(r.cotizaciones).toEqual([]);
    expect(r.excluidas[0].motivo).toContain('No cambia ninguna línea');
  });

  it('usa la lista de la cotización: un cambio en otra lista no la toca', () => {
    const soloLista1 = cambio({ antes: { lista1: 2000, lista2: 2500 }, ahora: { lista1: 2200, lista2: 2500 } });
    const r = plan([cot({ lista_precios: 2 })], [item({ valor_unitario: 2500, total: 5000 })], [soloLista1]);
    expect(r.cotizaciones).toEqual([]);
    expect(r.excluidas).toEqual([]);
  });

  it('excluye las cerradas, las con documentos y las de Mercado Público ya cerradas', () => {
    expect(motivoExclusion(cot({ estado: 'Adjudicada' }), [], ahora)).toContain('solo se actualizan las cotizaciones abiertas');
    expect(motivoExclusion(cot(), ['orden_compra'], ahora)).toContain('orden de compra');
    expect(motivoExclusion(cot({ tipo_cliente: 'Licitación', fecha_hora_cierre: '2026-12-01T15:00:00-03:00' }), [], ahora)).toContain('Mercado Público');
    expect(motivoExclusion(cot({ tipo_cliente: 'Licitación', fecha_hora_cierre: '2026-12-20T15:00:00-03:00' }), [], ahora)).toBeNull();
    expect(motivoExclusion(cot({ fecha_hora_cierre: '2026-12-01T15:00:00-03:00' }), [], ahora)).toBeNull(); // particular: sin cierre que valga

    const r = plan([cot(), cot({ id: 11, id_licitacion: '11' })], [item(), item({ id: 200, licitacion_id: 11 })], [cambio()], new Map([[11, ['guia_despacho']]]));
    expect(r.cotizaciones.map((c) => c.id)).toEqual([10]);
    expect(r.excluidas).toEqual([expect.objectContaining({ id: 11, skus: ['ADX0001'] })]);
  });

  it('alerta (y no sugiere) si el margen cae bajo el 20 %', () => {
    const alza = cambio({ antes: { costo: 1000, lista1: 2000 }, ahora: { costo: 1900, lista1: 2000 } });
    const r = plan([cot()], [item()], [alza]);
    expect(r.cotizaciones[0].margen_antes).toBe(50);
    expect(r.cotizaciones[0].margen_despues).toBe(5);
    expect(r.cotizaciones[0].alerta).toContain('bajo el 20');
    expect(r.cotizaciones[0].sugerida).toBe(false);
    // Con el margen ya aprobado no hay alerta.
    expect(plan([cot({ margen_aprobado: true })], [item()], [alza]).cotizaciones[0].alerta).toBeNull();
  });

  it('sin permiso de costos no mira ni cambia el costo', () => {
    const soloCosto = cambio({ antes: { costo: 1000, lista1: 2000 }, ahora: { costo: 1200, lista1: 2000 } });
    expect(plan([cot()], [item()], [soloCosto], new Map(), false).cotizaciones).toEqual([]);
    const r = plan([cot()], [item()], [cambio()], new Map(), false);
    expect(r.cotizaciones[0].escrituras.items[0]).toEqual({ id: 100, valor_unitario: 2200, total: 4400 });
    expect(r.cotizaciones[0].margen_despues).toBeNull();
  });

  it('calza el SKU sin distinguir mayúsculas y arma el texto del historial', () => {
    const r = plan([cot()], [item({ sku: ' adx0001 ' })]);
    expect(r.cotizaciones).toHaveLength(1);
    expect(detalleAccion(r.cotizaciones[0], 'Actualización de precios')).toContain('precio $2.000 → $2.200');
  });
});
