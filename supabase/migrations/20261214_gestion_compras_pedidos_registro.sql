-- (2026-12-14) Gestión de compras → Consolidado Compras. Reclamo de Ariel:
-- «el consolidado de compra se está separando inmediatamente sin que se dé el
-- cierre por el botón que implementamos».
--
-- El consolidado se calculaba en vivo: una fila existía solo mientras a esa
-- cotización le faltara ese producto. Al llegar stock, despacharse la guía o
-- cambiar el reparto, la fila desaparecía sin pasar por «Pedido Gestionado»
-- (al 14-12 la tabla de gestionados estaba vacía: el botón nunca alcanzó a
-- usarse).
--
-- Ahora cada pedido (cotización × producto con proveedor y faltante) queda
-- REGISTRADO apenas aparece, con estado «pendiente», y sale del consolidado
-- solo con «Pedido Gestionado» (estado «gestionado»). «Deshacer» lo devuelve a
-- pendiente; ya no borra la fila.
--
-- Aditiva e idempotente: las filas que ya existían quedan como gestionadas
-- (eran todas marcas del botón).
alter table public.gestion_compras_pedidos_gestionados
  add column if not exists estado text not null default 'gestionado',
  add column if not exists proveedor_ids bigint[],
  add column if not exists gestionado_at timestamptz,
  add column if not exists actualizado_at timestamptz;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'gestion_compras_pedidos_estado_chk') then
    alter table public.gestion_compras_pedidos_gestionados
      add constraint gestion_compras_pedidos_estado_chk check (estado in ('pendiente', 'gestionado'));
  end if;
end $$;

update public.gestion_compras_pedidos_gestionados
   set gestionado_at = coalesce(gestionado_at, created_at)
 where estado = 'gestionado' and gestionado_at is null;

create index if not exists gestion_compras_pedidos_estado_idx
  on public.gestion_compras_pedidos_gestionados (estado);

comment on table public.gestion_compras_pedidos_gestionados is
  'Pedidos del Consolidado de Gestión de compras (cotización × producto): registrados al aparecer (pendiente) y cerrados solo con «Pedido Gestionado».';
