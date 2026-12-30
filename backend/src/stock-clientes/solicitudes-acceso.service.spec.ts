import { SolicitudesAccesoService } from './solicitudes-acceso.service';
import { correosDemo } from './solicitudes-acceso';

/* (2026-12-29) «Solicitar demo gratis» comparte tabla y bandeja con «Solicitar
   acceso». Base falsa en memoria: solo lo que usa crear(). */
function armar({ sinClase = false } = {}) {
  const tablas: Record<string, any[]> = {
    portal_solicitudes_acceso: [],
    profiles: [{ email: 'admin@amsodent.cl', rol: 'admin' }],
    clientes: [],
    notificaciones: [],
  };
  const from = (tabla: string) => {
    const filtros: ((f: any) => boolean)[] = [];
    let accion: any = null;
    const resolver = () => {
      if (accion?.insert) {
        const filas = [].concat(accion.insert) as any[];
        if (sinClase && filas.some((f) => 'clase' in f)) return { data: null, error: { code: 'PGRST204', message: "Could not find the 'clase' column of 'portal_solicitudes_acceso' in the schema cache" } };
        const nuevas = filas.map((f, i) => ({ estado: 'pendiente', created_at: new Date().toISOString(), ...f, id: tablas[tabla].length + i + 1 }));
        tablas[tabla].push(...nuevas);
        return { data: accion.single ? nuevas[0] : nuevas, error: null };
      }
      const filas = tablas[tabla].filter((f) => filtros.every((x) => x(f)));
      if (accion?.update) filas.forEach((f) => Object.assign(f, accion.update));
      return { data: filas, error: null };
    };
    const q: any = {
      select: () => q,
      eq: (c: string, v: any) => (filtros.push((f) => f[c] === v), q),
      gte: () => q,
      order: () => q,
      limit: () => q,
      range: () => q,
      single: () => ((accion.single = true), q),
      insert: (f: any) => ((accion = { insert: f }), q),
      update: (f: any) => ((accion = { update: f }), q),
      then: (ok: any, no: any) => Promise.resolve(resolver()).then(ok, no),
    };
    return q;
  };
  const enviarUno = jest.fn(async (_c: any) => ({ enviado: true }));
  const servicio = new SolicitudesAccesoService({ getClient: () => ({ from }) } as any, { enviarUno } as any);
  const log = { warn: jest.fn(), error: jest.fn() };
  (servicio as any).log = log;
  return { servicio, tablas, enviarUno, log };
}
/* El correo sale aparte de la respuesta: se deja terminar antes de revisarlo. */
const reposo = () => new Promise((ok) => setTimeout(ok, 5));

const datos = {
  rut: '77.777.701-7', razon_social: 'Clínica Prueba', tipo: 'clinica', region: 'Ñuble', comuna: 'Chillán',
  contacto_nombre: 'Ana Soto', contacto_email: 'ana@clinica.cl', contacto_telefono: '+56 9 1234 5678', autoriza_datos: true,
};

