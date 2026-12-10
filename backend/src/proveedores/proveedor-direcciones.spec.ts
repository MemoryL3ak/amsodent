import { direccionesDe, direccionPrincipal, normalizarDirecciones, textoDireccion, MAX_DIRECCIONES } from './proveedor-direcciones';

describe('direcciones del proveedor (2026-12-10)', () => {
  it('acepta el formato antiguo de un solo campo como principal', () => {
    const r = normalizarDirecciones({ direccion: '  Av. Siempre Viva 123 ' });
    expect(r).toEqual([{ etiqueta: 'Principal', direccion: 'Av. Siempre Viva 123', comuna: '', lat: null, lng: null, principal: true }]);
  });

  it('sin dirección no inventa ninguna', () => {
    expect(normalizarDirecciones({})).toEqual([]);
    expect(normalizarDirecciones({ direccion: '   ' })).toEqual([]);
    expect(normalizarDirecciones({ direcciones: [], direccion: 'Calle 1' })).toEqual([]);
  });

  it('quita vacías y repetidas, y deja una sola principal', () => {
    const r = normalizarDirecciones({
      direcciones: [
        { etiqueta: 'Bodega', direccion: 'Los Aromos 50', comuna: 'Quilicura' },
        { direccion: '' },
        { direccion: 'los aromos 50', comuna: 'QUILICURA' },
        { etiqueta: 'Oficina', direccion: 'Providencia 1000', comuna: 'Providencia', principal: true },
        { etiqueta: 'Otra', direccion: 'Apoquindo 3000', principal: true },
      ],
    });
    expect(r.map((d) => d.direccion)).toEqual(['Los Aromos 50', 'Providencia 1000', 'Apoquindo 3000']);
    expect(r.map((d) => d.principal)).toEqual([false, true, false]);
  });

  it('si ninguna es principal, la primera lo es', () => {
    const r = normalizarDirecciones({ direcciones: [{ direccion: 'A 1' }, { direccion: 'B 2' }] });
    expect(r[0].principal).toBe(true);
    expect(r[1].principal).toBe(false);
  });

  it('las coordenadas van de a par y dentro de rango', () => {
    const [a, b, c] = normalizarDirecciones({
      direcciones: [
        { direccion: 'A', lat: '-33.4', lng: '-70.6' },
        { direccion: 'B', lat: -33.4 },
        { direccion: 'C', lat: 120, lng: -70 },
      ],
    });
    expect([a.lat, a.lng]).toEqual([-33.4, -70.6]);
    expect([b.lat, b.lng]).toEqual([null, null]);
    expect([c.lat, c.lng]).toEqual([null, null]);
  });

  it('acota la cantidad', () => {
    const muchas = Array.from({ length: 40 }, (_, i) => ({ direccion: `Calle ${i}` }));
    expect(normalizarDirecciones({ direcciones: muchas })).toHaveLength(MAX_DIRECCIONES);
  });

  it('texto de la principal suma la comuna si no la trae', () => {
    expect(textoDireccion({ direccion: 'Los Aromos 50', comuna: 'Quilicura' })).toBe('Los Aromos 50, Quilicura');
    expect(textoDireccion({ direccion: 'Los Aromos 50, Quilicura', comuna: 'quilicura' })).toBe('Los Aromos 50, Quilicura');
    expect(textoDireccion(null)).toBe('');
  });

  it('lee un proveedor nuevo o uno guardado antes de la migración', () => {
    expect(direccionesDe({ direccion: 'Calle 1' })[0]).toMatchObject({ direccion: 'Calle 1', principal: true });
    expect(direccionesDe({ direccion: 'Vieja', direcciones: [{ direccion: 'Nueva', principal: true }] }).map((d) => d.direccion)).toEqual(['Nueva']);
    expect(direccionPrincipal(direccionesDe({ direcciones: [{ direccion: 'X' }, { direccion: 'Y', principal: true }] }))?.direccion).toBe('Y');
    expect(direccionesDe(null)).toEqual([]);
  });
});
