begin;
set local lock_timeout = '2s';
create or replace view public.public_catalog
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
  coalesce(v.extender_cm, p.extender_cm) as extender_cm,
  p.ar_calibration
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
notify pgrst, 'reload schema';
commit;
