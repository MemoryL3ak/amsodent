import {
  archivosDeActividad,
  puedeEliminarActividad,
  puedeEliminarPago,
  ARCHIVO_MAX_BYTES,
  ESTADOS,
  GESTORES_POR_DEFECTO,
  MEDIOS_PAGO,
  TIPOS_ACTIVIDAD,
  TIPOS_DOCUMENTO,
  TIPO_AVISO_ESTADO,
  TIPO_AVISO_SOLICITUD,
  correoValido,
  destinatariosComentario,
  destinatariosEstado,
  destinatariosNueva,
  detallePago,
  esAbierta,
  esEstado,
  esGestor,
  esMedioPago,
  esResultado,
  esTipoDocumento,
  fechaCorta,
  fechaValida,
  formatearMonto,
  gestoresPagos,
  hoyChile,
  limpiarMonto,
  mensajeAvisoComentario,
  mensajeAvisoEstado,
  mensajeAvisoNueva,
  nombreActividad,
  nombreEstado,
  nombreMedioPago,
  puedeTransicionar,
  puedeVer,
  sinTabla,
  validarArchivo,
  validarComentario,
  validarNueva,
  validarPago,
  validarRechazo,
} from './pagos-proveedores.reglas';

const RUTH = 'admin@amsodentmedical.cl';
const DAMARIS = 'damarisalarcon39@gmail.com';
const GESTORES = [RUTH, DAMARIS];
const vendedor = { email: 'francisco@amsodentmedical.cl', esAdmin: false };
const otroVendedor = { email: 'camila@amsodentmedical.cl', esAdmin: false };
const gestora = { email: DAMARIS, esAdmin: false };
const administrador = { email: 'ariel@amsodentmedical.cl', esAdmin: true };

describe('Pagos a proveedores: catálogos', () => {
  it('trae las tres columnas del tablero, en su orden', () => {
    expect(ESTADOS.map((e) => e.clave)).toEqual(['pendiente', 'en_gestion', 'resuelta']);
    expect(ESTADOS.map((e) => e.nombre)).toEqual(['Pendiente', 'En gestión', 'Resuelta']);
  });

  it('valida estado, resultado, tipo de documento y medio de pago por su clave', () => {
    expect(esEstado('en_gestion')).toBe(true);
    expect(esEstado('pagada')).toBe(false);
    expect(esResultado('pagada')).toBe(true);
    expect(esResultado('rechazada')).toBe(true);
    expect(esResultado('resuelta')).toBe(false);
    expect(TIPOS_DOCUMENTO.map((t) => t.clave)).toEqual(['factura', 'boleta', 'orden_compra', 'otro']);
    expect(esTipoDocumento('orden_compra')).toBe(true);
    expect(esTipoDocumento('guia')).toBe(false);
    expect(MEDIOS_PAGO.map((m) => m.clave)).toEqual(['transferencia', 'cheque', 'efectivo', 'tarjeta', 'otro']);
    expect(esMedioPago('cheque')).toBe(true);
    expect(esMedioPago('Cheque')).toBe(false);
    expect(esMedioPago(undefined)).toBe(false);
  });

  it('los tipos de actividad son los de la migración', () => {
    expect(TIPOS_ACTIVIDAD.map((t) => t.clave)).toEqual(['creada', 'comentario', 'tomada', 'pago', 'rechazo', 'reapertura']);
    expect(nombreActividad('pago')).toBe('Pago registrado');
    expect(nombreEstado('en_gestion')).toBe('En gestión');
    expect(nombreMedioPago('transferencia')).toBe('Transferencia');
    expect(nombreMedioPago('bitcoin')).toBe('bitcoin');
  });
});

