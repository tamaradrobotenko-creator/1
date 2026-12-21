-- =============================================================================
-- LoveLook Smart Product Studio V9.1.2 — Transactional, Backward-Compatible Migration
-- =============================================================================
-- Review and execute manually in Supabase Dashboard -> SQL Editor AFTER running
-- the read-only preflight check:
--   supabase/migrations/20261220_smart_product_studio_v9_preflight.sql
--
-- DO NOT run destructive operations. Safe & idempotent on re-run.
--
-- BACKUP PLAN (BEFORE EXECUTING IN PRODUCTION):
--   1. Take a Supabase point-in-time / logical snapshot (`pg_dump --schema=public`).
--   2. Export current `public.products`, `public.product_variants`, and
--      `pg_policies` / `information_schema.role_column_grants` to a backup file.
--   3. Run `20261220_smart_product_studio_v9_preflight.sql` and inspect all 10 checks:
--      - Confirm `public.is_staff()` and `public.is_admin()` exist.
--      - Confirm zero duplicate `our_sku` values exist.
--      - Inspect every row in CHECK 9 (`visibility_will_change = true`) and
--        CHECK 10 (dynamic aggregate legacy preservation summary confirming zero
--        currently public products are hidden solely due to missing AR).
--      - Confirm which legacy products will be flagged `ar_approval_status = 'pending_review'`
--        or `legacy_ar_exempt = true` for post-migration review in Smart Product Studio.
--
-- STAGING VERIFICATION PLAN:
--   1. Restore a copy of production schema + data into a staging Supabase project.
--   2. Run `20261220_smart_product_studio_v9_preflight.sql` and capture all outputs.
--   3. Execute this migration in a single transaction on staging.
--   4. Re-run the preflight script on staging to confirm idempotency and column grants.
--   5. Verify as `anon` and non-staff `authenticated` that:
--      - `SELECT purchase_price FROM public.products` fails with permission denied.
--      - `SELECT purchase_price FROM public.product_variants` fails with permission denied.
--      - `SELECT * FROM public.public_catalog` succeeds and excludes drafts,
--        archived variants, and products lacking required AR assets.
--   6. Verify as staff via backend endpoints that editing existing products, saving
--      unpublished revisions, concurrent version conflict (409), and publishing work.
--
-- ROLLBACK PLAN (NON-DESTRUCTIVE):
--   1. Restore previous `public.public_catalog` view definition and RLS policies from backup.
--   2. Drop `public.save_product_with_variants_v9(jsonb, jsonb, jsonb, boolean, integer)` and
--      `public.save_product_draft_revision_v9(uuid, integer, integer, jsonb, text)`.
--   3. Keep newly added nullable/defaulted columns (`version`, `publication_status`,
--      `ar_approval_status`, etc.) and new tables (`product_dictionaries`,
--      `product_studio_private`, `product_draft_revisions`, `product_variants.is_archived`)
--      intact to avoid data loss, or restore from pre-migration `pg_dump`.
--   4. Do NOT drop `products` or `product_variants` rows on rollback.
--
-- GUARANTEES (V9.1.3 — Legacy Catalog Preservation Patch):
--   1. Existing publicly visible products captured BEFORE replacing `public_catalog`
--      are preserved: products with required AR assets backfill to `published` +
--      `ar_approval_status = 'pending_review'` (or `'approved'` if verifiable hash+at),
--      while currently publicly visible legacy products lacking required AR assets
--      receive a one-time server-controlled `legacy_ar_exempt = true` flag so they
--      remain `published` and purchasable on the storefront without AR.
--   2. Hidden products, existing drafts, newly created products, and duplicated products
--      NEVER receive `legacy_ar_exempt = true`. Re-running this migration NEVER creates
--      or restores additional exemptions (strictly idempotent one-time backfill).
--   3. All NEW products default to `publication_status = 'draft'`,
--      `ar_approval_status = 'unapproved'`, `legacy_ar_exempt = false`, and `version = 1`.
--   4. `public.public_catalog` and RLS policies on `products` / `product_variants`
--      consistently enforce publication eligibility: `publication_status = 'published'`
--      AND (`legacy_ar_exempt = true` OR (`ar_approval_status in ('approved', 'pending_review')`
--      AND required AR assets exist)), plus non-archived variants.
--   5. `save_product_with_variants_v9` NEVER reads `legacy_ar_exempt` from client payloads:
--      - New products and non-exempt products strictly require verified approved AR to publish.
--      - Existing `legacy_ar_exempt = true` products can be edited (prices, descriptions,
--        inventory, gallery photos) and published without requiring AR approval.
--      - Once a legacy exempt product is published with verified approved AR, its
--        `legacy_ar_exempt` flag is permanently cleared (`false`).
--   6. Purchase cost (`purchase_price`, `markup_percent`, `supplier_*`) and internal studio
--      metadata remain revoked from BOTH `anon` AND `authenticated` table-level SELECT on
--      `public.products` and `public.product_variants` (allowlisted safe columns only).
--   7. Exact integer optimistic concurrency (`products.version` and
--      `product_draft_revisions.revision_version`) with row locks (`FOR UPDATE`) protects
--      published products, draft revisions, and inventory reservations.
-- =============================================================================

begin;

-- 0. Capture existing public visibility BEFORE adding legacy_ar_exempt or replacing public_catalog.
--    Ensures strict one-time backfill: re-running this migration NEVER creates or restores exemptions.
create temp table if not exists pg_temp._v9_pre_migration_state (
  legacy_exempt_col_existed boolean not null
) on commit drop;
truncate pg_temp._v9_pre_migration_state;

create temp table if not exists pg_temp._v9_pre_migration_public_products (
  product_id uuid primary key
) on commit drop;
truncate pg_temp._v9_pre_migration_public_products;

do $$
declare
  v_col_existed boolean;
  v_has_public_catalog boolean;
  v_pc_has_product_id boolean;
