import { PAUSA_CUOTA_MS, pausaPorCuota } from './mp-robot.service';

/* (2026-12-10) Una «cuota agotada» ya no pausa al robot hasta la medianoche:
   30 minutos y vuelve a probar. */
describe('pausaPorCuota', () => {
  const ahora = Date.UTC(2026, 11, 10, 12, 1, 34); // 09:01 de Chile
  it('pausa 30 minutos, no hasta la madrugada', () => {
    const madrugada = Date.UTC(2026, 11, 11, 3, 5); // 00:05 de Chile
    expect(pausaPorCuota(ahora, madrugada)).toBe(ahora + PAUSA_CUOTA_MS);
  });
  it('nunca pasa de la madrugada, cuando la cuota se renueva', () => {
    const madrugada = ahora + 10 * 60_000;
    expect(pausaPorCuota(ahora, madrugada)).toBe(madrugada);
  });
});
