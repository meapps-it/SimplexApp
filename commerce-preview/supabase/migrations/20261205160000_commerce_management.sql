begin;
alter table public.products
 add column brand text not null default '' check(length(brand)<=120),
 add column subcategory text not null default '' check(length(subcategory)<=80),
 add column sku text not null default '' check(length(sku)<=80),
 add column cost_minor integer check(cost_minor between 0 and 99999999),
 add column stock integer check(stock between 0 and 1000000),
 add column featured boolean not null default false,
 add column is_new boolean not null default false,
 add column archived boolean not null default false,
 add column promo_price_minor integer check(promo_price_minor between 0 and 99999999),
 add column promo_until timestamptz,
 add constraint product_promo_valid check(promo_price_minor is null or (promo_until is not null and promo_price_minor < price_minor)),
 add constraint product_archive_unpublished check(not archived or not published);
grant insert(brand,subcategory,sku,cost_minor,stock,featured,is_new,archived,promo_price_minor,promo_until),update(brand,subcategory,sku,cost_minor,stock,featured,is_new,archived,promo_price_minor,promo_until) on public.products to authenticated;
alter table public.variants add column size text not null default '' check(length(size)<=80),add column color text not null default '' check(length(color)<=80),add column measurement text not null default '' check(length(measurement)<=80);
grant insert(size,color,measurement),update(size,color,measurement) on public.variants to authenticated;
alter table public.customers add column phone text not null default '' check(length(phone)<=50), add column shipping_address text not null default '' check(length(shipping_address)<=1000),add column notes text not null default '' check(length(notes)<=2000);
grant insert(phone,shipping_address,notes),update(phone,shipping_address,notes) on public.customers to authenticated;
alter table public.stores add column business_name text not null default '' check(length(business_name)<=160),add column business_details text not null default '' check(length(business_details)<=2000),add column payment_info text not null default '' check(length(payment_info)<=2000),add column shipping_info text not null default '' check(length(shipping_info)<=2000),add column privacy_text text not null default '' check(length(privacy_text)<=5000),add column terms_text text not null default '' check(length(terms_text)<=5000),add column social_url text not null default '' check(social_url='' or (length(social_url)<=2048 and social_url ~ '^https://[^[:space:]]+$')),add column promo_banner text not null default '' check(length(promo_banner)<=200),add column favorites_enabled boolean not null default true,add column orders_enabled boolean not null default true;
grant insert(business_name,business_details,payment_info,shipping_info,privacy_text,terms_text,social_url,promo_banner,favorites_enabled,orders_enabled),update(business_name,business_details,payment_info,shipping_info,privacy_text,terms_text,social_url,promo_banner,favorites_enabled,orders_enabled) on public.stores to authenticated;
alter table public.orders add column payment_state text not null default 'unpaid' check(payment_state in ('unpaid','paid','refunded')),add column payment_method text not null default '' check(length(payment_method)<=100),add column tracking text not null default '' check(length(tracking)<=200),add column carrier text not null default '' check(length(carrier)<=100),add column shipping_state text not null default 'pending' check(shipping_state in ('pending','shipped','delivered')),add column workflow_label text not null default '' check(length(workflow_label)<=80);
alter table public.order_items add column product_id uuid,add column cost_minor integer;
create function public.commerce_order_details(shop uuid, target_order uuid, details jsonb) returns void language plpgsql security definer set search_path='' as $$
begin
 perform 1 from public.stores where id=shop and owner_id=auth.uid() and archived_at is null for share;
 if not found then raise exception 'Negozio non accessibile' using errcode='42501'; end if;
 update public.orders set payment_state=details->>'payment_state',payment_method=coalesce(details->>'payment_method',''),tracking=coalesce(details->>'tracking',''),carrier=coalesce(details->>'carrier',''),shipping_state=details->>'shipping_state',workflow_label=coalesce(details->>'workflow_label','') where id=target_order and store_id=shop;
 if not found then raise exception 'Ordine non disponibile'; end if;
