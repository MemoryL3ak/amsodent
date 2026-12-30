import { Injectable, BadRequestException, NotFoundException, Logger, Optional } from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';
import { BsaleProductosService } from '../bsale/bsale-productos.service';
import { CambioPrecio, cambiosDePrecio, PreciosCambiosService } from './precios-cambios.service';
import { limpiarFilaCarga, motivoFilaNoCargable, simularCargaProductos } from './carga-productos';
import { columnasCosto, costoDeLista, hayCosto2, MIGRACION_COSTO2 } from './costos';
import { literalFiltro, skuMarcaUtil } from './sku-marca';

@Injectable()
export class ProductosService {
  private readonly logger = new Logger(ProductosService.name);

  constructor(
    private supabase: SupabaseService,
    // Opcional para que las pruebas puedan crear el servicio sin Bsale.
    @Optional() private bsaleProductos?: BsaleProductosService,
    // (2026-11-05) Historial y aviso de los cambios de precio.
    @Optional() private preciosCambios?: PreciosCambiosService,
  ) {}

  /* El producto se crea en Bsale (pedido de Ariel, 2026-10-03; desde el
     2026-10-07 también los transitorios sin SKU). Nunca frena el guardado:
     el resultado viaja en `bsale` para mostrarlo. */
  private async enviarABsale(producto: any, motivo: string) {
    if (!this.bsaleProductos) return null;
    try {
      return await this.bsaleProductos.sincronizar(producto, { motivo });
    } catch (e: any) {
      return { estado: 'error', mensaje: String(e?.message || e).slice(0, 300) };
    }
  }

  private async actualizarEnBsale(producto: any, motivo: string) {
    if (!this.bsaleProductos) return null;
    try {
      return await this.bsaleProductos.actualizar(producto, { motivo });
    } catch (e: any) {
      return { estado: 'error', mensaje: String(e?.message || e).slice(0, 300) };
    }
  }

  /* (2026-11-05) Producto con SKU que aún no está enlazado a su variante de
     Bsale: se enlaza por el código (o se crea) y recién ahí se actualiza. Ver
     BsaleProductosService.enviarCambios. */
  private async enviarCambiosABsale(producto: any, motivo: string, soloPrecios: boolean) {
    if (!this.bsaleProductos) return null;
    try {
      return await this.bsaleProductos.enviarCambios(producto, { motivo, soloPrecios });
    } catch (e: any) {
      return { estado: 'error', mensaje: String(e?.message || e).slice(0, 300) };
    }
  }

  /* Botón "Enviar a Bsale" de la ficha: reintento a mano. */
  async reenviarABsale(id: number) {
    const { data, error } = await this.supabase.getClient().from('productos').select('*').eq('id', id).maybeSingle();
    if (error) throw new BadRequestException(error.message);
    if (!data) throw new NotFoundException('Producto no encontrado');
    if (!this.bsaleProductos) throw new BadRequestException('La integración con Bsale no está disponible.');
    const motivo = 'reenvío desde la ficha';
    const r = await this.bsaleProductos.sincronizar(data as any, { motivo });
    // (2026-11-12) Si ya estaba en Bsale, el botón además repasa los precios de
    // las listas (solo precios: no pisa el nombre que tiene allá). Es la forma
    // de reenviar un precio que no llegó.
    if (r.estado !== 'ya_existia' || !r.variante_id) return r;
    const act = await this.bsaleProductos.actualizar(
      { ...(data as any), bsale_variant_id: r.variante_id, bsale_product_id: r.producto_id ?? (data as any).bsale_product_id },
      { motivo, soloPrecios: true },
    );
    return { ...act, avisos: [...(r.avisos || []), ...(act.avisos || [])] };
  }

  /* Productos que aún no están en Bsale (2026-10-07): simular cuenta cuántos;
     el envío real corre en segundo plano y se consulta su avance. */
  async pendientesBsale(simular: boolean, usuario: string | null, soloSinSku = true) {
    if (!this.bsaleProductos) throw new BadRequestException('La integración con Bsale no está disponible.');
    return this.bsaleProductos.enviarPendientes({ simular, usuario, soloSinSku });
  }

  estadoPendientesBsale() {
    if (!this.bsaleProductos) throw new BadRequestException('La integración con Bsale no está disponible.');
    return this.bsaleProductos.estadoPendientes();
  }

  async findAll() {
    const { data, error } = await this.supabase
      .getClient()
      .from('productos')
      .select('*')
      .range(0, 20000)
      .order('id', { ascending: true });
    if (error) throw new BadRequestException(error.message);
    return data;
  }

  // Campos de precio: cualquier cambio en ellos estampa precio_actualizado_at.
  private static readonly CAMPOS_PRECIO = ['costo', 'costo2', 'lista1', 'lista2', 'lista3'];

  /* (2026-12-22) Costo 2 (listas 2 y 3, ver costos.ts). Sin la migración
     20261222 un costo 2 vacío se descarta en silencio y uno con valor se
     rechaza diciendo qué falta: nunca se pierde un dato sin avisar. */
  private async conCosto2(body: Record<string, any>): Promise<Record<string, any>> {
    if (!body || !('costo2' in body)) return body;
    if (await hayCosto2(this.supabase.getClient())) return body.costo2 === '' ? { ...body, costo2: null } : body;
    if (Number(body.costo2) > 0) throw new BadRequestException(MIGRACION_COSTO2);
    const { costo2: _sinColumna, ...resto } = body;
    return resto;
  }

  /* (2026-11-09) Código de barras: lo que entrega la pistola, sin espacios.
     Vacío → null (la columna no guarda cadenas vacías). */
  static normalizarCodigoBarra(v: any): string | null {
    const s = String(v ?? '').replace(/\s+/g, '').trim();
    return s ? s.slice(0, 64) : null;
  }

