import { ContactoFlujo, ReglasCampana, sinCamposWhatsapp, vistaContacto } from './campanas-flujo';
import {
  ERROR_CORTADO,
  avisoRespuesta,
  cambioAtascado,
  cambioEncolado,
  cambioEntrega,
  cambioEnviado,
  cambioFallo,
  cambioFueraDeCola,
  deOtraInstancia,
  motivoNoAutomatico,
  textoEstadoInstancia,
  cambioRespuesta,
  cambioSinWhatsapp,
  clasificarFallo,
  configWhatsapp,
  decidirEnvio,
  diaAnterior,
  diasParaCola,
  esPedidoDeBaja,
  leerWebhook,
  motivoNoEncolable,
  partesChile,
  pausaAlAzar,
  telefonoDeChat,
  textoHorario,
} from './campanas-whatsapp';

const CAMP: ReglasCampana = { dias_mailing: 3, dias_whatsapp: 2, estado: 'activa', mensaje_whatsapp: 'Hola {nombre}, ¿pudiste ver el correo?' };
const base = (extra: Partial<ContactoFlujo> = {}): ContactoFlujo => ({
  id: 7,
  campana_id: 1,
  email: 'ana@clinica.cl',
  nombre: 'Ana Pérez',
  saludo: 'Ana',
  telefono: '+56 9 8765 4321',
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
  ...extra,
});
// Jueves 3-12-2026 a las 12:00 de Chile (UTC−3 en verano).
const JUEVES_MEDIODIA = new Date('2026-12-03T15:00:00.000Z');
const CFG = configWhatsapp({ WHATSAPP_CAMPANAS_INSTANCE: '1101', WHATSAPP_CAMPANAS_TOKEN: 'tok' });

describe('configWhatsapp', () => {
  it('sin instancia o token no está configurado', () => {
    expect(configWhatsapp({}).configurado).toBe(false);
    expect(configWhatsapp({ WHATSAPP_CAMPANAS_INSTANCE: '1' }).configurado).toBe(false);
    expect(CFG.configurado).toBe(true);
  });

  it('valores por omisión prudentes', () => {
    expect(CFG).toMatchObject({ topeDiario: 60, horaDesde: 10, horaHasta: 18, dias: [1, 2, 3, 4, 5], pausaMinSeg: 75, pausaMaxSeg: 120, diasSeguidos: 3, url: 'https://api.green-api.com' });
  });

  it('respeta los topes de seguridad: 200 al día, 8 horas, pausa mínima de 60 s', () => {
    const c = configWhatsapp({ WHATSAPP_CAMPANAS_TOPE_DIARIO: '5000', WHATSAPP_CAMPANAS_HORARIO: '8-22', WHATSAPP_CAMPANAS_PAUSA_SEG: '5-10' });
    expect(c.topeDiario).toBe(200);
    expect(c.horaHasta - c.horaDesde).toBe(8);
    expect(c.pausaMinSeg).toBe(60);
    expect(c.pausaMaxSeg).toBe(60);
  });

  it('lee los días como rango o lista y descarta lo inválido', () => {
    expect(configWhatsapp({ WHATSAPP_CAMPANAS_DIAS: '1-6' }).dias).toEqual([1, 2, 3, 4, 5, 6]);
    expect(configWhatsapp({ WHATSAPP_CAMPANAS_DIAS: '2,4,2' }).dias).toEqual([2, 4]);
    expect(configWhatsapp({ WHATSAPP_CAMPANAS_DIAS: '9' }).dias).toEqual([1, 2, 3, 4, 5]);
  });

  it('el secreto del webhook cae al del Chat Grupal si falta el propio', () => {
    expect(configWhatsapp({ WHATSAPP_WEBHOOK_SECRET: 'abc' }).secreto).toBe('abc');
    expect(configWhatsapp({ WHATSAPP_WEBHOOK_SECRET: 'abc', WHATSAPP_CAMPANAS_WEBHOOK_SECRET: 'xyz' }).secreto).toBe('xyz');
  });

  it('describe el horario en palabras', () => {
    expect(textoHorario(CFG)).toBe('lunes a viernes, de 10:00 a 18:00');
  });
});