begin
  v_col_existed := exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'products'
      and column_name = 'legacy_ar_exempt'
  );
  insert into pg_temp._v9_pre_migration_state (legacy_exempt_col_existed)
  values (v_col_existed);

  if not v_col_existed then
    v_has_public_catalog := to_regclass('public.public_catalog') is not null;
    v_pc_has_product_id := exists (
      select 1
      from information_schema.columns
      where table_schema = 'public'
        and table_name = 'public_catalog'
        and column_name = 'product_id'
    );

    if v_has_public_catalog and v_pc_has_product_id then
      execute '
        insert into pg_temp._v9_pre_migration_public_products (product_id)
        select distinct pc.product_id
        from public.public_catalog pc
        where pc.product_id is not null
        on conflict do nothing
      ';
    elsif to_regclass('public.products') is not null and to_regclass('public.product_variants') is not null then
      execute '
        insert into pg_temp._v9_pre_migration_public_products (product_id)
        select distinct p.id
        from public.products p
        join public.product_variants v on v.product_id = p.id
        where coalesce((to_jsonb(p) ->> ''published'')::boolean, true)
          and coalesce((to_jsonb(p) ->> ''is_published'')::boolean, true)
          and coalesce((to_jsonb(p) ->> ''is_active'')::boolean, true)
          and coalesce(nullif(btrim(coalesce(to_jsonb(p) ->> ''publication_status'', '''')), ''''), ''published'') <> ''draft''
          and not coalesce((to_jsonb(v) ->> ''is_archived'')::boolean, false)
        on conflict do nothing
      ';
    end if;
  end if;
end $$;

-- 1. Editable bilingual product dictionaries (stable internal IDs, archive support)
create table if not exists public.product_dictionaries (
  id uuid primary key default gen_random_uuid(),
  dict_kind text not null
    check (dict_kind in ('construction', 'material', 'coating', 'stone', 'color', 'clasp', 'fastening')),
  internal_code text not null,
  name_ua text not null,
  name_ru text not null,
  desc_ua text,
  desc_ru text,
  reference_image_url text,
  hex_color text,
  categories text[] not null default '{}'::text[],
  status text not null default 'active'
    check (status in ('active', 'archived')),
  sort_order integer not null default 100,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (dict_kind, internal_code)
);

create index if not exists idx_product_dictionaries_kind_status
  on public.product_dictionaries (dict_kind, status, sort_order);

alter table public.product_dictionaries enable row level security;

revoke all on table public.product_dictionaries from public, anon, authenticated;
grant select on table public.product_dictionaries to anon, authenticated;
grant insert, update, delete on table public.product_dictionaries to authenticated;
grant all on table public.product_dictionaries to service_role;

drop policy if exists "product_dictionaries_public_read" on public.product_dictionaries;
create policy "product_dictionaries_public_read"
  on public.product_dictionaries for select
  to anon, authenticated
  using (status = 'active' or public.is_staff());

drop policy if exists "product_dictionaries_staff_insert" on public.product_dictionaries;
create policy "product_dictionaries_staff_insert"
  on public.product_dictionaries for insert
  to authenticated
  with check (public.is_staff());

drop policy if exists "product_dictionaries_staff_update" on public.product_dictionaries;
create policy "product_dictionaries_staff_update"
  on public.product_dictionaries for update
  to authenticated
  using (public.is_staff())
  with check (public.is_staff());

drop policy if exists "product_dictionaries_admin_delete" on public.product_dictionaries;
create policy "product_dictionaries_admin_delete"
  on public.product_dictionaries for delete
  to authenticated
  using (public.is_admin());

-- 2. Ensure prerequisite optional columns exist safely on products & product_variants
-- Nullable to keep client-side fallback calibrations for legacy SKUs.
alter table public.products add column if not exists fit_offset_x numeric;
alter table public.products add column if not exists fit_offset_y numeric;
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
alter table public.products add column if not exists coating_ua text;
alter table public.products add column if not exists material_ua text;
alter table public.products add column if not exists insert_stone_ua text;
alter table public.products add column if not exists stone_colors text[] default '{}'::text[];
alter table public.products add column if not exists updated_at timestamptz default now();
alter table public.products add column if not exists version integer not null default 1;

alter table public.product_variants add column if not exists length_mode text default 'fixed';
alter table public.product_variants add column if not exists base_length_cm numeric;
alter table public.product_variants add column if not exists extender_cm numeric;
alter table public.product_variants add column if not exists is_archived boolean not null default false;

create index if not exists idx_product_variants_product_archived
  on public.product_variants (product_id, is_archived);

-- 3. Additional V9 product columns (needed before conditional AR & publication backfill)
alter table public.products add column if not exists construction_type_id text;
alter table public.products add column if not exists construction_type_ua text;
alter table public.products add column if not exists construction_type_ru text;
alter table public.products add column if not exists fastening_type_id text;
alter table public.products add column if not exists fastening_type_ua text;
alter table public.products add column if not exists fastening_type_ru text;
alter table public.products add column if not exists pair_config text;
alter table public.products add column if not exists attachment_type text;
alter table public.products add column if not exists pendant_includes_chain boolean;
alter table public.products add column if not exists ring_size_mode text;
alter table public.products add column if not exists ring_sizing_standard text;
alter table public.products add column if not exists ring_min_diameter_mm numeric;
alter table public.products add column if not exists ring_max_diameter_mm numeric;
-- Ensure unknown purchase_price on product_variants can be stored as NULL (never coerced to 0)
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'product_variants' and column_name = 'purchase_price'
  ) then
    execute 'alter table public.product_variants alter column purchase_price drop not null';
  end if;
end $$;
alter table public.products add column if not exists length_adjust_mode text;
alter table public.products add column if not exists min_length_cm numeric;
alter table public.products add column if not exists max_length_cm numeric;
alter table public.products add column if not exists fastening_positions_cm numeric[];
alter table public.products add column if not exists clasp_type_id text;
alter table public.products add column if not exists material_id text;
alter table public.products add column if not exists coating_id text;
alter table public.products add column if not exists insert_stone_id text;
alter table public.products add column if not exists ar_source_mode text;
alter table public.products add column if not exists tryon_sprite_left_url text;
alter table public.products add column if not exists tryon_sprite_right_url text;
alter table public.products add column if not exists ar_mirrored_confirmed boolean not null default false;
alter table public.products add column if not exists ar_calibration jsonb default '{}'::jsonb;
alter table public.products add column if not exists ar_approved_at timestamptz;
alter table public.products add column if not exists ar_approved_hash text;
alter table public.products add column if not exists description_ua_manual boolean not null default false;
alter table public.products add column if not exists description_ru_manual boolean not null default false;

-- 4. Server-controlled legacy_ar_exempt + safe conditional backfill for ar_approval_status & publication_status:
--    - ZERO hardcoded product SKUs or counts.
--    - legacy_ar_exempt defaults to false for all new/duplicated products and is backfilled ONCE
--      only for currently publicly visible pre-migration products that lack required AR assets.
--    - Hidden products and existing drafts NEVER receive legacy_ar_exempt = true.
--    - Re-running the migration NEVER grants or restores additional exemptions.
alter table public.products add column if not exists legacy_ar_exempt boolean not null default false;
alter table public.products add column if not exists ar_approval_status text;
alter table public.products add column if not exists publication_status text;

create index if not exists idx_products_legacy_ar_exempt
  on public.products (legacy_ar_exempt)
  where legacy_ar_exempt = true;

-- 4.0 One-time idempotent backfill of legacy_ar_exempt for existing publicly visible products without AR
do $$
declare
  v_col_existed boolean := true;
begin
  select legacy_exempt_col_existed
  into v_col_existed
  from pg_temp._v9_pre_migration_state
  limit 1;

  if not coalesce(v_col_existed, true) then
    update public.products p
    set legacy_ar_exempt = true
    where p.id in (select product_id from pg_temp._v9_pre_migration_public_products)
      and coalesce((to_jsonb(p) ->> 'published')::boolean, true)
      and coalesce((to_jsonb(p) ->> 'is_published')::boolean, true)
      and coalesce((to_jsonb(p) ->> 'is_active')::boolean, true)
      and coalesce(nullif(btrim(coalesce(p.publication_status, '')), ''), 'published') <> 'draft'
      and not (
        case
          when lower(coalesce(p.category, '')) in ('earrings', 'earring', 'cuff') then
            case lower(coalesce(p.pair_config, ''))
              when 'mirrored_pair' then
                nullif(btrim(coalesce(p.tryon_sprite_left_url, '')), '') is not null
                and nullif(btrim(coalesce(p.tryon_sprite_right_url, '')), '') is not null
              when 'asymmetric_pair' then
                nullif(btrim(coalesce(p.tryon_sprite_left_url, '')), '') is not null
                and nullif(btrim(coalesce(p.tryon_sprite_right_url, '')), '') is not null
              when 'left_only' then
                nullif(btrim(coalesce(p.tryon_sprite_left_url, '')), '') is not null
              when 'right_only' then
                nullif(btrim(coalesce(p.tryon_sprite_right_url, '')), '') is not null
              when 'identical_pair' then
                nullif(btrim(coalesce(p.tryon_sprite_url, '')), '') is not null
              when 'universal_single' then
                nullif(btrim(coalesce(p.tryon_sprite_url, '')), '') is not null
              else
                nullif(btrim(coalesce(p.tryon_sprite_url, '')), '') is not null
                or (
                  nullif(btrim(coalesce(p.tryon_sprite_left_url, '')), '') is not null
                  and nullif(btrim(coalesce(p.tryon_sprite_right_url, '')), '') is not null
                )
            end
          else
            nullif(btrim(coalesce(p.tryon_sprite_url, '')), '') is not null
        end
      );
  end if;
end $$;

-- 4a. Backfill ar_approval_status where NULL (honest classification)
update public.products p
set ar_approval_status = case
  when (
    case
      when lower(coalesce(p.category, '')) in ('earrings', 'earring', 'cuff') then
        case lower(coalesce(p.pair_config, ''))
          when 'mirrored_pair' then
            nullif(btrim(coalesce(p.tryon_sprite_left_url, '')), '') is not null
            and nullif(btrim(coalesce(p.tryon_sprite_right_url, '')), '') is not null
          when 'asymmetric_pair' then
            nullif(btrim(coalesce(p.tryon_sprite_left_url, '')), '') is not null
            and nullif(btrim(coalesce(p.tryon_sprite_right_url, '')), '') is not null
          when 'left_only' then
            nullif(btrim(coalesce(p.tryon_sprite_left_url, '')), '') is not null
          when 'right_only' then
            nullif(btrim(coalesce(p.tryon_sprite_right_url, '')), '') is not null
          when 'identical_pair' then
            nullif(btrim(coalesce(p.tryon_sprite_url, '')), '') is not null
          when 'universal_single' then
            nullif(btrim(coalesce(p.tryon_sprite_url, '')), '') is not null
          else
            nullif(btrim(coalesce(p.tryon_sprite_url, '')), '') is not null
            or (
              nullif(btrim(coalesce(p.tryon_sprite_left_url, '')), '') is not null
              and nullif(btrim(coalesce(p.tryon_sprite_right_url, '')), '') is not null
            )
        end
      else
        nullif(btrim(coalesce(p.tryon_sprite_url, '')), '') is not null
    end
  ) then
    case
      when nullif(btrim(coalesce(p.ar_approved_hash, '')), '') is not null
       and p.ar_approved_at is not null
      then 'approved'
      else 'pending_review'
    end
  else 'unapproved'
end
where p.ar_approval_status is null;

alter table public.products
  alter column ar_approval_status set default 'unapproved',
  alter column ar_approval_status set not null;

alter table public.products drop constraint if exists products_ar_approval_status_check;
alter table public.products
  add constraint products_ar_approval_status_check
  check (ar_approval_status in ('unapproved', 'draft', 'pending_review', 'approved', 'rejected'));

-- 4b. Backfill publication_status where NULL preserving all currently visible legacy products
--     (both products with required AR assets AND legacy_ar_exempt = true products)
update public.products p
set publication_status = case
  when p.legacy_ar_exempt = true then 'published'
  when coalesce((to_jsonb(p) ->> 'published')::boolean, true)
    and coalesce((to_jsonb(p) ->> 'is_published')::boolean, true)
    and coalesce((to_jsonb(p) ->> 'is_active')::boolean, true)
    and nullif(btrim(coalesce(p.our_sku, '')), '') is not null
    and coalesce(nullif(btrim(p.name_ua), ''), nullif(btrim(p.name_ru), '')) is not null
    and (
      nullif(btrim(coalesce(p.catalog_image_url, '')), '') is not null
      or (
        jsonb_typeof(coalesce(p.gallery_images, '[]'::jsonb)) = 'array'
        and jsonb_array_length(coalesce(p.gallery_images, '[]'::jsonb)) > 0
      )
    )
    and exists (
      select 1
      from public.product_variants v
      where v.product_id = p.id
        and coalesce(v.is_archived, false) = false
        and coalesce(v.retail_price, 0) > 0
    )
    and (
      case
        when lower(coalesce(p.category, '')) in ('earrings', 'earring', 'cuff') then
          case lower(coalesce(p.pair_config, ''))
            when 'mirrored_pair' then
              nullif(btrim(coalesce(p.tryon_sprite_left_url, '')), '') is not null
              and nullif(btrim(coalesce(p.tryon_sprite_right_url, '')), '') is not null
            when 'asymmetric_pair' then
              nullif(btrim(coalesce(p.tryon_sprite_left_url, '')), '') is not null
              and nullif(btrim(coalesce(p.tryon_sprite_right_url, '')), '') is not null
            when 'left_only' then
              nullif(btrim(coalesce(p.tryon_sprite_left_url, '')), '') is not null
            when 'right_only' then
              nullif(btrim(coalesce(p.tryon_sprite_right_url, '')), '') is not null
            when 'identical_pair' then
              nullif(btrim(coalesce(p.tryon_sprite_url, '')), '') is not null
            when 'universal_single' then
              nullif(btrim(coalesce(p.tryon_sprite_url, '')), '') is not null
            else
              nullif(btrim(coalesce(p.tryon_sprite_url, '')), '') is not null
              or (
                nullif(btrim(coalesce(p.tryon_sprite_left_url, '')), '') is not null
                and nullif(btrim(coalesce(p.tryon_sprite_right_url, '')), '') is not null
              )
          end
        else
          nullif(btrim(coalesce(p.tryon_sprite_url, '')), '') is not null
      end
    )
  then 'published'
  else 'draft'
end
where p.publication_status is null;

alter table public.products
  alter column publication_status set default 'draft',
  alter column publication_status set not null;

alter table public.products drop constraint if exists products_publication_status_check;
alter table public.products
  add constraint products_publication_status_check
  check (publication_status in ('draft', 'published'));

create index if not exists idx_products_publication_status
  on public.products (publication_status);

-- 5. Staff-only private table for purchase cost, draft metadata, and internal AR audit data
--    Strictly inaccessible to anon and non-staff authenticated users.
create table if not exists public.product_studio_private (
  product_id uuid primary key references public.products(id) on delete cascade,
  purchase_price numeric,
  technical_ar_photo_url text,
  ar_approved_by text,
  ar_approval_checklist jsonb not null default '{}'::jsonb,
  draft_meta jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.product_studio_private enable row level security;

revoke all on table public.product_studio_private from public, anon, authenticated;
grant select, insert, update, delete on table public.product_studio_private to authenticated;
grant all on table public.product_studio_private to service_role;

drop policy if exists "product_studio_private_staff_select" on public.product_studio_private;
create policy "product_studio_private_staff_select"
  on public.product_studio_private for select
  to authenticated
  using (public.is_staff());

drop policy if exists "product_studio_private_staff_insert" on public.product_studio_private;
create policy "product_studio_private_staff_insert"
  on public.product_studio_private for insert
  to authenticated
  with check (public.is_staff());

drop policy if exists "product_studio_private_staff_update" on public.product_studio_private;
create policy "product_studio_private_staff_update"
  on public.product_studio_private for update
  to authenticated
  using (public.is_staff())
  with check (public.is_staff());

drop policy if exists "product_studio_private_admin_delete" on public.product_studio_private;
create policy "product_studio_private_admin_delete"
  on public.product_studio_private for delete
  to authenticated
  using (public.is_admin());

-- 6. Staff-only pending draft revisions for already-published products
--    Includes exact integer `base_version` and `revision_version` for conflict protection.
create table if not exists public.product_draft_revisions (
  product_id uuid primary key references public.products(id) on delete cascade,
  base_updated_at timestamptz,
  base_version integer,
  revision_version integer not null default 1,
  revision_payload jsonb not null default '{}'::jsonb,
  updated_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.product_draft_revisions add column if not exists base_version integer;
alter table public.product_draft_revisions add column if not exists revision_version integer not null default 1;

create index if not exists idx_product_draft_revisions_updated_at
  on public.product_draft_revisions (updated_at desc);

alter table public.product_draft_revisions enable row level security;

revoke all on table public.product_draft_revisions from public, anon, authenticated;
grant select, insert, update, delete on table public.product_draft_revisions to authenticated;
grant all on table public.product_draft_revisions to service_role;

drop policy if exists "product_draft_revisions_staff_select" on public.product_draft_revisions;
create policy "product_draft_revisions_staff_select"
  on public.product_draft_revisions for select
  to authenticated
  using (public.is_staff());

drop policy if exists "product_draft_revisions_staff_insert" on public.product_draft_revisions;
create policy "product_draft_revisions_staff_insert"
  on public.product_draft_revisions for insert
  to authenticated
  with check (public.is_staff());

drop policy if exists "product_draft_revisions_staff_update" on public.product_draft_revisions;
create policy "product_draft_revisions_staff_update"
  on public.product_draft_revisions for update
  to authenticated
  using (public.is_staff())
  with check (public.is_staff());

drop policy if exists "product_draft_revisions_staff_delete" on public.product_draft_revisions;
create policy "product_draft_revisions_staff_delete"
  on public.product_draft_revisions for delete
  to authenticated
  using (public.is_staff());

-- 7. Strict RLS on public.products and public.product_variants
--    Consistently enforces publication eligibility:
--      published AND (legacy_ar_exempt = true OR (ar_approval_status in ('approved', 'pending_review') AND required AR assets))
--    plus non-archived variants.
drop policy if exists "products_public_select" on public.products;
create policy "products_public_select"
  on public.products for select
  to anon, authenticated
  using (
    public.is_staff()
    or (
      publication_status = 'published'
      and (
        legacy_ar_exempt = true
        or (
          ar_approval_status in ('approved', 'pending_review')
          and (
            case
              when lower(coalesce(category, '')) in ('earrings', 'earring', 'cuff') then
                case lower(coalesce(pair_config, ''))
                  when 'mirrored_pair' then
                    nullif(btrim(coalesce(tryon_sprite_left_url, '')), '') is not null
                    and nullif(btrim(coalesce(tryon_sprite_right_url, '')), '') is not null
                  when 'asymmetric_pair' then
                    nullif(btrim(coalesce(tryon_sprite_left_url, '')), '') is not null
                    and nullif(btrim(coalesce(tryon_sprite_right_url, '')), '') is not null
                  when 'left_only' then
                    nullif(btrim(coalesce(tryon_sprite_left_url, '')), '') is not null
                  when 'right_only' then
                    nullif(btrim(coalesce(tryon_sprite_right_url, '')), '') is not null
                  when 'identical_pair' then
                    nullif(btrim(coalesce(tryon_sprite_url, '')), '') is not null
                  when 'universal_single' then
                    nullif(btrim(coalesce(tryon_sprite_url, '')), '') is not null
                  else
                    nullif(btrim(coalesce(tryon_sprite_url, '')), '') is not null
                    or (
                      nullif(btrim(coalesce(tryon_sprite_left_url, '')), '') is not null
                      and nullif(btrim(coalesce(tryon_sprite_right_url, '')), '') is not null
                    )
                end
              else
                nullif(btrim(coalesce(tryon_sprite_url, '')), '') is not null
            end
          )
        )
      )
    )
  );

drop policy if exists "variants_public_select" on public.product_variants;
create policy "variants_public_select"
  on public.product_variants for select
  to anon, authenticated
  using (
    public.is_staff()
    or (
      coalesce(is_archived, false) = false
      and exists (
        select 1
        from public.products p
        where p.id = product_variants.product_id
          and p.publication_status = 'published'
          and (
            p.legacy_ar_exempt = true
            or (
              p.ar_approval_status in ('approved', 'pending_review')
              and (
                case
                  when lower(coalesce(p.category, '')) in ('earrings', 'earring', 'cuff') then
                    case lower(coalesce(p.pair_config, ''))
                      when 'mirrored_pair' then
                        nullif(btrim(coalesce(p.tryon_sprite_left_url, '')), '') is not null
                        and nullif(btrim(coalesce(p.tryon_sprite_right_url, '')), '') is not null
                      when 'asymmetric_pair' then
                        nullif(btrim(coalesce(p.tryon_sprite_left_url, '')), '') is not null
                        and nullif(btrim(coalesce(p.tryon_sprite_right_url, '')), '') is not null
                      when 'left_only' then
                        nullif(btrim(coalesce(p.tryon_sprite_left_url, '')), '') is not null
                      when 'right_only' then
                        nullif(btrim(coalesce(p.tryon_sprite_right_url, '')), '') is not null
                      when 'identical_pair' then
                        nullif(btrim(coalesce(p.tryon_sprite_url, '')), '') is not null
                      when 'universal_single' then
                        nullif(btrim(coalesce(p.tryon_sprite_url, '')), '') is not null
                      else
                        nullif(btrim(coalesce(p.tryon_sprite_url, '')), '') is not null
                        or (
                          nullif(btrim(coalesce(p.tryon_sprite_left_url, '')), '') is not null
                          and nullif(btrim(coalesce(p.tryon_sprite_right_url, '')), '') is not null
                        )
                    end
                  else
                    nullif(btrim(coalesce(p.tryon_sprite_url, '')), '') is not null
                end
              )
            )
          )
      )
    )
  );

-- 8. Column-level SELECT privacy for BOTH anon AND authenticated on public.products
--    and public.product_variants.
--    Strictly excludes purchase_price, markup_percent, supplier_*, technical_ar_photo_url,
--    ar_approved_by, ar_approval_checklist, ar_approved_hash, draft_meta.
do $$
declare
  v_safe_product_cols text;
  v_safe_variant_cols text;
begin
  revoke select on table public.products from public, anon, authenticated;
  revoke select on table public.product_variants from public, anon, authenticated;

  select string_agg(quote_ident(column_name), ', ' order by ordinal_position)
  into v_safe_product_cols
  from information_schema.columns
  where table_schema = 'public'
    and table_name = 'products'
    and column_name = any (array[
      'id',
      'our_sku',
      'category',
      'subgroup_slug',
      'subgroup_name_ua',
      'subgroup_name_ru',
      'name_ru',
      'name_ua',
      'material_id',
      'material',
      'material_ua',
      'coating_id',
      'coating',
      'coating_ua',
      'insert_stone_id',
      'insert_stone',
      'insert_stone_ua',
      'stone_colors',
      'description_ru',
      'description_ua',
      'clasp_type_id',
      'clasp_type',
      'construction_type_id',
      'construction_type_ua',
      'construction_type_ru',
      'fastening_type_id',
      'fastening_type_ua',
      'fastening_type_ru',
      'pair_config',
      'attachment_type',
      'pendant_includes_chain',
      'ring_size_mode',
      'ring_sizing_standard',
      'ring_min_diameter_mm',
      'ring_max_diameter_mm',
      'length_adjust_mode',
      'length_mode',
      'base_length_cm',
      'extender_cm',
      'min_length_cm',
      'max_length_cm',
      'fastening_positions_cm',
      'width_mm',
      'height_mm',
      'weight_g',
      'catalog_image_url',
      'gallery_images',
      'tryon_sprite_url',
      'tryon_sprite_left_url',
      'tryon_sprite_right_url',
      'ar_calibration',
      'ar_approval_status',
      'legacy_ar_exempt',
      'anchor_x',
      'anchor_y',
      'default_scale',
      'base_angle_deg',
      'fit_offset_x',
      'fit_offset_y',
      'publication_status',
      'version',
      'created_at',
      'updated_at'
    ]);

  if v_safe_product_cols is not null then
    execute format('grant select (%s) on table public.products to anon, authenticated', v_safe_product_cols);
  end if;

  select string_agg(quote_ident(column_name), ', ' order by ordinal_position)
  into v_safe_variant_cols
  from information_schema.columns
  where table_schema = 'public'
    and table_name = 'product_variants'
    and column_name = any (array[
      'id',
      'product_id',
      'variant_size',
      'variant_sku',
      'retail_price',
      'stock_qty',
      'reserved_qty',
      'available_qty',
      'is_archived',
      'length_mode',
      'base_length_cm',
      'extender_cm',
      'created_at',
      'updated_at'
    ]);

  if v_safe_variant_cols is not null then
    execute format('grant select (%s) on table public.product_variants to anon, authenticated', v_safe_variant_cols);
  end if;

  grant all on table public.products to service_role;
  grant all on table public.product_variants to service_role;
end $$;

-- 9. Update public.public_catalog view (security_invoker = true, consistent publication eligibility)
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
  p.stone_colors,
  p.description_ru,
  p.description_ua,
  p.clasp_type,
  p.construction_type_id,
  p.construction_type_ua,
  p.construction_type_ru,
  p.fastening_type_id,
  p.fastening_type_ua,
  p.fastening_type_ru,
  p.pair_config,
  p.attachment_type,
  p.pendant_includes_chain,
  p.ring_size_mode,
  p.ring_sizing_standard,
  p.ring_min_diameter_mm,
  p.ring_max_diameter_mm,
  p.length_adjust_mode,
  p.min_length_cm,
  p.max_length_cm,
  p.fastening_positions_cm,
  p.width_mm,
  p.height_mm,
  p.weight_g,
  p.catalog_image_url,
  p.gallery_images,
  p.tryon_sprite_url,
  p.tryon_sprite_left_url,
  p.tryon_sprite_right_url,
  p.anchor_x,
  p.anchor_y,
  p.default_scale,
  p.base_angle_deg,
  p.fit_offset_x,
  p.fit_offset_y,
  p.publication_status,
  p.legacy_ar_exempt,
  v.id as variant_id,
  v.variant_size,
  v.variant_sku,
  v.retail_price,
  greatest(coalesce(v.stock_qty, 0) - coalesce(v.reserved_qty, 0), 0) as available_qty,
  coalesce(v.length_mode, p.length_mode, 'fixed') as length_mode,
  coalesce(v.base_length_cm, p.base_length_cm) as base_length_cm,
  coalesce(v.extender_cm, p.extender_cm) as extender_cm
from public.products p
join public.product_variants v on v.product_id = p.id
where p.publication_status = 'published'
  and coalesce(v.is_archived, false) = false
  and (
    p.legacy_ar_exempt = true
    or (
      p.ar_approval_status in ('approved', 'pending_review')
      and (
        case
          when lower(coalesce(p.category, '')) in ('earrings', 'earring', 'cuff') then
            case lower(coalesce(p.pair_config, ''))
              when 'mirrored_pair' then
                nullif(btrim(coalesce(p.tryon_sprite_left_url, '')), '') is not null
                and nullif(btrim(coalesce(p.tryon_sprite_right_url, '')), '') is not null
              when 'asymmetric_pair' then
                nullif(btrim(coalesce(p.tryon_sprite_left_url, '')), '') is not null
                and nullif(btrim(coalesce(p.tryon_sprite_right_url, '')), '') is not null
              when 'left_only' then
                nullif(btrim(coalesce(p.tryon_sprite_left_url, '')), '') is not null
              when 'right_only' then
                nullif(btrim(coalesce(p.tryon_sprite_right_url, '')), '') is not null
              when 'identical_pair' then
                nullif(btrim(coalesce(p.tryon_sprite_url, '')), '') is not null
              when 'universal_single' then
                nullif(btrim(coalesce(p.tryon_sprite_url, '')), '') is not null
              else
                nullif(btrim(coalesce(p.tryon_sprite_url, '')), '') is not null
                or (
                  nullif(btrim(coalesce(p.tryon_sprite_left_url, '')), '') is not null
                  and nullif(btrim(coalesce(p.tryon_sprite_right_url, '')), '') is not null
                )
            end
          else
            nullif(btrim(coalesce(p.tryon_sprite_url, '')), '') is not null
        end
      )
    )
  );

revoke all on public.public_catalog from public, anon, authenticated;
grant select on public.public_catalog to anon, authenticated;

-- 10. Atomic transactional product + variants + private metadata persistence RPC (V9.1.2)
--     - Locks product and variant rows (`FOR UPDATE`) to protect concurrent reservations.
--     - Uses EXACT integer `p_expected_version` optimistic concurrency (NO timestamp tolerance).
--     - Enforces strict AR approval (`ar_approval_status = 'approved'` + non-empty `ar_approved_hash`
--       + required AR sprite URLs) whenever `publication_status = 'published'`.
--     - Preserves existing DB `stock_qty` whenever `stock_qty` is omitted or null in payload.
--     - Never overwrites `reserved_qty` from client input.
--     - Rejects invalid stock reductions (`stock_qty < reserved_qty`) with errcode `22023`.
--     - Archives omitted variants (`is_archived = true`) without deleting or mutating stock/UUID.
--     - Atomically clears any applied `product_draft_revisions` row upon publish.
drop function if exists public.save_product_with_variants_v9(jsonb, jsonb, jsonb, boolean);
drop function if exists public.save_product_with_variants_v9(jsonb, jsonb, jsonb, boolean, timestamptz);
drop function if exists public.save_product_with_variants_v9(jsonb, jsonb, jsonb, boolean, integer);

create or replace function public.save_product_with_variants_v9(
  p_product jsonb,
  p_variants jsonb,
  p_private jsonb default '{}'::jsonb,
  p_allow_delete_variants boolean default false,
  p_expected_version integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_product_id uuid;
  v_existing_id uuid := nullif(btrim(coalesce(p_product ->> 'id', '')), '')::uuid;
  v_current_version integer;
  v_saved_version integer;
  v_sku text := upper(btrim(coalesce(p_product ->> 'our_sku', '')));
  v_pub_status text := coalesce(p_product ->> 'publication_status', 'draft');
  v_ar_status text := coalesce(p_product ->> 'ar_approval_status', 'unapproved');
  v_ar_hash text := nullif(btrim(coalesce(p_product ->> 'ar_approved_hash', '')), '');
  v_pair_config text := lower(coalesce(p_product ->> 'pair_config', ''));
  v_category text := lower(coalesce(p_product ->> 'category', ''));
  v_has_required_ar boolean;
  v_has_verified_approved_ar boolean;
  v_existing_legacy_exempt boolean := false;
  v_next_legacy_exempt boolean := false;
  v_var jsonb;
  v_var_id uuid;
  v_var_size text;
  v_var_sku text;
  v_var_price numeric;
  v_var_purchase_provided boolean;
  v_var_purchase numeric;
  v_var_stock_provided boolean;
  v_var_stock integer;
  v_var_archived boolean;
  v_var_len_mode text;
  v_var_base_len numeric;
  v_var_ext numeric;
  v_existing_stock integer;
  v_existing_reserved integer;
  v_kept_ids uuid[] := '{}'::uuid[];
  v_archived_ids uuid[] := '{}'::uuid[];
  v_obsolete record;
  v_saved_variants jsonb := '[]'::jsonb;
  v_saved_product jsonb;
  v_saved_updated_at timestamptz;
begin
  if v_sku = '' then
    raise exception 'our_sku is required' using errcode = '22023';
  end if;
  if v_pub_status not in ('draft', 'published') then
    raise exception 'invalid publication_status: %', v_pub_status using errcode = '22023';
  end if;
  if v_ar_status not in ('unapproved', 'draft', 'pending_review', 'approved', 'rejected') then
    raise exception 'invalid ar_approval_status: %', v_ar_status using errcode = '22023';
  end if;

  if v_category in ('earrings', 'earring', 'cuff') then
    if v_pair_config in ('mirrored_pair', 'asymmetric_pair') then
      v_has_required_ar :=
        nullif(btrim(coalesce(p_product ->> 'tryon_sprite_left_url', '')), '') is not null
        and nullif(btrim(coalesce(p_product ->> 'tryon_sprite_right_url', '')), '') is not null;
    elsif v_pair_config = 'left_only' then
      v_has_required_ar :=
        nullif(btrim(coalesce(p_product ->> 'tryon_sprite_left_url', '')), '') is not null;
    elsif v_pair_config = 'right_only' then
      v_has_required_ar :=
        nullif(btrim(coalesce(p_product ->> 'tryon_sprite_right_url', '')), '') is not null;
    elsif v_pair_config in ('identical_pair', 'universal_single') then
      v_has_required_ar :=
        nullif(btrim(coalesce(p_product ->> 'tryon_sprite_url', '')), '') is not null;
    else
      v_has_required_ar :=
        nullif(btrim(coalesce(p_product ->> 'tryon_sprite_url', '')), '') is not null
        or (
          nullif(btrim(coalesce(p_product ->> 'tryon_sprite_left_url', '')), '') is not null
          and nullif(btrim(coalesce(p_product ->> 'tryon_sprite_right_url', '')), '') is not null
        );
    end if;
  else
    v_has_required_ar :=
      nullif(btrim(coalesce(p_product ->> 'tryon_sprite_url', '')), '') is not null;
  end if;

  v_has_verified_approved_ar := v_has_required_ar and v_ar_status = 'approved' and v_ar_hash is not null;

  if v_existing_id is null then
    -- New (and duplicated) products NEVER receive legacy_ar_exempt = true
    v_next_legacy_exempt := false;

    if v_pub_status = 'published' and not v_has_verified_approved_ar then
      raise exception 'publish_requires_approved_ar: approved AR asset and verification hash are required to publish'
        using errcode = '22023';
    end if;

    if exists (select 1 from public.products where upper(our_sku) = v_sku) then
      raise exception 'duplicate our_sku: %', v_sku using errcode = '23505';
    end if;

    insert into public.products (
      our_sku,
      category,
      subgroup_slug,
      name_ua,
      name_ru,
      material_id,
      material,
      material_ua,
      coating_id,
      coating,
      coating_ua,
      insert_stone_id,
      insert_stone,
      insert_stone_ua,
      stone_colors,
      description_ua,
      description_ru,
      description_ua_manual,
      description_ru_manual,
      clasp_type_id,
      clasp_type,
      construction_type_id,
      construction_type_ua,
      construction_type_ru,
      fastening_type_id,
      fastening_type_ua,
      fastening_type_ru,
      pair_config,
      attachment_type,
      pendant_includes_chain,
      ring_size_mode,
      ring_sizing_standard,
      ring_min_diameter_mm,
      ring_max_diameter_mm,
      length_adjust_mode,
      base_length_cm,
      extender_cm,
      min_length_cm,
      max_length_cm,
      fastening_positions_cm,
      width_mm,
      height_mm,
      weight_g,
      catalog_image_url,
      gallery_images,
      ar_source_mode,
      tryon_sprite_url,
      tryon_sprite_left_url,
      tryon_sprite_right_url,
      ar_mirrored_confirmed,
      ar_calibration,
      anchor_x,
      anchor_y,
      default_scale,
      base_angle_deg,
      fit_offset_x,
      fit_offset_y,
      publication_status,
      ar_approval_status,
      ar_approved_at,
      ar_approved_hash,
      legacy_ar_exempt,
      version,
      updated_at
    )
    values (
      v_sku,
      coalesce(nullif(p_product ->> 'category', ''), 'bracelet'),
      nullif(p_product ->> 'subgroup_slug', ''),
      coalesce(nullif(p_product ->> 'name_ua', ''), v_sku),
      coalesce(nullif(p_product ->> 'name_ru', ''), v_sku),
      nullif(p_product ->> 'material_id', ''),
      nullif(p_product ->> 'material', ''),
      nullif(p_product ->> 'material_ua', ''),
      nullif(p_product ->> 'coating_id', ''),
      nullif(p_product ->> 'coating', ''),
      nullif(p_product ->> 'coating_ua', ''),
      nullif(p_product ->> 'insert_stone_id', ''),
      nullif(p_product ->> 'insert_stone', ''),
      nullif(p_product ->> 'insert_stone_ua', ''),
      coalesce(
        array(select jsonb_array_elements_text(coalesce(p_product -> 'stone_colors', '[]'::jsonb))),
        '{}'::text[]
      ),
      nullif(p_product ->> 'description_ua', ''),
      nullif(p_product ->> 'description_ru', ''),
      coalesce((p_product ->> 'description_ua_manual')::boolean, false),
      coalesce((p_product ->> 'description_ru_manual')::boolean, false),
      nullif(p_product ->> 'clasp_type_id', ''),
      nullif(p_product ->> 'clasp_type', ''),
      nullif(p_product ->> 'construction_type_id', ''),
      nullif(p_product ->> 'construction_type_ua', ''),
      nullif(p_product ->> 'construction_type_ru', ''),
      nullif(p_product ->> 'fastening_type_id', ''),
      nullif(p_product ->> 'fastening_type_ua', ''),
      nullif(p_product ->> 'fastening_type_ru', ''),
      nullif(p_product ->> 'pair_config', ''),
      nullif(p_product ->> 'attachment_type', ''),
      case when p_product ? 'pendant_includes_chain' and p_product ->> 'pendant_includes_chain' is not null
           then (p_product ->> 'pendant_includes_chain')::boolean else null end,
      nullif(p_product ->> 'ring_size_mode', ''),
      nullif(p_product ->> 'ring_sizing_standard', ''),
      nullif(p_product ->> 'ring_min_diameter_mm', '')::numeric,
      nullif(p_product ->> 'ring_max_diameter_mm', '')::numeric,
      nullif(p_product ->> 'length_adjust_mode', ''),
      nullif(p_product ->> 'base_length_cm', '')::numeric,
      nullif(p_product ->> 'extender_cm', '')::numeric,
      nullif(p_product ->> 'min_length_cm', '')::numeric,
      nullif(p_product ->> 'max_length_cm', '')::numeric,
      case when jsonb_typeof(p_product -> 'fastening_positions_cm') = 'array'
           then array(select (elem)::numeric from jsonb_array_elements_text(p_product -> 'fastening_positions_cm') elem)
           else null end,
      nullif(p_product ->> 'width_mm', '')::numeric,
      nullif(p_product ->> 'height_mm', '')::numeric,
      nullif(p_product ->> 'weight_g', '')::numeric,
      nullif(p_product ->> 'catalog_image_url', ''),
      coalesce(p_product -> 'gallery_images', '[]'::jsonb),
      nullif(p_product ->> 'ar_source_mode', ''),
      nullif(p_product ->> 'tryon_sprite_url', ''),
      nullif(p_product ->> 'tryon_sprite_left_url', ''),
      nullif(p_product ->> 'tryon_sprite_right_url', ''),
      coalesce((p_product ->> 'ar_mirrored_confirmed')::boolean, false),
      coalesce(p_product -> 'ar_calibration', '{}'::jsonb),
      coalesce(nullif(p_product ->> 'anchor_x', '')::numeric, 0.5),
      coalesce(nullif(p_product ->> 'anchor_y', '')::numeric, 0.5),
      coalesce(nullif(p_product ->> 'default_scale', '')::numeric, 1),
      coalesce(nullif(p_product ->> 'base_angle_deg', '')::numeric, 0),
      coalesce(nullif(p_product ->> 'fit_offset_x', '')::numeric, 0),
      coalesce(nullif(p_product ->> 'fit_offset_y', '')::numeric, 0),
      v_pub_status,
      v_ar_status,
      nullif(p_product ->> 'ar_approved_at', '')::timestamptz,
      v_ar_hash,
      false,
      1,
      now()
    )
    returning id, version, updated_at into v_product_id, v_saved_version, v_saved_updated_at;
  else
    -- Lock parent product row first for serializable conflict, exemption, and inventory protection
    select id, coalesce(version, 1), coalesce(legacy_ar_exempt, false)
    into v_product_id, v_current_version, v_existing_legacy_exempt
    from public.products
    where id = v_existing_id
    for update;

    if v_product_id is null then
      raise exception 'product not found: %', v_existing_id using errcode = 'P0002';
    end if;

    -- EXACT integer optimistic concurrency check (zero timestamp tolerance)
    if p_expected_version is not null and v_current_version <> p_expected_version then
      raise exception 'conflict: product % was modified by another session (expected version %, current version %)',
        v_existing_id, p_expected_version, v_current_version
        using errcode = '40001';
    end if;

    -- Server-controlled legacy_ar_exempt transition (NEVER trusts client payload):
    -- - Non-exempt products strictly require verified approved AR to publish.
    -- - Existing exempt products may publish edits without AR approval.
    -- - Publishing an exempt product WITH verified approved AR permanently clears exemption.
    if v_pub_status = 'published' and not v_has_verified_approved_ar and not v_existing_legacy_exempt then
      raise exception 'publish_requires_approved_ar: approved AR asset and verification hash are required to publish'
        using errcode = '22023';
    end if;

    if v_existing_legacy_exempt then
      if v_pub_status = 'published' and v_has_verified_approved_ar then
        v_next_legacy_exempt := false;
      else
        v_next_legacy_exempt := true;
      end if;
    else
      v_next_legacy_exempt := false;
    end if;

    if exists (select 1 from public.products where upper(our_sku) = v_sku and id <> v_existing_id) then
      raise exception 'duplicate our_sku: %', v_sku using errcode = '23505';
    end if;

    update public.products
    set
      our_sku = v_sku,
      category = coalesce(nullif(p_product ->> 'category', ''), category),
      subgroup_slug = nullif(p_product ->> 'subgroup_slug', ''),
      name_ua = coalesce(nullif(p_product ->> 'name_ua', ''), name_ua),
      name_ru = coalesce(nullif(p_product ->> 'name_ru', ''), name_ru),
      material_id = nullif(p_product ->> 'material_id', ''),
      material = nullif(p_product ->> 'material', ''),
      material_ua = nullif(p_product ->> 'material_ua', ''),
      coating_id = nullif(p_product ->> 'coating_id', ''),
      coating = nullif(p_product ->> 'coating', ''),
      coating_ua = nullif(p_product ->> 'coating_ua', ''),
      insert_stone_id = nullif(p_product ->> 'insert_stone_id', ''),
      insert_stone = nullif(p_product ->> 'insert_stone', ''),
      insert_stone_ua = nullif(p_product ->> 'insert_stone_ua', ''),
      stone_colors = coalesce(
        array(select jsonb_array_elements_text(coalesce(p_product -> 'stone_colors', '[]'::jsonb))),
        '{}'::text[]
      ),
      description_ua = nullif(p_product ->> 'description_ua', ''),
      description_ru = nullif(p_product ->> 'description_ru', ''),
      description_ua_manual = coalesce((p_product ->> 'description_ua_manual')::boolean, false),
      description_ru_manual = coalesce((p_product ->> 'description_ru_manual')::boolean, false),
      clasp_type_id = nullif(p_product ->> 'clasp_type_id', ''),
      clasp_type = nullif(p_product ->> 'clasp_type', ''),
      construction_type_id = nullif(p_product ->> 'construction_type_id', ''),
      construction_type_ua = nullif(p_product ->> 'construction_type_ua', ''),
      construction_type_ru = nullif(p_product ->> 'construction_type_ru', ''),
      fastening_type_id = nullif(p_product ->> 'fastening_type_id', ''),
      fastening_type_ua = nullif(p_product ->> 'fastening_type_ua', ''),
      fastening_type_ru = nullif(p_product ->> 'fastening_type_ru', ''),
      pair_config = nullif(p_product ->> 'pair_config', ''),
      attachment_type = nullif(p_product ->> 'attachment_type', ''),
      pendant_includes_chain = case when p_product ? 'pendant_includes_chain' and p_product ->> 'pendant_includes_chain' is not null
           then (p_product ->> 'pendant_includes_chain')::boolean else null end,
      ring_size_mode = nullif(p_product ->> 'ring_size_mode', ''),
      ring_sizing_standard = nullif(p_product ->> 'ring_sizing_standard', ''),
      ring_min_diameter_mm = nullif(p_product ->> 'ring_min_diameter_mm', '')::numeric,
      ring_max_diameter_mm = nullif(p_product ->> 'ring_max_diameter_mm', '')::numeric,
      length_adjust_mode = nullif(p_product ->> 'length_adjust_mode', ''),
      base_length_cm = nullif(p_product ->> 'base_length_cm', '')::numeric,
      extender_cm = nullif(p_product ->> 'extender_cm', '')::numeric,
      min_length_cm = nullif(p_product ->> 'min_length_cm', '')::numeric,
      max_length_cm = nullif(p_product ->> 'max_length_cm', '')::numeric,
      fastening_positions_cm = case when jsonb_typeof(p_product -> 'fastening_positions_cm') = 'array'
           then array(select (elem)::numeric from jsonb_array_elements_text(p_product -> 'fastening_positions_cm') elem)
           else null end,
      width_mm = nullif(p_product ->> 'width_mm', '')::numeric,
      height_mm = nullif(p_product ->> 'height_mm', '')::numeric,
      weight_g = nullif(p_product ->> 'weight_g', '')::numeric,
      catalog_image_url = nullif(p_product ->> 'catalog_image_url', ''),
      gallery_images = coalesce(p_product -> 'gallery_images', '[]'::jsonb),
      ar_source_mode = nullif(p_product ->> 'ar_source_mode', ''),
      tryon_sprite_url = nullif(p_product ->> 'tryon_sprite_url', ''),
      tryon_sprite_left_url = nullif(p_product ->> 'tryon_sprite_left_url', ''),
      tryon_sprite_right_url = nullif(p_product ->> 'tryon_sprite_right_url', ''),
      ar_mirrored_confirmed = coalesce((p_product ->> 'ar_mirrored_confirmed')::boolean, false),
      ar_calibration = coalesce(p_product -> 'ar_calibration', '{}'::jsonb),
      anchor_x = coalesce(nullif(p_product ->> 'anchor_x', '')::numeric, 0.5),
      anchor_y = coalesce(nullif(p_product ->> 'anchor_y', '')::numeric, 0.5),
      default_scale = coalesce(nullif(p_product ->> 'default_scale', '')::numeric, 1),
      base_angle_deg = coalesce(nullif(p_product ->> 'base_angle_deg', '')::numeric, 0),
      fit_offset_x = coalesce(nullif(p_product ->> 'fit_offset_x', '')::numeric, 0),
      fit_offset_y = coalesce(nullif(p_product ->> 'fit_offset_y', '')::numeric, 0),
      publication_status = v_pub_status,
      ar_approval_status = v_ar_status,
      ar_approved_at = nullif(p_product ->> 'ar_approved_at', '')::timestamptz,
      ar_approved_hash = v_ar_hash,
      legacy_ar_exempt = v_next_legacy_exempt,
      version = coalesce(version, 1) + 1,
      updated_at = now()
    where id = v_existing_id
    returning version, updated_at into v_saved_version, v_saved_updated_at;
  end if;

  -- Upsert staff-only private metadata atomically
  insert into public.product_studio_private (
    product_id,
    purchase_price,
    technical_ar_photo_url,
    ar_approved_by,
    ar_approval_checklist,
    draft_meta,
    updated_at
  )
  values (
    v_product_id,
    nullif(p_private ->> 'purchase_price', '')::numeric,
    nullif(p_private ->> 'technical_ar_photo_url', ''),
    nullif(p_private ->> 'ar_approved_by', ''),
    coalesce(p_private -> 'ar_approval_checklist', '{}'::jsonb),
    coalesce(p_private -> 'draft_meta', '{}'::jsonb),
    now()
  )
  on conflict (product_id) do update
  set
    -- Preserve existing purchase_price when caller omitted it (unrelated field edit);
    -- never coerce unknown/empty purchase_price to 0.
    purchase_price = case
      when p_private ? 'purchase_price' then excluded.purchase_price
      else public.product_studio_private.purchase_price
    end,
    technical_ar_photo_url = excluded.technical_ar_photo_url,
    ar_approved_by = excluded.ar_approved_by,
    ar_approval_checklist = excluded.ar_approval_checklist,
    draft_meta = excluded.draft_meta,
    updated_at = now();

  -- Lock all existing variant rows for this product before inventory reconciliation
  perform 1
  from public.product_variants
  where product_id = v_product_id
  for update;

  -- Reconcile product_variants safely (preserve UUIDs, authoritative reserved_qty, and physical stock)
  if jsonb_typeof(p_variants) = 'array' then
    for v_var in select * from jsonb_array_elements(p_variants)
    loop
      v_var_size := btrim(coalesce(v_var ->> 'variant_size', ''));
      if v_var_size = '' then
        raise exception 'variant_size cannot be empty' using errcode = '22023';
      end if;
      v_var_sku := btrim(coalesce(v_var ->> 'variant_sku', v_sku));
      v_var_price := coalesce(nullif(v_var ->> 'retail_price', '')::numeric, 0);
      v_var_purchase_provided := (v_var ? 'purchase_price');
      v_var_purchase := nullif(btrim(coalesce(v_var ->> 'purchase_price', '')), '')::numeric;
      v_var_stock_provided := (v_var ? 'stock_qty') and nullif(btrim(coalesce(v_var ->> 'stock_qty', '')), '') is not null;
      v_var_stock := case when v_var_stock_provided then (v_var ->> 'stock_qty')::integer else null end;
      v_var_archived := coalesce((v_var ->> 'is_archived')::boolean, false);
      v_var_len_mode := case when (v_var ->> 'length_mode') = 'adjustable' then 'adjustable' else 'fixed' end;
      v_var_base_len := nullif(v_var ->> 'base_length_cm', '')::numeric;
      v_var_ext := nullif(v_var ->> 'extender_cm', '')::numeric;

      if v_var_price < 0 or (v_var_stock is not null and v_var_stock < 0) then
        raise exception 'negative price or stock for variant %', v_var_size using errcode = '22023';
      end if;

      v_var_id := null;
      v_existing_stock := null;
      v_existing_reserved := 0;

      if coalesce(v_var ->> 'id', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
        select id, coalesce(stock_qty, 0), coalesce(reserved_qty, 0)
        into v_var_id, v_existing_stock, v_existing_reserved
        from public.product_variants
        where id = (v_var ->> 'id')::uuid
          and product_id = v_product_id;
      end if;

      if v_var_id is null then
        select id, coalesce(stock_qty, 0), coalesce(reserved_qty, 0)
        into v_var_id, v_existing_stock, v_existing_reserved
        from public.product_variants
        where product_id = v_product_id
          and lower(btrim(variant_size)) = lower(v_var_size)
        limit 1;
      end if;

      if v_var_id is not null then
        -- Preserve authoritative DB stock_qty when caller omitted it (unchanged stock)
        if v_var_stock is null then
          v_var_stock := coalesce(v_existing_stock, 0);
        end if;

        -- Reject invalid stock reduction below server-authoritative reserved_qty
        if v_var_stock < coalesce(v_existing_reserved, 0) then
          raise exception 'stock_below_reserved: stock_qty (%) cannot be less than reserved_qty (%) for variant %',
            v_var_stock, coalesce(v_existing_reserved, 0), v_var_size
            using errcode = '22023';
        end if;

        -- Preserve UUID and authoritative reserved_qty (NEVER overwritten from client)
        update public.product_variants
        set
          variant_size = v_var_size,
          variant_sku = v_var_sku,
          retail_price = v_var_price,
          purchase_price = case when v_var_purchase_provided then v_var_purchase else purchase_price end,
          stock_qty = v_var_stock,
          is_archived = v_var_archived,
          length_mode = v_var_len_mode,
          base_length_cm = v_var_base_len,
          extender_cm = v_var_ext
        where id = v_var_id;

        v_kept_ids := array_append(v_kept_ids, v_var_id);
        if v_var_archived then
          v_archived_ids := array_append(v_archived_ids, v_var_id);
        end if;
      else
        insert into public.product_variants (
          product_id,
          variant_size,
          variant_sku,
          retail_price,
          purchase_price,
          stock_qty,
          reserved_qty,
          is_archived,
          length_mode,
          base_length_cm,
          extender_cm
        )
        values (
          v_product_id,
          v_var_size,
          v_var_sku,
          v_var_price,
          v_var_purchase,
          coalesce(v_var_stock, 0),
          0,
          v_var_archived,
          v_var_len_mode,
          v_var_base_len,
          v_var_ext
        )
        returning id into v_var_id;

        v_kept_ids := array_append(v_kept_ids, v_var_id);
        if v_var_archived then
          v_archived_ids := array_append(v_archived_ids, v_var_id);
        end if;
      end if;
    end loop;

    -- Omitted variants: NEVER delete and NEVER mutate stock_qty or reserved_qty.
    -- Archive them cleanly (`is_archived = true`) to preserve UUIDs, historical orders,
    -- reservations, and physical stock counts.
    for v_obsolete in
      select id
      from public.product_variants
      where product_id = v_product_id
        and not (id = any(v_kept_ids))
    loop
      update public.product_variants
      set is_archived = true
      where id = v_obsolete.id;
      v_archived_ids := array_append(v_archived_ids, v_obsolete.id);
    end loop;
  end if;

  -- When publishing, atomically clear any pending draft revision for this product
  if v_pub_status = 'published' then
    delete from public.product_draft_revisions where product_id = v_product_id;
  end if;

  select to_jsonb(p.*) into v_saved_product
  from public.products p
  where p.id = v_product_id;

  select coalesce(jsonb_agg(to_jsonb(v.*) order by v.variant_size), '[]'::jsonb)
  into v_saved_variants
  from public.product_variants v
  where v.product_id = v_product_id;

  return jsonb_build_object(
    'product', v_saved_product,
    'product_id', v_product_id,
    'publication_status', v_pub_status,
    'legacy_ar_exempt', v_next_legacy_exempt,
    'version', v_saved_version,
    'updated_at', v_saved_updated_at,
    'variants', v_saved_variants,
    'archived_variant_ids', to_jsonb(v_archived_ids),
    'protected_variant_ids', to_jsonb(v_archived_ids)
  );
end;
$$;

revoke all on function public.save_product_with_variants_v9(jsonb, jsonb, jsonb, boolean, integer) from public, anon, authenticated;
grant execute on function public.save_product_with_variants_v9(jsonb, jsonb, jsonb, boolean, integer) to service_role;

-- 11. Atomic staff RPC for pending draft revisions of published products (V9.1.2)
--     Protects BOTH the underlying published product (`base_version`) AND any concurrent
--     draft revision (`revision_version`) with row locks (`FOR UPDATE`) and exact version checks.
drop function if exists public.save_product_draft_revision_v9(uuid, integer, integer, jsonb, text);

create or replace function public.save_product_draft_revision_v9(
  p_product_id uuid,
  p_base_version integer default null,
  p_expected_revision_version integer default null,
  p_revision_payload jsonb default '{}'::jsonb,
  p_updated_by text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_prod_version integer;
  v_prod_updated_at timestamptz;
  v_prod_pub_status text;
  v_rev_exists boolean := false;
  v_rev_version integer;
  v_saved_rev_version integer;
  v_saved_rev_updated_at timestamptz;
begin
  select coalesce(version, 1), updated_at, publication_status
  into v_prod_version, v_prod_updated_at, v_prod_pub_status
  from public.products
  where id = p_product_id
  for update;

  if v_prod_pub_status is null then
    raise exception 'product not found: %', p_product_id using errcode = 'P0002';
  end if;

  if v_prod_pub_status <> 'published' then
    raise exception 'product % is not published; save directly as draft', p_product_id using errcode = '22023';
  end if;

  if p_base_version is not null and v_prod_version <> p_base_version then
    raise exception 'conflict: published product % was modified by another session (expected version %, current version %)',
      p_product_id, p_base_version, v_prod_version
      using errcode = '40001';
  end if;

  select true, coalesce(revision_version, 1)
  into v_rev_exists, v_rev_version
  from public.product_draft_revisions
  where product_id = p_product_id
  for update;

  if coalesce(v_rev_exists, false) then
    if p_expected_revision_version is null or v_rev_version <> p_expected_revision_version then
      raise exception 'revision_conflict: draft revision for product % was modified by another session (expected %, current %)',
        p_product_id, p_expected_revision_version, v_rev_version
        using errcode = '40001';
    end if;

    update public.product_draft_revisions
    set
      base_updated_at = v_prod_updated_at,
      base_version = v_prod_version,
      revision_version = v_rev_version + 1,
      revision_payload = coalesce(p_revision_payload, '{}'::jsonb),
      updated_by = nullif(btrim(coalesce(p_updated_by, '')), ''),
      updated_at = now()
    where product_id = p_product_id
    returning revision_version, updated_at into v_saved_rev_version, v_saved_rev_updated_at;
  else
    if p_expected_revision_version is not null and p_expected_revision_version > 0 then
      raise exception 'revision_conflict: expected draft revision % no longer exists for product %',
        p_expected_revision_version, p_product_id
        using errcode = '40001';
    end if;

    insert into public.product_draft_revisions (
      product_id,
      base_updated_at,
      base_version,
      revision_version,
      revision_payload,
      updated_by,
      created_at,
      updated_at
    )
    values (
      p_product_id,
      v_prod_updated_at,
      v_prod_version,
      1,
      coalesce(p_revision_payload, '{}'::jsonb),
      nullif(btrim(coalesce(p_updated_by, '')), ''),
      now(),
      now()
    )
    returning revision_version, updated_at into v_saved_rev_version, v_saved_rev_updated_at;
  end if;

  return jsonb_build_object(
    'product_id', p_product_id,
    'base_version', v_prod_version,
    'base_updated_at', v_prod_updated_at,
    'revision_version', v_saved_rev_version,
    'updated_at', v_saved_rev_updated_at
  );
end;
$$;

revoke all on function public.save_product_draft_revision_v9(uuid, integer, integer, jsonb, text) from public, anon, authenticated;
grant execute on function public.save_product_draft_revision_v9(uuid, integer, integer, jsonb, text) to service_role;

commit;
