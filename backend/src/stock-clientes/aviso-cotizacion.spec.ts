import { AVISO_APROBADA, AVISO_CREADA, correoAvisoManual, correoCotizacionLista, esCorreo, esPendienteAprobacion, esperaAvisoInicial } from './aviso-cotizacion';
import { LicitacionesService } from '../licitaciones/licitaciones.service';
import { PedidosFlujoService } from './pedidos-flujo.service';

/* (2026-12-30) «La notificación automática es solamente en la creación y las
   otras notificaciones por email deben ser disparadas manualmente». */

const creada = (espera?: boolean) => ({ tipo: AVISO_CREADA, metadata: espera === undefined ? null : { espera_aprobacion: espera } });

describe('esperaAvisoInicial', () => {
  it('solo la que nació pendiente de aprobación y aún no se avisa', () => {
    expect(esperaAvisoInicial([creada(true)])).toBe(true);
    expect(esperaAvisoInicial([creada(true), { tipo: AVISO_APROBADA }])).toBe(false);
    expect(esperaAvisoInicial([creada(false)])).toBe(false);
  });
  it('las anteriores al cambio y las que no tienen registro se dan por avisadas', () => {
    expect(esperaAvisoInicial([creada()])).toBe(false);
    expect(esperaAvisoInicial([])).toBe(false);
  });
});

describe('textos', () => {
  it('escapa lo que escribe la gente', () => {
    expect(correoAvisoManual({ cliente: 'A & B <x>', mensaje: '<b>hola</b>', sitio: 'https://s' }).cuerpoHtml).toContain('A &amp; B &lt;x&gt;');
    expect(correoAvisoManual({ mensaje: '<b>hola</b>', sitio: 'https://s' }).cuerpoHtml).not.toContain('<b>hola');
    expect(correoCotizacionLista({ pedidoId: 7, contacto: '<i>', monto: 119000, sitio: 'https://s' })).toMatchObject({ asunto: 'Tu cotización del pedido N° 7 está lista', cuerpoHtml: expect.stringContaining('$119.000') });
  });
  it('reconoce pendientes y correos', () => {
    expect([esPendienteAprobacion('Pendiente Aprobación Peso'), esPendienteAprobacion('En espera'), esCorreo('a@b.cl'), esCorreo(''), esCorreo(null)]).toEqual([true, false, true, false, false]);
  });
});

/* Base de mentira: cada tabla responde lo que diga `tablas`; se anota lo que se inserta. */
function base(tablas: Record<string, any>) {
  const insertado: { tabla: string; fila: any }[] = [];
  const from = (tabla: string) => {
    const datos = tablas[tabla] ?? [];
    const q: any = {
      insert: (fila: any) => { insertado.push({ tabla, fila }); return Promise.resolve({ data: null, error: null }); },
      update: (cambios: any) => ({ ...q, eq: () => ({ ...q, select: () => ({ single: async () => ({ data: { ...datos[0], ...cambios }, error: null }) }) }) }),
      single: async () => ({ data: datos[0] ?? null, error: null }),
      maybeSingle: async () => ({ data: datos[0] ?? null, error: null }),
      then: (ok: any) => Promise.resolve({ data: datos, error: null }).then(ok),
    };
    for (const m of ['select', 'eq', 'in', 'ilike', 'order', 'limit', 'neq', 'not', 'is', 'gte']) q[m] = () => q;
    return q;
  };
  return { insertado, supabase: { getClient: () => ({ from }) } as any };
}
const pedido = { id: 34, rut: '777777017', razon_social: 'Clínica', contacto_nombre: 'Ana', contacto_email: 'ana@clinica.cl', licitacion_id: 9, flujo_estado: 'por_revisar' };

function licitaciones(tablas: Record<string, any>) {
  const b = base(tablas);
  const enviarUno = jest.fn(async () => ({ enviado: true }));
  const s = new LicitacionesService(b.supabase, { enviarUno } as any, {} as any, {} as any, {} as any);
  return { s, enviarUno, insertado: b.insertado };
}

