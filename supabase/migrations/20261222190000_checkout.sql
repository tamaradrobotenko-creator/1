alter table public.ll_order_history add column order_id uuid unique references public.orders(id);
create function public.ll_checkout_v1(p_uid text,p_request uuid,p_data jsonb,p_items jsonb)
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

create function public.ll_sync_receipt_v1() returns trigger language plpgsql security definer
set search_path=pg_catalog as $$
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
   update public.orders set status=target where id=new.order_id;
 end if;
 if new.snapshot->>'paymentStatus' is distinct from old.snapshot->>'paymentStatus' then
   update public.orders set delivery_address=regexp_replace(delivery_address,'\[PSTAT:[A-Z_]+\]',
   '[PSTAT:'||(new.snapshot->>'paymentStatus')||']') where id=new.order_id;
 end if;
 return new;
end $$;
revoke all on function public.ll_sync_receipt_v1() from public,anon,authenticated;
create trigger ll_receipt_sync after update of snapshot on public.ll_order_history
for each row execute function public.ll_sync_receipt_v1();
