import {
  ACCIONES,
  ADJUNTOS_MAX,
  ADJUNTO_MAX_BYTES,
  adjuntoVisibleCliente,
  cuerpoMultipart,
  nombreAdjunto,
  validarAdjunto,
  validarAdjuntos,
  CATEGORIAS,
  ESTADOS,
  categoriasPortal,
  LIMITE_PORTAL_24H,
  correoValido,
  destinoAvance,
  documentoCalzaConAccion,
  faltanMejoras,
  mensajeAvisoAsignada,
  mensajeAvisoAvance,
  esAbierta,
  esAccion,
  esCategoria,
  esCierre,
  esEstado,
  formatearRut,
  gestionesParaCliente,
  limpiarProductos,
  mensajeAvisoCliente,
  mensajeAvisoNueva,
  normalizarRut,
  puedeTransicionar,
  puedeVer,
  sinTabla,
  solicitudParaCliente,
  superaLimite,
  tipoAfectadoDe,
  validarNueva,
  veTodas,
  vendedorAlCrear,
  vendedorPropuesto,
  visibleCliente,
  visibleClientePorDefecto,
  accionPendiente,
} from './postventa.reglas';

describe('Postventa: catálogos', () => {
  it('trae las categorías del pedido, en su orden (con «Cambio de producto», 2026-12-03)', () => {
    expect(CATEGORIAS.map((c) => c.nombre)).toEqual([
      'Productos en mal estado',
      'Fecha de vencimiento',
      'Producto no corresponde',
      'Faltan cantidades',
      'Sobran cantidades',
      'Cambio a petición del cliente',
      'Cambio de producto',
      'Gestión de apelación de multa',
      'Cierre forzado',
      'Quiebre de stock',
      'Otros',
    ]);
    expect(esCategoria('cambio_producto')).toBe(true);
    // (2026-12-08) «Cierre forzado» es interna: el portal no la ofrece.
    expect(esCategoria('cierre_forzado')).toBe(true);
    expect(categoriasPortal().some((c) => c.clave === 'cierre_forzado')).toBe(false);
    // (2026-12-18) «Quiebre de stock» también: la abre el equipo, no el cliente.
    expect(esCategoria('quiebre_stock')).toBe(true);
    expect(categoriasPortal().some((c) => c.clave === 'quiebre_stock')).toBe(false);
    expect(categoriasPortal().length).toBe(CATEGORIAS.length - 2);
    // «Otros» queda siempre al final.
    expect(CATEGORIAS[CATEGORIAS.length - 1].clave).toBe('otros');
  });

  it('valida categoría, estado y acción por su clave', () => {
    expect(esCategoria('faltan_cantidades')).toBe(true);
    expect(esCategoria('Faltan cantidades')).toBe(false);
    expect(esCategoria(undefined)).toBe(false);
    expect(ESTADOS.map((e) => e.clave)).toEqual(['ingresada', 'en_gestion', 'resuelta', 'rechazada']);
    expect(esEstado('en_gestion')).toBe(true);
    expect(esEstado('cerrada')).toBe(false);
    expect(ACCIONES.map((a) => a.clave)).toEqual(['nota_credito', 'factura', 'guia_despacho']);
    expect(esAccion('nota_credito')).toBe(true);
    expect(esAccion('comentario')).toBe(false);
  });
});

describe('Postventa: RUT y correo', () => {
  it('normaliza el RUT a dígitos y k minúscula', () => {
    expect(normalizarRut('76.123.456-K')).toBe('76123456k');
    expect(normalizarRut(' 12345678-5 ')).toBe('123456785');
    expect(normalizarRut(null)).toBe('');
  });

  it('formatea el RUT para mostrar', () => {
    expect(formatearRut('76123456k')).toBe('76.123.456-K');
    expect(formatearRut('9.876.543-2')).toBe('9.876.543-2');
    expect(formatearRut('')).toBe('');
  });

  it('acepta solo correos con forma de correo, en minúsculas', () => {
    expect(correoValido(' Ventas@AmsodentMedical.cl ')).toBe('ventas@amsodentmedical.cl');
    expect(correoValido('sin-arroba')).toBeNull();
    expect(correoValido('a@b.cl,otro')).toBeNull();
    expect(correoValido('a"b@c.cl')).toBeNull();
    expect(correoValido(null)).toBeNull();
  });
});