end $$;
revoke all on function public.commerce_order_details(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.commerce_order_details(uuid,uuid,jsonb) to authenticated;
create function commerce_private.effective_price(p public.products) returns integer language sql stable set search_path='' as $$
 select case when p.promo_until>now() and p.promo_price_minor is not null then p.promo_price_minor else p.price_minor end
$$;
create or replace function commerce_private.create_order(shop uuid, buyer uuid, lines jsonb, request_id uuid, from_catalog boolean)
returns uuid language plpgsql set search_path = ''
as $$
declare
  line record;
  product public.products%rowtype;
  option_row public.variants%rowtype;
  unit_price integer;
  option_name text;
  total bigint := 0;
  existing uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended(request_id::text,0));
  if request_id is null or not exists (select 1 from public.customers where id = buyer and store_id = shop)
      or jsonb_typeof(lines) is distinct from 'array' then
    raise exception 'Cliente o righe ordine non validi';
  end if;
  if jsonb_array_length(lines) not between 1 and 50 then
    raise exception 'Inserisci da 1 a 50 righe';
  end if;
  insert into public.orders(id,store_id,customer_id,total_minor,source,request_lines)
    values(request_id,shop,buyer,0,case when from_catalog then 'catalog' else 'merchant' end,lines) on conflict (id) do nothing returning id into existing;
  if existing is null then
    if exists (select 1 from public.orders where id = request_id and store_id = shop and customer_id = buyer and request_lines = lines
      and source = case when from_catalog then 'catalog' else 'merchant' end) then
      return request_id;
    end if;
    raise exception 'Identificativo ordine già utilizzato';
  end if;

  for line in select * from jsonb_to_recordset(lines) as x(product_id uuid, variant_id uuid, quantity integer)
      order by product_id, variant_id loop
    if line.quantity is null or line.quantity not between 1 and 99 then
      raise exception 'Quantità non valida';
    end if;
    select * into product from public.products where id = line.product_id and store_id = shop and not archived and (not from_catalog or published) for update;
    if not found then raise exception 'Prodotto non disponibile'; end if;
    unit_price := commerce_private.effective_price(product);
    option_name := '';
    if line.variant_id is not null then
      update public.variants set stock = stock - line.quantity
        where id = line.variant_id and product_id = product.id and store_id = shop and stock >= line.quantity
        returning * into option_row;
      if not found then raise exception 'Variante non disponibile o scorte insufficienti'; end if;
      unit_price := coalesce(option_row.price_minor,unit_price);
      option_name := option_row.name;
    elsif exists (select 1 from public.variants where product_id = product.id) then
      raise exception 'Seleziona una variante';
    elsif product.stock is not null then
      update public.products set stock=stock-line.quantity where id=product.id and stock>=line.quantity;
      if not found then raise exception 'Scorte insufficienti'; end if;
    end if;
    insert into public.order_items (store_id,order_id,title,variant_id,variant,quantity,price_minor,product_id,cost_minor)
      values(shop,request_id,product.name,line.variant_id,option_name,line.quantity,unit_price,product.id,product.cost_minor);
    total := total + unit_price::bigint * line.quantity;
  end loop;
  update public.orders set total_minor = total where id = request_id;
  return request_id;
end $$;
create or replace function public.commerce_order_status(shop uuid, order_id uuid, previous text, next_status text)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  current_status text;
  reserved record;
begin
  perform 1 from public.stores where id=shop and owner_id=auth.uid() and archived_at is null for share;
  if auth.uid() is null or not found then
    raise exception 'Negozio non accessibile' using errcode = '42501';
  end if;
  select status into current_status from public.orders where id = order_id and store_id = shop for update;
  if not found then raise exception 'Ordine non disponibile'; end if;
  if current_status = next_status then return; end if;
  if current_status is distinct from previous or next_status is null or not (
    (current_status = 'new' and next_status in ('confirmed','cancelled')) or
    (current_status = 'confirmed' and next_status in ('completed','cancelled'))
  ) then
    raise exception 'Stato ordine cambiato. Aggiorna il gestionale e riprova.';
  end if;
  if next_status = 'cancelled' then
    for reserved in select i.variant_id, sum(i.quantity)::integer as amount
      from public.order_items i where i.order_id = commerce_order_status.order_id and i.variant_id is not null
      group by i.variant_id order by i.variant_id
    loop
      update public.variants set stock = stock + reserved.amount
        where id = reserved.variant_id and store_id = shop;
    end loop;
    for reserved in select i.product_id,sum(i.quantity)::integer as amount from public.order_items i where i.order_id=commerce_order_status.order_id and i.variant_id is null and i.product_id is not null group by i.product_id loop
      update public.products set stock=stock+reserved.amount where id=reserved.product_id and store_id=shop and stock is not null;
    end loop;
  end if;
  update public.orders set status = next_status where id = order_id and store_id = shop;
