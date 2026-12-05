begin;
alter table public.stores add column archived_at timestamptz, add column unlimited_owner boolean not null default false;
alter table public.stores add constraint commerce_archive_unpublished check (archived_at is null or (not published and suspended));
create function commerce_private.is_platform_admin(user_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
 select exists(select 1 from commerce_private.super_admins a join auth.users u on u.id=a.user_id
 where a.user_id=$1 and lower(u.email)='maurizio.enardu@gmail.com' and u.email_confirmed_at is not null)
$$;
revoke all on function commerce_private.is_platform_admin(uuid) from public,anon,authenticated;
create or replace function commerce_private.require_super_admin() returns void
language plpgsql stable security invoker set search_path = '' as $$
begin
 if not commerce_private.is_platform_admin(auth.uid()) then raise exception 'Accesso Super Admin richiesto' using errcode='42501'; end if;
end $$;
update public.stores set unlimited_owner=commerce_private.is_platform_admin(owner_id);
create unique index commerce_one_active_store on public.stores(owner_id) where archived_at is null and not unlimited_owner;
create function commerce_private.enforce_store_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
 perform 1 from auth.users where id=new.owner_id for update;
 new.unlimited_owner=commerce_private.is_platform_admin(new.owner_id);
 if not new.unlimited_owner and exists(select 1 from public.stores where owner_id=new.owner_id and archived_at is null) then
  raise exception 'Puoi creare un solo negozio. Elimina quello attuale prima di crearne un altro.' using errcode='P0001';
 end if;
 return new;
end $$;
revoke all on function commerce_private.enforce_store_limit() from public,anon,authenticated;
create trigger commerce_enforce_store_limit before insert on public.stores for each row execute function commerce_private.enforce_store_limit();
revoke delete on public.stores from authenticated;
drop policy merchant_store on public.stores;
create policy merchant_store on public.stores for all to authenticated
 using (owner_id=(select auth.uid()) and archived_at is null)
 with check (owner_id=(select auth.uid()) and archived_at is null);
create function public.commerce_can_create_store() returns boolean language sql stable security definer set search_path = '' as $$
 select auth.uid() is not null and (commerce_private.is_platform_admin(auth.uid()) or not exists(select 1 from public.stores where owner_id=auth.uid() and archived_at is null))
$$;
revoke all on function public.commerce_can_create_store() from public,anon,authenticated;
grant execute on function public.commerce_can_create_store() to authenticated;
create function public.commerce_delete_store(shop uuid, confirmation text) returns void
language plpgsql security definer set search_path = '' as $$
declare target public.stores%rowtype;
begin
 select * into target from public.stores where id=shop and archived_at is null for update;
 if not found or auth.uid() is null or (target.owner_id <> auth.uid() and not commerce_private.is_platform_admin(auth.uid())) then
  raise exception 'Negozio non accessibile' using errcode='42501';
 end if;
 if confirmation is distinct from target.name then raise exception 'Il nome del negozio non corrisponde.'; end if;
 if exists(select 1 from public.subscriptions where store_id=shop and status not in ('canceled','unconfigured','incomplete_expired'))
 or exists(select 1 from public.commerce_test_subscriptions where store_id=shop and status not in ('canceled','incomplete_expired')) then
  raise exception 'Annulla gli abbonamenti attivi o in sospeso prima di eliminare il negozio.';
 end if;
 if exists(select 1 from public.orders where store_id=shop and status in ('new','confirmed')) then
  raise exception 'Completa o annulla gli ordini ancora aperti prima di eliminare il negozio.';
 end if;
 update public.stores set archived_at=now(),published=false,suspended=true where id=shop;
end $$;
revoke all on function public.commerce_delete_store(uuid,text) from public,anon,authenticated;
grant execute on function public.commerce_delete_store(uuid,text) to authenticated;
create function public.commerce_archived_stores() returns table(id uuid,name text,archived_at timestamptz)
language sql stable security definer set search_path = '' as $$
 select s.id,s.name,s.archived_at from public.stores s where s.owner_id=auth.uid() and s.archived_at is not null order by s.archived_at desc
$$;
revoke all on function public.commerce_archived_stores() from public,anon,authenticated;
grant execute on function public.commerce_archived_stores() to authenticated;
create function public.commerce_archive_export(shop uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
 if not exists(select 1 from public.stores where id=shop and owner_id=auth.uid() and archived_at is not null) then raise exception 'Archivio non accessibile' using errcode='42501'; end if;
 return jsonb_build_object('store',(select jsonb_build_object('name',name,'slug',slug,'archived_at',archived_at) from public.stores where id=shop),
 'customers',(select coalesce(jsonb_agg(to_jsonb(c)),'[]'::jsonb) from public.customers c where store_id=shop),
 'orders',(select coalesce(jsonb_agg(to_jsonb(o)),'[]'::jsonb) from public.orders o where store_id=shop),
 'order_items',(select coalesce(jsonb_agg(to_jsonb(i)),'[]'::jsonb) from public.order_items i where store_id=shop),
 'subscriptions',(select coalesce(jsonb_agg(to_jsonb(b)),'[]'::jsonb) from public.subscriptions b where store_id=shop));
end $$;
revoke all on function public.commerce_archive_export(uuid) from public,anon,authenticated;
grant execute on function public.commerce_archive_export(uuid) to authenticated;
create or replace function public.commerce_create_order(shop uuid, buyer uuid, lines jsonb, request_id uuid)
returns uuid language plpgsql security definer set search_path = ''
as $$
begin
  perform 1 from public.stores where id=shop and owner_id=auth.uid() and archived_at is null for share;
  if auth.uid() is null or not found then
    raise exception 'Negozio non accessibile' using errcode = '42501';
  end if;
  return commerce_private.create_order(shop,buyer,lines,request_id,false);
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
  end if;
  update public.orders set status = next_status where id = order_id and store_id = shop;
end $$;
create or replace function public.commerce_admin_stores(search_term text, page_start integer)
returns table (id uuid, name text, slug text, published boolean, suspended boolean, billing_status text)
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform commerce_private.require_super_admin();
  return query
    select s.id, s.name, s.slug, s.published, s.suspended, coalesce(b.status, 'unconfigured')
    from public.stores s
    left join public.subscriptions b on b.store_id = s.id
    where s.archived_at is null and (strpos(lower(s.name), lower(left(coalesce(search_term, ''), 80))) > 0
       or strpos(s.slug, lower(left(coalesce(search_term, ''), 80))) > 0)
    order by s.name, s.id
    limit 26 offset greatest(page_start, 0);
end;
$$;
create or replace function public.commerce_admin_suspend(shop uuid, suspend_store boolean) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform commerce_private.require_super_admin();
  update public.stores
  set suspended = suspend_store,
      published = case when suspend_store then false else published end
  where id = shop and archived_at is null;
  if not found then
    raise exception 'Negozio non trovato' using errcode = 'P0002';
  end if;
end;
$$;
-- Commerce dashboard: store owners only, not retail buyers.
create or replace function public.commerce_admin_overview() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform commerce_private.require_super_admin();
  return jsonb_build_object(
    'owners',(select count(distinct owner_id) from public.stores where archived_at is null),
    'stores',(select count(*) from public.stores where archived_at is null),
    'published',(select count(*) from public.stores where archived_at is null and published and not suspended),
    'drafts',(select count(*) from public.stores where archived_at is null and not published and not suspended),
    'suspended',(select count(*) from public.stores where archived_at is null and suspended),
    'active_subscriptions',(select count(*) from public.subscriptions where status = 'active'),
    'test_active',(select count(distinct store_id) from public.commerce_test_subscriptions where status = 'active')
  );
end;
$$;
create or replace function public.commerce_admin_owners(search_term text, page_start integer)
returns table(owner_id uuid, email text, display_name text, registered_at timestamptz, last_access timestamptz, store_count bigint)
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform commerce_private.require_super_admin();
  return query
    select u.id, u.email::text,
      nullif(left(coalesce(u.raw_user_meta_data->>'full_name',u.raw_user_meta_data->>'name', concat_ws(' ',u.raw_user_meta_data->>'first_name',u.raw_user_meta_data->>'last_name')),120),''),
      u.created_at, u.last_sign_in_at, count(s.id)
    from auth.users u join public.stores s on s.owner_id=u.id
    where s.archived_at is null and (strpos(lower(coalesce(u.email,'')),lower(left(coalesce(search_term,''),120)))>0
       or strpos(lower(coalesce(u.raw_user_meta_data->>'full_name',u.raw_user_meta_data->>'name','')),lower(left(coalesce(search_term,''),120)))>0)
    group by u.id order by u.created_at desc,u.id limit 26 offset greatest(page_start,0);
end;
$$;
revoke all on function public.commerce_admin_overview(), public.commerce_admin_owners(text,integer) from public, anon, authenticated;
grant execute on function public.commerce_admin_overview(), public.commerce_admin_owners(text,integer) to authenticated;

commit;
