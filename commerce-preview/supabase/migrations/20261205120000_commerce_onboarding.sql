begin;
alter table public.stores add column shop_type text not null default 'Altro' check (length(shop_type) between 1 and 80),
 add column categories text[] not null default '{}' check (cardinality(categories) <= 20),
 add column secondary_color text not null default '#24344b' check (secondary_color ~ '^#[a-fA-F0-9]{6}$'),
 add column logo_path text check (logo_path is null or split_part(logo_path,'/',1) = owner_id::text);
grant insert (shop_type,categories,secondary_color,logo_path), update (shop_type,categories,secondary_color,logo_path) on public.stores to authenticated;
alter table public.products add column gallery_paths text[] not null default '{}' check (cardinality(gallery_paths) <= 8);
grant insert (gallery_paths), update (gallery_paths) on public.products to authenticated;
create function commerce_private.owns_gallery(paths text[], owner uuid) returns boolean
language sql immutable set search_path = '' as $$
 select not exists (select 1 from unnest(paths) as path where path is null or split_part(path,'/',1) <> owner::text)
$$;
create policy commerce_gallery_owner on public.products as restrictive for all to authenticated
 with check (commerce_private.owns_gallery(gallery_paths,(select auth.uid())));
create or replace function commerce_private.image_is_published(object_name text) returns boolean
language sql stable security definer set search_path = '' as $$
 select exists (select 1 from public.stores s where s.published and object_name in (s.cover_path,s.logo_path))
 or exists (select 1 from public.products p join public.stores s on s.id=p.store_id
 where s.published and p.published and (p.image_path=object_name or object_name=any(p.gallery_paths)))
$$;
create or replace function public.commerce_catalog(store_slug text) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('name',s.name,'description',s.description,'accent',s.accent,'cover_path',s.cover_path,'logo_path',s.logo_path,'secondary_color',s.secondary_color,'categories',s.categories,'products',
    coalesce((select jsonb_agg(jsonb_build_object(
      'id',p.id,'name',p.name,'category',p.category,'description',p.description,
      'image_url',p.image_url,'image_path',p.image_path,'gallery_paths',p.gallery_paths,'price_minor',p.price_minor,'variants',
      coalesce((select jsonb_agg(jsonb_build_object('id',v.id,'name',v.name,
        'price_minor',coalesce(v.price_minor,p.price_minor),'available',v.stock > 0) order by v.name)
        from public.variants v where v.product_id = p.id),'[]'::jsonb)
    ) order by p.name) from public.products p where p.store_id = s.id and p.published),'[]'::jsonb))
  from public.stores s where s.slug = store_slug and s.published
$$;
commit;
