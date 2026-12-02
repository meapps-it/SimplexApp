begin;
create table public.commerce_test_subscriptions (
  stripe_id text primary key,
  store_id uuid not null references public.stores(id) on delete cascade,
  status text not null check (status in (
    'incomplete', 'incomplete_expired', 'trialing', 'active', 'past_due', 'canceled', 'unpaid', 'paused'
  )),
  event_created bigint not null
);
create index commerce_test_subscriptions_store on public.commerce_test_subscriptions(store_id);
alter table public.commerce_test_subscriptions enable row level security;
revoke all on public.commerce_test_subscriptions from public, anon, authenticated;
grant select on public.commerce_test_subscriptions to authenticated;
create policy merchant_test_subscriptions on public.commerce_test_subscriptions for select to authenticated
using (store_id in (select id from public.stores where owner_id = (select auth.uid())));

create function public.commerce_test_subscription_sync(
  subscription_id text, shop uuid, new_status text, event_time bigint
) returns void
language sql security invoker set search_path = ''
as $$
  insert into public.commerce_test_subscriptions as current (stripe_id, store_id, status, event_created)
  select subscription_id, id, new_status, event_time from public.stores where id = shop
  on conflict (stripe_id) do update
  set status = excluded.status, event_created = greatest(current.event_created, excluded.event_created)
  where current.store_id = excluded.store_id
    and (current.status not in ('canceled', 'incomplete_expired') or current.status = excluded.status)
    and (current.event_created <= excluded.event_created or excluded.status in ('canceled', 'incomplete_expired'));
$$;
revoke all on function public.commerce_test_subscription_sync(text, uuid, text, bigint) from public, anon, authenticated;
grant execute on function public.commerce_test_subscription_sync(text, uuid, text, bigint) to service_role;
grant select, insert, update on public.commerce_test_subscriptions to service_role;
commit;
