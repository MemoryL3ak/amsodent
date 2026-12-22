-- (2026-12-22) Módulo «Audiovisual/RRSS» (grupo Herramientas).
-- Pedido de Ariel: «Generar módulo de "Audiovisual/RRSS". Este módulo debe
-- permitir visualizar el calendario de grabación y eventos. Agregar
-- actividades/eventos por día (rango). Debe permitir abrir el día y agregar
-- detalles por cada día, pauta de grabación, observaciones, imágenes, etc.».
--
-- Cuatro tablas y un bucket:
--   · audiovisual_actividades: lo que se ve en el calendario; dura un día o un
--     rango (fecha_inicio a fecha_fin, ambos incluidos).
--   · audiovisual_dias: las observaciones de cada día.
--   · audiovisual_pauta: la pauta de grabación de cada día, punto por punto.
--   · audiovisual_archivos: imágenes, documentos y enlaces de cada día.
--   · bucket PRIVADO `audiovisual`: los archivos; el backend los entrega con
--     URL firmada.
--
-- Aditiva e idempotente. Solo el backend (service_role) lee y escribe: RLS
-- habilitado y sin políticas. El servidor avisa con un mensaje claro si
-- todavía no está aplicada.
create table if not exists public.audiovisual_actividades (
  id                bigint generated always as identity primary key,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  titulo            text not null,
  tipo              text not null default 'grabacion' check (tipo in ('grabacion', 'evento', 'fotos', 'publicacion', 'otro')),
  estado            text not null default 'planificada' check (estado in ('planificada', 'realizada', 'cancelada')),
  fecha_inicio      date not null,
  fecha_fin         date not null,
  -- Horario de cada día del rango (sin hora = todo el día)
  hora_inicio       time,
  hora_fin          time,
  lugar             text,
  responsable_email text,
  participantes     text,
  detalle           text,
  creada_por        text,
  actualizada_por   text,
  constraint audiovisual_actividades_rango_chk check (fecha_fin >= fecha_inicio)
);
create index if not exists audiovisual_actividades_rango_idx on public.audiovisual_actividades (fecha_inicio, fecha_fin);

create table if not exists public.audiovisual_dias (
  fecha           date primary key,
  observaciones   text,
  actualizado_por text,
  updated_at      timestamptz not null default now()
);

create table if not exists public.audiovisual_pauta (
  id         bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  fecha      date not null,
  hora       time,
  titulo     text not null,
  detalle    text,
  listo      boolean not null default false,
  creado_por text
);
create index if not exists audiovisual_pauta_fecha_idx on public.audiovisual_pauta (fecha);

create table if not exists public.audiovisual_archivos (
  id                bigint generated always as identity primary key,
  created_at        timestamptz not null default now(),
  fecha             date not null,
  nombre            text not null,
  -- Archivo en el bucket privado (con su miniatura si es una imagen) o un enlace
  path              text,
  miniatura_path    text,
  url               text,
  bytes             bigint,
  subido_por        text,
  subido_por_nombre text,
  constraint audiovisual_archivos_origen_chk check ((path is not null) <> (url is not null))
);
create index if not exists audiovisual_archivos_fecha_idx on public.audiovisual_archivos (fecha);

alter table public.audiovisual_actividades enable row level security;
alter table public.audiovisual_dias enable row level security;
alter table public.audiovisual_pauta enable row level security;
alter table public.audiovisual_archivos enable row level security;

comment on table public.audiovisual_actividades is 'Calendario del módulo Audiovisual/RRSS: grabaciones, eventos y publicaciones, de un día o un rango.';
comment on table public.audiovisual_dias is 'Observaciones de cada día del calendario Audiovisual/RRSS.';
comment on table public.audiovisual_pauta is 'Pauta de grabación de cada día, punto por punto.';
comment on table public.audiovisual_archivos is 'Imágenes, documentos y enlaces de cada día del calendario Audiovisual/RRSS.';

insert into storage.buckets (id, name, public)
values ('audiovisual', 'audiovisual', false)
on conflict (id) do nothing;

notify pgrst, 'reload schema';