describe('Postventa: transiciones de estado', () => {
  it('ingresada se toma o se cierra', () => {
    expect(puedeTransicionar('ingresada', 'en_gestion')).toBe(true);
    expect(puedeTransicionar('ingresada', 'resuelta')).toBe(true);
    expect(puedeTransicionar('ingresada', 'rechazada')).toBe(true);
  });

  it('en gestión solo se cierra', () => {
    expect(puedeTransicionar('en_gestion', 'resuelta')).toBe(true);
    expect(puedeTransicionar('en_gestion', 'rechazada')).toBe(true);
    expect(puedeTransicionar('en_gestion', 'ingresada')).toBe(false);
  });

  it('una cerrada solo se reabre a en gestión', () => {
    expect(puedeTransicionar('resuelta', 'en_gestion')).toBe(true);
    expect(puedeTransicionar('rechazada', 'en_gestion')).toBe(true);
    expect(puedeTransicionar('resuelta', 'rechazada')).toBe(false);
    expect(puedeTransicionar('rechazada', 'ingresada')).toBe(false);
  });

  it('no hay transición al mismo estado ni con estados desconocidos', () => {
    expect(puedeTransicionar('en_gestion', 'en_gestion')).toBe(false);
    expect(puedeTransicionar('ingresada', 'archivada')).toBe(false);
    expect(puedeTransicionar(undefined, 'resuelta')).toBe(false);
  });

  it('distingue abiertas de cerradas', () => {
    expect(esAbierta('ingresada')).toBe(true);
    expect(esAbierta('en_gestion')).toBe(true);
    expect(esAbierta('resuelta')).toBe(false);
    expect(esCierre('rechazada')).toBe(true);
    expect(esCierre('en_gestion')).toBe(false);
  });
});

describe('Postventa: quién ve qué', () => {
  const admin = { email: 'admin@a.cl', esAdmin: true, permisos: [] };
  const jefe = { email: 'jefe@a.cl', esAdmin: false, permisos: ['postventa', 'cotizaciones_todas'] };
  const ana = { email: 'ana@a.cl', esAdmin: false, permisos: ['postventa'] };
  const sol = { vendedor_email: 'ana@a.cl', creada_por: 'luis@a.cl', origen: 'plataforma' };

  it('admin y «ver todas las cotizaciones» ven todas', () => {
    expect(veTodas(admin)).toBe(true);
    expect(veTodas(jefe)).toBe(true);
    expect(veTodas(ana)).toBe(false);
    expect(puedeVer({ vendedor_email: 'otro@a.cl', creada_por: 'otro@a.cl' }, admin)).toBe(true);
    expect(puedeVer({ vendedor_email: 'otro@a.cl', creada_por: 'otro@a.cl' }, jefe)).toBe(true);
  });

  it('un vendedor ve las que tiene a cargo y las que registró', () => {
    expect(puedeVer(sol, ana)).toBe(true);
    expect(puedeVer(sol, { email: 'LUIS@a.cl', esAdmin: false, permisos: ['postventa'] })).toBe(true);
    expect(puedeVer(sol, { email: 'pedro@a.cl', esAdmin: false, permisos: ['postventa'] })).toBe(false);
  });

  it('una solicitud sin responsable no la ve un vendedor cualquiera', () => {
    expect(puedeVer({ vendedor_email: null, creada_por: null }, ana)).toBe(false);
    expect(puedeVer({ vendedor_email: null, creada_por: null }, { email: '', esAdmin: false, permisos: [] })).toBe(false);
  });

  it('el «creada_por» de una solicitud del portal es del cliente: no da acceso', () => {
    const delPortal = { vendedor_email: 'luis@a.cl', creada_por: 'ana@a.cl', origen: 'portal' };
    expect(puedeVer(delPortal, ana)).toBe(false);
    expect(puedeVer(delPortal, { email: 'luis@a.cl', esAdmin: false, permisos: [] })).toBe(true);
  });
});

