import { buscarPortada, idDrive, imagenesDePagina, imagenesDirectas, oembedDe, tipoDeImagen } from './portadas-video';
import { ComunidadMailingService, PORTADA_LISTA_MAX } from './comunidad-mailing.service';

/* (2026-12-29) La portada de los videos del mailing. Sin red: `bajar` se simula. */
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(40, 1)]);
const WEBP = Buffer.concat([Buffer.from('RIFF0000WEBP'), Buffer.alloc(20)]);

/** Una red de mentira: dirección → contenido. Lo que no está, falla. Respeta el tipo que pide quien baja. */
function red(paginas: Record<string, { tipo: string; datos: Buffer | string; final?: string }>) {
  const pedidas: string[] = [];
  const bajar = async (url: string, o: any) => {
    pedidas.push(url);
    const p = paginas[url];
    if (!p) throw new Error('HTTP 404');
    if (!o.tipos.test(p.tipo)) throw new Error('contenido no esperado');
    return { url: new URL(p.final || url), tipo: p.tipo, datos: Buffer.from(p.datos as any) };
  };
  return { bajar, pedidas };
}

describe('la portada de un video a partir de su link', () => {
  it('reconoce los archivos de Drive, no sus carpetas', () => {
    const id = '1AbCdEfGhIjKlMnOpQrStUv';
    for (const u of [`https://drive.google.com/file/d/${id}/view?usp=sharing`, `https://drive.google.com/open?id=${id}`, `drive.google.com/file/u/0/d/${id}/preview`]) expect(idDrive(u)).toBe(id);
    for (const u of [`https://drive.google.com/drive/folders/${id}`, 'https://sitio.cl/file/d/1AbCdEfGhIjKlMnOpQrStUv/view', '', null]) expect(idDrive(u)).toBeNull();
    expect(imagenesDirectas(`https://drive.google.com/file/d/${id}/view`)).toEqual([`https://drive.google.com/thumbnail?id=${id}&sz=w1280`]);
  });

  it('consulta el oEmbed solo de los sitios que lo tienen', () => {
    expect(oembedDe('https://vimeo.com/123')).toContain('vimeo.com/api/oembed.json');
    expect(oembedDe('https://www.loom.com/share/x')).toContain('loom.com/v1/oembed');
    for (const u of ['https://novimeo.com/1', 'https://vimeo.com.sitio.cl/1', 'https://sitio.cl/video', 'x']) expect(oembedDe(u)).toBeNull();
  });

  it('lee la imagen con que se presenta una página, en orden y con dirección completa', () => {
    const html = `<meta name="twitter:image" content="https://a.cl/tw.jpg"><meta content='/fotos/og.jpg?a=1&amp;b=2' property='og:image'>
      <meta property="og:image:alt" content="una descripción"><video src="v.mp4" poster="poster.jpg"></video><meta property="og:image" content="javascript:alert(1)">`;
    expect(imagenesDePagina(html, 'https://a.cl/caso/uno')).toEqual(['https://a.cl/fotos/og.jpg?a=1&b=2', 'https://a.cl/tw.jpg', 'https://a.cl/caso/poster.jpg']);
    expect(imagenesDePagina('<p>nada</p>', 'https://a.cl')).toEqual([]);
  });

  it('YouTube: toma la mejor imagen que exista', async () => {
    const { bajar } = red({ 'https://img.youtube.com/vi/abc123DEF45/hqdefault.jpg': { tipo: 'image/jpeg', datos: JPG } });
    const r = await buscarPortada('https://youtu.be/abc123DEF45', bajar);
    expect(r).toEqual({ imagen: `data:image/jpeg;base64,${JPG.toString('base64')}`, motivo: null });
  });

  it('Vimeo: la que dice su oEmbed', async () => {
    const link = 'https://vimeo.com/123456';
    const { bajar } = red({ [oembedDe(link)!]: { tipo: 'application/json', datos: JSON.stringify({ thumbnail_url: 'https://i.vimeocdn.com/x' }) }, 'https://i.vimeocdn.com/x': { tipo: 'image/webp', datos: WEBP } });
    expect((await buscarPortada(link, bajar)).imagen).toMatch(/^data:image\/webp;base64,/);
  });

  it('un link corto se sigue hasta el video', async () => {
    const { bajar } = red({ 'https://acorta.cl/x': { tipo: 'text/html', datos: '<html></html>', final: 'https://www.youtube.com/watch?v=abc123DEF45' }, 'https://img.youtube.com/vi/abc123DEF45/maxresdefault.jpg': { tipo: 'image/jpeg', datos: JPG } });
    expect((await buscarPortada('acorta.cl/x', bajar)).imagen).toMatch(/^data:image\/jpeg/);
  });

  it('si no la consigue lo dice y no inventa: ni la de Google ni algo que no es imagen', async () => {
    const drive = 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUv/view';
    const r = red({ [drive]: { tipo: 'text/html', datos: '<meta property="og:image" content="https://g.cl/logo.png">' }, 'https://g.cl/logo.png': { tipo: 'image/png', datos: JPG } });
    const d = await buscarPortada(drive, r.bajar);
    expect(d.imagen).toBeNull();
    expect(d.motivo).toContain('Cualquier persona con el enlace');
    expect(r.pedidas).not.toContain(drive);
    const falsa = red({ 'https://a.cl/v': { tipo: 'text/html', datos: '<meta property="og:image" content="https://a.cl/f.jpg">' }, 'https://a.cl/f.jpg': { tipo: 'image/jpeg', datos: '<html>no soy una imagen</html>' } });
    expect(await buscarPortada('https://a.cl/v', falsa.bajar)).toMatchObject({ imagen: null, motivo: expect.stringContaining('Sube una imagen') });
    expect((await buscarPortada('https://www.instagram.com/reel/x/', red({}).bajar)).motivo).toContain('Instagram no entrega');
    expect((await buscarPortada('https://youtu.be/abc123DEF45', red({}).bajar)).motivo).toContain('privado');
    expect((await buscarPortada('hola', red({}).bajar)).motivo).toContain('no es una dirección web válida');
  });

  it('la red interna del servidor no se lee', async () => {
    for (const u of ['http://127.0.0.1/x', 'http://169.254.169.254/latest', 'http://localhost/x', 'http://servidor.internal/x', 'http://[::1]/x']) expect((await buscarPortada(u)).imagen).toBeNull();
  });
});