describe('Solicitudes del portal: acceso y demo', () => {
  test('la demo queda marcada y avisa como demo', async () => {
    const { servicio, tablas } = armar();
    await expect(servicio.crear({ ...datos, clase: 'demo' }, null, null)).resolves.toEqual({ ok: true });
    expect(tablas.portal_solicitudes_acceso).toMatchObject([{ rut: '777777017', clase: 'demo' }]);
    expect(tablas.notificaciones).toMatchObject([{ user_email: 'admin@amsodent.cl', tipo: 'portal_solicitud_demo', link: '/portal-accesos?tab=solicitudes' }]);
  });

  test('pedir demo y después acceso deja dos solicitudes; repetir una la corrige', async () => {
    const { servicio, tablas } = armar();
    await servicio.crear({ ...datos, clase: 'demo' }, null, null);
    await servicio.crear(datos, null, null);
    await servicio.crear({ ...datos, clase: 'demo', mensaje: 'Martes' }, null, null);
    await servicio.crear({ ...datos, mensaje: 'Urgente' }, null, null);
    expect(tablas.portal_solicitudes_acceso.map((f) => [f.clase || 'acceso', f.mensaje])).toEqual([['demo', 'Martes'], ['acceso', 'Urgente']]);
    expect(tablas.notificaciones.map((n) => n.tipo)).toEqual(['portal_solicitud_demo', 'portal_solicitud_acceso']);
  });

  test('la demo se reenvía por correo a los dos encargados, y responder le llega a quien la pidió', async () => {
    const { servicio, tablas, enviarUno } = armar();
    tablas.clientes.push({ id: 1, rut: '77.777.701-7', nombre: 'Clínica Prueba' });
    await servicio.crear({ ...datos, clase: 'demo', intereses: ['stock'], mensaje: 'Martes\n<b>o jueves</b>' }, null, null);
    await reposo();
    expect(enviarUno).toHaveBeenCalledTimes(1);
    const correo = enviarUno.mock.calls[0][0];
    expect(correo).toMatchObject({ para: 'jer.consorcio@gmail.com', cc: ['lriquelme@amsodentmedical.cl'], replyTo: 'ana@clinica.cl', asunto: 'Solicitud de demo del portal: Clínica Prueba' });
    for (const t of ['77.777.701-7', 'Clínica dental', 'Chillán, Ñuble', 'Ana Soto', 'tel:+56912345678', 'Ya es cliente', 'Controlar su stock', 'Martes<br/>&lt;b&gt;o jueves&lt;/b&gt;']) expect(correo.cuerpoHtml).toContain(t);
  });

  test('dos clics no repiten el correo; corregir un dato sí avisa; pedir acceso no envía correo', async () => {
    const { servicio, enviarUno } = armar();
    await servicio.crear({ ...datos, clase: 'demo' }, null, null);
    await servicio.crear({ ...datos, clase: 'demo' }, null, null);
    await servicio.crear(datos, null, null);
    await reposo();
    expect(enviarUno).toHaveBeenCalledTimes(1);
    await servicio.crear({ ...datos, clase: 'demo', contacto_telefono: '+56 9 8765 4321' }, null, null);
    await reposo();
    expect(enviarUno.mock.calls.map((c) => c[0].asunto)).toEqual(['Solicitud de demo del portal: Clínica Prueba', 'Demo del portal (datos corregidos): Clínica Prueba']);
  });

  test('si el correo falla, la solicitud igual queda guardada y avisada', async () => {
    const { servicio, tablas, enviarUno, log } = armar();
    enviarUno.mockRejectedValue(new Error('535'));
    await expect(servicio.crear({ ...datos, clase: 'demo' }, null, null)).resolves.toEqual({ ok: true });
    await reposo();
    expect([tablas.portal_solicitudes_acceso.length, tablas.notificaciones.length, log.warn.mock.calls.length]).toEqual([1, 1, 1]);
  });

  test('DEMO_PORTAL_CORREOS reemplaza a los destinatarios', () => {
    expect(correosDemo(undefined)).toEqual(['jer.consorcio@gmail.com', 'lriquelme@amsodentmedical.cl']);
    expect(correosDemo('A@b.cl; c@d.cl, a@b.cl, malo')).toEqual(['a@b.cl', 'c@d.cl']);
    expect(correosDemo('')).toEqual([]);
  });

  test('sin la migración de la demo, pedir acceso sigue funcionando y la demo avisa que no está disponible', async () => {
    const { servicio, tablas } = armar({ sinClase: true });
    await expect(servicio.crear(datos, null, null)).resolves.toEqual({ ok: true });
    await expect(servicio.crear({ ...datos, contacto_email: 'luis@clinica.cl', clase: 'demo' }, null, null)).rejects.toMatchObject({ status: 503 });
    expect(tablas.portal_solicitudes_acceso).toHaveLength(1);
  });
});
