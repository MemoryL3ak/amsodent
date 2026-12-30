import { Injectable, BadRequestException, ForbiddenException, NotFoundException, Optional } from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';
import { esSoloCalendario } from '../auth/solo-calendario';
import { BsaleClientesService, normalizarGiros, ResultadoGirosBsale } from '../bsale/bsale-clientes.service';

/* (2026-10-16) Pedido de Ariel: "la condición de pago 30 días solamente la
   puede habilitar el rol admin" (antes solo valía para particulares y solo en
   la pantalla). Las condiciones son selección múltiple ("30 días, Contado"). */
const sinTilde = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();
const partesCondicion = (v: any) => String(v ?? '').split(/[,;/]/).map((p) => p.trim()).filter(Boolean);
const tiene30 = (v: any) => partesCondicion(v).some((p) => sinTilde(p) === '30 dias');

@Injectable()
export class ClientesService {
  constructor(
    private supabase: SupabaseService,
    // Opcional para que las pruebas puedan crear el servicio sin Bsale.
    @Optional() private bsaleClientes?: BsaleClientesService,
  ) {}

  /* (2026-10-23) Varios giros por cliente. El cuerpo puede traer `giros`
     (lista, desde la ficha) o `giro` (texto, como lo manda la cotización al
     crear el cliente): quedan limpios en `giros` (sin vacíos ni repetidos,
     máximo 6). Devuelve si el cuerpo traía giros. */
  private static girosDelCuerpo(fila: Record<string, any>): boolean {
    const trae = 'giros' in fila || 'giro' in fila;
    if (!trae) return false;
    const previos = Array.isArray(fila.giros) ? fila.giros : typeof fila.giros === 'string' ? [fila.giros] : [];
    fila.giros = normalizarGiros([...previos, ...(fila.giro != null ? [fila.giro] : [])]);
    delete fila.giro;
    return true;
  }

  // ¿El error es que la columna `giros` (migración 20261023) aún no existe?
  private static faltaColumnaGiros(error: any): boolean {
    const msg = [error?.message, error?.details, error?.hint].filter(Boolean).join(' ').toLowerCase();
    return msg.includes('giros');
  }

  /* (2026-11-27) Quién creó el cliente: el correo de la sesión, en minúscula
     (como `vendedor_asignado` y `licitaciones.creado_por`). */
  static correoCreador(email: any): string | null {
    const e = String(email ?? '').trim().toLowerCase();
    return e || null;
  }

  // ¿El error es que la columna `creado_por` (migración 20261127) aún no existe?
  static faltaColumnaCreadoPor(error: any): boolean {
    const msg = [error?.message, error?.details, error?.hint].filter(Boolean).join(' ').toLowerCase();
    return msg.includes('creado_por');
  }

  /* Los giros de la ficha van también a Bsale (su único campo `activity`), si
     el RUT ya existe allá. Nunca frena el guardado: devuelve qué pasó. */
  private async girosABsale(rut: any, giros: string[]): Promise<ResultadoGirosBsale | null> {
    if (!this.bsaleClientes) return null;
    try {
      return await this.bsaleClientes.sincronizarGiros(rut, giros);
    } catch (e: any) {
      return { estado: 'error', mensaje: String(e?.message || e).slice(0, 200) };
    }
  }

  private async esAdmin(userId?: string | null): Promise<boolean> {
    if (!userId) return false;
    const { data } = await this.supabase.getClient().from('profiles').select('rol').eq('id', userId).maybeSingle();
    const rol = String((data as any)?.rol || '').trim().toLowerCase();
    return rol === 'admin' || rol === 'administrador';
  }

