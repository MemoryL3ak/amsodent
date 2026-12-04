import { CampanasWhatsappService } from './campanas-whatsapp.service';
import { ERROR_CORTADO } from './campanas-whatsapp';

/* El servicio del WhatsApp automático contra una base y un Green API de
   mentira: la cola, el envío de a uno, las pausas, los fallos y las
   respuestas. Escribe a clientes reales, así que se prueba el camino entero. */

const copia = (x: any) => JSON.parse(JSON.stringify(x));

class Consulta {
  private filtros: ((r: any) => boolean)[] = [];
  private orden: { col: string; asc: boolean } | null = null;
  private tope: number | null = null;
  private modo: 'select' | 'update' | 'upsert' | 'insert' = 'select';
  private datos: any = null;
  private uno = false;
  private devolver = false;
  constructor(
    private db: BaseFalsa,
    private tabla: string,
  ) {}
  select() {
    if (this.modo !== 'select') this.devolver = true;
    return this;
  }
  eq(c: string, v: any) {
    this.filtros.push((r) => r[c] === v);
    return this;
  }
  in(c: string, lista: any[]) {
    this.filtros.push((r) => lista.includes(r[c]));
    return this;
  }
  lte(c: string, v: any) {
    this.filtros.push((r) => r[c] != null && String(r[c]) <= String(v));
    return this;
  }
  lt(c: string, v: any) {
    this.filtros.push((r) => r[c] != null && String(r[c]) < String(v));
    return this;
  }
  gte(c: string, v: any) {
    this.filtros.push((r) => r[c] != null && String(r[c]) >= String(v));
    return this;
  }
  order(col: string, o: any = {}) {
    this.orden = { col, asc: o.ascending !== false };
    return this;
  }
  limit(n: number) {
    this.tope = n;
    return this;
  }
  range(a: number, b: number) {
    this.tope = b - a + 1;
    return this;
  }
  maybeSingle() {
    this.uno = true;
    return this;
  }
  update(d: any) {
    this.modo = 'update';
    this.datos = d;
    return this;
  }
  upsert(filas: any[]) {
    this.modo = 'upsert';
    this.datos = filas;
    return this;
  }
  insert(filas: any) {
    this.modo = 'insert';
    this.datos = filas;
    return this;
  }
  then(ok: any, mal?: any) {
    return Promise.resolve(this.correr()).then(ok, mal);
  }
  private correr() {
    const t = (this.db.tablas[this.tabla] ||= []);
    if (this.modo === 'insert') {
      const filas = (Array.isArray(this.datos) ? this.datos : [this.datos]).map((f: any) => ({ id: ++this.db.secuencia, ...copia(f) }));
      t.push(...filas);
      return { data: filas, error: null };
    }
    if (this.modo === 'upsert') {
      for (const f of this.datos) {
        const i = t.findIndex((x) => x.id === f.id);
        if (i >= 0) Object.assign(t[i], copia(f));
        else t.push(copia(f));
      }
      return { data: null, error: null };
    }
    let filas = t.filter((r) => this.filtros.every((f) => f(r)));
    if (this.modo === 'update') {
      for (const f of filas) Object.assign(f, copia(this.datos));
      return { data: this.devolver ? filas.map(copia) : null, error: null };
    }
    if (this.orden) {
      const { col, asc } = this.orden;
      filas = [...filas].sort((a, b) => (String(a[col] ?? '') < String(b[col] ?? '') ? -1 : String(a[col] ?? '') > String(b[col] ?? '') ? 1 : 0) * (asc ? 1 : -1));
    }
    if (this.tope != null) filas = filas.slice(0, this.tope);
    const data = filas.map(copia);
    return { data: this.uno ? (data[0] ?? null) : data, error: null };
  }
}

class BaseFalsa {
  secuencia = 100;
  tablas: Record<string, any[]> = { campanas_flujo: [], campanas_flujo_contactos: [], notificaciones: [] };
  from(t: string) {
    return new Consulta(this, t);
  }
}

const CAMPANA = { id: 1, nombre: 'Navidad', estado: 'activa', dias_mailing: 3, dias_whatsapp: 2, mensaje_whatsapp: 'Hola {nombre}, ¿viste el correo?', creado_por: 'ana@amsodent.cl', whatsapp_auto: false, whatsapp_auto_por: null };

