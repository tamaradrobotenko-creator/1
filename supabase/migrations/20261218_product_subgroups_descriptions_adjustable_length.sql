-- =============================================================================
-- LoveLook PWA: Product Subgroups, Bilingual Descriptions & Adjustable Lengths
-- =============================================================================
-- Безопасная идемпотентная миграция (IF NOT EXISTS — без потери данных).
-- Выполните целиком в Supabase Dashboard -> SQL Editor.
-- =============================================================================

-- 1. Справочник подгрупп (иерархия «Категория -> Подгруппа»)
create table if not exists public.product_subgroups (
  id uuid primary key default gen_random_uuid(),
  category text not null,
  slug text not null,
  name_ua text not null,
  name_ru text not null,
  sort_order integer not null default 100,
  created_at timestamptz not null default now(),
  unique (category, slug)
);

create index if not exists idx_product_subgroups_category
  on public.product_subgroups (category, sort_order);

alter table public.product_subgroups enable row level security;

grant select on table public.product_subgroups to anon, authenticated;
grant insert, update, delete on table public.product_subgroups to authenticated;
grant all on table public.product_subgroups to service_role;

drop policy if exists "subgroups_public_select" on public.product_subgroups;
create policy "subgroups_public_select"
  on public.product_subgroups for select
  to anon, authenticated
  using (true);

drop policy if exists "subgroups_staff_insert" on public.product_subgroups;
create policy "subgroups_staff_insert"
  on public.product_subgroups for insert
  to authenticated
  with check (public.is_staff());

drop policy if exists "subgroups_staff_update" on public.product_subgroups;
create policy "subgroups_staff_update"
  on public.product_subgroups for update
  to authenticated
  using (public.is_staff())
  with check (public.is_staff());

drop policy if exists "subgroups_admin_delete" on public.product_subgroups;
create policy "subgroups_admin_delete"
  on public.product_subgroups for delete
  to authenticated
  using (public.is_admin());

-- Начальное наполнение базовых подгрупп (безопасно при повторном запуске)
insert into public.product_subgroups (category, slug, name_ua, name_ru, sort_order)
values
  ('earrings', 'classic-english', 'Класичні (англійський замок)', 'Классические (английский замок)', 10),
  ('earrings', 'pendant-drop', 'Сережки-підвіски', 'Серьги-подвески', 20),
  ('earrings', 'congo-hoops', 'Конго (кільця)', 'Конго (кольца)', 30),
  ('earrings', 'studs-pusets', 'Пусети (гвоздики)', 'Пусеты (гвоздики)', 40),
  ('earrings', 'track-fianit', 'Доріжки з фіанітами', 'Дорожки с фианитами', 50),
  ('earrings', 'pearl', 'З перлами', 'С жемчугом', 60),
  ('chain', 'anchor', 'Якірне плетіння', 'Якорное плетение', 10),
  ('chain', 'snake', 'Снейк (змійка)', 'Снейк (змейка)', 20),
  ('chain', 'curb', 'Панцирне плетіння', 'Панцирное плетение', 30),
  ('chain', 'bismarck', 'Бісмарк', 'Бисмарк', 40),
  ('chain', 'singapore', 'Сінгапур', 'Сингапур', 50),
  ('chain', 'choker-collier', 'Кольє / чокер', 'Колье / чокер', 60),
  ('bracelet', 'chain-bracelet', 'Ланцюговий', 'Цепочный', 10),
  ('bracelet', 'tennis-track', 'Тенісний (доріжка)', 'Теннисный (дорожка)', 20),
  ('bracelet', 'bangle-rigid', 'Жорсткий (бенгл)', 'Жёсткий (бэнгл)', 30),
  ('bracelet', 'with-charms', 'З підвісками', 'С подвесками', 40),
  ('ring', 'solitaire', 'Солітер (з одним каменем)', 'Солитер (с одним камнем)', 10),
  ('ring', 'track-band', 'Доріжка з фіанітами', 'Дорожка с фианитами', 20),
  ('ring', 'wedding-band', 'Обручка / гладка', 'Обручальное / гладкое', 30),
  ('ring', 'open-adjustable', 'Роз’ємна (регульована)', 'Разъёмное (регулируемое)', 40),
  ('pendant', 'heart', 'Серце', 'Сердце', 10),
  ('pendant', 'fianit-solitaire', 'З фіанітом', 'С фианитом', 20),
  ('pendant', 'pearl', 'З перлиною', 'С жемчужиной', 30),
  ('pendant', 'minimalism', 'Мінімалізм', 'Минимализм', 40)