describe('Postventa: vendedor responsable', () => {
  it('propone el vendedor de la cotización, luego quien la creó, luego el de la cartera', () => {
    expect(vendedorPropuesto({ vendedorCotizacion: 'V@a.cl', creadorCotizacion: 'c@a.cl', vendedorCartera: 'k@a.cl' })).toBe('v@a.cl');
    expect(vendedorPropuesto({ vendedorCotizacion: '', creadorCotizacion: 'c@a.cl', vendedorCartera: 'k@a.cl' })).toBe('c@a.cl');
    expect(vendedorPropuesto({ vendedorCartera: 'k@a.cl' })).toBe('k@a.cl');
    expect(vendedorPropuesto({ vendedorCotizacion: 'sin correo' })).toBeNull();
  });

  it('en la plataforma quien registra puede elegir otro responsable (no solo un administrador)', () => {
    expect(vendedorAlCrear({ propuesto: 'v@a.cl', pedido: 'otro@a.cl', creador: 'adm@a.cl', origen: 'plataforma' })).toBe('otro@a.cl');
    expect(vendedorAlCrear({ propuesto: 'v@a.cl', pedido: 'Otro@A.cl', creador: 'ana@a.cl', origen: 'plataforma' })).toBe('otro@a.cl');
    expect(vendedorAlCrear({ propuesto: 'v@a.cl', pedido: 'no es correo', creador: 'adm@a.cl', origen: 'plataforma' })).toBe('v@a.cl');
    expect(vendedorAlCrear({ propuesto: 'v@a.cl', creador: 'ana@a.cl', origen: 'plataforma' })).toBe('v@a.cl');
  });

  it('el cliente del portal no elige responsable', () => {
    expect(vendedorAlCrear({ propuesto: 'v@a.cl', pedido: 'otro@a.cl', creador: 'cliente@clinica.cl', origen: 'portal' })).toBe('v@a.cl');
  });

  it('sin propuesta: en la plataforma queda quien la registra; en el portal, sin asignar', () => {
    expect(vendedorAlCrear({ propuesto: null, creador: 'Ana@a.cl', origen: 'plataforma' })).toBe('ana@a.cl');
    expect(vendedorAlCrear({ propuesto: null, creador: 'cliente@clinica.cl', origen: 'portal' })).toBeNull();
  });
});

describe('Postventa: productos afectados', () => {
  it('descarta filas vacías y normaliza la cantidad', () => {
    expect(
      limpiarProductos([
        { sku: ' AB-1 ', nombre: '  Resina   A2 ', cantidad: '3' },
        { sku: '', nombre: '', cantidad: 5 },
        { nombre: 'Guantes', cantidad: '2,5' },
        { sku: 'X9', cantidad: 0 },
        null,
        'texto',
      ]),
    ).toEqual([
      { sku: 'AB-1', nombre: 'Resina A2', cantidad: 3 },
      { sku: null, nombre: 'Guantes', cantidad: 2.5 },
      { sku: 'X9', nombre: 'X9', cantidad: null },
    ]);
  });

  it('acepta «producto» como nombre y tolera lo que no es una lista', () => {
    expect(limpiarProductos([{ producto: 'Fresa', cantidad: 1 }])).toEqual([{ sku: null, nombre: 'Fresa', cantidad: 1 }]);
    expect(limpiarProductos(undefined)).toEqual([]);
    expect(limpiarProductos({ sku: 'A' })).toEqual([]);
  });

  it('corta en 50 productos', () => {
    const muchos = Array.from({ length: 80 }, (_, i) => ({ sku: `S${i}`, nombre: `P${i}`, cantidad: 1 }));
    expect(limpiarProductos(muchos)).toHaveLength(50);
  });
});