const contacto = (id: number, extra: any = {}) => ({
  id,
  campana_id: 1,
  email: `c${id}@clinica.cl`,
  nombre: `Clínica ${id}`,
  saludo: `Clínica ${id}`,
  telefono: `+56 9 8765 43${String(id).padStart(2, '0')}`,
  paso: 'whatsapp',
  estado: 'en_curso',
  resultado: null,
  paso_desde: '2026-12-01T13:00:00.000Z',
  whatsapp_enviado_at: null,
  whatsapp_enviado_por: null,
  llamada_at: null,
  respondio_at: null,
  respondio_en: null,
  nota: null,
  historial: [],
  whatsapp_estado: null,
  whatsapp_cola_at: null,
  whatsapp_intentos: 0,
  whatsapp_error: null,
  whatsapp_mensaje_id: null,
  whatsapp_destino: null,
  whatsapp_respuesta: null,
  whatsapp_respuesta_at: null,
  ...extra,
});

// Jueves 3-12-2026 a las 12:00 de Chile.
const JUEVES = new Date('2026-12-03T15:00:00.000Z');
const SABADO = new Date('2026-12-05T15:00:00.000Z');

type Respuesta = { status?: number; body?: any };

function armar(opciones: { contactos?: any[]; campana?: any } = {}) {
  const db = new BaseFalsa();
  db.tablas.campanas_flujo.push(copia({ ...CAMPANA, ...(opciones.campana || {}) }));
  db.tablas.campanas_flujo_contactos.push(...(opciones.contactos || []).map(copia));
  const flujo = {
    bajas: async () => new Set<string>(),
    avanzarCampana: async (id: number) => {
      const camp = copia(db.tablas.campanas_flujo.find((c) => c.id === id));
      const reglas = { dias_mailing: camp.dias_mailing, dias_whatsapp: camp.dias_whatsapp, estado: camp.estado, mensaje_whatsapp: camp.mensaje_whatsapp };
      const contactos = db.tablas.campanas_flujo_contactos.filter((c) => c.campana_id === id).map(copia);
      return { camp, reglas, contactos, bajas: new Set<string>(), avanzados: 0 };
    },
  };
  const servicio = new CampanasWhatsappService({ getClient: () => db } as any, flujo as any);
  // Green API de mentira: responde según el método; anota cada llamada.
  const llamadas: { metodo: string; body: any }[] = [];
  const respuestas: Record<string, Respuesta | (() => Respuesta)> = {
    getStateInstance: { body: { stateInstance: 'authorized' } },
    checkWhatsapp: { body: { existsWhatsapp: true } },
    sendMessage: { body: { idMessage: 'MSG-1' } },
  };
  (globalThis as any).fetch = jest.fn(async (url: string, init: any) => {
    const metodo = /\/waInstance\d+\/(\w+)\//.exec(url)?.[1] || '';
    const body = init?.body ? JSON.parse(init.body) : null;
    llamadas.push({ metodo, body });
    const r0 = respuestas[metodo];
    const r = typeof r0 === 'function' ? r0() : r0 || { status: 404, body: 'no' };
    const status = r.status ?? 200;
    return { ok: status >= 200 && status < 300, status, text: async () => (typeof r.body === 'string' ? r.body : JSON.stringify(r.body ?? null)) };
  });
  const fila = (id: number) => db.tablas.campanas_flujo_contactos.find((c) => c.id === id);
  const envios = () => llamadas.filter((l) => l.metodo === 'sendMessage');
  return { db, servicio: servicio as any, llamadas, respuestas, fila, envios };
}

const ENV = ['WHATSAPP_CAMPANAS_INSTANCE', 'WHATSAPP_CAMPANAS_TOKEN', 'WHATSAPP_CAMPANAS_WEBHOOK_SECRET', 'WHATSAPP_WEBHOOK_SECRET'];
const envAntes: Record<string, string | undefined> = {};
const fetchAntes = (globalThis as any).fetch;

