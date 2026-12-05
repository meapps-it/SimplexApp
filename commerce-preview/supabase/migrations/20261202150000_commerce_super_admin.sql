begin;

create schema if not exists commerce_private;
create table commerce_private.super_admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);
alter table commerce_private.super_admins enable row level security;
revoke all on schema commerce_private from public, anon, authenticated;

alter table public.stores add column suspended boolean not null default false;
alter table public.stores add constraint suspended_store_is_unpublished
  check (not suspended or not published);

create function commerce_private.require_super_admin() returns void
language plpgsql stable security invoker set search_path = ''
as $$
begin
  if not exists (
    select 1 from commerce_private.super_admins where user_id = auth.uid()
  ) then
    raise exception 'Accesso Super Admin richiesto' using errcode = '42501';
  end if;
end;
$$;

create function public.commerce_admin_stores(search_term text, page_start integer)
returns table (id uuid, name text, slug text, published boolean, suspended boolean, billing_status text)
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform commerce_private.require_super_admin();
  return query
    select s.id, s.name, s.slug, s.published, s.suspended, coalesce(b.status, 'unconfigured')
    from public.stores s
    left join public.subscriptions b on b.store_id = s.id
    where strpos(lower(s.name), lower(left(coalesce(search_term, ''), 80))) > 0
       or strpos(s.slug, lower(left(coalesce(search_term, ''), 80))) > 0
    order by s.name, s.id
    limit 26 offset greatest(page_start, 0);
end;
$$;

create function public.commerce_admin_suspend(shop uuid, suspend_store boolean) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform commerce_private.require_super_admin();
  update public.stores
  set suspended = suspend_store,
      published = case when suspend_store then false else published end
  where id = shop;
  if not found then
    raise exception 'Negozio non trovato' using errcode = 'P0002';
  end if;
end;
$$;

revoke all on function public.commerce_admin_stores(text, integer),
  public.commerce_admin_suspend(uuid, boolean) from public, anon, authenticated;
grant execute on function public.commerce_admin_stores(text, integer),
  public.commerce_admin_suspend(uuid, boolean) to authenticated;

commit;
