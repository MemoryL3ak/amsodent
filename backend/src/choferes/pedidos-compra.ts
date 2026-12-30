/* (2026-12-17) Pedido de Ariel: «cuando se genera un nuevo retiro, se debe
   permitir asignar a uno de los pedidos que se crea en consolidado de compra».
   El pedido de compra es el cierre numerado («Pedido Gestionado», Pedido N° X)
   del Consolidado de Gestión de compras. Acá va lo puro (sin base de datos). */

export type ProductoPedidoCompra = { sku: string; producto: string; cantidad: number };
export type PedidoCompra = {
  numero: number;
  proveedor_id: number | null;
  proveedor_nombre: string | null;
  gestionado_at: string | null;
  cotizaciones: number[];
  productos: ProductoPedidoCompra[];
  unidades: number;
};

/* Las filas del registro de Gestión de compras (una por cotización × producto)
   agrupadas por N° de pedido: cada producto una vez, con su cantidad sumada.
   (2026-12-30) Vale la cantidad editada en el Consolidado, y las líneas que se
   eliminaron ahí no van.
   Función pura, para probarla sin base de datos. */
export function agruparPedidosCompra(filas: any[], nombres: Map<number, string> = new Map()): Map<number, PedidoCompra> {
  const pedidos = new Map<number, PedidoCompra>();
  const porClave = new Map<number, Map<string, ProductoPedidoCompra>>();
  for (const f of Array.isArray(filas) ? filas : []) {
    const numero = Number(f?.numero_pedido);
    if (!Number.isInteger(numero) || numero <= 0 || f?.eliminado_at) continue;
    let p = pedidos.get(numero);
    if (!p) {
      const provId = Number(f.proveedor_id) || null;
      p = { numero, proveedor_id: provId, proveedor_nombre: (provId && nombres.get(provId)) || null, gestionado_at: f.gestionado_at || null, cotizaciones: [], productos: [], unidades: 0 };
      pedidos.set(numero, p);
      porClave.set(numero, new Map());
    }
    const cot = Number(f.licitacion_id);
    if (cot && !p.cotizaciones.includes(cot)) p.cotizaciones.push(cot);
    const sku = String(f.sku || '').trim();
    const producto = String(f.producto || '').trim();
    const clave = String(f.clave || sku || producto).trim().toLowerCase();
    if (!clave) continue;
    const cantidad = Math.max(0, Number(f.cantidad_compra ?? f.cantidad) || 0);
    const claves = porClave.get(numero)!;
    const ya = claves.get(clave);
    if (ya) ya.cantidad += cantidad;
    else {
      const nuevo = { sku, producto, cantidad };
      claves.set(clave, nuevo);
      p.productos.push(nuevo);
    }
    p.unidades += cantidad;
  }
  for (const p of pedidos.values()) p.cotizaciones.sort((a, b) => a - b);
  return pedidos;
}

/* (2026-12-18) Pedido de Ariel: «en los retiros debe permitir asignar más de 1
   pedido». El retiro guarda una lista de N° de pedido (viajes.pedido_compra_numeros). */
export const MAX_PEDIDOS_POR_RETIRO = 30;

/* Lo que llega del navegador o de la base (arreglo, número suelto o nada) →
   números de pedido válidos, sin repetir y en el orden recibido. */
export function numerosDePedido(valor: any): number[] {
  const lista = Array.isArray(valor) ? valor : valor == null || valor === '' ? [] : [valor];
  const numeros: number[] = [];
  for (const x of lista) {
    const n = Math.trunc(Number(x));
    if (Number.isInteger(n) && n > 0 && !numeros.includes(n)) numeros.push(n);
  }
  return numeros.slice(0, MAX_PEDIDOS_POR_RETIRO);
}

/* «Pedido N° 12» · «Pedidos N° 12 y 13» · «Pedidos N° 12, 13 y 14». */
export function textoPedidos(numeros: number[]): string {
  const l = (numeros || []).map(String);
  if (!l.length) return '';
  if (l.length === 1) return `Pedido N° ${l[0]}`;
  return `Pedidos N° ${l.slice(0, -1).join(', ')} y ${l[l.length - 1]}`;
}
