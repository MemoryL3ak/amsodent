import {
  ContactoFlujo,
  HISTORIAL_MAX,
  ReglasCampana,
  aplicarAccion,
  avanzar,
  conCambio,
  contactosIniciales,
  embudo,
  enlaceWhatsapp,
  leerPasos,
  mensajeWhatsapp,
  pasosDe,
  sinTabla,
  telefonoWhatsapp,
  validarCampana,
  venceEn,
  vistaContacto,
} from './campanas-flujo';

describe('Flujo de campaña: Mailing → WhatsApp → Llamada', () => {
  const campana: ReglasCampana = { dias_mailing: 3, dias_whatsapp: 2, estado: 'activa', mensaje_whatsapp: 'Hola {nombre}, te escribimos de Amsodent.' };
  const dia = (n: number, hora = 12) => new Date(Date.UTC(2026, 11, n, hora, 0, 0));
  const contacto = (extra: Partial<ContactoFlujo> = {}): ContactoFlujo => ({
    id: 1, email: 'ana@x.cl', nombre: 'Ana Pérez', saludo: 'Ana', telefono: '+56 9 1234 5678', paso: 'mailing', estado: 'en_curso', resultado: null,
    paso_desde: dia(1).toISOString(), whatsapp_enviado_at: null, whatsapp_enviado_por: null, llamada_at: null, respondio_at: null, respondio_en: null,
    nota: null, historial: [], ...extra,
  });
  const ctx = (n: number, extra: Record<string, any> = {}) => ({ ahora: dia(n), usuario: 'ruth@amsodent.cl', ...extra });
  const cambio = (r: any) => {
    if (!r || 'error' in r) throw new Error(`se esperaba un cambio y vino ${JSON.stringify(r)}`);
    return r;
  };

  describe('teléfono y enlace de WhatsApp', () => {
    it('normaliza los celulares chilenos y deja el resto como viene', () => {
      expect(telefonoWhatsapp('9 1234 5678')).toBe('56912345678');
      expect(telefonoWhatsapp('+56 9 1234 5678')).toBe('56912345678');
      expect(telefonoWhatsapp('56912345678')).toBe('56912345678');
      expect(telefonoWhatsapp('(2) 2345 6789')).toBe('223456789'); // 9 dígitos que no empiezan con 9: como viene
      expect(telefonoWhatsapp('+54 11 5555-1234')).toBe('541155551234');
      expect(telefonoWhatsapp('12345678')).toBe('12345678');
    });

    it('menos de 8 dígitos (o más de 15) es «sin teléfono»', () => {
      expect(telefonoWhatsapp('1234567')).toBeNull();
      expect(telefonoWhatsapp('')).toBeNull();
      expect(telefonoWhatsapp(null)).toBeNull();
      expect(telefonoWhatsapp('sin fono')).toBeNull();
      expect(telefonoWhatsapp('+56912345678 / +56987654321')).toBeNull();
    });

    it('arma el enlace wa.me con el mensaje de la persona', () => {
      expect(enlaceWhatsapp('912345678', 'Hola {nombre}, ¿viste el correo?', 'Ana')).toBe(`https://wa.me/56912345678?text=${encodeURIComponent('Hola Ana, ¿viste el correo?')}`);
      expect(enlaceWhatsapp('912345678', '', 'Ana')).toBe('https://wa.me/56912345678');
      expect(enlaceWhatsapp('123', 'Hola', 'Ana')).toBeNull();
    });

    it('sin nombre quita el marcador y la coma que sobra', () => {
      expect(mensajeWhatsapp('Hola {nombre}, te escribimos de Amsodent.', '')).toBe('Hola, te escribimos de Amsodent.');
      expect(mensajeWhatsapp('{nombre}, te escribimos de Amsodent.', null)).toBe('te escribimos de Amsodent.');
      expect(mensajeWhatsapp('Hola { Nombre }:\n¿Cómo estás?', 'Luis')).toBe('Hola Luis:\n¿Cómo estás?');
      expect(mensajeWhatsapp(null, 'Luis')).toBe('');
    });
  });

  describe('validación de la campaña', () => {
    it('al crear exige el envío y el nombre, y pone los días por omisión', () => {
      const r = validarCampana({ envio_id: '7', nombre: '  Seguimiento   noviembre ', mensaje_whatsapp: ' Hola {nombre} \r\n' });
      expect(r.problemas).toEqual([]);
      expect(r.datos).toEqual({ envio_id: 7, nombre: 'Seguimiento noviembre', mensaje_whatsapp: 'Hola {nombre}', dias_mailing: 3, dias_whatsapp: 2, pasos: ['mailing', 'whatsapp', 'llamada'] });
      expect(validarCampana({}).problemas).toHaveLength(2);
    });

    it('los días van de 0 a 60 y el mensaje tiene tope', () => {
      expect(validarCampana({ envio_id: 1, nombre: 'Camp', dias_mailing: 0, dias_whatsapp: 60 }).datos).toMatchObject({ dias_mailing: 0, dias_whatsapp: 60 });
      expect(validarCampana({ envio_id: 1, nombre: 'Camp', dias_mailing: 61 }).problemas).toHaveLength(1);
      expect(validarCampana({ envio_id: 1, nombre: 'Camp', dias_whatsapp: 1.5 }).problemas).toHaveLength(1);
      expect(validarCampana({ envio_id: 1, nombre: 'Camp', dias_mailing: 'tres' }).problemas).toHaveLength(1);
      expect(validarCampana({ envio_id: 1, nombre: 'Camp', mensaje_whatsapp: 'x'.repeat(1001) }).problemas).toHaveLength(1);
    });

    it('al editar solo revisa lo que viene', () => {
      expect(validarCampana({ estado: 'cerrada' }, { parcial: true })).toEqual({ datos: { estado: 'cerrada' }, problemas: [] });
      expect(validarCampana({ dias_mailing: 5, mensaje_whatsapp: '' }, { parcial: true }).datos).toEqual({ dias_mailing: 5, mensaje_whatsapp: null });
      expect(validarCampana({ estado: 'pausada' }, { parcial: true }).problemas).toHaveLength(1);
      expect(validarCampana({ nombre: 'a' }, { parcial: true }).problemas).toHaveLength(1);
      expect(validarCampana({ envio_id: 9 }, { parcial: true }).datos).toEqual({}); // el envío no se cambia
    });
  });

  describe('contactos al crear la campaña', () => {
    const fila = (correo: string, extra: Record<string, any> = {}): any => ({ correo, nombre: 'ANA MARÍA', apellido: 'Pérez', telefono: '', whatsapp: '', fuente: 'comunidad', perfil: 'dentista', ...extra });
    const filas = [
      fila('ana@x.cl', { telefono: '912345678' }),
      fila('clinica@x.cl', { nombre: 'Clínica Sonrisa', apellido: '', fuente: 'rastreo', perfil: 'clinica', telefono: '+56 2 2345 6789', whatsapp: '+56987654321' }),
      fila('clinica@x.cl', { nombre: 'carla', apellido: 'Rojas', fuente: 'evento' }), // misma dirección: el saludo es para la persona
      fila('baja@x.cl', { telefono: '911111111' }),
      fila('fallo@x.cl', { nombre: 'Pedro', apellido: 'Soto', telefono: '922222222' }),
    ];
    const destinatarios = [
      { email: 'ANA@x.cl ', enviado_at: dia(1).toISOString(), fallo: null },
      { email: 'clinica@x.cl', enviado_at: dia(1, 13).toISOString(), fallo: null },
      { email: 'desconocido@x.cl', enviado_at: dia(1).toISOString(), fallo: null },
      { email: 'baja@x.cl', enviado_at: dia(1).toISOString(), fallo: null },
      { email: 'fallo@x.cl', enviado_at: null, fallo: '550 mailbox not found' },
      { email: 'pendiente@x.cl', enviado_at: null, fallo: null },
      { email: 'ana@x.cl', enviado_at: dia(1).toISOString(), fallo: null }, // repetido
    ];

    it('un contacto por correo enviado, con el nombre y el teléfono de Comunidad', () => {
      const r = contactosIniciales(destinatarios, filas, ['BAJA@x.cl'], dia(5));
      expect(r.resumen).toEqual({ enviados: 3, fallidos: 1, sin_enviar: 1, de_baja: 1, sin_telefono: 1 });
      expect(r.contactos.map((c) => c.email)).toEqual(['ana@x.cl', 'clinica@x.cl', 'desconocido@x.cl', 'fallo@x.cl']);
      const [ana, clinica, desconocido] = r.contactos;
      expect(ana).toMatchObject({ nombre: 'ANA MARÍA Pérez', saludo: 'Ana', telefono: '912345678', paso: 'mailing', estado: 'en_curso' });
      // El plazo del correo corre desde que salió, no desde que se crea la campaña.
      expect(ana.paso_desde).toBe(dia(1).toISOString());
      expect(ana.historial).toEqual([{ fecha: dia(1).toISOString(), usuario: null, accion: 'mailing', detalle: 'Se le envió el correo.' }]);
      // Persona antes que clínica; si la persona no tiene teléfono sirve el de la otra fila (WhatsApp antes que fijo).
      expect(clinica).toMatchObject({ nombre: 'carla Rojas', saludo: 'Carla', telefono: '+56987654321' });
      expect(desconocido).toMatchObject({ nombre: null, saludo: null, telefono: null, estado: 'en_curso' });
    });

    it('el correo que falló entra cerrado; el que nunca salió y el dado de baja no entran', () => {
      const r = contactosIniciales(destinatarios, filas, ['baja@x.cl'], dia(5));
      const fallo = r.contactos.find((c) => c.email === 'fallo@x.cl');
      expect(fallo).toMatchObject({ estado: 'cerrado', resultado: 'correo_fallido', paso: 'mailing', telefono: '922222222' });
      expect(fallo?.historial[0].detalle).toContain('550 mailbox not found');
      expect(r.contactos.some((c) => c.email === 'pendiente@x.cl' || c.email === 'baja@x.cl')).toBe(false);
    });
  });

  describe('avance automático', () => {
    it('en Mailing espera los días de la campaña y recién entonces pasa a WhatsApp', () => {
      const c = contacto();
      expect(avanzar(c, campana, dia(3))).toBeNull(); // dos días
      expect(avanzar(c, campana, new Date(dia(4).getTime() - 1))).toBeNull(); // un instante antes
      const r = cambio(avanzar(c, campana, dia(6)));
      // El paso nuevo cuenta desde que venció el plazo, no desde que alguien abrió la campaña.
      expect(r.cambios).toEqual({ paso: 'whatsapp', paso_desde: dia(4).toISOString() });
      expect(r.entrada).toMatchObject({ fecha: dia(6).toISOString(), usuario: null, accion: 'avance' });
      expect(r.entrada.detalle).toContain('3 días');
    });

    it('sin un teléfono utilizable no pasa a WhatsApp: queda cerrado', () => {
      const r = cambio(avanzar(contacto({ telefono: '12345' }), campana, dia(5)));
      expect(r.cambios).toEqual({ estado: 'cerrado', resultado: 'sin_telefono' });
      expect(cambio(avanzar(contacto({ telefono: null }), campana, dia(5))).cambios.resultado).toBe('sin_telefono');
    });

    it('en WhatsApp no avanza solo mientras no se le haya escrito', () => {
      const c = contacto({ paso: 'whatsapp', paso_desde: dia(4).toISOString() });
      expect(venceEn(c, campana)).toBeNull();
      expect(avanzar(c, campana, dia(30))).toBeNull();
    });

    it('en WhatsApp pasa a Llamada cuando se cumplen los días desde que se le escribió', () => {
      const c = contacto({ paso: 'whatsapp', paso_desde: dia(4).toISOString(), whatsapp_enviado_at: dia(6).toISOString() });
      expect(avanzar(c, campana, dia(7))).toBeNull();
      const r = cambio(avanzar(c, campana, dia(9)));
      expect(r.cambios).toEqual({ paso: 'llamada', paso_desde: dia(8).toISOString() });
      expect(r.entrada.detalle).toContain('2 días');
    });

    it('reabierto en WhatsApp, el plazo corre desde la reapertura', () => {
      const c = contacto({ paso: 'whatsapp', whatsapp_enviado_at: dia(6).toISOString(), paso_desde: dia(20).toISOString() });
      expect(avanzar(c, campana, dia(21))).toBeNull();
      expect(cambio(avanzar(c, campana, dia(22))).cambios.paso).toBe('llamada');
    });

    it('en Llamada, respondido, cerrado o con la campaña cerrada no se mueve', () => {
      expect(avanzar(contacto({ paso: 'llamada' }), campana, dia(30))).toBeNull();
      expect(avanzar(contacto({ estado: 'respondio' }), campana, dia(30))).toBeNull();
      expect(avanzar(contacto({ estado: 'cerrado', resultado: 'no_contesta' }), campana, dia(30))).toBeNull();
      expect(avanzar(contacto(), { ...campana, estado: 'cerrada' }, dia(30))).toBeNull();
    });

    it('con 0 días pasa de inmediato', () => {
      expect(cambio(avanzar(contacto(), { ...campana, dias_mailing: 0 }, dia(1))).cambios.paso).toBe('whatsapp');
    });

    it('quien se dio de baja de los correos queda cerrado, esté en el paso que esté', () => {
      const r = cambio(avanzar(contacto({ paso: 'whatsapp' }), campana, dia(2), { deBaja: true }));
      expect(r.cambios).toEqual({ estado: 'cerrado', resultado: 'baja' });
      expect(avanzar(contacto({ estado: 'respondio' }), campana, dia(2), { deBaja: true })).toBeNull();
    });

    it('cada cambio deja su línea en el historial (y se guardan las últimas)', () => {
      const c = contacto({ historial: [{ fecha: dia(1).toISOString(), usuario: null, accion: 'mailing', detalle: 'Se le envió el correo.' }] });
      const n = conCambio(c, cambio(avanzar(c, campana, dia(5))));
      expect(n.paso).toBe('whatsapp');
      expect(n.historial.map((h) => h.accion)).toEqual(['mailing', 'avance']);
      expect(n.updated_at).toBe(dia(5).toISOString());
      expect(c.historial).toHaveLength(1); // no toca el original
      const largo = contacto({ historial: Array.from({ length: HISTORIAL_MAX }, (_, i) => ({ fecha: dia(1).toISOString(), usuario: null, accion: 'nota', detalle: String(i) })) });
      const tope = conCambio(largo, cambio(aplicarAccion(largo, 'nota', { nota: 'última' }, ctx(2))));
      expect(tope.historial).toHaveLength(HISTORIAL_MAX);
      expect(tope.historial[HISTORIAL_MAX - 1].detalle).toBe('última');
    });
  });

  describe('acciones a mano', () => {
    it('«Respondió» sirve en cualquier paso y guarda en cuál fue', () => {
      const r = cambio(aplicarAccion(contacto({ paso: 'whatsapp' }), 'respondio', { nota: ' Pidió catálogo ' }, ctx(5)));
      expect(r.cambios).toEqual({ estado: 'respondio', resultado: null, respondio_at: dia(5).toISOString(), respondio_en: 'whatsapp', nota: 'Pidió catálogo' });
      expect(r.entrada).toMatchObject({ usuario: 'ruth@amsodent.cl', accion: 'respondio' });
      expect(r.entrada.detalle).toContain('Pidió catálogo');
      expect(aplicarAccion(contacto({ estado: 'cerrado' }), 'respondio', {}, ctx(5))).toHaveProperty('error');
    });

    it('«Pasar al siguiente» adelanta un paso (sin teléfono, se cierra) y no pasa de Llamada', () => {
      expect(cambio(aplicarAccion(contacto(), 'siguiente', {}, ctx(2))).cambios).toEqual({ paso: 'whatsapp', paso_desde: dia(2).toISOString() });
      expect(cambio(aplicarAccion(contacto({ paso: 'whatsapp' }), 'siguiente', {}, ctx(2))).cambios).toEqual({ paso: 'llamada', paso_desde: dia(2).toISOString() });
      expect(cambio(aplicarAccion(contacto({ telefono: null }), 'siguiente', {}, ctx(2))).cambios).toEqual({ estado: 'cerrado', resultado: 'sin_telefono' });
      expect(aplicarAccion(contacto({ paso: 'llamada' }), 'siguiente', {}, ctx(2))).toHaveProperty('error');
      expect(aplicarAccion(contacto({ estado: 'respondio' }), 'siguiente', {}, ctx(2))).toHaveProperty('error');
    });

    it('«WhatsApp enviado» solo vale en el paso WhatsApp y echa a correr su plazo', () => {
      const c = contacto({ paso: 'whatsapp', paso_desde: dia(4).toISOString() });
      const r = cambio(aplicarAccion(c, 'whatsapp_enviado', {}, ctx(6)));
      expect(r.cambios).toEqual({ whatsapp_enviado_at: dia(6).toISOString(), whatsapp_enviado_por: 'ruth@amsodent.cl' });
      expect(venceEn(conCambio(c, r), campana)?.toISOString()).toBe(dia(8).toISOString());
      expect(aplicarAccion(contacto(), 'whatsapp_enviado', {}, ctx(6))).toHaveProperty('error');
      expect(aplicarAccion(contacto({ paso: 'llamada' }), 'whatsapp_enviado', {}, ctx(6))).toHaveProperty('error');
    });

    it('la llamada exige resultado; «interesado» cuenta como respuesta y el resto cierra', () => {
      const c = contacto({ paso: 'llamada' });
      expect(aplicarAccion(c, 'llamada', {}, ctx(9))).toHaveProperty('error');
      expect(aplicarAccion(c, 'llamada', { resultado: 'sin_telefono' }, ctx(9))).toHaveProperty('error');
      expect(cambio(aplicarAccion(c, 'llamada', { resultado: 'interesado', nota: 'Quiere cotización' }, ctx(9))).cambios).toEqual({
        estado: 'respondio', resultado: 'interesado', llamada_at: dia(9).toISOString(), respondio_at: dia(9).toISOString(), respondio_en: 'llamada', nota: 'Quiere cotización',
      });
      for (const resultado of ['no_interesado', 'no_contesta', 'numero_equivocado']) {
        expect(cambio(aplicarAccion(c, 'llamada', { resultado }, ctx(9))).cambios).toEqual({ estado: 'cerrado', resultado, llamada_at: dia(9).toISOString() });
      }
      expect(aplicarAccion(contacto({ paso: 'whatsapp' }), 'llamada', { resultado: 'interesado' }, ctx(9))).toHaveProperty('error');
    });

    it('«Reabrir» devuelve a «en curso» en su paso, con el plazo desde ahora', () => {
      const c = contacto({ paso: 'llamada', estado: 'cerrado', resultado: 'no_contesta' });
      expect(cambio(aplicarAccion(c, 'reabrir', {}, ctx(12))).cambios).toEqual({ estado: 'en_curso', resultado: null, respondio_at: null, respondio_en: null, paso_desde: dia(12).toISOString() });
      expect(aplicarAccion(contacto(), 'reabrir', {}, ctx(12))).toHaveProperty('error');
      // A quien se dio de baja no se le reabre desde aquí.
      expect(aplicarAccion(contacto({ estado: 'cerrado', resultado: 'baja' }), 'reabrir', {}, ctx(12, { deBaja: true }))).toHaveProperty('error');
    });

    it('corregir el teléfono destraba a quien se cerró por no tenerlo', () => {
      const sin = contacto({ telefono: null, estado: 'cerrado', resultado: 'sin_telefono' });
      expect(cambio(aplicarAccion(sin, 'telefono', { telefono: ' 9 8765 4321 ' }, ctx(7))).cambios).toEqual({ telefono: '9 8765 4321', estado: 'en_curso', resultado: null, paso: 'whatsapp', paso_desde: dia(7).toISOString() });
      // En cualquier otro caso solo cambia el número.
      expect(cambio(aplicarAccion(contacto({ paso: 'llamada', estado: 'cerrado', resultado: 'numero_equivocado' }), 'telefono', { telefono: '987654321' }, ctx(7))).cambios).toEqual({ telefono: '987654321' });
      expect(aplicarAccion(sin, 'telefono', { telefono: '123' }, ctx(7))).toHaveProperty('error');
    });

    it('la nota se agrega sin cambiar el paso ni el estado', () => {
      expect(cambio(aplicarAccion(contacto(), 'nota', { nota: 'Llamar el lunes' }, ctx(3)))).toEqual({ cambios: { nota: 'Llamar el lunes' }, entrada: { fecha: dia(3).toISOString(), usuario: 'ruth@amsodent.cl', accion: 'nota', detalle: 'Llamar el lunes' } });
      expect(aplicarAccion(contacto(), 'nota', { nota: '  ' }, ctx(3))).toHaveProperty('error');
    });
  });

  describe('embudo', () => {
    it('cuenta en curso y respondidos por paso, cerrados por motivo y la tasa de respuesta', () => {
      const e = embudo([
        contacto(),
        contacto({ paso: 'whatsapp' }),
        contacto({ paso: 'whatsapp', whatsapp_enviado_at: dia(6).toISOString() }),
        contacto({ paso: 'llamada' }),
        contacto({ estado: 'respondio', respondio_en: 'mailing' }),
        contacto({ paso: 'whatsapp', estado: 'respondio', respondio_en: 'whatsapp' }),
        contacto({ paso: 'llamada', estado: 'respondio', resultado: 'interesado', respondio_en: 'llamada' }),
        contacto({ paso: 'llamada', estado: 'cerrado', resultado: 'no_contesta' }),
        contacto({ estado: 'cerrado', resultado: 'sin_telefono' }),
        contacto({ estado: 'cerrado', resultado: 'correo_fallido' }),
      ]);
      expect(e).toEqual({
        total: 10, en_curso: 4, respondieron: 3, cerrados: 3,
        pasos: { mailing: { en_curso: 1, respondieron: 1 }, whatsapp: { en_curso: 2, respondieron: 1 }, llamada: { en_curso: 1, respondieron: 1 } },
        whatsapp_por_escribir: 1,
        por_resultado: { no_contesta: 1, sin_telefono: 1, correo_fallido: 1 },
        tasa_respuesta: 33, // 3 de 9: al del correo fallido no se le pudo pedir respuesta
        asignados: 0, respondieron_sin_asignar: 3, terminado: false,
      });
    });

    it('sin contactos no hay tasa', () => {
      expect(embudo([])).toMatchObject({ total: 0, tasa_respuesta: null });
      expect(embudo([contacto({ estado: 'cerrado', resultado: 'correo_fallido' })]).tasa_respuesta).toBeNull();
    });
  });

  describe('presentación', () => {
    it('el contacto sale con su enlace de WhatsApp y cuándo avanza solo', () => {
      const v = vistaContacto(contacto(), campana);
      expect(v).toMatchObject({ id: 1, telefono_whatsapp: '56912345678', avanza_at: dia(4).toISOString(), resultado_nombre: null });
      expect(v.enlace_whatsapp).toBe(`https://wa.me/56912345678?text=${encodeURIComponent('Hola Ana, te escribimos de Amsodent.')}`);
      const cerrado = vistaContacto(contacto({ telefono: null, estado: 'cerrado', resultado: 'sin_telefono' }), campana);
      expect(cerrado).toMatchObject({ telefono_whatsapp: null, enlace_whatsapp: null, avanza_at: null, resultado_nombre: 'Sin teléfono' });
    });
  });

  describe('ruta configurable (2026-12-08)', () => {
    it('acepta rutas válidas y rechaza las que no', () => {
      expect(leerPasos(['mailing', 'llamada'])).toEqual(['mailing', 'llamada']);
      expect(leerPasos(['llamada', 'whatsapp'])).toEqual(['llamada', 'whatsapp']);
      expect(leerPasos('whatsapp')).toEqual(['whatsapp']);
      expect(leerPasos(['whatsapp', 'mailing'])).toBeNull();
      expect(leerPasos(['whatsapp', 'whatsapp'])).toBeNull();
      expect(leerPasos(['fax'])).toBeNull();
      expect(leerPasos([])).toBeNull();
      expect(pasosDe({})).toEqual(['mailing', 'whatsapp', 'llamada']);
      expect(validarCampana({ envio_id: 1, nombre: 'Navidad' }).datos.pasos).toEqual(['mailing', 'whatsapp', 'llamada']);
      expect(validarCampana({ envio_id: 1, nombre: 'Navidad', pasos: ['llamada', 'mailing'] }).problemas.length).toBe(1);
      expect(validarCampana({ pasos: ['mailing'] }, { parcial: true }).problemas.length).toBe(1);
    });

    it('Mailing → Llamada: sin respuesta al correo pasa directo a Llamada', () => {
      const r = cambio(avanzar(contacto(), { ...campana, pasos: ['mailing', 'llamada'] }, dia(5)));
      expect(r.cambios).toMatchObject({ paso: 'llamada' });
    });

    it('el último paso sin respuesta cierra el contacto', () => {
      const soloMailing = cambio(avanzar(contacto(), { ...campana, pasos: ['mailing'] }, dia(5)));
      expect(soloMailing.cambios).toMatchObject({ estado: 'cerrado', resultado: 'sin_respuesta' });
      const wa = contacto({ paso: 'whatsapp', whatsapp_enviado_at: dia(2).toISOString() });
      expect(cambio(avanzar(wa, { ...campana, pasos: ['mailing', 'whatsapp'] }, dia(5))).cambios).toMatchObject({ estado: 'cerrado', resultado: 'sin_respuesta' });
    });

    it('Llamada → WhatsApp: quien no contesta pasa a WhatsApp', () => {
      const r = cambio(aplicarAccion(contacto({ paso: 'llamada' }), 'llamada', { resultado: 'no_contesta' }, ctx(5, { pasos: ['llamada', 'whatsapp'] })));
      expect(r.cambios).toMatchObject({ paso: 'whatsapp' });
      expect(r.cambios).not.toHaveProperty('estado');
      const fin = cambio(aplicarAccion(contacto({ paso: 'llamada' }), 'llamada', { resultado: 'no_contesta' }, ctx(5)));
      expect(fin.cambios).toMatchObject({ estado: 'cerrado', resultado: 'no_contesta' });
    });

    it('sin Mailing, los contactos parten en el primer paso', () => {
      const { contactos } = contactosIniciales(
        [{ email: 'ana@x.cl', enviado_at: dia(1).toISOString() }, { email: 'luis@x.cl', enviado_at: dia(1).toISOString() }],
        [{ correo: 'ana@x.cl', nombre: 'Ana', apellido: null, telefono: '912345678', whatsapp: null, fuente: 'registro', perfil: null } as any],
        [], dia(3), ['llamada', 'whatsapp'],
      );
      expect(contactos[0]).toMatchObject({ paso: 'llamada', estado: 'en_curso' });
      expect(contactos[1]).toMatchObject({ paso: 'llamada', estado: 'cerrado', resultado: 'sin_telefono' });
    });
  });

  it('reconoce cuando falta la migración', () => {
    expect(sinTabla({ code: 'PGRST205', message: "Could not find the table 'public.campanas_flujo' in the schema cache" })).toBe(true);
    expect(sinTabla({ code: '42P01', message: 'relation "campanas_flujo" does not exist' })).toBe(true);
    expect(sinTabla({ code: '23505', message: 'duplicate key value violates unique constraint' })).toBe(false);
  });
});