  async findAll(rut?: string, nombre?: string) {
    // Con ?rut= (o ?nombre=) devuelve SOLO ese cliente (objeto o null), para
    // autocompletar/verificar sin traer el listado completo. Hay RUT
    // duplicados en la tabla (ej. clientes de prueba), así que NO usamos
    // maybeSingle(): devolvemos el más antiguo.
    if (rut && String(rut).trim()) {
      const { data, error } = await this.supabase
        .getClient()
        .from('clientes')
        .select('*')
        .eq('rut', String(rut).trim())
        .order('id', { ascending: true })
        .limit(1);
      if (error) throw new BadRequestException(error.message);
      return data?.[0] ?? null;
    }

    if (nombre && String(nombre).trim()) {
      // Coincidencia exacta case-insensitive; se escapan los comodines de
      // ilike (% y _) para que un nombre con esos caracteres no haga match
      // parcial con otro cliente.
      const patron = String(nombre).trim().replace(/[%_]/g, '\\$&');
      const { data, error } = await this.supabase
        .getClient()
        .from('clientes')
        .select('*')
        .ilike('nombre', patron)
        .order('id', { ascending: true })
        .limit(1);
      if (error) throw new BadRequestException(error.message);
      return data?.[0] ?? null;
    }

    const { data, error } = await this.supabase
      .getClient()
      .from('clientes')
      .select('*')
      .range(0, 20000)
      .order('id', { ascending: true });

    if (error) throw new BadRequestException(error.message);
    return data;
  }

  /* ── Cartera de clientes (2026-10-01) ──────────────────────────────────
     El vendedor de un cliente se cambiaba de a uno, entrando a editar cada
     ficha. Con 779 de 878 clientes sin vendedor, así no se ordena nunca.
     Esto alimenta la pantalla de asignación en masa.

     Además de los datos del cliente devuelve QUIÉN LE COTIZA: los vendedores
     que le han hecho cotizaciones, del que más al que menos. Es la pista que
     permite repartir con criterio ("todos los que atiende Sandy → a Sandy")
     en vez de asignar a ciegas. Las cotizaciones se cruzan por RUT. */
  async cartera() {
    const client = this.supabase.getClient();
    const todo = async (tabla: string, cols: string) => {
      const filas: any[] = [];
      for (let desde = 0; ; desde += 1000) {
        const { data, error } = await client
          .from(tabla)
          .select(cols)
          .order('id', { ascending: true })
          .range(desde, desde + 999);
        if (error) throw new BadRequestException(error.message);
        filas.push(...(data || []));
        if (!data || data.length < 1000) break;
      }
      return filas;
    };
    const rutPlano = (v: any) => String(v || '').replace(/[.\-\s]/g, '').toUpperCase();

    const [clientes, cotizaciones] = await Promise.all([
      todo('clientes', 'id, rut, nombre, tipo_cliente, region, comuna, vendedor_asignado, transitorio'),
      todo('licitaciones', 'id, rut_entidad, creado_por, created_at'),
    ]);

    // rut → vendedor → { n, ultima }
    const porRut = new Map<string, Map<string, { n: number; ultima: string }>>();
    for (const l of cotizaciones) {
      const rut = rutPlano(l.rut_entidad);
      const vend = String(l.creado_por || '').trim().toLowerCase();
      if (!rut || !vend) continue;
      if (!porRut.has(rut)) porRut.set(rut, new Map());
      const m = porRut.get(rut)!;
      const prev = m.get(vend) || { n: 0, ultima: '' };
      const fecha = String(l.created_at || '');
      m.set(vend, { n: prev.n + 1, ultima: fecha > prev.ultima ? fecha : prev.ultima });
    }

    return clientes.map((cli: any) => {
      const m = porRut.get(rutPlano(cli.rut));
      const cotiza = m
        ? [...m.entries()]
            .map(([email, v]) => ({ email, n: v.n, ultima: v.ultima || null }))
            // El que más le ha cotizado; a igual cantidad, el más reciente.
            .sort((a, b) => b.n - a.n || String(b.ultima).localeCompare(String(a.ultima)))
        : [];
      return {
        id: cli.id,
        rut: String(cli.rut || '').trim(),
        nombre: String(cli.nombre || '').trim(),
        tipo_cliente: cli.tipo_cliente || null,
        region: String(cli.region || '').trim(),
        comuna: String(cli.comuna || '').trim(),
        transitorio: cli.transitorio === true,
        vendedor_asignado: String(cli.vendedor_asignado || '').trim().toLowerCase() || null,
        cotizaciones: cotiza.reduce((acc, x) => acc + x.n, 0),
        cotiza: cotiza.slice(0, 3),
      };
    });
  }