describe('Pagos a proveedores: gestores', () => {
  it('por defecto son Ruth y Damaris', () => {
    expect(GESTORES_POR_DEFECTO).toEqual([RUTH, DAMARIS]);
    expect(gestoresPagos(undefined)).toEqual([RUTH, DAMARIS]);
    expect(gestoresPagos('')).toEqual([RUTH, DAMARIS]);
    expect(gestoresPagos('   ')).toEqual([RUTH, DAMARIS]);
  });

  it('la variable PAGOS_PROVEEDORES_GESTORES los reemplaza (separados por coma, sin repetir, en minúsculas)', () => {
    expect(gestoresPagos('Finanzas@amsodentmedical.cl, tesoreria@amsodentmedical.cl ,finanzas@amsodentmedical.cl')).toEqual([
      'finanzas@amsodentmedical.cl',
      'tesoreria@amsodentmedical.cl',
    ]);
    expect(gestoresPagos('uno@amsodentmedical.cl;dos@amsodentmedical.cl')).toEqual(['uno@amsodentmedical.cl', 'dos@amsodentmedical.cl']);
  });

  it('una variable sin ningún correo válido cae a los gestores por defecto', () => {
    expect(gestoresPagos('ruth, damaris')).toEqual([RUTH, DAMARIS]);
  });

  it('lee la variable de entorno cuando no se le pasa nada', () => {
    const antes = process.env.PAGOS_PROVEEDORES_GESTORES;
    try {
      process.env.PAGOS_PROVEEDORES_GESTORES = 'tesoreria@amsodentmedical.cl';
      expect(gestoresPagos()).toEqual(['tesoreria@amsodentmedical.cl']);
      delete process.env.PAGOS_PROVEEDORES_GESTORES;
      expect(gestoresPagos()).toEqual([RUTH, DAMARIS]);
    } finally {
      if (antes === undefined) delete process.env.PAGOS_PROVEEDORES_GESTORES;
      else process.env.PAGOS_PROVEEDORES_GESTORES = antes;
    }
  });

  it('gestor = está en la lista o es administrador', () => {
    expect(esGestor(gestora, GESTORES)).toBe(true);
    expect(esGestor({ email: ' Admin@AmsodentMedical.cl ', esAdmin: false }, GESTORES)).toBe(true);
    expect(esGestor(administrador, GESTORES)).toBe(true);
    expect(esGestor(vendedor, GESTORES)).toBe(false);
    expect(esGestor({ email: '', esAdmin: false }, GESTORES)).toBe(false);
  });
});

describe('Pagos a proveedores: quién ve qué', () => {
  const pago = { solicitada_por: vendedor.email };

  it('el gestor y el administrador ven todas', () => {
    expect(puedeVer(pago, gestora, GESTORES)).toBe(true);
    expect(puedeVer(pago, administrador, GESTORES)).toBe(true);
  });

  it('quien no es gestor ve solo las que solicitó', () => {
    expect(puedeVer(pago, vendedor, GESTORES)).toBe(true);
    expect(puedeVer({ solicitada_por: ' Francisco@AmsodentMedical.cl ' }, vendedor, GESTORES)).toBe(true);
    expect(puedeVer(pago, otroVendedor, GESTORES)).toBe(false);
    expect(puedeVer({ solicitada_por: null }, vendedor, GESTORES)).toBe(false);
    expect(puedeVer(pago, { email: '', esAdmin: false }, GESTORES)).toBe(false);
  });
});

