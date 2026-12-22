import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';
import { ProductosService } from '../productos/productos.service';

/* ── Crear productos desde el Explorador de Precios (2026-10-07) ─────────────
   Pedido de Ariel: "crear un botón de creación de productos en el explorador
   de precios (solamente el explorador de Amsodent, el del portal cliente
   queda igual). Quedarían como producto transitorio porque no tendrán toda
   la información necesaria. Además se debe identificar cuando uno ya se
   encuentre creado porque será el mismo link de referencia".
   · Se crea en `productos` con estado «Transitorio», sin SKU, con nombre,
     categoría y formato (las únicas columnas obligatorias), marca, costo y
     listas si se indican, la imagen de la tienda (se descarga y se sube al
     bucket product-images, como hace la ficha) y el link del resultado en
     `link_referencia`. Pasa por ProductosService.create: el mismo freno de
     duplicados por nombre + marca + formato y la misma marca canónica.
   · "Ya creado" = algún producto tiene ese link en link_referencia. Los
     vendedores pegan links con ?srsltid=… (Google), con o sin www y con la
     barra final: se comparan normalizados (host sin www + ruta, sin query).
   · (2026-10-08) Pedido de Ariel: "crear productos siempre y cuando no
     existan en nuestro listado; en los de la página de Amsodent, verificar
     si ese SKU no existe". Los resultados de nuestra web traen NUESTRO SKU:
     si ya hay un producto con él, está creado (y no se ofrece crear otro).
     Si no está, se crea con ese SKU (queda Transitorio igual: le falta la
     ficha) y, como el SKU ya vive en Bsale, el producto se enlaza allá. Los
     SKU de otras tiendas son códigos de ellas: no se comparan. */