end $$;
create or replace function public.commerce_catalog(store_slug text) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('name',s.name,'description',s.description,'accent',s.accent,'cover_path',s.cover_path,'logo_path',s.logo_path,'secondary_color',s.secondary_color,'categories',s.categories,'business_name',s.business_name,'payment_info',s.payment_info,'shipping_info',s.shipping_info,'privacy_text',s.privacy_text,'terms_text',s.terms_text,'social_url',s.social_url,'promo_banner',s.promo_banner,'favorites_enabled',s.favorites_enabled,'orders_enabled',s.orders_enabled,'products',
    coalesce((select jsonb_agg(jsonb_build_object(
      'id',p.id,'name',p.name,'category',p.category,'description',p.description,
      'image_url',p.image_url,'image_path',p.image_path,'gallery_paths',p.gallery_paths,'price_minor',commerce_private.effective_price(p),'original_price_minor',p.price_minor,'brand',p.brand,'subcategory',p.subcategory,'sku',p.sku,'featured',p.featured,'is_new',p.is_new,'available',p.stock is null or p.stock>0,'variants',
      coalesce((select jsonb_agg(jsonb_build_object('id',v.id,'name',v.name,'size',v.size,'color',v.color,'measurement',v.measurement,
        'price_minor',coalesce(v.price_minor,commerce_private.effective_price(p)),'available',v.stock > 0) order by v.name)
        from public.variants v where v.product_id = p.id),'[]'::jsonb)
    ) order by p.featured desc,p.name) from public.products p where p.store_id = s.id and p.published and not p.archived),'[]'::jsonb))
  from public.stores s where s.slug = store_slug and s.published
$$;

create function public.commerce_duplicate_product(shop uuid, product uuid) returns uuid language plpgsql security definer set search_path='' as $$
declare new_id uuid;
begin
 perform 1 from public.stores where id=shop and owner_id=auth.uid() and archived_at is null for share;
 if not found then raise exception 'Negozio non accessibile' using errcode='42501'; end if;
 insert into public.products(store_id,name,description,category,image_url,image_path,gallery_paths,price_minor,brand,subcategory,sku,cost_minor,stock,featured,is_new)
 select store_id,left(name||' (copia)',120),description,category,image_url,image_path,gallery_paths,price_minor,brand,subcategory,sku,cost_minor,case when stock is null then null else 0 end,false,false from public.products where id=product and store_id=shop returning id into new_id;
 if not found then raise exception 'Prodotto non disponibile'; end if;
 insert into public.variants(store_id,product_id,name,sku,price_minor,stock,size,color,measurement)
 select store_id,new_id,name,sku,price_minor,0,size,color,measurement from public.variants where product_id=product and store_id=shop;
 return new_id;