describe('Pagos a proveedores: transiciones', () => {
  it('pendiente → en gestión → resuelta, y pendiente → resuelta directo', () => {
    expect(puedeTransicionar('pendiente', 'en_gestion')).toBe(true);
    expect(puedeTransicionar('en_gestion', 'resuelta')).toBe(true);
    expect(puedeTransicionar('pendiente', 'resuelta')).toBe(true);
  });

  it('una resuelta se reabre: vuelve a en gestión', () => {
    expect(puedeTransicionar('resuelta', 'en_gestion')).toBe(true);
  });

  it('nada vuelve a pendiente ni se queda donde está', () => {
    expect(puedeTransicionar('en_gestion', 'pendiente')).toBe(false);
    expect(puedeTransicionar('resuelta', 'pendiente')).toBe(false);
    expect(puedeTransicionar('pendiente', 'pendiente')).toBe(false);
    expect(puedeTransicionar('en_gestion', 'en_gestion')).toBe(false);
    expect(puedeTransicionar('resuelta', 'resuelta')).toBe(false);
  });

  it('rechaza estados desconocidos', () => {
    expect(puedeTransicionar('pagada', 'en_gestion')).toBe(false);
    expect(puedeTransicionar('pendiente', 'pagada')).toBe(false);
    expect(puedeTransicionar(undefined, null)).toBe(false);
  });

  it('abierta = pendiente o en gestión', () => {
    expect(esAbierta('pendiente')).toBe(true);
    expect(esAbierta('en_gestion')).toBe(true);
    expect(esAbierta('resuelta')).toBe(false);
  });
});

describe('Pagos a proveedores: fechas y montos', () => {
  it('acepta solo fechas reales AAAA-MM-DD', () => {
    expect(fechaValida('2026-12-10')).toBe('2026-12-10');
    expect(fechaValida('2026-12-10T03:00:00Z')).toBe('2026-12-10');
    expect(fechaValida('2026-02-30')).toBeNull();
    expect(fechaValida('10-12-2026')).toBeNull();
    expect(fechaValida('')).toBeNull();
    expect(fechaValida(null)).toBeNull();
    expect(fechaValida('1899-01-01')).toBeNull();
  });

  it('muestra las fechas como dd-mm-aaaa', () => {
    expect(fechaCorta('2026-12-10')).toBe('10-12-2026');
    expect(fechaCorta('2026-12-10T12:00:00Z')).toBe('10-12-2026');
    expect(fechaCorta(null)).toBe('');
  });

  it('la fecha de hoy es la de Chile, no la del servidor (UTC)', () => {
    // 02:30 UTC del 4 de diciembre todavía es 3 de diciembre en Santiago.
    expect(hoyChile(new Date('2026-12-04T02:30:00Z'))).toBe('2026-12-03');
    expect(hoyChile(new Date('2026-12-04T15:00:00Z'))).toBe('2026-12-04');
  });

  it('limpia el monto: número, dígitos o con separador de miles', () => {
    expect(limpiarMonto(1234567)).toBe(1234567);
    expect(limpiarMonto('1234567')).toBe(1234567);
    expect(limpiarMonto('$1.234.567')).toBe(1234567);
    expect(limpiarMonto(' 1.234.567 ')).toBe(1234567);
    expect(limpiarMonto('1.234.567,4')).toBe(1234567);
    expect(limpiarMonto(1500.6)).toBe(1501);
  });

  it('rechaza montos vacíos, en cero, negativos, con letras o fuera del tope', () => {
    expect(limpiarMonto('')).toBeNull();
    expect(limpiarMonto(null)).toBeNull();
    expect(limpiarMonto(0)).toBeNull();
    expect(limpiarMonto('0')).toBeNull();
    expect(limpiarMonto(-500)).toBeNull();
    expect(limpiarMonto('-500')).toBeNull();
    expect(limpiarMonto('mil pesos')).toBeNull();
    expect(limpiarMonto('12abc')).toBeNull();
    expect(limpiarMonto(NaN)).toBeNull();
    expect(limpiarMonto('99999999999999')).toBeNull();
  });

  it('formatea en pesos chilenos', () => {
    expect(formatearMonto(1234567)).toBe('$1.234.567');
    expect(formatearMonto('950')).toBe('$950');
    expect(formatearMonto(1000)).toBe('$1.000');
    expect(formatearMonto(null)).toBe('$0');
  });
});

