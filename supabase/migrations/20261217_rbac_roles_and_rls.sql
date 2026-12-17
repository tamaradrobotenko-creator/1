-- =============================================================================
-- LoveLook PWA: Role-Based Access Control (admin / manager / customer) & RLS
-- =============================================================================
-- Выполните этот скрипт целиком в Supabase Dashboard -> SQL Editor.
-- Скрипт идемпотентен: его можно безопасно запускать повторно.
--
-- Права ролей:
--   customer : просмотр каталога, оформление заказов (без доступа к админке)
--   manager  : создание и редактирование товаров/вариантов, загрузка и
--              обновление фото/спрайтов в Storage `jewelry-media`;
--              БЕЗ права удаления товаров/файлов, БЕЗ доступа к заказам,
--              контактам клиентов, ролям и настройкам магазина.
--   admin    : полный доступ ко всем таблицам, заказам, клиентам, удалению
--              товаров/файлов, управлению ролями и настройками магазина.
-- =============================================================================

-- 1. Таблица ролей пользователей
create table if not exists public.user_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique references auth.users(id) on delete set null,
  email text not null unique,
  role text not null default 'customer'
    check (role in ('customer', 'manager', 'admin')),
  display_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_user_roles_email_lower
  on public.user_roles (lower(email));

create index if not exists idx_user_roles_user_id
  on public.user_roles (user_id);

-- Нормализация email (нижний регистр, без пробелов) и автообновление updated_at
create or replace function public.normalize_user_roles_row()
returns trigger
language plpgsql
as $$
begin
  new.email := lower(trim(new.email));
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_user_roles_normalize on public.user_roles;
create trigger trg_user_roles_normalize
before insert or update on public.user_roles
for each row execute function public.normalize_user_roles_row();

-- Автоматическая привязка user_id при первом входе через Supabase Auth
create or replace function public.link_user_role_on_auth_signup()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.email is not null then
    update public.user_roles
    set user_id = new.id,
        updated_at = now()
    where lower(email) = lower(trim(new.email))
      and user_id is null;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_link_user_role_on_auth_signup on auth.users;
create trigger trg_link_user_role_on_auth_signup
after insert on auth.users
for each row execute function public.link_user_role_on_auth_signup();

-- Совместимость: если в проекте уже есть таблица public.profiles, добавим колонку role
do $$
begin
  if to_regclass('public.profiles') is not null then
    alter table public.profiles
      add column if not exists role text not null default 'customer';
    if not exists (
      select 1 from pg_constraint where conname = 'profiles_role_check'
    ) then
      alter table public.profiles
        add constraint profiles_role_check
        check (role in ('customer', 'manager', 'admin'));
    end if;
  end if;
end $$;

-- Закрепляем владельца магазина как admin
insert into public.user_roles (email, role, display_name)
values ('tamaradrobotenko@gmail.com', 'admin', 'Владелец LoveLook')
on conflict (email) do update
set role = 'admin',
    updated_at = now();

-- Пример добавления удалённого контент-менеджера (раскомментируйте и замените email):
-- insert into public.user_roles (email, role, display_name)
-- values ('manager@example.com', 'manager', 'Контент-менеджер')
-- on conflict (email) do update
-- set role = 'manager', display_name = excluded.display_name, updated_at = now();

-- 2. Вспомогательные функции проверки ролей (SECURITY DEFINER без рекурсии RLS)
create or replace function public.current_user_email()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select lower(trim(coalesce(auth.jwt() ->> 'email', '')));
$$;

create or replace function public.current_user_role()
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_role text;
  v_uid uuid := auth.uid();
  v_email text := public.current_user_email();
begin
  if v_uid is not null then
    select ur.role into v_role
    from public.user_roles ur
    where ur.user_id = v_uid
    limit 1;
    if v_role is not null then
      return v_role;
    end if;
  end if;

  if v_email <> '' then
    select ur.role into v_role
    from public.user_roles ur
    where lower(ur.email) = v_email
    limit 1;
    if v_role is not null then
      return v_role;
    end if;
  end if;

  return 'customer';
end;
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.current_user_role() = 'admin';
$$;

create or replace function public.is_staff()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.current_user_role() in ('admin', 'manager');
$$;

revoke all on function public.current_user_email() from public;
revoke all on function public.current_user_role() from public;
revoke all on function public.is_admin() from public;
revoke all on function public.is_staff() from public;

