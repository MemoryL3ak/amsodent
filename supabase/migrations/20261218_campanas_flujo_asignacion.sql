-- (2026-12-17) Fin del ciclo de un flujo de campaña: asignar a ejecutivo.
-- Pedido de Ariel: «Cuando finaliza el ciclo de campaña (Mailing, wsp, llamada,
-- etc), debe dar la opción de asignar a ejecutivo. Debe levantar una
-- alerta/notificación. Generar propuesta de embudo de campaña/resultados.»
--
--   · campanas_flujo.ciclo_fin_at: cuándo se avisó que ya no queda nadie en
--     curso (el aviso sale una sola vez; si un contacto vuelve al flujo se
--     borra y volverá a salir al terminar).
--   · campanas_flujo_contactos: el ejecutivo que quedó a cargo del contacto
--     (correo y nombre del perfil), quién lo asignó y cuándo; y el seguimiento
--     que anota ese ejecutivo (contactado, cotizó, compró, descartado), que
--     alimenta el embudo de resultados de la campaña.
--
-- Aditiva e idempotente. Sin ella el flujo sigue funcionando igual: la
-- pantalla no ofrece asignar y el servidor lo dice con un mensaje claro.

alter table public.campanas_flujo
  add column if not exists ciclo_fin_at timestamptz;

alter table public.campanas_flujo_contactos
  add column if not exists asignado_a       text,
  add column if not exists asignado_nombre  text,
  add column if not exists asignado_at      timestamptz,
  add column if not exists asignado_por     text,
  add column if not exists seguimiento      text,
  add column if not exists seguimiento_at   timestamptz,
  add column if not exists seguimiento_nota text,
  add column if not exists seguimiento_por  text;

alter table public.campanas_flujo_contactos drop constraint if exists campanas_flujo_contactos_seguimiento_check;
alter table public.campanas_flujo_contactos
  add constraint campanas_flujo_contactos_seguimiento_check
  check (seguimiento is null or seguimiento in ('contactado', 'cotizo', 'compro', 'descartado'));

-- Lo que tiene a cargo cada ejecutivo (pantalla «Contactos de campaña»).
create index if not exists campanas_flujo_contactos_asignado_idx
  on public.campanas_flujo_contactos (asignado_a, asignado_at desc)
  where asignado_a is not null;

comment on column public.campanas_flujo.ciclo_fin_at is
  'Cuándo se avisó que el ciclo de la campaña terminó (nadie en curso). Null = sigue en curso o no se ha avisado.';
comment on column public.campanas_flujo_contactos.asignado_a is
  'Correo del ejecutivo que quedó a cargo del contacto al terminar su ciclo.';
comment on column public.campanas_flujo_contactos.seguimiento is
  'En qué quedó el contacto con su ejecutivo: contactado | cotizo | compro | descartado.';