describe('LicitacionesService: guardar, aprobar y avisar', () => {
  it('guardar no avisa al cliente, aunque una pantalla antigua mande la bandera', async () => {
    const { s, enviarUno, insertado } = licitaciones({ licitaciones: [{ id: 9, estado: 'En espera' }], stock_solicitudes_cotizacion: [pedido] });
    await s.update(9, { notificar_cliente_cotizacion: true, observaciones: 'x' }, 'ventas@amsodentmedical.cl');
    expect(enviarUno).not.toHaveBeenCalled();
    expect(insertado.filter((x) => ['stock_cotizacion_mensajes', 'portal_actividades'].includes(x.tabla))).toEqual([]);
  });

  it('la primera aprobación avisa una vez; volver a aprobar, nada', async () => {
    const lic = { id: 9, estado: 'En espera', total_con_iva: 119000 };
    const primera = licitaciones({ stock_solicitudes_cotizacion: [pedido], portal_actividades: [creada(true)] });
    expect(await primera.s.avisarCotizacionAprobada(lic)).toMatchObject({ cliente: 'ana@clinica.cl' });
    expect(primera.enviarUno).toHaveBeenCalledTimes(1);
    const otra = licitaciones({ stock_solicitudes_cotizacion: [pedido], portal_actividades: [creada(true), { tipo: AVISO_APROBADA }] });
    expect(await otra.s.avisarCotizacionAprobada(lic)).toMatchObject({ cliente: null });
    expect(otra.enviarUno).not.toHaveBeenCalled();
    expect(otra.insertado).toEqual([]);
  });

  it('«Avisar al cliente» deja el mensaje en el portal y manda el correo', async () => {
    const { s, enviarUno, insertado } = licitaciones({ stock_solicitudes_cotizacion: [pedido] });
    expect(await s.avisarCliente(9, 'Cambiamos el precio', 'ventas@amsodentmedical.cl')).toMatchObject({ para: 'ana@clinica.cl', correo_enviado: true });
    expect(enviarUno).toHaveBeenCalledTimes(1);
    expect(insertado.find((x) => x.tabla === 'stock_cotizacion_mensajes')?.fila).toMatchObject({ solicitud_id: 34, mensaje: 'Cambiamos el precio', leido_cliente: false });
    expect(insertado.find((x) => x.tabla === 'licitaciones_acciones')?.fila.detalle).toContain('ana@clinica.cl');
  });

  it('sin pedido del portal no hay a quién avisar; sin correo queda solo en el portal', async () => {
    const sin = licitaciones({});
    expect(await sin.s.avisoCliente(9)).toEqual({ pedido: null });
    await expect(sin.s.avisarCliente(9, 'x')).rejects.toThrow('no viene de un pedido');
    const sinCorreo = licitaciones({ stock_solicitudes_cotizacion: [{ ...pedido, contacto_email: '' }] });
    expect(await sinCorreo.s.avisarCliente(9, 'x')).toMatchObject({ para: null, correo_enviado: false });
    expect(sinCorreo.enviarUno).not.toHaveBeenCalled();
  });
});

describe('PedidosFlujoService: al crear la cotización del pedido', () => {
  const crear = async (estado: string, reemplazada: number | null = null) => {
    const b = base({ licitaciones: [{ estado, total_con_iva: 119000 }] });
    const enviarUno = jest.fn(async () => ({ enviado: true }));
    const s: any = new (PedidosFlujoService as any)(b.supabase, { enviarUno });
    s.obtener = async () => pedido;
    s.estadoDe = () => 'en_revision';
    s.mover = async () => pedido;
    await s.marcarCotizacionEnviada(34, 9, 'ventas@amsodentmedical.cl', reemplazada);
    return { correos: enviarUno.mock.calls.length, aviso: b.insertado.find((x) => x.tabla === 'portal_actividades')?.fila };
  };
  it('sale el correo si ya está lista', async () => {
    expect(await crear('En espera')).toMatchObject({ correos: 1, aviso: { tipo: AVISO_CREADA, metadata: { espera_aprobacion: false } } });
  });
  it('si nace pendiente de aprobación, el correo espera', async () => {
    expect(await crear('Pendiente Aprobación')).toMatchObject({ correos: 0, aviso: { metadata: { espera_aprobacion: true } } });
  });
  it('cambiar la cotización del pedido por otra no manda correo', async () => {
    expect(await crear('En espera', 5)).toMatchObject({ correos: 0, aviso: { metadata: { espera_aprobacion: false } } });
  });
});