end $$;
revoke all on function public.commerce_duplicate_product(uuid,uuid) from public,anon,authenticated;
grant execute on function public.commerce_duplicate_product(uuid,uuid) to authenticated;
create function public.commerce_export_shop(shop uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not exists(select 1 from public.stores where id=shop and owner_id=auth.uid() and archived_at is null) then raise exception 'Negozio non accessibile' using errcode='42501'; end if;
 return jsonb_build_object('store',(select to_jsonb(s)-'owner_id' from public.stores s where id=shop),'products',(select coalesce(jsonb_agg(to_jsonb(p)),'[]'::jsonb) from public.products p where store_id=shop),'variants',(select coalesce(jsonb_agg(to_jsonb(v)),'[]'::jsonb) from public.variants v where store_id=shop),'customers',(select coalesce(jsonb_agg(to_jsonb(c)),'[]'::jsonb) from public.customers c where store_id=shop),'orders',(select coalesce(jsonb_agg(to_jsonb(o)),'[]'::jsonb) from public.orders o where store_id=shop),'order_items',(select coalesce(jsonb_agg(to_jsonb(i)),'[]'::jsonb) from public.order_items i where store_id=shop));
end $$;
revoke all on function public.commerce_export_shop(uuid) from public,anon,authenticated;
grant execute on function public.commerce_export_shop(uuid) to authenticated;
alter table public.customers add column created_at timestamptz;
alter table public.customers alter column created_at set default now();
create table commerce_private.catalog_events(store_id uuid not null references public.stores on delete cascade,day date not null,session_key uuid not null,product_key uuid not null,primary key(store_id,day,session_key,product_key));
alter table commerce_private.catalog_events enable row level security;
create function public.commerce_catalog_view(store_slug text, session_key uuid, product_key uuid default null) returns void language plpgsql security definer set search_path='' as $$
declare shop uuid;
begin
 select id into shop from public.stores where slug=store_slug and published and archived_at is null;
 if shop is null or session_key is null then return; end if;
 if product_key is not null and not exists(select 1 from public.products where id=product_key and store_id=shop and published and not archived) then return; end if;
 insert into commerce_private.catalog_events values(shop,current_date,session_key,coalesce(product_key,'00000000-0000-0000-0000-000000000000'::uuid)) on conflict do nothing;
end $$;
revoke all on function public.commerce_catalog_view(text,uuid,uuid) from public,anon,authenticated;
grant execute on function public.commerce_catalog_view(text,uuid,uuid) to anon,authenticated;

create table public.commerce_discounts(
 id uuid primary key default gen_random_uuid(),store_id uuid not null references public.stores on delete cascade,
 code text not null check(code ~ '^[A-Z0-9_-]{1,40}$'),kind text not null check(kind in ('percent','fixed')),amount integer not null check(amount>0 and amount<=99999999),
 expires_at timestamptz not null,active boolean not null default true,unique(store_id,code),check(kind<>'percent' or amount<=100)
);
alter table public.commerce_discounts enable row level security;
revoke all on public.commerce_discounts from public,anon,authenticated;
grant select,delete on public.commerce_discounts to authenticated;
grant insert(store_id,code,kind,amount,expires_at,active),update(code,kind,amount,expires_at,active) on public.commerce_discounts to authenticated;
create policy commerce_discount_owner on public.commerce_discounts for all to authenticated using(store_id in(select id from public.stores where owner_id=auth.uid() and archived_at is null)) with check(store_id in(select id from public.stores where owner_id=auth.uid() and archived_at is null));
alter table public.orders add column discount_minor bigint not null default 0 check(discount_minor>=0),add column discount_code text not null default '';
create function public.commerce_catalog_order_discount(store_slug text,buyer_name text,lines jsonb,request_id uuid,coupon text) returns uuid language plpgsql security definer set search_path='' as $$
declare order_key uuid; order_row public.orders%rowtype; d public.commerce_discounts%rowtype; reduction bigint;
begin
 perform pg_advisory_xact_lock(hashtextextended(request_id::text,0));
 if exists(select 1 from public.orders where id=request_id and discount_code is distinct from upper(btrim(coalesce(coupon,'')))) then raise exception 'Codice sconto diverso dall’ordine originale'; end if;
 order_key=public.commerce_catalog_order(store_slug,buyer_name,lines,request_id);
 select * into order_row from public.orders where id=order_key for update;
 coupon=upper(btrim(coalesce(coupon,'')));
 if order_row.discount_code<>'' then
  if order_row.discount_code=coupon then return order_key; end if;
  raise exception 'Codice sconto diverso dall’ordine originale';
 end if;
 if coupon='' then return order_key; end if;
 select * into d from public.commerce_discounts where store_id=order_row.store_id and code=coupon and active and expires_at>now();
 if not found then raise exception 'Codice sconto non valido o scaduto'; end if;
 reduction=least(order_row.total_minor,case when d.kind='percent' then round(order_row.total_minor::numeric*d.amount/100)::bigint else d.amount end);
 update public.orders set discount_minor=reduction,discount_code=coupon,total_minor=total_minor-reduction where id=order_key;
 return order_key;
end $$;
revoke all on function public.commerce_catalog_order_discount(text,text,jsonb,uuid,text) from public,anon,authenticated;
grant execute on function public.commerce_catalog_order_discount(text,text,jsonb,uuid,text) to authenticated;
create function public.commerce_store_stats(shop uuid, since_at timestamptz) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not exists(select 1 from public.stores where id=shop and owner_id=auth.uid() and archived_at is null) then raise exception 'Negozio non accessibile' using errcode='42501'; end if;
 return jsonb_build_object(
 'visitors',(select count(distinct session_key) from commerce_private.catalog_events where store_id=shop and day>=since_at::date and product_key='00000000-0000-0000-0000-000000000000'),
 'new_customers',(select count(*) from public.customers where store_id=shop and created_at>=since_at),
 'most_viewed',(select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) from (select p.name,count(*) as views from commerce_private.catalog_events e join public.products p on p.id=e.product_key where e.store_id=shop and e.day>=since_at::date group by p.id,p.name order by views desc limit 10)x),
 'orders',(select count(*) from public.orders where store_id=shop and created_at>=since_at),
 'revenue',(select coalesce(sum(total_minor),0) from public.orders where store_id=shop and created_at>=since_at and payment_state='paid' and status<>'cancelled'),
 'gross_profit',(select coalesce(sum((i.price_minor-i.cost_minor)::bigint*i.quantity),0) from public.order_items i join public.orders o on o.id=i.order_id where o.store_id=shop and o.created_at>=since_at and o.payment_state='paid' and o.status<>'cancelled' and i.cost_minor is not null)-(select coalesce(sum(discount_minor),0) from public.orders where store_id=shop and created_at>=since_at and payment_state='paid' and status<>'cancelled'),
 'unknown_cost_lines',(select count(*) from public.order_items i join public.orders o on o.id=i.order_id where o.store_id=shop and o.created_at>=since_at and o.payment_state='paid' and o.status<>'cancelled' and i.cost_minor is null),
 'best_sellers',(select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) from (select i.title,sum(i.quantity) as quantity from public.order_items i join public.orders o on o.id=i.order_id where o.store_id=shop and o.created_at>=since_at and o.status<>'cancelled' group by i.title order by quantity desc limit 10) x),
 'trend',(select coalesce(jsonb_agg(to_jsonb(x) order by x.day),'[]'::jsonb) from (select date_trunc('day',created_at) as day,count(*) as orders,coalesce(sum(total_minor) filter(where payment_state='paid' and status<>'cancelled'),0) as revenue from public.orders where store_id=shop and created_at>=since_at group by 1) x));
