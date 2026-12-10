-- (2026-12-10) Campañas de margen: qué pasa con el stock. Pedido de Ariel:
--   «Al crear una nueva campaña de margen, se debe desplegar los SKUs
--    correspondientes a la selección correspondiente. Adicionalmente permitir
--    que se pueda ofertar independiente de que tenga stock o no (esto es
--    mediante un check activable). Esto se determina según las siguientes
--    opciones: Hasta agotar stock, número fijo límite, vender aunque no tenga
--    stock.»
--
-- modo_stock: cómo trata la campaña a los productos sin stock.
--   · 'hasta_agotar_stock' — el descuento vale mientras el producto tenga
--     stock; sin stock vuelve a su precio de lista (y en el portal no sale en
--     Ofertas por esta campaña).
--   · 'limite_fijo'        — se ofrece aunque no haya stock, con un tope de
--     unidades POR PRODUCTO: es el cupo que ya existía (limite_unidades).
--   · 'vender_sin_stock'   — se ofrece aunque no haya stock y sin tope.
--
-- Las campañas que ya existen conservan lo que hacen hoy (se aplican sin mirar
-- el stock): las que tienen cupo quedan en 'limite_fijo' y las demás en
-- 'vender_sin_stock'. Aditiva e idempotente: se puede correr más de una vez.

alter table public.campanas_margen add column if not exists modo_stock text;

update public.campanas_margen
   set modo_stock = case when coalesce(limite_unidades, 0) > 0 then 'limite_fijo' else 'vender_sin_stock' end
 where modo_stock is null;

alter table public.campanas_margen alter column modo_stock set default 'vender_sin_stock';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'campanas_margen_modo_stock_check') then
    alter table public.campanas_margen
      add constraint campanas_margen_modo_stock_check
      check (modo_stock is null or modo_stock in ('hasta_agotar_stock', 'limite_fijo', 'vender_sin_stock'));
  end if;
end $$;

comment on column public.campanas_margen.modo_stock is
  '(2026-12-10) hasta_agotar_stock = solo con stock; limite_fijo = aunque no haya stock, hasta limite_unidades por producto; vender_sin_stock = aunque no haya stock, sin tope.';
