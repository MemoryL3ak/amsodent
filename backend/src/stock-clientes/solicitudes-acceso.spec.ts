import { claseDe, correoNoCoincide, esRobot, leerSolicitud, limpiarRut, mensajeSolicitud, rutValido } from './solicitudes-acceso';

const buena = {
  rut: '77.777.701-7', razon_social: '  Clínica   Prueba SpA ', giro: 'Servicios odontológicos', tipo: 'clinica', region: 'Ñuble', comuna: 'Chillán',
  direccion: 'Libertad 123', sucursales: '3', ya_compra: true, compra_mensual: 'de_500_a_2000', contacto_nombre: 'Ana Soto', contacto_cargo: 'Administradora',
  contacto_email: 'Ana@Clinica.CL', contacto_telefono: '+56 9 1234 5678', intereses: ['facturas', 'stock', 'inventado'], mensaje: 'Hola\r\n\r\n\r\n\r\nGracias', autoriza_datos: true,
};

describe('Solicitud de acceso al portal', () => {
  test('limpia y deja lista una solicitud completa', () => {
    const s = leerSolicitud(buena);
    expect(s).toMatchObject({
      rut: '777777017', razon_social: 'Clínica Prueba SpA', tipo: 'clinica', sucursales: 3, ya_compra: true, compra_mensual: 'de_500_a_2000',
      contacto_email: 'ana@clinica.cl', intereses: ['stock', 'facturas'], mensaje: 'Hola\n\nGracias',
    });
  });

  test('lo opcional puede faltar', () => {
    const s = leerSolicitud({ ...buena, giro: '', direccion: null, sucursales: '', ya_compra: undefined, compra_mensual: 'x', contacto_cargo: '', intereses: null, mensaje: '' });
    expect(s).toMatchObject({ giro: null, direccion: null, sucursales: null, ya_compra: null, compra_mensual: null, contacto_cargo: null, intereses: [], mensaje: null });
  });

  test.each([
    ['rut', '77.777.701-8', /RUT/],
    ['rut', '1', /RUT/],
    ['razon_social', ' a ', /razón social/],
    ['tipo', 'constructor', /tipo de establecimiento/],
    ['comuna', '', /comuna/],
    ['contacto_nombre', '', /persona de contacto/],
    ['contacto_email', 'ana@clinica', /correo/],
    ['contacto_telefono', '1234', /teléfono/],
    ['autoriza_datos', 'true', /autorizar/],
  ])('rechaza %s = %p', (campo, valor, motivo) => {
    expect(() => leerSolicitud({ ...buena, [campo]: valor })).toThrow(motivo as RegExp);
  });

  test('corta los textos largos y quita caracteres de control', () => {
    const s = leerSolicitud({ ...buena, razon_social: `Uno\u0000\nDos ${'x'.repeat(500)}`, mensaje: 'm'.repeat(5000), sucursales: 100000 });
    expect(s.razon_social.startsWith('Uno Dos x')).toBe(true);
    expect(s.razon_social).toHaveLength(160);
    expect(s.mensaje).toHaveLength(1500);
    expect(s.sucursales).toBe(999);
  });

  test('el campo oculto delata a un robot', () => {
    expect(esRobot({ ...buena, sitio_web: 'http://spam' })).toBe(true);
    expect(esRobot({ ...buena, sitio_web: '' })).toBe(false);
    expect(esRobot(buena)).toBe(false);
  });

  test('RUT con dígito K y largo mínimo', () => {
    expect(limpiarRut('10.000.013-K')).toBe('10000013k');
    expect(rutValido('10000013k')).toBe(true);
    expect(rutValido('00')).toBe(false);
  });

  test('avisa si el correo de quien pide no es el del cliente', () => {
    expect(correoNoCoincide('ana@clinica.cl', 'ana@clinica.cl; pagos@clinica.cl')).toBe(false);
    expect(correoNoCoincide('otra@clinica.cl', 'pagos@clinica.cl')).toBe(false); // mismo dominio de la empresa
    expect(correoNoCoincide('ana@gmail.com', 'pagos@clinica.cl')).toBe(true);
    expect(correoNoCoincide('ana@gmail.com', 'luis@gmail.com')).toBe(true); // gmail lo tiene cualquiera
    expect(correoNoCoincide('ana@gmail.com', null)).toBe(false); // sin correo registrado no hay qué comparar
  });

  test('texto del aviso', () => {
    expect(mensajeSolicitud({ razon_social: 'Clínica Prueba', tipo: 'clinica', comuna: 'Chillán' }, true)).toBe('Clínica Prueba (Clínica dental, Chillán) pide acceso al portal del cliente.');
    expect(mensajeSolicitud({ razon_social: 'Clínica Prueba', tipo: 'otro', comuna: null }, false)).toBe('Clínica Prueba (Otro) pide acceso al portal del cliente. Su RUT todavía no está en Clientes.');
    expect(mensajeSolicitud({ razon_social: 'Clínica Prueba', tipo: 'clinica', comuna: 'Chillán' }, false, 'demo')).toBe('Clínica Prueba (Clínica dental, Chillán) pide una demo del portal del cliente. Su RUT todavía no está en Clientes.');
  });

  test('la demo usa el mismo formulario con menos datos', () => {
    const { giro, direccion, sucursales, ya_compra, compra_mensual, ...demo } = buena;
    expect(leerSolicitud(demo)).toMatchObject({ rut: '777777017', contacto_email: 'ana@clinica.cl', giro: null, direccion: null, sucursales: null, ya_compra: null, compra_mensual: null });
    expect(claseDe('demo')).toBe('demo');
    expect([undefined, null, '', 'DEMO', 'otra', { a: 1 }].map(claseDe)).toEqual(Array(6).fill('acceso'));
  });
});
