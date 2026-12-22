-- (2026-12-22) Portal del cliente: solicitudes de acceso.
-- Pedido de Ariel: «En portal de cliente agregar un link para solicitar acceso.
-- Esto debe redirigir a un formulario donde se ingresa información del cliente
-- relevante para considerar su acceso».
--
-- El formulario es público (/portal-cliente/solicitar-acceso). Lo que llega
-- queda aquí y se revisa en Acceso Portal Clientes → «Solicitudes de acceso».
-- Solo el servidor (service_role) lee y escribe. Aditiva e idempotente.
create table if not exists public.portal_solicitudes_acceso (
  id                 bigint generated always as identity primary key,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  -- Empresa
  rut                text not null,           -- normalizado: solo dígitos y k
  razon_social       text not null,
  giro               text,
  tipo               text not null,           -- ver TIPOS_ESTABLECIMIENTO en solicitudes-acceso.ts
  region             text,
  comuna             text,
  direccion          text,
  sucursales         integer,
  ya_compra          boolean,
  compra_mensual     text,
  -- Contacto
  contacto_nombre    text not null,
  contacto_cargo     text,
  contacto_email     text not null,
  contacto_telefono  text not null,
  -- Uso esperado
  intereses          text[] not null default '{}',
  mensaje            text,
  autoriza_datos     boolean not null default false,
  -- Revisión interna
  estado             text not null default 'pendiente' check (estado in ('pendiente', 'aprobada', 'rechazada')),
  nota_interna       text,
  resuelta_por       text,
  resuelta_at        timestamptz,
  ip_address         text,
  user_agent         text
);

create index if not exists portal_solicitudes_acceso_estado_idx on public.portal_solicitudes_acceso (estado, created_at desc);
create index if not exists portal_solicitudes_acceso_rut_idx on public.portal_solicitudes_acceso (rut);

-- Sin políticas: nadie entra con la clave pública, solo el servidor.
alter table public.portal_solicitudes_acceso enable row level security;

notify pgrst, 'reload schema';