describe('hora de Chile', () => {
  it('convierte a fecha, hora y día de la semana de Chile', () => {
    expect(partesChile(JUEVES_MEDIODIA)).toEqual({ fecha: "2026-12-03", hora: 12, dia: 4 });
    // 01:30 UTC del viernes = 22:30 del jueves en Chile.
    expect(partesChile(new Date('2026-12-04T01:30:00Z'))).toEqual({ fecha: "2026-12-03", hora: 22.5, dia: 4 });
  });

  it('día anterior cruzando mes', () => {
    expect(diaAnterior('2026-12-01')).toBe('2026-11-30');
    expect(diaAnterior('2026-12-03', 3)).toBe('2026-11-30');
  });
});

describe('decidirEnvio', () => {
  const sit = (extra = {}) => ({ ahora: JUEVES_MEDIODIA, enviadosHoy: 0, ultimoEnvio: null, pausaSeg: 90, diasConEnvio: [] as string[], ...extra });

  it('en horario, sin envíos previos: puede', () => {
    expect(decidirEnvio(sit(), CFG).puede).toBe(true);
  });

  it('fuera de horario o en fin de semana: no', () => {
    expect(decidirEnvio(sit({ ahora: new Date('2026-12-03T23:00:00Z') }), CFG)).toMatchObject({ puede: false, motivo: expect.stringContaining('Fuera del horario') });
    // Sábado 5-12-2026 a mediodía.
    expect(decidirEnvio(sit({ ahora: new Date('2026-12-05T15:00:00Z') }), CFG)).toMatchObject({ puede: false, motivo: expect.stringContaining('Hoy no se envía') });
  });

  it('con el tope diario cumplido: no', () => {
    expect(decidirEnvio(sit({ enviadosHoy: 60 }), CFG)).toMatchObject({ puede: false, motivo: expect.stringContaining('tope diario') });
  });

  it('espera la pausa desde el último mensaje', () => {
    const d = decidirEnvio(sit({ ultimoEnvio: new Date(JUEVES_MEDIODIA.getTime() - 30_000) }), CFG);
    expect(d.puede).toBe(false);
    expect(d.desde?.toISOString()).toBe(new Date(JUEVES_MEDIODIA.getTime() + 60_000).toISOString());
    expect(decidirEnvio(sit({ ultimoEnvio: new Date(JUEVES_MEDIODIA.getTime() - 91_000) }), CFG).puede).toBe(true);
  });

  it('descansa tras 3 días seguidos, pero termina el día que ya empezó', () => {
    const tres = ['2026-11-30', '2026-12-01', '2026-12-02'];
    expect(decidirEnvio(sit({ diasConEnvio: tres }), CFG)).toMatchObject({ puede: false, motivo: expect.stringContaining('3 días seguidos') });
    expect(decidirEnvio(sit({ diasConEnvio: [...tres, '2026-12-03'] }), CFG).puede).toBe(true);
    expect(decidirEnvio(sit({ diasConEnvio: ['2026-11-30', '2026-12-02'] }), CFG).puede).toBe(true);
  });
});

describe('ritmo', () => {
  it('pausa al azar dentro del rango', () => {
    expect(pausaAlAzar(CFG, () => 0)).toBe(75);
    expect(pausaAlAzar(CFG, () => 1)).toBe(120);
  });

  it('días para vaciar la cola: manda el tope diario', () => {
    expect(diasParaCola(0, CFG)).toBe(0);
    expect(diasParaCola(60, CFG)).toBe(1);
    expect(diasParaCola(61, CFG)).toBe(2);
  });
});

describe('motivoNoEncolable', () => {
  it('en WhatsApp, en curso, con teléfono y sin escribirle: entra', () => {
    expect(motivoNoEncolable(base(), CAMP)).toBeNull();
  });

  it('explica por qué no entra', () => {
    expect(motivoNoEncolable(base(), { ...CAMP, estado: 'cerrada' })).toMatch(/cerrada/);
    expect(motivoNoEncolable(base(), { ...CAMP, mensaje_whatsapp: '  ' })).toMatch(/mensaje/);
    expect(motivoNoEncolable(base({ paso: 'mailing' }), CAMP)).toMatch(/Mailing/);
    expect(motivoNoEncolable(base({ estado: 'respondio' }), CAMP)).toMatch(/respondió/);
    expect(motivoNoEncolable(base({ whatsapp_enviado_at: '2026-12-02T10:00:00Z' }), CAMP)).toMatch(/Ya se le escribió/);
    expect(motivoNoEncolable(base({ whatsapp_estado: 'en_cola' }), CAMP)).toMatch(/cola/);
    expect(motivoNoEncolable(base({ telefono: '123' }), CAMP)).toMatch(/teléfono/);
    expect(motivoNoEncolable(base(), CAMP, { deBaja: true })).toMatch(/baja/);
  });
});

