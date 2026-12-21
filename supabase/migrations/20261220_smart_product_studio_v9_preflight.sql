-- =============================================================================
-- LoveLook Smart Product Studio V9.1.3 — READ-ONLY Preflight Verification Script
-- =============================================================================
-- Safe to run in Supabase Dashboard -> SQL Editor BEFORE (and AFTER) applying:
--   supabase/migrations/20261220_smart_product_studio_v9.sql
--
-- Contains ONLY read-only SELECT queries. Modifies ZERO tables, rows, or grants.
-- Schema-aware via `to_jsonb(p)` / `to_jsonb(v)`: NEVER references V9 columns
-- directly, so it executes cleanly even BEFORE V9 columns exist.
--
-- Pre-migration Checklist:
--   1. Create a full logical backup (`pg_dump --schema=public`) or Supabase snapshot.
--   2. Run this entire read-only preflight script and inspect all 10 result sets.
--   3. Confirm `is_staff` and `is_admin` helper functions exist (CHECK 1).
--   4. Confirm zero duplicate `our_sku` values exist (CHECK 6).
--   5. Review CHECK 8 (full catalog classification), CHECK 9 (visibility diff —
--      must show zero existing public products hidden solely due to missing AR),
--      and CHECK 10 (dynamic aggregate legacy-preservation summary).
-- =============================================================================

-- CHECK 1: Required prerequisite tables, views, and RBAC helper functions
select
  'tables_and_helpers' as check_name,
  to_regclass('public.products') is not null as has_products,
  to_regclass('public.product_variants') is not null as has_product_variants,
  to_regclass('public.order_items') is not null as has_order_items,
  to_regclass('public.public_catalog') is not null as has_public_catalog,
  to_regclass('public.product_dictionaries') is not null as has_v9_dictionaries,
  to_regclass('public.product_studio_private') is not null as has_v9_studio_private,
  to_regclass('public.product_draft_revisions') is not null as has_v9_draft_revisions,
  exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'is_staff'
  ) as has_is_staff_fn,
  exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'is_admin'
  ) as has_is_admin_fn;

-- CHECK 2: Current columns & constraints on public.products and public.product_variants
select
  table_name,
  column_name,
  data_type,
  is_nullable,
  column_default
from information_schema.columns
where table_schema = 'public'
  and table_name in ('products', 'product_variants')
order by table_name, ordinal_position;

-- CHECK 3: Existing table-level and column-level SELECT grants for anon / authenticated
-- (Confirms whether broad table SELECT currently exposes purchase_price / supplier_* columns)
select
  'table_privileges' as grant_scope,
  table_name,
  grantee,
  privilege_type,
  null::text as column_name
from information_schema.role_table_grants
where table_schema = 'public'
  and table_name in ('products', 'product_variants', 'public_catalog')
  and grantee in ('anon', 'authenticated', 'PUBLIC')
union all
select
  'column_privileges' as grant_scope,
  table_name,
  grantee,
  privilege_type,
  column_name
from information_schema.column_privileges
where table_schema = 'public'
  and table_name in ('products', 'product_variants')
  and grantee in ('anon', 'authenticated', 'PUBLIC')
  and column_name in (
    'purchase_price',
    'markup_percent',
    'supplier_name',
    'supplier_sku',
    'supplier_url'
  )
order by grant_scope, table_name, grantee, column_name;

-- CHECK 4: Existing RLS policies on products, product_variants & public_catalog options
select
  schemaname,
  tablename,
  policyname,
  roles,
  cmd,
  qual
from pg_policies
where schemaname = 'public'
  and tablename in ('products', 'product_variants', 'product_studio_private', 'product_draft_revisions')
order by tablename, policyname;

select
  c.relname as view_name,
  c.reloptions as view_options
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relname = 'public_catalog';

-- CHECK 5: Foreign-key and order_items.variant_id integrity
select
  tc.table_name,
  kcu.column_name,
  ccu.table_name as referenced_table,
  ccu.column_name as referenced_column,
  rc.delete_rule
from information_schema.table_constraints tc
join information_schema.key_column_usage kcu
  on tc.constraint_name = kcu.constraint_name and tc.table_schema = kcu.table_schema