beforeEach(() => {
  for (const k of ENV) envAntes[k] = process.env[k];
  process.env.WHATSAPP_CAMPANAS_INSTANCE = '1101';
  process.env.WHATSAPP_CAMPANAS_TOKEN = 'tok';
  process.env.WHATSAPP_CAMPANAS_WEBHOOK_SECRET = 'secreto';
  delete process.env.WHATSAPP_WEBHOOK_SECRET;
  // Solo se finge la fecha: los temporizadores siguen siendo reales.
  jest.useFakeTimers({ now: JUEVES.getTime(), doNotFake: ['nextTick', 'setImmediate', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'queueMicrotask'] });
});

afterEach(() => {
  jest.useRealTimers();
  for (const k of ENV) {
    if (envAntes[k] === undefined) delete process.env[k];
    else process.env[k] = envAntes[k];
  }
  (globalThis as any).fetch = fetchAntes;
});

describe('encolar y simular', () => {
  it('simular no escribe nada y cuenta a quiénes entrarían', async () => {
    const t = armar({ contactos: [contacto(1), contacto(2, { telefono: null }), contacto(3, { paso: 'mailing' })] });
    const r = await t.servicio.simular(1, { ids: [1, 2, 3] });
    expect(r).toMatchObject({ configurado: true, encolables: 1, omitidos_total: 2, modo: 'marcados' });
    expect(r.ejemplos[0]).toMatchObject({ numero: '+56987654301', mensaje: 'Hola Clínica 1, ¿viste el correo?' });
    expect(t.fila(1).whatsapp_estado).toBeNull();
    expect(t.envios()).toHaveLength(0);
  });

  it('encolar deja a los marcados «en cola» con su línea en el historial', async () => {
    const t = armar({ contactos: [contacto(1), contacto(2)] });
    const r = await t.servicio.encolar(1, { ids: [1] }, 'ana@amsodent.cl');
    expect(r.encolados).toBe(1);
    expect(t.fila(1)).toMatchObject({ whatsapp_estado: 'en_cola', whatsapp_intentos: 0 });
    expect(t.fila(1).historial.at(-1)).toMatchObject({ accion: 'whatsapp_cola', usuario: 'ana@amsodent.cl' });
    expect(t.fila(2).whatsapp_estado).toBeNull();
  });

  it('sin el número configurado no se puede encolar', async () => {
    const t = armar({ contactos: [contacto(1)] });
    delete process.env.WHATSAPP_CAMPANAS_TOKEN;
    await expect(t.servicio.encolar(1, { ids: [1] }, 'ana@amsodent.cl')).rejects.toThrow(/no está configurado/);
  });
});