  /* Asigna (o quita, con vendedor = null) el vendedor de VARIOS clientes de
     una vez. El vendedor tiene que ser un usuario real y no bloqueado: un
     correo mal escrito dejaría a esos clientes en la cartera de nadie, sin
     que se note, porque "Mis clientes" compara por correo exacto. */
  async asignarCartera(idsCrudos: any, vendedorCrudo: any) {
    const client = this.supabase.getClient();
    const ids = [...new Set((Array.isArray(idsCrudos) ? idsCrudos : []).map((x) => String(x || '').trim()).filter(Boolean))];
    if (ids.length === 0) throw new BadRequestException('No hay clientes seleccionados.');
    if (ids.length > 5000) throw new BadRequestException('Demasiados clientes en una sola asignación.');

    const vendedor = String(vendedorCrudo || '').trim().toLowerCase() || null;
    let nombre: string | null = null;
    if (vendedor) {
      const { data: perfil, error } = await client
        .from('profiles')
        .select('*')
        .ilike('email', vendedor.replace(/[%_]/g, '\\$&'))
        .limit(1);
      if (error) throw new BadRequestException(error.message);
      const p = (perfil || [])[0];
      if (!p) throw new BadRequestException(`No existe un usuario con el correo ${vendedor}.`);
      if (p.bloqueado === true) {
        throw new BadRequestException(`${p.nombre || vendedor} está bloqueado: no se le puede asignar cartera.`);
      }
      if (esSoloCalendario(p.rol)) {
        throw new BadRequestException(`${p.nombre || vendedor} solo entra al calendario audiovisual: no se le puede asignar cartera.`);
      }
      nombre = String(p.nombre || '').trim() || vendedor;
    }

    let actualizados = 0;
    for (let i = 0; i < ids.length; i += 200) {
      const lote = ids.slice(i, i + 200);
      const { data, error } = await client
        .from('clientes')
        .update({ vendedor_asignado: vendedor })
        .in('id', lote)
        .select('id');
      if (error) throw new BadRequestException(error.message);
      actualizados += (data || []).length;
    }
    return { ok: true, actualizados, vendedor, vendedor_nombre: nombre };
  }

  async findOne(id: string | number) {
    const { data, error } = await this.supabase
      .getClient()
      .from('clientes')
      .select('*')
      .eq('id', id)
      .single();

    if (error) throw new NotFoundException('Cliente no encontrado');
    return data;
  }

  async create(
    body: {
      rut: string;
      nombre: string;
      departamento?: string;
      municipalidad?: string;
      region: string;
      comuna: string;
      direccion: string;
      contacto: string;
      email: string;
      telefono?: string;
      condiciones_venta?: string;
      tipo_cliente?: 'Cliente Particular' | 'Entidad Pública' | null;
      vendedor_asignado?: string | null;
      giros?: string[];
      giro?: string | null;
    },
    creadorEmail?: string,
    creadorId?: string | null,
  ) {
    const fila: Record<string, any> = { ...body };
    const traeGiros = ClientesService.girosDelCuerpo(fila);
    // Quien no es admin no habilita "30 días": el cliente se crea con lo demás (o "Contado").
    // Pasa también con el cliente que se crea solo al guardar una cotización.
    if (tiene30(fila.condiciones_venta) && !(await this.esAdmin(creadorId))) {
      const resto = partesCondicion(fila.condiciones_venta).filter((p) => sinTilde(p) !== '30 dias');
      fila.condiciones_venta = resto.length ? resto.join(', ') : 'Contado';
    }
    // El cliente particular queda anexado a un vendedor: por defecto, el que lo
    // crea (email de la sesión), si el formulario no envió uno. Se guarda el
    // email en minúscula para que "Mis clientes" (que filtra por email) lo reconozca.
    if (body?.tipo_cliente === 'Cliente Particular') {
      const asignado = (body?.vendedor_asignado || creadorEmail || '').toString().trim().toLowerCase();
      fila.vendedor_asignado = asignado || null;
    }
    // (2026-11-27) Queda registrado quién lo creó: siempre la sesión, nunca lo
    // que venga en el cuerpo.
    fila.creado_por = ClientesService.correoCreador(creadorEmail);
    const insertar = (f: Record<string, any>) => this.supabase.getClient().from('clientes').insert([f]).select().single();
    let { data, error } = await insertar(fila);
    // Tolera que la columna `creado_por` (migración 20261127) aún no esté aplicada.
    if (error && ClientesService.faltaColumnaCreadoPor(error)) {
      delete fila.creado_por;
      ({ data, error } = await insertar(fila));
    }
    // Tolera que la columna `giros` (migración 20261023) aún no esté aplicada.
    if (error && traeGiros && ClientesService.faltaColumnaGiros(error)) {
      const sinGiros = { ...fila };
      delete sinGiros.giros;
      ({ data, error } = await insertar(sinGiros));
    }
    if (error) throw new BadRequestException(error.message);
    // Los giros van también a Bsale cuando el cliente ya existe allá.
    if (traeGiros && fila.giros.length) {
      const bsale = await this.girosABsale(fila.rut, fila.giros);
      if (bsale) return { ...(data as any), bsale };
    }
    return data;
  }