grant execute on function public.current_user_email() to authenticated, anon;
grant execute on function public.current_user_role() to authenticated, anon;
grant execute on function public.is_admin() to authenticated, anon;
grant execute on function public.is_staff() to authenticated, anon;

-- 3. RLS и права для public.user_roles
grant usage on schema public to authenticated, service_role;
grant select, insert, update, delete on table public.user_roles to authenticated;
grant all on table public.user_roles to service_role;

alter table public.user_roles enable row level security;

drop policy if exists "user_roles_select_own_or_admin" on public.user_roles;
create policy "user_roles_select_own_or_admin"
  on public.user_roles
  for select
  to authenticated
  using (
    public.is_admin()
    or user_id = auth.uid()
    or lower(email) = public.current_user_email()
  );

drop policy if exists "user_roles_insert_admin_only" on public.user_roles;
create policy "user_roles_insert_admin_only"
  on public.user_roles
  for insert
  to authenticated
  with check (public.is_admin());

drop policy if exists "user_roles_update_admin_only" on public.user_roles;
create policy "user_roles_update_admin_only"
  on public.user_roles
  for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "user_roles_delete_admin_only" on public.user_roles;
create policy "user_roles_delete_admin_only"
  on public.user_roles
  for delete
  to authenticated
  using (public.is_admin());

-- 4. RLS для каталога товаров (public.products и public.product_variants)
--    Чтение: всем покупателям (витрина)
--    Создание и обновление: admin и manager
--    Удаление: ТОЛЬКО admin
do $$
begin
  if to_regclass('public.products') is not null then
    execute 'alter table public.products enable row level security';

    execute 'drop policy if exists "products_public_select" on public.products';
    execute 'create policy "products_public_select"
      on public.products for select
      to anon, authenticated
      using (true)';

    execute 'drop policy if exists "products_staff_insert" on public.products';
    execute 'create policy "products_staff_insert"
      on public.products for insert
      to authenticated
      with check (public.is_staff())';

    execute 'drop policy if exists "products_staff_update" on public.products';
    execute 'create policy "products_staff_update"
      on public.products for update
      to authenticated
      using (public.is_staff())
      with check (public.is_staff())';

    execute 'drop policy if exists "products_admin_delete" on public.products';
    execute 'create policy "products_admin_delete"
      on public.products for delete
      to authenticated
      using (public.is_admin())';
  end if;

  if to_regclass('public.product_variants') is not null then
    execute 'alter table public.product_variants enable row level security';

    execute 'drop policy if exists "variants_public_select" on public.product_variants';
    execute 'create policy "variants_public_select"
      on public.product_variants for select
      to anon, authenticated
      using (true)';

    execute 'drop policy if exists "variants_staff_insert" on public.product_variants';
    execute 'create policy "variants_staff_insert"
      on public.product_variants for insert
      to authenticated
      with check (public.is_staff())';

    execute 'drop policy if exists "variants_staff_update" on public.product_variants';
    execute 'create policy "variants_staff_update"
      on public.product_variants for update
      to authenticated
      using (public.is_staff())
      with check (public.is_staff())';

    execute 'drop policy if exists "variants_admin_delete" on public.product_variants';
    execute 'create policy "variants_admin_delete"
      on public.product_variants for delete
      to authenticated
      using (public.is_admin())';
  end if;
end $$;

