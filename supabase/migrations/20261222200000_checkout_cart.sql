create or replace function public.ll_checkout_v1(p_uid text,p_request uuid,p_data jsonb,p_items jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare
 r record; o public.orders%rowtype; total numeric:=0; units int:=0;
 lines jsonb:='[]'; labels jsonb:='[]'; stamp bigint;
begin
 if not exists(select from public.ll_customer_state where uid=p_uid) or
    jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 100
 then raise exception 'invalid checkout'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_request::text,0));
 select a.* into o from public.orders a join public.ll_order_history h on h.order_id=a.id
 where a.id=p_request and h.owner_uid=p_uid;
 if found then return jsonb_build_object('id',o.id,'order_number',o.order_number::text); end if;
 -- Clients predating cart_id still clear their cart separately.
 if exists(select from jsonb_array_elements(p_items) e where e ? 'cart_id') then
   perform 1 from public.ll_customer_state where uid=p_uid for update;
   if (select count(distinct e->>'cart_id') from jsonb_array_elements(p_items) e)<>jsonb_array_length(p_items)
   or exists (
     select from jsonb_array_elements(p_items) e
     where not exists(
       select from public.ll_customer_state s cross join lateral jsonb_array_elements(s.cart) c
       where s.uid=p_uid and c->>'id'=e->>'cart_id'
       and (c->>'quantity')::int=(e->>'qty')::int
       and c->>'productId'=e->>'cart_product_id'
       and c->>'selectedSize'=e->>'cart_size'
     )
   ) then raise exception 'cart changed'; end if;
   update public.ll_customer_state s set cart=coalesce((
     select jsonb_agg(c order by pos) from jsonb_array_elements(s.cart) with ordinality t(c,pos)
     where not exists(select from jsonb_array_elements(p_items) e where e->>'cart_id'=c->>'id')
   ),'[]'::jsonb),revision=revision+1,updated_at=now() where s.uid=p_uid;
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
 stamp:=floor(extract(epoch from o.created_at)*1000);
 insert into public.ll_order_history(owner_uid,order_id,source_number,snapshot)
 values(p_uid,o.id,o.order_number::text,(p_data-'encoded')||jsonb_build_object(
 'userId',p_uid,'orderNumber',o.order_number::text,'status','NEW','paymentStatus','UNPAID',
 'totalUah',total,'itemsCount',units,'items',labels,'createdAt',stamp,'updatedAt',stamp));
 return jsonb_build_object('id',o.id,'order_number',o.order_number::text);
end $$;
revoke all on function public.ll_checkout_v1(text,uuid,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.ll_checkout_v1(text,uuid,jsonb,jsonb) to service_role;


