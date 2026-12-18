-- (2026-12-18) Postventa: asunto «Quiebre de stock».
-- Pedido de Ariel: «agregar una nueva opción "Quiebre de Stock"» en la nueva
-- solicitud de postventa. Es interna (el portal del cliente no la ofrece).
--
-- La lista válida está en el CHECK postventa_solicitudes_categoria_check
-- (última versión en 20261208_postventa_cierre_forzado.sql). Se reemplaza por
-- la lista ampliada. Aditiva e idempotente: ninguna fila deja de cumplir.

alter table public.postventa_solicitudes
  drop constraint if exists postventa_solicitudes_categoria_check;
alter table public.postventa_solicitudes
  add constraint postventa_solicitudes_categoria_check check (categoria in (
    'producto_mal_estado', 'fecha_vencimiento', 'producto_no_corresponde', 'faltan_cantidades',
    'sobran_cantidades', 'cambio_peticion_cliente', 'cambio_producto', 'apelacion_multa',
    'cierre_forzado', 'quiebre_stock', 'otros'));
