-- ============================================================================
-- LoveLook / Aurelia AR — Dynamic Categories, Sub-groups & Stone Colors
-- Safe idempotent migration (CREATE TABLE IF NOT EXISTS + ADD COLUMN IF NOT EXISTS)
-- ============================================================================

-- 1. Dynamic Product Categories
create table if not exists public.catalog_categories (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name_ua text not null,
  name_ru text not null,
  ar_category text,
  visible boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists idx_catalog_categories_sort
  on public.catalog_categories (visible, sort_order, created_at);

alter table public.catalog_categories enable row level security;

drop policy if exists "catalog_categories_public_read" on public.catalog_categories;
create policy "catalog_categories_public_read"
  on public.catalog_categories
  for select
  to anon, authenticated
  using (true);

drop policy if exists "catalog_categories_admin_insert" on public.catalog_categories;
create policy "catalog_categories_admin_insert"
  on public.catalog_categories
  for insert
  to authenticated
  with check (public.is_admin());

drop policy if exists "catalog_categories_admin_update" on public.catalog_categories;
create policy "catalog_categories_admin_update"
  on public.catalog_categories
  for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "catalog_categories_admin_delete" on public.catalog_categories;
create policy "catalog_categories_admin_delete"
  on public.catalog_categories
  for delete
  to authenticated
  using (public.is_admin());

-- Seed default categories
insert into public.catalog_categories (slug, name_ua, name_ru, ar_category, visible, sort_order)
values
  ('earrings', 'Сережки', 'Серьги', 'EARRINGS', true, 10),
  ('ring', 'Каблучки', 'Кольца', 'RINGS', true, 20),
  ('bracelet', 'Браслети', 'Браслеты', 'BRACELETS', true, 30),
  ('chain', 'Ланцюжки', 'Цепочки', 'CHAINS', true, 40),
  ('pendant', 'Кулони', 'Кулоны', 'PENDANTS', true, 50),
  ('brooch', 'Брошки', 'Броши', 'PENDANTS', true, 60),
  ('cross', 'Хрестики', 'Крестики', 'PENDANTS', false, 70),
  ('set', 'Комплекти', 'Комплекты', 'EARRINGS', false, 80),
  ('cuff', 'Кафи', 'Каффы', 'EARRINGS', false, 90),
  ('anklet', 'Браслети на ногу', 'Браслеты на ногу', 'BRACELETS', false, 100)
on conflict (slug) do nothing;

-- 2. Sub-groups / Collections table (ensure exists + admin RLS)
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

alter table public.product_subgroups add column if not exists sort_order integer not null default 100;

create index if not exists idx_product_subgroups_category
  on public.product_subgroups (category, sort_order, created_at);

alter table public.product_subgroups enable row level security;

drop policy if exists "product_subgroups_public_read" on public.product_subgroups;
create policy "product_subgroups_public_read"
  on public.product_subgroups
  for select
  to anon, authenticated
  using (true);

drop policy if exists "product_subgroups_admin_insert" on public.product_subgroups;
create policy "product_subgroups_admin_insert"
  on public.product_subgroups
  for insert
  to authenticated
  with check (public.is_staff());

drop policy if exists "product_subgroups_admin_update" on public.product_subgroups;
create policy "product_subgroups_admin_update"
  on public.product_subgroups
  for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "product_subgroups_admin_delete" on public.product_subgroups;
create policy "product_subgroups_admin_delete"
  on public.product_subgroups
  for delete
  to authenticated
  using (public.is_admin());

-- 3. Dynamic Stone Colors
create table if not exists public.stone_colors (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name_ua text not null,
  name_ru text not null,
  hex_color text,
  is_no_stone boolean not null default false,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists idx_stone_colors_sort
  on public.stone_colors (sort_order, created_at);

alter table public.stone_colors enable row level security;

drop policy if exists "stone_colors_public_read" on public.stone_colors;
create policy "stone_colors_public_read"
  on public.stone_colors
  for select
  to anon, authenticated
  using (true);

drop policy if exists "stone_colors_admin_insert" on public.stone_colors;
create policy "stone_colors_admin_insert"
  on public.stone_colors
  for insert
  to authenticated
  with check (public.is_admin());

drop policy if exists "stone_colors_admin_update" on public.stone_colors;
create policy "stone_colors_admin_update"
  on public.stone_colors
  for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "stone_colors_admin_delete" on public.stone_colors;
create policy "stone_colors_admin_delete"
  on public.stone_colors
  for delete
  to authenticated
  using (public.is_admin());

-- Seed default stone colors (including default "No Stone")
insert into public.stone_colors (slug, name_ua, name_ru, hex_color, is_no_stone, sort_order)
values
  ('no-stone', 'Без каменя', 'Без камня', null, true, 0),
  ('white-clear', 'Білий / Прозорий', 'Белый / Прозрачный', '#F5F5F7', false, 10),
  ('green', 'Зелений', 'Зелёный', '#1F9D63', false, 20),
  ('red', 'Червоний', 'Красный', '#D63B47', false, 30),
  ('blue', 'Синій', 'Синий', '#2962D9', false, 40),
  ('light-blue', 'Блакитний', 'Голубой', '#4FB6E8', false, 50),
  ('pink', 'Рожевий', 'Розовый', '#EA7AA9', false, 60),
  ('black', 'Чорний', 'Чёрный', '#1C1C21', false, 70),
  ('yellow', 'Жовтий', 'Жёлтый', '#E8B838', false, 80),
  ('purple', 'Фіолетовий', 'Фиолетовый', '#8A56D6', false, 90),
  ('champagne', 'Шампань', 'Шампань', '#DFC39D', false, 100),
  ('pearl', 'Перлина', 'Жемчуг', '#F4EFE6', false, 110),
  ('multicolor', 'Мультиколір', 'Мультиколор', '#E07AD0', false, 120)
on conflict (slug) do nothing;

-- 4. Store multi-select stone colors array directly on products
alter table public.products
  add column if not exists stone_colors text[] default '{}'::text[];
