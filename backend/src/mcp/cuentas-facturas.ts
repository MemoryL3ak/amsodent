/* ============================================================================
   Saldo y estado de cada factura (2026-12-17)
   ----------------------------------------------------------------------------
   ESPEJO de src/lib/cuentasFacturas.js (Seguimiento de Pagos y portal): Claude
   tiene que dar las mismas cifras que la pantalla. Si cambia una regla allá,
   cambia aquí. Solo trae lo que pide el conector: saldo, vencimiento y estado.
   También la usa LicitacionesService.marcarPagadaSiCubierta para decidir el
   flag `pagada` con la misma cuenta que ve el usuario.

   Convención de montos: facturas, OC y pagos NETOS (× 1,19 al leer); notas de
   crédito, de débito y multas BRUTAS.
============================================================================ */

const TOLERANCIA = 5;
const n = (v: any) => Number(v || 0);
const bruto = (neto: any) => Math.round(n(neto) * 1.19);

export const TIPOS_FACTURA = ['factura', 'factura_boleta'];
const TIPOS_PAGO = ['comprobante_pago', 'webpay', 'efectivo', 'devolucion'];
export const TIPOS_CUENTA = [...TIPOS_FACTURA, ...TIPOS_PAGO, 'orden_compra', 'nota_credito', 'nota_debito', 'multa'];

export type Cuenta = { base: number; pagado: number; nc: number; nd: number; multas: number; abonos: number; saldo: number };
export type EstadoFactura = { vencimiento: string | null; dias_restantes: number | null; saldo: number; estado: string };

export const esParticular = (lic: any) => String(lic?.tipo_cliente || '').toLowerCase().includes('particular');

export function plazoDias(condicion: any): number {
  const c = String(condicion || '').toLowerCase();
  const m = c.match(/(\d+)/);
  if (m) return Number(m[1]);
  return c.includes('contado') ? 0 : 30;
}

/** La misma factura cargada dos veces en una cotización cuenta una sola vez. */
export function sinRepetidas(facturas: any[]): any[] {
  const porClave = new Map<string, any>();
  for (const f of facturas) {
    const numero = String(f.numero || '').trim().toLowerCase();
    const clave = numero ? numero : `id:${f.id}`;
    const previa = porClave.get(clave);
    if (!previa) {
      porClave.set(clave, f);
      continue;
    }
    const conMonto = n(f.monto) > 0;
    const previaConMonto = n(previa.monto) > 0;
    const mejor = conMonto !== previaConMonto ? (conMonto ? f : previa) : Number(f.id) < Number(previa.id) ? f : previa;
    porClave.set(clave, mejor);
  }
  return [...porClave.values()];
}

/** Cuentas de las facturas de UNA cotización, a partir de sus documentos. */
export function cuentasDeCotizacion(lic: any, docs: any[]): Map<number, { factura: any; cuenta: Cuenta }> {
  const de = (...tipos: string[]) => docs.filter((d) => tipos.includes(d.tipo));
  const orden = (f: any) => `${String(f.fecha_factura || f.created_at || '9999')}|${String(f.id).padStart(12, '0')}`;
  const facturas = sinRepetidas(de(...TIPOS_FACTURA)).sort((a, b) => orden(a).localeCompare(orden(b)));
  const salida = new Map<number, { factura: any; cuenta: Cuenta }>();
  if (!facturas.length) return salida;

  const oc = de('orden_compra').reduce((s, d) => s + n(d.monto), 0);
  const totalCotizacion = n(lic?.total_con_iva);
  const baseLic = esParticular(lic) ? totalCotizacion : oc > 0 ? bruto(oc) : totalCotizacion > 0 ? totalCotizacion : bruto(lic?.total_sin_iva);
  const facturado = facturas.reduce((s, f) => s + Math.max(0, bruto(f.monto)), 0);

  const cuentas = facturas.map((f) => ({
    id: Number(f.id),
    base: n(f.monto) > 0 ? bruto(f.monto) : Math.max(0, baseLic - facturado),
    pagado: 0,
    nc: 0,
    nd: 0,
    multas: 0,
    abonos: 0,
    saldo: 0,
  }));
  const porId = new Map(cuentas.map((c) => [c.id, c]));
  const falta = (c: Cuenta) => c.base + c.nd - c.nc - c.multas - c.pagado;

  // Con vínculo a su factura se imputa a ella; suelto, en cascada desde la más antigua.
  const repartir = (lista: any[], montoDe: (d: any) => number, aplicar: (c: Cuenta, monto: number) => void) => {
    const sueltos: any[] = [];
    for (const d of lista) {
      const c = d.deriva_de_id != null ? porId.get(Number(d.deriva_de_id)) : undefined;
      if (c) aplicar(c, montoDe(d));
      else sueltos.push(d);
    }
    for (const d of sueltos) {
      let resto = montoDe(d);
      for (const c of cuentas) {
        if (resto <= 0) break;
        const f = falta(c);
        if (f <= 0) continue;
        const toma = Math.min(resto, f);
        aplicar(c, toma);
        resto -= toma;
      }
      if (resto > 0) aplicar(cuentas[cuentas.length - 1], resto);
    }
  };
  // Una nota emitida en Bsale que perdió su factura no descuenta de otra.
  const conSuFactura = (lista: any[]) => lista.filter((d) => d.bsale_id == null || (d.deriva_de_id != null && porId.has(Number(d.deriva_de_id))));

  repartir(conSuFactura(de('nota_debito')), (d) => n(d.monto), (c, m) => { c.nd += m; });
  repartir(conSuFactura(de('nota_credito')), (d) => n(d.monto), (c, m) => { c.nc += m; });
  repartir(de('multa'), (d) => n(d.monto), (c, m) => { c.multas += m; });
  repartir(
    de(...TIPOS_PAGO),
    // La devolución es un pago con signo contrario; la comisión del medio de pago también salda.
    (d) => Math.round((d.tipo === 'devolucion' ? -n(d.monto) : n(d.monto)) * 1.19) + n(d.comision_pago),
    (c, m) => { c.pagado += m; c.abonos += 1; },
  );

  for (const [i, c] of cuentas.entries()) {
    const saldo = Math.round(falta(c));
    const { id, ...cuenta } = c;
    salida.set(id, { factura: facturas[i], cuenta: { ...cuenta, saldo: lic?.ciclo_cerrado ? Math.max(0, saldo) : saldo } });
  }
  return salida;
}

