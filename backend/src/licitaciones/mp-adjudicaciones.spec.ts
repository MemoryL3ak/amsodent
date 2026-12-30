import {
  MpAdjudicacionesService,
  avisoElegirAdjudicada,
  familiaDelProceso,
  versionesEnCompetencia,
  codigoMpParaConsultar,
  compararEstadoMp,
  esVersionPura,
  montoDeEstaOferta,
  motivoPerdidaMp,
  mismoMonto,
} from './mp-adjudicaciones.service';
import { MpEstadosCron } from './mp-estados.cron';

/* (2026-12-10) Lectura de cotizaciones adjudicadas y perdidas desde Mercado
   Público: versiones de la cotización, varias ofertas nuestras en la misma
   Compra Ágil y motivo de pérdida automático. Casos tomados de procesos reales
   consultados el 2026-12-10. */

describe('codigoMpParaConsultar', () => {
  it('el código exacto y sus versiones consultan el proceso', () => {
    expect(codigoMpParaConsultar('2146-356-COT26')).toBe('2146-356-COT26');
    expect(codigoMpParaConsultar(' 2710-933-COT26')).toBe('2710-933-COT26');
    expect(codigoMpParaConsultar('2146-356-COT26-1')).toBe('2146-356-COT26');
    expect(codigoMpParaConsultar('4506-118-COT26 1')).toBe('4506-118-COT26');
    expect(codigoMpParaConsultar(' 2565-457-COT26-3')).toBe('2565-457-COT26');
    expect(codigoMpParaConsultar('1078886-154-COT26--3')).toBe('1078886-154-COT26');
    expect(codigoMpParaConsultar(' 5610-395-COT26-')).toBe('5610-395-COT26');
    expect(codigoMpParaConsultar('2917-24-LE26')).toBe('2917-24-LE26');
  });
  it('lo que no es una versión pura queda fuera', () => {
    expect(codigoMpParaConsultar('1293138-301-COT26 - COTIZACION DIRECTA')).toBeNull();
    expect(codigoMpParaConsultar('1057501-2409-COT26 2do llamado')).toBeNull();
    expect(codigoMpParaConsultar('cotización 3245-110-COT26')).toBeNull();
    expect(codigoMpParaConsultar('COT-PART-123')).toBeNull();
    expect(codigoMpParaConsultar(null)).toBeNull();
  });
  it('esVersionPura sigue aceptando las formas de siempre', () => {
    expect(esVersionPura('2129-92-COT26', '2129-92-COT26')).toBe(true);
    expect(esVersionPura('2129-92-COT26 - 2', '2129-92-COT26')).toBe(true);
    expect(esVersionPura('2129-92-COT26-12', '2129-92-COT26')).toBe(true);
    expect(esVersionPura('2129-92-COT26-123', '2129-92-COT26')).toBe(false);
    expect(esVersionPura('2129-92-COT26 P', '2129-92-COT26')).toBe(false);
  });
});

describe('montoDeEstaOferta', () => {
  it('elige la oferta que calza con el total de la cotización', () => {
    expect(montoDeEstaOferta(703956, [253994, 703956, 799585])).toBe(703956);
    expect(montoDeEstaOferta(703960, [253994, 703956, 799585])).toBe(703956);
  });
  it('con una sola oferta es esa; con varias y ninguna calza, no se sabe', () => {
    expect(montoDeEstaOferta(321000, [321300])).toBe(321300);
    expect(montoDeEstaOferta(100, [253994, 703956])).toBeNull();
    expect(montoDeEstaOferta(100, [])).toBeNull();
  });
  it('mismoMonto tolera redondeos chicos y nada más', () => {
    expect(mismoMonto(1000000, 1004000)).toBe(true);
    expect(mismoMonto(1000000, 1010000)).toBe(false);
    expect(mismoMonto(0, 0)).toBe(false);
  });
});

