-- (2026-12-22) Productos: Costo 2.
-- Pedido de Ariel: «Crear nuevo campo Costo 2. Este campo costo 2 se asocia a
-- la lista de precios 2, la lista de precios 3 sigue asociada a la lista de
-- precios 2. En resumen el costo 1 solo tiene asociado lista de precios 1».
--
--   · productos.costo   = Costo 1 → lista de precios 1.
--   · productos.costo2  = Costo 2 → listas de precios 2 y 3.
--
-- Parte igual al costo de hoy en todos los productos: así ningún margen de las
-- listas 2 y 3 cambia al aplicar esto; desde ahí se edita por separado en
-- Productos → Actualización de precios. Aditiva e idempotente: volver a
-- correrla solo completa los productos que sigan sin costo 2.
alter table public.productos add column if not exists costo2 numeric;

comment on column public.productos.costo is 'Costo 1 (neto): se compara con la lista de precios 1.';
comment on column public.productos.costo2 is 'Costo 2 (neto): se compara con las listas de precios 2 y 3. Vacío = se usa el costo 1.';

update public.productos set costo2 = costo where costo2 is null and costo is not null;

-- El historial de precios acepta el campo nuevo.
alter table public.productos_precio_cambios drop constraint if exists productos_precio_cambios_campo_check;
alter table public.productos_precio_cambios
  add constraint productos_precio_cambios_campo_check
  check (campo in ('costo', 'costo2', 'lista1', 'lista2', 'lista3'));

-- El servidor (PostgREST) ve la columna nueva de inmediato.
notify pgrst, 'reload schema';
