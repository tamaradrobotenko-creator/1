-- =============================================================================
-- Fix [23505] duplicate key value violates unique constraint "idx_supplier_item"
-- =============================================================================
-- Run in Supabase Dashboard -> SQL Editor.
-- Allows manual products without supplier info (NULL / blank) while enforcing
-- uniqueness only when BOTH supplier_name and supplier_sku are non-empty.
-- =============================================================================

-- 1. Optional diagnostic check
SELECT indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public'
  AND tablename = 'products'
  AND indexname = 'idx_supplier_item';

-- 2. Allow NULLs on optional supplier columns
ALTER TABLE public.products
  ALTER COLUMN supplier_name DROP NOT NULL,
  ALTER COLUMN supplier_sku DROP NOT NULL;

-- 3. Normalize existing empty strings / legacy placeholder pairs to NULL
UPDATE public.products
SET supplier_sku = NULL
WHERE btrim(coalesce(supplier_sku, '')) = '';

UPDATE public.products
SET supplier_name = NULL
WHERE btrim(coalesce(supplier_name, '')) = ''
   OR (supplier_name = 'LoveLook' AND supplier_sku IS NULL);

-- 4. Recreate idx_supplier_item as a partial unique index ignoring NULLs/blanks
DROP INDEX IF EXISTS public.idx_supplier_item;

CREATE UNIQUE INDEX idx_supplier_item
  ON public.products (supplier_name, supplier_sku)
  WHERE supplier_name IS NOT NULL
    AND supplier_sku IS NOT NULL
    AND btrim(supplier_name) <> ''
    AND btrim(supplier_sku) <> '';
