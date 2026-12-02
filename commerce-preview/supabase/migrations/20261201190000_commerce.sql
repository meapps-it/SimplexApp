begin;
create table public.stores (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users on delete cascade,
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{2,49}$'),
  name text not null check (length(btrim(name)) between 1 and 80),
  description text not null default '' check (length(description) <= 500),
  accent text not null default '#176be5' check (accent ~ '^#[a-fA-F0-9]{6}$'),
  published boolean not null default false
);
create index stores_owner on public.stores(owner_id);
create table public.products (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 120),
  description text not null default '' check (length(description) <= 1000),
  category text not null default '' check (length(category) <= 80),
  image_url text not null default '' check (image_url = '' or (length(image_url) <= 2048 and image_url ~ '^https://[^[:space:]]+$')),
  price_minor integer not null check (price_minor between 0 and 99999999),
  published boolean not null default false,
  unique (store_id, id)
);
create table public.variants (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null,
  product_id uuid not null,
  name text not null check (length(btrim(name)) between 1 and 100),
  sku text not null default '' check (length(sku) <= 80),
  price_minor integer check (price_minor between 0 and 99999999),
  stock integer not null default 0 check (stock between 0 and 1000000),
  foreign key (store_id, product_id) references public.products(store_id, id) on delete cascade,
  unique (store_id, product_id, name)
);
create table public.customers (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 120),
  email text not null check (length(email) <= 254 and email ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'),
  unique (store_id, email),
  unique (store_id, id)
);
create table public.orders (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores on delete cascade,
  customer_id uuid not null,
  status text not null default 'new' check (status in ('new','confirmed','completed','cancelled')),
  source text not null default 'merchant' check (source in ('merchant','catalog')),
  request_lines jsonb not null,
  total_minor bigint not null check (total_minor >= 0),
  created_at timestamptz not null default now(),
  unique (store_id, id),
  foreign key (store_id, customer_id) references public.customers(store_id, id)
);
create index orders_buyer_date on public.orders(store_id, customer_id, created_at desc);
create index orders_store_date on public.orders(store_id, created_at desc);
create table public.order_items (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null,
  order_id uuid not null,
  title text not null,
  variant_id uuid,
  variant text not null default '',
  quantity integer not null check (quantity between 1 and 99),
  price_minor integer not null check (price_minor >= 0),
  foreign key (store_id, order_id) references public.orders(store_id, id) on delete cascade
);
create index items_order on public.order_items(store_id, order_id);
create table public.subscriptions (
  store_id uuid primary key references public.stores on delete cascade,
  stripe_customer_id text unique,
  stripe_subscription_id text unique,
  status text not null default 'unconfigured',
  updated_at timestamptz not null default now()
);

alter table public.stores enable row level security;
create policy merchant_store on public.stores for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
revoke all on public.stores from public, anon, authenticated;
grant select, delete on public.stores to authenticated;
grant insert (slug,name,description,accent,published), update (slug,name,description,accent,published)
  on public.stores to authenticated;

do $$
declare table_name text;
begin
  foreach table_name in array array['products','variants','customers','orders','order_items','subscriptions'] loop
    execute format('alter table public.%I enable row level security', table_name);
    execute format('revoke all on public.%I from public, anon, authenticated', table_name);
    execute format('create policy merchant_read on public.%I for select to authenticated using (store_id in (select id from public.stores where owner_id = (select auth.uid())))', table_name);
    execute format('grant select on public.%I to authenticated', table_name);
  end loop;
  foreach table_name in array array['products','variants','customers'] loop
    execute format('create policy merchant_write on public.%I for all to authenticated using (store_id in (select id from public.stores where owner_id = (select auth.uid()))) with check (store_id in (select id from public.stores where owner_id = (select auth.uid())))', table_name);
  end loop;
end $$;
grant insert (store_id,name,description,category,image_url,price_minor,published),
  update (name,description,category,image_url,price_minor,published), delete on public.products to authenticated;
