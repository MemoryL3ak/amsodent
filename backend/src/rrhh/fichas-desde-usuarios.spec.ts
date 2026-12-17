import { partirNombre, planFichasDesdeUsuarios } from './fichas-desde-usuarios';

describe('partirNombre', () => {
  it('separa nombre y apellidos', () => {
    expect(partirNombre('Benjamín Araya', 'x@y.cl')).toEqual({ nombre: 'Benjamín', apellidos: 'Araya' });
    expect(partirNombre('Nayadeht Pérez González', 'x@y.cl')).toEqual({ nombre: 'Nayadeht', apellidos: 'Pérez González' });
    expect(partirNombre('Juan Pablo Pérez Soto', 'x@y.cl')).toEqual({ nombre: 'Juan Pablo', apellidos: 'Pérez Soto' });
  });

  it('usa el correo cuando el perfil no trae nombre', () => {
    expect(partirNombre(null, 'jer.alarcon@amsodentmedical.cl')).toEqual({ nombre: 'Jer', apellidos: 'Alarcon' });
    expect(partirNombre('  ', 'fema11122@gmail.com')).toEqual({ nombre: 'Fema11122', apellidos: null });
    expect(partirNombre('', '')).toEqual({ nombre: 'Sin nombre', apellidos: null });
  });
});

describe('planFichasDesdeUsuarios', () => {
  const accionDe = (plan: any[], email: string) => plan.find((f) => f.email === email);

  it('crea la ficha de quien no tiene y respeta la que ya existe', () => {
    const plan = planFichasDesdeUsuarios(
      [
        { email: 'Sandy.Martinez@amsodentmedical.cl', nombre: 'Sandy Martinez', rol: 'ventas', firma_cargo: 'Ejecutiva de Ventas' },
        { email: 'ruth@amsodentmedical.cl', nombre: 'Ruth Fernandez', rol: 'jefe_ventas_especial' },
      ],
      [{ id: 7, email: 'RUTH@amsodentmedical.cl', nombre: 'Ruth', apellidos: 'Fernandez' }],
    );
    expect(accionDe(plan, 'sandy.martinez@amsodentmedical.cl')).toMatchObject({
      accion: 'crear', nombre: 'Sandy', apellidos: 'Martinez', cargo: 'Ejecutiva de Ventas', ficha_id: null,
    });
    expect(accionDe(plan, 'ruth@amsodentmedical.cl')).toMatchObject({ accion: 'ya_tiene', ficha_id: 7 });
  });

  it('enlaza la ficha sin correo que lleva el mismo nombre, sin duplicar a la persona', () => {
    const plan = planFichasDesdeUsuarios(
      [
        { email: 'beroiza.ariel@gmail.com', nombre: 'Ariel Beroiza', rol: 'admin' },
        { email: 'ariel.unnamed@gmail.com', nombre: 'Ariel', rol: 'ventas_especial' },
      ],
      [{ id: 1, email: null, nombre: 'Ariel Beroiza Valenzuela', apellidos: null }],
    );
    expect(accionDe(plan, 'beroiza.ariel@gmail.com')).toMatchObject({
      accion: 'enlazar', ficha_id: 1, ficha_nombre: 'Ariel Beroiza Valenzuela',
    });
    // Un nombre de una sola palabra no alcanza para enlazar.
    expect(accionDe(plan, 'ariel.unnamed@gmail.com')).toMatchObject({ accion: 'crear', ficha_id: null });
  });

  it('no enlaza cuando la coincidencia es ambigua', () => {
    // Dos usuarios calzan con la misma ficha.
    const dosUsuarios = planFichasDesdeUsuarios(
      [
        { email: 'a@x.cl', nombre: 'Jeremías Alarcón' },
        { email: 'b@x.cl', nombre: 'Jeremias Alarcon' },
      ],
      [{ id: 3, email: null, nombre: 'Jeremías', apellidos: 'Alarcón Zúñiga' }],
    );
    expect(dosUsuarios.map((f) => f.accion)).toEqual(['crear', 'crear']);

    // Un usuario calza con dos fichas.
    const dosFichas = planFichasDesdeUsuarios(
      [{ email: 'a@x.cl', nombre: 'Camila Diaz' }],
      [
        { id: 4, email: null, nombre: 'Camila', apellidos: 'Diaz Rojas' },
        { id: 5, email: null, nombre: 'Camila', apellidos: 'Diaz Soto' },
      ],
    );
    expect(dosFichas[0]).toMatchObject({ accion: 'crear', ficha_id: null });
  });

  it('ignora usuarios sin correo o repetidos y marca los bloqueados', () => {
    const plan = planFichasDesdeUsuarios(
      [
        { email: '', nombre: 'Fantasma' },
        { email: 'eva@x.cl', nombre: 'Eva Machuca', bloqueado: true },
        { email: 'EVA@x.cl', nombre: 'Eva Machuca' },
      ],
      [],
    );
    expect(plan).toHaveLength(1);
    expect(plan[0]).toMatchObject({ email: 'eva@x.cl', accion: 'crear', bloqueado: true });
  });

  it('ordena: primero lo que falta crear, al final lo que ya tiene ficha', () => {
    const plan = planFichasDesdeUsuarios(
      [
        { email: 'z@x.cl', nombre: 'Zoe Ya' },
        { email: 'b@x.cl', nombre: 'Bruno Nuevo' },
        { email: 'a@x.cl', nombre: 'Ana Nueva' },
      ],
      [{ id: 9, email: 'z@x.cl', nombre: 'Zoe', apellidos: 'Ya' }],
    );
    expect(plan.map((f) => f.email)).toEqual(['a@x.cl', 'b@x.cl', 'z@x.cl']);
  });
});
