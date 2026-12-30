import { readFileSync } from 'fs';
import { join } from 'path';
import { AudiovisualService } from './audiovisual.service';
import {
  TIPOS,
  diasDelRango,
  diasQueSeMueven,
  fechaValida,
  horaValida,
  leerActividad,
  leerEnlace,
  leerPauta,
  moverObservaciones,
  ordenarPauta,
  resumenPorDia,
  validarArchivo,
} from './audiovisual.reglas';

const actividad = (x: any = {}) => ({ titulo: 'Grabación clínica', tipo: 'grabacion', fecha_inicio: '2026-12-22', ...x });
const errorDe = (r: any) => r.error as string | undefined;
const filaDe = (r: any) => r.fila;

describe('Audiovisual/RRSS: fechas y horas', () => {
  it('acepta solo fechas reales', () => {
    expect(fechaValida('2026-12-22')).toBe('2026-12-22');
    expect(fechaValida('2026-02-30')).toBeNull();
    expect(fechaValida('22-12-2026')).toBeNull();
    expect(fechaValida('')).toBeNull();
  });

  it('arma los días de un rango cruzando mes y año', () => {
    expect(diasDelRango('2026-12-30', '2027-01-02')).toEqual(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
    expect(diasDelRango('2026-12-30', '2026-12-29')).toEqual([]);
  });

  it('lee la hora con o sin segundos', () => {
    expect(horaValida('09:30:00')).toBe('09:30');
    expect(horaValida('24:00')).toBeNull();
    expect(horaValida(null)).toBeNull();
  });
});

describe('Audiovisual/RRSS: actividades', () => {
  it('sin fecha de término dura un día', () => {
    expect(filaDe(leerActividad(actividad()))).toMatchObject({ fecha_inicio: '2026-12-22', fecha_fin: '2026-12-22', estado: 'planificada', hora_inicio: null });
  });

  it('acepta un rango y rechaza uno al revés o demasiado largo', () => {
    expect(filaDe(leerActividad(actividad({ fecha_fin: '2026-12-24' }))).fecha_fin).toBe('2026-12-24');
    expect(errorDe(leerActividad(actividad({ fecha_fin: '2026-12-21' })))).toMatch(/anterior/);
    expect(errorDe(leerActividad(actividad({ fecha_fin: '2027-12-22' })))).toMatch(/hasta 92 días/);
  });

  it('exige título, tipo conocido y horas coherentes', () => {
    expect(errorDe(leerActividad(actividad({ titulo: '  ' })))).toMatch(/título/);
    expect(errorDe(leerActividad(actividad({ tipo: 'x' })))).toMatch(/tipo/);
    expect(errorDe(leerActividad(actividad({ hora_fin: '10:00' })))).toMatch(/hora de inicio/);
    expect(errorDe(leerActividad(actividad({ hora_inicio: '10:00', hora_fin: '10:00' })))).toMatch(/posterior/);
    expect(filaDe(leerActividad(actividad({ hora_inicio: '10:00', hora_fin: '13:30' })))).toMatchObject({ hora_inicio: '10:00', hora_fin: '13:30' });
  });

  it('acepta «Grabación Rebeca», y los tipos son los mismos en el servidor, la pantalla y la base', () => {
    expect(filaDe(leerActividad(actividad({ tipo: 'grabacion_rebeca' }))).tipo).toBe('grabacion_rebeca');
    const raiz = join(__dirname, '..', '..', '..');
    const pantalla = readFileSync(join(raiz, 'src/lib/audiovisual.js'), 'utf8').split('export const ESTADOS')[0];
    expect([...pantalla.matchAll(/value: "(\w+)"/g)].map((m) => m[1])).toEqual(TIPOS);
    const sql = readFileSync(join(raiz, 'supabase/migrations/20261230_audiovisual_tipo_grabacion_rebeca.sql'), 'utf8');
    expect([...(sql.match(/tipo in \(([^)]*)\)/)?.[1] || '').matchAll(/'(\w+)'/g)].map((m) => m[1])).toEqual(TIPOS);
  });
});

