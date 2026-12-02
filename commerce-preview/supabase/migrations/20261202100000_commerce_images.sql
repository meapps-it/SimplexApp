begin;
alter table public.stores add column cover_path text
  check (cover_path is null or split_part(cover_path, '/', 1) = owner_id::text);
alter table public.products add column image_path text;
grant insert (cover_path), update (cover_path) on public.stores to authenticated;
grant insert (image_path), update (image_path) on public.products to authenticated;
create policy commerce_product_image_owner on public.products as restrictive for all to authenticated
  with check (image_path is null or split_part(image_path, '/', 1) = (select auth.uid())::text);

create index commerce_store_cover_path on public.stores(cover_path) where published and cover_path is not null;
create index commerce_product_image_path on public.products(image_path) where published and image_path is not null;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('commerce-images', 'commerce-images', false, 8388608, array['image/jpeg','image/png','image/webp','image/avif']);

create function commerce_private.image_is_published(object_name text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.stores s where s.published and s.cover_path = object_name)
    or exists (select 1 from public.products p join public.stores s on s.id = p.store_id
      where s.published and p.published and p.image_path = object_name)
$$;
revoke all on function commerce_private.image_is_published(text) from public;
grant execute on function commerce_private.image_is_published(text) to anon, authenticated;

create policy commerce_image_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'commerce-images' and split_part(name, '/', 1) = (select auth.uid())::text);
create policy commerce_image_owner_read on storage.objects for select to authenticated
  using (bucket_id = 'commerce-images' and split_part(name, '/', 1) = (select auth.uid())::text);
create policy commerce_image_published_read on storage.objects for select to anon, authenticated
  using (bucket_id = 'commerce-images' and commerce_private.image_is_published(name));

create or replace function public.commerce_catalog(store_slug text) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('name',s.name,'description',s.description,'accent',s.accent,'cover_path',s.cover_path,'products',
    coalesce((select jsonb_agg(jsonb_build_object(
      'id',p.id,'name',p.name,'category',p.category,'description',p.description,
      'image_url',p.image_url,'image_path',p.image_path,'price_minor',p.price_minor,'variants',
      coalesce((select jsonb_agg(jsonb_build_object('id',v.id,'name',v.name,
        'price_minor',coalesce(v.price_minor,p.price_minor),'available',v.stock > 0) order by v.name)
        from public.variants v where v.product_id = p.id),'[]'::jsonb)
    ) order by p.name) from public.products p where p.store_id = s.id and p.published),'[]'::jsonb))
  from public.stores s where s.slug = store_slug and s.published
$$;
commit;