  /* Producto por su código de barras (lo pide la cotización al pistolear). Si
     ningún producto lo tiene, se prueba como SKU (hay etiquetas con el SKU en
     barras) y (2026-12-30) como SKU Marca, el código del fabricante: este último
     solo si es de un único producto activo; si lo comparten varios no se elige y
     `coincidencias` dice cuántos. Devuelve null si no calza con nada. */
  async porCodigoBarra(codigoCrudo: any) {
    const codigo = ProductosService.normalizarCodigoBarra(codigoCrudo);
    if (!codigo) throw new BadRequestException('Indica el código de barras.');
    const db = this.supabase.getClient();
    const { data, error } = await db.from('productos').select('*').eq('codigo_barra', codigo).order('id', { ascending: true }).limit(2);
    if (error) {
      if (/codigo_barra/.test(String(error.message)) && /column|schema cache/i.test(String(error.message))) {
        throw new BadRequestException('Falta aplicar la migración 20261109_productos_codigo_barra.sql en Supabase (código de barras).');
      }
      throw new BadRequestException(error.message);
    }
    const filas = (data || []) as any[];
    if (filas.length) return { producto: filas[0], por: 'codigo_barra', repetido: filas.length > 1 };
    const { data: porSku } = await db.from('productos').select('*').ilike('sku', codigo).limit(1);
    const p = ((porSku || []) as any[])[0];
    if (p) return { producto: p, por: 'sku', repetido: false };
    if (skuMarcaUtil(codigo)) {
      const { data: porMarca } = await db.from('productos').select('*').ilike('sku_marca', literalFiltro(codigo)).order('id', { ascending: true }).limit(20);
      const mismos = ((porMarca || []) as any[]).filter((x) => x.estado !== 'Inactivo' && skuMarcaUtil(x.sku_marca).toUpperCase() === codigo.toUpperCase());
      if (mismos.length === 1) return { producto: mismos[0], por: 'sku_marca', repetido: false };
      if (mismos.length) return { producto: null, por: 'sku_marca', repetido: true, coincidencias: mismos.length };
    }
    return { producto: null, por: null, repetido: false };
  }

  /* Al guardar: el mismo código no puede quedar en dos productos. */
  private async exigirCodigoBarraLibre(codigo: string | null, idPropio: number | null) {
    if (!codigo) return;
    let q = this.supabase.getClient().from('productos').select('id, sku, nombre').eq('codigo_barra', codigo).limit(1);
    if (idPropio) q = q.neq('id', idPropio);
    const { data, error } = await q;
    if (error) return; // si la columna no existe, el insert/update lo dirá
    const otro = ((data || []) as any[])[0];
    if (otro) throw new BadRequestException(`El código de barras ${codigo} ya lo tiene «${otro.nombre}» (${otro.sku ? `SKU ${otro.sku}` : 'sin SKU'}, ID ${otro.id}).`);
  }

  // ¿El body trae algún precio distinto al actual? (compara numéricamente;
  // los campos ausentes en el body no cuentan como cambio).
  private static cambioDePrecio(body: Record<string, any>, actual: Record<string, any> | null): boolean {
    for (const campo of ProductosService.CAMPOS_PRECIO) {
      if (body?.[campo] === undefined || body?.[campo] === null) continue;
      const nuevo = Number(body[campo]) || 0;
      const previo = Number(actual?.[campo]) || 0;
      if (nuevo !== previo) return true;
    }
    return false;
  }

  // Campos cuyo llenado define una ficha técnica "completa".
  private static readonly CAMPOS_FICHA = [
    'presentacion',
    'descripcion',
    'composicion',
    'uso_indicaciones',
    'beneficios',
    'modo_uso',
    'almacenamiento',
    'datos_clave',
  ];

  // Listado liviano para la grilla de administración: trae solo las columnas
  // visibles + un booleano `ficha_completa` calculado en el servidor. Así se
  // evita transferir los textos largos de la ficha técnica (descripción,
  // composición, etc.), que es lo que hacía pesada la carga del catálogo.
  async findAllList() {
    const costos = await columnasCosto(this.supabase.getClient());
    const sel = [
      'id',
      'sku',
      'sku_marca',
      // (2026-11-09) Código de barras: Nueva Cotización lo usa para agregar productos pistoleando.
      'codigo_barra',
      'nombre',
      'marca',
      'categoria',
      'formato',
      'estado',
      costos,
      'lista1',
      'lista2',
      'lista3',
      'precio_actualizado_at',
      // (2026-12-10) Stock: las campañas de margen «hasta agotar stock» no
      // descuentan un producto sin stock (src/lib/campanasMargen.js).
      'stock',
      // Datos de flete: la grilla filtra por productos con/sin peso y medidas.
      'peso',
      'largo',
      'ancho',
      'alto',
      // (2026-11-03) Nueva Cotización también usa este listado (antes leía la
      // tabla directo): equivalencias, volumen, antigüedad del transitorio y
      // link de referencia, para que el catálogo traiga `ficha_completa`.
      'metro_cubico',
      'equivalente_1',
      'equivalente_2',
      'equivalente_3',
      'created_at',
      'link_referencia',
      ...ProductosService.CAMPOS_FICHA,
    ].join(', ');

    const { data, error } = await this.supabase
      .getClient()
      .from('productos')
      .select(sel)
      .range(0, 20000)
      .order('id', { ascending: true });
    if (error) throw new BadRequestException(error.message);

    return (data || []).map((p: any) => ({
      id: p.id,
      sku: p.sku,
      sku_marca: p.sku_marca,
      codigo_barra: p.codigo_barra ?? null,
      // `descripcion` sirve de respaldo cuando no hay nombre (igual que el front).
      nombre: (p.nombre?.trim() || p.descripcion?.trim() || ''),
      marca: p.marca,
      categoria: p.categoria,
      formato: p.formato,
      estado: p.estado,
      // (2026-10-01) El costo se pedia en el select pero no se devolvia. Lo
      // necesitan las campanas de margen, que calculan el precio desde el costo.
      costo: p.costo,
      // (2026-12-22) Costo de las listas 2 y 3; no viaja si falta la migración.
      ...('costo2' in p ? { costo2: p.costo2 } : {}),
      lista1: p.lista1,
      lista2: p.lista2,
      lista3: p.lista3,
      precio_actualizado_at: p.precio_actualizado_at,
      stock: Number(p.stock) || 0,
      peso: p.peso,
      largo: p.largo,
      ancho: p.ancho,
      alto: p.alto,
      metro_cubico: p.metro_cubico,
      equivalente_1: p.equivalente_1,
      equivalente_2: p.equivalente_2,
      equivalente_3: p.equivalente_3,
      created_at: p.created_at,
      link_referencia: p.link_referencia,
      ficha_completa: ProductosService.CAMPOS_FICHA.every(
        (k) => String(p?.[k] ?? '').trim().length > 0,
      ),
      // (2026-11-05) Qué campos le faltan a la ficha: lo usa el reporte
      // «SKU sin ficha completa» de Productos, sin traer los textos largos.
      ficha_faltantes: ProductosService.CAMPOS_FICHA.filter(
        (k) => String(p?.[k] ?? '').trim().length === 0,
      ),
    }));
  }

  async findOne(id: number) {
    const { data, error } = await this.supabase
      .getClient()
      .from('productos')
      .select('*')
      .eq('id', id)
      .single();
    if (error) throw new NotFoundException('Producto no encontrado');
    return data;
  }