on conflict (category, slug) do nothing;

-- 2. Новые необязательные колонки в public.products
alter table public.products add column if not exists subgroup_slug text;
alter table public.products add column if not exists subgroup_name_ua text;
alter table public.products add column if not exists subgroup_name_ru text;
alter table public.products add column if not exists description_ua text;
alter table public.products add column if not exists description_ru text;
alter table public.products add column if not exists clasp_type text;
alter table public.products add column if not exists length_mode text default 'fixed';
alter table public.products add column if not exists base_length_cm numeric;
alter table public.products add column if not exists extender_cm numeric;
alter table public.products add column if not exists gallery_images jsonb default '[]'::jsonb;
update public.products
  set gallery_images = (
    select coalesce(jsonb_agg(elem), '[]'::jsonb)
    from (
      select elem
      from jsonb_array_elements(gallery_images) with ordinality as t(elem, ord)
      where ord <= 5
    ) sub
  )
  where gallery_images is not null
    and jsonb_typeof(gallery_images) = 'array'
    and jsonb_array_length(gallery_images) > 5;
alter table public.products drop constraint if exists products_gallery_images_max_5;
alter table public.products add constraint products_gallery_images_max_5
  check (
    gallery_images is null
    or (jsonb_typeof(gallery_images) = 'array' and jsonb_array_length(gallery_images) <= 5)
  );
alter table public.products add column if not exists coating_ua text;
alter table public.products add column if not exists material_ua text;
alter table public.products add column if not exists insert_stone_ua text;

-- Индексы для быстрого поиска по подгруппе и автоподбора следующего короткого SKU
create index if not exists idx_products_category_subgroup
  on public.products (category, subgroup_slug);

create index if not exists idx_products_our_sku_upper
  on public.products (upper(our_sku));

-- 3. Поддержка регулируемой длины / удлинителя в public.product_variants
alter table public.product_variants add column if not exists length_mode text default 'fixed';
alter table public.product_variants add column if not exists base_length_cm numeric;
alter table public.product_variants add column if not exists extender_cm numeric;

-- 4. Обновляем публичное представление витрины public.public_catalog (security_invoker = true)
drop view if exists public.public_catalog;
create view public.public_catalog
  with (security_invoker = true) as
select
  p.id as product_id,
  p.our_sku,
  p.category,
  p.subgroup_slug,
  p.subgroup_name_ua,
  p.subgroup_name_ru,
  p.name_ru,
  p.name_ua,
  p.material,
  p.material_ua,
  p.coating,
  p.coating_ua,
  p.insert_stone,
  p.insert_stone_ua,
  p.description_ru,
  p.description_ua,
  p.clasp_type,
  p.width_mm,
  p.height_mm,
  p.weight_g,
  p.catalog_image_url,
  p.gallery_images,
  p.tryon_sprite_url,
  p.anchor_x,
  p.anchor_y,
  p.default_scale,
  p.base_angle_deg,
  p.fit_offset_x,
  p.fit_offset_y,
  v.id as variant_id,
  v.variant_size,
  v.variant_sku,
  v.retail_price,
  greatest(coalesce(v.stock_qty, 0) - coalesce(v.reserved_qty, 0), 0) as available_qty,
  coalesce(v.length_mode, p.length_mode, 'fixed') as length_mode,
  coalesce(v.base_length_cm, p.base_length_cm) as base_length_cm,
  coalesce(v.extender_cm, p.extender_cm) as extender_cm
from public.products p
join public.product_variants v on v.product_id = p.id;

revoke all on public.public_catalog from public, anon, authenticated;
grant select on public.public_catalog to anon, authenticated;
