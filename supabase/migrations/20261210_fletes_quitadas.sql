-- (2026-12-10) Fletes. Pedido de Ariel: «Agregar botón en "Fletes" para
-- eliminar la fila».
--
-- Las filas de la Conciliación son cotizaciones adjudicadas: no se borran
-- (la cotización sigue viva en el resto de la plataforma). «Quitar fila» las
-- saca de Fletes guardando aquí la marca; «Restaurar» borra la marca y la
-- fila vuelve. (Los cobros «Sin match» sí se eliminan de verdad: son filas
-- de fletes_cobros y no necesitan esta tabla.)
--
-- Aditiva e idempotente. RLS habilitado sin políticas: solo el backend.
create table if not exists public.fletes_quitadas (
  id             bigint generated always as identity primary key,
  licitacion_id  bigint not null unique references public.licitaciones(id) on delete cascade,
  motivo         text,
  quitada_por    text,
  created_at     timestamptz not null default now()
);

alter table public.fletes_quitadas enable row level security;

comment on table public.fletes_quitadas is
  'Cotizaciones que se sacaron de la Conciliación de Fletes («Quitar fila»); borrar la fila las restaura.';