describe('el envío (tick)', () => {
  it('envía uno, al número correcto y con el mensaje personalizado; el siguiente espera la pausa', async () => {
    const t = armar({ contactos: [contacto(1), contacto(2)] });
    await t.servicio.encolar(1, { ids: [1, 2] }, 'ana@amsodent.cl');
    await t.servicio.tick();
    expect(t.envios()).toHaveLength(1);
    expect(t.envios()[0].body).toEqual({ chatId: '56987654301@c.us', message: 'Hola Clínica 1, ¿viste el correo?' });
    expect(t.llamadas.find((l) => l.metodo === 'checkWhatsapp')?.body).toEqual({ chatId: '56987654301@c.us' });
    expect(t.fila(1)).toMatchObject({ whatsapp_estado: 'enviado', whatsapp_mensaje_id: 'MSG-1', whatsapp_destino: '56987654301', whatsapp_cola_at: null });
    expect(t.fila(1).whatsapp_enviado_at).toBe(JUEVES.toISOString());
    expect(t.fila(2).whatsapp_estado).toBe('en_cola');
    // Inmediatamente después: la pausa entre mensajes no se cumplió.
    await t.servicio.tick();
    expect(t.envios()).toHaveLength(1);
    // Pasada la pausa máxima (120 s), sale el segundo.
    jest.setSystemTime(JUEVES.getTime() + 121_000);
    await t.servicio.tick();
    expect(t.envios()).toHaveLength(2);
    expect(t.fila(2).whatsapp_estado).toBe('enviado');
  });

  it('fuera del horario (sábado) no envía nada', async () => {
    jest.setSystemTime(SABADO.getTime());
    const t = armar({ contactos: [contacto(1)] });
    await t.servicio.encolar(1, { ids: [1] }, 'ana@amsodent.cl');
    await t.servicio.tick();
    expect(t.envios()).toHaveLength(0);
    expect(t.fila(1).whatsapp_estado).toBe('en_cola');
  });

  it('con el número desconectado no envía', async () => {
    const t = armar({ contactos: [contacto(1)] });
    t.respuestas.getStateInstance = { body: { stateInstance: 'notAuthorized' } };
    await t.servicio.encolar(1, { ids: [1] }, 'ana@amsodent.cl');
    await t.servicio.tick();
    expect(t.envios()).toHaveLength(0);
    expect(t.fila(1).whatsapp_estado).toBe('en_cola');
  });

  it('quien respondió mientras esperaba sale de la cola sin que se le escriba', async () => {
    const t = armar({ contactos: [contacto(1)] });
    await t.servicio.encolar(1, { ids: [1] }, 'ana@amsodent.cl');
    Object.assign(t.fila(1), { estado: 'respondio', respondio_en: 'mailing' });
    await t.servicio.tick();
    expect(t.envios()).toHaveLength(0);
    expect(t.fila(1)).toMatchObject({ whatsapp_estado: null, whatsapp_cola_at: null });
    expect(t.fila(1).historial.at(-1).detalle).toContain('Ya respondió');
  });

  it('el número sin WhatsApp pasa a Llamada y no se le envía', async () => {
    const t = armar({ contactos: [contacto(1)] });
    t.respuestas.checkWhatsapp = { body: { existsWhatsapp: false } };
    await t.servicio.encolar(1, { ids: [1] }, 'ana@amsodent.cl');
    await t.servicio.tick();
    expect(t.envios()).toHaveLength(0);
    expect(t.fila(1)).toMatchObject({ paso: 'llamada', whatsapp_estado: 'error' });
  });

  it('el límite del plan (466) devuelve el contacto a la cola y detiene todo por horas', async () => {
    const t = armar({ contactos: [contacto(1), contacto(2)] });
    t.respuestas.sendMessage = { status: 466, body: { message: 'Monthly quota has been exceeded' } };
    await t.servicio.encolar(1, { ids: [1, 2] }, 'ana@amsodent.cl');
    await t.servicio.tick();
    expect(t.envios()).toHaveLength(1);
    expect(t.fila(1).whatsapp_estado).toBe('en_cola');
    expect(t.fila(1).whatsapp_cola_at > JUEVES.toISOString()).toBe(true);
    expect(t.fila(1).whatsapp_error).toMatch(/plan/);
    // Pausa general: ni siquiera intenta con el segundo.
    jest.setSystemTime(JUEVES.getTime() + 10 * 60_000);
    await t.servicio.tick();
    expect(t.envios()).toHaveLength(1);
  });

  it('un rechazo del mensaje (400) queda con error y sigue con el siguiente', async () => {
    const t = armar({ contactos: [contacto(1), contacto(2)] });
    let n = 0;
    t.respuestas.sendMessage = () => (++n === 1 ? { status: 400, body: 'chatId inválido' } : { body: { idMessage: 'MSG-2' } });
    await t.servicio.encolar(1, { ids: [1, 2] }, 'ana@amsodent.cl');
    await t.servicio.tick();
    expect(t.fila(1)).toMatchObject({ whatsapp_estado: 'error' });
    expect(t.fila(2)).toMatchObject({ whatsapp_estado: 'enviado', whatsapp_mensaje_id: 'MSG-2' });
  });

  it('si Green API no responde a tiempo no se reintenta (pudo haber salido)', async () => {
    const t = armar({ contactos: [contacto(1)] });
    await t.servicio.encolar(1, { ids: [1] }, 'ana@amsodent.cl');
    const fetchBase = (globalThis as any).fetch;
    (globalThis as any).fetch = jest.fn(async (url: string, init: any) => {
      if (url.includes('/sendMessage/')) {
        const e: any = new Error('aborted');
        e.name = 'AbortError';
        throw e;
      }
      return fetchBase(url, init);
    });
    await t.servicio.tick();
    expect(t.fila(1)).toMatchObject({ whatsapp_estado: 'error', whatsapp_error: ERROR_CORTADO });
  });

  it('otro proceso que ya tomó el contacto: no se envía dos veces', async () => {
    const t = armar({ contactos: [contacto(1)] });
    await t.servicio.encolar(1, { ids: [1] }, 'ana@amsodent.cl');
    // Simula la carrera: justo antes de «tomarlo», otro proceso lo pasó a «enviando».
    const db = t.db as any;
    const desde = db.from.bind(db);
    let primera = true;
    db.from = (tabla: string) => {
      const q = desde(tabla);
      const update = q.update.bind(q);
      q.update = (d: any) => {
        if (primera && d?.whatsapp_estado === 'enviando') {
          primera = false;
          t.fila(1).whatsapp_estado = 'enviando';
        }
        return update(d);
      };
      return q;
    };
    await t.servicio.tick();
    expect(t.envios()).toHaveLength(0);
  });

  it('lo que quedó «enviando» por un reinicio pasa a error y no se reintenta', async () => {
    const t = armar({ contactos: [contacto(1, { whatsapp_estado: 'enviando', whatsapp_cola_at: new Date(JUEVES.getTime() - 30 * 60_000).toISOString() })] });
    await t.servicio.barrer();
    expect(t.fila(1)).toMatchObject({ whatsapp_estado: 'error', whatsapp_error: ERROR_CORTADO });
  });
});

