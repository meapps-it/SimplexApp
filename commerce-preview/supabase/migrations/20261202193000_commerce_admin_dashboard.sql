-- Commerce dashboard: store owners only, not retail buyers.
create or replace function public.commerce_admin_overview() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform commerce_private.require_super_admin();
  return jsonb_build_object(
    'owners',(select count(distinct owner_id) from public.stores),
    'stores',(select count(*) from public.stores),
    'published',(select count(*) from public.stores where published and not suspended),
    'drafts',(select count(*) from public.stores where not published and not suspended),
    'suspended',(select count(*) from public.stores where suspended),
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
    where strpos(lower(coalesce(u.email,'')),lower(left(coalesce(search_term,''),120)))>0
       or strpos(lower(coalesce(u.raw_user_meta_data->>'full_name',u.raw_user_meta_data->>'name','')),lower(left(coalesce(search_term,''),120)))>0
    group by u.id order by u.created_at desc,u.id limit 26 offset greatest(page_start,0);
end;
$$;
revoke all on function public.commerce_admin_overview(), public.commerce_admin_owners(text,integer) from public, anon, authenticated;
grant execute on function public.commerce_admin_overview(), public.commerce_admin_owners(text,integer) to authenticated;