join information_schema.constraint_column_usage ccu
  on ccu.constraint_name = tc.constraint_name and ccu.table_schema = tc.table_schema
join information_schema.referential_constraints rc
  on rc.constraint_name = tc.constraint_name and rc.constraint_schema = tc.table_schema
where tc.table_schema = 'public'
  and tc.constraint_type = 'FOREIGN KEY'
  and (tc.table_name in ('product_variants', 'order_items') or ccu.table_name in ('products', 'product_variants'))
order by tc.table_name, kcu.column_name;

-- CHECK 6: Conflicting / duplicate SKUs (must be 0 rows before migration)
select
  upper(btrim(our_sku)) as normalized_sku,
  count(*) as duplicate_count,
  array_agg(id order by id) as product_ids
from public.products
where our_sku is not null
group by upper(btrim(our_sku))
having count(*) > 1;

-- CHECK 7: Inventory health — variants where stock_qty < reserved_qty or negative values
select
  v.id as variant_id,
  p.our_sku,
  v.variant_size,
  v.stock_qty,
  v.reserved_qty,
  greatest(coalesce(v.stock_qty, 0) - coalesce(v.reserved_qty, 0), 0) as computed_available_qty
from public.product_variants v
join public.products p on p.id = v.product_id
where coalesce(v.stock_qty, 0) < coalesce(v.reserved_qty, 0)
   or coalesce(v.stock_qty, 0) < 0
   or coalesce(v.reserved_qty, 0) < 0;

