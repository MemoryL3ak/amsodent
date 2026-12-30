import { clavesDeLineas, clavesDeProveedores, situacionDeLinea } from './consolidado';
import { GestionComprasExtrasService } from './gestion-compras-extras.service';

/* (2026-12-30) El Consolidado sigue a la cotización, y se edita: «Falta
   comprar» se puede subir y una línea se puede eliminar. */

const prod = (clave: string, cotizado = 1, extra: any = {}) => ({ clave, sku: clave.startsWith('#') ? '' : clave, producto: `Producto ${clave}`, producto_id: null, cotizado, ...extra });
const cot = (id: number, ...productos: any[]) => ({ id, productos });
const mapa = (...cs: any[]) => new Map(cs.map((c) => [c.id, c]));
const linea = (licitacion_id: number, clave: string, cantidad: number | null = 5, estado: any = 'pendiente') => ({ licitacion_id, clave, cantidad, estado });

describe('un transitorio que recibe su SKU conserva lo suyo', () => {
  const conSku = prod('IMP00068', 5, { producto_id: 9113, producto: 'Guante de nitrilo' });

  it('los proveedores elegidos pasan de «#id:N» o «#nombre» al SKU', () => {
    expect(clavesDeProveedores(['#id:9113'], [cot(1, conSku)]).get('#id:9113')).toEqual({ clave: 'IMP00068', sku: 'IMP00068' });
    expect(clavesDeProveedores(['#guante  de NITRILO'], [cot(1, conSku)]).size).toBe(1);
  });
  it('si el SKU ya tiene sus proveedores, no se tocan', () => {
    expect(clavesDeProveedores(['#id:9113', 'IMP00068'], [cot(1, conSku)]).size).toBe(0);
  });
  it('la línea registrada cambia solo dentro de SU cotización y sin pisar otra', () => {
    const l = linea(1, '#id:9113');
    expect(clavesDeLineas([l], mapa(cot(1, conSku)))).toEqual([{ linea: l, clave: 'IMP00068', sku: 'IMP00068' }]);
    expect(clavesDeLineas([l], mapa(cot(2, conSku)))).toEqual([]);
    expect(clavesDeLineas([l, linea(1, 'IMP00068')], mapa(cot(1, conSku)))).toEqual([]);
  });
});

describe('situacionDeLinea', () => {
  it('línea eliminada de la cotización, o cotización que ya no está adjudicada', () => {
    expect(situacionDeLinea(linea(1, 'A'), mapa(cot(1, prod('B'))), new Map()).en_cotizacion).toBe('sin_linea');
    expect(situacionDeLinea(linea(1, 'A'), mapa(), new Map([[1, 'Cancelada']])).en_cotizacion).toBe('no_adjudicada');
    expect(situacionDeLinea(linea(1, 'A'), mapa(), new Map([[1, 'Adjudicada']])).en_cotizacion).toBe('si');
  });
  it('si la cotización ahora pide menos, manda lo que pide; un pedido ya gestionado no cambia', () => {
    const porId = mapa(cot(1, prod('A', 2), prod('A', 1)));
    expect(situacionDeLinea(linea(1, 'A', 8), porId, new Map()).tope).toBe(3);
    expect(situacionDeLinea(linea(1, 'A', 3), porId, new Map()).tope).toBeNull();
    expect(situacionDeLinea(linea(1, 'A', 8, 'gestionado'), porId, new Map()).tope).toBeNull();
  });
});

describe('ajustarLinea', () => {
  function servicio(fila: any, opciones: any = {}) {
    const escrito: any[] = [];
    const q: any = { update: (c: any) => { escrito.push(c); return q; }, eq: () => q, then: (ok: any) => Promise.resolve({ error: null }).then(ok) };
    const s: any = new (GestionComprasExtrasService as any)({ getClient: () => ({ from: () => q }) });
    s.pedidosGestionados = async () => ({ listo: true, registro: true, edicion: opciones.edicion ?? true, pedidos: fila ? [fila] : [] });
    s.registrarPedidos = async (nuevos: any[]) => { opciones.registrados?.push(...nuevos); return nuevos.map((n) => ({ ...n, estado: 'pendiente', eliminado_at: null })); };
    return { s, escrito };
  }
  const base = { licitacion_id: 1, clave: 'A', cantidad: 5, estado: 'pendiente', eliminado_at: null };

  it('sube la cantidad y guarda quién', async () => {
    const { s, escrito } = servicio(base);
    await s.ajustarLinea({ licitacion_id: 1, clave: 'A', cantidad: 12 }, 'a@a.cl');
    expect(escrito[0]).toMatchObject({ cantidad_compra: 12, cantidad_compra_por: 'a@a.cl' });
  });
  it('pendiente: no baja de lo que falta, y volver a lo que falta quita la edición', async () => {
    const { s, escrito } = servicio(base);
    await expect(s.ajustarLinea({ licitacion_id: 1, clave: 'A', cantidad: 4 }, 'x')).rejects.toThrow(/no puede ser menor/);
    await expect(s.ajustarLinea({ licitacion_id: 1, clave: 'A', cantidad: 'abc' }, 'x')).rejects.toThrow(/mayor que cero/);
    expect(escrito).toEqual([]);
    await s.ajustarLinea({ licitacion_id: 1, clave: 'A', cantidad: 5 }, 'x');
    expect(escrito[0]).toMatchObject({ cantidad_compra: null, cantidad_compra_por: null });
  });
  it('elimina y restaura; una eliminada no se edita', async () => {
    const { s, escrito } = servicio(base);
    await s.ajustarLinea({ licitacion_id: 1, clave: 'A', eliminado: true }, 'x');
    expect(escrito[0].eliminado_at).toBeTruthy();
    const e = servicio({ ...base, eliminado_at: '2026-12-30' });
    await expect(e.s.ajustarLinea({ licitacion_id: 1, clave: 'A', cantidad: 9 }, 'x')).rejects.toThrow(/restáurala/);
    await e.s.ajustarLinea({ licitacion_id: 1, clave: 'A', eliminado: false }, 'x');
    expect(e.escrito[0]).toMatchObject({ eliminado_at: null, eliminado_por: null });
  });
  it('una línea que aún no estaba registrada se registra; sin la migración lo dice', async () => {
    const registrados: any[] = [];
    const { s, escrito } = servicio(null, { registrados });
    await s.ajustarLinea({ licitacion_id: 1, clave: 'A', cantidad: 9, registro: { cantidad: 4, sku: 'A', producto: 'P', proveedor_ids: [7] } }, 'x');
    expect(registrados[0]).toMatchObject({ licitacion_id: 1, clave: 'A', cantidad: 4, proveedor_ids: [7] });
    expect(escrito[0].cantidad_compra).toBe(9);
    await expect(servicio(base, { edicion: false }).s.ajustarLinea({ licitacion_id: 1, clave: 'A', cantidad: 9 }, 'x')).rejects.toThrow(/20261230_gestion_compras_edicion/);
  });
});
