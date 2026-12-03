-- (2026-12-03) Perfil «Sala Ventas»: ver y editar productos, y levantar tickets
-- de postventa. Pedido de Ariel: «Rol Sala de ventas: Ver y editar Productos,
-- permiten levantar ticket de [postventa]».
--
-- El perfil tenía venta_directa, cotizaciones y productos_ver (catálogo en
-- solo lectura). Se le suman:
--   · editar_productos → edita el catálogo con el formulario completo (con él,
--     productos_ver deja de ser «solo ver»; no puede aprobar pendientes ni
--     eliminar, que siguen siendo del administrador);
--   · postventa        → entra a Postventa, levanta solicitudes y sigue las suyas.
-- Solo agrega lo que falta (conserva el orden y lo que ya tenga el perfil) y
-- se puede correr más de una vez. Si el perfil no existe, no hace nada.
update public.permission_profiles p
set permisos = p.permisos || (
      select coalesce(jsonb_agg(k), '[]'::jsonb)
      from unnest(array['editar_productos', 'postventa']) as k
      where not (p.permisos ? k)
    ),
    updated_at = now()
where lower(btrim(p.nombre)) in ('sala ventas', 'sala de ventas')
  and jsonb_typeof(p.permisos) = 'array'
  and not (p.permisos ?& array['editar_productos', 'postventa']);