end $$;
revoke all on function public.commerce_store_stats(uuid,timestamptz) from public,anon,authenticated;
grant execute on function public.commerce_store_stats(uuid,timestamptz) to authenticated;



create function public.commerce_search_orders(shop uuid, status_term text, search_term text, page_start integer) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not exists(select 1 from public.stores where id=shop and owner_id=auth.uid() and archived_at is null) then raise exception 'Negozio non accessibile' using errcode='42501'; end if;
 return (select coalesce(jsonb_agg(to_jsonb(o)||jsonb_build_object('order_items',(select coalesce(jsonb_agg(to_jsonb(i)),'[]'::jsonb) from public.order_items i where i.order_id=o.id)) order by o.created_at desc,o.id),'[]'::jsonb)
 from (select o.* from public.orders o join public.customers c on c.id=o.customer_id where o.store_id=shop and (coalesce(status_term,'')='' or o.status=status_term)
 and (coalesce(search_term,'')='' or strpos(lower(concat_ws(' ',o.id::text,c.name,c.email,o.tracking)),lower(left(search_term,120)))>0 or exists(select 1 from public.order_items i where i.order_id=o.id and strpos(lower(i.title),lower(left(search_term,120)))>0))
 order by o.created_at desc,o.id limit 26 offset greatest(page_start,0)) o);
