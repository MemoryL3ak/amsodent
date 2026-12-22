import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { createHash } from 'crypto';
import { SupabaseService } from '../supabase/supabase.service';
import { columnasCosto } from './costos';
import { costoMayor } from './costos-recepcion';
import { CambioCatalogo, CotizacionAbierta, CotizacionPlan, DIAS_ADJUDICADAS, ESTADOS_ABIERTOS, ESTADO_ADJUDICADA, Grupo, ItemCotizacion, Valores, cambiosPropuestos, detalleAccion, planificarCotizaciones, resumenAfectada, traeCosto } from './precios-cotizaciones';

/* ── Cambios de precio → cotizaciones abiertas (2026-12-10) ─────────────────
   Ver precios-cotizaciones.ts (la regla). Siempre en dos pasos, como el resto
   de la pantalla: «Simular» lista qué cotizaciones y líneas cambiarían (y
   cuáles quedan fuera y por qué) sin escribir nada; «Actualizar» aplica solo
   las cotizaciones elegidas y solo si siguen igual que en la simulación (cada
   una lleva su huella). Cada cotización actualizada deja su rastro en el
   historial de acciones (licitaciones_acciones, accion «items»).

   La pantalla manda, por producto, los valores ANTES del cambio (los devuelve
   el guardado). Los valores nuevos los pone el servidor: son los del catálogo
   hoy. Excepción: el alza de costo MOMENTÁNEA no cambia el catálogo; ahí el
   costo nuevo es el de la línea de la recepción (linea_id), que se valida. */

