-- (2026-12-30) Audiovisual/RRSS: nuevo tipo de actividad «Grabación Rebeca».
-- Pedido de Ariel: «En el módulo audiovisual agregar el tipo "Grabación Rebeca"».
--
-- Solo amplía la lista de tipos que acepta la tabla; no cambia ninguna fila.
-- Idempotente. Requiere 20261222_audiovisual.sql. Sin ella, elegir el tipo nuevo
-- da un aviso claro al guardar; lo demás sigue funcionando.
alter table public.audiovisual_actividades drop constraint if exists audiovisual_actividades_tipo_check;
alter table public.audiovisual_actividades add constraint audiovisual_actividades_tipo_check
  check (tipo in ('grabacion', 'grabacion_rebeca', 'evento', 'fotos', 'publicacion', 'otro'));
