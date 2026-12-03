-- (2026-12-03) Módulo «Pagos a proveedores» (grupo Abastecimiento). Pedido de
-- Ariel: «Módulo para generar pago a proveedores. Esto debe estar en el módulo
-- de “Abastecimiento”. La notificación debe llegarle a Ruth y Damaris. El
-- modelo debe seguir un timeline de actividades con las columnas:
-- Solicitudes/Pendientes, En gestión, Resueltas».
--
-- Dos tablas y un bucket:
--   · pagos_proveedores: la solicitud de pago (a qué proveedor, por qué
--     concepto, cuánto, con qué documento y cuándo vence), quién la pidió, quién
--     la gestiona y su estado: pendiente → en_gestion → resuelta (pagada |
--     rechazada). Una resuelta se puede reabrir: vuelve a en_gestion.
--   · pagos_proveedores_actividades: el timeline de cada solicitud (creación,
--     comentarios, cuándo se tomó, el pago, el rechazo, la reapertura), con un
--     archivo adjunto opcional (respaldo, comprobante).
--   · bucket PRIVADO `pagos-proveedores`: los adjuntos; el backend los entrega
--     con URL firmada.
--
-- Aditiva e idempotente. Solo el backend (service_role) lee y escribe: RLS
-- habilitado y sin políticas. El servidor avisa con un mensaje claro si
-- todavía no está aplicada.
create table if not exists public.pagos_proveedores (
  id                    bigserial primary key,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  -- Proveedor del catálogo (null = «otro», escrito a mano). El nombre y el RUT
  -- se copian para que la solicitud no cambie si se edita o borra el proveedor.
  proveedor_id          bigint references public.proveedores(id) on delete set null,
  proveedor_nombre      text not null,
  proveedor_rut         text,
  -- Qué se paga
  concepto              text not null,
  -- Pesos: total a pagar, con impuestos
  monto                 numeric not null check (monto > 0),
  -- Documento que respalda el pago
  documento_tipo        text check (documento_tipo is null or documento_tipo in ('factura', 'boleta', 'orden_compra', 'otro')),
  documento_numero      text,
  -- Fecha límite de pago
  fecha_vencimiento     date,
  -- Orden de compra a proveedor asociada (ordenes_compra.id), si se eligió.
  -- Sin llave foránea: el servicio valida que exista al crear.
  orden_compra_id       bigint,
  prioridad             text not null default 'normal' check (prioridad in ('normal', 'urgente')),
  estado                text not null default 'pendiente' check (estado in ('pendiente', 'en_gestion', 'resuelta')),
  -- Solo con estado «resuelta»: cómo terminó
  resultado             text check (resultado is null or resultado in ('pagada', 'rechazada')),
  -- Quién la pidió (correo interno, en minúsculas)
  solicitada_por        text,
  solicitada_por_nombre text,
  -- Quién la gestiona: queda al tomarla (o al resolverla sin haberla tomado)
  responsable_email     text,
  tomada_at             timestamptz,
  -- Datos del pago (solo si resultado = 'pagada')
  fecha_pago            date,
  medio_pago            text check (medio_pago is null or medio_pago in ('transferencia', 'cheque', 'efectivo', 'tarjeta', 'otro')),
  comprobante_numero    text,
  -- Comentario del pago o motivo del rechazo
  resolucion            text,
  resuelta_at           timestamptz,
  resuelta_por          text,
  constraint pagos_proveedores_resultado_chk check ((estado = 'resuelta') = (resultado is not null))
);
create index if not exists pagos_proveedores_fecha_idx on public.pagos_proveedores (id desc);
create index if not exists pagos_proveedores_estado_idx on public.pagos_proveedores (estado);
create index if not exists pagos_proveedores_solicitante_idx on public.pagos_proveedores (solicitada_por, id desc);

create table if not exists public.pagos_proveedores_actividades (
  id             bigserial primary key,
  pago_id        bigint not null references public.pagos_proveedores(id) on delete cascade,
  -- creada | comentario | tomada | pago | rechazo | reapertura
  tipo           text not null check (tipo in ('creada', 'comentario', 'tomada', 'pago', 'rechazo', 'reapertura')),
  detalle        text,
  -- Archivo adjunto (opcional), en el bucket privado `pagos-proveedores`
  archivo_path   text,
  archivo_nombre text,
  usuario_email  text,
  usuario_nombre text,
  created_at     timestamptz not null default now()
);
create index if not exists pagos_proveedores_actividades_pago_idx on public.pagos_proveedores_actividades (pago_id, id);

alter table public.pagos_proveedores enable row level security;
alter table public.pagos_proveedores_actividades enable row level security;

comment on table public.pagos_proveedores is
  'Solicitudes de pago a proveedores (Abastecimiento): pendiente → en gestión → resuelta (pagada o rechazada).';
comment on table public.pagos_proveedores_actividades is
  'Timeline de cada solicitud de pago a proveedores: creación, comentarios, toma, pago, rechazo y reapertura, con adjunto opcional.';

-- Bucket PRIVADO para respaldos y comprobantes: se entregan con URL firmada desde el backend.
insert into storage.buckets (id, name, public)
values ('pagos-proveedores', 'pagos-proveedores', false)
on conflict (id) do nothing;