describe('motivoPerdidaMp', () => {
  it('«Precio» cuando la elegida era más barata que nuestra oferta', () => {
    const m = motivoPerdidaMp({ adjudicatario: 'KALIDENT LIMITADA', monto_nuestro: 526825, monto_ganador: 471240 });
    expect(m.motivo_perdida).toBe('Precio');
    expect(m.motivo_perdida_otro).toBeNull();
    expect(m.detalle_perdida).toContain('KALIDENT');
  });
  it('«Otro» corto (sin montos) cuando la elegida era más cara', () => {
    const m = motivoPerdidaMp({ adjudicatario: 'CLAN DENT COMERCIALIZADORA LIMITADA', monto_nuestro: 321300, monto_ganador: 428400 });
    expect(m.motivo_perdida).toBe('Otro');
    expect(m.motivo_perdida_otro).toBe('Adjudicada a CLAN DENT COMERCIALIZADORA LIMITADA (Mercado Público)');
    expect(m.detalle_perdida).toContain('$428.400');
  });
  it('sin saber cuál oferta es, «Precio» si todas las nuestras eran más caras', () => {
    expect(motivoPerdidaMp({ adjudicatario: 'X', monto_ganador: 100, montos_nuestros: [150, 200] }).motivo_perdida).toBe('Precio');
    expect(motivoPerdidaMp({ adjudicatario: 'X', monto_ganador: 100, montos_nuestros: [90, 200] }).motivo_perdida).toBe('Otro');
  });
  it('sin oferta nuestra', () => {
    const m = motivoPerdidaMp({ adjudicatario: 'X', postulamos: false });
    expect(m.motivo_perdida).toBe('Otro');
    expect(m.motivo_perdida_otro).toBe('Sin oferta nuestra en Mercado Público');
  });
});

describe('compararEstadoMp', () => {
  // 2735-1239-COT26: tres ofertas nuestras, ganó DIPRO con $597.428.
  const perdida = {
    estado_mp: 'Adjudicada',
    adjudicada_a_nosotros: false,
    adjudicatario: 'DIPRO MEDICAL DEVICE SPA',
    monto_nuestro: 253994,
    monto_ganador: 597428,
    montos_nuestros: [253994, 703956, 799585],
    postulamos: true,
  };

  it('cada versión perdida queda «Perdida» con el motivo de SU oferta', () => {
    const v1 = compararEstadoMp('En espera', perdida, { codigo: '2735-1239-COT26-1', total: 703956 });
    expect(v1.sugerencia).toBe('Perdida');
    expect((v1 as any).motivo_perdida).toBe('Precio');
    const v3 = compararEstadoMp('En espera', perdida, { codigo: '2735-1239-COT26-3', total: 253994 });
    expect(v3.sugerencia).toBe('Perdida');
    expect((v3 as any).motivo_perdida).toBe('Otro');
    expect((v3 as any).motivo_perdida_otro).toBe('Adjudicada a DIPRO MEDICAL DEVICE SPA (Mercado Público)');
  });

  it('no toca lo que ya está cerrado', () => {
    expect(compararEstadoMp('Perdida', perdida, { codigo: '2735-1239-COT26', total: 799585 }).discrepancia).toBe(false);
    expect(compararEstadoMp('Descartada', perdida, { codigo: '2735-1239-COT26', total: 799585 }).discrepancia).toBe(false);
  });

  const ganada = {
    estado_mp: 'Adjudicada',
    adjudicada_a_nosotros: true,
    montos_nuestros: [431563, 525447],
    monto_elegido_nuestro: 525447,
  };

  it('ganamos: la versión con la oferta elegida se adjudica y la otra se descarta', () => {
    expect(compararEstadoMp('En espera', ganada, { codigo: '2085-530-COT26-1', total: 525447 }).sugerencia).toBe('Adjudicada');
    const otra = compararEstadoMp('En espera', ganada, { codigo: '2085-530-COT26-3', total: 431563 });
    expect(otra.sugerencia).toBe('Descartada');
    expect(otra.motivo).toContain('Versión no adjudicada');
  });

  it('ganamos con varias ofertas y esta no calza con ninguna: no se adivina', () => {
    const r = compararEstadoMp('En espera', ganada, { codigo: '2085-530-COT26', total: 1 });
    expect(r.discrepancia).toBe(false);
    expect((r as any).nota_decision).toContain('revisar a mano');
  });

  it('ganamos con una sola oferta: la original se adjudica aunque el total se haya movido', () => {
    const una = { estado_mp: 'Adjudicada', adjudicada_a_nosotros: true, montos_nuestros: [321300], monto_elegido_nuestro: 321300 };
    expect(compararEstadoMp('En espera', una, { codigo: '3853-746-COT26', total: 300000 }).sugerencia).toBe('Adjudicada');
    expect(compararEstadoMp('En espera', una, { codigo: '3853-746-COT26', total: 321300 }).sugerencia).toBe('Adjudicada');
  });

  it('licitación ganada sin montos: la original se adjudica, una versión no', () => {
    const lic = { estado_mp: 'Adjudicada', adjudicada_a_nosotros: true };
    expect(compararEstadoMp('En espera', lic, { codigo: '2917-24-LE26', total: 1 }).sugerencia).toBe('Adjudicada');
    expect(compararEstadoMp('En espera', lic, { codigo: '2917-24-LE26-1', total: 1 }).discrepancia).toBe(false);
    expect(compararEstadoMp('Adjudicada', lic, { codigo: '2917-24-LE26', total: 1 }).discrepancia).toBe(false);
  });

  it('desierta o cancelada: Descartada, también las versiones', () => {
    const d = compararEstadoMp('En espera', { estado_mp: 'Desierta' }, { codigo: '2085-530-COT26-1', total: 525447 });
    expect(d.sugerencia).toBe('Descartada');
    expect(compararEstadoMp('Pendiente Aprobación', { estado_mp: 'Cancelada' }, { codigo: '2085-530-COT26' }).sugerencia).toBe('Descartada');
  });

  it('sin desenlace, nada', () => {
    expect(compararEstadoMp('En espera', { estado_mp: 'Cerrada', adjudicada_a_nosotros: null }, { codigo: '362-434-COT26' }).discrepancia).toBe(false);
    expect(compararEstadoMp('En espera', null, {}).discrepancia).toBe(false);
  });
});

