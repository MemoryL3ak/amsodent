import { edicionesDe, prepararCorreccion, puedeDejarLote, registroEdicion, totalCosto } from './recepcion-edicion';

describe('corrección de una línea de recepción registrada', () => {
  const linea = { lote: 'A-100', vencimiento: '2027-05-31', costo_unitario: 1500 };

  it('sin cambios no hay nada que guardar', () => {
    expect(prepararCorreccion(linea, { lote: 'a-100', vencimiento: '2027-05-31', costo_unitario: '1500' }).error).toMatch(/No hay cambios/);
    expect(prepararCorreccion(linea, {}).error).toMatch(/No hay cambios/);
  });

  it('detecta el cambio de lote y normaliza el código', () => {
    const r = prepararCorreccion(linea, { lote: '  b  200 ' });
    expect(r.correccion).toMatchObject({ cambiaLote: true, cambiaCosto: false });
    expect(r.correccion!.despues).toEqual({ lote: 'B 200', vencimiento: '2027-05-31', costo_unitario: 1500 });
    expect(r.correccion!.antes).toEqual({ lote: 'A-100', vencimiento: '2027-05-31', costo_unitario: 1500 });
  });

  it('el vencimiento cuenta como cambio de lote y se puede borrar', () => {
    expect(prepararCorreccion(linea, { vencimiento: '2027-06-30' }).correccion).toMatchObject({ cambiaLote: true, cambiaCosto: false });
    expect(prepararCorreccion(linea, { vencimiento: '' }).correccion!.despues.vencimiento).toBeNull();
  });

  it('rechaza una fecha que no existe y un costo inválido', () => {
    expect(prepararCorreccion(linea, { vencimiento: '2027-02-30' }).error).toMatch(/fecha/);
    expect(prepararCorreccion(linea, { costo_unitario: '-5' }).error).toMatch(/costo/);
    expect(prepararCorreccion(linea, { costo_unitario: 'abc' }).error).toMatch(/costo/);
  });

  it('el costo cambia solo; vacío conserva el que había', () => {
    const r = prepararCorreccion(linea, { costo_unitario: '1750,5' });
    expect(r.correccion).toMatchObject({ cambiaLote: false, cambiaCosto: true });
    expect(r.correccion!.despues.costo_unitario).toBe(1750.5);
    expect(prepararCorreccion(linea, { costo_unitario: '', lote: 'Z9' }).correccion!.despues.costo_unitario).toBe(1500);
  });

  it('una línea sin lote puede recibir uno', () => {
    const r = prepararCorreccion({ lote: null, vencimiento: null, costo_unitario: 0 }, { lote: 'l1', vencimiento: '2028-01-01' });
    expect(r.correccion).toMatchObject({ cambiaLote: true });
    expect(r.correccion!.antes).toEqual({ lote: '', vencimiento: null, costo_unitario: 0 });
  });

  it('la línea deja su lote solo si no quedan despachos sin respaldo', () => {
    // El lote recibió 10 (esta línea) y las guías ya sacaron 4: no puede irse.
    expect(puedeDejarLote({ recibidoLote: 10, despachadoLote: 4, cantidadLinea: 10 })).toBe(false);
    // Recibió 10 + 6 de otra recepción: sin esta línea quedan 6 ≥ 4.
    expect(puedeDejarLote({ recibidoLote: 16, despachadoLote: 4, cantidadLinea: 10 })).toBe(true);
    expect(puedeDejarLote({ recibidoLote: 10, despachadoLote: 0, cantidadLinea: 10 })).toBe(true);
    expect(puedeDejarLote({ recibidoLote: 14, despachadoLote: 4, cantidadLinea: 10 })).toBe(true);
  });

  it('recalcula el total de la recepción', () => {
    expect(totalCosto([{ cantidad: 3, costo_unitario: 1000.5 }, { cantidad: '2', costo_unitario: '250' }])).toBe(3502);
    expect(totalCosto([])).toBe(0);
  });

  it('guarda y lee el rastro de las correcciones', () => {
    const c = prepararCorreccion(linea, { lote: 'B2' }).correccion!;
    const reg = registroEdicion(c, 'bodega@x.cl', '2026-12-03T12:00:00.000Z');
    expect(reg).toEqual({ at: '2026-12-03T12:00:00.000Z', por: 'bodega@x.cl', antes: c.antes, despues: c.despues });
    expect(edicionesDe([reg, null, 'x'])).toEqual([{ at: reg.at, por: 'bodega@x.cl', antes: c.antes, despues: c.despues }]);
    expect(edicionesDe(null)).toEqual([]);
  });
});
