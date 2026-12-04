-- (2026-12-03) «Recepción Conforme» de los despachos internos.
-- Cuando la guía la reparte Amsodent (empresa_despacho = 'Despacho interno'),
-- el cliente firma la recepción. Ese respaldo se guarda como un documento más
-- de la cotización, tipo 'recepcion_conforme', colgando de su guía
-- (deriva_de_id → la guía de despacho o la información de despacho).
--   · fecha_oc    = fecha en que el cliente recibió
--   · descripcion = quién recibió (opcional)
-- Se carga desde Trazabilidad (columna «Tracking Envío»).
--
-- Solo agrega el tipo a la lista permitida; no toca datos. Re-ejecutable.

alter table public.licitacion_documentos
  drop constraint if exists licitacion_documentos_tipo_check;
alter table public.licitacion_documentos
  add constraint licitacion_documentos_tipo_check
  check (
    tipo in (
      'orden_compra',
      'guia_despacho',
      'factura',
      'factura_boleta',
      'comprobante_pago',
      'efectivo',
      'webpay',
      'info_despacho',
      'nota_credito',
      'nota_debito',
      'cierre_forzado',
      'multa',
      'portal_cliente',
      'devolucion',
      'recepcion_conforme'
    )
  );
