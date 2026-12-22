-- (2026-12-22) Pagos a proveedores: varios archivos de respaldo.
-- Pedido de Ariel: «En nueva solicitud de pago, permitir agregar más de 1
-- archivo».
--
-- El primer archivo sigue en archivo_path / archivo_nombre, como siempre. Los
-- demás de la misma actividad van en `archivos_extra`: una lista
-- [{ "path": "…", "nombre": "…" }]. Viven en el mismo bucket privado
-- `pagos-proveedores`. Aditiva e idempotente.
alter table public.pagos_proveedores_actividades
  add column if not exists archivos_extra jsonb not null default '[]'::jsonb;

comment on column public.pagos_proveedores_actividades.archivos_extra is
  'Archivos de la actividad además de archivo_path: lista de {path, nombre}.';