describe('Postventa: validación de una solicitud nueva', () => {
  const base = { categoria: 'producto_mal_estado', descripcion: 'Llegó la caja rota' };

  it('exige categoría válida y descripción', () => {
    expect(validarNueva({ ...base, categoria: 'inventada' })).toEqual({ error: 'Elige la categoría de la solicitud.' });
    expect(validarNueva({ ...base, descripcion: '  ok ' })).toHaveProperty('error');
    expect(validarNueva({ ...base, descripcion: 'x'.repeat(2001) })).toHaveProperty('error');
    expect(validarNueva(null)).toHaveProperty('error');
  });

  it('deja los datos limpios', () => {
    const r: any = validarNueva({ ...base, descripcion: '  Llegó la caja rota  ', licitacion_id: '12', documento_id: 7, productos: [{ sku: 'A', cantidad: 2 }], pedido_id: 'x' });
    expect(r.datos).toEqual({
      categoria: 'producto_mal_estado',
      descripcion: 'Llegó la caja rota',
      productos: [{ sku: 'A', nombre: 'A', cantidad: 2 }],
      licitacion_id: 12,
      documento_id: 7,
      documento_tipo: null,
      documento_numero: null,
      pedido_id: null,
    });
  });

  it('un número de documento escrito a mano necesita su tipo', () => {
    expect(validarNueva({ ...base, documento_numero: '1234' })).toEqual({ error: 'Indica si el documento afectado es una factura, una guía o una orden de compra.' });
    // (2026-12-03) La orden de compra también puede ser el documento afectado.
    expect(validarNueva({ ...base, documento_tipo: 'orden_compra', documento_numero: 'OC-77' })).toMatchObject({ datos: { documento_tipo: 'orden_compra', documento_numero: 'OC-77' } });
    const r: any = validarNueva({ ...base, documento_numero: ' 1234 ', documento_tipo: 'guia_despacho' });
    expect(r.datos.documento_tipo).toBe('guia_despacho');
    expect(r.datos.documento_numero).toBe('1234');
  });

  it('sin documento no guarda un tipo suelto', () => {
    const r: any = validarNueva({ ...base, documento_tipo: 'factura' });
    expect(r.datos.documento_tipo).toBeNull();
  });
});

describe('Postventa: documentos y acciones', () => {
  it('traduce el tipo guardado al tipo del documento afectado', () => {
    expect(tipoAfectadoDe('factura')).toBe('factura');
    expect(tipoAfectadoDe('factura_boleta')).toBe('factura');
    expect(tipoAfectadoDe('guia_despacho')).toBe('guia_despacho');
    expect(tipoAfectadoDe('nota_credito')).toBeNull();
    expect(tipoAfectadoDe('orden_compra')).toBe('orden_compra');
    expect(tipoAfectadoDe('comprobante_pago')).toBeNull();
  });

  it('cada acción acepta solo su tipo de documento', () => {
    expect(documentoCalzaConAccion('nota_credito', 'nota_credito')).toBe(true);
    expect(documentoCalzaConAccion('nota_credito', 'factura')).toBe(false);
    expect(documentoCalzaConAccion('factura', 'factura')).toBe(true);
    expect(documentoCalzaConAccion('factura', 'factura_boleta')).toBe(true);
    expect(documentoCalzaConAccion('factura', 'guia_despacho')).toBe(false);
    expect(documentoCalzaConAccion('guia_despacho', 'guia_despacho')).toBe(true);
    expect(documentoCalzaConAccion('comentario', 'factura')).toBe(false);
  });
});

