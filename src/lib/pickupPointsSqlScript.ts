export const PICKUP_POINTS_SQL_MIGRATION = `-- LoveLook: Self-Pickup Locations (public.pickup_points) + RLS
create table if not exists public.pickup_points (
  id uuid primary key default gen_random_uuid(),
  name_ua text not null,
  name_ru text not null,
  city_ua text not null,
  city_ru text not null,
  address_ua text not null,
  address_ru text not null,
  schedule_ua text,
  schedule_ru text,
  phone text,
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists idx_pickup_points_active_sort
  on public.pickup_points (is_active, sort_order, created_at);

grant usage on schema public to anon, authenticated, service_role;
grant select on table public.pickup_points to anon, authenticated;
grant insert, update, delete on table public.pickup_points to authenticated;
grant all on table public.pickup_points to service_role;

alter table public.pickup_points enable row level security;

drop policy if exists "pickup_points_select_active_or_admin" on public.pickup_points;
create policy "pickup_points_select_active_or_admin"
  on public.pickup_points
  for select
  to anon, authenticated
  using (is_active = true or public.is_admin());

drop policy if exists "pickup_points_admin_insert" on public.pickup_points;
create policy "pickup_points_admin_insert"
  on public.pickup_points
  for insert
  to authenticated
  with check (public.is_admin());

drop policy if exists "pickup_points_admin_update" on public.pickup_points;
create policy "pickup_points_admin_update"
  on public.pickup_points
  for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "pickup_points_admin_delete" on public.pickup_points;
create policy "pickup_points_admin_delete"
  on public.pickup_points
  for delete
  to authenticated
  using (public.is_admin());`;
