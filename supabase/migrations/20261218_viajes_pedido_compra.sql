-- (2026-12-17) Pedido de Ariel: «cuando se genera un nuevo retiro, se debe
-- permitir asignar a uno de los pedidos que se crea en consolidado de compra».
-- (2026-12-18) «en los retiros debe permitir asignar más de 1 pedido»: la
-- columna pasa a ser una lista. Esta migración nunca llegó a aplicarse con la
-- columna de un solo número (pedido_compra_numero), por eso se reescribió acá
-- en vez de sumar otra.
--
-- Un retiro puede quedar vinculado a uno o más pedidos de compra: el número
-- correlativo que toma el cierre («Pedido Gestionado») en el Consolidado de
-- Gestión de compras (gestion_compras_pedidos_gestionados.numero_pedido). No
-- lleva llave foránea: ese número se repite en cada producto del pedido (no es
-- único en esa tabla) y «Deshacer» lo quita; el retiro conserva el número igual.
--
-- Sin esta migración todo lo anterior sigue andando: el retiro se crea como
-- siempre y, si se elige un pedido, el servidor avisa que falta aplicarla.

alter table public.viajes
  add column if not exists pedido_compra_numeros bigint[] not null default '{}';

comment on column public.viajes.pedido_compra_numeros is
  'N° de los pedidos de compra (gestion_compras_pedidos_gestionados.numero_pedido) que este retiro va a buscar; todos del proveedor del retiro. Solo retiros.';

-- Por si la versión anterior (un solo número) se hubiera aplicado a mano: se
-- copia a la lista. La columna antigua no se borra.
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'viajes' and column_name = 'pedido_compra_numero'
  ) then
    execute 'update public.viajes set pedido_compra_numeros = array[pedido_compra_numero]
             where pedido_compra_numero is not null and pedido_compra_numeros = ''{}''';
  end if;
end $$;

-- Los retiros con pedidos son pocos: el servidor los busca por «lista no vacía».
create index if not exists viajes_con_pedidos_compra_idx
  on public.viajes (created_at)
  where pedido_compra_numeros <> '{}';

notify pgrst, 'reload schema';