describe('envío automático de la campaña', () => {
  it('activar encola a los elegibles; el barrido no reencola a quien falló o sacaron a mano; pausar los saca', async () => {
    const t = armar({ contactos: [contacto(1), contacto(2, { whatsapp_estado: 'error', whatsapp_error: 'rechazado' }), contacto(3), contacto(4, { paso: 'mailing' })] });
    const r = await t.servicio.automatico(1, { activo: true }, 'ana@amsodent.cl');
    expect(r.encolados).toBe(2);
    expect(t.db.tablas.campanas_flujo[0]).toMatchObject({ whatsapp_auto: true, whatsapp_auto_por: 'ana@amsodent.cl' });
    expect(t.fila(1).whatsapp_estado).toBe('en_cola');
    expect(t.fila(2).whatsapp_estado).toBe('error');
    // Sacan al 3 a mano: el barrido no lo vuelve a poner.
    await t.servicio.quitarDeCola(1, { ids: [3] }, 'ana@amsodent.cl');
    await t.servicio.barrer();
    expect(t.fila(3).whatsapp_estado).toBeNull();
    // Llega el 4 al paso WhatsApp: el barrido lo encola solo.
    t.fila(4).paso = 'whatsapp';
    await t.servicio.barrer();
    expect(t.fila(4).whatsapp_estado).toBe('en_cola');
    expect(t.fila(4).historial.at(-1)).toMatchObject({ usuario: null, accion: 'whatsapp_cola' });
    // Pausar: la cola de la campaña vuelve a quedar a mano; al reactivar, vuelven.
    await t.servicio.automatico(1, { activo: false }, 'ana@amsodent.cl');
    expect([t.fila(1).whatsapp_estado, t.fila(4).whatsapp_estado]).toEqual([null, null]);
    await t.servicio.automatico(1, { activo: true }, 'ana@amsodent.cl');
    expect([t.fila(1).whatsapp_estado, t.fila(3).whatsapp_estado, t.fila(4).whatsapp_estado]).toEqual(['en_cola', null, 'en_cola']);
  });

  it('no se activa sin mensaje de WhatsApp', async () => {
    const t = armar({ contactos: [contacto(1)], campana: { mensaje_whatsapp: '' } });
    await expect(t.servicio.automatico(1, { activo: true }, 'ana@amsodent.cl')).rejects.toThrow(/mensaje/);
  });
});

