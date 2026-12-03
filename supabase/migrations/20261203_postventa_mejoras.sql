-- (2026-12-03) Postventa: dos ampliaciones pedidas por Ariel.
--   · «Agregar categoría en postventa “Cambio de Producto”».
--   · «Dentro de los documentos afectados, leer las OCs»: la orden de compra
--     del cliente también puede ser el documento afectado de un reclamo.
--
-- Las dos listas válidas están en un CHECK de postventa_solicitudes (creados
-- en 20261126_postventa.sql como restricciones de columna: Postgres las nombra
-- <tabla>_<columna>_check). Se reemplazan por la lista ampliada. Aditiva e
-- idempotente: ninguna fila existente deja de cumplir.
--
-- Sin esta migración el módulo sigue funcionando; solo se rechazan (con un
-- mensaje claro del servidor) las solicitudes con la categoría nueva o con
-- una orden de compra como documento afectado.

alter table public.postventa_solicitudes
  drop constraint if exists postventa_solicitudes_categoria_check;
alter table public.postventa_solicitudes
  add constraint postventa_solicitudes_categoria_check check (categoria in (
    'producto_mal_estado', 'fecha_vencimiento', 'producto_no_corresponde', 'faltan_cantidades',
    'sobran_cantidades', 'cambio_peticion_cliente', 'cambio_producto', 'apelacion_multa', 'otros'));

alter table public.postventa_solicitudes
  drop constraint if exists postventa_solicitudes_documento_tipo_check;
alter table public.postventa_solicitudes
  add constraint postventa_solicitudes_documento_tipo_check check (
    documento_tipo is null or documento_tipo in ('factura', 'guia_despacho', 'orden_compra'));

comment on column public.postventa_solicitudes.documento_tipo is
  'Documento afectado por el reclamo: factura (o boleta), guia_despacho u orden_compra.';