  // ── Normalización de marca ────────────────────────────────────────────
  // Recorta y colapsa espacios.
  private normalizarTexto(s: any): string {
    return String(s ?? '').trim().replace(/\s+/g, ' ');
  }

  // Devuelve la forma canónica de una marca: si ya existe una marca igual
  // (ignorando mayúsculas/espacios) reutiliza la variante más usada; si no,
  // deja la forma recortada. Evita crear duplicados como "solventum" vs
  // "SOLVENTUM" al crear/editar un producto.
  private async marcaCanonica(marca: any): Promise<string> {
    const limpia = this.normalizarTexto(marca);
    if (!limpia) return limpia;
    const patron = limpia.replace(/[%_\\]/g, (m) => `\\${m}`);
    const { data } = await this.supabase
      .getClient()
      .from('productos')
      .select('marca')
      .ilike('marca', patron)
      .range(0, 50000);
    const clave = limpia.toLowerCase();
    const conteo = new Map<string, number>();
    for (const r of data || []) {
      const f = this.normalizarTexto((r as any).marca);
      if (f && f.toLowerCase() === clave) conteo.set(f, (conteo.get(f) || 0) + 1);
    }
    let mejor = limpia;
    let mejorN = 0;
    for (const [f, n] of conteo) if (n > mejorN) { mejor = f; mejorN = n; }
    return mejor;
  }

  // Mapa clave(minúsculas) → forma canónica para todas las marcas existentes.
  // Se usa en la carga masiva para no consultar una vez por fila.
  private async mapaMarcasCanonicas(): Promise<Map<string, string>> {
    const { data } = await this.supabase
      .getClient()
      .from('productos')
      .select('marca')
      .range(0, 50000);
    const porClave = new Map<string, Map<string, number>>();
    for (const r of data || []) {
      const f = this.normalizarTexto((r as any).marca);
      if (!f) continue;
      const k = f.toLowerCase();
      if (!porClave.has(k)) porClave.set(k, new Map());
      const m = porClave.get(k)!;
      m.set(f, (m.get(f) || 0) + 1);
    }
    const canon = new Map<string, string>();
    for (const [k, formas] of porClave) {
      let mejor = '';
      let mejorN = -1;
      for (const [f, n] of formas) if (n > mejorN) { mejor = f; mejorN = n; }
      canon.set(k, mejor);
    }
    return canon;
  }

  async create(body: Record<string, any>) {
    // Bandera del frontend para crear a sabiendas un producto con el mismo
    // nombre (casos legítimos: variantes reales). No se persiste.
    const permitirDuplicado = body?.permitir_duplicado === true;
    if (body && 'permitir_duplicado' in body) {
      const { permitir_duplicado: _omitir, ...resto } = body;
      body = resto;
    }
    body = await this.conCosto2(body);
    if (body && body.marca != null) {
      body = { ...body, marca: await this.marcaCanonica(body.marca) };
    }
    if (body && 'codigo_barra' in body) {
      body = { ...body, codigo_barra: ProductosService.normalizarCodigoBarra(body.codigo_barra) };
      await this.exigirCodigoBarraLibre(body.codigo_barra, null);
    }
    // Freno anti-duplicados (2026-08-28): había 64 grupos repetidos por
    // nombre+marca+formato generados por dobles clics y recreaciones sin
    // aviso. Si ya existe un producto "igual", se rechaza con el detalle;
    // el frontend ofrece "crear de todos modos" (permitir_duplicado).
    if (!permitirDuplicado) {
      const choque = await this.buscarDuplicado(body);
      if (choque) {
        throw new BadRequestException(
          `DUPLICADO: Ya existe un producto con ese nombre: "${choque.nombre}"` +
            ` (${choque.sku ? `SKU ${choque.sku}` : 'sin SKU'}, ${choque.estado || 'sin estado'}, ID ${choque.id}).`,
        );
      }
    }
    if (ProductosService.cambioDePrecio(body || {}, null)) {
      body = { ...body, precio_actualizado_at: new Date().toISOString() };
    }
    const { data, error } = await this.supabase
      .getClient()
      .from('productos')
      .insert([body])
      .select()
      .single();
    if (error) throw new BadRequestException(error.message);
    // (2026-11-19) Un producto «Temporal» (de otra casa dental, creado desde un pedido del portal) no se envía a Bsale.
    const bsale = ProductosService.esTemporal(data) ? null : await this.enviarABsale(data, 'producto nuevo');
    return bsale ? { ...(data as any), bsale } : data;
  }

  /* (2026-11-19) Estado «Temporal». Pedido de Ariel: «cuando llegan pedidos
     desde el portal cliente, los productos que no están creados (otra casa
     dental) debe dar la opción de crearlos. Sin embargo, estos no deben
     crearse como transitorios. Alternativa como productos temporales».
     Un producto Temporal es de OTRA casa dental: existe para poder cotizar el
     pedido, no para entrar al catálogo. No tiene SKU, no va a Bsale ni al
     Sheet de precios, y conserva costo y precio editables en su ficha (como un
     transitorio). Al asignarle SKU pasa a «Activo» y sigue el camino normal. */
  static esTemporal(p: { estado?: any } | null | undefined): boolean {
    return String(p?.estado ?? '').trim().toLowerCase() === 'temporal';
  }

  // ¿Existe ya un producto con el mismo nombre+marca+formato (normalizados)?
  // Busca candidatos por nombre (ilike sin comodines, con % y _ escapados)
  // y afina en memoria ignorando mayúsculas y espacios repetidos.
  private async buscarDuplicado(body: Record<string, any>) {
    const norm = (s: any) =>
      String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
    const nombre = norm(body?.nombre);
    if (!nombre) return null;
    const patron = String(body?.nombre ?? '').trim().replace(/([%_\\])/g, '\\$1');
    const { data, error } = await this.supabase
      .getClient()
      .from('productos')
      .select('id, sku, nombre, marca, formato, estado')
      .ilike('nombre', patron)
      .limit(20);
    // Si la búsqueda falla no bloqueamos la creación: el freno es best-effort.
    if (error || !Array.isArray(data)) return null;
    return (
      data.find(
        (p) =>
          norm(p.nombre) === nombre &&
          norm(p.marca) === norm(body?.marca) &&
          norm(p.formato) === norm(body?.formato),
      ) || null
    );
  }