end $$;
revoke all on function public.commerce_search_orders(uuid,text,text,integer) from public,anon,authenticated;
grant execute on function public.commerce_search_orders(uuid,text,text,integer) to authenticated;
create or replace function public.commerce_admin_owners(search_term text, page_start integer)
returns table(owner_id uuid, email text, display_name text, registered_at timestamptz, last_access timestamptz, store_count bigint)
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform commerce_private.require_super_admin();
  return query
    select u.id, u.email::text,
      nullif(left(coalesce(u.raw_user_meta_data->>'merchant_label',u.raw_user_meta_data->>'full_name',u.raw_user_meta_data->>'name', concat_ws(' ',u.raw_user_meta_data->>'first_name',u.raw_user_meta_data->>'last_name')),120),''),
      u.created_at, u.last_sign_in_at, count(s.id)
    from auth.users u left join public.stores s on s.owner_id=u.id and s.archived_at is null
    where (nullif(u.raw_user_meta_data->>'merchant_label','') is not null or exists(select 1 from public.stores x where x.owner_id=u.id)) and (strpos(lower(coalesce(u.email,'')),lower(left(coalesce(search_term,''),120)))>0
       or strpos(lower(coalesce(u.raw_user_meta_data->>'merchant_label',u.raw_user_meta_data->>'full_name',u.raw_user_meta_data->>'name','')),lower(left(coalesce(search_term,''),120)))>0)
    group by u.id order by u.created_at desc,u.id limit 26 offset greatest(page_start,0);
end;
$$;
create or replace function public.commerce_admin_overview() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform commerce_private.require_super_admin();
  return jsonb_build_object(
    'owners',(select count(distinct owner_id) from public.stores where archived_at is null),
    'new_registrations',(select count(*) from auth.users u where nullif(u.raw_user_meta_data->>'merchant_label','') is not null and u.created_at>=now()-interval '30 days'),
    'recent_accesses',(select count(*) from auth.users u where (nullif(u.raw_user_meta_data->>'merchant_label','') is not null or exists(select 1 from public.stores s where s.owner_id=u.id)) and u.last_sign_in_at>=now()-interval '1 day'),
    'stores',(select count(*) from public.stores where archived_at is null),
    'published',(select count(*) from public.stores where archived_at is null and published and not suspended),
    'drafts',(select count(*) from public.stores where archived_at is null and not published and not suspended),
    'suspended',(select count(*) from public.stores where archived_at is null and suspended),
    'active_subscriptions',(select count(*) from public.subscriptions where status = 'active'),
    'test_active',(select count(distinct store_id) from public.commerce_test_subscriptions where status = 'active')
  );
end;
$$;

create or replace function public.commerce_catalog_order(store_slug text, buyer_name text, lines jsonb, request_id uuid)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  shop uuid;
  buyer uuid;
  verified_email text;
begin
  select lower(email) into verified_email from auth.users
    where id = auth.uid() and email_confirmed_at is not null;
  if verified_email is null then raise exception 'Conferma la tua email per ordinare' using errcode = '42501'; end if;
  select id into shop from public.stores where slug = store_slug and published and orders_enabled and archived_at is null for share;
  if not found then raise exception 'Catalogo non disponibile'; end if;
  insert into public.customers (store_id,name,email) values (shop,btrim(buyer_name),verified_email)
    on conflict (store_id,email) do nothing;
  select id into buyer from public.customers where store_id = shop and email = verified_email for update;
  if not exists (select 1 from public.orders where id = request_id and store_id = shop and customer_id = buyer
      and source = 'catalog' and request_lines = lines) and (
    select count(*) from public.orders where store_id = shop and customer_id = buyer and source = 'catalog'
      and created_at > now() - interval '24 hours'
  ) >= 5 then
    raise exception 'Hai raggiunto il limite di ordini giornalieri per questo negozio';
  end if;
  return commerce_private.create_order(shop,buyer,lines,request_id,true);
end $$;

create function commerce_private.protect_open_order_items() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_table_name='products' then
  if exists(select 1 from public.order_items i join public.orders o on o.id=i.order_id where o.status in ('new','confirmed') and (i.product_id=old.id or i.variant_id in(select id from public.variants where product_id=old.id))) then raise exception 'Il prodotto ha ordini aperti. Archivialo invece di eliminarlo.'; end if;
 else
  if exists(select 1 from public.order_items i join public.orders o on o.id=i.order_id where o.status in ('new','confirmed') and i.variant_id=old.id) then raise exception 'La variante ha ordini aperti.'; end if;
 end if;
 return old;
end $$;
revoke all on function commerce_private.protect_open_order_items() from public,anon,authenticated;
create trigger protect_product_open_orders before delete on public.products for each row execute function commerce_private.protect_open_order_items();
create trigger protect_variant_open_orders before delete on public.variants for each row execute function commerce_private.protect_open_order_items();
commit;