describe('Postventa: lo que ve el cliente', () => {
  it('los comentarios son internos salvo que se marquen; el resto se muestra', () => {
    expect(visibleClientePorDefecto('comentario')).toBe(false);
    expect(visibleClientePorDefecto('cambio_estado')).toBe(true);
    expect(visibleClientePorDefecto('nota_credito')).toBe(true);
    expect(visibleCliente('comentario')).toBe(false);
    expect(visibleCliente('comentario', true)).toBe(true);
    expect(visibleCliente('comentario', 'true')).toBe(false);
    expect(visibleCliente('guia_despacho', false)).toBe(true);
  });

  const gestiones = [
    { id: 1, tipo: 'comentario', detalle: 'Nota interna: cliente difícil', visible_cliente: false, usuario_email: 'ana@a.cl', created_at: '2026-11-26T10:00:00Z' },
    { id: 2, tipo: 'cambio_estado', detalle: 'La solicitud pasó a «En gestión».', estado_nuevo: 'en_gestion', visible_cliente: true, usuario_email: 'ana@a.cl', created_at: '2026-11-26T10:05:00Z' },
    { id: 3, tipo: 'comentario', detalle: 'Mañana retiramos la caja.', visible_cliente: true, usuario_email: 'ana@a.cl', created_at: '2026-11-26T11:00:00Z' },
    { id: 4, tipo: 'nota_credito', detalle: null, documento_numero: '182', visible_cliente: true, usuario_email: 'ana@a.cl', created_at: '2026-11-26T12:00:00Z' },
    { id: 5, tipo: 'factura', detalle: 'pendiente', visible_cliente: 'true', usuario_email: 'ana@a.cl' },
  ];

  it('entrega solo las gestiones visibles y sin quién las hizo', () => {
    const vistas = gestionesParaCliente(gestiones);
    expect(vistas.map((g) => g.id)).toEqual([2, 3, 4]);
    expect(vistas[1]).toEqual({ id: 3, tipo: 'comentario', titulo: 'Mensaje de Amsodent', detalle: 'Mañana retiramos la caja.', documento_numero: null, fecha: '2026-11-26T11:00:00Z' });
    expect(vistas[2].titulo).toBe('Emisión de nota de crédito');
    expect(JSON.stringify(vistas)).not.toContain('ana@a.cl');
    expect(JSON.stringify(vistas)).not.toContain('cliente difícil');
    expect(gestionesParaCliente(null as any)).toEqual([]);
  });

  it('la solicitud del cliente no trae responsable ni datos internos', () => {
    const sol = {
      id: 9, created_at: '2026-11-26T09:00:00Z', categoria: 'faltan_cantidades', descripcion: 'Faltan 2 cajas', estado: 'en_gestion',
      vendedor_email: 'ana@a.cl', creada_por: 'cliente@clinica.cl', creada_por_nombre: 'Marta', cliente_rut: '76123456k', tomada_por: 'ana@a.cl',
      resolucion: 'borrador interno', cerrada_at: null, productos: [{ sku: 'A', nombre: 'Guantes', cantidad: 2 }], documento_tipo: 'factura', documento_numero: '500',
    };
    const vista: any = solicitudParaCliente(sol, gestiones);
    expect(vista.categoria_nombre).toBe('Faltan cantidades');
    expect(vista.estado_nombre).toBe('En gestión');
    expect(vista.gestiones).toHaveLength(3);
    expect(vista).not.toHaveProperty('vendedor_email');
    expect(vista).not.toHaveProperty('tomada_por');
    expect(vista).not.toHaveProperty('creada_por');
    // La resolución solo se muestra cuando la solicitud está cerrada.
    expect(vista.resolucion).toBeNull();
    expect((solicitudParaCliente({ ...sol, estado: 'rechazada', resolucion: 'Fuera de plazo' }, []) as any).resolucion).toBe('Fuera de plazo');
  });
});