  /* (2026-12-10) «Simular» de la carga masiva (punto 17 del lote del
     2026-12-10): las mismas revisiones que bulkUpsert, fila por fila, sin
     escribir nada. Busca el catálogo igual que la carga real (SKU exacto) y
     además en mayúsculas, para avisar de un SKU que ya existe escrito de otra
     forma. Ver simularCargaProductos en carga-productos.ts. */
  async simularCarga(rows: Record<string, any>[]) {
    const lista = Array.isArray(rows) ? rows.slice(0, 20000) : [];
    await this.exigirCosto2EnCarga(lista);
    const skus = [...new Set(lista.map((r) => (typeof r?.sku === 'string' ? r.sku.trim() : '')).filter(Boolean))];
    const buscar = [...new Set([...skus, ...skus.map((s) => s.toUpperCase()), ...skus.map((s) => s.toLowerCase())])];
    const existentes = new Map<string, Record<string, any>>();
    const porMayusculas = new Map<string, Record<string, any>>();
    for (let i = 0; i < buscar.length; i += 200) {
      const { data, error } = await this.supabase.getClient().from('productos').select('*').in('sku', buscar.slice(i, i + 200));
      if (error) throw new BadRequestException(error.message);
      for (const p of (data || []) as any[]) {
        existentes.set(String(p.sku), p);
        porMayusculas.set(String(p.sku).trim().toUpperCase(), p);
      }
    }
    return simularCargaProductos(lista, existentes, porMayusculas);
  }

  /* (2026-12-22) La planilla trae «Costo 2» y la base todavía no tiene la columna. */
  private async exigirCosto2EnCarga(rows: Record<string, any>[]) {
    const trae = rows.some((r) => r?.costo2 !== undefined && r?.costo2 !== null && String(r.costo2).trim() !== '');
    if (trae && !(await hayCosto2(this.supabase.getClient()))) throw new BadRequestException(MIGRACION_COSTO2);
  }

  // Carga masiva: upsert por SKU. Solo aplica para filas con sku no vacío. Los campos
  // ausentes (null/undefined) no sobrescriben los valores existentes — el frontend filtra
  // las celdas vacías antes de mandar para no pisar datos por error.
  async bulkUpsert(
    rows: Record<string, any>[],
    meta?: { archivo?: string; email?: string },
  ) {
    if (!Array.isArray(rows) || rows.length === 0) {
      return { creados: 0, actualizados: 0, ignorados: 0, errores: [] as string[] };
    }
    await this.exigirCosto2EnCarga(rows);

    const validRows = rows.filter((r) => r && typeof r.sku === 'string' && r.sku.trim());
    const ignorados = rows.length - validRows.length;

    if (validRows.length === 0) {
      return { creados: 0, actualizados: 0, ignorados, errores: ['Ninguna fila trae SKU válido'] };
    }

    const skus = Array.from(new Set(validRows.map((r) => r.sku.trim())));
    const nuevosParaBsale: any[] = [];
    // (2026-11-05) Productos existentes a los que esta carga les cambió un
    // precio: van al historial/aviso y, los de lista 1 o 2, a Bsale.
    const cambiosPrecio: CambioPrecio[] = [];
    const preciosParaBsale: any[] = [];

    // Productos existentes para clasificar creados vs actualizados. Se trae la
    // fila COMPLETA (no solo los precios) porque de ahí sale la foto del
    // "antes" que permite deshacer la carga.
    const { data: existentes, error: errFetch } = await this.supabase
      .getClient()
      .from('productos')
      .select('*')
      .in('sku', skus);
    if (errFetch) throw new BadRequestException(errFetch.message);

    const mapaSkuId = new Map<string, number>();
    const mapaSkuPrecios = new Map<string, Record<string, any>>();
    (existentes || []).forEach((p: any) => {
      mapaSkuId.set(p.sku, p.id);
      mapaSkuPrecios.set(p.sku, p);
    });

    // Detalle para el historial: qué se tocó y con qué valores previos.
    const auditoria: {
      producto_id: number | null;
      sku: string;
      accion: 'creado' | 'actualizado';
      antes: Record<string, any> | null;
      despues: Record<string, any>;
    }[] = [];

    // Mapa de marcas canónicas para no duplicar variantes al importar.
    const canonMarcas = await this.mapaMarcasCanonicas();

    let creados = 0;
    let actualizados = 0;
    const errores: string[] = [];

    // Procesamos en batches pequeños para no sobrecargar la conexión.
    const BATCH = 50;
    for (let i = 0; i < validRows.length; i += BATCH) {
      const slice = validRows.slice(i, i + BATCH);

      // Separamos: filas existentes (UPDATE individual) vs nuevas (INSERT bulk).
      const aInsertar: Record<string, any>[] = [];
      const aActualizar: { id: number; body: Record<string, any>; sku: string }[] = [];

      for (const row of slice) {
        const sku = row.sku.trim();
        const id = mapaSkuId.get(sku);
        // Limpiamos campos vacíos/null para no sobrescribir.
        // (2026-12-10) La misma limpieza que usa «Simular» (carga-productos.ts).
        const limpio = limpiarFilaCarga(row);
        // (2026-12-02) Estado que no existe (columnas corridas) o producto
        // nuevo sin nombre: la fila se salta con su motivo, sin tumbar el lote.
        const motivo = motivoFilaNoCargable(limpio, !!id);
        if (motivo) {
          errores.push(motivo);
          continue;
        }
        // Unifica la marca con la canónica existente (o con la primera forma
        // vista en este import, para que las marcas nuevas no se dupliquen).
        if (typeof limpio.marca === 'string') {
          const limpia = this.normalizarTexto(limpio.marca);
          const k = limpia.toLowerCase();
          if (!canonMarcas.has(k)) canonMarcas.set(k, limpia);
          limpio.marca = canonMarcas.get(k) || limpia;
        }
        // Volumen (cm³) derivado cuando el archivo trae las tres dimensiones,
        // igual que el formulario de edición de producto.
        const alto = Number(limpio.alto) || 0;
        const largo = Number(limpio.largo) || 0;
        const ancho = Number(limpio.ancho) || 0;
        if (alto > 0 && largo > 0 && ancho > 0) {
          limpio.metro_cubico = Math.round(alto * largo * ancho * 100) / 100;
        }
        if (ProductosService.cambioDePrecio(limpio, mapaSkuPrecios.get(sku) || null)) {
          limpio.precio_actualizado_at = new Date().toISOString();
        }
        if (id) aActualizar.push({ id, body: limpio, sku });
        else aInsertar.push({ ...limpio, sku });
      }

      if (aInsertar.length > 0) {
        const { data, error } = await this.supabase
          .getClient()
          .from('productos')
          .insert(aInsertar)
          .select();
        if (error) errores.push(`Insert batch ${i}: ${error.message}`);
        else {
          creados += (data || []).length;
          nuevosParaBsale.push(...((data as any[]) || []));
          for (const p of data || []) {
            // Creado por esta carga: deshacerlo es borrarlo, por eso no hay
            // "antes" que guardar.
            auditoria.push({ producto_id: p.id, sku: p.sku, accion: 'creado', antes: null, despues: {} });
          }
        }
      }

      for (const { id, body, sku } of aActualizar) {
        const { error } = await this.supabase
          .getClient()
          .from('productos')
          .update(body)
          .eq('id', id);
        if (error) errores.push(`Update id=${id}: ${error.message}`);
        else {
          actualizados += 1;
          // El "antes" se limita a las claves que esta carga escribió: son las
          // únicas que hay que restaurar si se deshace. `previo` puede no traer
          // una clave (columna nueva) — se guarda null y al revertir se vacía.
          const previo = mapaSkuPrecios.get(sku) || {};
          const antes: Record<string, any> = {};
          for (const k of Object.keys(body)) antes[k] = previo[k] ?? null;
          auditoria.push({ producto_id: id, sku, accion: 'actualizado', antes, despues: body });
          const cambios = cambiosDePrecio(previo, body, { id, sku, nombre: body.nombre ?? (previo as any).nombre });
          if (cambios.length) {
            cambiosPrecio.push(...cambios);
            if (cambios.some((c) => c.campo === 'lista1' || c.campo === 'lista2') && String((previo as any).estado || '') !== 'Inactivo') {
              preciosParaBsale.push({ ...previo, ...body, id });
            }
          }
        }
      }
    }

    const carga = await this.registrarCarga(
      { archivo: meta?.archivo, email: meta?.email, total_filas: rows.length, creados, actualizados, ignorados, errores },
      auditoria,
    );

    // Los productos nuevos de la carga se crean en Bsale en segundo plano (uno
    // tras otro: Bsale corta las llamadas simultáneas). No frena la carga.
    let bsaleEnCola = 0;
    if (this.bsaleProductos && nuevosParaBsale.length) {
      bsaleEnCola = nuevosParaBsale.length;
      void this.bsaleProductos
        .sincronizarVarios(nuevosParaBsale, { motivo: `carga masiva${meta?.archivo ? ` ${meta.archivo}` : ''}`, tope: 1000 })
        .then((r) => this.logger.log(`Carga masiva → Bsale: ${JSON.stringify(r)}`))
        .catch((e) => this.logger.warn(`Carga masiva → Bsale falló: ${e?.message || e}`));
    }
    // (2026-11-05) Los precios que cambió la carga también van a Bsale (antes
    // solo viajaban los productos nuevos), en segundo plano y de a uno.
    let bsalePreciosEnCola = 0;
    if (this.bsaleProductos && preciosParaBsale.length) {
      bsalePreciosEnCola = preciosParaBsale.length;
      void this.bsaleProductos
        .enviarCambiosVarios(preciosParaBsale, { motivo: `carga masiva${meta?.archivo ? ` ${meta.archivo}` : ''}`, soloPrecios: true, tope: 2000 })
        .then((r) => this.logger.log(`Carga masiva → precios en Bsale: ${JSON.stringify(r)}`))
        .catch((e) => this.logger.warn(`Carga masiva → precios en Bsale falló: ${e?.message || e}`));
    }
    if (this.preciosCambios && cambiosPrecio.length) {
      void this.preciosCambios.registrar(cambiosPrecio, { usuario: meta?.email, origen: 'carga_masiva', carga_id: carga?.id ?? null });
    }
    return {
      creados, actualizados, ignorados, errores, carga_id: carga?.id ?? null, bsale_en_cola: bsaleEnCola,
      precios_cambiados: new Set(cambiosPrecio.map((c) => c.producto_id)).size,
      bsale_precios_en_cola: bsalePreciosEnCola,
    };
  }