describe('guardar la portada ya preparada', () => {
  function servicio(error: any = null) {
    const subidas: any[] = [];
    const bucket = { upload: async (ruta: string, datos: Buffer, o: any) => { subidas.push({ ruta, o }); return { error }; }, getPublicUrl: (ruta: string) => ({ data: { publicUrl: `https://bd.cl/mailing/${ruta}` } }) };
    const supabase: any = { getClient: () => ({ storage: { from: (b: string) => { subidas.push({ bucket: b }); return bucket; } } }) };
    return { s: new ComunidadMailingService(supabase, {} as any, {} as any), subidas };
  }

  it('la misma portada queda una sola vez, con dirección pública', async () => {
    const { s, subidas } = servicio();
    const a = await s.subirPortada({ buffer: JPG, mimetype: 'image/jpeg' });
    const b = await s.subirPortada({ buffer: JPG, mimetype: 'image/jpeg' });
    expect(a.url).toMatch(/^https:\/\/bd\.cl\/mailing\/videos\/[0-9a-f]{32}\.jpg$/);
    expect(b.url).toBe(a.url);
    expect(subidas[0]).toEqual({ bucket: 'mailing' });
    expect(subidas[1].o).toMatchObject({ contentType: 'image/jpeg', upsert: true });
  });

  it('solo acepta un JPG de verdad y liviano, y avisa si falta la migración', async () => {
    const { s, subidas } = servicio();
    await expect(s.subirPortada(null)).rejects.toThrow('Falta la imagen');
    await expect(s.subirPortada({ buffer: Buffer.from('<svg onload=alert(1)></svg>'), mimetype: 'image/jpeg' })).rejects.toThrow('no se puede usar');
    await expect(s.subirPortada({ buffer: Buffer.concat([JPG, Buffer.alloc(PORTADA_LISTA_MAX)]), mimetype: 'image/jpeg' })).rejects.toThrow('no se puede usar');
    expect(subidas).toHaveLength(0);
    await expect(servicio({ message: 'Bucket not found' }).s.subirPortada({ buffer: JPG, mimetype: 'image/jpeg' })).rejects.toThrow('20261229_mailing_portadas.sql');
    expect(tipoDeImagen(JPG)).toBe('image/jpeg');
    expect(tipoDeImagen(Buffer.from('corto'))).toBeNull();
  });
});
