-- (2026-12-03) Flujo de campaña sobre un mailing de Comunidad. Pedido de Ariel:
-- «Generar flujo de campaña tomando como punto de partida el "Mailing". En el
-- caso de que no exista una respuesta, ellos deban pasar al siguiente step de
-- "WhatsApp", luego si no existe interacción, pasar al siguiente step de
-- "Llamada".»
--
-- Sobre un mailing ya enviado desde Comunidad → Mailing se arma una campaña de
-- seguimiento por contacto, en tres pasos: Mailing → WhatsApp → Llamada.
--   · Quien no responde el correo en `dias_mailing` días pasa a WhatsApp (sin
--     teléfono utilizable queda cerrado como «sin_telefono»).
--   · Quien no interactúa en `dias_whatsapp` días DESDE que se le escribió por
--     WhatsApp pasa a Llamada. Mientras no se le haya escrito, no avanza solo.
--   · La llamada se cierra registrando su resultado.
-- El avance lo calcula el servidor al abrir la campaña (no hay tareas
-- programadas). La plataforma no envía WhatsApp ni llama: arma el enlace
-- wa.me con el mensaje y deja registrada cada gestión.
--
-- Dos tablas:
--   · campanas_flujo: la campaña (una por envío de mailing), su mensaje de
--     WhatsApp y los días de espera de cada paso.
--   · campanas_flujo_contactos: un contacto por destinatario del envío, con
--     el paso en que va, su estado y el historial de lo que se hizo con él.
--
-- Aditiva e idempotente. Solo el backend (service_role) lee y escribe: RLS
-- habilitado y sin políticas. El servidor avisa con un mensaje claro si
-- todavía no está aplicada.
create table if not exists public.campanas_flujo (
  id               bigserial primary key,
  nombre           text not null,
  -- El mailing de Comunidad del que parte la campaña (un envío, una campaña)
  envio_id         bigint not null references public.mailings_envios(id) on delete cascade,
  -- Plantilla del mensaje de WhatsApp; {nombre} se reemplaza por el de cada contacto
  mensaje_whatsapp text,
  -- Días que se espera la respuesta del correo antes de pasar a WhatsApp
  dias_mailing     integer not null default 3 check (dias_mailing between 0 and 60),
  -- Días sin interacción, desde que se le escribió por WhatsApp, antes de pasar a Llamada
  dias_whatsapp    integer not null default 2 check (dias_whatsapp between 0 and 60),
  -- activa | cerrada (una campaña cerrada no avanza ni admite gestiones)
  estado           text not null default 'activa' check (estado in ('activa', 'cerrada')),
  creado_por       text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint campanas_flujo_envio_unico unique (envio_id)
);

create table if not exists public.campanas_flujo_contactos (
  id                   bigserial primary key,
  campana_id           bigint not null references public.campanas_flujo(id) on delete cascade,
  -- Correo en minúsculas: el mismo de mailings_destinatarios
  email                text not null,
  -- Nombre completo para la tabla y nombre para el saludo de WhatsApp («Ana», o la clínica completa)
  nombre               text,
  saludo               text,
  -- Teléfono tal como está en Comunidad (el servidor lo normaliza para wa.me)
  telefono             text,
  paso                 text not null default 'mailing' check (paso in ('mailing', 'whatsapp', 'llamada')),
  -- en_curso | respondio (respondió o interactuó) | cerrado (sin respuesta, ver `resultado`)
  estado               text not null default 'en_curso' check (estado in ('en_curso', 'respondio', 'cerrado')),
  -- Motivo del cierre: interesado, no_interesado, no_contesta, numero_equivocado,
  -- sin_telefono, baja, correo_fallido
  resultado            text,
  -- Desde cuándo está en su paso (de aquí corren los días de espera)
  paso_desde           timestamptz not null default now(),
  whatsapp_enviado_at  timestamptz,
  whatsapp_enviado_por text,
  llamada_at           timestamptz,
  respondio_at         timestamptz,
  -- Paso en el que respondió: mailing | whatsapp | llamada
  respondio_en         text,
  -- Última nota escrita (todas quedan en el historial)
  nota                 text,
  -- [{ "fecha": "...", "usuario": "correo o null (automático)", "accion": "...", "detalle": "..." }]
  historial            jsonb not null default '[]'::jsonb,
  updated_at           timestamptz not null default now(),
  constraint campanas_flujo_contactos_unico unique (campana_id, email)
);
create index if not exists campanas_flujo_contactos_campana_idx on public.campanas_flujo_contactos (campana_id);
create index if not exists campanas_flujo_contactos_paso_idx on public.campanas_flujo_contactos (campana_id, paso, estado);

alter table public.campanas_flujo enable row level security;
alter table public.campanas_flujo_contactos enable row level security;

comment on table public.campanas_flujo is
  'Flujo de campaña de Comunidad: seguimiento de un mailing en tres pasos (Mailing → WhatsApp → Llamada).';
comment on table public.campanas_flujo_contactos is
  'Contactos de un flujo de campaña: paso en que va cada destinatario del mailing, su estado y el historial de gestiones.';