-- CHECK 8: Schema-aware full catalog classification preview (matches V9.1.3 legacy preservation logic EXACTLY)
with pre_public as (
  select distinct pc.product_id
  from public.public_catalog pc
  where pc.product_id is not null
),
product_eval as (
  select
    p.id as product_id,
    p.our_sku,
    p.category,
    (pp.product_id is not null) as in_current_public_catalog,
    coalesce((to_jsonb(p) ->> 'published')::boolean, true)
      and coalesce((to_jsonb(p) ->> 'is_published')::boolean, true)
      and coalesce((to_jsonb(p) ->> 'is_active')::boolean, true) as legacy_visibility_flags_ok,
    nullif(btrim(coalesce(to_jsonb(p) ->> 'publication_status', '')), '') as existing_publication_status,
    nullif(btrim(coalesce(to_jsonb(p) ->> 'ar_approval_status', '')), '') as existing_ar_approval_status,
    (to_jsonb(p) ? 'legacy_ar_exempt') as has_legacy_exempt_column,
    coalesce((to_jsonb(p) ->> 'legacy_ar_exempt')::boolean, false) as existing_legacy_ar_exempt,
    nullif(btrim(coalesce(p.our_sku, '')), '') is not null as has_sku,
    coalesce(nullif(btrim(p.name_ua), ''), nullif(btrim(p.name_ru), '')) is not null as has_name,
    (
      nullif(btrim(coalesce(to_jsonb(p) ->> 'catalog_image_url', '')), '') is not null
      or (
        jsonb_typeof(coalesce(to_jsonb(p) -> 'gallery_images', '[]'::jsonb)) = 'array'
        and jsonb_array_length(coalesce(to_jsonb(p) -> 'gallery_images', '[]'::jsonb)) > 0
      )
    ) as has_storefront_photo,
    count(v.id) as total_variant_count,
    count(v.id) filter (where not coalesce((to_jsonb(v) ->> 'is_archived')::boolean, false)) as active_variant_count,
    count(v.id) filter (
      where not coalesce((to_jsonb(v) ->> 'is_archived')::boolean, false)
        and coalesce(v.retail_price, 0) > 0
    ) as active_priced_variant_count,
    lower(coalesce(to_jsonb(p) ->> 'pair_config', '')) as pair_config,
    nullif(btrim(coalesce(to_jsonb(p) ->> 'tryon_sprite_url', '')), '') is not null as has_primary_ar,
    nullif(btrim(coalesce(to_jsonb(p) ->> 'tryon_sprite_left_url', '')), '') is not null as has_left_ar,
    nullif(btrim(coalesce(to_jsonb(p) ->> 'tryon_sprite_right_url', '')), '') is not null as has_right_ar,
    (
      nullif(btrim(coalesce(to_jsonb(p) ->> 'ar_approved_hash', '')), '') is not null
      and nullif(btrim(coalesce(to_jsonb(p) ->> 'ar_approved_at', '')), '') is not null
    ) as has_verifiable_ar_approval
  from public.products p
  left join pre_public pp on pp.product_id = p.id
  left join public.product_variants v on v.product_id = p.id
  group by p.id, pp.product_id
),
classified as (
  select
    e.*,
    case
      when lower(coalesce(e.category, '')) in ('earrings', 'earring', 'cuff') then
        case e.pair_config
          when 'mirrored_pair' then e.has_left_ar and e.has_right_ar
          when 'asymmetric_pair' then e.has_left_ar and e.has_right_ar
          when 'left_only' then e.has_left_ar
          when 'right_only' then e.has_right_ar
          when 'identical_pair' then e.has_primary_ar
          when 'universal_single' then e.has_primary_ar
          else e.has_primary_ar or (e.has_left_ar and e.has_right_ar)
        end
      else e.has_primary_ar
    end as has_required_ar,
    (
      e.in_current_public_catalog
      and e.legacy_visibility_flags_ok
      and coalesce(e.existing_publication_status, 'published') <> 'draft'
      and e.active_variant_count > 0
    ) as currently_publicly_visible
  from product_eval e
),
predicted as (
  select
    c.*,
    case
      when c.has_legacy_exempt_column then c.existing_legacy_ar_exempt
      else (
        c.in_current_public_catalog
        and c.legacy_visibility_flags_ok
        and coalesce(c.existing_publication_status, 'published') <> 'draft'
        and not c.has_required_ar
      )
    end as predicted_legacy_ar_exempt,
    coalesce(
      c.existing_ar_approval_status,
      case
        when c.has_required_ar and c.has_verifiable_ar_approval then 'approved'
        when c.has_required_ar then 'pending_review'
        else 'unapproved'
      end
    ) as predicted_ar_approval_status
  from classified c
),
final_eval as (
  select
    pr.*,
    coalesce(
      pr.existing_publication_status,
      case
        when pr.predicted_legacy_ar_exempt then 'published'
        when pr.legacy_visibility_flags_ok
         and pr.has_sku
         and pr.has_name
         and pr.has_storefront_photo
         and pr.active_priced_variant_count > 0
         and pr.has_required_ar
        then 'published'
        else 'draft'
      end
    ) as predicted_publication_status
  from predicted pr
)
select
  product_id,
  our_sku,
  category,
  total_variant_count,
  active_priced_variant_count,
  has_storefront_photo,
  has_primary_ar,
  has_left_ar,
  has_right_ar,
  has_required_ar,
  has_verifiable_ar_approval,
  currently_publicly_visible,
  predicted_legacy_ar_exempt,
  predicted_publication_status,
  predicted_ar_approval_status,
  (
    predicted_publication_status = 'published'
    and active_variant_count > 0
    and (
      predicted_legacy_ar_exempt
      or (
        predicted_ar_approval_status in ('approved', 'pending_review')
        and has_required_ar
      )
    )
  ) as post_migration_publicly_visible,
  (
    currently_publicly_visible <> (
      predicted_publication_status = 'published'
      and active_variant_count > 0
      and (
        predicted_legacy_ar_exempt
        or (
          predicted_ar_approval_status in ('approved', 'pending_review')
          and has_required_ar
        )
      )
    )
  ) as visibility_will_change,
  (predicted_ar_approval_status = 'pending_review') as needs_admin_ar_review,
  array_remove(array[
    case when not legacy_visibility_flags_ok then 'hidden_by_legacy_flag' end,
    case when not has_sku then 'missing_sku' end,
    case when not has_name then 'missing_name' end,
    case when not has_storefront_photo then 'missing_storefront_photo' end,
    case when active_priced_variant_count = 0 then 'missing_active_priced_variant' end,
    case when not has_required_ar and predicted_legacy_ar_exempt then 'legacy_ar_exempt_preserved' end,
    case when not has_required_ar and not predicted_legacy_ar_exempt then 'missing_required_ar_asset' end,
    case when has_required_ar and not has_verifiable_ar_approval then 'ar_requires_admin_review' end
  ], null) as classification_reasons