describe('Pagos a proveedores: validación de la solicitud', () => {
  const base = { proveedor_id: '7', concepto: 'Factura 4521 por resinas', monto: '1.234.567' };

  it('acepta lo mínimo con un proveedor del catálogo (todo llega como texto)', () => {
    const v = validarNueva(base);
    expect('datos' in v).toBe(true);
    if (!('datos' in v)) return;
    expect(v.datos).toEqual({
      proveedor_id: 7,
      proveedor_nombre: null,
      proveedor_rut: null,
      concepto: 'Factura 4521 por resinas',
      monto: 1234567,
      documento_tipo: null,
      documento_numero: null,
      fecha_vencimiento: null,
      prioridad: 'normal',
      orden_compra_id: null,
    });
  });

  it('acepta un proveedor escrito a mano, con todos los datos', () => {
    const v = validarNueva({
      proveedor_id: '',
      proveedor_nombre: '  Dental   Sur  SpA ',
      proveedor_rut: '76.123.456-7',
      concepto: '  Arriendo de bodega diciembre  ',
      monto: 850000,
      documento_tipo: 'factura',
      documento_numero: ' 998 ',
      fecha_vencimiento: '2026-12-10',
      prioridad: 'urgente',
      orden_compra_id: '15',
    });
    expect('datos' in v).toBe(true);
    if (!('datos' in v)) return;
    expect(v.datos).toEqual({
      proveedor_id: null,
      proveedor_nombre: 'Dental Sur SpA',
      proveedor_rut: '76.123.456-7',
      concepto: 'Arriendo de bodega diciembre',
      monto: 850000,
      documento_tipo: 'factura',
      documento_numero: '998',
      fecha_vencimiento: '2026-12-10',
      prioridad: 'urgente',
      orden_compra_id: 15,
    });
  });

  it('exige proveedor, concepto y monto', () => {
    expect(validarNueva({ ...base, proveedor_id: '' })).toEqual({ error: 'Elige el proveedor o escribe su nombre.' });
    expect(validarNueva({ ...base, proveedor_id: null, proveedor_nombre: 'X' })).toEqual({ error: 'Elige el proveedor o escribe su nombre.' });
    expect(validarNueva({ ...base, concepto: ' a ' })).toEqual({ error: 'Escribe el concepto del pago (qué se paga).' });
    expect(validarNueva({ ...base, monto: '' })).toEqual({ error: 'Indica el monto a pagar, en pesos y mayor que cero.' });
    expect(validarNueva({ ...base, monto: '0' })).toEqual({ error: 'Indica el monto a pagar, en pesos y mayor que cero.' });
    expect(validarNueva(undefined)).toEqual({ error: 'Elige el proveedor o escribe su nombre.' });
  });

  it('limita el largo del concepto', () => {
    const v = validarNueva({ ...base, concepto: 'x'.repeat(501) });
    expect(v).toEqual({ error: 'El concepto no puede pasar de 500 caracteres.' });
  });

  it('revisa el documento y la fecha de vencimiento', () => {
    expect(validarNueva({ ...base, documento_tipo: 'guia' })).toEqual({ error: 'El tipo de documento no es válido.' });
    expect(validarNueva({ ...base, documento_numero: '123' })).toEqual({ error: 'Indica el tipo del documento (factura, boleta, orden de compra u otro).' });
    expect(validarNueva({ ...base, fecha_vencimiento: '10/12/2026' })).toEqual({ error: 'La fecha de vencimiento no es válida.' });
    expect('datos' in validarNueva({ ...base, documento_tipo: 'boleta' })).toBe(true);
  });

  it('una prioridad desconocida queda normal y una OC inválida queda sin enlazar', () => {
    const v = validarNueva({ ...base, prioridad: 'altisima', orden_compra_id: 'abc' });
    expect('datos' in v && v.datos.prioridad).toBe('normal');
    expect('datos' in v && v.datos.orden_compra_id).toBeNull();
  });
});