-- 5. RLS для заказов и контактов клиентов (orders, order_items, customers)
--    Просмотр списка, редактирование и удаление: ТОЛЬКО admin
--    Менеджер (manager) НЕ имеет доступа к заказам и персональным данным клиентов!
--    Оформление нового заказа (INSERT) доступно покупателям витрины.
do $$
begin
  if to_regclass('public.orders') is not null then
    execute 'alter table public.orders enable row level security';

    execute 'drop policy if exists "orders_admin_select" on public.orders';
    execute 'create policy "orders_admin_select"
      on public.orders for select
      to authenticated
      using (public.is_admin())';

    execute 'drop policy if exists "orders_checkout_insert" on public.orders';
    execute 'create policy "orders_checkout_insert"
      on public.orders for insert
      to anon, authenticated
      with check (true)';

    execute 'drop policy if exists "orders_admin_update" on public.orders';
    execute 'create policy "orders_admin_update"
      on public.orders for update
      to authenticated
      using (public.is_admin())
      with check (public.is_admin())';

    execute 'drop policy if exists "orders_admin_delete" on public.orders';
    execute 'create policy "orders_admin_delete"
      on public.orders for delete
      to authenticated
      using (public.is_admin())';
  end if;

  if to_regclass('public.order_items') is not null then
    execute 'alter table public.order_items enable row level security';

    execute 'drop policy if exists "order_items_admin_select" on public.order_items';
    execute 'create policy "order_items_admin_select"
      on public.order_items for select
      to authenticated
      using (public.is_admin())';

    execute 'drop policy if exists "order_items_checkout_insert" on public.order_items';
    execute 'create policy "order_items_checkout_insert"
      on public.order_items for insert
      to anon, authenticated
      with check (true)';

    execute 'drop policy if exists "order_items_admin_update" on public.order_items';
    execute 'create policy "order_items_admin_update"
      on public.order_items for update
      to authenticated
      using (public.is_admin())
      with check (public.is_admin())';

    execute 'drop policy if exists "order_items_admin_delete" on public.order_items';
    execute 'create policy "order_items_admin_delete"
      on public.order_items for delete
      to authenticated
      using (public.is_admin())';
  end if;

  if to_regclass('public.customers') is not null then
    execute 'alter table public.customers enable row level security';

    execute 'drop policy if exists "customers_admin_select" on public.customers';
    execute 'create policy "customers_admin_select"
      on public.customers for select
      to authenticated
      using (public.is_admin())';

    execute 'drop policy if exists "customers_checkout_insert" on public.customers';
    execute 'create policy "customers_checkout_insert"
      on public.customers for insert
      to anon, authenticated
      with check (true)';

    execute 'drop policy if exists "customers_admin_update" on public.customers';
    execute 'create policy "customers_admin_update"
      on public.customers for update
      to authenticated
      using (public.is_admin())
      with check (public.is_admin())';

    execute 'drop policy if exists "customers_admin_delete" on public.customers';
    execute 'create policy "customers_admin_delete"
      on public.customers for delete
      to authenticated
      using (public.is_admin())';
  end if;

  -- Защита таблицы настроек магазина (если создана в Supabase)
  if to_regclass('public.store_settings') is not null then
    execute 'alter table public.store_settings enable row level security';

    execute 'drop policy if exists "store_settings_public_select" on public.store_settings';
    execute 'create policy "store_settings_public_select"
      on public.store_settings for select
      to anon, authenticated
      using (true)';

    execute 'drop policy if exists "store_settings_admin_write" on public.store_settings';
    execute 'create policy "store_settings_admin_write"
      on public.store_settings for all
      to authenticated
      using (public.is_admin())
      with check (public.is_admin())';
  end if;
end $$;

-- 6. RLS для Storage бакета со спрайтами и фото товаров (`jewelry-media`)
--    Чтение: публичное (для витрины и AR-примерки)
--    Загрузка и обновление спрайтов: admin и manager
--    Удаление файлов: ТОЛЬКО admin
drop policy if exists "jewelry_media_public_read" on storage.objects;
create policy "jewelry_media_public_read"
  on storage.objects
  for select
  to anon, authenticated
  using (bucket_id = 'jewelry-media');

drop policy if exists "jewelry_media_staff_insert" on storage.objects;
create policy "jewelry_media_staff_insert"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'jewelry-media'
    and public.is_staff()
  );

drop policy if exists "jewelry_media_staff_update" on storage.objects;
create policy "jewelry_media_staff_update"
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'jewelry-media'
    and public.is_staff()
  )
  with check (
    bucket_id = 'jewelry-media'
    and public.is_staff()
  );

drop policy if exists "jewelry_media_admin_delete" on storage.objects;
create policy "jewelry_media_admin_delete"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'jewelry-media'
    and public.is_admin()
  );

-- 7. Безопасное представление витрины `public.public_catalog` (security_invoker = true)
--    Устраняет предупреждение Supabase Security Advisor "Security Definer View".
grant usage on schema public to anon, authenticated;

do $$
begin
  if to_regclass('public.products') is not null then
    execute 'grant select on table public.products to anon, authenticated';
  end if;

  if to_regclass('public.product_variants') is not null then
    execute 'grant select on table public.product_variants to anon, authenticated';
  end if;

  if to_regclass('public.public_catalog') is not null then
    execute 'alter view public.public_catalog set (security_invoker = true)';
    execute 'revoke all on public.public_catalog from public, anon, authenticated';
    execute 'grant select on public.public_catalog to anon, authenticated';
  end if;
end $$;
