-- (2026-12-30) Gestión de compras → Consolidado Compras. Pedido de Ariel:
-- «habilita la opción de editar la columna "Falta comprar" para aumentar el
-- valor y además eliminar una línea de producto».
--
-- · cantidad_compra: lo que se decidió comprar de esa línea, cuando no es lo que
--   falta. `cantidad` sigue siendo lo que falta según la cotización y el stock
--   (el servidor la actualiza sola), por eso la edición va en su propia columna.
-- · eliminado_at / eliminado_por: la línea se quitó del Consolidado. No se borra
--   la fila: si se borrara, el servidor la volvería a registrar mientras el
--   producto falte, y no se podría restaurar.
--
-- Aditiva e idempotente: no cambia ninguna fila.
alter table public.gestion_compras_pedidos_gestionados
  add column if not exists cantidad_compra numeric,
  add column if not exists cantidad_compra_por text,
  add column if not exists cantidad_compra_at timestamptz,
  add column if not exists eliminado_at timestamptz,
  add column if not exists eliminado_por text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'gestion_compras_pedidos_cantidad_compra_chk') then
    alter table public.gestion_compras_pedidos_gestionados
      add constraint gestion_compras_pedidos_cantidad_compra_chk check (cantidad_compra is null or cantidad_compra > 0);
  end if;
end $$;

comment on column public.gestion_compras_pedidos_gestionados.cantidad_compra is
  'Cantidad a comprar editada en el Consolidado; vacía = la que falta (cantidad).';
comment on column public.gestion_compras_pedidos_gestionados.eliminado_at is
  'Cuándo se quitó la línea del Consolidado; vacía = vigente.';

-- «La columna "Asignado" debe ser ingresada manualmente (…) el stock en cada
-- producto debe ir mutando en base a la asignación que yo haga».
--
-- · despachado_base: cuánto llevaba despachado esa cotización de ese producto
--   al momento de asignar. Lo que se despacha después consume la asignación
--   (asignó 5 y salieron 5: ya no le queda nada asignado). Vacía en las
--   asignaciones anteriores, que siguen contando completas.
alter table public.gestion_compras_reparto_stock
  add column if not exists despachado_base numeric;

comment on column public.gestion_compras_reparto_stock.despachado_base is
  'Unidades ya despachadas al asignar: lo despachado después descuenta de la asignación.';