describe('Pagos a proveedores: resolver', () => {
  const HOY = '2026-12-03';

  it('pagada exige fecha y medio de pago; el comprobante es opcional', () => {
    expect(validarPago({ medio_pago: 'transferencia' }, HOY)).toEqual({ error: 'Indica la fecha en que se hizo el pago.' });
    expect(validarPago({ fecha_pago: '2026-12-03' }, HOY)).toEqual({ error: 'Elige el medio de pago.' });
    expect(validarPago({ fecha_pago: '2026-12-03', medio_pago: 'trueque' }, HOY)).toEqual({ error: 'Elige el medio de pago.' });
    expect(validarPago({ fecha_pago: '2026-12-03', medio_pago: 'transferencia' }, HOY)).toEqual({
      datos: { fecha_pago: '2026-12-03', medio_pago: 'transferencia', comprobante_numero: null, comentario: null },
    });
    expect(validarPago({ fecha_pago: '2026-12-01', medio_pago: 'cheque', comprobante_numero: ' 55123 ', comentario: ' Cheque al día ' }, HOY)).toEqual({
      datos: { fecha_pago: '2026-12-01', medio_pago: 'cheque', comprobante_numero: '55123', comentario: 'Cheque al día' },
    });
  });

  it('la fecha del pago no puede ser futura', () => {
    expect(validarPago({ fecha_pago: '2026-12-04', medio_pago: 'transferencia' }, HOY)).toEqual({
      error: 'La fecha del pago no puede ser futura: registra el pago cuando esté hecho.',
    });
  });

  it('rechazada exige el motivo', () => {
    expect(validarRechazo({})).toEqual({ error: 'Escribe el motivo del rechazo.' });
    expect(validarRechazo({ motivo: ' x ' })).toEqual({ error: 'Escribe el motivo del rechazo.' });
    expect(validarRechazo({ motivo: ' Factura duplicada ' })).toEqual({ motivo: 'Factura duplicada' });
    expect(validarRechazo({ motivo: 'x'.repeat(1501) })).toEqual({ error: 'El motivo no puede pasar de 1500 caracteres.' });
  });

  it('el timeline guarda los datos del pago', () => {
    expect(detallePago({ fecha_pago: '2026-12-03', medio_pago: 'transferencia', comprobante_numero: '55123', comentario: null })).toBe(
      'Pagada el 03-12-2026 por transferencia · comprobante N° 55123.',
    );
    expect(detallePago({ fecha_pago: '2026-12-03', medio_pago: 'cheque', comprobante_numero: null, comentario: 'Retira el lunes' })).toBe(
      'Pagada el 03-12-2026 por cheque.\nRetira el lunes',
    );
  });
});

describe('Pagos a proveedores: comentarios y archivos', () => {
  it('un comentario lleva texto o, al menos, un archivo', () => {
    expect(validarComentario({ detalle: '' }, false)).toEqual({ error: 'Escribe el comentario o adjunta un archivo.' });
    expect(validarComentario({ detalle: ' ok ' }, false)).toEqual({ detalle: 'ok' });
    expect(validarComentario({}, true)).toEqual({ detalle: null });
    expect(validarComentario({ detalle: 'x'.repeat(1501) }, true)).toEqual({ error: 'El comentario no puede pasar de 1500 caracteres.' });
  });

  it('acepta PDF, imagen o Excel de hasta 10 MB', () => {
    expect(validarArchivo({ nombre: 'Factura 4521.PDF', bytes: 120000 })).toEqual({ extension: 'pdf' });
    expect(validarArchivo({ nombre: 'foto.jpeg', bytes: 1 })).toEqual({ extension: 'jpeg' });
    expect(validarArchivo({ nombre: 'detalle.xlsx', bytes: ARCHIVO_MAX_BYTES })).toEqual({ extension: 'xlsx' });
    expect(ARCHIVO_MAX_BYTES).toBe(10 * 1024 * 1024);
  });

  it('rechaza otros formatos, archivos vacíos y los que pasan de 10 MB', () => {
    expect('error' in validarArchivo({ nombre: 'virus.exe', bytes: 100 })).toBe(true);
    expect('error' in validarArchivo({ nombre: 'contrato.docx', bytes: 100 })).toBe(true);
    expect('error' in validarArchivo({ nombre: 'sinextension', bytes: 100 })).toBe(true);
    expect(validarArchivo({ nombre: 'a.pdf', bytes: 0 })).toEqual({ error: 'El archivo está vacío.' });
    expect(validarArchivo({ nombre: 'a.pdf', bytes: ARCHIVO_MAX_BYTES + 1 })).toEqual({ error: 'El archivo supera los 10 MB.' });
  });
});

