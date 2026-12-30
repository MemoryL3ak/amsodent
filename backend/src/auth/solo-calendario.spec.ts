import { readFileSync, readdirSync } from 'fs';
import { join, relative } from 'path';
import { RequestMethod } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AudiovisualController } from '../audiovisual/audiovisual.controller';
import { AudiovisualService } from '../audiovisual/audiovisual.service';
import { ClientesController } from '../clientes/clientes.controller';
import { ClientesService } from '../clientes/clientes.service';
import { LicitacionesController } from '../licitaciones/licitaciones.controller';
import { puedeConectar, armarAcceso } from '../mcp/mcp.acceso';
import { SupabaseService } from '../supabase/supabase.service';
import { UsuariosController } from '../usuarios/usuarios.controller';
import { UsuariosService } from '../usuarios/usuarios.service';
import { AuthController } from './auth.controller';
import { AuthGuard } from './auth.guard';
import { BuzonGuard } from './buzon.guard';
import { olvidarBloqueados } from './bloqueados';
import { olvidarPerfil } from './perfil-requerido';
import { MODULOS, permisosDeUsuario, permisosEfectivos } from './permisos';
import { accesoSoloCalendario, aperturaSoloCalendario, esSoloCalendario } from './solo-calendario';

/* (2026-12-30) Usuarios «solo calendario»: todo cerrado salvo lo marcado. */

const PERFILES = [
  { id: 'u-ver', email: 'mira@x.cl', nombre: 'Mira', rol: 'calendario_ver' },
  { id: 'u-editar', email: 'edita@x.cl', nombre: 'Edita', rol: 'Calendario_Editar ' },
  { id: 'u-ventas', email: 'vende@x.cl', nombre: 'Vende', rol: 'ventas' },
  { id: 'u-admin', email: 'admin@x.cl', nombre: 'Admin', rol: 'admin' },
];

/* Base de mentira con lo que usan los guards: el token es el id de la persona. */
function base(perfiles: any[] = PERFILES) {
  const filas = perfiles.map((p) => ({ ...p }));
  const consulta = () => {
    let lista = filas;
    let cambios: any = null;
    const q: any = {
      select: () => q,
      order: () => q,
      update: (c: any) => { cambios = c; return q; },
      eq: (k: string, v: any) => { lista = lista.filter((f: any) => f[k] === v); return q; },
      maybeSingle: async () => ({ data: lista[0] || null, error: null }),
      single: async () => { if (cambios) Object.assign(lista[0], cambios); return { data: lista[0], error: null }; },
      then: (ok: any) => ok({ data: lista, error: null }),
    };
    return q;
  };
  const client = { from: consulta, auth: { getUser: async (t: string) => ({ data: { user: filas.find((f) => f.id === t) ? { id: t } : null }, error: null }) } };
  return { getClient: () => client } as any;
}

const contexto = (id: string, ruta: any) =>
  ({ getHandler: () => ruta, switchToHttp: () => ({ getRequest: () => ({ headers: { authorization: `Bearer ${id}` } }) }) }) as any;

const rutasDe = (clase: any) =>
  Object.getOwnPropertyNames(clase.prototype)
    .map((n) => ({ nombre: n, fn: clase.prototype[n], metodo: Reflect.getMetadata('method', clase.prototype[n]) }))
    .filter((r) => r.metodo !== undefined);

beforeEach(() => { olvidarPerfil(); olvidarBloqueados(); });

describe('permisos de los usuarios «solo calendario»', () => {
  it('reconoce los dos roles y ningún otro', () => {
    expect(accesoSoloCalendario('calendario_ver')).toBe('ver');
    expect(accesoSoloCalendario(' Calendario_Editar ')).toBe('editar');
    for (const r of ['admin', 'ventas', 'jefe_ventas', 'contabilidad', 'Usuario', '', null, undefined]) expect(esSoloCalendario(r)).toBe(false);
  });

  it('solo tienen el calendario, aunque les quede un perfil de permisos amplio', () => {
    expect(permisosEfectivos('calendario_ver')).toEqual(['audiovisual']);
    expect(permisosEfectivos('calendario_editar', [...MODULOS])).toEqual(['audiovisual']);
    expect(permisosDeUsuario('calendario_ver', null, 'ventas@amsodentmedical.cl')).toEqual(['audiovisual']); // ni la caja de la tienda
  });

  it('no pueden conectar Claude', () => {
    expect(puedeConectar(armarAcceso({ id: 'x', email: 'mira@x.cl', nombre: 'Mira', rol: 'calendario_editar' } as any, [...MODULOS]) as any)).toBe(false);
  });
});