/* Cubierta por sus pagos: lo mismo que `cuentaCubierta` de la pantalla, que
   es lo que Seguimiento de Pagos muestra como «Pagada» aunque nadie la haya
   marcado. Con eso el servidor deja el flag `pagada`, que es lo que leen
   Trazabilidad, Cobranza y los avisos de vencimiento (2026-12-18). Se pide
   además que quede dinero pagado: una factura anulada con todo devuelto no
   está pagada. */
export function cubiertaPorPagos(c: Cuenta): boolean {
  return c.base > 0 && c.abonos > 0 && c.pagado > 0 && c.saldo <= TOLERANCIA;
}

const DIA_MS = 86_400_000;
const utc = (iso: string) => Date.parse(`${iso}T00:00:00Z`);

export function vencimientoDe(fechaFactura: any, condicion: any): string | null {
  const f = String(fechaFactura || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f) || Number.isNaN(utc(f))) return null;
  return new Date(utc(f) + plazoDias(condicion) * DIA_MS).toISOString().slice(0, 10);
}

/** `hoy` = AAAA-MM-DD en Chile. Mismo orden de reglas que la columna «Estado». */
export function estadoDeFactura(f: any, c: Cuenta, lic: any, hoy: string): EstadoFactura {
  const vencimiento = vencimientoDe(f.fecha_factura, lic?.condicion_venta);
  const dias = vencimiento ? Math.round((utc(vencimiento) - utc(hoy)) / DIA_MS) : null;
  const marcadaSinMontos = Boolean(f.pagada) && c.abonos <= 0;
  const cargas = c.pagado + c.nc + c.multas;
  const descalce = cargas > 0 && !marcadaSinMontos && c.saldo > TOLERANCIA;
  const base = { vencimiento, dias_restantes: dias, saldo: marcadaSinMontos ? 0 : Math.max(0, c.saldo) };

  if (c.base > 0 && c.nc >= c.base - TOLERANCIA) return { ...base, saldo: 0, estado: 'Anulada con nota de crédito' };
  const enCuotas = n(f.cuotas_total) > 1 && !marcadaSinMontos && (cargas > 0 || esParticular(lic)) && c.saldo > TOLERANCIA;
  if (enCuotas) return { ...base, estado: `En cuotas ${Math.min(c.abonos, n(f.cuotas_total))}/${n(f.cuotas_total)}` };
  if (descalce) return { ...base, estado: 'Pendiente de pago' };
  if (f.pagada || (c.abonos > 0 && c.saldo <= TOLERANCIA)) return { ...base, saldo: 0, estado: 'Pagada' };
  if (dias == null) return { ...base, estado: 'Sin fecha' };
  if (dias < 0) return { ...base, estado: 'Vencida' };
  return { ...base, estado: dias <= 5 ? 'Por vencer' : 'En plazo' };
}