describe('Pagos a proveedores: a quién se avisa', () => {
  it('solicitud nueva: a todos los gestores salvo quien la crea', () => {
    expect(destinatariosNueva(vendedor.email, GESTORES)).toEqual([RUTH, DAMARIS]);
    expect(destinatariosNueva(' Admin@AmsodentMedical.cl', GESTORES)).toEqual([DAMARIS]);
    expect(destinatariosNueva(null, GESTORES)).toEqual([RUTH, DAMARIS]);
  });

  it('cambio de estado: a quien la solicitó, si no es quien hace la acción', () => {
    expect(destinatariosEstado({ solicitada_por: vendedor.email }, DAMARIS)).toEqual([vendedor.email]);
    expect(destinatariosEstado({ solicitada_por: DAMARIS }, DAMARIS)).toEqual([]);
    expect(destinatariosEstado({ solicitada_por: null }, DAMARIS)).toEqual([]);
  });

  it('comentario de un gestor: a quien la solicitó, con el tipo de estado', () => {
    expect(destinatariosComentario({ solicitada_por: vendedor.email, responsable_email: DAMARIS }, DAMARIS, GESTORES)).toEqual({
      tipo: TIPO_AVISO_ESTADO,
      destinos: [vendedor.email],
    });
  });

  it('comentario del solicitante: a los gestores, o solo al responsable si ya la tomaron', () => {
    expect(destinatariosComentario({ solicitada_por: vendedor.email, responsable_email: null }, vendedor.email, GESTORES)).toEqual({
      tipo: TIPO_AVISO_SOLICITUD,
      destinos: [RUTH, DAMARIS],
    });
    expect(destinatariosComentario({ solicitada_por: vendedor.email, responsable_email: DAMARIS }, vendedor.email, GESTORES)).toEqual({
      tipo: TIPO_AVISO_SOLICITUD,
      destinos: [DAMARIS],
    });
  });

  it('una gestora que comenta su propia solicitud no se avisa a sí misma', () => {
    expect(destinatariosComentario({ solicitada_por: RUTH, responsable_email: null }, RUTH, GESTORES)).toEqual({ tipo: TIPO_AVISO_SOLICITUD, destinos: [DAMARIS] });
    expect(destinatariosComentario({ solicitada_por: RUTH, responsable_email: RUTH }, RUTH, GESTORES)).toEqual({ tipo: TIPO_AVISO_SOLICITUD, destinos: [] });
  });

  it('los tipos de aviso son los que escucha la campana', () => {
    expect(TIPO_AVISO_SOLICITUD).toBe('pago_proveedor_solicitud');
    expect(TIPO_AVISO_ESTADO).toBe('pago_proveedor_estado');
  });
});

