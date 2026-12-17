import { useEffect, useState, useCallback } from 'react';
import { supabase } from '../lib/supabase';

export interface CatalogVariant {
  variant_id: string;
  variant_size: string;
  variant_sku?: string | null;
  retail_price: number;
  available_qty: number;
}

export interface CatalogProduct {
  product_id: string;
  our_sku: string;
  category: string;
  name_ru: string;
  name_ua: string;
  material: string | null;
  material_ua?: string | null;
  coating: string | null;
  coating_ua?: string | null;
  insert_stone: string | null;
  insert_stone_ua?: string | null;
  description_ru?: string | null;
  description_ua?: string | null;
  width_mm: number | null;
  height_mm: number | null;
  weight_g: number | null;
  catalog_image_url: string | null;
  tryon_sprite_url: string | null;
  anchor_x: number;
  anchor_y: number;
  default_scale: number;
  base_angle_deg: number;
  fit_offset_x?: number | null;
  fit_offset_y?: number | null;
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
      if (!map.has(row.product_id)) {
        map.set(row.product_id, {
          product_id: row.product_id,
          our_sku: row.our_sku,
          category: row.category,
          name_ru: row.name_ru,
          name_ua: row.name_ua,
          material: row.material ?? null,
          material_ua: row.material_ua ?? null,
          coating: row.coating ?? null,
          coating_ua: row.coating_ua ?? null,
          insert_stone: row.insert_stone ?? null,
          insert_stone_ua: row.insert_stone_ua ?? null,
          description_ru: row.description_ru ?? null,
          description_ua: row.description_ua ?? null,
          width_mm: row.width_mm ?? null,
          height_mm: row.height_mm ?? null,
          weight_g: row.weight_g ?? null,
          catalog_image_url: row.catalog_image_url,
          tryon_sprite_url: row.tryon_sprite_url,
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
        });
      }
    }

    setProducts(Array.from(map.values()));
    setLoading(false);
  }, [category]);

  useEffect(() => {
    void fetchCatalog();
  }, [fetchCatalog]);

  return { products, loading, refreshCatalog: fetchCatalog };
}