const DIAS_PERMITIDOS = [30, 60, 90, 180, 365, 0];
const MAX_PRODUCTOS = 3000;
const MAX_MANUALES = 40; // cotizaciones agregadas a mano por vez
const COLUMNAS_COT = 'id, id_licitacion, nombre, nombre_entidad, estado, tipo_cliente, tipo_compra, lista_precios, flete_estimado, fecha_hora_cierre, created_at, margen_aprobado, vendedor_nombre, vendedor_correo, creado_por, fecha_adjudicada';
const COLUMNAS_ITEM = ['id', 'licitacion_id', 'sku', 'producto', 'cantidad', 'valor_unitario', 'costo', 'total', 'campana_margen_id'];
const num = (v: any): number | null => (v === undefined || v === null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const columnaFaltante = (e: any): string | null => {
  const m = String(e?.message || '').match(/column [\w.]*?\.?"?(\w+)"? does not exist|Could not find the '(\w+)' column/i);
  return m ? m[1] || m[2] : null;
};

// `alza`: el cambio viene de resolver un alza de costo (momentánea o definitiva).
type Entrada = { producto_id: number; antes: Valores; linea_id: number | null; alza: boolean };

@Injectable()
export class PreciosCotizacionesService {
  private readonly logger = new Logger(PreciosCotizacionesService.name);

  constructor(private supabase: SupabaseService) {}

  private get db() {
    return this.supabase.getClient();
  }

  private normalizar(entrada: any): Entrada[] {
    const lista = Array.isArray(entrada) ? entrada : [];
    if (lista.length > MAX_PRODUCTOS) throw new BadRequestException(`Son más de ${MAX_PRODUCTOS} productos: revísalos por partes.`);
    const porId = new Map<number, Entrada>();
    for (const c of lista) {
      const id = Number(c?.producto_id);
      if (!Number.isInteger(id) || id <= 0) continue;
      const antes: Valores = {};
      for (const k of ['costo', 'costo2', 'lista1', 'lista2', 'lista3'] as const) {
        const v = num(c?.antes?.[k]);
        if (v != null && v >= 0) antes[k] = v;
      }
      const linea = Number(c?.linea_id);
      const lineaId = Number.isInteger(linea) && linea > 0 ? linea : null;
      porId.set(id, { producto_id: id, antes, linea_id: lineaId, alza: lineaId != null || ['definitiva', 'momentanea'].includes(String(c?.origen || '')) });
    }
    return [...porId.values()];
  }

  /* Valores de ahora: los del catálogo (y el costo de la recepción en el alza momentánea). */
  private async cambiosDeCatalogo(entradas: Entrada[], verCostos: boolean): Promise<{ cambios: CambioCatalogo[]; sinSku: number }> {
    const productos = new Map<number, any>();
    const ids = entradas.map((e) => e.producto_id);
    const costos = await columnasCosto(this.db);
    for (let i = 0; i < ids.length; i += 200) {
      const { data, error } = await this.db.from('productos').select(`id, sku, nombre, ${costos}, lista1, lista2, lista3`).in('id', ids.slice(i, i + 200));
      if (error) throw new BadRequestException(error.message);
      for (const p of (data || []) as any[]) productos.set(Number(p.id), p);
    }
    const lineas = new Map<number, any>();
    const idsLinea = verCostos ? entradas.map((e) => e.linea_id).filter((x): x is number => x != null) : [];
    for (let i = 0; i < idsLinea.length; i += 200) {
      let r: any = await this.db.from('recepcion_stock_lineas').select('id, producto_id, costo_unitario, costo_decision').in('id', idsLinea.slice(i, i + 200));
      if (r.error && columnaFaltante(r.error)) r = await this.db.from('recepcion_stock_lineas').select('id, producto_id, costo_unitario').in('id', idsLinea.slice(i, i + 200));
      if (r.error) throw new BadRequestException(r.error.message);
      for (const l of (r.data || []) as any[]) lineas.set(Number(l.id), l);
    }

    const cambios: CambioCatalogo[] = [];
    let sinSku = 0;
    for (const e of entradas) {
      const p = productos.get(e.producto_id);
      if (!p) continue;
      if (!String(p.sku || '').trim()) { sinSku++; continue; }
      const ahora: Valores = { lista1: num(p.lista1) ?? 0, lista2: num(p.lista2) ?? 0, lista3: num(p.lista3) ?? 0 };
      const antes: Valores = { ...e.antes };
      if (verCostos) {
        ahora.costo = num(p.costo) ?? 0;
        if ('costo2' in p) ahora.costo2 = num(p.costo2) ?? 0;
        const l = e.linea_id != null ? lineas.get(e.linea_id) : null;
        // Alza momentánea: el costo de la recepción, solo si la línea es de ese producto y se marcó momentánea.
        if (l && Number(l.producto_id) === e.producto_id && (l.costo_decision === undefined || l.costo_decision === 'momentanea')) {
          // (2026-12-22) Vale para cada costo que esa recepción supera (el 1, el 2 o los dos).
          const recibido = Math.round((Number(l.costo_unitario) || 0) * 100) / 100;
          if (costoMayor(recibido, ahora.costo)) ahora.costo = recibido;
          if (Number(ahora.costo2) > 0 && costoMayor(recibido, ahora.costo2)) ahora.costo2 = recibido;
        }
      } else {
        delete antes.costo;
        delete antes.costo2;
      }
      cambios.push({ producto_id: e.producto_id, sku: String(p.sku).trim(), nombre: p.nombre || null, antes, ahora, ...(e.alza ? { soloAdjudicadas: true } : {}) });
    }
    return { cambios, sinSku };
  }

  private async cotizacionesAbiertas(dias: number): Promise<CotizacionAbierta[]> {
    const todas: CotizacionAbierta[] = [];
    const desde = dias > 0 ? new Date(Date.now() - dias * 86400000).toISOString() : null;
    for (let inicio = 0; inicio < 20000; inicio += 1000) {
      let q = this.db.from('licitaciones').select(COLUMNAS_COT).in('estado', ESTADOS_ABIERTOS);
      if (desde) q = q.gte('created_at', desde);
      const { data, error } = await q.order('id', { ascending: true }).range(inicio, inicio + 999);
      if (error) throw new BadRequestException(error.message);
      todas.push(...((data || []) as any[]));
      if ((data || []).length < 1000) break;
    }
    return todas;
  }

  /* (2026-12-18) Adjudicadas en los últimos 30 días: a estas solo se les cambia el costo. */
  private async cotizacionesAdjudicadas(): Promise<CotizacionAbierta[]> {
    const desde = new Date(Date.now() - DIAS_ADJUDICADAS * 86400000).toISOString().slice(0, 10);
    const todas: CotizacionAbierta[] = [];
    for (let inicio = 0; inicio < 10000; inicio += 1000) {
      const { data, error } = await this.db.from('licitaciones').select(COLUMNAS_COT).eq('estado', ESTADO_ADJUDICADA).gte('fecha_adjudicada', desde)
        .order('id', { ascending: true }).range(inicio, inicio + 999);
      if (error) throw new BadRequestException(error.message);
      todas.push(...((data || []) as any[]));
      if ((data || []).length < 1000) break;
    }
    return todas;
  }

  private idsManuales(entrada: any): number[] {
    const ids = [...new Set((Array.isArray(entrada) ? entrada : []).map((x: any) => Number(x?.id ?? x)).filter((n) => Number.isInteger(n) && n > 0))];
    if (ids.length > MAX_MANUALES) throw new BadRequestException(`Son más de ${MAX_MANUALES} cotizaciones agregadas a mano: aplícalas por partes.`);
    return ids;
  }

  /* Para «Agregar otra cotización»: por número, código de Mercado Público o cliente. Cualquier estado. */
  async buscar(texto: any) {
    const q = String(texto ?? '').replace(/[,()%*\\"']/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
    if (q.length < 2) return { cotizaciones: [] };
    const filtros = [`id_licitacion.ilike.%${q}%`, `nombre_entidad.ilike.%${q}%`];
    if (/^\d{1,9}$/.test(q)) filtros.unshift(`id.eq.${q}`);
    const { data, error } = await this.db.from('licitaciones').select('id, id_licitacion, nombre_entidad, estado, fecha_adjudicada, created_at')
      .or(filtros.join(',')).order('id', { ascending: false }).limit(12);
    if (error) throw new BadRequestException(error.message);
    return {
      cotizaciones: ((data || []) as any[]).map((c) => ({
        id: Number(c.id), codigo: String(c.id_licitacion || c.id), cliente: String(c.nombre_entidad || ''), estado: String(c.estado || ''),
        adjudicada: c.fecha_adjudicada || null, creada: c.created_at || null,
      })),
    };
  }

  private async itemsDe(ids: number[]): Promise<ItemCotizacion[]> {
    let columnas = [...COLUMNAS_ITEM];
    const out: ItemCotizacion[] = [];
    for (let i = 0; i < ids.length; i += 150) {
      const parte = ids.slice(i, i + 150);
      for (let intento = 0; intento < 4; intento++) {
        const { data, error } = await this.db.from('items_licitacion').select(columnas.join(', ')).in('licitacion_id', parte).range(0, 49999);
        if (!error) { out.push(...((data || []) as any[])); break; }
        // Columna aún sin migrar (costo, campaña): se lee sin ella.
        const falta = columnaFaltante(error);
        if (!falta || !columnas.includes(falta) || ['id', 'licitacion_id', 'sku', 'cantidad', 'valor_unitario'].includes(falta)) throw new BadRequestException(error.message);
        columnas = columnas.filter((c) => c !== falta);
      }
    }
    return out;
  }

  private async documentosDe(ids: number[]): Promise<Map<number, string[]>> {
    const mapa = new Map<number, string[]>();
    for (let i = 0; i < ids.length; i += 150) {
      const { data, error } = await this.db.from('licitacion_documentos').select('licitacion_id, tipo').in('licitacion_id', ids.slice(i, i + 150)).range(0, 49999);
      if (error) throw new BadRequestException(error.message);
      for (const d of (data || []) as any[]) {
        const id = Number(d.licitacion_id);
        mapa.set(id, [...(mapa.get(id) || []), String(d.tipo || 'documento')]);
      }
    }
    return mapa;
  }

  private huella(c: CotizacionPlan) {
    return createHash('sha256').update(JSON.stringify({ id: c.id, e: c.escrituras })).digest('hex').slice(0, 24);
  }

  private async planificar(entrada: any, diasIn: any, verCostos: boolean, manuales: number[] = []) {
    const entradas = this.normalizar(entrada);
    const { cambios, sinSku } = await this.cambiosDeCatalogo(entradas, verCostos);
    return this.planDe(cambios, sinSku, diasIn, verCostos, manuales);
  }

  /* El plan para un conjunto de cambios ya armado (guardados o todavía propuestos).
     (2026-12-18) Además de las abiertas entran las adjudicadas de los últimos 30
     días —solo si el cambio trae un costo nuevo y la persona ve costos— y las
     que se agregaron a mano (`manuales`). */
  private async planDe(cambios: CambioCatalogo[], sinSku: number, diasIn: any, verCostos: boolean, manuales: number[] = []) {
    const dias = DIAS_PERMITIDOS.includes(Number(diasIn)) ? Number(diasIn) : 90;
    // (2026-12-18) Un alza de costo no va a las abiertas: solo se leen si hay algún cambio de la grilla de precios.
    const conAbiertas = cambios.some((c) => !c.soloAdjudicadas);
    if (!cambios.length) return { dias, cambios, sinSku, cotizaciones: [] as CotizacionPlan[], excluidas: [] as any[], revisadas: 0, adjudicadas: 0, conAbiertas };
    const hayCosto = verCostos && cambios.some(traeCosto);
    const abiertas = conAbiertas ? await this.cotizacionesAbiertas(dias) : [];
    const adjudicadas = hayCosto ? await this.cotizacionesAdjudicadas() : [];
    let aMano: CotizacionAbierta[] = [];
    if (manuales.length) {
      const { data, error } = await this.db.from('licitaciones').select(COLUMNAS_COT).in('id', manuales);
      if (error) throw new BadRequestException(error.message);
      aMano = (data || []) as any[];
    }
    // Una cotización cuenta una vez; la agregada a mano manda sobre los otros dos grupos.
    const grupos = new Map<number, Grupo>();
    const porId = new Map<number, CotizacionAbierta>();
    for (const c of abiertas) porId.set(Number(c.id), c);
    for (const c of adjudicadas) { porId.set(Number(c.id), c); grupos.set(Number(c.id), 'adjudicada'); }
    for (const c of aMano) { porId.set(Number(c.id), c); grupos.set(Number(c.id), 'manual'); }
    const todas = [...porId.values()];

    const items = await this.itemsDe(todas.map((c) => Number(c.id)));
    const skus = new Set(cambios.map((c) => c.sku.toUpperCase()));
    const conProducto = new Set(items.filter((it) => skus.has(String(it.sku || '').trim().toUpperCase())).map((it) => Number(it.licitacion_id)));
    for (const c of aMano) conProducto.add(Number(c.id)); // la agregada a mano siempre se evalúa (y si no aplica, se explica)
    const documentos = await this.documentosDe([...conProducto]);
    const plan = planificarCotizaciones(
      todas.filter((c) => conProducto.has(Number(c.id))),
      items.filter((it) => conProducto.has(Number(it.licitacion_id))),
      cambios,
      { ahora: new Date(), documentos, verCostos, grupos },
    );
    return { dias, cambios, sinSku, ...plan, revisadas: abiertas.length, adjudicadas: adjudicadas.length, conAbiertas };
  }

  /* (2026-12-17) Aviso ANTES de guardar: qué cotizaciones abiertas verían
     cambiar su margen con un cambio que todavía no se hace. Recibe lo que la
     persona está por guardar ({ producto_id, ahora: { costo, lista1… } }); los
     valores de antes son los del catálogo. No escribe nada. */
  async afectadas(entrada: any, dias: any, verCostos: boolean, alza = false) {
    const lista = Array.isArray(entrada) ? entrada : [];
    if (lista.length > MAX_PRODUCTOS) throw new BadRequestException(`Son más de ${MAX_PRODUCTOS} productos: revísalos por partes.`);
    const propuestos = new Map<number, { producto_id: number; ahora: Valores }>();
    for (const c of lista) {
      const id = Number(c?.producto_id);
      if (!Number.isInteger(id) || id <= 0) continue;
      const ahora: Valores = {};
      for (const k of ['costo', 'costo2', 'lista1', 'lista2', 'lista3'] as const) {
        const v = num(c?.ahora?.[k]);
        if (v != null && v >= 0) ahora[k] = v;
      }
      propuestos.set(id, { producto_id: id, ahora });
    }
    const ids = [...propuestos.keys()];
    const productos: any[] = [];
    const costos = await columnasCosto(this.db);
    for (let i = 0; i < ids.length; i += 200) {
      const { data, error } = await this.db.from('productos').select(`id, sku, nombre, ${costos}, lista1, lista2, lista3`).in('id', ids.slice(i, i + 200));
      if (error) throw new BadRequestException(error.message);
      productos.push(...((data || []) as any[]));
    }
    const { cambios, sinSku } = cambiosPropuestos(productos, [...propuestos.values()], verCostos);
    // Alza de costo (momentánea o definitiva): solo adjudicadas, y solo el costo.
    if (alza) for (const c of cambios) c.soloAdjudicadas = true;
    const p = await this.planDe(cambios, sinSku, dias, verCostos);
    return {
      previa: true,
      dias: p.dias,
      productos: p.cambios.length,
      sin_sku: p.sinSku,
      revisadas: p.revisadas,
      adjudicadas_revisadas: p.adjudicadas,
      adjudicadas_dias: DIAS_ADJUDICADAS,
      con_abiertas: p.conAbiertas,
      ver_costos: verCostos,
      cotizaciones: p.cotizaciones.map(resumenAfectada),
      excluidas: p.excluidas.length,
    };
  }

  async simular(entrada: any, dias: any, verCostos: boolean, manualesIn?: any) {
    const p = await this.planificar(entrada, dias, verCostos, this.idsManuales(manualesIn));
    return {
      simulacion: true,
      dias: p.dias,
      productos: p.cambios.length,
      sin_sku: p.sinSku,
      revisadas: p.revisadas,
      adjudicadas_revisadas: p.adjudicadas,
      adjudicadas_dias: DIAS_ADJUDICADAS,
      con_abiertas: p.conAbiertas,
      ver_costos: verCostos,
      cotizaciones: p.cotizaciones.map((c) => ({ ...c, escrituras: undefined, huella: this.huella(c), cambia_total: !!c.escrituras.totales })),
      excluidas: p.excluidas,
    };
  }

  async aplicar(entrada: any, dias: any, seleccion: any, usuario: string | null, verCostos: boolean, origen: string, manualesIn?: any) {
    const elegidas = new Map<number, string>();
    for (const s of Array.isArray(seleccion) ? seleccion : []) {
      const id = Number(s?.id);
      if (Number.isInteger(id) && id > 0) elegidas.set(id, String(s?.huella || ''));
    }
    if (!elegidas.size) throw new BadRequestException('Elige al menos una cotización para actualizar.');
    const p = await this.planificar(entrada, dias, verCostos, this.idsManuales(manualesIn));
    const porId = new Map(p.cotizaciones.map((c) => [c.id, c]));
    const errores: { id: number; codigo: string; mensaje: string }[] = [];
    const hechas: { id: number; codigo: string; lineas: number }[] = [];

    for (const [id, huella] of elegidas) {
      const c = porId.get(id);
      if (!c) {
        const fuera = p.excluidas.find((x: any) => x.id === id);
        errores.push({ id, codigo: fuera?.codigo || String(id), mensaje: fuera?.motivo || 'Ya no corresponde actualizarla (cambió su estado o sus líneas).' });
        continue;
      }
      if (this.huella(c) !== huella) {
        errores.push({ id, codigo: c.codigo, mensaje: 'Cambió desde la simulación: vuelve a simular.' });
        continue;
      }
      try {
        for (const it of c.escrituras.items) {
          const { id: itemId, ...valores } = it;
          const { error } = await this.db.from('items_licitacion').update(valores).eq('id', itemId).eq('licitacion_id', id);
          if (error) throw new Error(error.message);
        }
        if (c.escrituras.totales) {
          const { error } = await this.db.from('licitaciones').update(c.escrituras.totales).eq('id', id);
          if (error) throw new Error(error.message);
        }
        hechas.push({ id, codigo: c.codigo, lineas: c.lineas.length });
      } catch (e: any) {
        errores.push({ id, codigo: c.codigo, mensaje: String(e?.message || e).slice(0, 200) });
        continue;
      }
      // El rastro nunca hace fallar la actualización (la tabla puede faltar).
      try {
        const { error } = await this.db.from('licitaciones_acciones').insert({
          licitacion_id: id,
          accion: 'items',
          detalle: detalleAccion(c, origen).slice(0, 1000),
          cambios: { origen: 'actualizacion_precios', grupo: c.grupo, lineas: c.lineas.map((l) => ({ item_id: l.item_id, sku: l.sku, precio: [l.precio_antes, l.precio_despues], costo: [l.costo_antes, l.costo_despues] })), neto: [c.neto_antes, c.neto_despues] },
          usuario_email: usuario || null,
        });
        if (error) this.logger.warn(`Historial de acciones de la cotización ${id} sin registrar: ${error.message}`);
      } catch (e: any) {
        this.logger.warn(`Historial de acciones de la cotización ${id}: ${e?.message || e}`);
      }
    }
    this.logger.log(`Precios → cotizaciones: ${hechas.length} actualizadas, ${errores.length} con problema, por ${usuario || 'sin usuario'}`);
    return {
      actualizadas: hechas.length,
      lineas: hechas.reduce((a, h) => a + h.lineas, 0),
      errores,
      mensaje: `${hechas.length} cotización${hechas.length === 1 ? '' : 'es'} actualizada${hechas.length === 1 ? '' : 's'}${errores.length ? `; ${errores.length} no se ${errores.length === 1 ? 'pudo' : 'pudieron'} actualizar` : ''}.`,
    };
  }
}