describe('rutas abiertas a los usuarios «solo calendario»', () => {
  const guard = () => new AuthGuard(base());
  const pasa = (id: string, ruta: any) => guard().canActivate(contexto(id, ruta)).then(() => true, (e) => { if (e?.getResponse?.()?.codigo !== 'solo_calendario') throw e; return false; });

  it('calendario: leer los dos, agregar y editar solo quien edita, eliminar ninguno', async () => {
    const rutas = rutasDe(AudiovisualController);
    expect(rutas.length).toBeGreaterThanOrEqual(14);
    for (const r of rutas) {
      const lee = r.metodo === RequestMethod.GET;
      const escribe = r.metodo === RequestMethod.POST || r.metodo === RequestMethod.PUT;
      expect([r.nombre, await pasa('u-ver', r.fn), await pasa('u-editar', r.fn)]).toEqual([r.nombre, lee, lee || escribe]);
    }
  });

  it('cotizaciones, clientes y usuarios: ninguna ruta', async () => {
    for (const clase of [LicitacionesController, ClientesController, UsuariosController]) {
      const rutas = rutasDe(clase);
      expect(rutas.length).toBeGreaterThan(5);
      for (const r of rutas) expect([r.nombre, await pasa('u-ver', r.fn), await pasa('u-editar', r.fn)]).toEqual([r.nombre, false, false]);
    }
  });

  it('su propio perfil sí, para saber quién entró', async () => {
    expect(await pasa('u-ver', AuthController.prototype.getProfile)).toBe(true);
  });

  it('al resto del equipo no le cambia nada', async () => {
    for (const clase of [LicitacionesController, AudiovisualController]) for (const r of rutasDe(clase)) {
      expect(await pasa('u-ventas', r.fn)).toBe(true);
      expect(await pasa('u-admin', r.fn)).toBe(true);
    }
  });

  it('el correo (BuzonGuard) también queda cerrado', async () => {
    const buzon = new BuzonGuard(base());
    const ruta = () => null;
    await expect(buzon.canActivate(contexto('u-editar', ruta))).rejects.toMatchObject({ status: 403 });
    await expect(buzon.canActivate(contexto('u-ventas', ruta))).resolves.toBe(true);
  });

  it('solo hay rutas abiertas donde corresponde', () => {
    const raiz = join(__dirname, '..');
    const halladas: string[] = [];
    const recorrer = (dir: string) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const ruta = join(dir, e.name);
        if (e.isDirectory()) recorrer(ruta);
        else if (e.name.endsWith('.controller.ts') && /@AbiertoASoloCalendario\(/.test(readFileSync(ruta, 'utf8'))) halladas.push(relative(raiz, ruta).replace(/\\/g, '/'));
      }
    };
    recorrer(raiz);
    expect(halladas.sort()).toEqual(['audiovisual/audiovisual.controller.ts', 'auth/auth.controller.ts', 'monitor/monitor.controller.ts']);
    expect(rutasDe(AuthController).filter((r) => aperturaSoloCalendario(r.fn)).map((r) => r.nombre)).toEqual(['getProfile']);
  });
});

describe('con el servidor en marcha', () => {
  it('el pedido llega al calendario y en lo demás responde 403', async () => {
    const siempre = (extra: any = {}) => new Proxy(extra, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({ ok: true })) });
    const modulo = await Test.createTestingModule({
      controllers: [AudiovisualController, ClientesController],
      providers: [
        { provide: SupabaseService, useValue: base() },
        { provide: AudiovisualService, useValue: siempre() },
        { provide: ClientesService, useValue: siempre() },
      ],
    }).useMocker(() => siempre()).compile();
    const app = modulo.createNestApplication({ logger: false });
    await app.listen(0, '127.0.0.1');
    try {
      const url = await app.getUrl();
      const pedir = async (id: string, method: string, ruta: string) =>
        (await fetch(url + ruta, { method, headers: { authorization: `Bearer ${id}`, 'content-type': 'application/json' }, body: method === 'POST' ? '{}' : undefined })).status;
      const casos: [string, string, number, number, number][] = [
        // método, ruta, solo ver, ver y editar, administrador
        ['GET', '/audiovisual/calendario', 200, 200, 200],
        ['GET', '/audiovisual/dias/2026-12-30', 200, 200, 200],
        ['POST', '/audiovisual/actividades', 403, 201, 201],
        ['DELETE', '/audiovisual/actividades/1', 403, 403, 200],
        ['DELETE', '/audiovisual/archivos/1', 403, 403, 200],
        ['GET', '/clientes', 403, 403, 200],
        ['GET', '/clientes/1', 403, 403, 200],
      ];
      for (const [metodo, ruta, ver, editar, admin] of casos) {
        expect([metodo, ruta, await pedir('u-ver', metodo, ruta), await pedir('u-editar', metodo, ruta), await pedir('u-admin', metodo, ruta)]).toEqual([metodo, ruta, ver, editar, admin]);
      }
      expect(await pedir('u-ventas', 'GET', '/audiovisual/calendario')).toBe(403); // sigue exigiendo el módulo
      expect(await pedir('u-ventas', 'GET', '/clientes')).toBe(200);
      expect(await pedir('nadie', 'GET', '/audiovisual/calendario')).toBe(401);
    } finally {
      await app.close();
    }
  });
});

describe('usuarios «solo calendario» en la pantalla de Usuarios', () => {
  it('no salen en la lista del equipo; con «todos» sí', async () => {
    const s = new UsuariosService(base());
    expect(((await s.getProfiles()) as any[]).map((p) => p.id)).toEqual(['u-ventas', 'u-admin']);
    expect(await s.getProfiles(true)).toHaveLength(4);
  });

  it('al pasar a alguien a «solo calendario» pierde su perfil de permisos y rige de inmediato', async () => {
    const db = base([{ id: 'u1', email: 'a@x.cl', rol: 'ventas', permission_profile_id: 'p1' }]);
    const guard = new AuthGuard(db);
    const ruta = LicitacionesController.prototype.findAll;
    await expect(guard.canActivate(contexto('u1', ruta))).resolves.toBe(true);
    const r: any = await new UsuariosService(db).updateProfile('u1', { rol: 'calendario_ver', permission_profile_id: 'p1' });
    expect(r.permission_profile_id).toBeNull();
    await expect(guard.canActivate(contexto('u1', ruta))).rejects.toMatchObject({ status: 403 });
  });
});
