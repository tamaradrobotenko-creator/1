-- Adds admin revision/archived markers without exposing new data to shoppers.
-- Corrects literal bracket matching in receipt payment-tag sync. No order rows are backfilled.
BEGIN;
CREATE OR REPLACE FUNCTION public.ll_admin_orders_v1()
 RETURNS SETOF jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
 select receipt from (
 select o.created_at stamp,jsonb_build_object(
 'id',o.id,'admin_revision',h.revision,'admin_archived',false,'order_number',o.order_number,'created_at',o.created_at,
 'customer_name',o.customer_name,'customer_phone',o.customer_phone,'delivery_type',o.delivery_type,
 'delivery_address',o.delivery_address,'total_amount',o.total_amount,'set_discount_amount',o.set_discount_amount,
 'status',case when o.status='completed' then 'DELIVERED' when o.status='confirmed' and exists
 (select from ll_alerts.shipments s where s.order_id=o.id) then 'SHIPPED' else upper(o.status) end,
 'is_non_pickup',h.snapshot->'isNonPickup','payment_status',h.snapshot->>'paymentStatus',
 'order_items',(select jsonb_agg(jsonb_build_object('id',i.id,'qty',i.qty,'unit_price',i.unit_price,
 'product_variants',jsonb_build_object('variant_size',v.variant_size,'variant_sku',v.variant_sku,
 'products',jsonb_build_object('name_ua',p.name_ua,'name_ru',p.name_ru,'our_sku',p.our_sku))) order by i.id)
 from public.order_items i left join public.product_variants v on v.id=i.variant_id
 left join public.products p on p.id=v.product_id where i.order_id=o.id)) receipt
 from public.orders o left join public.ll_order_history h on h.order_id=o.id
 union all
 select to_timestamp((snapshot->>'createdAt')::double precision/1000),
 jsonb_build_object('id',h.id,'admin_revision',null,'admin_archived',true,'order_number',source_number,'created_at',to_timestamp((snapshot->>'createdAt')::double precision/1000),
 'customer_name',snapshot->>'fullName','customer_phone',snapshot->>'phone','status',snapshot->>'status',
 'delivery_type',case when snapshot->>'deliveryMethod'='SELF_PICKUP' then 'pickup' when snapshot->>'carrier'='UKRPOSHTA' then 'ukrposhta' else 'nova_poshta' end,
 'delivery_address',concat_ws(', ',nullif(snapshot->>'city',''),snapshot->>'branchOrAddress'),
 'total_amount',snapshot->'totalUah','payment_method',snapshot->>'paymentMethod','payment_status',snapshot->>'paymentStatus',
 'is_non_pickup',snapshot->'isNonPickup','legacy_items',snapshot->'items')
 from public.ll_order_history h where order_id is null
 ) combined order by stamp desc nulls last limit 150
$function$;
REVOKE ALL ON FUNCTION public.ll_admin_orders_v1() FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ll_admin_orders_v1() TO service_role;
CREATE OR REPLACE FUNCTION public.ll_sync_receipt_v1()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare previous text; target text; line record;
begin
 if new.order_id is null then return new; end if;
 select status into strict previous from public.orders where id=new.order_id for update;
 target:=case new.snapshot->>'status' when 'CANCELLED' then 'cancelled' when 'DELIVERED' then 'completed'
 when 'NEW' then 'new' else 'confirmed' end;
 if old.snapshot->>'status' is distinct from new.snapshot->>'status' then
   if previous in ('completed','cancelled') and previous<>target then raise exception 'final order'; end if;
   if previous<>target and target in ('completed','cancelled') then
     for line in select variant_id,qty from public.order_items where order_id=new.order_id order by variant_id loop
       update public.product_variants set reserved_qty=reserved_qty-line.qty,
       stock_qty=stock_qty-case when target='completed' then line.qty else 0 end
       where id=line.variant_id and reserved_qty>=line.qty;
       if not found then raise exception 'reservation mismatch'; end if;
     end loop;
   end if;
   if new.snapshot->>'status'='SHIPPED' then
     insert into ll_alerts.shipments(order_id) values(new.order_id) on conflict do nothing;
   elsif old.snapshot->>'status'='SHIPPED' then
     delete from ll_alerts.shipments where order_id=new.order_id;
   end if;
   update public.orders set status=target where id=new.order_id;
 end if;
 if new.snapshot->>'paymentStatus' is distinct from old.snapshot->>'paymentStatus' then
   update public.orders set delivery_address=regexp_replace(delivery_address,'[[]PSTAT:[A-Z_]+[]]',
   '[PSTAT:'||(new.snapshot->>'paymentStatus')||']') where id=new.order_id;
 end if;
 return new;
end $function$;
COMMIT;
