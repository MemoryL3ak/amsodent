import { DIAS_ENLACE_PARADA, firmarEnlaceParada, leerEnlaceParada } from './enlace-parada';

/* (2026-12-18) El enlace al PDF de productos de una parada va en el PDF de la
   ruta y se abre sin sesión: solo vale el que firmó el servidor, y por 30 días. */
describe('enlace de la parada', () => {
  const VIAJE = '3f2b8c1e-7a4d-4e9b-9c11-0a1b2c3d4e5f';
  const CLAVE = 'clave-del-servidor';
  const AHORA = Date.UTC(2026, 11, 18, 12);

  it('devuelve el viaje que firmó', () => {
    const t = firmarEnlaceParada(VIAJE, CLAVE, AHORA);
    expect(t).toMatch(/^[0-9a-z]+$/);
    expect(leerEnlaceParada(t, CLAVE, AHORA)).toBe(VIAJE);
    expect(leerEnlaceParada(t.toUpperCase(), CLAVE, AHORA)).toBe(VIAJE);
  });

  it('no acepta un enlace con otro viaje, otra firma u otra clave', () => {
    const t = firmarEnlaceParada(VIAJE, CLAVE, AHORA);
    const otroViaje = `${t[0] === 'a' ? 'b' : 'a'}${t.slice(1)}`;
    const otraFirma = `${t.slice(0, 40)}${t[40] === '0' ? '1' : '0'}${t.slice(41)}`;
    expect(leerEnlaceParada(otroViaje, CLAVE, AHORA)).toBeNull();
    expect(leerEnlaceParada(otraFirma, CLAVE, AHORA)).toBeNull();
    expect(leerEnlaceParada(t, 'otra-clave', AHORA)).toBeNull();
  });

  it('vence a los 30 días y no deja alargar el plazo', () => {
    const t = firmarEnlaceParada(VIAJE, CLAVE, AHORA);
    const dia = 86400 * 1000;
    expect(leerEnlaceParada(t, CLAVE, AHORA + (DIAS_ENLACE_PARADA - 1) * dia)).toBe(VIAJE);
    expect(leerEnlaceParada(t, CLAVE, AHORA + (DIAS_ENLACE_PARADA + 1) * dia)).toBeNull();
    const masPlazo = `${t.slice(0, 64)}zzzzzzz`;
    expect(leerEnlaceParada(masPlazo, CLAVE, AHORA)).toBeNull();
  });

  it('rechaza lo mal formado', () => {
    for (const x of ['', null, undefined, 'abc', '../../etc', `${'g'.repeat(64)}abc`, 'a'.repeat(64)]) {
      expect(leerEnlaceParada(x, CLAVE, AHORA)).toBeNull();
    }
    expect(leerEnlaceParada(firmarEnlaceParada(VIAJE, CLAVE, AHORA), '', AHORA)).toBeNull();
    expect(() => firmarEnlaceParada('no-es-un-viaje', CLAVE, AHORA)).toThrow();
  });
});
