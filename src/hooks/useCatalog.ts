import { useEffect, useState, useCallback } from 'react';
import {
  fetchCloudGalleryManifest,
  getLocalProductGallery,
} from '../lib/productGalleryStore';
import { supabase } from '../lib/supabase';
import { getLocalProductStoneColors } from '../services/catalogTaxonomy';

export interface CatalogVariant {
  variant_id: string;
  variant_size: string;
  variant_sku?: string | null;
  retail_price: number;
  available_qty: number;
  length_mode?: 'fixed' | 'adjustable' | null;
  base_length_cm?: number | null;
  extender_cm?: number | null;
}

export interface CatalogProduct {
  product_id: string;
  our_sku: string;
  category: string;
  subgroup_slug?: string | null;
  subgroup_name_ua?: string | null;
  subgroup_name_ru?: string | null;
  name_ru: string;
  name_ua: string;
  material: string | null;
  material_ua?: string | null;
  coating: string | null;
  coating_ua?: string | null;
  insert_stone: string | null;
  insert_stone_ua?: string | null;
  stone_colors?: string[] | null;
  description_ru?: string | null;
  description_ua?: string | null;
  clasp_type?: string | null;
  width_mm: number | null;
  height_mm: number | null;
  base_length_cm?: number | null;
  weight_g: number | null;
  catalog_image_url: string | null;
  tryon_sprite_url: string | null;
  gallery_images?: string[] | null;
  anchor_x: number;
  anchor_y: number;
  default_scale: number;
  base_angle_deg: number;
  fit_offset_x?: number | null;
  fit_offset_y?: number | null;
  publication_status?: 'draft' | 'published' | null;
  construction_type_id?: string | null;
  construction_type_ua?: string | null;
  construction_type_ru?: string | null;
  fastening_type_id?: string | null;
  fastening_type_ua?: string | null;
  fastening_type_ru?: string | null;
  pair_config?: string | null;
  ar_calibration?: Record<string, unknown>;
  ring_size_mode?: string | null;
  ring_sizing_standard?: string | null;
  ring_min_diameter_mm?: number | null;
  ring_max_diameter_mm?: number | null;
  length_adjust_mode?: string | null;
  min_length_cm?: number | null;
  max_length_cm?: number | null;
  fastening_positions_cm?: number[] | null;
  tryon_sprite_left_url?: string | null;
  tryon_sprite_right_url?: string | null;
  legacy_ar_exempt?: boolean | null;
  variants: CatalogVariant[];
}

