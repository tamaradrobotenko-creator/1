import { bp001Length } from '../lib/braceletLength';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { AppLanguage, CatalogProduct } from '../types/jewelry';
import type { StudioSideCalibration } from '../lib/smartStudioPersistence';
import type { BraceletFidelityReport } from '../utils/braceletFidelity';
import { releaseDraftBracelet } from '../utils/spriteProcessing';
import { ARTryOnStudio } from './ARTryOnStudio';

const noop = () => {};
export function BraceletDraftPreview({ product, extenderCm, sprite, reference, calibration, lang, close, apply }: {
  extenderCm?: number; product: CatalogProduct; sprite: string; reference: string; calibration: StudioSideCalibration;
  lang: AppLanguage; close: () => void; apply?: () => void;
}) {
  const size = bp001Length(product.ourSku, product.lengthCm, extenderCm);
  const extension = size?.extenderCm ?? extenderCm;
  const ua = lang === 'UA';
  const dialog = useRef<HTMLDialogElement>(null);
  const [compare, setCompare] = useState(false);
  const [report, setReport] = useState<BraceletFidelityReport | null>(null);
  useEffect(() => () => releaseDraftBracelet(sprite), [sprite]);
  const [status, setStatus] = useState<'loading' | 'error' | '2D' | '3D'>('loading');
  const notify = React.useCallback((next: '2D' | '3D' | 'error') => {
    setStatus(prev => prev === 'error' ? prev : next);
  }, []);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { el.close(); document.body.style.overflow = overflow; };
  }, []);
  const draft = useMemo<CatalogProduct>(() => ({
    ...product, category: 'BRACELETS', tryonSpriteUrl: sprite,
    defaultScale: calibration.scale, baseAngleDeg: calibration.rotationDeg,
    anchorX: calibration.anchorX, anchorY: calibration.anchorY,
    arContract: {
      ...product.arContract,
      layers: { ...product.arContract.layers, primary: sprite },
      fitOffset: { x: calibration.offsetX, y: calibration.offsetY, scale: calibration.scale, rotationDeg: 0 },
    },
  }), [product, sprite, calibration]);
  const products = useMemo(() => [draft], [draft]);
  const validity = useMemo(() => ({ [draft.id]: 'valid' as const }), [draft.id]);
  return (
    <dialog ref={dialog} aria-label={ua ? 'Примірка браслета' : 'Примерка браслета'}
      onCancel={e=>{e.preventDefault();close();}}
      className="m-auto w-full max-w-[540px] max-h-none h-[95dvh] rounded-2xl bg-[#141416] text-white backdrop:bg-black/85">
      <div className="flex h-full flex-col">
        <header className="flex items-center justify-between p-3 text-sm">
          <strong>{product.ourSku} · {ua ? 'Примірка' : 'Примерка'}</strong>
          <button type="button" className="rounded-lg border border-white/30 px-3 py-2" onClick={close}>
            {ua ? 'Закрити' : 'Закрыть'}
          </button>
        </header>
        <div className="relative min-h-0 flex-1 overflow-hidden">
          <ARTryOnStudio lang={lang} products={products} selectedProduct={draft} arValidity={validity}
            onDraftRender={notify} onDraftFidelity={setReport} favoriteIds={[]} bagCount={0} bagTotalUah={0}
            onChangeLang={noop} onSelectProduct={noop} onToggleFavorite={noop}
            onOpenProductDetail={noop} onQuickAddToBag={noop} />
          {compare && <img src={reference} alt={ua ? 'Оригінал' : 'Оригинал'}
            className="absolute inset-0 z-30 h-full w-full bg-zinc-900 object-contain" />}
        </div>
        <footer className="space-y-2 p-3 text-xs">
          <p role="status" className="text-amber-200">
            {status==='loading' ? (ua?'Підготовка…':'Подготовка…') :
              status==='error' ? (ua?'Не вдалося показати браслет. Перевірте PNG.':'Не удалось показать браслет. Проверьте PNG.') :
              status==='2D' ? (ua?'2D · без об’ємного огинання':'2D · без объёмного огибания') : '3D'}
            {product.widthMm>0 ? ' · '+product.widthMm+' мм' : (ua?' · Укажіть ширину':' · Укажите ширину')}
            {(size?.baseCm || product.lengthCm) ? ' · '+(size?.baseCm || product.lengthCm)+' см' : (ua?' · Укажіть довжину':' · Укажите длину')}
            {extension != null && extension > 0 && (ua ? ' + подовжувач ' : ' + удлинитель ') + extension + ' см'}
            {size && size.extenderCm > 0 && ' · до ' + size.maxCm + ' см'}
          </p>
          {report && status === '3D' && (
            <p className="text-white/80">
              {report.requiresDedicatedAsset
                ? (ua?'Перевірте фон і контур. Спробуйте окремий прозорий PNG.':'Проверьте фон и контур. Попробуйте отдельный прозрачный PNG.')
                : report.isLegacyPreArchedAsset
                ? (ua?'Сильний вигин. Звірте крайні ланки з фото.':'Сильный изгиб. Сверьте крайние звенья с фото.')
                : report.colorDriftPct > 12
                ? (ua?'Відтінок змінився. Звірте метал і камені з фото.':'Оттенок изменился. Сверьте металл и камни с фото.')
                : !report.passed || report.warnings.length > 0
                ? (ua?'Перевірте товщину та візерунок ланок на збільшенні.':'Проверьте толщину и рисунок звеньев при увеличении.')
                : (ua?'Звірте розмір каменів та краї браслета з фото.':'Сверьте размер камней и края браслета с фото.')}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            {reference && <button type="button" aria-pressed={compare} onClick={()=>setCompare(!compare)}
              className="rounded-lg border border-white/30 p-2.5">
              {compare ? (ua?'На руці':'На руке') : (ua?'Вихідне фото':'Исходное фото')}
            </button>}
            {apply && <button type="button" disabled={status==='error'||status==='loading'}
              className="rounded-lg bg-[#E5C158] p-2.5 font-semibold text-black disabled:opacity-40" onClick={apply}>
              {ua?'Застосувати до картки':'Применить к карточке'}
            </button>}
          </div>
        </footer>
      </div>
    </dialog>
  );
}
