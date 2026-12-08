-- (2026-12-08) Despachos y choferes: retiros a demanda, rutas y limpieza del listado.
-- Pedido de Ariel (punto 12): «sacar el módulo Saldo OC; eliminar todos los
-- despachos que actualmente figuran en el listado; permitir crear viajes a
-- demanda de tipo retiro y armar la ruta con despachos y retiros, mostrando la
-- ruta final del chofer en un mapa».

-- 1) Tipo de viaje: un despacho (entrega, con o sin guía) o un retiro.
alter table public.viajes
  add column if not exists tipo text not null default 'despacho';
alter table public.viajes drop constraint if exists viajes_tipo_check;
alter table public.viajes
  add constraint viajes_tipo_check check (tipo in ('despacho', 'retiro'));

-- 2) Ruta del chofer: el día y el orden de cada parada.
alter table public.viajes
  add column if not exists ruta_fecha date,
  add column if not exists ruta_orden integer;
create index if not exists viajes_ruta_idx on public.viajes (chofer_id, ruta_fecha, ruta_orden);

comment on column public.viajes.tipo is 'despacho = entrega (con guía interna o libre); retiro = ir a buscar algo (a demanda).';
comment on column public.viajes.ruta_fecha is 'Día de la ruta del chofer en que va esta parada.';
comment on column public.viajes.ruta_orden is 'Orden de la parada dentro de la ruta del día (1, 2, 3…).';

-- 3) Guías internas sacadas del listado «Por despachar» sin borrar la guía
--    (la guía es un documento real de la cotización y de Bsale). Se puede
--    devolver al listado borrando la fila.
create table if not exists public.despachos_descartados (
  documento_id   bigint primary key,
  descartado_por text,
  descartado_at  timestamptz not null default now(),
  motivo         text
);
alter table public.despachos_descartados enable row level security;

comment on table public.despachos_descartados is
  'Guías de despacho interno quitadas del listado «Por despachar» de Despachos y Choferes (la guía no se borra).';
