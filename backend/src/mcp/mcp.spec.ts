import { INestApplication, RequestMethod } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { createHash, randomBytes } from 'crypto';
import { json, urlencoded } from 'express';
import request from 'supertest';
import { LicitacionesService } from '../licitaciones/licitaciones.service';
import { MonitorService } from '../monitor/monitor.service';
import { ReporteriaService } from '../reporteria/reporteria.service';
import { SupabaseService } from '../supabase/supabase.service';
import { armarAcceso, herramientasDe, soloClientesDe, soloCotizacionesDe, soloFacturasDe } from './mcp.acceso';
import { clientePermitido, origenPermitido, retornoPermitido } from './mcp.config';
import { McpConsultasService, textoFiltro } from './mcp-consultas.service';
import { McpController, McpMetadatosController } from './mcp.controller';
import { McpOauthService, pkceCorrecto } from './mcp-oauth.service';
import { McpServidorService } from './mcp-servidor.service';

/* Base en memoria con lo justo de PostgREST. Filtra de verdad con eq, in, ilike,
   is y lt; el resto de los filtros solo se anotan para revisarlos. */
class Consulta {
  private filtros: ((f: any) => boolean)[] = [];
  private accion: 'select' | 'insert' | 'update' | 'delete' = 'select';
  private valores: any;
  private una = false;
  constructor(
    private base: BaseFalsa,
    private tabla: string,
  ) {}
  select() { return this; }
  insert(v: any) { this.accion = 'insert'; this.valores = v; return this; }
  update(v: any) { this.accion = 'update'; this.valores = v; return this; }
  delete() { this.accion = 'delete'; return this; }
  eq(c: string, v: any) { this.filtros.push((f) => String(f[c]) === String(v)); return this; }
  in(c: string, v: any[]) { this.filtros.push((f) => v.map(String).includes(String(f[c]))); return this; }
  is(c: string, v: any) { this.filtros.push((f) => (f[c] ?? null) === v); return this; }
  lt(c: string, v: any) { this.filtros.push((f) => f[c] < v); return this; }
  ilike(c: string, v: string) {
    const exp = new RegExp(`^${v.replace(/\\([\\%_])/g, '$1').split('%').map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`, 'i');
    this.filtros.push((f) => exp.test(String(f[c] ?? '')));
    return this;
  }
  or(v: string) { this.base.ors.push(v); return this; }
  order() { return this; }
  limit() { return this; }
  range() { return this; }
  single() { this.una = true; return this; }
  maybeSingle() { this.una = true; return this; }
  private correr() {
    const filas = (this.base.tablas[this.tabla] ||= []);
    if (this.accion !== 'select') this.base.escrituras.push(this.tabla);
    let salida: any[];
    if (this.accion === 'insert') {
      salida = (Array.isArray(this.valores) ? this.valores : [this.valores]).map((v) => ({ id: crypto.randomUUID(), creada_at: new Date().toISOString(), ...v }));
      filas.push(...salida);
    } else {
      salida = filas.filter((f) => this.filtros.every((p) => p(f)));
      if (this.accion === 'update') salida.forEach((f) => Object.assign(f, this.valores));
      if (this.accion === 'delete') this.base.tablas[this.tabla] = filas.filter((f) => !salida.includes(f));
    }
    return { data: this.una ? (salida[0] ?? null) : salida, error: null };
  }
  then(ok: any, mal?: any) { return Promise.resolve(this.correr()).then(ok, mal); }
}

class BaseFalsa {
  ors: string[] = [];
  escrituras: string[] = [];
  tablas: Record<string, any[]> = {};
  from(tabla: string) { return new Consulta(this, tabla); }
  // La sesión de la plataforma: el token es el id de la persona.
  auth = { getUser: async (t: string) => ({ data: { user: this.tablas.profiles.find((p) => p.id === t) || null }, error: null }) };
}

const ADMIN = 'a0000000-0000-4000-8000-000000000001';
const VENDEDORA = 'a0000000-0000-4000-8000-000000000002';
const SIN_PERMISO = 'a0000000-0000-4000-8000-000000000003';
const PERFIL = 'b0000000-0000-4000-8000-000000000001';
const RETORNO = 'https://claude.ai/api/mcp/auth_callback';
const CLIENTE = 'https://claude.ai/oauth/mcp-oauth-client-metadata';