describe('Pagos a proveedores: textos de los avisos', () => {
  const pago = { id: 12, proveedor_nombre: 'Dental Sur SpA', monto: 1234567, concepto: 'Factura 4521 por resinas.', fecha_vencimiento: '2026-12-10', prioridad: 'normal' };

  it('solicitud nueva: número, proveedor, monto, vencimiento y concepto', () => {
    expect(mensajeAvisoNueva(pago)).toBe('Solicitud de pago N° 12 a Dental Sur SpA por $1.234.567 (vence el 10-12-2026): Factura 4521 por resinas.');
  });

  it('sin vencimiento no lo menciona y marca las urgentes', () => {
    expect(mensajeAvisoNueva({ ...pago, fecha_vencimiento: null })).toBe('Solicitud de pago N° 12 a Dental Sur SpA por $1.234.567: Factura 4521 por resinas.');
    expect(mensajeAvisoNueva({ ...pago, prioridad: 'urgente' })).toBe(
      'Solicitud de pago URGENTE N° 12 a Dental Sur SpA por $1.234.567 (vence el 10-12-2026): Factura 4521 por resinas.',
    );
  });

  it('nunca pasa de 300 caracteres', () => {
    const largo = mensajeAvisoNueva({ ...pago, concepto: 'x'.repeat(480) });
    expect(largo.length).toBe(300);
    expect(largo.endsWith('…')).toBe(true);
    expect(mensajeAvisoComentario(pago, { actorNombre: 'Damaris Alarcón', detalle: 'y'.repeat(900), paraSolicitante: true }).length).toBeLessThanOrEqual(300);
  });

  it('cambios de estado, para quien la solicitó', () => {
    expect(mensajeAvisoEstado(pago, { evento: 'tomada', actorNombre: 'Damaris Alarcón' })).toBe(
      'Damaris Alarcón tomó tu solicitud de pago N° 12 a Dental Sur SpA por $1.234.567: quedó en gestión.',
    );
    expect(mensajeAvisoEstado(pago, { evento: 'pagada', detalle: '03-12-2026 · transferencia · comprobante N° 55123' })).toBe(
      'Tu solicitud de pago N° 12 a Dental Sur SpA por $1.234.567 fue pagada (03-12-2026 · transferencia · comprobante N° 55123).',
    );
    expect(mensajeAvisoEstado(pago, { evento: 'rechazada', detalle: 'Factura duplicada.' })).toBe(
      'Tu solicitud de pago N° 12 a Dental Sur SpA por $1.234.567 fue rechazada: Factura duplicada.',
    );
    expect(mensajeAvisoEstado(pago, { evento: 'reabierta' })).toBe('Tu solicitud de pago N° 12 a Dental Sur SpA por $1.234.567 se reabrió: volvió a «En gestión».');
  });

  it('comentarios, según quién los lee', () => {
    expect(mensajeAvisoComentario(pago, { actorNombre: 'Damaris Alarcón', detalle: 'Falta la factura.', paraSolicitante: true })).toBe(
      'Damaris Alarcón comentó tu solicitud de pago N° 12 a Dental Sur SpA ($1.234.567): Falta la factura.',
    );
    expect(mensajeAvisoComentario(pago, { actorNombre: 'Francisco', detalle: '', paraSolicitante: false, conArchivo: true })).toBe(
      'Francisco comentó la solicitud de pago N° 12 a Dental Sur SpA ($1.234.567): adjuntó un archivo.',
    );
  });
});