describe('Audiovisual/RRSS: detalle del día', () => {
  it('ordena la pauta por hora y deja al final lo que no tiene', () => {
    const filas = [{ id: 1, hora: null }, { id: 2, hora: '11:00:00' }, { id: 3, hora: '09:00:00' }, { id: 4, hora: null }];
    expect(ordenarPauta(filas).map((p) => p.id)).toEqual([3, 2, 1, 4]);
  });

  it('un punto de la pauta necesita texto; la hora es opcional', () => {
    expect(errorDe(leerPauta({ titulo: ' ' }))).toMatch(/qué se graba/);
    expect(errorDe(leerPauta({ titulo: 'Toma', hora: '9' }))).toMatch(/hora/);
    expect(filaDe(leerPauta({ titulo: ' Toma  1 ' }))).toEqual({ hora: null, titulo: 'Toma 1', detalle: null });
  });

  it('completa el https de un enlace y rechaza lo que no es una página', () => {
    expect(filaDe(leerEnlace({ url: 'drive.google.com/x' }))).toEqual({ url: 'https://drive.google.com/x', nombre: 'drive.google.com' });
    expect(filaDe(leerEnlace({ url: 'https://www.youtube.com/watch?v=1', nombre: 'Referencia' })).nombre).toBe('Referencia');
    for (const url of ['', 'javascript:alert(1)', 'data:text/html,x', 'hola', 'ftp://a.cl/x']) expect(errorDe(leerEnlace({ url }))).toMatch(/enlace/);
  });

  it('revisa extensión y tamaño del archivo', () => {
    expect(validarArchivo({ nombre: 'Foto.JPG', bytes: 10 })).toEqual({ extension: 'jpg', tipo: 'image/jpeg' });
    expect(errorDe(validarArchivo({ nombre: 'pagina.html', bytes: 10 }))).toMatch(/no se puede subir/);
    expect(errorDe(validarArchivo({ nombre: 'dibujo.svg', bytes: 10 }))).toMatch(/no se puede subir/);
    expect(errorDe(validarArchivo({ nombre: 'a.pdf', bytes: 0 }))).toMatch(/vacío/);
    expect(errorDe(validarArchivo({ nombre: 'a.mp4', bytes: 21 * 1024 * 1024 }))).toMatch(/20 MB/);
  });

  it('resume cada día para el calendario', () => {
    expect(resumenPorDia([{ fecha: '2026-12-22', listo: true }, { fecha: '2026-12-22', listo: false }], [{ fecha: '2026-12-23' }], [{ fecha: '2026-12-22', observaciones: 'x' }, { fecha: '2026-12-24', observaciones: ' ' }])).toEqual({
      '2026-12-22': { pauta: 2, pauta_lista: 1, archivos: 0, observaciones: true },
      '2026-12-23': { pauta: 0, pauta_lista: 0, archivos: 1, observaciones: false },
    });
  });
});

describe('Audiovisual/RRSS: cambiar una actividad de fecha', () => {
  const antes = { fecha_inicio: '2026-12-22', fecha_fin: '2026-12-24' };

  it('mueve los días propios y deja los que comparte con otra actividad', () => {
    expect(diasQueSeMueven(antes, '2026-12-23', [{ fecha_inicio: '2026-12-24', fecha_fin: '2026-12-26' }])).toEqual({ dias: ['2026-12-22', '2026-12-23'], quedan: ['2026-12-24'], delta: 1 });
    expect(diasQueSeMueven(antes, '2026-12-22', [])).toEqual({ dias: [], quedan: [], delta: 0 });
  });

  it('corre las observaciones sin mezclarlas cuando los rangos se pisan', () => {
    const filas = [{ fecha: '2026-12-22', observaciones: 'uno' }, { fecha: '2026-12-23', observaciones: 'dos' }];
    expect(moverObservaciones(filas, ['2026-12-22', '2026-12-23'], 1).sort((a, b) => a.fecha.localeCompare(b.fecha))).toEqual([
      { fecha: '2026-12-22', observaciones: null },
      { fecha: '2026-12-23', observaciones: 'uno' },
      { fecha: '2026-12-24', observaciones: 'dos' },
    ]);
  });

  it('si el día de llegada ya tenía observaciones, conserva las dos', () => {
    const filas = [{ fecha: '2026-12-22', observaciones: 'mías' }, { fecha: '2026-12-29', observaciones: 'de antes' }];
    expect(moverObservaciones(filas, ['2026-12-22'], 7)).toContainEqual({ fecha: '2026-12-29', observaciones: 'de antes\n\nmías' });
  });
});

