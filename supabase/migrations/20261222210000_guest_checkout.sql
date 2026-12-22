create or replace function public.ll_guest_checkout_v1(p_request uuid,p_data jsonb,p_items jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare
 r record; o public.orders%rowtype; total numeric:=0; units int:=0;
 lines jsonb:='[]'; labels jsonb:='[]'; stamp bigint;
begin
 if p_request is null or
    jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 100
 then raise exception 'invalid checkout'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_request::text,0));
 select * into o from public.orders where id=p_request;
 if found then
   if o.delivery_address is distinct from p_data->>'encoded' or o.customer_phone is distinct from p_data->>'phone'
     or exists(select from public.ll_order_history where order_id=p_request)
     then raise exception 'request mismatch'; end if;
   return jsonb_build_object('id',o.id,'order_number',o.order_number::text,'created_at',o.created_at,'total',o.total_amount);
 end if;
 for r in
  select i.*,c.retail_price,c.name_ua,c.variant_size from jsonb_to_recordset(p_items)
    i(variant_id uuid,qty integer,unit_price numeric)
    left join public.public_catalog c on c.variant_id=i.variant_id
    order by i.variant_id
 loop
   if r.retail_price is null or r.unit_price is distinct from r.retail_price or r.qty is null or r.qty not between 1 and 999
     then raise exception 'invalid item or price'; end if;
   total:=total+r.qty*r.retail_price; units:=units+r.qty;
   lines:=lines||jsonb_build_array(jsonb_build_object('variant_id',r.variant_id,'qty',r.qty,'unit_price',r.retail_price));
   labels:=labels||jsonb_build_array(concat_ws(' · ',r.name_ua,nullif(r.variant_size::text,''),r.qty||' шт.'));
 end loop;
 if jsonb_array_length(lines)<>jsonb_array_length(p_items) then raise exception 'ambiguous items'; end if;
 perform public.reserve_order_items(lines);
 insert into public.orders(id,customer_name,customer_phone,delivery_type,delivery_address,total_amount,set_discount_amount)
 values(p_request,p_data->>'fullName',p_data->>'phone',p_data->>'deliveryType',p_data->>'encoded',total,0)
 returning * into o;
 insert into public.order_items(order_id,variant_id,qty,unit_price)
 select o.id,variant_id,qty,unit_price from jsonb_to_recordset(lines) i(variant_id uuid,qty integer,unit_price numeric);
 return jsonb_build_object('id',o.id,'order_number',o.order_number::text,'created_at',o.created_at,'total',o.total_amount);
end $$;
revoke all on function public.ll_guest_checkout_v1(uuid,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.ll_guest_checkout_v1(uuid,jsonb,jsonb) to service_role;