describe('webhook de Green API', () => {
  const entrante = (texto: string, chatId = '56987654301@c.us') => ({
    typeWebhook: 'incomingMessageReceived',
    instanceData: { idInstance: 1101 },
    idMessage: 'IN-1',
    senderData: { chatId, sender: chatId },
    messageData: { typeMessage: 'textMessage', textMessageData: { textMessage: texto } },
  });

  it('el secreto de la URL es obligatorio', () => {
    const t = armar();
    expect(() => t.servicio.validarSecreto('otro')).toThrow(/Secreto/);
    expect(() => t.servicio.validarSecreto('secreto')).not.toThrow();
  });

  it('la respuesta marca «Respondió» y avisa a quien creó la campaña (una sola vez si Green API reintenta)', async () => {
    const t = armar({ contactos: [contacto(1, { whatsapp_estado: 'enviado', whatsapp_destino: '56987654301', whatsapp_enviado_at: '2026-12-03T14:00:00.000Z', whatsapp_mensaje_id: 'MSG-1' })] });
    await t.servicio.entrante(entrante('Sí, me interesa'));
    expect(t.fila(1)).toMatchObject({ estado: 'respondio', respondio_en: 'whatsapp', whatsapp_respuesta: 'Sí, me interesa' });
    expect(t.db.tablas.notificaciones).toHaveLength(1);
    expect(t.db.tablas.notificaciones[0]).toMatchObject({ user_email: 'ana@amsodent.cl', tipo: 'campana_whatsapp_respuesta', link: '/comunidad-registros?vista=flujo&campana=1' });
    await t.servicio.entrante(entrante('Sí, me interesa'));
    expect(t.db.tablas.notificaciones).toHaveLength(1);
  });

  it('BAJA cierra el contacto', async () => {
    const t = armar({ contactos: [contacto(1, { whatsapp_estado: 'enviado', whatsapp_destino: '56987654301', whatsapp_enviado_at: '2026-12-03T14:00:00.000Z' })] });
    await t.servicio.entrante(entrante('BAJA'));
    expect(t.fila(1)).toMatchObject({ estado: 'cerrado', resultado: 'baja_whatsapp' });
  });

  it('ignora números que no son de una campaña, grupos y otras instancias', async () => {
    const t = armar({ contactos: [contacto(1, { whatsapp_estado: 'enviado', whatsapp_destino: '56987654301', whatsapp_enviado_at: '2026-12-03T14:00:00.000Z' })] });
    expect(await t.servicio.entrante(entrante('Hola', '56911111111@c.us'))).toMatchObject({ ignorado: 'no es de una campaña' });
    expect(await t.servicio.entrante(entrante('Hola', '120363@g.us'))).toMatchObject({ ignorado: 'no interesa' });
    expect(await t.servicio.entrante({ ...entrante('Hola'), instanceData: { idInstance: 2202 } })).toMatchObject({ ignorado: 'otra instancia' });
    expect(t.fila(1).estado).toBe('en_curso');
  });

  it('el estado de entrega: leído se anota; sin cuenta pasa a Llamada', async () => {
    const t = armar({ contactos: [contacto(1, { whatsapp_estado: 'enviado', whatsapp_destino: '56987654301', whatsapp_enviado_at: '2026-12-03T14:00:00.000Z', whatsapp_mensaje_id: 'MSG-1' })] });
    await t.servicio.entrante({ typeWebhook: 'outgoingMessageStatus', instanceData: { idInstance: 1101 }, idMessage: 'MSG-1', status: 'read' });
    expect(t.fila(1).historial.at(-1)).toMatchObject({ accion: 'whatsapp_leido' });
    await t.servicio.entrante({ typeWebhook: 'outgoingMessageStatus', instanceData: { idInstance: 1101 }, idMessage: 'MSG-1', status: 'noAccount' });
    expect(t.fila(1)).toMatchObject({ paso: 'llamada', whatsapp_estado: 'error' });
  });
});

describe('estado para la pantalla', () => {
  it('sin configurar lo dice; configurado cuenta lo de hoy y la cola', async () => {
    const t = armar({ contactos: [contacto(1, { whatsapp_estado: 'enviado', whatsapp_enviado_at: '2026-12-03T14:00:00.000Z' }), contacto(2, { whatsapp_estado: 'en_cola', whatsapp_cola_at: JUEVES.toISOString() })] });
    const e = await t.servicio.estado();
    expect(e).toMatchObject({ configurado: true, listo: true, enviados_hoy: 1, en_cola: 1, conexion: { conectado: true }, webhook: true });
    delete process.env.WHATSAPP_CAMPANAS_INSTANCE;
    expect(await t.servicio.estado()).toMatchObject({ configurado: false });
  });
});
