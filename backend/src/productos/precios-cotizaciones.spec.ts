import { CambioCatalogo, CotizacionAbierta, Grupo, ItemCotizacion, cambioDeCosto, cambiosPropuestos, detalleAccion, motivoExclusion, planificarCotizaciones, precioDeLista, redondear, resumenAfectada, traeCosto } from './precios-cotizaciones';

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

  /* (2026-12-17) Aviso ANTES de guardar: «esta modificación afectará el margen de las siguientes cotizaciones». */
  describe('aviso previo', () => {
    const catalogo = [
      { id: 1, sku: 'ADX0001', nombre: 'Guantes', costo: 1000, lista1: 2000, lista2: 2500, lista3: 0 },
      { id: 2, sku: '', nombre: 'Transitorio', costo: 500, lista1: 900, lista2: 0, lista3: 0 },
    ];

    it('arma el cambio con el catálogo como «antes» y lo propuesto como «ahora»', () => {
      const r = cambiosPropuestos(catalogo, [{ producto_id: 1, ahora: { costo: 1500 } }], true);
      expect(r.cambios).toHaveLength(1);
      expect(r.cambios[0].antes).toEqual({ costo: 1000, lista1: 2000, lista2: 2500, lista3: 0 });
      expect(r.cambios[0].ahora).toEqual({ costo: 1500, lista1: 2000, lista2: 2500, lista3: 0 });
    });

    it('ignora lo que no cambia, lo negativo, los productos sin SKU y el costo sin permiso', () => {
      expect(cambiosPropuestos(catalogo, [{ producto_id: 1, ahora: { costo: 1000, lista1: 2000 } }], true).cambios).toHaveLength(0);
      expect(cambiosPropuestos(catalogo, [{ producto_id: 1, ahora: { lista1: -5 } }], true).cambios).toHaveLength(0);
      expect(cambiosPropuestos(catalogo, [{ producto_id: 99, ahora: { costo: 1 } }], true).cambios).toHaveLength(0);
      const sinSku = cambiosPropuestos(catalogo, [{ producto_id: 2, ahora: { costo: 700 } }], true);
      expect(sinSku.cambios).toHaveLength(0);
      expect(sinSku.sinSku).toBe(1);
      // Sin «ver costos» un cambio solo de costo no existe para esa persona.
      expect(cambiosPropuestos(catalogo, [{ producto_id: 1, ahora: { costo: 1500 } }], false).cambios).toHaveLength(0);
      const soloPrecio = cambiosPropuestos(catalogo, [{ producto_id: 1, ahora: { costo: 1500, lista1: 2400 } }], false).cambios[0];
      expect(soloPrecio.antes.costo).toBeUndefined();
      expect(soloPrecio.ahora).toEqual({ lista1: 2400, lista2: 2500, lista3: 0 });
    });

    it('un alza de costo (definitiva o momentánea) nombra la cotización con su margen antes y después', () => {
      const { cambios } = cambiosPropuestos(catalogo, [{ producto_id: 1, ahora: { costo: 1500 } }], true);
      const r = plan([cot()], [item()], cambios);
      expect(r.cotizaciones).toHaveLength(1);
      const a = resumenAfectada(r.cotizaciones[0]);
      expect(a).toMatchObject({ id: 10, codigo: '10', cliente: 'Clínica', estado: 'En espera', lineas: 1, productos: ['ADX0001'], cambia_total: false, margen_antes: 50, margen_despues: 25 });
      expect((a as any).escrituras).toBeUndefined();
    });

    it('no nombra las que no se tocan: con documentos o con el costo escrito a mano', () => {
      const { cambios } = cambiosPropuestos(catalogo, [{ producto_id: 1, ahora: { costo: 1500 } }], true);
      const r = plan(
        [cot(), cot({ id: 11, id_licitacion: '11' })],
        [item(), item({ id: 101, licitacion_id: 11, costo: 1234 })],
        cambios,
        new Map([[10, ['orden_compra']]]),
      );
      expect(r.cotizaciones).toHaveLength(0);
      expect(r.excluidas.map((x) => x.id).sort()).toEqual([10, 11]);
    });
  });

  /* (2026-12-18) Alza momentánea o definitiva: adjudicadas de los últimos 30 días y cotizaciones agregadas a mano. */
  describe('adjudicadas y agregadas a mano', () => {
    const soloCosto = [cambio({ ahora: { costo: 1200, lista1: 2000, lista2: 2500, lista3: 0 } })];
    const conGrupos = (cots: CotizacionAbierta[], items: ItemCotizacion[], grupos: [number, Grupo][], cambios = soloCosto, documentos = new Map<number, string[]>(), verCostos = true) =>
      planificarCotizaciones(cots, items, cambios, { ahora, documentos, verCostos, grupos: new Map(grupos) });
    const adjudicada = (extra: Partial<CotizacionAbierta> = {}) => cot({ estado: 'Adjudicada', fecha_adjudicada: '2026-12-01', ...extra });

    it('a la adjudicada solo le cambia el costo, aunque tenga documentos, y viene sin marcar', () => {
      const r = conGrupos([adjudicada()], [item()], [[10, 'adjudicada']], [cambio()], new Map([[10, ['orden_compra', 'guia_despacho']]]));
      expect(r.excluidas).toHaveLength(0);
      const c = r.cotizaciones[0];
      expect(c).toMatchObject({ grupo: 'adjudicada', solo_costo: true, sugerida: false, adjudicada: '2026-12-01', neto_antes: 4000, neto_despues: 4000, margen_antes: 50, margen_despues: 40 });
      // El cambio traía además precio nuevo (2000 → 2200): la adjudicada no lo toma.
      expect(c.lineas[0]).toMatchObject({ precio_despues: null, costo_antes: 1000, costo_despues: 1200 });
      expect(c.escrituras).toEqual({ items: [{ id: 100, costo: 1200 }], totales: null });
    });

    it('en la adjudicada el costo se cambia aunque la línea tuviera otro; si ya lo tiene, no hay nada que hacer', () => {
      const r = conGrupos([adjudicada(), adjudicada({ id: 11, id_licitacion: '11' })], [item({ costo: 870 }), item({ id: 101, licitacion_id: 11, costo: 1200 })], [[10, 'adjudicada'], [11, 'adjudicada']]);
      expect(r.cotizaciones.map((c) => c.id)).toEqual([10]);
      expect(r.cotizaciones[0].lineas[0]).toMatchObject({ costo_antes: 870, costo_despues: 1200 });
      expect(r.excluidas[0]).toMatchObject({ id: 11 });
      expect(r.excluidas[0].motivo).toContain('ya tiene ese costo');
    });

    it('una adjudicada no entra si el cambio es solo de precio o si la persona no ve costos', () => {
      const soloPrecio = [cambio({ ahora: { costo: 1000, lista1: 2200, lista2: 2500, lista3: 0 } })];
      expect(conGrupos([adjudicada()], [item()], [[10, 'adjudicada']], soloPrecio)).toEqual({ cotizaciones: [], excluidas: [] });
      expect(conGrupos([adjudicada()], [item()], [[10, 'adjudicada']], [cambio()], new Map(), false)).toEqual({ cotizaciones: [], excluidas: [] });
    });

    it('avisa (sin pedir aprobación) si el margen de la adjudicada cae bajo el 20 %', () => {
      const r = conGrupos([adjudicada()], [item({ valor_unitario: 1400, total: 2800 })], [[10, 'adjudicada']]);
      expect(r.cotizaciones[0].margen_despues).toBeLessThan(20);
      expect(r.cotizaciones[0].alerta).toContain('solo cambia el costo');
    });

    it('la agregada a mano que ya no está abierta se trata como adjudicada: solo costo, y viene marcada', () => {
      const r = conGrupos([cot({ estado: 'Adjudicada', fecha_adjudicada: '2026-09-01' })], [item({ costo: 950 })], [[10, 'manual']], [cambio()]);
      expect(r.cotizaciones[0]).toMatchObject({ grupo: 'manual', solo_costo: true, sugerida: true });
      expect(r.cotizaciones[0].lineas[0]).toMatchObject({ precio_despues: null, costo_despues: 1200 });
    });

    it('la agregada a mano que sigue abierta toma el precio de lista y fuerza el costo escrito a mano', () => {
      const r = conGrupos([cot()], [item({ costo: 1234 })], [[10, 'manual']], [cambio()]);
      expect(r.cotizaciones[0]).toMatchObject({ grupo: 'manual', solo_costo: false });
      expect(r.cotizaciones[0].lineas[0]).toMatchObject({ precio_antes: 2000, precio_despues: 2200, costo_antes: 1234, costo_despues: 1200 });
      // Sin agregarla a mano, esa misma línea conserva su costo escrito a mano.
      expect(plan([cot()], [item({ costo: 1234 })]).cotizaciones[0].lineas[0].costo_despues).toBeNull();
    });

    it('la agregada a mano calza por nombre exacto cuando la línea no tiene SKU', () => {
      const r = conGrupos([cot()], [item({ sku: null, producto: '  guantés ' })], [[10, 'manual']]);
      expect(r.cotizaciones[0].lineas[0]).toMatchObject({ costo_despues: 1200 });
      // Fuera del grupo manual no se calza por nombre.
      expect(conGrupos([cot()], [item({ sku: null, producto: 'Guantes' })], [])).toEqual({ cotizaciones: [], excluidas: [] });
    });

    it('explica por qué una agregada a mano no cambia', () => {
      const sinProducto = conGrupos([cot()], [item({ sku: 'OTRO', producto: 'Otro' })], [[10, 'manual']]);
      expect(sinProducto.cotizaciones).toHaveLength(0);
      expect(sinProducto.excluidas[0].motivo).toContain('No tiene el producto');
      const soloPrecio = [cambio({ ahora: { costo: 1000, lista1: 2200, lista2: 2500, lista3: 0 } })];
      const cerrada = conGrupos([cot({ estado: 'Perdida' })], [item()], [[10, 'manual']], soloPrecio);
      expect(cerrada.excluidas[0].motivo).toContain('solo se le puede cambiar el costo');
    });

    it('las abiertas siguen con su regla aunque haya otros grupos', () => {
      const r = conGrupos([cot(), adjudicada({ id: 11, id_licitacion: '11' })], [item(), item({ id: 101, licitacion_id: 11 })], [[11, 'adjudicada']], [cambio()]);
      const abierta = r.cotizaciones.find((c) => c.id === 10)!;
      expect(abierta).toMatchObject({ grupo: 'abierta', solo_costo: false });
      expect(abierta.lineas[0]).toMatchObject({ precio_despues: 2200, costo_despues: 1200 });
      expect(r.cotizaciones.find((c) => c.id === 11)!.grupo).toBe('adjudicada');
    });
  });

  /* (2026-12-18, corrección) Alza de costo: solo adjudicadas de 30 días y asociadas a mano; nada de abiertas. */
  describe('alza de costo: solo adjudicadas', () => {
    const alza = [cambio({ soloAdjudicadas: true })];
    const conGrupos = (cots: CotizacionAbierta[], items: ItemCotizacion[], grupos: [number, Grupo][], cambios = alza, documentos = new Map<number, string[]>()) =>
      planificarCotizaciones(cots, items, cambios, { ahora, documentos, verCostos: true, grupos: new Map(grupos) });

    it('una cotización abierta ni se actualiza ni aparece como excluida', () => {
      expect(conGrupos([cot(), cot({ id: 12, id_licitacion: '12', estado: 'Pendiente Aprobación' })], [item(), item({ id: 102, licitacion_id: 12 })], [])).toEqual({ cotizaciones: [], excluidas: [] });
    });

    it('la adjudicada cambia de costo y nunca de precio, aunque el alza traiga listas nuevas', () => {
      const r = conGrupos([cot({ estado: 'Adjudicada', fecha_adjudicada: '2026-12-05' })], [item()], [[10, 'adjudicada']]);
      expect(r.cotizaciones[0]).toMatchObject({ grupo: 'adjudicada', solo_costo: true, sugerida: false });
      expect(r.cotizaciones[0].lineas[0]).toMatchObject({ precio_despues: null, costo_despues: 1200 });
      expect(r.cotizaciones[0].escrituras.totales).toBeNull();
    });

    it('la asociada a mano que sigue abierta también cambia solo el costo', () => {
      const r = conGrupos([cot()], [item()], [[10, 'manual']]);
      expect(r.cotizaciones[0]).toMatchObject({ grupo: 'manual', solo_costo: true, sugerida: true });
      expect(r.cotizaciones[0].lineas[0]).toMatchObject({ precio_despues: null, costo_antes: 1000, costo_despues: 1200 });
      expect(r.cotizaciones[0].escrituras).toEqual({ items: [{ id: 100, costo: 1200 }], totales: null });
    });

    it('un cambio de la grilla de precios sigue llegando a las abiertas en la misma pasada', () => {
      const grilla = cambio({ producto_id: 2, sku: 'ADX0002', nombre: 'Mascarillas', antes: { costo: 500, lista1: 900, lista2: 950, lista3: 0 }, ahora: { costo: 500, lista1: 990, lista2: 950, lista3: 0 } });
      const r = conGrupos([cot()], [item(), item({ id: 103, sku: 'ADX0002', producto: 'Mascarillas', valor_unitario: 900, costo: 500, total: 1800 })], [], [...alza, grilla]);
      expect(r.cotizaciones).toHaveLength(1);
      // Solo la línea de la grilla; la del alza de costo no se toca en una abierta.
      expect(r.cotizaciones[0].lineas.map((l) => l.sku)).toEqual(['ADX0002']);
      expect(r.cotizaciones[0].lineas[0]).toMatchObject({ precio_despues: 990, costo_despues: null });
    });
  });

  /* (2026-12-22) A cada cotización le toca el costo de su lista. */
  describe('Costo 1 y Costo 2', () => {
    const base = { costo: 1000, costo2: 800, lista1: 2000, lista2: 2500, lista3: 0 };
    const con = (ahoraX: any, antesX: any = base) => [cambio({ antes: antesX, ahora: { ...base, ...ahoraX } })];
    const linea = (extra = {}) => item({ valor_unitario: 2500, total: 5000, costo: 800, ...extra });

    it('el costo 2 llega a las listas 2 y 3 y no a la 1', () => {
      const cambios = con({ costo2: 900 });
      expect(plan([cot()], [item()], cambios).cotizaciones).toEqual([]);
      expect(plan([cot({ lista_precios: 2 })], [linea()], cambios).cotizaciones[0].lineas[0]).toMatchObject({ precio_despues: null, costo_antes: 800, costo_despues: 900 });
      expect(plan([cot({ lista_precios: 3 })], [linea({ valor_unitario: 2700 })], cambios).cotizaciones[0].lineas[0].costo_despues).toBe(900);
    });
    it('el costo 1 llega a la lista 1 y no a la 2', () => {
      const cambios = con({ costo: 1100 });
      expect(plan([cot()], [item()], cambios).cotizaciones[0].lineas[0].costo_despues).toBe(1100);
      expect(plan([cot({ lista_precios: 2 })], [linea()], cambios).cotizaciones).toEqual([]);
    });
    it('un producto sin costo 2 lleva el costo 1 también a la lista 2', () => {
      const cambios = [cambio({ antes: { ...base, costo2: 0 }, ahora: { ...base, costo2: 0, costo: 1100 } })];
      expect(plan([cot({ lista_precios: 2 })], [linea({ costo: 1000 })], cambios).cotizaciones[0].lineas[0].costo_despues).toBe(1100);
    });
    it('si el «antes» no trae el costo 2, se entiende que no cambió', () => {
      const { costo2: _c, ...sinDos } = base;
      expect(cambioDeCosto({ antes: sinDos, ahora: { ...base, costo: 1100 } }, 2)).toBeNull();
      expect(cambioDeCosto({ antes: sinDos, ahora: { ...base, costo: 1100 } }, 1)).toEqual({ antes: 1000, ahora: 1100 });
      expect(traeCosto({ antes: base, ahora: { ...base, costo2: 900 } })).toBe(true);
      expect(traeCosto({ antes: base, ahora: { ...base, lista1: 1 } })).toBe(false);
    });
    it('el aviso previo mira el costo 2 solo si el catálogo lo trae y la persona ve costos', () => {
      const p = [{ id: 1, sku: 'ADX0001', nombre: 'Guantes', ...base }];
      expect(cambiosPropuestos(p, [{ producto_id: 1, ahora: { costo2: 950 } }], true).cambios[0]).toMatchObject({ antes: { costo2: 800 }, ahora: { costo2: 950, costo: 1000 } });
      expect(cambiosPropuestos(p, [{ producto_id: 1, ahora: { costo2: 950 } }], false).cambios).toEqual([]);
    });
  });
});
