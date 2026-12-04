import { fechaRecordatorio, limpiarNota, ordenValido, rutaInterna, sinMejoras, MAX_CONTENIDO_NOTA } from './notas.reglas';

describe('notas adhesivas: reglas', () => {
  it('una nota nueva sin datos queda con los predeterminados', () => {
    expect(limpiarNota({}, false)).toEqual({
      contenido: '',
      color: 'amarillo',
      papel: 'liso',
      letra: 'normal',
      sujecion: 'cinta',
      destacada: false,
      ruta: null,
      ruta_titulo: null,
      flotante: false,
      pos_x: null,
      pos_y: null,
      tinta: 'auto',
      tamano: 'normal',
      adorno: 'ninguno',
      recordar_at: null,
      recordado_at: null,
    });
  });

  it('estilos nuevos: tinta, tamaño y adorno se validan contra su lista', () => {
    expect(limpiarNota({ tinta: 'AZUL', tamano: 'ancha', adorno: 'idea', color: 'coral' }, true)).toEqual({ tinta: 'azul', tamano: 'ancha', adorno: 'idea', color: 'coral' });
    expect(limpiarNota({ tinta: 'dorada', tamano: 'gigante', adorno: 'bomba' }, true)).toEqual({});
    const n = limpiarNota({ tinta: 'dorada' }, false);
    expect([n.tinta, n.tamano, n.adorno]).toEqual(['auto', 'normal', 'ninguno']);
  });

  it('recordatorio: fijar la hora lo deja pendiente y quitarla lo borra', () => {
    const cuando = new Date(Date.now() + 3_600_000).toISOString();
    expect(limpiarNota({ recordar_at: cuando }, true)).toEqual({ recordar_at: cuando, recordado_at: null });
    expect(limpiarNota({ recordar_at: null }, true)).toEqual({ recordar_at: null, recordado_at: null });
    expect(limpiarNota({ recordar_at: 'mañana' }, true)).toEqual({ recordar_at: null, recordado_at: null });
  });

  it('recordatorio: marcarlo visto no toca la hora, y posponer lo reabre', () => {
    const visto = new Date().toISOString();
    expect(limpiarNota({ recordado_at: visto }, true)).toEqual({ recordado_at: visto });
    const nueva = new Date(Date.now() + 600_000).toISOString();
    expect(limpiarNota({ recordar_at: nueva }, true).recordado_at).toBeNull();
    // Deshacer una eliminación devuelve la nota con su recordatorio ya visto.
    expect(limpiarNota({ recordar_at: nueva, recordado_at: visto }, false)).toMatchObject({ recordar_at: nueva, recordado_at: visto });
    // Sin hora no hay «visto».
    expect(limpiarNota({ recordado_at: visto }, false)).toMatchObject({ recordar_at: null, recordado_at: null });
  });

  it('fechaRecordatorio descarta lo que no es fecha o queda fuera de rango', () => {
    const ahora = new Date('2026-12-03T12:00:00Z');
    expect(fechaRecordatorio('2026-12-04T09:00:00-03:00', ahora)).toBe('2026-12-04T12:00:00.000Z');
    expect(fechaRecordatorio('2026-11-01T09:00:00Z', ahora)).toBe('2026-11-01T09:00:00.000Z');
    expect(fechaRecordatorio('2040-01-01T00:00:00Z', ahora)).toBeNull();
    expect(fechaRecordatorio('', ahora)).toBeNull();
    expect(fechaRecordatorio('nunca', ahora)).toBeNull();
  });

  it('sin la migración de mejoras, los campos nuevos no viajan', () => {
    const limpia = limpiarNota({ contenido: 'hola', tinta: 'azul', recordar_at: new Date().toISOString() }, false);
    const vieja = sinMejoras(limpia) as any;
    expect(vieja.contenido).toBe('hola');
    for (const k of ['tinta', 'tamano', 'adorno', 'recordar_at', 'recordado_at']) expect(k in vieja).toBe(false);
    expect(sinMejoras(limpiarNota({ tinta: 'roja' }, true))).toEqual({});
  });

  it('al crear, un estilo desconocido cae en el predeterminado', () => {
    const n = limpiarNota({ color: 'fucsia-neon', papel: 'CUADROS', letra: ' Manuscrita ', sujecion: 'grapa' }, false);
    expect(n.color).toBe('amarillo');
    expect(n.papel).toBe('cuadros');
    expect(n.letra).toBe('manuscrita');
    expect(n.sujecion).toBe('cinta');
  });

  it('al editar solo toca lo que viene y descarta lo inválido o desconocido', () => {
    expect(limpiarNota({ color: 'rosa' }, true)).toEqual({ color: 'rosa' });
    expect(limpiarNota({ color: 'inventado', user_id: 'otro', id: 9, orden: -5 }, true)).toEqual({});
    expect(limpiarNota({ destacada: 'si' }, true)).toEqual({ destacada: false });
    expect(limpiarNota({ destacada: true }, true)).toEqual({ destacada: true });
  });

  it('recorta el contenido al tope y unifica los saltos de línea', () => {
    const n = limpiarNota({ contenido: 'a\r\nb\rc' + 'x'.repeat(MAX_CONTENIDO_NOTA) }, true);
    expect(n.contenido?.startsWith('a\nb\nc')).toBe(true);
    expect(n.contenido?.length).toBe(MAX_CONTENIDO_NOTA);
  });

  it('la posición es una fracción de 0 a 1', () => {
    expect(limpiarNota({ pos_x: 1.7, pos_y: -3 }, true)).toEqual({ pos_x: 1, pos_y: 0 });
    expect(limpiarNota({ pos_x: 'abc', pos_y: null }, true)).toEqual({ pos_x: null, pos_y: null });
    expect(limpiarNota({ pos_x: 0.25 }, true)).toEqual({ pos_x: 0.25 });
  });

  it('solo acepta rutas internas de la plataforma', () => {
    expect(rutaInterna('/trazabilidad?estado=parcial')).toBe('/trazabilidad?estado=parcial');
    expect(rutaInterna('https://otro.sitio/x')).toBeNull();
    expect(rutaInterna('//otro.sitio/x')).toBeNull();
    expect(rutaInterna('javascript:alert(1)')).toBeNull();
    expect(rutaInterna('/con espacio')).toBeNull();
    expect(rutaInterna('')).toBeNull();
  });

  it('quitar la ruta quita también su título', () => {
    expect(limpiarNota({ ruta: null, ruta_titulo: 'Trazabilidad' }, true)).toEqual({ ruta: null, ruta_titulo: null });
    expect(limpiarNota({ ruta: '/clientes', ruta_titulo: '  Clientes ' }, true)).toEqual({ ruta: '/clientes', ruta_titulo: 'Clientes' });
  });

  it('el orden ignora ids ajenos, repetidos o inválidos', () => {
    expect(ordenValido([3, '1', 3, 99, 'x', -2, 2.5, 2], [1, 2, 3])).toEqual([3, 1, 2]);
    expect(ordenValido(null, [1, 2])).toEqual([]);
  });
});
