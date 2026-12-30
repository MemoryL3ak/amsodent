-- (2026-12-30) Usuarios «Solo calendario audiovisual» (roles calendario_ver y
-- calendario_editar de `profiles`; ver backend/src/auth/solo-calendario.ts).
--
-- La API ya les cierra todo lo que no es el calendario. Pero la sesión de un
-- usuario también sirve para consultar la base directamente, y varias tablas
-- dejan leer a cualquiera que haya iniciado sesión (productos, metas, cobranza,
-- documentos…). Esto les cierra esa vía, sin cambiar nada para el resto: son
-- políticas RESTRICTIVAS, que se suman a las que ya existen en cada tabla.
--
-- Siguen abiertas para ellos su propia fila de `profiles` y el registro de sus
-- sesiones (user_sessions, user_activity_daily). El calendario lo entrega el
-- backend con service_role, al que las políticas no le afectan.
--
-- NO cubre las tablas con RLS apagado (clientes, items_licitacion,
-- product_campaigns, product_campaign_items, productos_temp): ahí no rige
-- ninguna política, para nadie. Es la fase 2 pendiente de la auditoría.
--
-- Una tabla nueva con políticas para `authenticated` necesita la suya: basta con
-- correr de nuevo este archivo. Idempotente.
-- Para deshacer: borrar las políticas «solo_calendario_fuera».

create or replace function public.es_solo_calendario()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and lower(btrim(p.rol)) in ('calendario_ver', 'calendario_editar')
  );
$$;
comment on function public.es_solo_calendario() is 'true si quien consulta es un usuario «solo calendario audiovisual».';
revoke all on function public.es_solo_calendario() from public;
grant execute on function public.es_solo_calendario() to anon, authenticated, service_role;

do $$
declare
  t record;
begin
  for t in
    select distinct p.schemaname, p.tablename
    from pg_policies p
    where (p.schemaname = 'public' and p.tablename not in ('profiles', 'user_sessions', 'user_activity_daily')
           or p.schemaname = 'storage' and p.tablename = 'objects')
      and p.policyname <> 'solo_calendario_fuera'
      and p.roles && array['authenticated', 'public']::name[]
  loop
    execute format('drop policy if exists solo_calendario_fuera on %I.%I', t.schemaname, t.tablename);
    execute format(
      'create policy solo_calendario_fuera on %I.%I as restrictive for all to authenticated using (not (select public.es_solo_calendario())) with check (not (select public.es_solo_calendario()))',
      t.schemaname, t.tablename);
  end loop;
end $$;

-- De `profiles` solo ven su propia fila.
drop policy if exists solo_calendario_fuera on public.profiles;
create policy solo_calendario_fuera on public.profiles
  as restrictive for select to authenticated
  using (id = (select auth.uid()) or not (select public.es_solo_calendario()));