/* Base simulada en memoria: lo justo para probar el servicio de punta a punta. */
function baseFalsa(tablas: Record<string, any[]>) {
  let sec = 100;
  const cadena = (tabla: string) => {
    const filas = (tablas[tabla] ||= []);
    const filtros: ((f: any) => boolean)[] = [];
    let op: 'leer' | 'insertar' | 'cambiar' | 'borrar' | 'upsert' = 'leer';
    let datos: any = null;
    let uno = false;
    const corre = () => {
      const calzan = filas.filter((f) => filtros.every((t) => t(f)));
      let salida: any[] = calzan.map((f) => ({ ...f }));
      if (op === 'insertar') {
        const nueva = { id: ++sec, ...datos };
        filas.push(nueva);
        salida = [{ ...nueva }];
      } else if (op === 'cambiar') {
        calzan.forEach((f) => Object.assign(f, datos));
        salida = calzan.map((f) => ({ ...f }));
      } else if (op === 'borrar') {
        tablas[tabla] = filas.filter((f) => !calzan.includes(f));
      } else if (op === 'upsert') {
        salida = (Array.isArray(datos) ? datos : [datos]).map((d) => {
          const ya = filas.find((f) => f.fecha === d.fecha);
          if (ya) return Object.assign(ya, d);
          filas.push(d);
          return d;
        });
      }
      return { data: uno ? salida[0] || null : salida, error: null };
    };
    const q: any = {
      select: () => q, order: () => q, limit: () => q, range: () => q,
      eq: (c: string, v: any) => (filtros.push((f) => f[c] === v), q),
      neq: (c: string, v: any) => (filtros.push((f) => f[c] !== v), q),
      gte: (c: string, v: any) => (filtros.push((f) => f[c] >= v), q),
      lte: (c: string, v: any) => (filtros.push((f) => f[c] <= v), q),
      in: (c: string, v: any[]) => (filtros.push((f) => v.includes(f[c])), q),
      insert: (d: any) => ((op = 'insertar'), (datos = d), q),
      update: (d: any) => ((op = 'cambiar'), (datos = d), q),
      upsert: (d: any) => ((op = 'upsert'), (datos = d), q),
      delete: () => ((op = 'borrar'), q),
      maybeSingle: () => ((uno = true), q), single: () => ((uno = true), q),
      then: (ok: any, mal: any) => Promise.resolve().then(corre).then(ok, mal),
    };
    return q;
  };
  return { getClient: () => ({ from: cadena, storage: { from: () => ({ createSignedUrls: async (r: string[]) => ({ data: r.map((path) => ({ path, signedUrl: `firmada:${path}` })), error: null }), remove: async () => ({ error: null }) }) } }) } as any;
}

