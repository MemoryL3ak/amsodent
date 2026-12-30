-- (2026-12-29) Portal del cliente: «Solicitar demo gratis».
-- Pedido de Ariel: «En el portal de cliente (login), necesitamos implementar un
-- botón que diga "Solicitar demo gratis". Esto debe redirigir a un formulario
-- donde el cliente ingresa su información».
--
-- El formulario es público (/portal-cliente/solicitar-demo) y llega a la misma
-- bandeja que las solicitudes de acceso (Acceso Portal Clientes). «clase» dice
-- qué se pidió; lo que ya existe queda como «acceso».
-- Requiere 20261222_portal_solicitudes_acceso. Aditiva e idempotente.
alter table public.portal_solicitudes_acceso
  add column if not exists clase text not null default 'acceso';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'portal_solicitudes_acceso_clase_check' and conrelid = 'public.portal_solicitudes_acceso'::regclass) then
    alter table public.portal_solicitudes_acceso
      add constraint portal_solicitudes_acceso_clase_check check (clase in ('acceso', 'demo'));
  end if;
end $$;

notify pgrst, 'reload schema';