describe('Postventa: tope del portal y avisos', () => {
  it('corta al llegar al tope de 24 horas', () => {
    expect(superaLimite(LIMITE_PORTAL_24H - 1)).toBe(false);
    expect(superaLimite(LIMITE_PORTAL_24H)).toBe(true);
    expect(superaLimite(3, 3)).toBe(true);
  });

  it('arma el aviso al vendedor', () => {
    expect(mensajeAvisoNueva({ id: 5, categoria: 'otros', cliente_nombre: 'Clínica Sur', origen: 'plataforma' })).toBe('Solicitud de postventa N° 5 de Clínica Sur: Otros.');
    expect(mensajeAvisoNueva({ id: 6, categoria: 'apelacion_multa', cliente_rut: '76123456k', origen: 'portal' })).toBe(
      'Solicitud de postventa N° 6 de 76.123.456-K: Gestión de apelación de multa (enviada desde el portal del cliente).',
    );
  });

  it('arma el aviso al cliente según lo que pasó', () => {
    expect(mensajeAvisoCliente({ id: 5, tipo: 'cambio_estado', estado: 'en_gestion' })).toContain('en gestión');
    expect(mensajeAvisoCliente({ id: 5, tipo: 'cambio_estado', estado: 'resuelta' })).toContain('resuelta');
    expect(mensajeAvisoCliente({ id: 5, tipo: 'cambio_estado', estado: 'rechazada' })).toContain('rechazada');
    expect(mensajeAvisoCliente({ id: 5, tipo: 'comentario' })).toBe('Amsodent respondió tu solicitud de postventa N° 5.');
    expect(mensajeAvisoCliente({ id: 5, tipo: 'nota_credito', documento_numero: '182' })).toBe('Emitimos una nota de crédito N° 182 por tu solicitud de postventa N° 5.');
    expect(mensajeAvisoCliente({ id: 5, tipo: 'guia_despacho' })).toBe('Emitimos una guía de despacho por tu solicitud de postventa N° 5.');
  });

  it('arma el aviso emergente al nuevo responsable', () => {
    expect(mensajeAvisoAsignada({ id: 9, categoria: 'cambio_producto', cliente_nombre: 'Clínica Sur' }, 'Ruth Fernandez')).toBe(
      'Ruth Fernandez te dejó como responsable de la solicitud de postventa N° 9 de Clínica Sur: Cambio de producto.',
    );
    expect(mensajeAvisoAsignada({ id: 9, categoria: 'otros', cliente_rut: '76123456k' })).toBe('Te dejaron como responsable de la solicitud de postventa N° 9 de 76.123.456-K: Otros.');
  });

  it('arma el aviso a quien levantó el ticket según lo que pasó', () => {
    const base = { id: 12, cliente_nombre: 'Clínica Sur', por: 'Damaris' };
    expect(mensajeAvisoAvance({ ...base, evento: 'tomada' })).toBe('Tu solicitud de postventa N° 12 (Clínica Sur) está en gestión: la tomó Damaris.');
    expect(mensajeAvisoAvance({ ...base, evento: 'accion', accion: 'nota_credito', documento_numero: '182' })).toBe('Tu solicitud de postventa N° 12 (Clínica Sur): se registró nota de crédito N° 182 por Damaris.');
    expect(mensajeAvisoAvance({ ...base, evento: 'comentario' })).toBe('Tu solicitud de postventa N° 12 (Clínica Sur) tiene un comentario nuevo de Damaris.');
    expect(mensajeAvisoAvance({ ...base, evento: 'resuelta' })).toContain('fue resuelta por Damaris');
    expect(mensajeAvisoAvance({ ...base, evento: 'rechazada' })).toContain('fue rechazada por Damaris: revisa el motivo');
    expect(mensajeAvisoAvance({ ...base, evento: 'reabierta' })).toContain('se reabrió por Damaris');
    expect(mensajeAvisoAvance({ id: 12, evento: 'responsable', responsable: 'Francisco Núñez' })).toBe('Tu solicitud de postventa N° 12 tiene responsable: Francisco Núñez.');
    expect(mensajeAvisoAvance({ id: 12, evento: 'tomada' })).toBe('Tu solicitud de postventa N° 12 está en gestión.');
  });

  it('avisa el avance solo a quien levantó el ticket en la plataforma, y no a sí mismo', () => {
    expect(destinoAvance({ origen: 'plataforma', creada_por: 'Ana@Amsodent.cl' }, 'otro@amsodent.cl')).toBe('ana@amsodent.cl');
    expect(destinoAvance({ origen: 'plataforma', creada_por: 'ana@amsodent.cl' }, 'ANA@amsodent.cl ')).toBeNull();
    // El «creada_por» del portal es el correo del cliente: su aviso va por el portal.
    expect(destinoAvance({ origen: 'portal', creada_por: 'cliente@clinica.cl' }, 'otro@amsodent.cl')).toBeNull();
    expect(destinoAvance({ origen: 'plataforma', creada_por: null }, 'otro@amsodent.cl')).toBeNull();
  });

  it('reconoce el rechazo de la base por falta de la migración de mejoras', () => {
    expect(faltanMejoras({ code: '23514', message: 'new row for relation "postventa_solicitudes" violates check constraint "postventa_solicitudes_categoria_check"' })).toBe(true);
    expect(faltanMejoras({ code: '23514', message: 'violates check constraint "postventa_solicitudes_documento_tipo_check"' })).toBe(true);
    expect(faltanMejoras({ code: '23514', message: 'violates check constraint "postventa_solicitudes_estado_check"' })).toBe(false);
    expect(faltanMejoras({ code: 'PGRST205', message: 'Could not find the table' })).toBe(false);
  });

  it('reconoce el error de tabla sin migrar', () => {
    expect(sinTabla({ code: 'PGRST205', message: "Could not find the table 'public.postventa_solicitudes' in the schema cache" })).toBe(true);
    expect(sinTabla({ code: '42P01', message: 'relation "public.postventa_gestiones" does not exist' })).toBe(true);
    expect(sinTabla({ code: '23514', message: 'new row violates check constraint' })).toBe(false);
    expect(sinTabla(null)).toBe(false);
  });
});