  /* ── Historial de cargas masivas ─────────────────────────────────────────
     Registrar el historial NUNCA debe hacer fallar una importación que ya se
     aplicó: si la migración no está puesta o el insert falla, se avisa por log
     y la carga se reporta igual (solo se pierde la posibilidad de deshacerla).
  */
  private async registrarCarga(
    cab: {
      archivo?: string; email?: string; total_filas: number;
      creados: number; actualizados: number; ignorados: number; errores: string[];
    },
    items: { producto_id: number | null; sku: string; accion: string; antes: any; despues: any }[],
  ) {
    try {
      const client = this.supabase.getClient();
      const { data: carga, error } = await client
        .from('producto_cargas')
        .insert([{
          archivo: cab.archivo || null,
          realizada_por: cab.email || null,
          total_filas: cab.total_filas,
          creados: cab.creados,
          actualizados: cab.actualizados,
          ignorados: cab.ignorados,
          errores: cab.errores,
        }])
        .select()
        .single();
      if (error) throw new Error(error.message);

      // El detalle puede ser de miles de filas: se inserta por lotes.
      const BATCH = 500;
      for (let i = 0; i < items.length; i += BATCH) {
        const slice = items.slice(i, i + BATCH).map((it) => ({ ...it, carga_id: carga.id }));
        const { error: errItems } = await client.from('producto_carga_items').insert(slice);
        if (errItems) throw new Error(errItems.message);
      }
      return carga;
    } catch (e: any) {
      this.logger.warn(
        `No se pudo registrar el historial de la carga masiva (¿falta la migración 20260809_producto_cargas.sql?): ${e?.message || e}`,
      );
      return null;
    }
  }

  async listarCargas() {
    const { data, error } = await this.supabase
      .getClient()
      .from('producto_cargas')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(100);
    if (error) throw new BadRequestException(this.faltaMigracion(error));
    return data || [];
  }

  async detalleCarga(id: number) {
    const client = this.supabase.getClient();
    const { data: carga, error } = await client
      .from('producto_cargas').select('*').eq('id', id).single();
    if (error) throw new BadRequestException(this.faltaMigracion(error));
    const { data: items, error: errItems } = await client
      .from('producto_carga_items')
      .select('*')
      .eq('carga_id', id)
      .order('id', { ascending: true })
      .limit(2000);
    if (errItems) throw new BadRequestException(this.faltaMigracion(errItems));
    return { ...carga, items: items || [] };
  }

