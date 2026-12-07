begin;
create table public.commerce_buyer_profiles(
 user_id uuid primary key references auth.users on delete cascade,
 first_name text not null check(length(btrim(first_name)) between 1 and 59),
 last_name text not null check(length(btrim(last_name)) between 1 and 60),
 street text not null check(length(btrim(street)) between 1 and 200),
 postal_code text not null check(length(btrim(postal_code)) between 1 and 20),
 city text not null check(length(btrim(city)) between 1 and 100),
 province text not null check(length(btrim(province)) between 1 and 80),
 country text not null default 'Italia' check(length(btrim(country)) between 1 and 100),
 phone text not null check(length(btrim(phone)) between 1 and 50),
 updated_at timestamptz not null default now(),
 check(lower(country)<>'italia' or postal_code ~ '^[0-9]{5}$')
);
alter table public.commerce_buyer_profiles enable row level security;
revoke all on public.commerce_buyer_profiles from public,anon,authenticated;
grant select on public.commerce_buyer_profiles to authenticated;
create policy commerce_buyer_profile_own on public.commerce_buyer_profiles for select to authenticated using(user_id=(select auth.uid()));
create function public.commerce_save_buyer_profile(details jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare saved public.commerce_buyer_profiles%rowtype;
begin
 if not exists(select 1 from auth.users where id=auth.uid() and email_confirmed_at is not null) then raise exception 'Verifica la tua email' using errcode='42501';end if;
 insert into public.commerce_buyer_profiles(user_id,first_name,last_name,street,postal_code,city,province,country,phone)
 values(auth.uid(),btrim(details->>'first_name'),btrim(details->>'last_name'),btrim(details->>'street'),btrim(details->>'postal_code'),btrim(details->>'city'),btrim(details->>'province'),coalesce(nullif(btrim(details->>'country'),''),'Italia'),btrim(details->>'phone'))
 on conflict(user_id) do update set first_name=excluded.first_name,last_name=excluded.last_name,street=excluded.street,postal_code=excluded.postal_code,city=excluded.city,province=excluded.province,country=excluded.country,phone=excluded.phone,updated_at=now()
 returning * into saved;
 return to_jsonb(saved)-'user_id';
end $$;
revoke all on function public.commerce_save_buyer_profile(jsonb) from public,anon,authenticated;
grant execute on function public.commerce_save_buyer_profile(jsonb) to authenticated;
alter table public.orders add column delivery_profile jsonb;
create function public.commerce_registered_checkout(store_slug text,lines jsonb,request_id uuid,coupon text,delivery_method text) returns uuid
language plpgsql security definer set search_path='' as $$
declare p public.commerce_buyer_profiles%rowtype; address_value text; order_id uuid; snap jsonb; previous jsonb;
begin
 select * into p from public.commerce_buyer_profiles where user_id=auth.uid() for share;
 if not found then raise exception 'Completa la registrazione prima di ordinare.';end if;
 address_value=concat_ws(', ',p.street,p.postal_code||' '||p.city||' ('||p.province||')',p.country);
 snap=to_jsonb(p)-'user_id'-'updated_at';
 order_id=public.commerce_checkout_order(store_slug,p.first_name||' '||p.last_name,lines,request_id,coupon,p.phone,delivery_method,address_value);
 select delivery_profile into previous from public.orders where id=order_id for update;
 if previous is not null and previous is distinct from snap then raise exception 'Dati diversi dall’ordine originale.';end if;
 update public.orders set delivery_profile=snap where id=order_id;
 return order_id;
end $$;
revoke all on function public.commerce_registered_checkout(text,jsonb,uuid,text,text) from public,anon,authenticated;
grant execute on function public.commerce_registered_checkout(text,jsonb,uuid,text,text) to authenticated;
-- Only the registered checkout is exposed to clients. Legacy routines remain internal.
revoke execute on function public.commerce_catalog_order(text,text,jsonb,uuid),public.commerce_catalog_order_discount(text,text,jsonb,uuid,text),public.commerce_checkout_order(text,text,jsonb,uuid,text,text,text,text) from authenticated;
commit;
