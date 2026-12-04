-- (2026-12-03) Notas adhesivas: recordatorios y más personalización.
-- Pedido de Ariel: «Crear barra lateral derecha que permita crear post-it
-- (como Reminders)» — sobre el tablero que ya existe: «creo que se puede
-- customizar más todavía, hacer mejor».
--
--   · recordar_at  : fecha y hora en que la nota debe avisar (null = sin recordatorio).
--   · recordado_at : cuándo la persona dio el aviso por visto («Listo»). Mientras
--                    sea null y recordar_at ya pasó, el aviso sigue pendiente.
--                    Posponer = cambiar recordar_at (vuelve a quedar en null).
--   · tinta        : color de la letra (auto = el que corresponde al papel).
--   · tamano       : normal | ancha (ocupa el ancho completo del tablero).
--   · adorno       : sello de la esquina (importante, idea, llamar…).
-- Como los demás estilos, tinta, tamano y adorno NO llevan CHECK: la lista
-- válida vive en backend/src/notas/notas.reglas.ts.
--
-- Aditiva e idempotente. Sin ella las notas siguen funcionando como antes: el
-- servidor lee y guarda sin estos campos y la pantalla oculta los controles.
alter table public.notas_adhesivas add column if not exists recordar_at  timestamptz;
alter table public.notas_adhesivas add column if not exists recordado_at timestamptz;
alter table public.notas_adhesivas add column if not exists tinta        text not null default 'auto';
alter table public.notas_adhesivas add column if not exists tamano       text not null default 'normal';
alter table public.notas_adhesivas add column if not exists adorno       text not null default 'ninguno';

-- Para encontrar rápido los recordatorios pendientes de una persona.
create index if not exists notas_adhesivas_recordar_idx
  on public.notas_adhesivas (user_id, recordar_at)
  where recordar_at is not null and recordado_at is null;