  /**
   * Devuelve el catálogo al estado ANTERIOR a la carga `id`.
   *
   * Deshace esa carga y todas las posteriores, de la más nueva a la más
   * antigua. El orden importa: si dos cargas tocaron el mismo producto,
   * revertir de atrás hacia adelante deja el valor original; hacerlo al revés
   * dejaría el valor intermedio.
   */
  async revertirHasta(id: number, email: string) {
    const client = this.supabase.getClient();

    const { data: objetivo, error: errObj } = await client
      .from('producto_cargas').select('*').eq('id', id).single();
    if (errObj) throw new BadRequestException(this.faltaMigracion(errObj));
    if (objetivo.estado === 'revertida') {
      throw new BadRequestException('Esta carga ya fue revertida.');
    }

    // Todas las cargas aplicadas desde la elegida en adelante, más nuevas
    // primero.
    const { data: cargas, error: errCargas } = await client
      .from('producto_cargas')
      .select('*')
      .gte('id', id)
      .eq('estado', 'aplicada')
      .order('id', { ascending: false });
    if (errCargas) throw new BadRequestException(this.faltaMigracion(errCargas));

    let productosBorrados = 0;
    let productosRestaurados = 0;
    const errores: string[] = [];
    const cambiosPrecio: CambioPrecio[] = [];
    const idsPreciosBsale = new Set<number>();

    for (const carga of cargas || []) {
      const { data: items, error: errItems } = await client
        .from('producto_carga_items').select('*').eq('carga_id', carga.id);
      if (errItems) { errores.push(`Carga ${carga.id}: ${errItems.message}`); continue; }

      for (const it of items || []) {
        if (!it.producto_id) continue;
        if (it.accion === 'creado') {
          // Lo creó esta carga: se borra. Si ya no existe, el delete no hace
          // nada y tampoco es un error.
          const { error } = await client.from('productos').delete().eq('id', it.producto_id);
          if (error) errores.push(`No se pudo borrar el producto ${it.sku}: ${error.message}`);
          else productosBorrados += 1;
        } else {
          const antes = it.antes || {};
          if (Object.keys(antes).length === 0) continue;
          const { error } = await client.from('productos').update(antes).eq('id', it.producto_id);
          if (error) errores.push(`No se pudo restaurar el producto ${it.sku}: ${error.message}`);
          else {
            productosRestaurados += 1;
            // (2026-11-05) Precios que la reversión devuelve a su valor anterior.
            const cambios = cambiosDePrecio(it.despues || {}, antes, { id: it.producto_id, sku: it.sku, nombre: antes.nombre ?? (it.despues || {}).nombre });
            if (cambios.length) {
              cambiosPrecio.push(...cambios);
              if (cambios.some((c) => c.campo === 'lista1' || c.campo === 'lista2')) idsPreciosBsale.add(Number(it.producto_id));
            }
          }
        }
      }

      const { error: errEstado } = await client
        .from('producto_cargas')
        .update({
          estado: 'revertida',
          revertida_por: email || null,
          revertida_at: new Date().toISOString(),
          revertida_junto_a: id,
        })
        .eq('id', carga.id);
      if (errEstado) errores.push(`Carga ${carga.id}: ${errEstado.message}`);
    }

    // (2026-11-05) Los precios restaurados quedan en el historial (con aviso) y
    // vuelven a Bsale, en segundo plano.
    if (this.preciosCambios && cambiosPrecio.length) {
      void this.preciosCambios.registrar(cambiosPrecio, { usuario: email, origen: 'reversion', carga_id: id });
    }
    if (this.bsaleProductos && idsPreciosBsale.size) {
      const ids = [...idsPreciosBsale];
      void (async () => {
        const filas: any[] = [];
        for (let i = 0; i < ids.length; i += 200) {
          const { data } = await client.from('productos').select('*').in('id', ids.slice(i, i + 200));
          filas.push(...(((data as any[]) || []).filter((p) => String(p?.estado || '') !== 'Inactivo')));
        }
        const r = await this.bsaleProductos!.enviarCambiosVarios(filas, { motivo: `reversión de la carga ${id}`, soloPrecios: true, tope: 2000 });
        this.logger.log(`Reversión de carga ${id} → precios en Bsale: ${JSON.stringify(r)}`);
      })().catch((e) => this.logger.warn(`Reversión de carga ${id} → precios en Bsale falló: ${e?.message || e}`));
    }

    return {
      revertidas: (cargas || []).length,
      productos_borrados: productosBorrados,
      productos_restaurados: productosRestaurados,
      precios_restaurados: new Set(cambiosPrecio.map((c) => c.producto_id)).size,
      errores,
    };
  }

  private faltaMigracion(error: any) {
    const msg = String(error?.message || '');
    return /producto_carga|does not exist|relation/i.test(msg)
      ? 'Falta aplicar la migración 20260809_producto_cargas.sql en Supabase.'
      : msg;
  }

