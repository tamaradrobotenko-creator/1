create function public.ll_admin_orders_v1() returns jsonb
language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(r) order by r.created_at desc,r.id desc),'[]'::jsonb)
 from (
  select o.id,o.order_number,o.customer_name,o.customer_phone,o.delivery_type,o.delivery_address,
   o.total_amount,o.set_discount_amount,o.created_at,
   case when o.status='completed' then 'DELIVERED'
        when o.status='confirmed' and s.order_id is not null then 'SHIPPED'
        else upper(o.status) end as order_status,
   (select jsonb_agg(jsonb_build_object('id',i.id,'qty',i.qty,'unit_price',i.unit_price,
     'product_variants',jsonb_build_object('variant_size',v.variant_size,'variant_sku',v.variant_sku,
     'products',jsonb_build_object('our_sku',p.our_sku,'name_ua',p.name_ua,'name_ru',p.name_ru))) order by i.id)
    from public.order_items i left join public.product_variants v on v.id=i.variant_id
    left join public.products p on p.id=v.product_id where i.order_id=o.id) order_items
  from public.orders o left join ll_alerts.shipments s on s.order_id=o.id
  order by o.created_at desc,o.id desc limit 150
 ) r
$$;
revoke all on function public.ll_admin_orders_v1() from public,anon,authenticated;
grant execute on function public.ll_admin_orders_v1() to service_role;