describe('Pagos a proveedores: utilidades', () => {
  it('reconoce un correo válido y lo deja en minúsculas', () => {
    expect(correoValido(' Admin@AmsodentMedical.cl ')).toBe('admin@amsodentmedical.cl');
    expect(correoValido('sin arroba')).toBeNull();
    expect(correoValido(null)).toBeNull();
  });

  it('detecta que falta la migración', () => {
    expect(sinTabla({ code: 'PGRST205', message: "Could not find the table 'public.pagos_proveedores' in the schema cache" })).toBe(true);
    expect(sinTabla({ code: '42P01', message: 'relation "pagos_proveedores" does not exist' })).toBe(true);
    expect(sinTabla({ code: '23514', message: 'violates check constraint' })).toBe(false);
  });

  describe('eliminar una actividad del timeline (2026-12-10)', () => {
    const gestores = ['ruth@amsodentmedical.cl'];
    const gestor = { email: 'ruth@amsodentmedical.cl', esAdmin: false } as any;
    const admin = { email: 'jefe@amsodentmedical.cl', esAdmin: true } as any;
    const vendedor = { email: 'ana@amsodentmedical.cl', esAdmin: false } as any;

    it('quien gestiona los pagos (y administración) elimina cualquiera', () => {
      expect(puedeEliminarActividad({ tipo: 'pago', usuario_email: 'otra@x.cl' }, gestor, gestores)).toBe(true);
      expect(puedeEliminarActividad({ tipo: 'creada', usuario_email: 'otra@x.cl' }, admin, gestores)).toBe(true);
    });

    it('el resto solo sus propios comentarios', () => {
      expect(puedeEliminarActividad({ tipo: 'comentario', usuario_email: 'Ana@AmsodentMedical.cl' }, vendedor, gestores)).toBe(true);
      expect(puedeEliminarActividad({ tipo: 'comentario', usuario_email: 'otra@x.cl' }, vendedor, gestores)).toBe(false);
      expect(puedeEliminarActividad({ tipo: 'creada', usuario_email: 'ana@amsodentmedical.cl' }, vendedor, gestores)).toBe(false);
    });
  });

  describe('eliminar la solicitud completa (2026-12-10)', () => {
    const gestores = ['ruth@amsodentmedical.cl'];
    const gestor = { email: 'ruth@amsodentmedical.cl', esAdmin: false } as any;
    const admin = { email: 'jefe@amsodentmedical.cl', esAdmin: true } as any;
    const ana = { email: 'ana@amsodentmedical.cl', esAdmin: false } as any;

    it('quien gestiona los pagos (y administración) elimina cualquiera, en cualquier estado', () => {
      expect(puedeEliminarPago({ estado: 'resuelta', solicitada_por: 'otra@x.cl' }, gestor, gestores)).toBe(true);
      expect(puedeEliminarPago({ estado: 'en_gestion', solicitada_por: 'otra@x.cl' }, admin, gestores)).toBe(true);
    });

    it('quien la pidió, solo la suya y mientras siga pendiente', () => {
      expect(puedeEliminarPago({ estado: 'pendiente', solicitada_por: 'Ana@AmsodentMedical.cl' }, ana, gestores)).toBe(true);
      expect(puedeEliminarPago({ estado: 'en_gestion', solicitada_por: 'ana@amsodentmedical.cl' }, ana, gestores)).toBe(false);
      expect(puedeEliminarPago({ estado: 'pendiente', solicitada_por: 'otra@x.cl' }, ana, gestores)).toBe(false);
    });
  });

  describe('archivos de una actividad (2026-12-22)', () => {
    it('el principal primero y después los extra, con su nombre', () => {
      expect(
        archivosDeActividad({ archivo_path: '2026-12/a.pdf', archivo_nombre: 'Factura 998.pdf', archivos_extra: [{ path: '2026-12/b.xlsx', nombre: 'Detalle.xlsx' }, { path: '2026-12/c.png', nombre: '' }] }),
      ).toEqual([
        { archivo_path: '2026-12/a.pdf', archivo_nombre: 'Factura 998.pdf' },
        { archivo_path: '2026-12/b.xlsx', archivo_nombre: 'Detalle.xlsx' },
        { archivo_path: '2026-12/c.png', archivo_nombre: 'archivo' },
      ]);
    });

    it('sin la migración (no viene la columna) o sin archivos, no falla', () => {
      expect(archivosDeActividad({ archivo_path: 'x.pdf', archivo_nombre: 'x.pdf' })).toHaveLength(1);
      expect(archivosDeActividad({ archivo_path: null, archivos_extra: null })).toEqual([]);
      expect(archivosDeActividad(null)).toEqual([]);
    });
  });
});