describe('cambios del contacto', () => {
  it('encolar deja el contacto esperando, sin error', () => {
    const r = cambioEncolado(base({ whatsapp_error: 'antes' }), 'ana@amsodent.cl', JUEVES_MEDIODIA);
    expect(r.cambios).toMatchObject({ whatsapp_estado: 'en_cola', whatsapp_intentos: 0, whatsapp_error: null });
    expect(r.entrada.usuario).toBe('ana@amsodent.cl');
  });

  it('enviado marca la hora (desde ahí corre el plazo) y el número', () => {
    const r = cambioEnviado(base(), { numero: '56987654321', idMensaje: 'ABC', ahora: JUEVES_MEDIODIA });
    expect(r.cambios).toMatchObject({ whatsapp_enviado_at: JUEVES_MEDIODIA.toISOString(), whatsapp_estado: 'enviado', whatsapp_destino: '56987654321', whatsapp_mensaje_id: 'ABC' });
    expect(r.entrada.usuario).toBeNull();
  });

  it('sin WhatsApp pasa a Llamada', () => {
    const r = cambioSinWhatsapp(base(), '56987654321', JUEVES_MEDIODIA);
    expect(r.cambios).toMatchObject({ paso: 'llamada', whatsapp_estado: 'error' });
  });

  it('un fallo pasajero se reintenta y al tercer intento queda con error', () => {
    const red = clasificarFallo(502, 'Bad gateway');
    const r1 = cambioFallo(base(), red, JUEVES_MEDIODIA);
    expect(r1?.cambios).toMatchObject({ whatsapp_estado: 'en_cola', whatsapp_intentos: 1 });
    const r3 = cambioFallo(base({ whatsapp_intentos: 2 }), red, JUEVES_MEDIODIA);
    expect(r3?.cambios).toMatchObject({ whatsapp_estado: 'error', whatsapp_intentos: 3 });
  });

  it('un rechazo del mensaje no se reintenta', () => {
    const r = cambioFallo(base(), clasificarFallo(400, { message: 'chatId invalid' }), JUEVES_MEDIODIA);
    expect(r?.cambios.whatsapp_estado).toBe('error');
  });

  it('la respuesta marca «respondió» en WhatsApp y guarda el texto', () => {
    const r = cambioRespuesta(base({ whatsapp_enviado_at: '2026-12-02T15:00:00Z' }), '  Sí, me interesa  ', JUEVES_MEDIODIA);
    expect(r.cambios).toMatchObject({ estado: 'respondio', respondio_en: 'whatsapp', whatsapp_respuesta: 'Sí, me interesa' });
  });

  it('responder estando ya en Llamada también cuenta como respuesta por WhatsApp', () => {
    expect(cambioRespuesta(base({ paso: 'llamada' }), 'Hola', JUEVES_MEDIODIA).cambios).toMatchObject({ estado: 'respondio', respondio_en: 'whatsapp' });
  });

  it('si ya había respondido solo se anota el mensaje nuevo', () => {
    const r = cambioRespuesta(base({ estado: 'respondio' }), 'Otra cosa', JUEVES_MEDIODIA);
    expect(r.cambios.estado).toBeUndefined();
    expect(r.cambios.whatsapp_respuesta).toBe('Otra cosa');
  });

  it('«BAJA» cierra el contacto', () => {
    expect(esPedidoDeBaja('BAJA')).toBe(true);
    expect(esPedidoDeBaja(' stop! ')).toBe(true);
    expect(esPedidoDeBaja('baja de precio?')).toBe(false);
    expect(cambioRespuesta(base(), 'Baja', JUEVES_MEDIODIA).cambios).toMatchObject({ estado: 'cerrado', resultado: 'baja_whatsapp' });
  });
});