describe('Conector de Claude', () => {
  let app: INestApplication;
  let db: BaseFalsa;
  let monitor: { registrar: jest.Mock };
  const previo = { ...process.env };

  beforeEach(async () => {
    process.env.MCP_URL_PUBLICA = 'https://backend.ejemplo.cl';
    process.env.PUBLIC_APP_URL = 'https://web.ejemplo.cl';
    db = new BaseFalsa();
    db.tablas = {
      profiles: [
        { id: ADMIN, email: 'admin@a.cl', nombre: 'Admin', rol: 'admin' },
        { id: VENDEDORA, email: 'vende_1@a.cl', nombre: 'Vende', rol: 'ventas', permission_profile_id: PERFIL },
        { id: SIN_PERMISO, email: 'otra@a.cl', nombre: 'Otra', rol: 'ventas' },
      ],
      permission_profiles: [{ id: PERFIL, permisos: ['cotizaciones', 'clientes', 'productos', 'conector_claude'] }],
      licitaciones: [
        { id: 1, id_licitacion: 'COT-1', nombre_entidad: 'Clínica Uno', creado_por: 'Vende_1@a.cl', total_sin_iva: 100, total_con_iva: 119 },
        { id: 2, id_licitacion: 'COT-2', nombre_entidad: 'Clínica Dos', creado_por: 'vendeX1@a.cl', total_sin_iva: 200, total_con_iva: 238 },
      ],
      items_licitacion: [{ licitacion_id: 1, producto: 'Guante', cantidad: 2, valor_unitario: 50, costo: 30 }],
      licitacion_documentos: [],
    };
    monitor = { registrar: jest.fn() };
    const modulo = await Test.createTestingModule({
      controllers: [McpController, McpMetadatosController],
      providers: [
        McpOauthService,
        McpConsultasService,
        McpServidorService,
        { provide: SupabaseService, useValue: { getClient: () => db } },
        { provide: LicitacionesService, useValue: {} },
        { provide: ReporteriaService, useValue: {} },
        { provide: MonitorService, useValue: monitor },
      ],
    }).compile();
    app = modulo.createNestApplication({ bodyParser: false });
    app.use(json());
    app.use(urlencoded({ extended: true }));
    app.setGlobalPrefix('api', { exclude: [{ path: '.well-known/*ruta', method: RequestMethod.GET }] });
    await app.init();
  });
  afterEach(async () => {
    await app.close();
    process.env = { ...previo };
  });

  const http = () => request(app.getHttpServer());
  const verificador = randomBytes(32).toString('base64url');
  const solicitud = (extra: Record<string, any> = {}) => ({
    response_type: 'code',
    client_id: CLIENTE,
    redirect_uri: RETORNO,
    code_challenge: createHash('sha256').update(verificador).digest('base64url'),
    code_challenge_method: 'S256',
    state: 'xyz',
    resource: 'https://backend.ejemplo.cl/api/mcp',
    ...extra,
  });
  const autorizar = (quien: string, s = solicitud(), aprueba = true) =>
    http().post('/api/mcp/autorizar').set('Authorization', `Bearer ${quien}`).send({ solicitud: s, aprueba });
  const codigoDe = async (quien: string) => {
    const r = await autorizar(quien).expect(200);
    return new URL(r.body.redirigir_a).searchParams.get('code')!;
  };
  const canjear = (code: string, extra: Record<string, any> = {}) =>
    http().post('/api/mcp/oauth/token').type('form').send({ grant_type: 'authorization_code', code, client_id: CLIENTE, redirect_uri: RETORNO, code_verifier: verificador, ...extra });
  const renovar = (refresh_token: string) => http().post('/api/mcp/oauth/token').type('form').send({ grant_type: 'refresh_token', refresh_token, client_id: CLIENTE });
  const tokensDe = async (quien: string) => (await canjear(await codigoDe(quien)).expect(200)).body;
  const rpc = (token: string, method: string, params: any = {}) =>
    http()
      .post('/api/mcp')
      .set('Authorization', `Bearer ${token}`)
      .set('Accept', 'application/json, text/event-stream')
      .set('MCP-Protocol-Version', '2025-11-25')
      .send({ jsonrpc: '2.0', id: 1, method, params });
  const resultado = (r: any) => {
    const t: string = r.text;
    const linea = t.split('\n').find((l) => l.startsWith('data: {'));
    return JSON.parse(linea ? linea.slice(6) : t).result;
  };
  const llamar = async (token: string, name: string, args: any = {}) => resultado(await rpc(token, 'tools/call', { name, arguments: args }).expect(200));

  it('sin autorizar responde 401 y dice dónde pedir permiso', async () => {
    const r = await http().post('/api/mcp').send({}).expect(401);
    expect(r.headers['www-authenticate']).toContain('resource_metadata="https://backend.ejemplo.cl/.well-known/oauth-protected-resource/api/mcp"');
    const recurso = await http().get('/.well-known/oauth-protected-resource/api/mcp').expect(200);
    expect(recurso.body.resource).toBe('https://backend.ejemplo.cl/api/mcp');
    expect(recurso.body.authorization_servers).toEqual(['https://backend.ejemplo.cl']);
    const servidor = await http().get('/.well-known/oauth-authorization-server').expect(200);
    expect(servidor.body).toMatchObject({
      issuer: 'https://backend.ejemplo.cl',
      authorization_endpoint: 'https://web.ejemplo.cl/conector-claude/autorizar',
      code_challenge_methods_supported: ['S256'],
      client_id_metadata_document_supported: true,
    });
  });

  it('el token de la plataforma no sirve en el conector', async () => {
    await rpc(ADMIN, 'tools/list').expect(401);
  });

  it('recorrido completo: autorizar, canjear, listar y consultar', async () => {
    const r = await autorizar(ADMIN).expect(200);
    const vuelta = new URL(r.body.redirigir_a);
    expect(vuelta.origin + vuelta.pathname).toBe(RETORNO);
    expect(vuelta.searchParams.get('state')).toBe('xyz');
    expect(vuelta.searchParams.get('iss')).toBe('https://backend.ejemplo.cl');

    const t = (await canjear(vuelta.searchParams.get('code')!).expect(200)).body;
    expect(t.token_type).toBe('Bearer');
    // En la base queda solo la huella.
    expect(JSON.stringify(db.tablas)).not.toContain(t.access_token);
    expect(JSON.stringify(db.tablas)).not.toContain(t.refresh_token);

    const inicio = resultado(await rpc(t.access_token, 'initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'p', version: '1' } }).expect(200));
    expect(inicio.serverInfo.name).toBe('amsodent');
    const { tools } = resultado(await rpc(t.access_token, 'tools/list').expect(200));
    expect(tools).toHaveLength(10);
    expect(tools.every((x: any) => x.annotations.readOnlyHint === true && x.title)).toBe(true);

    const salida = await llamar(t.access_token, 'ver_cotizacion', { numero: '1' });
    expect(JSON.parse(salida.content[0].text).productos[0]).toMatchObject({ producto: 'Guante', costo_unitario_neto: 30 });
    expect(monitor.registrar).toHaveBeenCalledWith(expect.objectContaining({ tipo: 'mcp', usuario_email: 'admin@a.cl' }));
  });

  it('atiende también la versión 2026-07-28 del protocolo, sin saludo previo', async () => {
    const t = await tokensDe(ADMIN);
    const pedir = (method: string, params: any, nombre?: string) => {
      const r = http()
        .post('/api/mcp')
        .set('Authorization', `Bearer ${t.access_token}`)
        .set('Accept', 'application/json, text/event-stream')
        .set('MCP-Protocol-Version', '2026-07-28')
        .set('Mcp-Method', method);
      if (nombre) r.set('Mcp-Name', nombre);
      return r.send({
        jsonrpc: '2.0',
        id: 7,
        method,
        params: { ...params, _meta: { 'io.modelcontextprotocol/protocolVersion': '2026-07-28', 'io.modelcontextprotocol/clientCapabilities': {} } },
      });
    };
    await pedir('server/discover', {}).expect(200);
    expect(resultado(await pedir('tools/list', {}).expect(200)).tools).toHaveLength(10);
    const r = resultado(await pedir('tools/call', { name: 'buscar_cotizaciones', arguments: { limite: 1 } }, 'buscar_cotizaciones').expect(200));
    expect(JSON.parse(r.content[0].text).hay_mas).toBe(true);
  });

  it('una vendedora ve solo lo suyo, sin costos ni consultas de otros módulos', async () => {
    const t = await tokensDe(VENDEDORA);
    const { tools } = resultado(await rpc(t.access_token, 'tools/list').expect(200));
    const nombres = tools.map((x: any) => x.name);
    expect(nombres).not.toContain('facturas_por_cobrar');
    expect(nombres).not.toContain('generar_reporte');

    const lista = JSON.parse((await llamar(t.access_token, 'buscar_cotizaciones')).content[0].text);
    // El «_» del correo no es comodín: vendeX1@a.cl no es ella.
    expect(lista.resultados.map((l: any) => l.id)).toEqual([1]);
    expect(lista.alcance).toBeTruthy();
    const propia = JSON.parse((await llamar(t.access_token, 'ver_cotizacion', { numero: '1' })).content[0].text);
    expect(propia.productos[0]).not.toHaveProperty('costo_unitario_neto');
    const ajena = await llamar(t.access_token, 'ver_cotizacion', { numero: '2' });
    expect(ajena.isError).toBe(true);
    expect(ajena.content[0].text).not.toContain('Clínica Dos');
  });

  it('consultar no escribe en ninguna tabla del negocio', async () => {
    const t = await tokensDe(ADMIN);
    db.escrituras = [];
    await llamar(t.access_token, 'buscar_cotizaciones', { texto: 'x' });
    await llamar(t.access_token, 'ver_cotizacion', { numero: '1' });
    expect(db.escrituras.filter((x) => !x.startsWith('mcp_'))).toEqual([]);
  });

  it('sin el permiso del conector no se puede autorizar', async () => {
    await autorizar(SIN_PERMISO).expect(403);
    expect(db.tablas.mcp_credenciales).toBeUndefined();
  });

  it('quitar el permiso o bloquear a la persona corta el acceso de inmediato', async () => {
    const t = await tokensDe(VENDEDORA);
    await rpc(t.access_token, 'tools/list').expect(200);
    db.tablas.permission_profiles[0].permisos = ['cotizaciones'];
    await rpc(t.access_token, 'tools/list').expect(401);
    db.tablas.permission_profiles[0].permisos = ['cotizaciones', 'conector_claude'];
    await rpc(t.access_token, 'tools/list').expect(200);
    db.tablas.profiles[1].bloqueado = true;
    await rpc(t.access_token, 'tools/list').expect(401);
    await renovar(t.refresh_token).expect(400);
  });

  it('rechaza retornos, aplicaciones y solicitudes que no son de Claude', async () => {
    for (const mal of [
      { redirect_uri: 'https://malo.cl/api/mcp/auth_callback' },
      { redirect_uri: 'https://claude.ai.malo.cl/api/mcp/auth_callback' },
      { client_id: 'https://malo.cl/claude.ai' },
      { code_challenge_method: 'plain' },
      { code_challenge: undefined },
      { resource: 'https://otro.cl/api/mcp' },
    ]) {
      await autorizar(ADMIN, solicitud(mal)).expect(400);
      await autorizar(ADMIN, solicitud(mal), false).expect(400); // tampoco redirige al rechazar
    }
    const no = await autorizar(ADMIN, solicitud(), false).expect(200);
    expect(new URL(no.body.redirigir_a).searchParams.get('error')).toBe('access_denied');
  });

  it('el código sirve una vez; repetirlo corta la conexión', async () => {
    const code = await codigoDe(ADMIN);
    expect((await canjear(code, { code_verifier: 'x'.repeat(43) }).expect(400)).body.error).toBe('invalid_grant');
    await canjear(code, { redirect_uri: 'https://claude.com/api/mcp/auth_callback' }).expect(400);
    const t = (await canjear(code).expect(200)).body;
    await canjear(code).expect(400);
    await rpc(t.access_token, 'tools/list').expect(401);
  });

  it('renueva rotando el token; reutilizar uno antiguo corta la conexión', async () => {
    const t = await tokensDe(ADMIN);
    const t2 = (await renovar(t.refresh_token).expect(200)).body;
    expect(t2.refresh_token).not.toBe(t.refresh_token);
    await rpc(t.access_token, 'tools/list').expect(200); // el anterior vale hasta vencer
    await renovar(t.refresh_token).expect(200); // reintento de red, dentro del minuto
    for (const c of db.tablas.mcp_credenciales) if (c.usada_at) c.usada_at = new Date(Date.now() - 120_000).toISOString();
    expect((await renovar(t.refresh_token).expect(400)).body.error).toBe('invalid_grant');
    await rpc(t2.access_token, 'tools/list').expect(401);
  });

  it('un token vencido deja de servir', async () => {
    const t = await tokensDe(ADMIN);
    for (const c of db.tablas.mcp_credenciales) c.expira_at = new Date(Date.now() - 1000).toISOString();
    await rpc(t.access_token, 'tools/list').expect(401);
    await renovar(t.refresh_token).expect(400);
  });

  it('cada uno desconecta lo suyo; administración, lo de todos', async () => {
    const t = await tokensDe(VENDEDORA);
    const id = db.tablas.mcp_conexiones[0].id;
    await http().delete(`/api/mcp/conexiones/${id}`).set('Authorization', `Bearer ${SIN_PERMISO}`).expect(404);
    await rpc(t.access_token, 'tools/list').expect(200);
    const lista = await http().get('/api/mcp/conexiones').set('Authorization', `Bearer ${ADMIN}`).expect(200);
    expect(lista.body.conexiones).toHaveLength(1);
    await http().delete(`/api/mcp/conexiones/${id}`).set('Authorization', `Bearer ${ADMIN}`).expect(200);
    await rpc(t.access_token, 'tools/list').expect(401);

    const t2 = await tokensDe(VENDEDORA);
    await http().post('/api/mcp/oauth/revocar').type('form').send({ token: t2.refresh_token }).expect(200);
    await rpc(t2.access_token, 'tools/list').expect(401);
  });

  it('registro dinámico: solo con retornos de Claude', async () => {
    const r = await http().post('/api/mcp/oauth/registro').send({ redirect_uris: [RETORNO] }).expect(201);
    expect(clientePermitido(r.body.client_id)).toBe(true);
    await http().post('/api/mcp/oauth/registro').send({ redirect_uris: [RETORNO, 'https://malo.cl/x'] }).expect(400);
  });

  it('no atiende páginas de otros sitios', async () => {
    const t = await tokensDe(ADMIN);
    await rpc(t.access_token, 'tools/list').set('Origin', 'https://malo.cl').expect(403);
  });
});

describe('reglas', () => {
  it('retornos y clientes', () => {
    expect(retornoPermitido('http://localhost:3118/callback')).toBe(true);
    expect(retornoPermitido('http://127.0.0.1/callback')).toBe(true);
    for (const u of ['http://localhost:3118@malo.cl/callback', 'http://localhost.malo.cl/callback', 'https://claude.ai/otra', 'javascript:alert(1)', undefined, ['x']]) {
      expect(retornoPermitido(u)).toBe(false);
    }
    for (const c of ['http://claude.ai/x', 'https://claude.ai@malo.cl/x', 'https://claude.ai:8443/x', '', null]) expect(clientePermitido(c)).toBe(false);
    expect(origenPermitido(undefined)).toBe(true);
    expect(origenPermitido('null')).toBe(false);
  });

  it('PKCE (ejemplo del RFC 7636)', () => {
    expect(pkceCorrecto('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk', 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM')).toBe(true);
    expect(pkceCorrecto('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXX', 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM')).toBe(false);
    expect(pkceCorrecto(undefined, '')).toBe(false);
  });

  it('el texto de búsqueda no puede agregar filtros', () => {
    expect(textoFiltro('a%,id.gt.0),or(x.eq."1"')).toBe('a id.gt.0 or x.eq. 1');
  });

  it('alcance por rol', () => {
    const p = (rol: string, permisos?: string[]) => armarAcceso({ id: '1', email: 'V@a.cl', rol }, permisos);
    expect(soloCotizacionesDe(p('ventas'))).toBe('v@a.cl');
    expect(soloCotizacionesDe(p('ventas', ['cotizaciones', 'cotizaciones_todas']))).toBeNull();
    expect(soloFacturasDe(p('ventas', ['seguimiento_pagos', 'cotizaciones_todas']))).toBe('v@a.cl');
    expect(soloCotizacionesDe(p('jefe_ventas'))).toBeNull();
    expect(soloClientesDe(p('ventas', ['mis_clientes']))).toBe('v@a.cl');
    expect(soloClientesDe(p('ventas'))).toBeNull();
    expect(herramientasDe(p('contabilidad'))).toEqual(['consultar_stock', 'facturas_por_cobrar', 'procesos_mercado_publico']);
    expect(herramientasDe(p('admin'))).toHaveLength(10);
  });
});
