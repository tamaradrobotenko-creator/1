create function public.ll_guest_lookup_v1(p_number text,p_phone text,p_code text)
returns jsonb language sql stable security definer set search_path=pg_catalog as $$
 select jsonb_build_object('id',o.id,'order_number',o.order_number,'created_at',o.created_at,
 'customer_name',o.customer_name,'customer_phone',o.customer_phone,'status',o.status,
 'delivery_type',o.delivery_type,'delivery_address',o.delivery_address,'total_amount',o.total_amount,
 'set_discount_amount',o.set_discount_amount,'order_items',(
 select jsonb_agg(jsonb_build_object('id',i.id,'unit_price',i.unit_price,'qty',i.qty,
 'product_variants',jsonb_build_object('variant_size',v.variant_size,'variant_sku',v.variant_sku,
 'products',jsonb_build_object('name_ua',p.name_ua,'name_ru',p.name_ru,'our_sku',p.our_sku))))
 from public.order_items i left join public.product_variants v on v.id=i.variant_id
 left join public.products p on p.id=v.product_id where i.order_id=o.id))
 from public.orders o
 where p_code ~ '^[A-Z0-9]{6}$' and right(o.delivery_address,12)='[TOK:'||p_code||']'
 and ((p_number ~ '^[0-9]{1,10}$' and o.order_number::text=p_number and p_phone is null)
 or (p_number is null and p_phone ~ '^[0-9]{10}$' and right(regexp_replace(o.customer_phone,'[^0-9]','','g'),10)=p_phone))
 order by o.created_at desc limit 1
$$;
revoke all on function public.ll_guest_lookup_v1(text,text,text) from public,anon,authenticated;
grant execute on function public.ll_guest_lookup_v1(text,text,text) to service_role;