describe('Green API', () => {
  it('clasifica el límite del plan gratis como pausa general larga', () => {
    const f = clasificarFallo(466, { correspondentsStatus: { status: 'CORRESPONDENTS_QUOTE_EXCEEDED' } });
    expect(f).toMatchObject({ reintentar: true, cuentaIntento: false });
    expect(f.pausaGeneralMin).toBeGreaterThanOrEqual(60);
    expect(f.mensaje).toMatch(/Business/);
  });

  it('credenciales malas pausan sin gastar intentos del contacto', () => {
    expect(clasificarFallo(401, '')).toMatchObject({ cuentaIntento: false, pausaGeneralMin: 30 });
  });

  it('teléfono de un chat privado; los grupos no', () => {
    expect(telefonoDeChat('56987654321@c.us')).toBe('56987654321');
    expect(telefonoDeChat('120363000000000000@g.us')).toBeNull();
  });

  it('lee el mensaje entrante de texto, de texto con enlace y de archivo', () => {
    const p = (messageData: any) => ({ typeWebhook: 'incomingMessageReceived', idMessage: 'X1', senderData: { chatId: '56987654321@c.us', sender: '56987654321@c.us' }, messageData });
    expect(leerWebhook(p({ typeMessage: 'textMessage', textMessageData: { textMessage: 'Hola' } }))).toEqual({ tipo: 'mensaje', telefono: '56987654321', texto: 'Hola', idMensaje: 'X1' });
    expect(leerWebhook(p({ typeMessage: 'extendedTextMessage', extendedTextMessageData: { text: 'mira https://x.cl' } }))).toMatchObject({ texto: 'mira https://x.cl' });
    expect(leerWebhook(p({ typeMessage: 'audioMessage', fileMessageData: {} }))).toMatchObject({ texto: '[audio]' });
    expect(leerWebhook(p({ typeMessage: 'imageMessage', fileMessageData: { caption: 'la boleta' } }))).toMatchObject({ texto: '[imagen] la boleta' });
  });

  it('ignora grupos y otros avisos; lee el estado de entrega', () => {
    expect(leerWebhook({ typeWebhook: 'incomingMessageReceived', senderData: { chatId: '1203@g.us' }, messageData: { typeMessage: 'textMessage' } })).toBeNull();
    expect(leerWebhook({ typeWebhook: 'outgoingAPIMessageReceived' })).toBeNull();
    expect(leerWebhook({ typeWebhook: 'outgoingMessageStatus', idMessage: 'ABC', status: 'noAccount' })).toEqual({ tipo: 'estado', idMensaje: 'ABC', estado: 'noAccount', descripcion: null });
  });
});

