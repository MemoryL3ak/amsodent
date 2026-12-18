import { ContactoFlujo, aplicarAccion, conCambio, embudo, vistaContacto } from './campanas-flujo';
import { avisoAsignacion, avisoCicloTerminado, comoTermino, ejecutivosDe, resultados, vistaAsignado } from './campanas-asignacion';

describe('Fin del ciclo de campaña: asignar a ejecutivo y embudo de resultados', () => {
  const dia = (n: number, hora = 12) => new Date(Date.UTC(2026, 11, n, hora, 0, 0));
  let serie = 0;
  const contacto = (extra: Partial<ContactoFlujo> = {}): ContactoFlujo => ({
    id: ++serie, campana_id: 7, email: `c${serie}@x.cl`, nombre: 'Ana Pérez', saludo: 'Ana', telefono: '+56 9 1234 5678', paso: 'mailing', estado: 'en_curso', resultado: null,
    paso_desde: dia(1).toISOString(), whatsapp_enviado_at: null, whatsapp_enviado_por: null, llamada_at: null, respondio_at: null, respondio_en: null,
    nota: null, historial: [], ...extra,
  });
  const ctx = (n: number) => ({ ahora: dia(n), usuario: 'ruth@amsodent.cl' });
  const cambio = (r: any) => {
    if (!r || 'error' in r) throw new Error(`se esperaba un cambio y vino ${JSON.stringify(r)}`);
    return r;
  };
  const laura = { email: 'laura@amsodent.cl', nombre: 'Laura Soto' };
  const pancho = { email: 'pancho@amsodent.cl', nombre: 'Francisco Núñez' };

  describe('ejecutivos', () => {
    it('son el equipo comercial por rol, más las excepciones, sin repetir y por nombre', () => {
      const lista = ejecutivosDe([
        { email: 'Pancho@Amsodent.cl', nombre: 'Francisco Núñez', rol: 'ventas' },
        { email: 'ruth@amsodent.cl', nombre: 'Ruth', rol: 'jefe_ventas_especial' },
        { email: 'bodega@amsodent.cl', nombre: 'Bodega', rol: 'bodega' },
        { email: 'admin@amsodent.cl', nombre: 'Ariel', rol: 'admin' },
        { email: 'diego.cruz@bvan.cl', nombre: 'Diego Cruz', rol: 'admin' },
        { email: 'pancho@amsodent.cl', nombre: 'Repetido', rol: 'ventas' },
        { email: '', nombre: 'Sin correo', rol: 'ventas' },
        { email: 'ido@amsodent.cl', nombre: 'Ya no está', rol: 'ventas', activo: false },
        { email: 'sin.nombre@amsodent.cl', rol: 'ventas_especial' },
      ]);
      expect(lista).toEqual([
        { email: 'diego.cruz@bvan.cl', nombre: 'Diego Cruz' },
        { email: 'pancho@amsodent.cl', nombre: 'Francisco Núñez' },
        { email: 'ruth@amsodent.cl', nombre: 'Ruth' },
        { email: 'sin.nombre@amsodent.cl', nombre: 'sin.nombre@amsodent.cl' },
      ]);
    });
  });

  describe('asignar', () => {
    it('solo se asigna a quien ya salió del flujo', () => {
      expect(aplicarAccion(contacto({ paso: 'whatsapp' }), 'asignar', { ejecutivo: laura }, ctx(5))).toEqual({ error: 'Sigue en curso en el paso WhatsApp: se asigna cuando responde o termina su ruta.' });
      const r = cambio(aplicarAccion(contacto({ estado: 'respondio', respondio_en: 'whatsapp' }), 'asignar', { ejecutivo: laura, nota: 'Pidió lista de precios' }, ctx(5)));
      expect(r.cambios).toEqual({ asignado_a: 'laura@amsodent.cl', asignado_nombre: 'Laura Soto', asignado_at: dia(5).toISOString(), asignado_por: 'ruth@amsodent.cl', nota: 'Pidió lista de precios' });
      expect(r.entrada).toMatchObject({ accion: 'asignar', usuario: 'ruth@amsodent.cl', detalle: 'Asignado a Laura Soto. Nota: Pidió lista de precios' });
      // También un cerrado sin respuesta (p. ej. para una visita).
      expect(cambio(aplicarAccion(contacto({ estado: 'cerrado', resultado: 'no_contesta' }), 'asignar', { ejecutivo: laura }, ctx(5))).cambios).toMatchObject({ asignado_a: 'laura@amsodent.cl' });
    });

    it('pide un ejecutivo, no repite la asignación y deja rastro al reasignar', () => {
      const c = contacto({ estado: 'respondio', asignado_a: 'laura@amsodent.cl', asignado_nombre: 'Laura Soto', seguimiento: 'contactado' });
      expect(aplicarAccion(c, 'asignar', {}, ctx(6))).toEqual({ error: 'Elige el ejecutivo.' });
      expect(aplicarAccion(c, 'asignar', { ejecutivo: { email: 'LAURA@amsodent.cl' } }, ctx(6))).toEqual({ error: 'Ya está asignado a Laura Soto.' });
      const r = cambio(aplicarAccion(c, 'asignar', { ejecutivo: pancho }, ctx(6)));
      expect(r.cambios).toMatchObject({ asignado_a: 'pancho@amsodent.cl', asignado_nombre: 'Francisco Núñez' });
      expect(r.entrada.detalle).toBe('Reasignado de Laura Soto a Francisco Núñez.');
      // El seguimiento es del contacto: no se pierde al cambiar de ejecutivo.
      expect(conCambio(c, r).seguimiento).toBe('contactado');
    });

    it('quitar la asignación borra también el seguimiento', () => {
      expect(aplicarAccion(contacto({ estado: 'respondio' }), 'quitar_asignacion', {}, ctx(6))).toEqual({ error: 'No está asignado a ningún ejecutivo.' });
      const c = contacto({ estado: 'respondio', asignado_a: 'laura@amsodent.cl', asignado_nombre: 'Laura Soto', seguimiento: 'cotizo', seguimiento_at: dia(5).toISOString() });
      const r = cambio(aplicarAccion(c, 'quitar_asignacion', {}, ctx(6)));
      expect(r.cambios).toEqual({ asignado_a: null, asignado_nombre: null, asignado_at: null, asignado_por: null, seguimiento: null, seguimiento_at: null, seguimiento_nota: null, seguimiento_por: null });
      expect(r.entrada.detalle).toBe('Se le quitó la asignación a Laura Soto.');
    });
  });

  describe('seguimiento del ejecutivo', () => {
    it('exige estar asignado y un resultado válido; la nota va aparte', () => {
      expect(aplicarAccion(contacto({ estado: 'respondio' }), 'seguimiento', { seguimiento: 'cotizo' }, ctx(8))).toEqual({ error: 'Primero asígnalo a un ejecutivo.' });
      const c = contacto({ estado: 'respondio', nota: 'Nota de la campaña', asignado_a: 'laura@amsodent.cl', asignado_nombre: 'Laura Soto' });
      expect(aplicarAccion(c, 'seguimiento', { seguimiento: 'vendido' }, ctx(8))).toEqual({ error: 'Elige en qué quedó el contacto.' });
      const r = cambio(aplicarAccion(c, 'seguimiento', { seguimiento: 'cotizo', nota: 'Cotización 5901' }, { ahora: dia(8), usuario: 'laura@amsodent.cl' }));
      expect(r.cambios).toEqual({ seguimiento: 'cotizo', seguimiento_at: dia(8).toISOString(), seguimiento_nota: 'Cotización 5901', seguimiento_por: 'laura@amsodent.cl' });
      expect(r.entrada).toMatchObject({ accion: 'seguimiento', usuario: 'laura@amsodent.cl', detalle: 'Seguimiento del ejecutivo: cotizó. Nota: Cotización 5901' });
      const nuevo = conCambio(c, r);
      expect(nuevo.nota).toBe('Nota de la campaña');
      expect(vistaContacto(nuevo, { dias_mailing: 3, dias_whatsapp: 2, estado: 'activa' })).toMatchObject({ asignado_a: 'laura@amsodent.cl', seguimiento: 'cotizo', seguimiento_nombre: 'Cotizó', seguimiento_nota: 'Cotización 5901' });
    });
  });

  describe('fin del ciclo', () => {
    it('termina cuando hay contactos y ninguno sigue en curso', () => {
      expect(embudo([]).terminado).toBe(false);
      expect(embudo([contacto({ estado: 'respondio' }), contacto()]).terminado).toBe(false);
      const e = embudo([
        contacto({ estado: 'respondio', respondio_en: 'mailing' }),
        contacto({ estado: 'respondio', respondio_en: 'whatsapp', asignado_a: 'laura@amsodent.cl' }),
        contacto({ estado: 'cerrado', resultado: 'no_contesta', asignado_a: 'laura@amsodent.cl' }),
        contacto({ estado: 'cerrado', resultado: 'sin_respuesta' }),
      ]);
      expect(e).toMatchObject({ terminado: true, total: 4, respondieron: 2, cerrados: 2, asignados: 2, respondieron_sin_asignar: 1 });
    });

    it('avisa a quien lleva la campaña y le dice cuántos faltan por asignar', () => {
      const camp = { id: 7, nombre: 'Navidad', creado_por: 'Ruth@Amsodent.cl', whatsapp_auto_por: 'ruth@amsodent.cl' };
      const e = embudo([contacto({ estado: 'respondio' }), contacto({ estado: 'respondio' }), contacto({ estado: 'cerrado', resultado: 'sin_respuesta' })]);
      const a = avisoCicloTerminado(camp, e);
      expect(a).toMatchObject({
        destinos: ['ruth@amsodent.cl'],
        tipo: 'campana_ciclo_terminado',
        link: '/comunidad-registros?vista=flujo&campana=7',
        mensaje: 'La campaña «Navidad» terminó su ciclo: 2 respondieron (67 %) y 1 sin respuesta de 3 contactos. Asigna los 2 que respondieron a un ejecutivo.',
        metadata: { campana_id: 7, respondieron: 2, cerrados: 1, sin_asignar: 2 },
      });
      expect(avisoCicloTerminado(camp, embudo([contacto()]))).toBeNull(); // sigue en curso
      expect(avisoCicloTerminado({ id: 7, nombre: 'Navidad', creado_por: null }, e)).toBeNull(); // sin a quién avisar
      const todosAsignados = embudo([contacto({ estado: 'respondio', asignado_a: 'laura@amsodent.cl' })]);
      expect(avisoCicloTerminado(camp, todosAsignados)?.mensaje).toBe('La campaña «Navidad» terminó su ciclo: 1 respondió (100 %) y 0 sin respuesta de 1 contacto. Los que respondieron ya tienen ejecutivo.');
    });
  });

  describe('aviso al ejecutivo', () => {
    const camp = { id: 7, nombre: 'Navidad' };
    it('uno por asignación, con el contacto y cómo terminó', () => {
      const uno = contacto({ estado: 'respondio', respondio_en: 'whatsapp', email: 'clinica@x.cl', nombre: 'Clínica Sur' });
      const a = avisoAsignacion(camp, laura, [uno], { email: 'ruth@amsodent.cl', nombre: 'Ruth' }, ' Pidió lista de precios ');
      expect(a).toMatchObject({
        destinos: ['laura@amsodent.cl'],
        tipo: 'campana_asignada',
        link: '/contactos-campana?campana=7',
        mensaje: 'Ruth te asignó un contacto de la campaña «Navidad»: Clínica Sur (clinica@x.cl) · Respondió por WhatsApp.',
        metadata: { campana_id: 7, campana: 'Navidad', total: 1, contacto: 'Clínica Sur', como_termino: 'Respondió por WhatsApp', por: 'ruth@amsodent.cl', por_nombre: 'Ruth', nota: 'Pidió lista de precios' },
      });
      const varios = avisoAsignacion(camp, laura, [uno, contacto({ estado: 'cerrado', resultado: 'no_contesta' })], { email: 'ruth@amsodent.cl' });
      expect(varios?.mensaje).toBe('ruth@amsodent.cl te asignó 2 contactos de la campaña «Navidad» (entre ellos Clínica Sur (clinica@x.cl)).');
      expect(varios?.metadata).toMatchObject({ total: 2, como_termino: null, nota: null });
    });

    it('si se los asigna a sí mismo no hay aviso', () => {
      expect(avisoAsignacion(camp, laura, [contacto({ estado: 'respondio' })], { email: 'LAURA@amsodent.cl' })).toBeNull();
      expect(avisoAsignacion(camp, laura, [], { email: 'ruth@amsodent.cl' })).toBeNull();
    });

    it('dice cómo terminó cada contacto', () => {
      expect(comoTermino(contacto({ estado: 'respondio', paso: 'llamada', respondio_en: 'llamada', resultado: 'interesado' }))).toBe('Interesado (llamada)');
      expect(comoTermino(contacto({ estado: 'respondio', respondio_en: 'mailing' }))).toBe('Respondió por Mailing');
      expect(comoTermino(contacto({ estado: 'cerrado', resultado: 'sin_respuesta' }))).toBe('Sin respuesta');
      expect(comoTermino(contacto({ paso: 'whatsapp' }))).toBe('En curso (WhatsApp)');
    });
  });

  describe('embudo de resultados', () => {
    const lista = () => [
      contacto({ email: 'a@x.cl', estado: 'respondio', respondio_en: 'mailing', asignado_a: 'laura@amsodent.cl', asignado_nombre: 'Laura Soto', seguimiento: 'compro' }),
      contacto({ email: 'b@x.cl', paso: 'whatsapp', estado: 'respondio', respondio_en: 'whatsapp', whatsapp_enviado_at: dia(4).toISOString(), asignado_a: 'laura@amsodent.cl', asignado_nombre: 'Laura Soto', seguimiento: 'cotizo' }),
      contacto({ email: 'c@x.cl', paso: 'llamada', estado: 'respondio', resultado: 'interesado', respondio_en: 'llamada', whatsapp_enviado_at: dia(4).toISOString(), llamada_at: dia(7).toISOString(), asignado_a: 'pancho@amsodent.cl', asignado_nombre: 'Francisco Núñez', seguimiento: 'descartado' }),
      contacto({ email: 'd@x.cl', paso: 'llamada', estado: 'respondio', respondio_en: 'llamada', llamada_at: dia(7).toISOString(), asignado_a: 'pancho@amsodent.cl', asignado_nombre: 'Francisco Núñez' }),
      contacto({ email: 'e@x.cl', paso: 'whatsapp', estado: 'respondio', respondio_en: 'whatsapp', whatsapp_enviado_at: dia(4).toISOString() }),
      contacto({ email: 'f@x.cl', paso: 'llamada', estado: 'cerrado', resultado: 'no_contesta', whatsapp_enviado_at: dia(4).toISOString(), llamada_at: dia(7).toISOString() }),
      contacto({ email: 'g@x.cl', estado: 'cerrado', resultado: 'sin_telefono' }),
      contacto({ email: 'h@x.cl', estado: 'cerrado', resultado: 'correo_fallido' }),
      contacto({ email: 'i@x.cl', paso: 'whatsapp' }),
      // Reabierto con ejecutivo: mientras siga en curso no cuenta como asignado.
      contacto({ email: 'j@x.cl', paso: 'llamada', asignado_a: 'laura@amsodent.cl', asignado_nombre: 'Laura Soto', seguimiento: 'contactado' }),
    ];
    const correos = new Map<string, any>([
      ['a@x.cl', { abierto_at: dia(2).toISOString() }],
      ['b@x.cl', { abierto_at: dia(2).toISOString() }],
      ['e@x.cl', {}],
      ['h@x.cl', { fallo: 'rebote' }],
      ['i@x.cl', { abierto_at: dia(3).toISOString() }],
    ]);

    it('cuenta cada etapa, de los contactos a los que compraron', () => {
      const r = resultados(lista(), ['mailing', 'whatsapp', 'llamada'], correos);
      expect(r.etapas.map((e) => [e.clave, e.n])).toEqual([
        ['contactos', 10],
        ['entregados', 9],
        ['abrieron', 3],
        ['respondieron', 5],
        ['asignados', 4],
        ['gestionados', 3],
        ['cotizaron', 2],
        ['compraron', 1],
      ]);
      // «Respondieron» se mide contra los entregados, no contra las aperturas (son aproximadas).
      expect(Object.fromEntries(r.etapas.map((e) => [e.clave, e.de]))).toEqual({
        contactos: null, entregados: 'contactos', abrieron: 'entregados', respondieron: 'entregados', asignados: 'respondieron', gestionados: 'asignados', cotizaron: 'gestionados', compraron: 'cotizaron',
      });
      expect(resultados(lista(), ['whatsapp', 'llamada'], correos).etapas.find((e) => e.clave === 'respondieron')?.de).toBe('contactos');
      expect(r.por_canal).toEqual([
        { clave: 'mailing', nombre: 'Mailing', n: 1 },
        { clave: 'whatsapp', nombre: 'WhatsApp', n: 2 },
        { clave: 'llamada', nombre: 'Llamada', n: 2 },
      ]);
      expect(r.gestiones).toEqual({ whatsapp: 4, llamadas: 3 });
      expect(r.cierres).toEqual([
        { clave: 'no_contesta', nombre: 'No contesta', n: 1 },
        { clave: 'sin_telefono', nombre: 'Sin teléfono', n: 1 },
        { clave: 'correo_fallido', nombre: 'Correo no entregado', n: 1 },
      ]);
    });

    it('resume lo de cada ejecutivo, del que tiene más al que tiene menos', () => {
      expect(resultados(lista(), ['mailing', 'whatsapp', 'llamada'], correos).por_ejecutivo).toEqual([
        { email: 'pancho@amsodent.cl', nombre: 'Francisco Núñez', asignados: 2, sin_gestion: 1, contactados: 1, cotizaron: 0, compraron: 0, descartados: 1 },
        { email: 'laura@amsodent.cl', nombre: 'Laura Soto', asignados: 2, sin_gestion: 0, contactados: 2, cotizaron: 2, compraron: 1, descartados: 0 },
      ]);
    });

    it('sin Mailing en la ruta no hay etapas del correo, y sin datos del correo no hay aperturas', () => {
      expect(resultados(lista(), ['whatsapp', 'llamada'], correos).etapas.map((e) => e.clave)).toEqual(['contactos', 'respondieron', 'asignados', 'gestionados', 'cotizaron', 'compraron']);
      const sinCorreos = resultados(lista(), ['mailing', 'whatsapp'], null);
      expect(sinCorreos.etapas.map((e) => e.clave)).toEqual(['contactos', 'entregados', 'respondieron', 'asignados', 'gestionados', 'cotizaron', 'compraron']);
      expect(sinCorreos.etapas[1].n).toBe(9); // sin el del correo fallido
      expect(resultados([], ['mailing'], null).etapas.every((e) => e.n === 0)).toBe(true);
    });
  });

  describe('lo que ve el ejecutivo', () => {
    it('el contacto con su campaña, cómo terminó y el teléfono listo para llamar', () => {
      const c = contacto({ estado: 'respondio', respondio_en: 'whatsapp', telefono: '9 1234 5678', asignado_a: 'laura@amsodent.cl', asignado_nombre: 'Laura Soto', asignado_at: dia(5).toISOString(), seguimiento: 'contactado', whatsapp_respuesta: 'Sí, me interesa' });
      expect(vistaAsignado(c, { id: 7, nombre: 'Navidad' })).toMatchObject({
        campana_id: 7, campana: 'Navidad', telefono_whatsapp: '56912345678', como_termino: 'Respondió por WhatsApp', seguimiento: 'contactado', seguimiento_nombre: 'Contactado', whatsapp_respuesta: 'Sí, me interesa',
      });
      expect(vistaAsignado(c, null).campana).toBe('Campaña 7');
    });
  });
});
