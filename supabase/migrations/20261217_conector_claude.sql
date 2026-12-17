-- (2026-12-17) Conector de Claude: que cada persona del equipo conecte su Claude
-- con la plataforma y le haga preguntas sobre cotizaciones, clientes, productos,
-- stock y facturas. Solo lectura, y con los permisos de quien se conecta.
--
-- Dos tablas:
--   · mcp_conexiones: cada vez que alguien autoriza a Claude queda una conexión
--     (quién, desde qué aplicación, cuándo, último uso). Desconectar = ponerle
--     `revocada_at`: todos sus tokens dejan de servir al instante.
--   · mcp_credenciales: los códigos y tokens de esas conexiones. Se guarda SOLO
--     su huella SHA-256, nunca el token: quien lea la tabla no puede usarlos.
--
-- Aditiva e idempotente. Solo el backend (service_role) lee y escribe: RLS
-- habilitado, sin políticas y sin permisos para anon ni authenticated.
create table if not exists public.mcp_conexiones (
  id              uuid primary key default gen_random_uuid(),
  usuario_id      uuid not null,
  usuario_email   text not null,
  -- Identificador OAuth de la aplicación y su nombre para mostrar
  cliente_id      text not null,
  cliente_nombre  text not null,
  creada_at       timestamptz not null default now(),
  ultimo_uso_at   timestamptz,
  revocada_at     timestamptz,
  -- Quién la cortó (correo) o «sistema» si fue por seguridad
  revocada_por    text,
  revocada_motivo text
);
create index if not exists mcp_conexiones_usuario_idx on public.mcp_conexiones (usuario_id, creada_at desc);

create table if not exists public.mcp_credenciales (
  -- SHA-256 (hex) del código o token
  huella       text primary key,
  -- codigo: se canjea una sola vez · acceso: el que viaja en cada consulta ·
  -- renovacion: pide un acceso nuevo (rota en cada uso)
  tipo         text not null check (tipo in ('codigo', 'acceso', 'renovacion')),
  -- Nula solo en un código que todavía no se canjea
  conexion_id  uuid references public.mcp_conexiones(id) on delete cascade,
  -- Solo códigos: quién autorizó y los datos de la solicitud (PKCE, retorno)
  datos        jsonb,
  creada_at    timestamptz not null default now(),
  expira_at    timestamptz not null,
  usada_at     timestamptz
);
create index if not exists mcp_credenciales_conexion_idx on public.mcp_credenciales (conexion_id);
create index if not exists mcp_credenciales_expira_idx on public.mcp_credenciales (expira_at);

alter table public.mcp_conexiones enable row level security;
alter table public.mcp_credenciales enable row level security;
revoke all on public.mcp_conexiones from anon, authenticated;
revoke all on public.mcp_credenciales from anon, authenticated;
grant select, insert, update, delete on public.mcp_conexiones to service_role;
grant select, insert, update, delete on public.mcp_credenciales to service_role;

notify pgrst, 'reload schema';