export const CATEGORIAS_PRODUCTO = [
  'Prevención e Higiene', 'Consumibles', 'Blanqueamiento', 'Operatoria', 'Endodoncia', 'Periodoncia', 'Cirugía', 'Ortodoncia',
  'Equipos y Otros', 'Esterilización', 'Fresas y Pulido', 'Instrumental', 'Radiología', 'Impresión', 'Laboratorio', 'Insumos Médicos', 'Desinfección',
];

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36 AmsodentPortal/1.0 (+https://amsodent.cl)';
const IMAGEN_MAX = 5 * 1024 * 1024;
const EXT_IMAGEN: Record<string, string> = { 'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };

/** host sin www + ruta, sin protocolo, query, ancla ni barra final; en minúsculas. */
export function normalizarLink(url: any): string {
  const crudo = String(url ?? '').trim();
  if (!crudo) return '';
  try {
    const u = new URL(/^https?:\/\//i.test(crudo) ? crudo : `https://${crudo}`);
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    const ruta = decodeURIComponent(u.pathname).replace(/\/+$/, '').toLowerCase();
    return `${host}${ruta}`;
  } catch {
    return crudo.toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split(/[?#]/)[0].replace(/\/+$/, '');
  }
}

/* (2026-11-19) ¿La línea de un pedido del portal viene de OTRA casa dental?
   Trae el link (o el nombre) de una tienda que no es la nuestra. Lo pedido
   desde el Showroom, las Ofertas o el inventario del cliente no trae tienda.
   Mismo criterio que src/lib/origenItemPedido.js. */
export function esDeOtraCasa(it: any): boolean {
  const tienda = String(it?.tienda ?? '').trim();
  const url = String(it?.url ?? '').trim();
  if (!tienda && !url) return false;
  if (it?.oferta || it?.oferta_id || /^oferta\b/i.test(tienda) || /^mi inventario$/i.test(tienda)) return false;
  return !(/amsodent/i.test(tienda) || /amsodentmedical\.cl/i.test(url));
}

type Creado = { id: number; nombre: string; estado: string | null; sku: string | null };
const normSku = (v: any) => String(v ?? '').replace(/\s+/g, '').toUpperCase();
// Nombre para comparar: sin tildes, en minúsculas y con un solo espacio.
const normNombre = (v: any) => String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

const texto = (v: any, max: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
// Texto largo de la ficha (conserva saltos de línea), recortado.
const textoLargo = (v: any, max: number) => String(v ?? '').replace(/\r/g, '').trim().slice(0, max);
// Medida (kg / cm) con decimales; null si viene vacía, NaN si no es número.
const medida = (v: any): number | null => {
  if (v == null || String(v).trim() === '') return null;
  const n = Number(String(v).replace(',', '.'));
  return Number.isFinite(n) && n >= 0 ? n : NaN;
};
const monto = (v: any): number | null => {
  if (v == null || String(v).trim() === '') return null;
  const n = Math.round(Number(String(v).replace(/\./g, '').replace(',', '.')));
  return Number.isFinite(n) && n >= 0 ? n : NaN;
};

@Injectable()
export class ExploradorProductosService {
  private readonly logger = new Logger(ExploradorProductosService.name);
  private cache: { ts: number; porLink: Map<string, Creado>; porSku: Map<string, Creado>; porNombre: Map<string, Creado> } | null = null;

  constructor(
    private supabase: SupabaseService,
    private productos: ProductosService,
  ) {}

  /* Catálogo indexado por link de referencia normalizado y por SKU (caché de
     1 minuto; se borra al crear uno). ~5.700 productos, de a 1000. */
  private async indices(): Promise<{ porLink: Map<string, Creado>; porSku: Map<string, Creado>; porNombre: Map<string, Creado> }> {
    if (this.cache && Date.now() - this.cache.ts < 60 * 1000) return this.cache;
    const db = this.supabase.getClient();
    const porLink = new Map<string, Creado>();
    const porSku = new Map<string, Creado>();
    const porNombre = new Map<string, Creado>();
    for (let desde = 0; desde < 50000; desde += 1000) {
      const { data, error } = await db
        .from('productos')
        .select('id, nombre, estado, sku, link_referencia')
        .order('id', { ascending: true })
        .range(desde, desde + 999);
      if (error) { this.logger.warn(`No se pudo leer el catálogo para el explorador: ${error.message}`); break; }
      for (const p of data || []) {
        if (String((p as any).estado || '') === 'Inactivo') continue;
        const c: Creado = { id: Number((p as any).id), nombre: (p as any).nombre, estado: (p as any).estado ?? null, sku: (p as any).sku ?? null };
        const k = normalizarLink((p as any).link_referencia);
        // Si dos productos comparten link o SKU, manda el primero creado.
        if (k && !porLink.has(k)) porLink.set(k, c);
        const s = normSku((p as any).sku);
        if (s && !porSku.has(s)) porSku.set(s, c);
        const n = normNombre((p as any).nombre);
        if (n && !porNombre.has(n)) porNombre.set(n, c);
      }
      if (!data || data.length < 1000) break;
    }
    this.cache = { ts: Date.now(), porLink, porSku, porNombre };
    return this.cache;
  }

  /* (2026-11-17) ¿Están en el catálogo los productos de un pedido del portal?
     Pedido de Ariel: «al recibir pedidos desde el portal hay productos que no
     están creados… en cada fila de estos productos debe aparecer un botón
     "Crear Transitorio"». Mismo orden con que la cotización calza las líneas
     del pedido: por SKU, luego por nombre exacto; el link de la tienda solo
     vale cuando la línea no trae SKU (las variantes de una familia comparten
     link y cada una es un producto distinto). Devuelve, en el mismo orden, el
     producto del catálogo o null. */
  async enCatalogo(items: any[]): Promise<(Creado | null)[]> {
    const lista = (Array.isArray(items) ? items : []).slice(0, 400);
    if (!lista.length) return [];
    const idx = await this.indices();
    return lista.map((it) => {
      const link = normalizarLink(it?.url);
      /* (2026-11-19) El código que trae un hallazgo de OTRA casa dental es el de
         esa tienda, no un SKU nuestro («BIS-H3301P», «000000009169»): no se
         compara con el catálogo y el producto se reconoce por su link. Antes,
         una línea así creada desde el pedido seguía saliendo «sin crear». */
      const sku = esDeOtraCasa(it) ? '' : normSku(it?.sku);
      return (sku ? idx.porSku.get(sku) : null) || (!sku && link ? idx.porLink.get(link) : null) || idx.porNombre.get(normNombre(it?.nombre)) || null;
    });
  }

  private async porLink(): Promise<Map<string, Creado>> {
    return (await this.indices()).porLink;
  }

  /* El producto del catálogo que corresponde a un resultado: por link (toda
     tienda) o, en nuestra web, por SKU (el principal o el de una variante). */
  private existente(it: any, idx: { porLink: Map<string, Creado>; porSku: Map<string, Creado> }): Creado | null {
    const porLink = idx.porLink.get(normalizarLink(it?.url));
    /* (2026-11-17) En nuestra web una familia con variantes comparte link: si
       la línea trae SU SKU y el producto de ese link tiene otro, es una
       variante hermana, no el mismo producto (antes la segunda variante de una
       familia salía «ya creada» y no se podía crear). */
    const skuPropio = String(it?.tienda || '') === 'amsodent' ? normSku(it?.sku) : '';
    if (porLink && !(skuPropio && porLink.sku && normSku(porLink.sku) !== skuPropio)) return porLink;
    if (String(it?.tienda || '') !== 'amsodent') return null;
    const skus = [it?.sku, ...(Array.isArray(it?.variantes) ? it.variantes.map((v: any) => v?.sku) : [])].map(normSku).filter(Boolean);
    for (const s of skus) { const p = idx.porSku.get(s); if (p) return p; }
    return null;
  }

  /* Marca en el resultado del explorador los que ya están creados. No toca el
     objeto original: el explorador lo guarda en su caché. */
  async anotar(resultado: any) {
    const items: any[] = Array.isArray(resultado?.items) ? resultado.items : [];
    if (!items.length) return resultado;
    const idx = await this.indices();
    return {
      ...resultado,
      items: items.map((it) => {
        const p = this.existente(it, idx);
        return p ? { ...it, producto_creado: p } : it;
      }),
    };
  }

  /* Baja la imagen de la tienda y la sube al bucket de productos. Si falla,
     el producto se crea igual, sin imagen, con un aviso. */
  private async subirImagen(url: string): Promise<{ path: string | null; aviso: string | null }> {
    if (!/^https?:\/\//i.test(url || '')) return { path: null, aviso: null };
    try {
      const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'image/*' }, signal: AbortSignal.timeout(12000) });
      if (!r.ok) return { path: null, aviso: `La imagen de la tienda no se pudo descargar (HTTP ${r.status}): súbela desde Productos.` };
      const tipo = String(r.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      const ext = EXT_IMAGEN[tipo];
      if (!ext) return { path: null, aviso: 'La tienda no entregó una imagen JPG, PNG, WEBP o GIF: súbela desde Productos.' };
      const buffer = Buffer.from(await r.arrayBuffer());
      if (!buffer.length || buffer.length > IMAGEN_MAX) return { path: null, aviso: 'La imagen de la tienda pesa más de 5 MB: súbela desde Productos.' };
      const subida = await this.productos.uploadImage({ originalname: `explorador.${ext}`, buffer, mimetype: tipo } as any, '');
      return { path: subida.path, aviso: null };
    } catch (e: any) {
      return { path: null, aviso: `La imagen de la tienda no se pudo descargar (${e?.name === 'TimeoutError' ? 'tardó demasiado' : e?.message || e}): súbela desde Productos.` };
    }
  }

  async crear(usuario: { email?: string | null }, body: any) {
    const simular = body?.simular === true;
    const url = String(body?.url || '').trim();
    const problemas: { codigo: string; mensaje: string }[] = [];
    /* (2026-11-17) Desde Pedidos del Portal también se crean productos que no
       tienen página (lo que el cliente pidió desde su inventario y no se
       encontró en nuestra web): `sin_link` deja crear sin link de referencia. */
    const sinLink = body?.sin_link === true && !url;
    if (!sinLink && !/^https?:\/\/[^\s]+$/i.test(url)) problemas.push({ codigo: 'url', mensaje: 'Falta el link del producto en la tienda.' });
    /* (2026-11-19) Pedidos de Ariel sobre los productos que se crean desde un
       pedido del portal (`desde_pedido`):
         · «solo crear el producto con la información que se trae desde la
           página»: ya no se exige la ficha técnica, las dimensiones, el costo
           ni las listas. Solo lo que la base obliga: nombre, categoría y
           formato. Lo demás se guarda si viene y se completa después.
         · los de OTRA casa dental «no deben crearse como transitorios»: quedan
           en estado «Temporal» (ver ProductosService.esTemporal), sin SKU (el
           código de la otra tienda no es nuestro) y sin ir a Bsale.
       El Explorador de Productos sigue igual: transitorio con todos los campos. */
    const desdePedido = body?.desde_pedido === true;
    const temporal = desdePedido && esDeOtraCasa({ url, tienda: body?.tienda });
    const nombre = texto(body?.nombre, 200);
    if (nombre.length < 3) problemas.push({ codigo: 'nombre', mensaje: 'Escribe el nombre del producto.' });
    const categoria = texto(body?.categoria, 60);
    if (!CATEGORIAS_PRODUCTO.includes(categoria)) problemas.push({ codigo: 'categoria', mensaje: 'Elige la categoría.' });
    const formato = texto(body?.formato, 80);
    if (!formato) problemas.push({ codigo: 'formato', mensaje: 'Indica el formato (unidad, caja, frasco…).' });
    const marca = texto(body?.marca, 80) || null;
    const costo = monto(body?.costo);
    // (2026-12-22) Costo 2 (listas 2 y 3): opcional; sin él se usa el costo 1.
    const costo2 = monto(body?.costo2);
    if (Number.isNaN(costo2)) problemas.push({ codigo: 'costo2', mensaje: 'El costo 2 debe ser un monto en pesos.' });
    const lista1 = monto(body?.lista1);
    const lista2 = monto(body?.lista2);
    // (2026-10-09) Pedido de Ariel: todos los campos obligatorios salvo la marca.
    for (const [k, v, etiqueta] of [['costo', costo, 'El costo neto'], ['lista1', lista1, 'La lista 1'], ['lista2', lista2, 'La lista 2']] as const) {
      if (Number.isNaN(v)) problemas.push({ codigo: k, mensaje: `${etiqueta} debe ser un monto en pesos.` });
      else if (!desdePedido && !(Number(v) > 0)) problemas.push({ codigo: k, mensaje: `${etiqueta} es obligatorio.` });
    }
    // (2026-10-09) Los mismos campos que Productos → Crear, con sus obligatorios:
    // ficha técnica (presentación, descripción, composición, uso, beneficios),
    // dimensiones (peso, alto, largo, ancho) y venta showroom opcional.
    const ficha: Record<string, string | null> = {};
    for (const [k, etiqueta, obligatorio] of [
      ['presentacion', 'la presentación', true], ['descripcion', 'la descripción', true], ['composicion', 'la composición', true],
      ['uso_indicaciones', 'el uso / indicaciones', true], ['beneficios', 'los beneficios', true],
      ['modo_uso', 'el modo de uso', false], ['almacenamiento', 'el almacenamiento', false], ['datos_clave', 'los datos clave', false],
    ] as const) {
      const v = textoLargo(body?.[k], 2000);
      ficha[k] = v || null;
      if (obligatorio && !desdePedido && !v) problemas.push({ codigo: k, mensaje: `Escribe ${etiqueta} del producto${k === 'descripcion' ? ' (la trae la tienda cuando la publica)' : ''}.` });
    }
    const descripcion = ficha.descripcion || '';
    const medidas: Record<string, number | null> = {};
    for (const [k, etiqueta] of [['peso', 'El peso (kg)'], ['alto', 'El alto (cm)'], ['largo', 'El largo (cm)'], ['ancho', 'El ancho (cm)']] as const) {
      const v = medida(body?.[k]);
      medidas[k] = v;
      if (desdePedido && v == null) continue; // desde un pedido las medidas no se piden
      if (v == null || Number.isNaN(v)) problemas.push({ codigo: k, mensaje: `${etiqueta} es obligatorio y debe ser un número.` });
      else if (!(v > 0)) problemas.push({ codigo: k, mensaje: `${etiqueta} debe ser mayor que 0.` });
    }
    const precioSugerido = monto(body?.precio_sugerido);
    if (Number.isNaN(precioSugerido)) problemas.push({ codigo: 'precio_sugerido', mensaje: 'El precio showroom debe ser un monto en pesos.' });

    // ¿Ya existe un producto con este link o con este SKU? El SKU viene de
    // nuestra web o, desde 2026-10-09, escrito a mano (como en Productos).
    const esAmsodent = String(body?.tienda || '') === 'amsodent';
    // Un producto de otra casa dental no lleva SKU: el código de esa tienda no es nuestro.
    const skuWeb = temporal ? '' : normSku(body?.sku);
    // `existente` revisa el SKU cuando la tienda es la nuestra: con SKU escrito a mano se revisa igual.
    const idx = await this.indices();
    const existente = url
      ? this.existente({ url, tienda: skuWeb ? 'amsodent' : body?.tienda, sku: skuWeb }, idx)
      : skuWeb ? idx.porSku.get(skuWeb) || null : null;
    if (existente) {
      return { ya_existe: true, producto: existente, problemas: [{ codigo: 'ya_existe', mensaje: `Ya está creado: «${existente.nombre}» (${existente.sku ? `SKU ${existente.sku}` : 'sin SKU'}, ${existente.estado || 'sin estado'}).` }] };
    }

    const fila: Record<string, any> = {
      // De nuestra web viene nuestro SKU: queda con él (y se enlaza en Bsale). De otras tiendas, sin SKU.
      sku: skuWeb || null, estado: temporal ? 'Temporal' : 'Transitorio', nombre, marca, categoria, formato, link_referencia: url || null,
      ...ficha,
      ...(Object.values(medidas).every((v) => v != null && !Number.isNaN(v)) ? medidas : {}),
      ...(precioSugerido != null && !Number.isNaN(precioSugerido) && precioSugerido > 0 ? { precio_sugerido: precioSugerido } : {}),
      ...(costo != null && !Number.isNaN(costo) ? { costo } : {}),
      ...(costo2 != null && !Number.isNaN(costo2) && costo2 > 0 ? { costo2 } : {}),
      ...(lista1 != null && !Number.isNaN(lista1) ? { lista1 } : {}),
      ...(lista2 != null && !Number.isNaN(lista2) ? { lista2 } : {}),
      creado_por: usuario?.email || null,
    };
    const avisos: string[] = [];
    if (problemas.length) return { simulacion: simular, bloqueada: true, problemas, avisos };
    if (skuWeb) avisos.unshift(esAmsodent ? `Queda con el SKU ${skuWeb} de nuestra web; si ya existe en Bsale, se enlaza a esa variante.` : `Queda con el SKU ${skuWeb}; si ya existe en Bsale, se enlaza a esa variante.`);
    if (temporal) avisos.push('Queda como «Temporal»: es de otra casa dental, no lleva SKU y no se envía a Bsale ni al Sheet de precios.');
    if (desdePedido) {
      const faltan = [!(Number(costo) > 0) && 'el costo', !(Number(lista1) > 0) && 'el precio', !ficha.descripcion && 'la descripción'].filter(Boolean);
      if (faltan.length) avisos.push(`Se crea solo con lo que trae la página: falta ${faltan.join(', ')}. Se completa en la ficha del producto o al cotizar.`);
    }
    void descripcion;
    if (simular) return { simulacion: true, problemas, avisos, producto: fila, imagen: body?.imagen || null };

    let creado: any;
    try {
      creado = await this.productos.create({ ...fila, ...(body?.permitir_duplicado === true ? { permitir_duplicado: true } : {}) });
    } catch (e: any) {
      const msg = String(e?.response?.message || e?.message || e);
      if (/^DUPLICADO/.test(msg)) return { duplicado: true, problemas: [{ codigo: 'duplicado', mensaje: msg.replace(/^DUPLICADO:\s*/, '') }], avisos };
      throw new BadRequestException(msg);
    }
    this.cache = null;
    // La imagen va después de crear: si el freno de duplicados lo detiene, no queda una imagen huérfana en el bucket.
    const img = await this.subirImagen(String(body?.imagen || ''));
    if (img.aviso) avisos.push(img.aviso);
    if (img.path && creado?.id) {
      const { error } = await this.supabase.getClient().from('productos').update({ imagen_url: img.path }).eq('id', Number(creado.id));
      if (error) avisos.push(`El producto quedó creado, pero sin imagen (${error.message}): súbela desde Productos.`);
    }
    this.logger.log(`Explorador: producto ${temporal ? 'temporal' : 'transitorio'} #${creado?.id} «${nombre}» desde ${url || 'un pedido del portal (sin página)'}${desdePedido ? ' (pedido del portal)' : ''} por ${usuario?.email}`);
    const bsale = creado?.bsale;
    if (bsale?.estado === 'error') avisos.push(`No se pudo enlazar en Bsale: ${bsale.mensaje || 'error'}.`);
    return { creado: true, producto: { id: Number(creado?.id), nombre: creado?.nombre ?? nombre, estado: creado?.estado ?? (temporal ? 'Temporal' : 'Transitorio'), sku: skuWeb || null }, avisos, bsale: bsale ? { estado: bsale.estado, variante_id: bsale.variante_id ?? null } : null };
  }
}
