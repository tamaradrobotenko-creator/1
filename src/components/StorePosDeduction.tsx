import React, { useMemo, useState } from 'react';
import { RefreshCw, Search, X } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useCatalog } from '../hooks/useCatalog';
import { buildVariantSku, matchesSkuOrTextSearch } from '../utils/sku';

export const StorePosDeduction: React.FC = () => {
  const { products, loading, refreshCatalog } = useCatalog('all');
  const [search, setSearch] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<{
    type: 'error' | 'success';
    text: string;
  } | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim();
    if (!q) return products;
    return products
      .map((p) => {
        const skus: Array<string | null | undefined> = [p.our_sku];
        for (const v of p.variants) {
          if (v.variant_sku) skus.push(v.variant_sku);
          if (v.variant_size) skus.push(buildVariantSku(p.our_sku, v.variant_size));
        }
        const match = matchesSkuOrTextSearch(q, {
          skus,
          texts: [p.name_ru, p.name_ua, p.coating, p.insert_stone],
        });
        return { product: p, match };
      })
      .filter((entry) => entry.match.matched)
      .sort((a, b) => b.match.score - a.match.score)
      .map((entry) => entry.product);
  }, [products, search]);

  const handleAdjust = async (variantId: string, delta: number) => {
    setBusyId(variantId);
    setStatusMessage(null);
    const { error } = await supabase.rpc('adjust_store_stock', {
      p_variant_id: variantId,
      p_delta: delta,
    });
    if (error) {
      setStatusMessage({
        type: 'error',
        text: `Ошибка списания: ${error.message}`,
      });
    } else {
      await refreshCatalog();
      setStatusMessage({
        type: 'success',
        text: delta < 0 ? 'Остаток списан (−1)' : 'Остаток увеличен (+1)',
      });
    }
    setBusyId(null);
  };

  return (
    <div className="bg-[#121212] text-neutral-100 rounded-2xl border border-[#2B2A34] p-4 max-w-xl mx-auto space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-semibold text-[#E5C158]">
          Касса магазина: списание остатков
        </h2>
        <button
          type="button"
          onClick={() => void refreshCatalog()}
          disabled={loading}
          aria-label="Обновить остатки"
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#1E1E1E] border border-neutral-800 text-xs text-neutral-300 hover:border-[#E5C158]/60 disabled:opacity-40 transition-colors"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Обновить</span>
        </button>
      </div>

      <div className="relative">
        <Search className="w-4 h-4 text-neutral-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Поиск по артикулу (CW-93649-45, 93649) или названию..."
          className="w-full pl-10 pr-9 py-3 rounded-xl bg-[#1E1E1E] border border-neutral-800 text-sm outline-none focus:border-[#E5C158]"
        />
        {search && (
          <button
            type="button"
            onClick={() => setSearch('')}
            aria-label="Очистить поиск"
            className="absolute right-2.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-lg flex items-center justify-center text-neutral-400 hover:text-white"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {statusMessage && (
        <div
          className={`rounded-xl px-3.5 py-2.5 text-xs border ${
            statusMessage.type === 'error'
              ? 'bg-[#3E2922]/80 border-[#D99E89]/55 text-[#FBE0D6]'
              : 'bg-[#17362E]/80 border-[#77C9B2]/55 text-[#C5F4E6]'
          }`}
        >
          {statusMessage.text}
        </div>
      )}

      {loading && products.length === 0 ? (
        <div className="text-center py-8 text-xs text-neutral-400">
          Загрузка каталога из Supabase...
        </div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-8 text-xs text-neutral-400">
          {products.length === 0
            ? 'Товары в public_catalog пока не загружены.'
            : 'Ничего не найдено по этому артикулу или названию.'}
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.slice(0, 15).map((product) => (
            <div
              key={product.product_id}
              className="bg-[#1E1E1E] border border-neutral-800 rounded-2xl p-3 space-y-2"
            >
              <div className="flex items-center gap-3">
                {product.catalog_image_url && (
                  <img
                    src={product.catalog_image_url}
                    alt={product.name_ru}
                    className="w-12 h-12 rounded-lg object-cover bg-black shrink-0"
                  />
                )}
                <div className="min-w-0">
                  <div className="text-xs text-[#E5C158] font-mono">
                    {product.our_sku}
                  </div>
                  <div className="text-sm font-medium truncate">
                    {product.name_ru}
                  </div>
                </div>
              </div>

              <div className="space-y-1.5 pt-1">
                {product.variants.map((v) => (
                  <div
                    key={v.variant_id}
                    className="flex items-center justify-between gap-2 bg-[#141414] px-3 py-2 rounded-xl"
                  >
                    <div className="text-xs min-w-0">
                      <span className="text-neutral-300">{v.variant_size}</span>
                      <span className="mx-2 text-neutral-600">•</span>
                      <span
                        className={
                          v.available_qty > 0
                            ? 'text-emerald-400'
                            : 'text-rose-400'
                        }
                      >
                        Остаток: {v.available_qty} шт.
                      </span>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={busyId === v.variant_id || v.available_qty <= 0}
                        onClick={() => void handleAdjust(v.variant_id, -1)}
                        className="px-3 py-1.5 rounded-lg bg-[#E5C158] text-black text-xs font-semibold disabled:opacity-30 active:scale-[0.98] transition-all"
                      >
                        −1 Продано
                      </button>
                      <button
                        type="button"
                        disabled={busyId === v.variant_id}
                        onClick={() => void handleAdjust(v.variant_id, 1)}
                        className="px-2.5 py-1.5 rounded-lg bg-neutral-800 text-neutral-300 text-xs hover:bg-neutral-700 disabled:opacity-30 transition-colors"
                      >
                        +1
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
