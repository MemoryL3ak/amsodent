-- (2026-12-08) Flujos de campaña con ruta configurable.
-- Pedido de Ariel: «las rutas de campañas pueden tener distintos flujos, no
-- solo Mailing → WhatsApp → Llamadas». Cada campaña guarda qué pasos usa y en
-- qué orden. Mailing, si está, va primero (es el correo que ya salió); WhatsApp
-- y Llamada en cualquier orden. Las campañas existentes quedan con la ruta de
-- siempre. La validación fina (sin repetir, Mailing primero) la hace el backend
-- (campanas-flujo.ts → leerPasos).

alter table public.campanas_flujo
  add column if not exists pasos text[] not null default array['mailing', 'whatsapp', 'llamada']::text[];

alter table public.campanas_flujo drop constraint if exists campanas_flujo_pasos_check;
alter table public.campanas_flujo
  add constraint campanas_flujo_pasos_check
  check (
    cardinality(pasos) between 1 and 3
    and pasos <@ array['mailing', 'whatsapp', 'llamada']::text[]
  );

comment on column public.campanas_flujo.pasos is
  'Ruta de la campaña: pasos en orden (mailing primero si está; whatsapp y llamada en cualquier orden).';