  // Creación rápida desde la bitácora de actividades. Permite registrar un
  // cliente con datos mínimos (solo el nombre). Si no trae RUT se marca como
  // "transitorio" (a completar luego); con RUT se considera un cliente normal.
  // Tolera que la columna `transitorio` aún no esté migrada (error 42703).
  async crearRapido(
    body: {
      nombre: string;
      rut?: string;
      email?: string;
      telefono?: string;
      contacto?: string;
      region?: string;
      comuna?: string;
      direccion?: string;
      oficina?: string;
      tipo_cliente?: 'Cliente Particular' | 'Entidad Pública' | null;
      vendedor_asignado?: string | null;
    },
    creadorEmail?: string,
  ) {
    const nombre = (body?.nombre || '').trim();
    if (!nombre) throw new BadRequestException('El nombre es obligatorio.');
    const rut = (body?.rut || '').trim();
    // Cliente "transitorio" cuando faltan los datos clave (sin RUT). Con RUT y
    // datos de contacto se considera un cliente final/activo.
    const transitorio = !rut;
    const esParticular = body?.tipo_cliente === 'Cliente Particular';
    const fila: Record<string, any> = {
      nombre,
      rut,
      email: (body?.email || '').trim(),
      telefono: (body?.telefono || '').trim(),
      contacto: (body?.contacto || '').trim(),
      region: (body?.region || '').trim(),
      comuna: (body?.comuna || '').trim(),
      direccion: (body?.direccion || '').trim(),
      oficina: (body?.oficina || '').trim(),
      tipo_cliente: body?.tipo_cliente || null,
      transitorio,
    };
    // El cliente particular queda anexado a un vendedor: por defecto, el que lo
    // crea (email de la sesión). Se guarda el email, igual que en "Crear cliente".
    if (esParticular) {
      const asignado = (body?.vendedor_asignado || creadorEmail || '').toString().trim().toLowerCase();
      if (asignado) fila.vendedor_asignado = asignado;
    }
    // (2026-11-27) Queda registrado quién lo creó (la sesión).
    const creador = ClientesService.correoCreador(creadorEmail);
    if (creador) fila.creado_por = creador;
    const intentar = (f: Record<string, any>) =>
      this.supabase.getClient().from('clientes').insert([f]).select().single();
    // Tolera columnas aún no migradas (creado_por / transitorio / oficina /
    // vendedor_asignado): si el error indica que una columna no existe, se
    // quita y se reintenta. `creado_por` va primero: el error de PostgREST
    // nombra la columna que falta.
    const OPCIONALES = ['creado_por', 'oficina', 'transitorio', 'vendedor_asignado'];
    let intento = await intentar(fila);
    let data = intento.data;
    let error = intento.error;
    for (let i = 0; error && i < OPCIONALES.length; i++) {
      const msg = [error.message, (error as any).details, (error as any).hint, (error as any).code]
        .filter(Boolean).join(' ').toLowerCase();
      const col = OPCIONALES.find((c) => c in fila && (msg.includes(c) || msg.includes('42703')));
      if (!col) break;
      delete fila[col];
      ({ data, error } = await intentar(fila));
    }
    if (error) throw new BadRequestException(error.message);
    return data;
  }

