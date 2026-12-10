import { cambioRespuestaCorreo, consultasGmail, correoDeCabecera, CorreoRecibido, esRespuestaAutomatica, primeraRespuesta, respuestaCuentaDesde } from './campanas-correo';
import { ContactoFlujo } from './campanas-flujo';

const contacto = (extra: Partial<ContactoFlujo> = {}): ContactoFlujo =>
  ({
    id: 1,
    campana_id: 9,
    email: 'ana@clinica.cl',
    nombre: 'Ana',
    saludo: null,
    telefono: null,
    paso: 'whatsapp',
    estado: 'en_curso',
    resultado: null,
    paso_desde: '2026-12-05T12:00:00.000Z',
    whatsapp_enviado_at: null,
    whatsapp_enviado_por: null,
    llamada_at: null,
    respondio_at: null,
    respondio_en: null,
    nota: null,
    historial: [],
    ...extra,
  }) as ContactoFlujo;

const correo = (extra: Partial<CorreoRecibido> = {}): CorreoRecibido => ({
  id: 'm1',
  de: 'ana@clinica.cl',
  asunto: 'Re: Ofertas de diciembre',
  fecha: '2026-12-06T15:00:00.000Z',
  extracto: 'Hola, me interesa la oferta',
  automatica: false,
  buzon: 'contacto@amsodentmedical.cl',
  ...extra,
});

describe('correoDeCabecera', () => {
  it('saca el correo con o sin nombre', () => {
    expect(correoDeCabecera('Ana Pérez <Ana@Clinica.cl>')).toBe('ana@clinica.cl');
    expect(correoDeCabecera('ana@clinica.cl')).toBe('ana@clinica.cl');
    expect(correoDeCabecera('"ana@clinica.cl"')).toBe('ana@clinica.cl');
    expect(correoDeCabecera('sin correo')).toBe('');
    expect(correoDeCabecera(null)).toBe('');
  });
});

describe('esRespuestaAutomatica', () => {
  it('reconoce las cabeceras de los servidores', () => {
    expect(esRespuestaAutomatica({ 'auto-submitted': 'auto-replied' }, 'Re: Ofertas')).toBe(true);
    expect(esRespuestaAutomatica({ 'auto-submitted': 'no' }, 'Re: Ofertas')).toBe(false);
    expect(esRespuestaAutomatica({ 'x-autoreply': 'yes' }, 'Re: Ofertas')).toBe(true);
    expect(esRespuestaAutomatica({ precedence: 'auto_reply' }, 'Re: Ofertas')).toBe(true);
  });
  it('reconoce el asunto de fuera de oficina', () => {
    expect(esRespuestaAutomatica({}, 'Respuesta automática: Ofertas')).toBe(true);
    expect(esRespuestaAutomatica({}, 'Re: Fuera de la oficina')).toBe(true);
    expect(esRespuestaAutomatica({}, 'Automatic reply: Ofertas')).toBe(true);
    expect(esRespuestaAutomatica({}, 'Re: Ofertas de diciembre')).toBe(false);
  });
});

describe('respuestaCuentaDesde', () => {
  it('cuenta desde el envío del correo', () => {
    expect(respuestaCuentaDesde(contacto(), '2026-12-05T12:00:00.000Z')).toBe(Date.parse('2026-12-05T12:00:00.000Z'));
  });
  it('si lo reabrieron, cuenta desde la última reapertura', () => {
    const c = contacto({ historial: [{ fecha: '2026-12-07T10:00:00.000Z', usuario: 'x@y.cl', accion: 'reabrir', detalle: '' }] });
    expect(respuestaCuentaDesde(c, '2026-12-05T12:00:00.000Z')).toBe(Date.parse('2026-12-07T10:00:00.000Z'));
  });
  it('sin fecha de envío no cuenta nada', () => {
    expect(respuestaCuentaDesde(contacto(), null)).toBeNull();
  });
});

describe('primeraRespuesta', () => {
  const desde = Date.parse('2026-12-05T12:00:00.000Z');
  it('toma la más antigua del contacto después del envío', () => {
    const r = primeraRespuesta([correo({ id: 'b', fecha: '2026-12-08T10:00:00.000Z' }), correo({ id: 'a' })], 'Ana@clinica.cl', desde);
    expect(r?.id).toBe('a');
  });
  it('ignora lo anterior al envío, a otros remitentes y las automáticas', () => {
    expect(primeraRespuesta([correo({ fecha: '2026-12-04T10:00:00.000Z' })], 'ana@clinica.cl', desde)).toBeNull();
    expect(primeraRespuesta([correo({ de: 'otro@clinica.cl' })], 'ana@clinica.cl', desde)).toBeNull();
    expect(primeraRespuesta([correo({ automatica: true })], 'ana@clinica.cl', desde)).toBeNull();
    expect(primeraRespuesta([correo()], 'ana@clinica.cl', null)).toBeNull();
  });
});

describe('cambioRespuestaCorreo', () => {
  it('marca respondido en el paso Mailing si la campaña lo tiene', () => {
    const r = cambioRespuestaCorreo(contacto(), correo(), ['mailing', 'whatsapp', 'llamada']);
    expect(r?.cambios).toMatchObject({ estado: 'respondio', respondio_en: 'mailing', respondio_at: '2026-12-06T15:00:00.000Z' });
    expect(r?.entrada.accion).toBe('respuesta_correo');
    expect(r?.entrada.usuario).toBeNull();
    expect(r?.entrada.detalle).toContain('me interesa la oferta');
  });
  it('sin paso Mailing cuenta en el paso en que está', () => {
    expect(cambioRespuestaCorreo(contacto({ paso: 'llamada' }), correo(), ['whatsapp', 'llamada'])?.cambios.respondio_en).toBe('llamada');
  });
  it('no toca a quien ya respondió o está cerrado', () => {
    expect(cambioRespuestaCorreo(contacto({ estado: 'respondio' }), correo(), ['mailing'])).toBeNull();
    expect(cambioRespuestaCorreo(contacto({ estado: 'cerrado' }), correo(), ['mailing'])).toBeNull();
  });
});

describe('consultasGmail', () => {
  it('arma búsquedas de a pocos remitentes, sin repetidos ni inválidos', () => {
    const q = consultasGmail(['a@x.cl', 'A@x.cl', 'b@x.cl', 'malo', 'c@x.cl'], new Date('2026-12-05T12:00:00.000Z'), 2);
    expect(q).toHaveLength(2);
    expect(q[0]).toBe(`from:(a@x.cl OR b@x.cl) after:${Date.parse('2026-12-05T12:00:00.000Z') / 1000 - 86400} -in:sent -in:drafts`);
    expect(q[1]).toContain('from:(c@x.cl)');
  });
});