describe('salidas de la cola y avisos de entrega', () => {
  it('salir de la cola: por el sistema, sacado a mano o por pausa', () => {
    const c = base({ whatsapp_estado: 'en_cola' });
    const sis = cambioFueraDeCola(c, 'Ya respondió.', JUEVES_MEDIODIA);
    expect(sis.cambios).toEqual({ whatsapp_estado: null, whatsapp_cola_at: null, whatsapp_error: null });
    expect(sis.entrada).toMatchObject({ usuario: null, accion: 'whatsapp_cola' });
    expect(sis.entrada.detalle).toContain('Ya respondió.');
    expect(cambioFueraDeCola(c, null, JUEVES_MEDIODIA, 'ana@amsodent.cl', 'quitado').entrada).toMatchObject({ usuario: 'ana@amsodent.cl', accion: 'whatsapp_quitado' });
    expect(cambioFueraDeCola(c, null, JUEVES_MEDIODIA, 'ana@amsodent.cl', 'pausa').entrada.accion).toBe('whatsapp_cola');
  });

  it('el envío automático no reencola a quien falló ni a quien sacaron a mano (y reanudar tras pausa sí)', () => {
    expect(motivoNoAutomatico(base({ whatsapp_estado: 'error', whatsapp_error: 'rechazado' }))).toContain('rechazado');
    const sacado = base({ historial: [cambioFueraDeCola(base(), null, JUEVES_MEDIODIA, 'ana@amsodent.cl', 'quitado').entrada] });
    expect(motivoNoAutomatico(sacado)).toBe('Lo sacaron de la cola a mano.');
    const pausado = base({ historial: [cambioFueraDeCola(base(), null, JUEVES_MEDIODIA, 'ana@amsodent.cl', 'pausa').entrada] });
    expect(motivoNoAutomatico(pausado)).toBeNull();
    expect(motivoNoAutomatico(base())).toBeNull();
  });

  it('el envío cortado queda con error y no se reintenta', () => {
    const r = cambioAtascado(base({ whatsapp_estado: 'enviando' }), JUEVES_MEDIODIA);
    expect(r.cambios).toMatchObject({ whatsapp_estado: 'error', whatsapp_error: ERROR_CORTADO, whatsapp_cola_at: null });
  });

  it('estado de entrega: sin cuenta pasa a Llamada; fallido queda con error; leído se anota una vez', () => {
    const enviado = base({ whatsapp_estado: 'enviado', whatsapp_destino: '56987654321', whatsapp_enviado_at: '2026-12-03T14:00:00.000Z' });
    expect(cambioEntrega(enviado, 'noAccount', null, JUEVES_MEDIODIA)?.cambios).toMatchObject({ paso: 'llamada', whatsapp_estado: 'error' });
    expect(cambioEntrega({ ...enviado, estado: 'respondio' }, 'noAccount', null, JUEVES_MEDIODIA)?.cambios).not.toHaveProperty('paso');
    const fallo = cambioEntrega(enviado, 'failed', 'bloqueado', JUEVES_MEDIODIA);
    expect(fallo?.cambios).toMatchObject({ whatsapp_estado: 'error' });
    expect(fallo?.cambios.whatsapp_error).toContain('bloqueado');
    const leido = cambioEntrega(enviado, 'read', null, JUEVES_MEDIODIA);
    expect(leido).toMatchObject({ cambios: {}, entrada: { accion: 'whatsapp_leido' } });
    expect(cambioEntrega({ ...enviado, historial: [leido!.entrada] }, 'read', null, JUEVES_MEDIODIA)).toBeNull();
    expect(cambioEntrega(enviado, 'delivered', null, JUEVES_MEDIODIA)).toBeNull();
    expect(cambioEntrega(enviado, 'sent', null, JUEVES_MEDIODIA)).toBeNull();
  });

  it('ignora el webhook de otra instancia (la del Chat Grupal mal apuntada)', () => {
    expect(deOtraInstancia({ instanceData: { idInstance: 2202 } }, '1101')).toBe(true);
    expect(deOtraInstancia({ instanceData: { idInstance: 1101 } }, '1101')).toBe(false);
    expect(deOtraInstancia({}, '1101')).toBe(false);
  });

  it('un chat @lid se reconoce por el remitente; un grupo nunca', () => {
    expect(leerWebhook({ typeWebhook: 'incomingMessageReceived', senderData: { chatId: '123456789012345@lid', sender: '56987654321@c.us' }, messageData: { typeMessage: 'textMessage', textMessageData: { textMessage: 'Hola' } } })).toMatchObject({ tipo: 'mensaje', telefono: '56987654321', texto: 'Hola' });
    expect(leerWebhook({ typeWebhook: 'incomingMessageReceived', senderData: { chatId: '1203@g.us', sender: '56987654321@c.us' }, messageData: { typeMessage: 'textMessage', textMessageData: { textMessage: 'Hola' } } })).toBeNull();
  });

  it('textos del estado del número y del aviso de respuesta', () => {
    expect(textoEstadoInstancia('authorized')).toBe('Conectado.');
    expect(textoEstadoInstancia('notAuthorized')).toContain('QR');
    expect(textoEstadoInstancia(null, 'sin red')).toBe('sin red');
    expect(textoEstadoInstancia('otro')).toContain('«otro»');
    expect(avisoRespuesta({ nombre: 'Ana Pérez', email: 'ana@clinica.cl' }, { nombre: 'Navidad' }, 'Sí, me interesa')).toBe('Ana Pérez respondió el WhatsApp de la campaña «Navidad»: «Sí, me interesa»');
    expect(avisoRespuesta({ nombre: null, email: 'ana@clinica.cl' }, { nombre: 'Navidad' }, 'BAJA')).toBe('ana@clinica.cl pidió no recibir más WhatsApp (campaña «Navidad»).');
  });
});

describe('integración con el flujo', () => {
  it('las gestiones a mano no pisan la cola del envío automático', () => {
    const c = sinCamposWhatsapp(base({ whatsapp_estado: 'en_cola', whatsapp_cola_at: 'x', whatsapp_intentos: 1, whatsapp_destino: '569' }));
    expect(c).not.toHaveProperty('whatsapp_estado');
    expect(c).not.toHaveProperty('whatsapp_destino');
    expect(c.email).toBe('ana@clinica.cl');
  });

  it('la vista del contacto lleva el estado del envío automático', () => {
    const v = vistaContacto(base({ whatsapp_estado: 'error', whatsapp_error: 'sin cuenta' }), CAMP);
    expect(v).toMatchObject({ whatsapp_estado: 'error', whatsapp_error: 'sin cuenta' });
  });
});