/* (2026-12-30) Procesos con cotizaciones hijas: no se adjudican solos. */
describe('procesos con cotizaciones hijas', () => {
  const cot = (id: number, codigo: string, extra: any = {}): any => ({
    id, id_licitacion: codigo, estado: 'En espera', total_con_iva: null, madre_id: null,
    nombre_entidad: 'Hospital X', vendedor_correo: 'vende@a.cl', creado_por: 'vende@a.cl', ...extra,
  });
  const original = cot(1, '2085-530-COT26', { total_con_iva: 431563 });
  const hija = cot(2, '2085-530-COT26-1', { total_con_iva: 525447 });

  it('la familia son las versiones del código y las enlazadas por madre_id', () => {
    const otras = [hija, original, cot(3, '2085-530-COT26 - COTIZACION DIRECTA'), cot(4, '2085-5301-COT26'), cot(5, 'ALTERNATIVA X', { madre_id: 1 }), hija];
    expect(familiaDelProceso(original, otras).map((v) => v.id)).toEqual([2, 5]);
    // Desde la hija enlazada se llega a la madre y a sus hermanas.
    expect(familiaDelProceso(cot(5, 'ALTERNATIVA X', { madre_id: 1 }), [original, hija, cot(6, 'ALTERNATIVA Y', { madre_id: 1 })]).map((v) => v.id)).toEqual([1, 6]);
    expect(familiaDelProceso(cot(9, '1-2-COT26'), [cot(8, 'COT-PART-1')])).toEqual([]);
  });

  it('una versión cancelada o descartada ya no compite', () => {
    expect(versionesEnCompetencia([cot(2, 'a', { estado: 'Cancelada' }), cot(3, 'b', { estado: 'Descartada' }), cot(4, 'c')]).map((v) => v.id)).toEqual([4]);
  });

  it('el aviso nombra a todas y dice cuál calza por monto', () => {
    const a = avisoElegirAdjudicada(original, [hija], { monto: 525447 });
    expect(a.codigo).toBe('2085-530-COT26');
    expect(a.calza).toBe(2);
    expect(a.mensaje).toContain('2085-530-COT26 (#1, $431.563) · 2085-530-COT26-1 (#2, $525.447)');
    expect(a.mensaje).toContain('Por el monto calza 2085-530-COT26-1.');
    const oc = avisoElegirAdjudicada(original, [hija], { oc: '2085-99-AG26' });
    expect(oc.calza).toBeNull();
    expect(oc.mensaje).toContain('emitió la orden de compra 2085-99-AG26');
    // Dos con el mismo monto: no se inventa cuál es.
    expect(avisoElegirAdjudicada(original, [cot(2, '2085-530-COT26-1', { total_con_iva: 431563 })], { monto: 431563 }).calza).toBeNull();
  });

  /* Base simulada: guarda lo que se intenta escribir. */
  function base(filas: any[], avisos: any[] = []) {
    const escrito = { estados: [] as any[], avisos };
    const tabla = (nombre: string) => {
      const f: any = { nombre, cambios: null, filtros: [] as Array<(r: any) => boolean> };
      const datos = () => (nombre === 'licitaciones' ? filas : nombre === 'notificaciones' ? escrito.avisos : []).filter((r) => f.filtros.every((x: any) => x(r)));
      const q: any = {
        select: () => q, limit: () => q, order: () => q, gte: () => q,
        eq: (c: string, v: any) => {
          if (f.cambios) { escrito.estados.push({ id: v, ...f.cambios }); Object.assign(filas.find((r) => r.id === v) || {}, f.cambios); return q; }
          f.filtros.push((r: any) => (c === 'metadata->>proceso' ? r.metadata?.proceso === v : r[c] === v));
          return q;
        },
        in: (c: string, v: any[]) => { f.filtros.push((r: any) => v.includes(r[c])); return q; },
        ilike: (c: string, v: string) => { const t = v.replace(/%/g, '').toUpperCase(); f.filtros.push((r: any) => String(r[c] || '').toUpperCase().includes(t)); return q; },
        or: (t: string) => { const id = Number(t.match(/id\.eq\.(\d+)/)![1]); f.filtros.push((r: any) => r.id === id || r.madre_id === id); return q; },
        maybeSingle: async () => ({ data: datos()[0] || null, error: null }),
        update: (c: any) => { f.cambios = c; return q; },
        insert: async (r: any) => { if (nombre === 'notificaciones') escrito.avisos.push(...(Array.isArray(r) ? r : [r])); return { error: null }; },
        then: (ok: any, mal: any) => Promise.resolve({ data: f.cambios ? null : datos(), error: null }).then(ok, mal),
      };
      return q;
    };
    const supabase: any = { getClient: () => ({ from: tabla }) };
    return { escrito, supabase, servicio: new MpAdjudicacionesService(supabase) };
  }
  const cron = (b: any) => new MpEstadosCron(
    b.supabase, { aplicarEstadoMp: (body: any, email: string) => b.servicio.aplicarEstado(body, email) } as any,
    {} as any, {} as any, b.servicio, {} as any,
  );
  const ganada = (id: number, sugerencia: string) => ({
    id, estado_mp: 'Adjudicada', adjudicada_a_nosotros: true, discrepancia: true, sugerencia, motivo: 'x', monto_elegido_nuestro: 525447,
  });

  it('con hijas no cambia ningún estado y avisa UNA vez, aunque se revisen todas a la vez', async () => {
    const b = base([{ ...original }, { ...hija }]);
    const c = cron(b);
    const r = await Promise.all([c.aplicarYNotificar([ganada(1, 'Descartada')]), c.aplicarYNotificar([ganada(2, 'Adjudicada')])]);
    expect(r).toEqual([0, 0]);
    expect(b.escrito.estados).toEqual([]);
    expect(b.escrito.avisos).toHaveLength(1);
    expect(b.escrito.avisos[0]).toMatchObject({ user_email: 'vende@a.cl', tipo: 'mp_elegir_adjudicada', link: '/listar?buscar=2085-530-COT26' });
    expect(b.escrito.avisos[0].metadata).toMatchObject({ licitacion_ids: [1, 2], calza: 2 });
    // Otra instancia del robot (tras reiniciar) tampoco lo repite.
    await cron({ ...b, servicio: new MpAdjudicacionesService(b.supabase) }).aplicarYNotificar([ganada(1, 'Adjudicada')]);
    expect(b.escrito.avisos).toHaveLength(1);
    // Aparece la orden de compra: ahora sí hay algo nuevo que decir, también una vez.
    await b.servicio.frenarPorHijas(1, { oc: '2085-99-AG26', monto: 525447 });
    await b.servicio.frenarPorHijas(2, { oc: '2085-99-AG26', monto: 525447 });
    expect(b.escrito.avisos).toHaveLength(2);
  });

  it('sin hijas (o con la hija descartada) se adjudica sola, como siempre', async () => {
    for (const filas of [[{ ...original }], [{ ...original }, { ...hija, estado: 'Descartada' }]]) {
      const b = base(filas);
      expect(await cron(b).aplicarYNotificar([ganada(1, 'Adjudicada')])).toBe(1);
      expect(b.escrito.estados[0]).toMatchObject({ id: 1, estado: 'Adjudicada' });
      expect(b.escrito.avisos.map((a) => a.tipo)).toEqual(['mp_estado_auto']);
    }
  });

  it('perdida: vale para todas las versiones y sigue siendo automática', async () => {
    const b = base([{ ...original }, { ...hija }]);
    const fila = { id: 1, estado_mp: 'Adjudicada', adjudicada_a_nosotros: false, discrepancia: true, sugerencia: 'Perdida', motivo: 'x' };
    expect(await cron(b).aplicarYNotificar([fila])).toBe(1);
    expect(b.escrito.estados[0]).toMatchObject({ id: 1, estado: 'Perdida' });
  });

  it('la orden de compra que carga una persona sí adjudica esa cotización', async () => {
    const b = base([{ ...original }, { ...hija }]);
    const r = await b.servicio.porOrdenCargada(2, { numero: '2085-99-AG26', fecha: '2026-12-29' }, 'x');
    expect(r).toEqual({ adjudicada: true, descartadas: [1] });
  });
});
