-- =============================================================================
-- LoveLook PWA: Fix Supabase Security Advisor "Security Definer View"
-- for public.public_catalog
-- =============================================================================
-- Выполните этот скрипт в Supabase Dashboard -> SQL Editor.
-- Скрипт идемпотентен:
--   1. Переключает существующее представление `public.public_catalog` на
--      `security_invoker = true` (или создаёт его с `security_invoker = true`,
--      если его ещё нет).
--   2. Гарантирует права `SELECT` и публичные RLS-политики чтения на базовые
--      таблицы (`public.products`, `public.product_variants`) и само
--      представление `public.public_catalog` для ролей `anon` и `authenticated`,
--      чтобы витрина каталога продолжала работать без ошибок.
-- =============================================================================

-- 1. Права на схему и базовые таблицы каталога (необходимы для security_invoker = true)
grant usage on schema public to anon, authenticated;

do $$
begin
  if to_regclass('public.products') is not null then
    execute 'grant select on table public.products to anon, authenticated';
    execute 'alter table public.products enable row level security';

    if not exists (
      select 1
      from pg_policies
      where schemaname = 'public'
        and tablename = 'products'
        and policyname = 'products_public_select'
    ) then
      execute 'create policy "products_public_select"
        on public.products for select
        to anon, authenticated
        using (true)';
    end if;
  end if;

  if to_regclass('public.product_variants') is not null then
    execute 'grant select on table public.product_variants to anon, authenticated';
    execute 'alter table public.product_variants enable row level security';

    if not exists (
      select 1
      from pg_policies
      where schemaname = 'public'
        and tablename = 'product_variants'
        and policyname = 'variants_public_select'
    ) then
      execute 'create policy "variants_public_select"
        on public.product_variants for select
        to anon, authenticated
        using (true)';
    end if;
  end if;
end $$;

-- 2. Переключение существующего представления `public.public_catalog`
--    на `security_invoker = true` (либо создание с нуля с `security_invoker = true`)
do $$
begin
  if to_regclass('public.public_catalog') is not null then
    -- Сохраняем текущее определение столбцов и переключаем режим безопасности
    execute 'alter view public.public_catalog set (security_invoker = true)';
  elsif to_regclass('public.products') is not null
    and to_regclass('public.product_variants') is not null then
    execute $view$
      create view public.public_catalog
      with (security_invoker = true) as
      select
        p.id as product_id,
        p.our_sku,
        p.category,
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
        p.width_mm,
        p.height_mm,
        p.weight_g,
        p.catalog_image_url,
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
        greatest(coalesce(v.stock_qty, 0) - coalesce(v.reserved_qty, 0), 0) as available_qty
      from public.products p
      join public.product_variants v on v.product_id = p.id
    $view$;
  end if;
end $$;

-- 3. Минимально необходимые права (только SELECT) на представление витрины
do $$
begin
  if to_regclass('public.public_catalog') is not null then
    execute 'revoke all on public.public_catalog from public, anon, authenticated';
    execute 'grant select on public.public_catalog to anon, authenticated';
  end if;
end $$;

-- Проверка после выполнения (должно вернуть security_invoker=true):
-- select c.relname, c.reloptions
-- from pg_class c
-- join pg_namespace n on n.oid = c.relnamespace
-- where n.nspname = 'public' and c.relname = 'public_catalog';
