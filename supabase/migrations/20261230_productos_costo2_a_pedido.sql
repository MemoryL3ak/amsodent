-- (2026-12-30) Costo 2 a pedido.
-- Pedido de Ariel: «el listado de precios 1 siempre deriva del costo 1. El
-- listado de precios 2 derivará del costo 1 siempre y cuando no se habilite el
-- costo 2; cuando se habilite, el listado de precios 2 derivará del costo 2».
--
-- La migración 20261222 llenó el Costo 2 de todos los productos con el valor
-- del Costo 1. Así quedaban todos «habilitados»: al cambiar el Costo 1, las
-- listas 2 y 3 seguían con el costo antiguo. Aquí se vacía el que es igual al
-- Costo 1 (vacío = no habilitado: se usa el Costo 1). Ningún margen cambia al
-- aplicarla, y los Costo 2 distintos no se tocan.
--
-- Se corre UNA vez: después, un Costo 2 igual al 1 puede ser a propósito.
-- Para deshacerla: update public.productos set costo2 = costo where costo2 is null;
update public.productos set costo2 = null where costo2 = costo;

comment on column public.productos.costo2 is 'Costo 2 (neto), opcional: habilitado, es el de las listas de precios 2 y 3. Vacío o 0 = no habilitado, se usa el costo 1.';