describe('(2026-12-10) acción pendiente para el creador y el responsable', () => {
  const base = { estado: 'en_gestion', vendedor_email: 'resp@a.cl', creada_por: 'crea@a.cl', origen: 'plataforma' };
  it('el responsable debe tomar la ingresada', () => {
    expect(accionPendiente({ ...base, estado: 'ingresada' }, null, 'RESP@a.cl')).toEqual({ tipo: 'tomar', texto: 'Por tomar' });
  });
  it('a cada uno le toca responder el comentario del otro, no el propio', () => {
    expect(accionPendiente(base, { tipo: 'comentario', usuario_email: 'crea@a.cl' }, 'resp@a.cl')?.tipo).toBe('responder');
    expect(accionPendiente(base, { tipo: 'comentario', usuario_email: 'resp@a.cl' }, 'crea@a.cl')?.tipo).toBe('responder');
    expect(accionPendiente(base, { tipo: 'comentario', usuario_email: 'resp@a.cl' }, 'resp@a.cl')).toBeNull();
  });
  it('una acción o cambio de estado no pide respuesta; las cerradas y terceros tampoco', () => {
    expect(accionPendiente(base, { tipo: 'nota_credito', usuario_email: 'crea@a.cl' }, 'resp@a.cl')).toBeNull();
    expect(accionPendiente({ ...base, estado: 'resuelta' }, { tipo: 'comentario', usuario_email: 'crea@a.cl' }, 'resp@a.cl')).toBeNull();
    expect(accionPendiente(base, { tipo: 'comentario', usuario_email: 'crea@a.cl' }, 'otro@a.cl')).toBeNull();
  });
  it('del portal: el cliente no es «creador», pero su comentario sí le pide respuesta al responsable', () => {
    const portal = { ...base, origen: 'portal', creada_por: 'cliente@x.cl' };
    expect(accionPendiente(portal, { tipo: 'comentario', usuario_email: 'cliente@x.cl' }, 'resp@a.cl')?.tipo).toBe('responder');
    expect(accionPendiente(portal, { tipo: 'comentario', usuario_email: 'resp@a.cl' }, 'cliente@x.cl')).toBeNull();
  });
});

