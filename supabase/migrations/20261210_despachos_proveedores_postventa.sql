-- (2026-12-10) Despachos y choferes + Proveedores + Postventa.
-- Pedidos de Ariel (lote de 17 puntos):
--  · Punto 10: «La nota que se agrega en la sección Rutas del módulo despacho
--    choferes, debe visualizarse en el listado paradas. Adicionalmente permitir
--    exportar a pdf con el detalle de la ruta a seguir y orden. Adicionalmente
--    agregar el campo en Viaje libre y Retiro el campo "Proveedor", para
--    considerar la dirección del proveedor. En el caso de que tenga más de 1
--    dirección, permitir seleccionar la dirección correspondiente.»
--  · Punto 11: «En el módulo proveedores, permitir agregar más de 1 dirección.»
--  · Punto 14: «Permitir agregar más de un despacho a una misma guía de
--    despacho. Permitir agregar nota y agregar check "Post Venta".
--    Adicionalmente este nuevo despacho se puede agregar mediante ticket post
--    venta.»
--
-- Todo es aditivo e idempotente. Sin esta migración la plataforma sigue
-- andando como antes y avisa qué falta al usar lo nuevo.

-- 1) Proveedores con varias direcciones (punto 11).
--    Lista de { etiqueta, direccion, comuna, lat, lng, principal }. La columna
--    `direccion` de siempre se conserva y guarda la PRINCIPAL, para que todo lo
--    que ya la lee (gestión de compras, PDF de solicitud de compra) siga igual.
alter table public.proveedores
  add column if not exists direcciones jsonb not null default '[]'::jsonb;

-- La dirección que ya tenía cada proveedor pasa a ser su primera (principal).
update public.proveedores
   set direcciones = jsonb_build_array(jsonb_build_object(
         'etiqueta', 'Principal',
         'direccion', trim(direccion),
         'comuna', '',
         'lat', null,
         'lng', null,
         'principal', true))
 where coalesce(jsonb_array_length(direcciones), 0) = 0
   and coalesce(trim(direccion), '') <> '';

comment on column public.proveedores.direcciones is
  'Direcciones del proveedor: [{etiqueta, direccion, comuna, lat, lng, principal}]. La principal se copia también en «direccion».';

-- 2) Viajes: proveedor (viaje libre y retiro), «Post Venta» y de dónde salió
--    el despacho (puntos 10 y 14).
alter table public.viajes
  add column if not exists proveedor_id bigint references public.proveedores(id) on delete set null,
  add column if not exists proveedor_nombre text,
  add column if not exists post_venta boolean not null default false,
  add column if not exists postventa_solicitud_id bigint,
  add column if not exists despacho_adicional_id bigint;

comment on column public.viajes.proveedor_id is 'Proveedor del viaje libre o retiro (su dirección elegida va en destino_direccion).';
comment on column public.viajes.proveedor_nombre is 'Nombre del proveedor al crear el viaje (queda aunque se edite o borre el proveedor).';
comment on column public.viajes.post_venta is 'Despacho marcado «Post Venta» (re-envío, cambio, faltante…).';
comment on column public.viajes.postventa_solicitud_id is 'Solicitud de postventa que originó este despacho, si vino de ahí.';
comment on column public.viajes.despacho_adicional_id is 'Despacho adicional (despachos_adicionales) del que nació este viaje.';

-- 3) Más de un despacho por guía (punto 14): hasta hoy una guía interna no
--    podía estar en dos viajes activos a la vez. Se quita esa restricción; el
--    índice normal viajes_doc_idx sigue para las búsquedas.
drop index if exists public.viajes_doc_activo_uniq;

-- 4) Despachos adicionales de una guía que aún no tienen chofer: los pide
--    Postventa (ticket) y caen en «Por despachar» de Despachos y Choferes,
--    marcados «Post Venta», con su nota y el N° de solicitud. Al asignarles
--    chofer se convierten en viaje (viaje_id).
create table if not exists public.despachos_adicionales (
  id                      bigserial primary key,
  documento_id            bigint not null,          -- licitacion_documentos.id (la guía de despacho)
  nota                    text,
  post_venta              boolean not null default true,
  postventa_solicitud_id  bigint,
  creado_por              text,
  created_at              timestamptz not null default now(),
  viaje_id                uuid references public.viajes(id) on delete set null,
  asignado_at             timestamptz,
  descartado_at           timestamptz,
  descartado_por          text
);
create index if not exists despachos_adicionales_doc_idx on public.despachos_adicionales (documento_id);
create index if not exists despachos_adicionales_solicitud_idx on public.despachos_adicionales (postventa_solicitud_id);
create index if not exists despachos_adicionales_pendientes_idx
  on public.despachos_adicionales (created_at desc)
  where viaje_id is null and descartado_at is null;

-- Solo la usa el backend (service_role): RLS habilitada sin políticas.
alter table public.despachos_adicionales enable row level security;

comment on table public.despachos_adicionales is
  'Despachos extra sobre una guía de despacho ya emitida (p. ej. pedidos desde un ticket de Postventa). Sin chofer van a «Por despachar».';
