-- (2026-12-17) Gestión de compras → «Por comprar». Pedido de Ariel: «el stock
-- disponible se asigna por lo visto al primer pedido que llega. Esto no debe
-- ser así, el stock se debe asignar según lo decidido por el usuario».
--
-- El stock de cada producto se repartía solo por orden de adjudicación (la
-- cotización más antigua primero). Esta tabla guarda la decisión del usuario:
-- cuántas unidades del stock de un producto (clave del catálogo: SKU en
-- mayúsculas o #id:…) van a cada cotización. Lo decidido se entrega primero;
-- lo que nadie ha decidido se sigue repartiendo por orden de adjudicación.
--
-- Aditiva e idempotente. Solo el backend (service_role) lee y escribe: RLS
-- habilitado y sin políticas. Sin esta migración todo sigue como antes y el
-- botón «Repartir stock» avisa que falta aplicarla.
create table if not exists public.gestion_compras_reparto_stock (
  id             bigserial primary key,
  clave          text not null,
  licitacion_id  bigint not null references public.licitaciones(id) on delete cascade,
  cantidad       numeric not null default 0 check (cantidad >= 0),
  usuario_email  text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (clave, licitacion_id)
);
create index if not exists gestion_compras_reparto_stock_lic_idx
  on public.gestion_compras_reparto_stock (licitacion_id);

alter table public.gestion_compras_reparto_stock enable row level security;

comment on table public.gestion_compras_reparto_stock is
  'Gestión de compras: unidades del stock de un producto que el usuario decidió para cada cotización («Repartir stock»).';
