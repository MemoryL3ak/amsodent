import { cubiertaPorPagos, cuentasDeCotizacion } from './cuentas-facturas';

/* Casos reales del 2026-12-18: Seguimiento de Pagos mostraba «Pagada» y
   Trazabilidad «Pago pendiente» porque el servidor decidía el flag `pagada`
   con otra cuenta. Ahora lo decide con esta. */
const PARTICULAR = { tipo_cliente: 'Cliente Particular', total_con_iva: 0, total_sin_iva: 0, ciclo_cerrado: false };
const PUBLICA = { tipo_cliente: 'Entidad Pública', total_con_iva: 0, total_sin_iva: 0, ciclo_cerrado: false };
const cubierta = (lic: any, docs: any[], facturaId: number) => cubiertaPorPagos(cuentasDeCotizacion(lic, docs).get(facturaId)!.cuenta);

describe('cubiertaPorPagos', () => {
  it('la comisión de la tarjeta también salda (boleta 813, Transbank)', () => {
    const docs = [
      { id: 2164, tipo: 'factura_boleta', numero: '813', monto: 257983, deriva_de_id: null },
      { id: 2417, tipo: 'comprobante_pago', monto: 253961, comision_pago: 4786, deriva_de_id: 2164 },
    ];
    expect(cubierta(PARTICULAR, docs, 2164)).toBe(true);
  });

  it('sin la comisión, ese mismo pago no alcanza', () => {
    const docs = [
      { id: 2164, tipo: 'factura_boleta', numero: '813', monto: 257983, deriva_de_id: null },
      { id: 2417, tipo: 'comprobante_pago', monto: 253961, comision_pago: null, deriva_de_id: 2164 },
    ];
    expect(cubierta(PARTICULAR, docs, 2164)).toBe(false);
  });

  it('el pago sin factura asignada se reparte entre varias facturas (837)', () => {
    const docs = [
      { id: 1932, tipo: 'factura', numero: '756', monto: 5220620, fecha_factura: '2026-09-04', pagada: true },
      { id: 2504, tipo: 'comprobante_pago', monto: 4998846, deriva_de_id: 1932 },
      { id: 2593, tipo: 'nota_credito', numero: 'rebaja', monto: 263911, deriva_de_id: 1932 },
      { id: 2787, tipo: 'comprobante_pago', monto: 214620, deriva_de_id: null },
      { id: 2887, tipo: 'factura', numero: '837', monto: 214620, fecha_factura: '2026-09-28', pagada: false },
    ];
    expect(cubierta(PUBLICA, docs, 2887)).toBe(true);
  });

  it('una multa descuenta igual que una nota de crédito', () => {
    const docs = [
      { id: 1, tipo: 'factura', numero: '10', monto: 100000 },
      { id: 2, tipo: 'comprobante_pago', monto: 90000, deriva_de_id: 1 },
      { id: 3, tipo: 'multa', monto: 11900, deriva_de_id: 1 },
    ];
    expect(cubierta(PUBLICA, docs, 1)).toBe(true);
  });

  it('con saldo pendiente no está cubierta', () => {
    const docs = [
      { id: 1, tipo: 'factura', numero: '10', monto: 100000 },
      { id: 2, tipo: 'comprobante_pago', monto: 50000, deriva_de_id: 1 },
    ];
    expect(cubierta(PUBLICA, docs, 1)).toBe(false);
  });

  it('sin pagos no está cubierta, aunque una nota de crédito la anule entera', () => {
    const docs = [
      { id: 1, tipo: 'factura', numero: '10', monto: 100000 },
      { id: 2, tipo: 'nota_credito', numero: '5', monto: 119000, deriva_de_id: 1 },
    ];
    expect(cubierta(PUBLICA, docs, 1)).toBe(false);
  });

  it('anulada y con todo el dinero devuelto no queda pagada', () => {
    const docs = [
      { id: 1, tipo: 'factura', numero: '10', monto: 100000 },
      { id: 2, tipo: 'comprobante_pago', monto: 100000, deriva_de_id: 1 },
      { id: 3, tipo: 'nota_credito', numero: '5', monto: 119000, deriva_de_id: 1 },
      { id: 4, tipo: 'devolucion', monto: 100000, deriva_de_id: 1 },
    ];
    expect(cubierta(PUBLICA, docs, 1)).toBe(false);
  });
});
