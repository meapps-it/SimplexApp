begin;
alter table public.orders add column contact_phone text not null default '' check(length(contact_phone)<=50),
 add column delivery_method text not null default '' check(delivery_method in ('','pickup','shipping')),
 add column delivery_address text not null default '' check(length(delivery_address)<=1000);
create function public.commerce_checkout_order(store_slug text,buyer_name text,lines jsonb,request_id uuid,coupon text,contact_phone text,delivery_method text,delivery_address text) returns uuid
language plpgsql security definer set search_path='' as $$
declare order_key uuid; saved public.orders%rowtype; phone_value text; address_value text;
begin
 phone_value=btrim(coalesce(contact_phone,''));
 address_value=btrim(coalesce(delivery_address,''));
 if auth.uid() is null then raise exception 'Verifica la tua email per continuare' using errcode='42501'; end if;
 if request_id is null or length(btrim(coalesce(buyer_name,''))) not between 1 and 120
 or length(phone_value) not between 1 and 50 or delivery_method is null or delivery_method not in ('pickup','shipping')
 or (delivery_method='shipping' and length(address_value) not between 1 and 1000) then
 raise exception 'Completa i recapiti e la consegna.'; end if;
 if delivery_method='pickup' then address_value=''; end if;
 perform pg_advisory_xact_lock(hashtextextended(request_id::text,0));
 order_key=public.commerce_catalog_order_discount(store_slug,buyer_name,lines,request_id,coupon);
 select * into saved from public.orders where id=order_key for update;
 if saved.delivery_method<>'' then
  if saved.contact_phone is distinct from phone_value or saved.delivery_method is distinct from delivery_method or saved.delivery_address is distinct from address_value then raise exception 'Dati diversi dall’ordine originale.';end if;
  return order_key;
 end if;
 update public.orders set contact_phone=phone_value,delivery_method=commerce_checkout_order.delivery_method,delivery_address=address_value where id=order_key;
 return order_key;
end $$;
revoke all on function public.commerce_checkout_order(text,text,jsonb,uuid,text,text,text,text) from public,anon,authenticated;
grant execute on function public.commerce_checkout_order(text,text,jsonb,uuid,text,text,text,text) to authenticated;
commit;
