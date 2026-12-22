create function public.ll_admin_orders_v1() returns setof jsonb
language sql stable security definer set search_path=pg_catalog as $$
 select receipt from (
 select o.created_at stamp,jsonb_build_object(
 'id',o.id,'order_number',o.order_number,'created_at',o.created_at,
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
 jsonb_build_object('id',h.id,'order_number',source_number,'created_at',to_timestamp((snapshot->>'createdAt')::double precision/1000),
 'customer_name',snapshot->>'fullName','customer_phone',snapshot->>'phone','status',snapshot->>'status',
 'delivery_type',case when snapshot->>'deliveryMethod'='SELF_PICKUP' then 'pickup' when snapshot->>'carrier'='UKRPOSHTA' then 'ukrposhta' else 'nova_poshta' end,
 'delivery_address',concat_ws(', ',nullif(snapshot->>'city',''),snapshot->>'branchOrAddress'),
 'total_amount',snapshot->'totalUah','payment_method',snapshot->>'paymentMethod','payment_status',snapshot->>'paymentStatus',
 'is_non_pickup',snapshot->'isNonPickup','legacy_items',snapshot->'items')
 from public.ll_order_history h where order_id is null
 ) combined order by stamp desc nulls last limit 150
$$;
revoke all on function public.ll_admin_orders_v1() from public,anon,authenticated;
grant execute on function public.ll_admin_orders_v1() to service_role;
