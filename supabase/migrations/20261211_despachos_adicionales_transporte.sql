-- (2026-12-10) Despacho Post Venta: tipo de despacho y N° de seguimiento.
-- Pedido de Ariel: «Al agregar despacho post venta mediante solicitud post
-- venta, permitir agregar el tipo de despacho (interno, starken, etc) y el
-- número de tracking».
--
-- · empresa_despacho: «Despacho interno» (reparto propio: espera chofer en
--   «Por despachar» de Despachos y Choferes), «Starken», «Blue Express»,
--   «Entrega inmediata» u «Otro». NULL = los pedidos antes de esta migración,
--   que eran todos internos.
-- · n_seguimiento: N° de seguimiento (tracking) del transporte externo; se
--   puede agregar después desde la solicitud.
--
-- Aditiva e idempotente: sin ella, el despacho Post Venta sigue funcionando
-- solo como despacho interno.

alter table public.despachos_adicionales
  add column if not exists empresa_despacho text,
  add column if not exists n_seguimiento text;

comment on column public.despachos_adicionales.empresa_despacho is
  'Tipo de despacho: Despacho interno (chofer propio, pasa por «Por despachar»), Starken, Blue Express, Entrega inmediata u Otro. NULL = interno (pedidos anteriores).';
comment on column public.despachos_adicionales.n_seguimiento is
  'N° de seguimiento (tracking) del transporte externo.';