  async update(id: string | number, body: Record<string, any>, userId?: string | null) {
    const patch: Record<string, any> = { ...body };
    // (2026-11-27) Quién creó el cliente no se edita: se ignora si viene.
    delete patch.creado_por;
    // Giros (2026-10-23): se guardan limpios y, si cambiaron, van a Bsale.
    const traeGiros = ClientesService.girosDelCuerpo(patch);
    let girosAntes: string[] = [];
    let rutAntes = '';
    if (traeGiros) {
      const { data: previo } = await this.supabase.getClient().from('clientes').select('rut, giros').eq('id', id).maybeSingle();
      girosAntes = normalizarGiros(Array.isArray((previo as any)?.giros) ? (previo as any).giros : []);
      rutAntes = String((previo as any)?.rut || '');
    }
    // "30 días" solo lo habilita el admin; si el cliente ya lo tenía, se respeta.
    if ('condiciones_venta' in patch && tiene30(patch.condiciones_venta) && !(await this.esAdmin(userId))) {
      const { data: actual } = await this.supabase.getClient().from('clientes').select('condiciones_venta').eq('id', id).maybeSingle();
      if (!tiene30((actual as any)?.condiciones_venta)) {
        throw new ForbiddenException('Solo el administrador puede habilitar la condición de pago «30 días».');
      }
    }
    // Al completar el RUT, un cliente transitorio pasa a ser cliente normal.
    if (patch.transitorio === undefined && typeof patch.rut === 'string' && patch.rut.trim()) {
      patch.transitorio = false;
    }
    const intentar = (p: Record<string, any>) =>
      this.supabase
        .getClient()
        .from('clientes')
        .update(p)
        .eq('id', id)
        .select()
        .single();
    let { data, error } = await intentar(patch);
    // Tolera que la columna `transitorio` aún no esté migrada (error 42703).
    if (error) {
      const msg = [error.message, (error as any).details, (error as any).hint, (error as any).code]
        .filter(Boolean).join(' ').toLowerCase();
      // Además de `transitorio`, tolera las columnas de crédito del portal
      // (migración 20260916) mientras no estén aplicadas.
      if (msg.includes('credito_habilitado') || msg.includes('credito_monto') || msg.includes('credito_dias')) {
        const limpio = { ...patch };
        delete limpio.credito_habilitado;
        delete limpio.credito_monto;
        delete limpio.credito_dias;
        ({ data, error } = await intentar(limpio));
      } else if (traeGiros && ClientesService.faltaColumnaGiros(error)) {
        // Columna `giros` (migración 20261023) aún no aplicada: se guarda lo demás.
        const limpio = { ...patch };
        delete limpio.giros;
        ({ data, error } = await intentar(limpio));
      } else if (msg.includes('transitorio') || msg.includes('42703')) {
        const limpio = { ...patch };
        delete limpio.transitorio;
        ({ data, error } = await intentar(limpio));
      }
    }
    if (error) throw new BadRequestException(error.message);
    // Giros distintos a los que tenía: van a Bsale (si el cliente ya está allá).
    // El resultado viaja en `bsale` para mostrarlo; no frena nada.
    if (traeGiros && patch.giros.length && JSON.stringify(patch.giros) !== JSON.stringify(girosAntes)) {
      const bsale = await this.girosABsale((data as any)?.rut || patch.rut || rutAntes, patch.giros);
      if (bsale) return { ...(data as any), bsale };
    }
    return data;
  }

  async remove(id: string | number) {
    const { error } = await this.supabase
      .getClient()
      .from('clientes')
      .delete()
      .eq('id', id);

    if (error) throw new BadRequestException(error.message);
    return { deleted: true };
  }

  // Override manual del bloqueo por mora (solo admin). Si la columna aún no
  // está migrada, no rompe: simplemente no persiste el override.
  async setCobranzaDesbloqueo(id: string | number, valor: boolean) {
    const { data, error } = await this.supabase
      .getClient()
      .from('clientes')
      .update({ cobranza_desbloqueado: !!valor })
      .eq('id', id)
      .select()
      .single();
    if (error) {
      const msg = (error.message || '').toLowerCase();
      if (msg.includes('cobranza_desbloqueado')) {
        throw new BadRequestException(
          'Falta aplicar la migración de bloqueo por cobranza (columna cobranza_desbloqueado).',
        );
      }
      throw new BadRequestException(error.message);
    }
    return { cobranza_desbloqueado: !!valor, cliente: data };
  }

