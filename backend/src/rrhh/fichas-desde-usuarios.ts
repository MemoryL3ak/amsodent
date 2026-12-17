/* ============================================================================
   Fichas de RR.HH. desde los usuarios del sistema — lógica pura
   ----------------------------------------------------------------------------
   Los módulos de RR.HH. (Evaluación 360°, liquidaciones, asistencia) trabajan
   sobre `rrhh_empleados`, no sobre `profiles`. Quien tiene cuenta pero no
   ficha no aparece en ninguno. Este plan dice, por cada usuario, qué hace
   falta para que aparezca:

   · ya_tiene → existe una ficha con su correo; no se toca.
   · enlazar  → existe una ficha SIN correo con su mismo nombre; solo se le
                pone el correo (evita duplicar a la persona).
   · crear    → no hay ficha; se crea con nombre, correo y cargo de la firma.

   Nunca borra ni pisa datos de una ficha existente.
============================================================================ */

export type UsuarioSistema = {
  email?: string | null;
  nombre?: string | null;
  rol?: string | null;
  firma_cargo?: string | null;
  bloqueado?: boolean | null;
};

export type FichaExistente = {
  id: number;
  email?: string | null;
  nombre?: string | null;
  apellidos?: string | null;
};

export type FilaPlan = {
  email: string;
  nombre: string;
  apellidos: string | null;
  cargo: string | null;
  rol: string | null;
  bloqueado: boolean;
  accion: 'crear' | 'enlazar' | 'ya_tiene';
  ficha_id: number | null;
  ficha_nombre: string | null;
};

const sinTildes = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '');

const palabras = (s: any): string[] =>
  sinTildes(String(s ?? '').toLowerCase())
    .split(/[^a-z0-9ñ]+/)
    .filter(Boolean);

const capitalizar = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

// «Benjamín Araya» → nombre «Benjamín», apellidos «Araya». Con cuatro o más
// palabras se asume nombre compuesto («Juan Pablo Pérez Soto»). Sin nombre en
// el perfil se arma desde el correo («jer.alarcon@…» → «Jer Alarcon»).
export function partirNombre(nombre: any, email: string): { nombre: string; apellidos: string | null } {
  let partes = String(nombre ?? '').trim().split(/\s+/).filter(Boolean);
  if (partes.length === 0) {
    partes = String(email || '')
      .split('@')[0]
      .split(/[._\-+]+/)
      .filter((p) => p && !/^\d+$/.test(p))
      .map(capitalizar);
  }
  if (partes.length === 0) return { nombre: 'Sin nombre', apellidos: null };
  const corte = partes.length >= 4 ? 2 : 1;
  return {
    nombre: partes.slice(0, corte).join(' '),
    apellidos: partes.slice(corte).join(' ') || null,
  };
}

export function planFichasDesdeUsuarios(usuarios: UsuarioSistema[], fichas: FichaExistente[]): FilaPlan[] {
  const porCorreo = new Map<string, FichaExistente>();
  for (const f of fichas) {
    const c = String(f.email || '').trim().toLowerCase();
    if (c) porCorreo.set(c, f);
  }
  const sinCorreo = fichas.filter((f) => !String(f.email || '').trim());

  // Usuarios únicos por correo, en minúscula.
  const vistos = new Set<string>();
  const unicos: (UsuarioSistema & { email: string })[] = [];
  for (const u of usuarios) {
    const email = String(u?.email || '').trim().toLowerCase();
    if (!email || vistos.has(email)) continue;
    vistos.add(email);
    unicos.push({ ...u, email });
  }

  // Coincidencia por nombre con fichas sin correo: el usuario debe traer al
  // menos dos palabras y todas deben estar en la ficha («Ariel Beroiza» calza
  // con «Ariel Beroiza Valenzuela»; «Ariel» a secas no enlaza con nadie).
  const candidatas = new Map<string, FichaExistente[]>();
  const pretendientes = new Map<number, number>();
  for (const u of unicos) {
    if (porCorreo.has(u.email)) continue;
    const pu = palabras(u.nombre);
    if (pu.length < 2) continue;
    const calzan = sinCorreo.filter((f) => {
      const pf = new Set(palabras(`${f.nombre || ''} ${f.apellidos || ''}`));
      return pu.every((p) => pf.has(p));
    });
    candidatas.set(u.email, calzan);
    for (const f of calzan) pretendientes.set(f.id, (pretendientes.get(f.id) || 0) + 1);
  }

  const plan: FilaPlan[] = unicos.map((u) => {
    const partido = partirNombre(u.nombre, u.email);
    const base = {
      email: u.email,
      nombre: partido.nombre,
      apellidos: partido.apellidos,
      cargo: String(u.firma_cargo || '').trim() || null,
      rol: String(u.rol || '').trim() || null,
      bloqueado: u.bloqueado === true,
    };
    const propia = porCorreo.get(u.email);
    if (propia) {
      return { ...base, accion: 'ya_tiene' as const, ficha_id: propia.id, ficha_nombre: nombreFicha(propia) };
    }
    // Solo se enlaza si la coincidencia es inequívoca en los dos sentidos.
    const calzan = candidatas.get(u.email) || [];
    if (calzan.length === 1 && pretendientes.get(calzan[0].id) === 1) {
      return { ...base, accion: 'enlazar' as const, ficha_id: calzan[0].id, ficha_nombre: nombreFicha(calzan[0]) };
    }
    return { ...base, accion: 'crear' as const, ficha_id: null, ficha_nombre: null };
  });

  const orden = { crear: 0, enlazar: 1, ya_tiene: 2 };
  return plan.sort(
    (a, b) => orden[a.accion] - orden[b.accion] || `${a.nombre} ${a.apellidos || ''}`.localeCompare(`${b.nombre} ${b.apellidos || ''}`, 'es'),
  );
}

function nombreFicha(f: FichaExistente): string {
  return `${f.nombre || ''} ${f.apellidos || ''}`.trim() || `Ficha ${f.id}`;
}