describe('adjuntos de postventa (2026-12-10)', () => {
  it('acepta imágenes, PDF, Excel, Word y video; rechaza otros', () => {
    expect(validarAdjunto({ nombre: 'foto.JPG', bytes: 1000 })).toEqual({ extension: 'jpg' });
    expect(validarAdjunto({ nombre: 'guia.pdf', bytes: 1000 })).toEqual({ extension: 'pdf' });
    expect(validarAdjunto({ nombre: 'video.mp4', bytes: 1000 })).toEqual({ extension: 'mp4' });
    expect('error' in validarAdjunto({ nombre: 'virus.exe', bytes: 1000 })).toBe(true);
    expect('error' in validarAdjunto({ nombre: 'sin-extension', bytes: 1000 })).toBe(true);
  });

  it('rechaza archivos vacíos o de más de 10 MB, y más de 5 a la vez', () => {
    expect('error' in validarAdjunto({ nombre: 'a.pdf', bytes: 0 })).toBe(true);
    expect('error' in validarAdjunto({ nombre: 'a.pdf', bytes: ADJUNTO_MAX_BYTES + 1 })).toBe(true);
    const muchos = Array.from({ length: ADJUNTOS_MAX + 1 }, (_, i) => ({ nombre: `f${i}.png`, bytes: 10 }));
    expect('error' in validarAdjuntos(muchos)).toBe(true);
    expect(validarAdjuntos(muchos.slice(0, ADJUNTOS_MAX))).toEqual({ extensiones: Array(ADJUNTOS_MAX).fill('png') });
    expect(validarAdjuntos([])).toEqual({ extensiones: [] });
  });

  it('el cliente ve sus archivos y los de mensajes visibles, nunca los internos', () => {
    const visibles = new Set([10]);
    expect(adjuntoVisibleCliente({ origen: 'portal', gestion_id: null }, visibles)).toBe(true);
    expect(adjuntoVisibleCliente({ origen: 'plataforma', gestion_id: null }, visibles)).toBe(false);
    expect(adjuntoVisibleCliente({ origen: 'plataforma', gestion_id: 10 }, visibles)).toBe(true);
    expect(adjuntoVisibleCliente({ origen: 'plataforma', gestion_id: 11 }, visibles)).toBe(false);
  });

  it('lee los datos del multipart o el JSON de siempre', () => {
    expect(cuerpoMultipart({ datos: '{"categoria":"otros","productos":[{"sku":"A"}]}' })).toEqual({ categoria: 'otros', productos: [{ sku: 'A' }] });
    expect(cuerpoMultipart({ datos: 'no es json' })).toEqual({});
    expect(cuerpoMultipart({ detalle: 'hola' })).toEqual({ detalle: 'hola' });
    expect(cuerpoMultipart(undefined)).toEqual({});
  });

  it('limpia el nombre del archivo y corrige el latin1 de multer', () => {
    expect(nombreAdjunto(Buffer.from('cañería.pdf', 'utf8').toString('latin1'))).toBe('cañería.pdf');
    expect(nombreAdjunto('a/b:c.pdf')).toBe('a-b-c.pdf');
    expect(nombreAdjunto('')).toBe('archivo');
  });
});