  // Override manual del estado de cobranza (solo admin):
  //   'bloqueado' | 'desbloqueado' | null (automático según atraso).
  // Tolera que la columna aún no esté migrada (cae al booleano anterior).
  async setCobranzaOverride(id: string | number, valor: any) {
    const v =
      valor === 'bloqueado' || valor === 'desbloqueado' ? valor : null;
    const intentar = (p: Record<string, any>) =>
      this.supabase.getClient().from('clientes').update(p).eq('id', id).select().single();
    let { data, error } = await intentar({
      cobranza_override: v,
      // Mantener el booleano en sincronía para compatibilidad.
      cobranza_desbloqueado: v === 'desbloqueado',
    });
    if (error) {
      const msg = [error.message, (error as any).details, (error as any).hint, (error as any).code]
        .filter(Boolean).join(' ').toLowerCase();
      if (msg.includes('cobranza_override') || msg.includes('42703')) {
        // Sin la columna nueva: persistimos al menos el desbloqueo booleano.
        ({ data, error } = await intentar({ cobranza_desbloqueado: v === 'desbloqueado' }));
      }
    }
    if (error) throw new BadRequestException(error.message);
    return { cobranza_override: v, cliente: data };
  }

  // ============================================================
  // Perfil comercial 360° — cotizaciones, documentos e ítems del cliente
  // ============================================================
  // Las licitaciones se enlazan al cliente por rut_entidad (fiable) con
  // fallback a nombre_entidad. Los KPIs se calculan en el frontend para
  // reutilizar la misma lógica de neto que el resto del sistema.
  async perfilComercial(id: string | number) {
    const client = this.supabase.getClient();
    const cliente = await this.findOne(id);

    const rut = String(cliente?.rut || '').trim();
    const nombre = String(cliente?.nombre || '').trim();

    // 1. Cotizaciones (licitaciones) del cliente.
    const campos =
      'id, id_licitacion, nombre, fecha, estado, total_con_iva, monto, ' +
      'tipo_compra, tipo_cliente, creado_por, vendedor_nombre, ' +
      'fecha_adjudicada, condicion_venta, rut_entidad, nombre_entidad';

    let cotizaciones: any[] = [];
    const ors: string[] = [];
    if (rut) ors.push(`rut_entidad.eq.${rut}`);
    if (nombre) {
      // Escapamos comas para no romper la sintaxis del filtro .or().
      const safe = nombre.replace(/,/g, ' ');
      ors.push(`nombre_entidad.ilike.%${safe}%`);
    }
    if (ors.length) {
      const { data, error } = await client
        .from('licitaciones')
        .select(campos)
        .or(ors.join(','))
        .order('fecha', { ascending: false })
        .range(0, 5000);
      if (error) throw new BadRequestException(error.message);
      cotizaciones = data || [];
    }

    const ids = cotizaciones.map((c) => c.id).filter((x) => x != null);

    // 2. Documentos (OC / facturas / guías / comprobantes) de esas cotizaciones.
    let documentos: any[] = [];
    if (ids.length) {
      documentos = await this.enLotes(ids, async (chunk) => {
        const { data, error } = await client
          .from('licitacion_documentos')
          .select(
            'id, licitacion_id, tipo, numero, monto, fecha_oc, fecha_factura, ' +
              'pagada, fecha_pago, forma_pago, empresa_despacho, n_seguimiento, created_at',
          )
          .in('licitacion_id', chunk)
          .range(0, 50000);
        if (error) throw new BadRequestException(error.message);
        return data || [];
      });
    }

    // 3. Ítems (productos comprados) — usamos columnas denormalizadas.
    let items: any[] = [];
    if (ids.length) {
      items = await this.enLotes(ids, async (chunk) => {
        const { data, error } = await client
          .from('items_licitacion')
          .select('licitacion_id, producto, categoria, cantidad, total')
          .in('licitacion_id', chunk)
          .range(0, 50000);
        if (error) throw new BadRequestException(error.message);
        return data || [];
      });
    }

    return { cliente, cotizaciones, documentos, items };
  }

