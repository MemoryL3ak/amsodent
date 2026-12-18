-- (2026-12-17) Pedido de Ariel: «cuando se genera un nuevo retiro, se debe
-- permitir asignar a uno de los pedidos que se crea en consolidado de compra».
--
-- Un retiro puede quedar vinculado a un pedido de compra: el número correlativo
-- que toma el cierre («Pedido Gestionado») en el Consolidado de Gestión de
-- compras (gestion_compras_pedidos_gestionados.numero_pedido). No lleva llave
-- foránea: ese número se repite en cada producto del pedido (no es único en esa
-- tabla) y «Deshacer» lo quita; el retiro conserva el número igual.
--
-- Sin esta migración todo lo anterior sigue andando: el retiro se crea como
-- siempre y, si se elige un pedido, el servidor avisa que falta aplicarla.

alter table public.viajes
  add column if not exists pedido_compra_numero bigint;

comment on column public.viajes.pedido_compra_numero is
  'N° de pedido de compra (gestion_compras_pedidos_gestionados.numero_pedido) que este retiro va a buscar. Solo retiros.';

create index if not exists viajes_pedido_compra_numero_idx
  on public.viajes (pedido_compra_numero)
  where pedido_compra_numero is not null;

notify pgrst, 'reload schema';