grant insert (store_id,product_id,name,sku,price_minor,stock),
  update (name,sku,price_minor,stock), delete on public.variants to authenticated;
grant insert (store_id,name,email), update (name,email), delete on public.customers to authenticated;

-- Public projection excludes owner identifiers, private inventory and all customer information.
create function public.commerce_catalog(store_slug text) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('name',s.name,'description',s.description,'accent',s.accent,'products',
    coalesce((select jsonb_agg(jsonb_build_object(
      'id',p.id,'name',p.name,'category',p.category,'description',p.description,
      'image_url',p.image_url,'price_minor',p.price_minor,'variants',
      coalesce((select jsonb_agg(jsonb_build_object('id',v.id,'name',v.name,
        'price_minor',coalesce(v.price_minor,p.price_minor),'available',v.stock > 0) order by v.name)
        from public.variants v where v.product_id = p.id),'[]'::jsonb)
    ) order by p.name) from public.products p where p.store_id = s.id and p.published),'[]'::jsonb))
  from public.stores s where s.slug = store_slug and s.published
$$;
revoke all on function public.commerce_catalog(text) from public, anon, authenticated;
grant execute on function public.commerce_catalog(text) to anon, authenticated;

-- Merchant enters an order. Server determines prices and commits items and stock together.
create schema commerce_private;
revoke all on schema commerce_private from public, anon, authenticated;
create function commerce_private.create_order(shop uuid, buyer uuid, lines jsonb, request_id uuid, from_catalog boolean)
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
    select * into product from public.products where id = line.product_id and store_id = shop and (not from_catalog or published) for share;
    if not found then raise exception 'Prodotto non disponibile'; end if;
    unit_price := product.price_minor;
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
    end if;
    insert into public.order_items (store_id,order_id,title,variant_id,variant,quantity,price_minor)
      values(shop,request_id,product.name,line.variant_id,option_name,line.quantity,unit_price);
    total := total + unit_price::bigint * line.quantity;
  end loop;
  update public.orders set total_minor = total where id = request_id;
  return request_id;
end $$;
revoke all on function commerce_private.create_order(uuid,uuid,jsonb,uuid,boolean) from public, anon, authenticated;

create function public.commerce_create_order(shop uuid, buyer uuid, lines jsonb, request_id uuid)
returns uuid language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null or not exists (select 1 from public.stores where id = shop and owner_id = auth.uid()) then
    raise exception 'Negozio non accessibile' using errcode = '42501';
  end if;
  return commerce_private.create_order(shop,buyer,lines,request_id,false);
end $$;
revoke all on function public.commerce_create_order(uuid,uuid,jsonb,uuid) from public, anon, authenticated;
grant execute on function public.commerce_create_order(uuid,uuid,jsonb,uuid) to authenticated;

-- Verified buyers can submit catalog orders. Contact email comes from Auth, never from the browser payload.
create function public.commerce_catalog_order(store_slug text, buyer_name text, lines jsonb, request_id uuid)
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
  select id into shop from public.stores where slug = store_slug and published for share;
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
revoke all on function public.commerce_catalog_order(text,text,jsonb,uuid) from public, anon, authenticated;
grant execute on function public.commerce_catalog_order(text,text,jsonb,uuid) to authenticated;

-- Restrict transitions and release reserved stock once, even on a retried cancellation.
create function public.commerce_order_status(shop uuid, order_id uuid, previous text, next_status text)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  current_status text;
  reserved record;
begin
  if auth.uid() is null or not exists (select 1 from public.stores where id = shop and owner_id = auth.uid()) then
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
  end if;
  update public.orders set status = next_status where id = order_id and store_id = shop;
end $$;
revoke all on function public.commerce_order_status(uuid,uuid,text,text) from public, anon, authenticated;
grant execute on function public.commerce_order_status(uuid,uuid,text,text) to authenticated;
commit;
