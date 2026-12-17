-- (2026-12-17) Gestión de compras → Consolidado Compras. Pedido de Ariel:
-- «cuando en consolidado de compra se marque como "Pedido Gestionado", se debe
-- generar un número correlativo de pedido».
--
-- «Pedido Gestionado» cierra la fila de un proveedor (todos sus pedidos, con el
-- mismo momento de cierre). Desde ahora cada cierre toma además el siguiente
-- número de una secuencia: N° de pedido 1, 2, 3… Todos los pedidos del cierre
-- quedan con ese número. «Deshacer» lo quita y el número no se vuelve a usar.
--
-- Los pedidos gestionados ANTES de esta migración quedan sin número: se
-- marcaron de a uno, así que numerarlos habría partido una misma compra en
-- varios números.
--
-- Aditiva e idempotente. La función y la secuencia son solo para el backend
-- (service_role). Sin esta migración el cierre funciona igual, sin número.
alter table public.gestion_compras_pedidos_gestionados
  add column if not exists numero_pedido bigint;

create index if not exists gestion_compras_pedidos_numero_idx
  on public.gestion_compras_pedidos_gestionados (numero_pedido)
  where numero_pedido is not null;

create sequence if not exists public.gestion_compras_numero_pedido_seq as bigint start with 1;

create or replace function public.gestion_compras_siguiente_pedido()
returns bigint
language sql
set search_path = public
as $$
  select nextval('public.gestion_compras_numero_pedido_seq');
$$;

revoke all on function public.gestion_compras_siguiente_pedido() from public, anon, authenticated;
grant execute on function public.gestion_compras_siguiente_pedido() to service_role;
revoke all on sequence public.gestion_compras_numero_pedido_seq from public, anon, authenticated;
grant usage, select on sequence public.gestion_compras_numero_pedido_seq to service_role;

comment on column public.gestion_compras_pedidos_gestionados.numero_pedido is
  'N° correlativo del cierre («Pedido Gestionado») al que pertenece el pedido; lo comparten todos los pedidos de la fila cerrada.';

-- Que la API vea de inmediato la columna y la función nuevas.
notify pgrst, 'reload schema';