  // Trocea un arreglo de ids para no desbordar headers en el IN(...).
  private async enLotes(
    ids: number[],
    fn: (chunk: number[]) => Promise<any[]>,
  ): Promise<any[]> {
    const CHUNK = 150;
    const out: any[] = [];
    for (let i = 0; i < ids.length; i += CHUNK) {
      const parte = await fn(ids.slice(i, i + CHUNK));
      out.push(...parte);
    }
    return out;
  }

  // ============================================================
  // Contactos clave del cliente
  // ============================================================
  async listarContactos(clienteId: string | number) {
    const { data, error } = await this.supabase
      .getClient()
      .from('cliente_contactos')
      .select('*')
      .eq('cliente_id', clienteId)
      .order('orden', { ascending: true })
      .order('created_at', { ascending: true });
    // Si la tabla aún no existe (migración no aplicada), no rompemos el perfil.
    if (error) {
      const msg = (error.message || '').toLowerCase();
      if (msg.includes('cliente_contactos') || msg.includes('does not exist')) {
        return [];
      }
      throw new BadRequestException(error.message);
    }
    return data || [];
  }

  async crearContacto(clienteId: string | number, body: Record<string, any>) {
    const payload = {
      cliente_id: clienteId,
      nombre: body?.nombre,
      cargo: body?.cargo ?? null,
      email: body?.email ?? null,
      telefono: body?.telefono ?? null,
      influencia: body?.influencia ?? null,
      cumpleanos: body?.cumpleanos ?? null,
      orden: Number(body?.orden) || 0,
    };
    const { data, error } = await this.supabase
      .getClient()
      .from('cliente_contactos')
      .insert([payload])
      .select()
      .single();
    if (error) throw new BadRequestException(error.message);
    return data;
  }

  async actualizarContacto(contactoId: string, body: Record<string, any>) {
    const payload: Record<string, any> = { updated_at: new Date().toISOString() };
    for (const k of ['nombre', 'cargo', 'email', 'telefono', 'influencia', 'cumpleanos', 'orden']) {
      if (k in body) payload[k] = body[k];
    }
    const { data, error } = await this.supabase
      .getClient()
      .from('cliente_contactos')
      .update(payload)
      .eq('id', contactoId)
      .select()
      .single();
    if (error) throw new BadRequestException(error.message);
    return data;
  }

  async eliminarContacto(contactoId: string) {
    const { error } = await this.supabase
      .getClient()
      .from('cliente_contactos')
      .delete()
      .eq('id', contactoId);
    if (error) throw new BadRequestException(error.message);
    return { deleted: true };
  }

  // ============================================================
  // Fotos (bucket público "avatars")
  // ============================================================
  private async subirImagen(carpeta: string, file: any): Promise<string | null> {
    if (!file?.buffer) throw new BadRequestException('Falta el archivo.');
    const client = this.supabase.getClient();
    const ext = (file.originalname?.split('.').pop() || 'jpg').toLowerCase();
    const path = `${carpeta}/${Date.now()}.${ext}`;
    const { error } = await client.storage
      .from('avatars')
      .upload(path, file.buffer, { contentType: file.mimetype, upsert: true });
    if (error) throw new BadRequestException(error.message);
    const { data } = client.storage.from('avatars').getPublicUrl(path);
    return data?.publicUrl || null;
  }

  async subirFotoCliente(id: string | number, file: any) {
    const foto_url = await this.subirImagen(`clientes/${id}`, file);
    const { error } = await this.supabase
      .getClient()
      .from('clientes')
      .update({ foto_url })
      .eq('id', id);
    if (error) throw new BadRequestException(error.message);
    return { foto_url };
  }

  async subirFotoContacto(contactoId: string, file: any) {
    const foto_url = await this.subirImagen(`contactos/${contactoId}`, file);
    const { error } = await this.supabase
      .getClient()
      .from('cliente_contactos')
      .update({ foto_url })
      .eq('id', contactoId);
    if (error) throw new BadRequestException(error.message);
    return { foto_url };
  }
}
