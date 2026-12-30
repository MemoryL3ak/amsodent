import { SolicitudesAccesoService } from './solicitudes-acceso.service';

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
  const servicio = new SolicitudesAccesoService({ getClient: () => ({ from }) } as any);
  (servicio as any).log = { warn: jest.fn(), error: jest.fn() };
  return { servicio, tablas };
}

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

  test('sin la migración de la demo, pedir acceso sigue funcionando y la demo avisa que no está disponible', async () => {
    const { servicio, tablas } = armar({ sinClase: true });
    await expect(servicio.crear(datos, null, null)).resolves.toEqual({ ok: true });
    await expect(servicio.crear({ ...datos, contacto_email: 'luis@clinica.cl', clase: 'demo' }, null, null)).rejects.toMatchObject({ status: 503 });
    expect(tablas.portal_solicitudes_acceso).toHaveLength(1);
  });
});
