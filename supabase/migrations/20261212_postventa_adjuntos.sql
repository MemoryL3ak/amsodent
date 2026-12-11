-- (2026-12-10) Archivos adjuntos en Postventa. Pedido de Ariel: «toda
-- solicitud de post venta, tanto en la creación como en los comentarios,
-- permita agregar algún archivo».
--
-- Una fila por archivo:
--   · gestion_id NULL      → adjunto al crear la solicitud (plataforma o portal);
--   · gestion_id con valor → adjunto de un comentario de la bitácora.
-- El cliente ve en su portal los que subió él y los de los comentarios
-- marcados «visible para el cliente».
--
-- Los archivos van al bucket PRIVADO `postventa`: el backend los entrega con
-- una URL firmada de 10 minutos. Aditiva e idempotente; solo el backend
-- (service_role) lee y escribe: RLS habilitado y sin políticas.
create table if not exists public.postventa_adjuntos (
  id                bigserial primary key,
  solicitud_id      bigint not null references public.postventa_solicitudes(id) on delete cascade,
  gestion_id        bigint references public.postventa_gestiones(id) on delete cascade,
  archivo_path      text not null,
  archivo_nombre    text not null,
  mime              text,
  bytes             bigint,
  -- plataforma (lo subió el equipo) | portal (lo subió el cliente)
  origen            text not null default 'plataforma' check (origen in ('plataforma', 'portal')),
  subido_por        text,
  subido_por_nombre text,
  created_at        timestamptz not null default now()
);
create index if not exists postventa_adjuntos_solicitud_idx on public.postventa_adjuntos (solicitud_id, id);
create index if not exists postventa_adjuntos_gestion_idx on public.postventa_adjuntos (gestion_id) where gestion_id is not null;

alter table public.postventa_adjuntos enable row level security;

comment on table public.postventa_adjuntos is
  'Archivos adjuntos de postventa: al crear la solicitud (gestion_id nulo) o en un comentario de la bitácora.';

insert into storage.buckets (id, name, public)
values ('postventa', 'postventa', false)
on conflict (id) do nothing;
