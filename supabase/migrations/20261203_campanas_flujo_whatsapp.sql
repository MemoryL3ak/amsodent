-- (2026-12-03) Flujo de campaña: envío AUTOMÁTICO del WhatsApp y respuestas.
-- Pedido de Ariel: el paso WhatsApp del flujo (Mailing → WhatsApp → Llamada)
-- lo envía la plataforma, con un número aparte conectado por Green API
-- (variables WHATSAPP_CAMPANAS_*), y marca «Respondió» sola cuando la persona
-- contesta (webhook de Green API).
--
--   campanas_flujo
--     · whatsapp_auto      : la campaña envía sola el WhatsApp a quien entra al paso.
--     · whatsapp_auto_at/por: cuándo y quién lo activó.
--   campanas_flujo_contactos (la cola de envío vive en el mismo contacto)
--     · whatsapp_estado    : null | en_cola | enviando | enviado | error.
--     · whatsapp_cola_at   : desde cuándo espera (o cuándo se reintenta).
--     · whatsapp_intentos  : reintentos por fallas de Green API.
--     · whatsapp_error     : por qué no salió.
--     · whatsapp_mensaje_id: idMessage de Green API (para su estado de entrega).
--     · whatsapp_destino   : número al que se escribió (solo dígitos, con 56):
--                            con él se reconoce la respuesta.
--     · whatsapp_respuesta / whatsapp_respuesta_at: lo último que contestó.
--
-- Aditiva e idempotente. Sin ella el flujo sigue funcionando a mano (botón que
-- abre WhatsApp con el mensaje escrito).
alter table public.campanas_flujo add column if not exists whatsapp_auto     boolean not null default false;
alter table public.campanas_flujo add column if not exists whatsapp_auto_at  timestamptz;
alter table public.campanas_flujo add column if not exists whatsapp_auto_por text;

alter table public.campanas_flujo_contactos add column if not exists whatsapp_estado       text;
alter table public.campanas_flujo_contactos add column if not exists whatsapp_cola_at      timestamptz;
alter table public.campanas_flujo_contactos add column if not exists whatsapp_intentos     integer not null default 0;
alter table public.campanas_flujo_contactos add column if not exists whatsapp_error        text;
alter table public.campanas_flujo_contactos add column if not exists whatsapp_mensaje_id   text;
alter table public.campanas_flujo_contactos add column if not exists whatsapp_destino      text;
alter table public.campanas_flujo_contactos add column if not exists whatsapp_respuesta    text;
alter table public.campanas_flujo_contactos add column if not exists whatsapp_respuesta_at timestamptz;

alter table public.campanas_flujo_contactos drop constraint if exists campanas_flujo_contactos_whatsapp_estado_check;
alter table public.campanas_flujo_contactos add constraint campanas_flujo_contactos_whatsapp_estado_check
  check (whatsapp_estado is null or whatsapp_estado in ('en_cola', 'enviando', 'enviado', 'error'));

-- La cola: lo que espera salir, del más antiguo al más nuevo.
create index if not exists campanas_flujo_contactos_wa_cola_idx
  on public.campanas_flujo_contactos (whatsapp_cola_at)
  where whatsapp_estado in ('en_cola', 'enviando');
-- Cuántos salieron hoy y cuándo salió el último (ritmo y tope diario).
create index if not exists campanas_flujo_contactos_wa_enviado_idx
  on public.campanas_flujo_contactos (whatsapp_enviado_at)
  where whatsapp_estado = 'enviado';
-- La respuesta llega con el número: se busca a quién se le escribió a ese número.
create index if not exists campanas_flujo_contactos_wa_destino_idx
  on public.campanas_flujo_contactos (whatsapp_destino)
  where whatsapp_destino is not null;
create index if not exists campanas_flujo_contactos_wa_mensaje_idx
  on public.campanas_flujo_contactos (whatsapp_mensaje_id)
  where whatsapp_mensaje_id is not null;
