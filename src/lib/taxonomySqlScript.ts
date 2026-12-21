export const TAXONOMY_SQL_SCRIPT = `-- LoveLook: динамические категории, подгруппы и цвета камней + RLS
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

alter table public.catalog_categories enable row level security;
drop policy if exists "catalog_categories_public_read" on public.catalog_categories;
create policy "catalog_categories_public_read" on public.catalog_categories for select to anon, authenticated using (true);
drop policy if exists "catalog_categories_admin_insert" on public.catalog_categories;
create policy "catalog_categories_admin_insert" on public.catalog_categories for insert to authenticated with check (public.is_admin());
drop policy if exists "catalog_categories_admin_update" on public.catalog_categories;
create policy "catalog_categories_admin_update" on public.catalog_categories for update to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists "catalog_categories_admin_delete" on public.catalog_categories;
create policy "catalog_categories_admin_delete" on public.catalog_categories for delete to authenticated using (public.is_admin());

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
alter table public.product_subgroups enable row level security;
drop policy if exists "product_subgroups_public_read" on public.product_subgroups;
create policy "product_subgroups_public_read" on public.product_subgroups for select to anon, authenticated using (true);
drop policy if exists "product_subgroups_admin_insert" on public.product_subgroups;
create policy "product_subgroups_admin_insert" on public.product_subgroups for insert to authenticated with check (public.is_staff());
drop policy if exists "product_subgroups_admin_update" on public.product_subgroups;
create policy "product_subgroups_admin_update" on public.product_subgroups for update to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists "product_subgroups_admin_delete" on public.product_subgroups;
create policy "product_subgroups_admin_delete" on public.product_subgroups for delete to authenticated using (public.is_admin());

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

alter table public.stone_colors enable row level security;
drop policy if exists "stone_colors_public_read" on public.stone_colors;
create policy "stone_colors_public_read" on public.stone_colors for select to anon, authenticated using (true);
drop policy if exists "stone_colors_admin_insert" on public.stone_colors;
create policy "stone_colors_admin_insert" on public.stone_colors for insert to authenticated with check (public.is_admin());
drop policy if exists "stone_colors_admin_update" on public.stone_colors;
create policy "stone_colors_admin_update" on public.stone_colors for update to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists "stone_colors_admin_delete" on public.stone_colors;
create policy "stone_colors_admin_delete" on public.stone_colors for delete to authenticated using (public.is_admin());

alter table public.products add column if not exists stone_colors text[] default '{}'::text[];`;