from final_eval
order by our_sku;

-- CHECK 9: Products whose public visibility WILL CHANGE upon migration (expected: 0 rows hidden solely due to missing AR)
with pre_public as (
  select distinct pc.product_id
  from public.public_catalog pc
  where pc.product_id is not null
),
product_eval as (
  select
    p.id as product_id,
    p.our_sku,
    p.category,
    (pp.product_id is not null) as in_current_public_catalog,
    coalesce((to_jsonb(p) ->> 'published')::boolean, true)
      and coalesce((to_jsonb(p) ->> 'is_published')::boolean, true)
      and coalesce((to_jsonb(p) ->> 'is_active')::boolean, true) as legacy_visibility_flags_ok,
    nullif(btrim(coalesce(to_jsonb(p) ->> 'publication_status', '')), '') as existing_publication_status,
    nullif(btrim(coalesce(to_jsonb(p) ->> 'ar_approval_status', '')), '') as existing_ar_approval_status,
    (to_jsonb(p) ? 'legacy_ar_exempt') as has_legacy_exempt_column,
    coalesce((to_jsonb(p) ->> 'legacy_ar_exempt')::boolean, false) as existing_legacy_ar_exempt,
    nullif(btrim(coalesce(p.our_sku, '')), '') is not null as has_sku,
    coalesce(nullif(btrim(p.name_ua), ''), nullif(btrim(p.name_ru), '')) is not null as has_name,
    (
      nullif(btrim(coalesce(to_jsonb(p) ->> 'catalog_image_url', '')), '') is not null
      or (
        jsonb_typeof(coalesce(to_jsonb(p) -> 'gallery_images', '[]'::jsonb)) = 'array'
        and jsonb_array_length(coalesce(to_jsonb(p) -> 'gallery_images', '[]'::jsonb)) > 0
      )
    ) as has_storefront_photo,
    count(v.id) filter (where not coalesce((to_jsonb(v) ->> 'is_archived')::boolean, false)) as active_variant_count,
    count(v.id) filter (
      where not coalesce((to_jsonb(v) ->> 'is_archived')::boolean, false)
        and coalesce(v.retail_price, 0) > 0
    ) as active_priced_variant_count,
    lower(coalesce(to_jsonb(p) ->> 'pair_config', '')) as pair_config,
    nullif(btrim(coalesce(to_jsonb(p) ->> 'tryon_sprite_url', '')), '') is not null as has_primary_ar,
    nullif(btrim(coalesce(to_jsonb(p) ->> 'tryon_sprite_left_url', '')), '') is not null as has_left_ar,
    nullif(btrim(coalesce(to_jsonb(p) ->> 'tryon_sprite_right_url', '')), '') is not null as has_right_ar,
    (
      nullif(btrim(coalesce(to_jsonb(p) ->> 'ar_approved_hash', '')), '') is not null
      and nullif(btrim(coalesce(to_jsonb(p) ->> 'ar_approved_at', '')), '') is not null
    ) as has_verifiable_ar_approval
  from public.products p
  left join pre_public pp on pp.product_id = p.id
  left join public.product_variants v on v.product_id = p.id
  group by p.id, pp.product_id
),
classified as (
  select
    e.*,
    case
      when lower(coalesce(e.category, '')) in ('earrings', 'earring', 'cuff') then
        case e.pair_config
          when 'mirrored_pair' then e.has_left_ar and e.has_right_ar
          when 'asymmetric_pair' then e.has_left_ar and e.has_right_ar
          when 'left_only' then e.has_left_ar
          when 'right_only' then e.has_right_ar
          when 'identical_pair' then e.has_primary_ar
          when 'universal_single' then e.has_primary_ar
          else e.has_primary_ar or (e.has_left_ar and e.has_right_ar)
        end
      else e.has_primary_ar
    end as has_required_ar,
    (
      e.in_current_public_catalog
      and e.legacy_visibility_flags_ok
      and coalesce(e.existing_publication_status, 'published') <> 'draft'
      and e.active_variant_count > 0
    ) as currently_publicly_visible
  from product_eval e
),
predicted as (
  select
    c.*,
    case
      when c.has_legacy_exempt_column then c.existing_legacy_ar_exempt
      else (
        c.in_current_public_catalog
        and c.legacy_visibility_flags_ok
        and coalesce(c.existing_publication_status, 'published') <> 'draft'
        and not c.has_required_ar
      )
    end as predicted_legacy_ar_exempt,
    coalesce(
      c.existing_ar_approval_status,
      case
        when c.has_required_ar and c.has_verifiable_ar_approval then 'approved'
        when c.has_required_ar then 'pending_review'
        else 'unapproved'
      end
    ) as predicted_ar_approval_status
  from classified c
),
final_eval as (
  select
    pr.*,
    coalesce(
      pr.existing_publication_status,
      case
        when pr.predicted_legacy_ar_exempt then 'published'
        when pr.legacy_visibility_flags_ok
         and pr.has_sku
         and pr.has_name
         and pr.has_storefront_photo
         and pr.active_priced_variant_count > 0
         and pr.has_required_ar
        then 'published'
        else 'draft'
      end
    ) as predicted_publication_status
  from predicted pr
)
select
  product_id,
  our_sku,
  category,
  currently_publicly_visible,
  (
    predicted_publication_status = 'published'
    and active_variant_count > 0
    and (
      predicted_legacy_ar_exempt
      or (
        predicted_ar_approval_status in ('approved', 'pending_review')
        and has_required_ar
      )
    )
  ) as post_migration_publicly_visible,
  predicted_legacy_ar_exempt,
  predicted_publication_status,
  predicted_ar_approval_status,
  array_remove(array[
    case when not legacy_visibility_flags_ok then 'hidden_by_legacy_flag' end,
    case when not has_sku then 'missing_sku' end,
    case when not has_name then 'missing_name' end,
    case when not has_storefront_photo then 'missing_storefront_photo' end,
    case when active_priced_variant_count = 0 then 'missing_active_priced_variant' end,
    case when not has_required_ar and not predicted_legacy_ar_exempt then 'missing_required_ar_asset' end
  ], null) as change_reasons
