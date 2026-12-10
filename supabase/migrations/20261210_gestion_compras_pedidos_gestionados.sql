-- (2026-12-10) Gestión de compras → Consolidado Compras. Pedido de Ariel: «no
-- se debe acumular los pedidos por proveedor. Sino que debe generar una fila
-- por cada pedido, adicionalmente agregar botón que diga "Pedido Gestionado"».
--
-- Cada fila del consolidado es un pedido: lo que falta comprar de UN producto
-- (clave de «Por comprar»: SKU en mayúsculas o #nombre) para UNA cotización
-- adjudicada. «Pedido Gestionado» deja constancia de que esa compra ya se
-- hizo (o se encargó), con qué proveedor y quién lo marcó. Quitar la marca
-- borra la fila.
--
-- Aditiva e idempotente. Solo el backend (service_role) lee y escribe: RLS
-- habilitado y sin políticas. Sin esta migración el consolidado se ve igual,
-- pero el botón avisa que falta aplicarla.
create table if not exists public.gestion_compras_pedidos_gestionados (
  id             bigserial primary key,
  licitacion_id  bigint not null references public.licitaciones(id) on delete cascade,
  clave          text not null,
  sku            text,
  producto       text,
  proveedor_id   bigint references public.proveedores(id) on delete set null,
  cantidad       numeric,
  usuario_email  text,
  created_at     timestamptz not null default now(),
  unique (licitacion_id, clave)
);
create index if not exists gestion_compras_pedidos_gestionados_lic_idx
  on public.gestion_compras_pedidos_gestionados (licitacion_id);

alter table public.gestion_compras_pedidos_gestionados enable row level security;

comment on table public.gestion_compras_pedidos_gestionados is
  'Pedidos del Consolidado de Gestión de compras (cotización × producto) marcados como gestionados.';