export function useCatalog(category?: string) {
  const [products, setProducts] = useState<CatalogProduct[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchCatalog = useCallback(async () => {
    setLoading(true);
    let query = supabase.from('public_catalog').select('*');
    if (category && category !== 'all') {
      query = query.eq('category', category);
    }

    const { data, error } = await query;
    if (error) {
      console.error('Ошибка загрузки каталога:', error);
      setLoading(false);
      return;
    }

    // Группируем строки view по product_id
    const map = new Map<string, CatalogProduct>();
    for (const row of data || []) {
      if (row.publication_status === 'draft') {
        continue;
      }
      if (!map.has(row.product_id)) {
        map.set(row.product_id, {
          product_id: row.product_id,
          our_sku: row.our_sku,
          category: row.category,
          subgroup_slug: row.subgroup_slug ?? null,
          subgroup_name_ua: row.subgroup_name_ua ?? null,
          subgroup_name_ru: row.subgroup_name_ru ?? null,
          name_ru: row.name_ru,
          name_ua: row.name_ua,
          material: row.material ?? null,
          material_ua: row.material_ua ?? null,
          coating: row.coating ?? null,
          coating_ua: row.coating_ua ?? null,
          insert_stone: row.insert_stone ?? null,
          insert_stone_ua: row.insert_stone_ua ?? null,
          stone_colors: Array.isArray(row.stone_colors)
            ? (row.stone_colors as unknown[])
                .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
                .map((s) => s.trim().toLowerCase())
            : null,
          description_ru: row.description_ru ?? null,
          description_ua: row.description_ua ?? null,
          clasp_type: row.clasp_type ?? null,
          width_mm: row.width_mm ?? null,
          height_mm: row.height_mm ?? null,
          base_length_cm:
            row.base_length_cm !== undefined && row.base_length_cm !== null
              ? Number(row.base_length_cm)
              : null,
          weight_g: row.weight_g ?? null,
          catalog_image_url: row.catalog_image_url,
          tryon_sprite_url: row.tryon_sprite_url,
          gallery_images: Array.isArray(row.gallery_images)
            ? (row.gallery_images as unknown[])
                .filter((u): u is string => typeof u === 'string' && u.trim().length > 0)
                .slice(0, 5)
            : null,
          anchor_x: Number(row.anchor_x ?? 0.5),
          anchor_y: Number(row.anchor_y ?? 0.15),
          default_scale: Number(row.default_scale ?? 1),
          base_angle_deg: Number(row.base_angle_deg ?? 0),
          fit_offset_x:
            row.fit_offset_x !== undefined && row.fit_offset_x !== null
              ? Number(row.fit_offset_x)
              : null,
          fit_offset_y:
            row.fit_offset_y !== undefined && row.fit_offset_y !== null
              ? Number(row.fit_offset_y)
              : null,
          publication_status: row.publication_status === 'draft' ? 'draft' : 'published',
          construction_type_id: row.construction_type_id ?? null,
          construction_type_ua: row.construction_type_ua ?? null,
          construction_type_ru: row.construction_type_ru ?? null,
          fastening_type_id: row.fastening_type_id ?? null,
          fastening_type_ua: row.fastening_type_ua ?? null,
          fastening_type_ru: row.fastening_type_ru ?? null,
          pair_config: row.pair_config ?? null,
          ar_calibration: row.ar_calibration ?? undefined,
          ring_size_mode: row.ring_size_mode ?? null,
          ring_sizing_standard: row.ring_sizing_standard ?? null,
          ring_min_diameter_mm:
            row.ring_min_diameter_mm !== undefined && row.ring_min_diameter_mm !== null
              ? Number(row.ring_min_diameter_mm)
              : null,
          ring_max_diameter_mm:
            row.ring_max_diameter_mm !== undefined && row.ring_max_diameter_mm !== null
              ? Number(row.ring_max_diameter_mm)
              : null,
          length_adjust_mode: row.length_adjust_mode ?? null,
          min_length_cm:
            row.min_length_cm !== undefined && row.min_length_cm !== null
              ? Number(row.min_length_cm)
              : null,
          max_length_cm:
            row.max_length_cm !== undefined && row.max_length_cm !== null
              ? Number(row.max_length_cm)
              : null,
          fastening_positions_cm: Array.isArray(row.fastening_positions_cm)
            ? row.fastening_positions_cm.map(Number).filter(Number.isFinite)
            : null,
          tryon_sprite_left_url: row.tryon_sprite_left_url ?? null,
          tryon_sprite_right_url: row.tryon_sprite_right_url ?? null,
          legacy_ar_exempt: Boolean(row.legacy_ar_exempt === true),
          variants: [],
        });
      }
      if (row.variant_id) {
        map.get(row.product_id)!.variants.push({
          variant_id: row.variant_id,
          variant_size: row.variant_size,
          variant_sku: row.variant_sku ?? null,
          retail_price: Number(row.retail_price),
          available_qty: Number(row.available_qty),
          length_mode:
            row.length_mode === 'adjustable' ? 'adjustable' : 'fixed',
          base_length_cm:
            row.base_length_cm !== undefined && row.base_length_cm !== null
              ? Number(row.base_length_cm)
              : null,
          extender_cm:
            row.extender_cm !== undefined && row.extender_cm !== null
              ? Number(row.extender_cm)
              : null,
        });
      }
    }

    const firstRow = (data || [])[0] as Record<string, unknown> | undefined;
    let dbHasGalleryColumn = Boolean(firstRow && 'gallery_images' in firstRow);
    const dbHasStoneColorsColumn = Boolean(firstRow && 'stone_colors' in firstRow);
    const dbHasBaseLengthColumn = Boolean(firstRow && 'base_length_cm' in firstRow);
    if (
      firstRow &&
      (!dbHasGalleryColumn || !dbHasStoneColorsColumn || !dbHasBaseLengthColumn) &&
      map.size > 0
    ) {
      type ExtraMediaRow = {
        id: string;
        gallery_images?: unknown;
        stone_colors?: unknown;
        base_length_cm?: unknown;
      };
      const cols = ['id'];
      if (!dbHasGalleryColumn) cols.push('gallery_images');
      if (!dbHasStoneColorsColumn) cols.push('stone_colors');
      if (!dbHasBaseLengthColumn) cols.push('base_length_cm');
      const firstQuery = await supabase
        .from('products')
        .select(cols.join(', '))
        .in('id', Array.from(map.keys()));
      let extraRows = firstQuery.data as unknown as ExtraMediaRow[] | null;
      let extraErr = firstQuery.error;
      // Fallback if optional columns (stone_colors / base_length_cm) do not exist yet
      if (extraErr && !dbHasGalleryColumn) {
        const retry = await supabase
          .from('products')
          .select('id, gallery_images')
          .in('id', Array.from(map.keys()));
        extraRows = retry.data as unknown as ExtraMediaRow[] | null;
        extraErr = retry.error;
      }
      if (!extraErr && Array.isArray(extraRows)) {
        if (!dbHasGalleryColumn) dbHasGalleryColumn = true;
        for (const m of extraRows) {
          const target = map.get(m.id);
          if (!target) continue;
          if (Array.isArray(m.gallery_images)) {
            target.gallery_images = m.gallery_images
              .filter((u): u is string => typeof u === 'string' && u.trim().length > 0)
              .slice(0, 5);
          }
          if (Array.isArray(m.stone_colors)) {
            target.stone_colors = m.stone_colors
              .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
              .map((s) => s.trim().toLowerCase());
          }
          if (
            m.base_length_cm !== undefined &&
            m.base_length_cm !== null &&
            Number.isFinite(Number(m.base_length_cm))
          ) {
            target.base_length_cm = Number(m.base_length_cm);
          }
        }
      }
    }

    // Apply local cache immediately for any product without DB gallery_images or stone_colors
    const missingGalleryIds: string[] = [];
    for (const item of map.values()) {
      if (!item.gallery_images || item.gallery_images.length === 0) {
        const local = getLocalProductGallery(item.product_id);
        if (local && local.length > 0) {
          item.gallery_images = local;
        }
        if (!dbHasGalleryColumn) {
          missingGalleryIds.push(item.product_id);
        }
      }
      if (!item.stone_colors || item.stone_colors.length === 0) {
        const localColors =
          getLocalProductStoneColors(item.product_id) ??
          getLocalProductStoneColors(`sb_${item.product_id}`);
        if (localColors && localColors.length > 0) {
          item.stone_colors = localColors;
        }
      }
    }

    const initialList = Array.from(map.values());
    setProducts(initialList);
    setLoading(false);

    // Non-blocking cloud manifest hydration when DB lacks gallery_images column
    if (missingGalleryIds.length > 0) {
      void Promise.all(
        missingGalleryIds.map(async (pid) => ({
          pid,
          urls: await fetchCloudGalleryManifest(pid),
        }))
      ).then((results) => {
        const updates = new Map<string, string[]>();
        for (const r of results) {
          if (r.urls && r.urls.length > 0) {
            updates.set(r.pid, r.urls);
          }
        }
        if (updates.size === 0) return;
        setProducts((prev) =>
          prev.map((prod) => {
            const found = updates.get(prod.product_id);
            return found ? { ...prod, gallery_images: found } : prod;
          })
        );
      });
    }
  }, [category]);

  useEffect(() => {
    void fetchCatalog();
  }, [fetchCatalog]);

  return { products, loading, refreshCatalog: fetchCatalog };
}