  /* ── Propagación producto → ítems de cotizaciones (2026-09-14) ─────────
     Un producto transitorio nace sin SKU y muchas veces sin costo. Cuando
     después se completa esa información, las cotizaciones que ya lo usaron
     quedaban con el ítem sin SKU y con costo 0 (margen ficticio del 100% en
     los paneles). Al guardar el producto, esos huecos se completan.

     Reglas, deliberadamente conservadoras:
      · SOLO se rellenan ítems vacíos (sku nulo/'' o costo nulo/0). Nunca se
        pisa un SKU o un costo ya registrado: el costo congelado de una
        cotización cerrada sigue siendo el que se usó al venderla.
      · No importa el ORDEN ni en cuántos guardados se complete la ficha: el
        caso normal es en dos pasos (primero el SKU, después el costo), así
        que cada guardado vuelve a rellenar lo que siga vacío. Por eso la
        condición es "el producto tiene el dato", no "el dato es nuevo".
      · El match es por SKU y, para los ítems que todavía no lo tienen, por
        nombre exacto del producto.
      · Con `propagar: false` no se toca nada — lo usa la validación de
        transitorios desde una cotización en curso, que solo debe afectar a
        esa cotización (aún en borrador) y no a las ya creadas. */
  private async propagarAItems(
    anterior: Record<string, any> | null,
    actualizado: Record<string, any>,
  ): Promise<{ sku: number; costo: number }> {
    const resultado = { sku: 0, costo: 0 };
    const client = this.supabase.getClient();

    // El body puede venir parcial (ej: solo el costo): para lo que no venga,
    // vale lo que ya tenía el producto.
    const nombreRaw = String(actualizado?.nombre ?? anterior?.nombre ?? '');
    const nombre = nombreRaw.trim();
    const sku = String(actualizado?.sku ?? anterior?.sku ?? '').trim();
    // (2026-12-22) Cada cotización se completa con el costo de SU lista: la 1 con
    // el costo 1; la 2 y la 3 con el costo 2 (o el 1 si el producto no tiene 2).
    // (2026-12-29) Un costo 2 que llega en null es que se quitó: no vale el de antes.
    const costos = { costo: actualizado?.costo ?? anterior?.costo, costo2: actualizado?.costo2 !== undefined ? actualizado.costo2 : anterior?.costo2 };
    const costo = costoDeLista(costos, 1);
    const costoListas23 = costoDeLista(costos, 2);

    // El ítem guardó el nombre TAL CUAL venía del catálogo, y varios nombres
    // del maestro traen espacios al final ("…MOD1 "). Comparar solo contra la
    // versión recortada dejaba fuera justamente esos casos, así que se buscan
    // ambas variantes.
    const nombres = Array.from(new Set([nombreRaw, nombre].filter(Boolean)));

    // 1) El producto tiene SKU: los ítems de ese producto que quedaron sin
    //    SKU lo reciben (se encuentran por el nombre, que es lo único que
    //    guardaron cuando el producto era transitorio).
    if (sku && nombres.length) {
      const { data, error } = await client
        .from('items_licitacion')
        .update({ sku })
        .in('producto', nombres)
        .or('sku.is.null,sku.eq.')
        .select('id');
      if (error) {
        this.logger.warn(`Propagación de SKU falló: ${error.message}`);
      } else {
        resultado.sku = (data || []).length;
      }
    }

    // 2) El producto tiene costo: los ítems sin costo lo reciben. Se busca
    //    por SKU y también por nombre, porque puede haber ítems viejos que
    //    nunca recibieron el SKU (nombre editado, por ejemplo).
    if (costo > 0 || costoListas23 > 0) {
      const filtros: Array<(q: any) => any> = [];
      if (sku) filtros.push((q: any) => q.eq('sku', sku));
      if (nombres.length) {
        filtros.push((q: any) => q.in('producto', nombres).or('sku.is.null,sku.eq.'));
      }

      const vistos = new Set<number>();
      if (costo === costoListas23) {
        for (const aplicar of filtros) {
          const { data, error } = await aplicar(
            client.from('items_licitacion').update({ costo }).or('costo.is.null,costo.eq.0'),
          ).select('id');
          if (error) {
            this.logger.warn(`Propagación de costo falló: ${error.message}`);
            continue;
          }
          (data || []).forEach((r: any) => vistos.add(Number(r.id)));
        }
      } else {
        for (const id of await this.completarCostoPorLista(filtros, costos)) vistos.add(id);
      }
      resultado.costo = vistos.size;
    }

    return resultado;
  }

  /* Costo 1 y costo 2 distintos: primero se mira de qué lista es la cotización
     de cada ítem sin costo y después se escribe a cada uno el que le toca. */
  private async completarCostoPorLista(filtros: Array<(q: any) => any>, costos: { costo: any; costo2: any }): Promise<number[]> {
    const client = this.supabase.getClient();
    const items = new Map<number, number>(); // ítem → cotización
    for (const aplicar of filtros) {
      const { data, error } = await aplicar(client.from('items_licitacion').select('id, licitacion_id').or('costo.is.null,costo.eq.0')).limit(1000);
      if (error) {
        this.logger.warn(`Propagación de costo falló: ${error.message}`);
        continue;
      }
      for (const r of (data || []) as any[]) items.set(Number(r.id), Number(r.licitacion_id));
    }
    const cotizaciones = [...new Set([...items.values()].filter(Boolean))];
    const listaDe = new Map<number, any>();
    for (let i = 0; i < cotizaciones.length; i += 200) {
      const { data, error } = await client.from('licitaciones').select('id, lista_precios').in('id', cotizaciones.slice(i, i + 200));
      if (error) {
        this.logger.warn(`Propagación de costo falló: ${error.message}`);
        return [];
      }
      for (const l of (data || []) as any[]) listaDe.set(Number(l.id), l.lista_precios);
    }
    const porCosto = new Map<number, number[]>();
    for (const [id, lic] of items) {
      const costo = costoDeLista(costos, listaDe.get(lic));
      if (costo > 0) porCosto.set(costo, [...(porCosto.get(costo) || []), id]);
    }
    const listos: number[] = [];
    for (const [costo, ids] of porCosto) {
      for (let i = 0; i < ids.length; i += 200) {
        const { data, error } = await client.from('items_licitacion').update({ costo }).in('id', ids.slice(i, i + 200)).or('costo.is.null,costo.eq.0').select('id');
        if (error) this.logger.warn(`Propagación de costo falló: ${error.message}`);
        else listos.push(...((data || []) as any[]).map((r) => Number(r.id)));
      }
    }
    return listos;
  }

  /* (2026-11-17) Pedido de Ariel: «en el módulo de productos no se modifica el
     precio y costo; ahora se hace desde el nuevo módulo de actualización de
     precio». El guardado de la ficha del producto (PUT /productos/:id) ya no
     cambia costo ni listas de un producto del catálogo: esos campos se
     descartan aquí, venga lo que venga de la pantalla. Se cambian en Productos →
     Actualización de precios (que llama a `update` directamente).
     Excepción: un producto que todavía se está definiendo —Transitorio o
     Pendiente de aprobación— conserva sus precios editables en la ficha: es
     donde quien lo creó (o quien lo valida al cotizar) le pone costo y precio
     por primera vez. */
  static readonly CAMPOS_SOLO_ACTUALIZACION = ['costo', 'costo2', 'lista1', 'lista2', 'lista3'] as const;

  static enDefinicion(p: { estado?: any; sku?: any } | null | undefined): boolean {
    const estado = String(p?.estado ?? '').trim().toLowerCase();
    // (2026-11-19) «Temporal» (de otra casa dental) también: su costo y precio se ponen en la ficha.
    if (estado) return estado === 'transitorio' || estado === 'transsitorio' || estado === 'temporal' || estado === 'pendiente aprobación' || estado === 'pendiente aprobacion';
    return !String(p?.sku ?? '').trim(); // sin estado: transitorio si no tiene SKU (misma lectura que la ficha)
  }

  async updateDesdeFicha(id: number, body: Record<string, any>, usuario?: string | null) {
    let cuerpo = body;
    let preciosDescartados = false;
    if (cuerpo && ProductosService.CAMPOS_SOLO_ACTUALIZACION.some((k) => k in cuerpo)) {
      const { data } = await this.supabase.getClient().from('productos').select('estado, sku').eq('id', id).maybeSingle();
      if (data && !ProductosService.enDefinicion(data as any)) {
        cuerpo = { ...cuerpo };
        for (const k of ProductosService.CAMPOS_SOLO_ACTUALIZACION) delete cuerpo[k];
        preciosDescartados = true;
      }
    }
    const guardado = await this.update(id, cuerpo, usuario);
    return preciosDescartados && guardado && typeof guardado === 'object' ? { ...guardado, precios_sin_cambio: true } : guardado;
  }