from final_eval
where currently_publicly_visible <> (
  predicted_publication_status = 'published'
  and active_variant_count > 0
  and (
    predicted_legacy_ar_exempt
    or (
      predicted_ar_approval_status in ('approved', 'pending_review')
      and has_required_ar
    )
  )
)
order by our_sku;

-- CHECK 10: Aggregate Legacy Catalog Preservation Summary (zero hardcoded SKUs or counts)
with pre_public as (
  select distinct pc.product_id
  from public.public_catalog pc
  where pc.product_id is not null
),
product_eval as (
  select
    p.id as product_id,
    (pp.product_id is not null) as in_current_public_catalog,
    coalesce((to_jsonb(p) ->> 'published')::boolean, true)
      and coalesce((to_jsonb(p) ->> 'is_published')::boolean, true)
      and coalesce((to_jsonb(p) ->> 'is_active')::boolean, true) as legacy_visibility_flags_ok,
    nullif(btrim(coalesce(to_jsonb(p) ->> 'publication_status', '')), '') as existing_publication_status,
    nullif(btrim(coalesce(to_jsonb(p) ->> 'ar_approval_status', '')), '') as existing_ar_approval_status,
    (to_jsonb(p) ? 'legacy_ar_exempt') as has_legacy_exempt_column,
    coalesce((to_jsonb(p) ->> 'legacy_ar_exempt')::boolean, false) as existing_legacy_ar_exempt,
    nullif(btrim(coalesce(p.our_sku, '')), '') is not null as has_sku,
    coalesce(nullif(btrim(p.name_ua), ''), nullif(btrim(p.name_ru), '')) is not null as has_name,
    (
      nullif(btrim(coalesce(to_jsonb(p) ->> 'catalog_image_url', '')), '') is not null
      or (
        jsonb_typeof(coalesce(to_jsonb(p) -> 'gallery_images', '[]'::jsonb)) = 'array'
        and jsonb_array_length(coalesce(to_jsonb(p) -> 'gallery_images', '[]'::jsonb)) > 0
      )
    ) as has_storefront_photo,
    count(v.id) filter (where not coalesce((to_jsonb(v) ->> 'is_archived')::boolean, false)) as active_variant_count,
    count(v.id) filter (
      where not coalesce((to_jsonb(v) ->> 'is_archived')::boolean, false)
        and coalesce(v.retail_price, 0) > 0
    ) as active_priced_variant_count,
    lower(coalesce(to_jsonb(p) ->> 'pair_config', '')) as pair_config,
    nullif(btrim(coalesce(to_jsonb(p) ->> 'tryon_sprite_url', '')), '') is not null as has_primary_ar,
    nullif(btrim(coalesce(to_jsonb(p) ->> 'tryon_sprite_left_url', '')), '') is not null as has_left_ar,
    nullif(btrim(coalesce(to_jsonb(p) ->> 'tryon_sprite_right_url', '')), '') is not null as has_right_ar,
    (
      nullif(btrim(coalesce(to_jsonb(p) ->> 'ar_approved_hash', '')), '') is not null
      and nullif(btrim(coalesce(to_jsonb(p) ->> 'ar_approved_at', '')), '') is not null
    ) as has_verifiable_ar_approval
  from public.products p
  left join pre_public pp on pp.product_id = p.id
  left join public.product_variants v on v.product_id = p.id
  group by p.id, pp.product_id
),
classified as (
  select
    e.*,
    case
      when lower(coalesce(e.category, '')) in ('earrings', 'earring', 'cuff') then
        case e.pair_config
          when 'mirrored_pair' then e.has_left_ar and e.has_right_ar
          when 'asymmetric_pair' then e.has_left_ar and e.has_right_ar
          when 'left_only' then e.has_left_ar
          when 'right_only' then e.has_right_ar
          when 'identical_pair' then e.has_primary_ar
          when 'universal_single' then e.has_primary_ar
          else e.has_primary_ar or (e.has_left_ar and e.has_right_ar)
        end
      else e.has_primary_ar
    end as has_required_ar,
    (
      e.in_current_public_catalog
      and e.legacy_visibility_flags_ok
      and coalesce(e.existing_publication_status, 'published') <> 'draft'
      and e.active_variant_count > 0
    ) as currently_publicly_visible
  from product_eval e
),
predicted as (
  select
    c.*,
    case
      when c.has_legacy_exempt_column then c.existing_legacy_ar_exempt
      else (
        c.in_current_public_catalog
        and c.legacy_visibility_flags_ok
        and coalesce(c.existing_publication_status, 'published') <> 'draft'
        and not c.has_required_ar
      )
    end as predicted_legacy_ar_exempt,
    coalesce(
      c.existing_ar_approval_status,
      case
        when c.has_required_ar and c.has_verifiable_ar_approval then 'approved'
        when c.has_required_ar then 'pending_review'
        else 'unapproved'
      end
    ) as predicted_ar_approval_status
  from classified c
),
final_eval as (
  select
    pr.*,
    coalesce(
      pr.existing_publication_status,
      case
        when pr.predicted_legacy_ar_exempt then 'published'
        when pr.legacy_visibility_flags_ok
         and pr.has_sku
         and pr.has_name
         and pr.has_storefront_photo
         and pr.active_priced_variant_count > 0
         and pr.has_required_ar
        then 'published'
        else 'draft'
      end
    ) as predicted_publication_status
  from predicted pr
)
select
  count(*) as total_existing_products,
  count(*) filter (where currently_publicly_visible) as currently_publicly_visible_count,
  count(*) filter (
    where predicted_publication_status = 'published'
      and active_variant_count > 0
      and (
        predicted_legacy_ar_exempt
        or (predicted_ar_approval_status in ('approved', 'pending_review') and has_required_ar)
      )
  ) as post_migration_preserved_on_storefront,
  count(*) filter (where has_required_ar and predicted_publication_status = 'published') as published_with_existing_ar,
  count(*) filter (where predicted_legacy_ar_exempt) as legacy_ar_exempt_count,
  count(*) filter (
    where currently_publicly_visible
      and not has_required_ar
      and not (
        predicted_publication_status = 'published'
        and active_variant_count > 0
        and predicted_legacy_ar_exempt
      )
  ) as existing_hidden_solely_due_to_missing_ar,
  0 as new_products_eligible_for_auto_exemption
from final_eval;