describe('Audiovisual/RRSS: servicio', () => {
  const yo = { email: 'ana@x.cl', nombre: 'Ana' };
  const tablas = () => ({
    audiovisual_actividades: [{ id: 1, titulo: 'Rodaje', tipo: 'grabacion', estado: 'planificada', fecha_inicio: '2026-12-22', fecha_fin: '2026-12-23' }],
    audiovisual_pauta: [{ id: 10, fecha: '2026-12-22', titulo: 'a', listo: false }, { id: 11, fecha: '2026-12-23', titulo: 'b', listo: true }],
    audiovisual_archivos: [{ id: 20, fecha: '2026-12-23', nombre: 'foto.jpg', path: '2026-12/x.jpg', miniatura_path: '2026-12/x-mini.jpg' }],
    audiovisual_dias: [{ fecha: '2026-12-22', observaciones: 'Llevar luces', updated_at: 'v1' }],
  });

  it('al correr la actividad un día, cada punto y archivo se corre una sola vez', async () => {
    const t: any = tablas();
    const s = new AudiovisualService(baseFalsa(t));
    const r = await s.editarActividad(1, yo, { titulo: 'Rodaje', fecha_inicio: '2026-12-23', fecha_fin: '2026-12-24', mover_detalle: true });
    expect(r.aviso).toBeNull();
    expect(t.audiovisual_pauta.map((p: any) => p.fecha)).toEqual(['2026-12-23', '2026-12-24']);
    expect(t.audiovisual_archivos[0].fecha).toBe('2026-12-24');
    expect((await s.dia('2026-12-23')).observaciones).toBe('Llevar luces');
    expect((await s.dia('2026-12-22')).observaciones).toBe('');
  });

  it('sin pedirlo, lo anotado se queda en su día', async () => {
    const t: any = tablas();
    await new AudiovisualService(baseFalsa(t)).editarActividad(1, yo, { titulo: 'Rodaje', fecha_inicio: '2026-12-28' });
    expect(t.audiovisual_pauta.map((p: any) => p.fecha)).toEqual(['2026-12-22', '2026-12-23']);
  });

  it('avisa qué días se quedaron por compartirse con otra actividad', async () => {
    const t: any = tablas();
    t.audiovisual_actividades.push({ id: 2, titulo: 'Feria', tipo: 'evento', estado: 'planificada', fecha_inicio: '2026-12-23', fecha_fin: '2026-12-23' });
    const r = await new AudiovisualService(baseFalsa(t)).editarActividad(1, yo, { titulo: 'Rodaje', fecha_inicio: '2026-12-29', fecha_fin: '2026-12-30', mover_detalle: true });
    expect(r.aviso).toMatch(/23-12/);
    expect(t.audiovisual_pauta.map((p: any) => p.fecha)).toEqual(['2026-12-29', '2026-12-23']);
  });

  it('no pisa las observaciones que guardó otra persona', async () => {
    const s = new AudiovisualService(baseFalsa(tablas()));
    await expect(s.guardarObservaciones('2026-12-22', yo, { observaciones: 'x', version: 'v0' })).rejects.toThrow(/mientras escribías/);
    expect((await s.guardarObservaciones('2026-12-22', yo, { observaciones: 'x', version: 'v1' })).observaciones).toBe('x');
    expect((await s.guardarObservaciones('2026-12-30', yo, { observaciones: 'nuevo', version: null })).observaciones).toBe('nuevo');
  });

  it('el día trae las imágenes con el enlace de su miniatura', async () => {
    const d = await new AudiovisualService(baseFalsa(tablas())).dia('2026-12-23');
    expect(d.actividades.map((a) => a.id)).toEqual([1]);
    expect(d.archivos[0]).toMatchObject({ clase: 'imagen', vista: 'firmada:2026-12/x-mini.jpg', url: null });
  });

  it('borrar una actividad no borra lo anotado en sus días', async () => {
    const t: any = tablas();
    await new AudiovisualService(baseFalsa(t)).eliminarActividad(1, yo);
    expect(t.audiovisual_actividades).toHaveLength(0);
    expect(t.audiovisual_pauta).toHaveLength(2);
  });

  it('si falta la migración, el calendario lo dice en vez de fallar', async () => {
    const q: any = new Proxy({}, { get: (_t, k) => (k === 'then' ? (ok: any) => ok({ data: null, error: { code: '42P01', message: 'relation does not exist' } }) : () => q) });
    const r = await new AudiovisualService({ getClient: () => ({ from: () => q }) } as any).calendario('2026-12-01', '2027-01-04');
    expect(r).toMatchObject({ listo: false, actividades: [] });
    expect(r.mensaje).toMatch(/20261222_audiovisual/);
  });

  it('si la base aún no acepta un tipo nuevo, dice qué migración falta', async () => {
    const q: any = new Proxy({}, { get: (_t, k) => (k === 'then' ? (ok: any) => ok({ data: null, error: { code: '23514', message: 'new row for relation "audiovisual_actividades" violates check constraint "audiovisual_actividades_tipo_check"' } }) : () => q) });
    const s = new AudiovisualService({ getClient: () => ({ from: () => q }) } as any);
    await expect(s.crearActividad(yo, actividad({ tipo: 'grabacion_rebeca' }))).rejects.toThrow(/20261230_audiovisual_tipo/);
  });
});
