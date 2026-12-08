-- (2026-12-08) Recepción de stock: corregir el documento de una recepción.
-- Pedido de Ariel: «Permitir editar la columna documento en la sección
-- Recepción de Stock». Se corrige tipo, número y fecha del documento en la
-- plataforma (Bsale no se toca) y cada corrección queda en esta columna:
-- [{ at, por, antes: {tipo_documento, documento_numero, documento_fecha}, despues: {...} }]
--
-- Aditiva e idempotente. Sin ella, el resto de la recepción funciona; solo la
-- corrección del documento responde con un mensaje claro.

alter table public.recepciones_stock
  add column if not exists documento_ediciones jsonb not null default '[]'::jsonb;

comment on column public.recepciones_stock.documento_ediciones is
  'Correcciones del documento de la recepción (tipo, número, fecha): quién, cuándo, antes y después.';