  async update(id: number, body: Record<string, any>, usuario?: string | null) {
    // `propagar` es una instrucción del cliente, no una columna del producto.
    const propagar = body?.propagar !== false;
    if (body && 'propagar' in body) {
      const { propagar: _omit, ...resto } = body;
      body = resto;
    }
    body = await this.conCosto2(body);
    const costos = await columnasCosto(this.supabase.getClient());

    // Estado previo: necesario para saber si el SKU o el costo son NUEVOS
    // (solo entonces se propaga).
    let anterior: Record<string, any> | null = null;
    try {
      const { data } = await this.supabase
        .getClient()
        .from('productos')
        .select(`sku, ${costos}, nombre, marca, categoria, formato, lista1, lista2, lista3, bsale_variant_id`)
        .eq('id', id)
        .maybeSingle();
      anterior = (data as any) || null;
    } catch {
      anterior = null;
    }

    if (body && body.marca != null) {
      body = { ...body, marca: await this.marcaCanonica(body.marca) };
    }
    if (body && 'codigo_barra' in body) {
      body = { ...body, codigo_barra: ProductosService.normalizarCodigoBarra(body.codigo_barra) };
      await this.exigirCodigoBarraLibre(body.codigo_barra, id);
    }
    // Estampar la fecha de actualización de precio SOLO si algún precio cambió
    // de verdad (editar otros campos del producto no la mueve).
    if (body && ProductosService.CAMPOS_PRECIO.some((k) => body[k] !== undefined && body[k] !== null)) {
      const { data: actual } = await this.supabase
        .getClient()
        .from('productos')
        .select(`${costos}, lista1, lista2, lista3`)
        .eq('id', id)
        .maybeSingle();
      if (ProductosService.cambioDePrecio(body, actual as any)) {
        body = { ...body, precio_actualizado_at: new Date().toISOString() };
      }
    }
    const { data, error } = await this.supabase
      .getClient()
      .from('productos')
      .update(body)
      .eq('id', id)
      .select()
      .single();
    if (error) throw new BadRequestException(error.message);

    // Completar SKU/costo en los ítems de cotizaciones que quedaron vacíos.
    // Best effort: si falla, el producto igual quedó guardado.
    let propagado = { sku: 0, costo: 0 };
    if (propagar) {
      try {
        propagado = await this.propagarAItems(anterior, data as any);
      } catch (e: any) {
        this.logger.warn(`Propagación a cotizaciones falló: ${e?.message || e}`);
      }
    }
    // SKU recién asignado (o cambiado): el producto se crea en Bsale.
    const skuAhora = String((data as any)?.sku || '').replace(/\s+/g, '').toUpperCase();
    const skuAntes = String(anterior?.sku || '').replace(/\s+/g, '').toUpperCase();
    // Con SKU nuevo o cambiado se envía (si era transitorio en Bsale, se le pone el SKU a su variante);
    // un transitorio sin SKU que aún no está en Bsale se envía al editarlo (2026-10-07).
    // (2026-10-09) Un producto que YA está en Bsale y cambia de nombre, marca,
    // categoría, formato o precios se actualiza allá (pedido de Ariel).
    const cambiaDatos = ['nombre', 'marca', 'categoria', 'formato'].some(
      (k) => body?.[k] !== undefined && String(body[k] ?? '').trim() !== String(anterior?.[k] ?? '').trim(),
    );
    // Los precios se comparan como números («25126» y 25126.00 son lo mismo).
    const cambiaPrecios = ['lista1', 'lista2'].some(
      (k) => body?.[k] !== undefined && body?.[k] !== null && (Number(body[k]) || 0) !== (Number(anterior?.[k]) || 0),
    );
    const tocaBsale = cambiaDatos || cambiaPrecios;
    // (2026-11-19) Un «Temporal» sin SKU tampoco se envía a Bsale al editarlo.
    const inactivo = String((data as any)?.estado || '') === 'Inactivo' || (!skuAhora && ProductosService.esTemporal(data as any));
    const bsale = skuAhora && skuAhora !== skuAntes
      ? await this.enviarABsale(data, skuAntes ? `SKU cambiado (antes ${skuAntes})` : 'SKU asignado')
      : !skuAhora && !(data as any)?.bsale_variant_id && !inactivo
        ? await this.enviarABsale(data, 'transitorio editado')
        : (data as any)?.bsale_variant_id && tocaBsale
          ? await this.actualizarEnBsale(data, 'producto editado')
          // (2026-11-05) Con SKU pero sin enlazar a Bsale (casi todo el catálogo
          // existía allá desde antes): antes el cambio no se enviaba.
          : skuAhora && tocaBsale && !inactivo
            ? await this.enviarCambiosABsale(data, 'producto editado', !cambiaDatos)
            : null;

    // (2026-11-05) Historial y aviso del cambio de precio. No frena el guardado.
    if (this.preciosCambios) {
      const cambios = cambiosDePrecio(anterior, body, data as any);
      if (cambios.length) void this.preciosCambios.registrar(cambios, { usuario, origen: 'edicion' });
    }
    return { ...(data as any), propagado, ...(bsale ? { bsale } : {}) };
  }

  async remove(id: number) {
    const { error } = await this.supabase
      .getClient()
      .from('productos')
      .delete()
      .eq('id', id);
    if (error) throw new BadRequestException(error.message);
    return { deleted: true };
  }

  async uploadImage(file: Express.Multer.File, sku: string) {
    const ext = file.originalname.split('.').pop()?.toLowerCase() || 'jpg';
    const safeSku = (sku || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9_-]/g, '_');
    const fileName = safeSku
      ? `productos/${safeSku}.${ext}`
      : `productos/${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;

    const { error } = await this.supabase
      .getClient()
      .storage.from('product-images')
      .upload(fileName, file.buffer, {
        contentType: file.mimetype || 'image/jpeg',
        upsert: true,
      });
    if (error) throw new BadRequestException(error.message);
    return { path: fileName };
  }

  /* (2026-11-05) El módulo «Campañas» (precio fijo por SKU, tablas
     product_campaigns) se eliminó a pedido de Ariel: queda solo Campañas de
     margen. La ruta se conserva respondiendo vacío para las pantallas y la app
     móvil que todavía la consultan: ningún precio fijo de campaña vuelve a
     aplicarse. */
  async getCampaignPrices() {
    return [];
  }
}
