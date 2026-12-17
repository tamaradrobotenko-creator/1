import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Crosshair,
  Database,
  FileSpreadsheet,
  ImagePlus,
  PlusCircle,
  RefreshCw,
  Save,
  Upload,
} from 'lucide-react';
import Papa from 'papaparse';
import { useCatalog } from '../hooks/useCatalog';
import { localizeJewelryText } from '../lib/i18n';
import { SUPABASE_MEDIA_BUCKET, supabase } from '../lib/supabase';
import {
  extractSingleEarring,
  removeBackgroundFast,
  trimTransparentPng,
} from '../utils/spriteProcessing';
import {
  buildVariantSku,
  ensureUniqueSku,
  findDuplicateSkuMatch,
  generateStructuredSku,
  normalizeSkuCode,
  sanitizeVariantSize,
  validateStructuredSku,
} from '../utils/sku';

interface CsvRow {
  our_sku: string;
  supplier_name: string;
  supplier_sku: string;
  supplier_url?: string;
  category: string;
  name_ru: string;
  name_ua: string;
  coating?: string;
  material?: string;
  insert_stone?: string;
  variant_size: string;
  purchase_price: string;
  markup_percent?: string;
  retail_price: string;
  stock_qty: string;
  width_mm?: string;
  height_mm?: string;
  weight_g?: string;
  anchor_x?: string;
  anchor_y?: string;
  catalog_image_file?: string;
  tryon_sprite_file?: string;
}

interface AdminBatchImporterProps {
  onBack?: () => void;
  embedded?: boolean;
}

type ImporterMode = 'CSV' | 'SINGLE' | 'CALIBRATOR';

function parseOptionalFloat(value?: string): number | null {
  if (!value || !value.trim()) return null;
  const parsed = parseFloat(value.trim().replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : null;
}

function parseFloatWithDefault(value: string | undefined, fallback: number): number {
  const parsed = parseOptionalFloat(value);
  return parsed !== null ? parsed : fallback;
}

function isEarringCategory(category?: string): boolean {
  const c = (category || '').trim().toLowerCase();
  return c === 'earrings' || c === 'earring' || c.includes('серьг') || c.includes('сереж');
}

interface AnchorCanvasProps {
  imageUrl: string;
  anchorX: number;
  anchorY: number;
  onChange: (x: number, y: number) => void;
}

const InteractiveAnchorPicker: React.FC<AnchorCanvasProps> = ({
  imageUrl,
  anchorX,
  anchorY,
  onChange,
}) => {
  const boxRef = useRef<HTMLDivElement | null>(null);

  const handlePick = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = boxRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return;
    const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    onChange(Number(x.toFixed(3)), Number(y.toFixed(3)));
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-xs text-neutral-400">
        <span>Кликните по фото, чтобы установить точку крепления</span>
        <span className="font-mono text-[#E5C158] tabular-nums">
          X: {anchorX.toFixed(3)} · Y: {anchorY.toFixed(3)}
        </span>
      </div>
      <div
        className="relative mx-auto w-full max-w-[280px] rounded-2xl overflow-hidden border border-[#343340] p-3 flex items-center justify-center"
        style={{
          backgroundImage:
            'repeating-conic-gradient(#1b1b22 0% 25%, #121218 0% 50%)',
          backgroundSize: '20px 20px',
        }}
      >
        <div
          ref={boxRef}
          onPointerDown={handlePick}
          className="relative inline-block cursor-crosshair select-none max-h-[260px]"
        >
          <img
            src={imageUrl}
            alt="Anchor preview"
            draggable={false}
            className="block max-h-[240px] max-w-full w-auto h-auto pointer-events-none"
          />
          {/* Crosshair pin at (anchorX, anchorY) */}
          <div
            style={{
              left: `${anchorX * 100}%`,
              top: `${anchorY * 100}%`,
              transform: 'translate(-50%, -50%)',
            }}
            className="absolute pointer-events-none"
          >
            <div className="w-5 h-5 rounded-full border-2 border-[#E5C158] bg-[#E5C158]/25 shadow-[0_0_12px_rgba(229,193,88,0.85)] flex items-center justify-center">
              <div className="w-1.5 h-1.5 rounded-full bg-white" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export const AdminBatchImporter: React.FC<AdminBatchImporterProps> = ({
  onBack,
  embedded = false,
}) => {
  const [mode, setMode] = useState<ImporterMode>('CSV');

  // Batch CSV state
  const [csvFile, setCsvFile] = useState<File | null>(null);
  const [photoFiles, setPhotoFiles] = useState<Map<string, File>>(() => new Map());
  const [removeBgEnabled, setRemoveBgEnabled] = useState(true);
  const [splitEarringPairs, setSplitEarringPairs] = useState(true);
  const [isRunning, setIsRunning] = useState(false);
  const [progress, setProgress] = useState({ current: 0, total: 0 });
  const [logs, setLogs] = useState<string[]>([]);

  // Single-item import state
  const [sOurSku, setSOurSku] = useState(() =>
    generateStructuredSku({
      category: 'earrings',
      coating: 'Позолота 18K',
      size: 'Универсальный',
    })
  );
  const [sSupplierName, setSSupplierName] = useState('Pozolotka');
  const [sSupplierSku, setSSupplierSku] = useState('');
  const [sSupplierUrl, setSSupplierUrl] = useState('');
  const [sCategory, setSCategory] = useState('earrings');
  const [sNameRu, setSNameRu] = useState('');
  const [sNameUa, setSNameUa] = useState('');
  const [sCoating, setSCoating] = useState('Позолота 18K');
  const [sMaterial, setSMaterial] = useState('Медицинский сплав');
  const [sInsertStone, setSInsertStone] = useState('Фианит');
  const [sVariantSize, setSVariantSize] = useState('Универсальный');
  const [sPurchasePrice, setSPurchasePrice] = useState('160');
  const [sMarkupPercent, setSMarkupPercent] = useState('150');
  const [sRetailPrice, setSRetailPrice] = useState('400');
  const [sStockQty, setSStockQty] = useState('5');
  const [sWidthMm, setSWidthMm] = useState('14');
  const [sHeightMm, setSHeightMm] = useState('24');
  const [sWeightG, setSWeightG] = useState('3.2');
  const [sAnchorX, setSAnchorX] = useState(0.5);
  const [sAnchorY, setSAnchorY] = useState(0.15);
  const [sPhotoFile, setSPhotoFile] = useState<File | null>(null);
  const [sPhotoPreview, setSPhotoPreview] = useState<string | null>(null);
  const [sRemoveBg, setSRemoveBg] = useState(true);
  const [sSplitEarringPair, setSSplitEarringPair] = useState(true);
  const [sSaving, setSSaving] = useState(false);
  const [sMessage, setSMessage] = useState<string | null>(null);

  // Calibrator state (for existing Supabase catalog items)
  const { products: catalogProducts, refreshCatalog } = useCatalog('all');
  const [calSelectedId, setCalSelectedId] = useState<string>('');
  const [calAnchorX, setCalAnchorX] = useState<number>(0.5);
  const [calAnchorY, setCalAnchorY] = useState<number>(0.15);
  const [calSaving, setCalSaving] = useState(false);
  const [calMessage, setCalMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!calSelectedId && catalogProducts.length > 0) {
      const first = catalogProducts[0];
      setCalSelectedId(first.product_id);
      setCalAnchorX(first.anchor_x);
      setCalAnchorY(first.anchor_y);
    }
  }, [catalogProducts, calSelectedId]);

  const selectedCalProduct =
    catalogProducts.find((p) => p.product_id === calSelectedId) ?? null;

  const catalogSkuRecords = useMemo(
    () =>
      catalogProducts.map((p) => ({
        id: p.product_id,
        our_sku: p.our_sku,
        name_ru: p.name_ru,
      })),
    [catalogProducts]
  );

  const singleSkuValidation = useMemo(
    () => validateStructuredSku(sOurSku),
    [sOurSku]
  );

  const singleDuplicateMatch = useMemo(
    () => findDuplicateSkuMatch(sOurSku, catalogSkuRecords),
    [sOurSku, catalogSkuRecords]
  );

  const handleGenerateSingleSku = () => {
    const existingList = catalogSkuRecords.map((r) => r.our_sku);
    const deterministic = generateStructuredSku({
      category: sCategory,
      coating: sCoating,
      supplierSku: sSupplierSku,
      nameRu: sNameRu,
      nameUa: sNameUa,
      supplierUrl: sSupplierUrl,
      size: sVariantSize,
      existingSkus: existingList,
      forceNewModelCode: false,
    });
    const nextSku =
      normalizeSkuCode(sOurSku) === deterministic
        ? generateStructuredSku({
            category: sCategory,
            coating: sCoating,
            supplierSku: sSupplierSku,
            nameRu: sNameRu,
            nameUa: sNameUa,
            supplierUrl: sSupplierUrl,
            size: sVariantSize,
            existingSkus: existingList,
            forceNewModelCode: true,
          })
        : deterministic;
    setSOurSku(nextSku);
    setSMessage(null);
  };

  const handlePickFreeSingleSku = () => {
    const existingList = catalogSkuRecords.map((r) => r.our_sku);
    const baseCandidate =
      normalizeSkuCode(sOurSku) ||
      generateStructuredSku({
        category: sCategory,
        coating: sCoating,
        supplierSku: sSupplierSku,
        size: sVariantSize,
      });
    setSOurSku(ensureUniqueSku(baseCandidate, existingList));
    setSMessage(null);
  };

  const addLog = (msg: string) =>
    setLogs((prev) => [`[${new Date().toLocaleTimeString()}] ${msg}`, ...prev]);

  const handlePhotosSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files) return;
    const map = new Map<string, File>();
    Array.from(files).forEach((f) => map.set(f.name.trim(), f));
    setPhotoFiles(map);
    addLog(`Загружено в память фото: ${map.size} шт.`);
  };

  const uploadToStorage = async (
    path: string,
    fileOrBlob: Blob | File,
    contentType: string
  ) => {
    const { error } = await supabase.storage
      .from(SUPABASE_MEDIA_BUCKET)
      .upload(path, fileOrBlob, { contentType, upsert: true });
    if (error) throw error;

    const { data } = supabase.storage.from(SUPABASE_MEDIA_BUCKET).getPublicUrl(path);
    return data.publicUrl;
  };

  const handleImport = async () => {
    if (!csvFile) {
      addLog('⚠️ Сначала выберите CSV-файл с товарами.');
      return;
    }
    setIsRunning(true);
    setLogs([]);

    Papa.parse<CsvRow>(csvFile, {
      header: true,
      skipEmptyLines: true,
      error: (parseError) => {
        addLog(`❌ Ошибка чтения CSV: ${parseError.message}`);
        setIsRunning(false);
      },
      complete: async (results) => {
        // Загружаем существующие SKU из базы для защиты от коллизий при автогенерации
        const knownSkus: string[] = [];
        try {
          const { data: existingRows } = await supabase
            .from('products')
            .select('our_sku');
          if (Array.isArray(existingRows)) {
            for (const item of existingRows) {
              if (item && typeof item.our_sku === 'string' && item.our_sku.trim()) {
                knownSkus.push(item.our_sku.trim());
              }
            }
          }
        } catch {
          // ignore lookup failure, continue with empty set
        }

        const grouped = new Map<string, CsvRow[]>();
        for (const row of results.data) {
          const rawSku = row.our_sku?.trim();
          let sku = rawSku ? normalizeSkuCode(rawSku) : '';
          if (!sku) {
            if (!row.name_ru?.trim() && !row.supplier_sku?.trim()) continue;
            sku = generateStructuredSku({
              category: row.category,
              coating: row.coating,
              supplierSku: row.supplier_sku,
              nameRu: row.name_ru,
              nameUa: row.name_ua,
              supplierUrl: row.supplier_url,
              size: row.variant_size,
              existingSkus: knownSkus,
            });
            knownSkus.push(sku);
            addLog(`⚙️ Авто-SKU ${sku} для «${row.name_ru?.trim() || 'без названия'}»`);
          } else {
            knownSkus.push(sku);
          }
          if (!grouped.has(sku)) grouped.set(sku, []);
          grouped.get(sku)!.push(row);
        }

        const skuList = Array.from(grouped.entries());
        setProgress({ current: 0, total: skuList.length });
        addLog(`Найдено уникальных моделей: ${skuList.length}`);

        for (let i = 0; i < skuList.length; i++) {
          const [ourSku, rows] = skuList[i];
          const base = rows[0];

          try {
            let catalogUrl: string | null = null;
            let spriteUrl: string | null = null;

            // 1. Загрузка фото для витрины
            const catFileName = base.catalog_image_file?.trim();
            if (catFileName && photoFiles.has(catFileName)) {
              const file = photoFiles.get(catFileName)!;
              catalogUrl = await uploadToStorage(
                `catalog/${ourSku}_${catFileName}`,
                file,
                file.type || 'image/jpeg'
              );
            }

            // 2. Подготовка AR-спрайта (вырезание фона + обрезка краёв + авторазделение пары серёг)
            let autoAnchorX: number | null = null;
            let autoAnchorY: number | null = null;
            const spriteFileName = base.tryon_sprite_file?.trim() || catFileName;
            if (spriteFileName && photoFiles.has(spriteFileName)) {
              const rawFile = photoFiles.get(spriteFileName)!;
              let spriteBlob: Blob = rawFile;

              if (removeBgEnabled && !rawFile.name.toLowerCase().endsWith('.png')) {
                addLog(`${ourSku}: вырезаю фон AI...`);
                const noBgBlob = await removeBackgroundFast(rawFile);
                spriteBlob = await trimTransparentPng(noBgBlob);
              }
              if (splitEarringPairs && isEarringCategory(base.category)) {
                const extracted = await extractSingleEarring(spriteBlob, {
                  side: 'left',
                });
                spriteBlob = extracted.blob;
                autoAnchorX = extracted.anchorX;
                autoAnchorY = extracted.anchorY;
                if (extracted.isPair) {
                  addLog(`${ourSku}: обнаружена пара серёг — выделена 1 серьга.`);
                }
              }
              spriteUrl = await uploadToStorage(
                `sprites/${ourSku}_ar.png`,
                spriteBlob,
                'image/png'
              );
            }

            // 3. Сохранение/обновление модели в products
            const cleanNameRu = (base.name_ru || '').trim();
            const cleanNameUa =
              (base.name_ua || '').trim() ||
              localizeJewelryText(cleanNameRu, 'UA') ||
              cleanNameRu;

            const { data: productData, error: prodErr } = await supabase
              .from('products')
              .upsert(
                {
                  our_sku: ourSku,
                  supplier_name: (base.supplier_name || '').trim(),
                  supplier_sku: (base.supplier_sku || '').trim(),
                  supplier_url: base.supplier_url?.trim() || null,
                  category: (base.category || '').trim(),
                  name_ru: cleanNameRu,
                  name_ua: cleanNameUa,
                  coating: base.coating?.trim() || null,
                  material: base.material?.trim() || 'Медицинский сплав',
                  insert_stone: base.insert_stone?.trim() || 'Без камней',
                  width_mm: parseOptionalFloat(base.width_mm),
                  height_mm: parseOptionalFloat(base.height_mm),
                  weight_g: parseOptionalFloat(base.weight_g),
                  anchor_x: parseFloatWithDefault(base.anchor_x, autoAnchorX ?? 0.5),
                  anchor_y: parseFloatWithDefault(base.anchor_y, autoAnchorY ?? 0.14),
                  ...(catalogUrl ? { catalog_image_url: catalogUrl } : {}),
                  ...(spriteUrl ? { tryon_sprite_url: spriteUrl } : {}),
                },
                { onConflict: 'our_sku' }
              )
              .select('id')
              .single();

            if (prodErr) throw prodErr;

            // 4. Сохранение всех размеров и остатков в product_variants
            const variantsPayload = rows.map((r) => {
              const cleanSize = sanitizeVariantSize(r.variant_size);
              const purchasePrice = parseFloatWithDefault(r.purchase_price, 0);
              const markupPercent = parseFloatWithDefault(r.markup_percent, 150);
              const parsedRetail = parseOptionalFloat(r.retail_price);
              const rawRetail =
                parsedRetail !== null
                  ? parsedRetail
                  : purchasePrice * (1 + markupPercent / 100);
              const roundedRetail = Math.round(rawRetail / 10) * 10;
              return {
                product_id: productData.id,
                variant_size: cleanSize,
                variant_sku: buildVariantSku(ourSku, cleanSize),
                purchase_price: purchasePrice,
                markup_percent: markupPercent,
                retail_price: roundedRetail,
                stock_qty: parseInt(r.stock_qty || '0', 10) || 0,
              };
            });

            const { error: varErr } = await supabase
              .from('product_variants')
              .upsert(variantsPayload, { onConflict: 'product_id,variant_size' });

            if (varErr) throw varErr;

            addLog(`✅ ${ourSku} (${base.name_ru}) — размеров: ${rows.length}`);
          } catch (err: unknown) {
            const message =
              err instanceof Error
                ? err.message
                : typeof err === 'object' && err !== null && 'message' in err
                  ? String((err as { message: unknown }).message)
                  : String(err);
            addLog(`❌ Ошибка ${ourSku}: ${message}`);
          }

          setProgress({ current: i + 1, total: skuList.length });
        }

        setIsRunning(false);
        addLog('Импорт завершён!');
        void refreshCatalog();
      },
    });
  };

  const handleSinglePhotoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] || null;
    setSPhotoFile(file);
    if (!file) {
      setSPhotoPreview(null);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setSPhotoPreview(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleSingleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const validation = validateStructuredSku(sOurSku);
    if (!validation.valid || !validation.normalized) {
      setSMessage(`⚠️ ${validation.error || 'Укажите корректный артикул (SKU).'}`);
      return;
    }
    const sku = validation.normalized;
    if (sku !== sOurSku) setSOurSku(sku);

    if (!sNameRu.trim()) {
      setSMessage('⚠️ Укажите название товара на русском.');
      return;
    }

    const localDup = findDuplicateSkuMatch(sku, catalogSkuRecords);
    if (localDup) {
      setSMessage(
        `⚠️ Дубликат SKU: ${sku} уже занят товаром «${localDup.name_ru || localDup.our_sku}». Нажмите «Свободный SKU».`
      );
      return;
    }

    setSSaving(true);
    setSMessage(null);

    try {
      // Проверка уникальности SKU в Supabase перед созданием
      const { data: remoteRows } = await supabase
        .from('products')
        .select('id, our_sku, name_ru');
      if (Array.isArray(remoteRows)) {
        const remoteDup = findDuplicateSkuMatch(
          sku,
          remoteRows
            .filter((r) => Boolean(r && typeof r.our_sku === 'string'))
            .map((r) => ({
              id: String(r.id),
              our_sku: String(r.our_sku),
              name_ru: typeof r.name_ru === 'string' ? r.name_ru : null,
            }))
        );
        if (remoteDup) {
          throw new Error(
            `Дубликат SKU: ${sku} уже занят товаром «${remoteDup.name_ru || remoteDup.our_sku}».`
          );
        }
      }

      let catalogUrl: string | null = null;
      let spriteUrl: string | null = null;

      let finalAnchorX = sAnchorX;
      let finalAnchorY = sAnchorY;

      if (sPhotoFile) {
        catalogUrl = await uploadToStorage(
          `catalog/${sku}_${sPhotoFile.name}`,
          sPhotoFile,
          sPhotoFile.type || 'image/jpeg'
        );

        let spriteBlob: Blob = sPhotoFile;
        if (sRemoveBg && !sPhotoFile.name.toLowerCase().endsWith('.png')) {
          setSMessage('Вырезаю фон AI и обрезаю прозрачные края...');
          const noBg = await removeBackgroundFast(sPhotoFile);
          spriteBlob = await trimTransparentPng(noBg);
        }
        if (sSplitEarringPair && isEarringCategory(sCategory)) {
          setSMessage('Проверяю на пару серёг и выделяю 1 серьгу...');
          const extracted = await extractSingleEarring(spriteBlob, {
            side: 'left',
          });
          spriteBlob = extracted.blob;
          if (extracted.isPair) {
            finalAnchorX = extracted.anchorX;
            finalAnchorY = extracted.anchorY;
          }
        }
        spriteUrl = await uploadToStorage(
          `sprites/${sku}_ar.png`,
          spriteBlob,
          'image/png'
        );
      }

      const cleanNameRu = sNameRu.trim();
      const cleanNameUa =
        sNameUa.trim() || localizeJewelryText(cleanNameRu, 'UA') || cleanNameRu;

      const { data: prodData, error: prodErr } = await supabase
        .from('products')
        .insert({
          our_sku: sku,
          supplier_name: sSupplierName.trim() || 'Pozolotka',
          supplier_sku: sSupplierSku.trim() || sku,
          supplier_url: sSupplierUrl.trim() || null,
          category: sCategory.trim(),
          name_ru: cleanNameRu,
          name_ua: cleanNameUa,
          coating: sCoating.trim() || null,
          material: sMaterial.trim() || 'Медицинский сплав',
          insert_stone: sInsertStone.trim() || 'Без камней',
          width_mm: parseOptionalFloat(sWidthMm),
          height_mm: parseOptionalFloat(sHeightMm),
          weight_g: parseOptionalFloat(sWeightG),
          anchor_x: finalAnchorX,
          anchor_y: finalAnchorY,
          ...(catalogUrl ? { catalog_image_url: catalogUrl } : {}),
          ...(spriteUrl ? { tryon_sprite_url: spriteUrl } : {}),
        })
        .select('id')
        .single();

      if (prodErr) {
        if (/duplicate key|unique constraint|23505/i.test(`${prodErr.code ?? ''} ${prodErr.message ?? ''}`)) {
          throw new Error(`Дубликат SKU: артикул ${sku} уже существует в базе.`);
        }
        throw prodErr;
      }

      const sizeLabel = sanitizeVariantSize(sVariantSize);
      const { error: varErr } = await supabase.from('product_variants').upsert(
        [
          {
            product_id: prodData.id,
            variant_size: sizeLabel,
            variant_sku: buildVariantSku(sku, sizeLabel),
            purchase_price: parseFloatWithDefault(sPurchasePrice, 0),
            markup_percent: parseFloatWithDefault(sMarkupPercent, 150),
            retail_price: parseFloatWithDefault(sRetailPrice, 0),
            stock_qty: parseInt(sStockQty || '0', 10) || 0,
          },
        ],
        { onConflict: 'product_id,variant_size' }
      );

      if (varErr) throw varErr;

      setSMessage(`✅ Модель ${sku} сохранена в Supabase!`);
      void refreshCatalog();
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : typeof err === 'object' && err !== null && 'message' in err
            ? String((err as { message: unknown }).message)
            : String(err);
      setSMessage(`❌ Ошибка сохранения: ${msg}`);
    } finally {
      setSSaving(false);
    }
  };

  const handleSaveCalibratedAnchor = async () => {
    if (!selectedCalProduct) return;
    setCalSaving(true);
    setCalMessage(null);
    const { error } = await supabase
      .from('products')
      .update({
        anchor_x: calAnchorX,
        anchor_y: calAnchorY,
      })
      .eq('id', selectedCalProduct.product_id);

    if (error) {
      setCalMessage(`❌ Ошибка сохранения якоря: ${error.message}`);
    } else {
      setCalMessage(
        `✅ Якорь (${calAnchorX.toFixed(3)}, ${calAnchorY.toFixed(3)}) сохранён для ${selectedCalProduct.our_sku}`
      );
      await refreshCatalog();
    }
    setCalSaving(false);
  };

  return (
    <div
      className={
        embedded
          ? 'text-neutral-100 space-y-4'
          : 'min-h-screen bg-[#0D0D10] text-neutral-100 px-4 py-5 sm:py-8'
      }
    >
      <div className={embedded ? 'space-y-4' : 'max-w-2xl mx-auto space-y-4'}>
        {!embedded && (
          <div className="flex items-center justify-between gap-3">
            {onBack ? (
              <button
                type="button"
                onClick={onBack}
                className="inline-flex items-center gap-2 min-h-[38px] px-3.5 rounded-full bg-[#191920] border border-[#2B2A34] text-xs font-medium text-[#F5F2EC] hover:border-[#E5C158]/60 transition-colors"
              >
                <ArrowLeft className="w-4 h-4 text-[#E5C158]" />
                <span>В LoveLook</span>
              </button>
            ) : (
              <div />
            )}

            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#191920] border border-[#2B2A34] text-[11px] text-[#C8C3BC]">
              <Database className="w-3.5 h-3.5 text-[#E5C158]" />
              <span>Supabase · {SUPABASE_MEDIA_BUCKET}</span>
            </div>
          </div>
        )}

        {/* Sub-mode selector: CSV Batch | Single Product | Interactive Anchor Calibrator */}
        <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#15151B] border border-[#2B2A34]">
          {(
            [
              ['CSV', 'Массовый CSV', FileSpreadsheet],
              ['SINGLE', 'Поштучно', PlusCircle],
              ['CALIBRATOR', 'Якорь AR', Crosshair],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => setMode(id)}
              className={`min-h-[36px] px-2 rounded-lg inline-flex items-center justify-center gap-1.5 text-[11px] sm:text-xs font-semibold transition-colors ${
                mode === id
                  ? 'bg-[#2B2212] text-[#E5C158] border border-[#E5C158]/55'
                  : 'text-neutral-400 hover:text-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{label}</span>
            </button>
          ))}
        </div>

        {/* MODE 1: BATCH CSV IMPORT */}
        {mode === 'CSV' && (
          <div className="space-y-4">
            <div className="space-y-1">
              <h2 className="font-serif text-xl sm:text-2xl font-semibold text-[#E5C158]">
                Массовая загрузка товаров и AR-фото
              </h2>
              <p className="text-xs sm:text-sm text-neutral-400">
                Импорт таблицы CSV в таблицы <code className="text-neutral-200">products</code> и{' '}
                <code className="text-neutral-200">product_variants</code> с загрузкой фотографий в бакет{' '}
                <code className="text-neutral-200">{SUPABASE_MEDIA_BUCKET}</code>.
              </p>
            </div>

            <div className="bg-[#18181E] border border-[#2B2A34] rounded-2xl p-4 sm:p-5 space-y-4">
              <div>
                <label className="flex items-center gap-2 text-sm font-medium text-neutral-300 mb-2">
                  <FileSpreadsheet className="w-4 h-4 text-[#E5C158]" />
                  <span>1. Таблица товаров (.csv)</span>
                </label>
                <input
                  type="file"
                  accept=".csv,text/csv"
                  onChange={(e) => setCsvFile(e.target.files?.[0] || null)}
                  className="block w-full text-sm text-neutral-300 file:mr-3 file:py-2 file:px-4 file:rounded-xl file:border-0 file:bg-[#E5C158] file:text-black file:font-semibold file:cursor-pointer"
                />
                {csvFile && (
                  <p className="mt-1.5 text-xs text-[#77C9B2]">
                    Выбран файл: {csvFile.name}
                  </p>
                )}
              </div>

              <div>
                <label className="flex items-center gap-2 text-sm font-medium text-neutral-300 mb-2">
                  <ImagePlus className="w-4 h-4 text-[#E5C158]" />
                  <span>2. Фотографии украшений (выберите сразу все)</span>
                </label>
                <input
                  type="file"
                  multiple
                  accept="image/*"
                  onChange={handlePhotosSelect}
                  className="block w-full text-sm text-neutral-300 file:mr-3 file:py-2 file:px-4 file:rounded-xl file:border-0 file:bg-neutral-700 file:text-white file:font-medium file:cursor-pointer"
                />
                {photoFiles.size > 0 && (
                  <p className="mt-1.5 text-xs text-[#77C9B2]">
                    Выбрано изображений: {photoFiles.size} шт.
                  </p>
                )}
              </div>

              <label className="flex items-start gap-2.5 text-sm text-neutral-300 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={removeBgEnabled}
                  onChange={(e) => setRemoveBgEnabled(e.target.checked)}
                  className="mt-0.5 accent-[#E5C158]"
                />
                <span>Автоматически вырезать фон для AR-спрайтов (если файл не PNG)</span>
              </label>

              <label className="flex items-start gap-2.5 text-sm text-neutral-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={splitEarringPairs}
                  onChange={(e) => setSplitEarringPairs(e.target.checked)}
                  className="mt-0.5 accent-[#E5C158]"
                />
                <span>
                  Для серёжек автоматически разделять пару на 1 серьгу (снимите галочку, если на фото уже 1 серьга)
                </span>
              </label>

              {isRunning && progress.total > 0 && (
                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs text-neutral-400 tabular-nums">
                    <span>Прогресс импорта</span>
                    <span>
                      {progress.current} / {progress.total}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-[#262630] overflow-hidden">
                    <div
                      className="h-full bg-[#E5C158] transition-all duration-300"
                      style={{
                        width: `${Math.round((progress.current / progress.total) * 100)}%`,
                      }}
                    />
                  </div>
                </div>
              )}

              <button
                type="button"
                onClick={() => void handleImport()}
                disabled={isRunning || !csvFile}
                className="w-full min-h-[46px] py-3 px-4 rounded-xl bg-[#E5C158] hover:bg-[#EED072] text-black font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-40 transition-colors"
              >
                <Upload className="w-4 h-4" />
                <span>
                  {isRunning
                    ? `Обработка ${progress.current} из ${progress.total}...`
                    : 'Запустить импорт в Supabase'}
                </span>
              </button>
            </div>

            {logs.length > 0 && (
              <div className="bg-[#141419] border border-[#2B2A34] rounded-2xl p-3.5 max-h-72 overflow-y-auto text-xs font-mono space-y-1.5">
                {logs.map((line, idx) => (
                  <div key={idx} className="text-neutral-300 break-words">
                    {line}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* MODE 2: SINGLE-ITEM IMPORT WITH INLINE ANCHOR CALIBRATOR */}
        {mode === 'SINGLE' && (
          <form
            onSubmit={(e) => void handleSingleSubmit(e)}
            className="bg-[#18181E] border border-[#2B2A34] rounded-2xl p-4 sm:p-5 space-y-3.5"
          >
            <h2 className="font-serif text-xl font-semibold text-[#E5C158]">
              Поштучное добавление товара
            </h2>

            <div className="space-y-2">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="flex gap-2">
                  <input
                    type="text"
                    required
                    value={sOurSku}
                    onChange={(e) => {
                      setSOurSku(e.target.value.toUpperCase());
                      if (sMessage) setSMessage(null);
                    }}
                    placeholder="KG-4821-175"
                    className={`flex-1 px-3 py-2.5 rounded-xl bg-[#101015] border text-xs font-mono text-[#E5C158] focus:outline-none ${
                      singleDuplicateMatch || !singleSkuValidation.valid
                        ? 'border-rose-500/70 focus:border-rose-400'
                        : 'border-[#2B2A34] focus:border-[#E5C158]'
                    }`}
                  />
                  <button
                    type="button"
                    onClick={handleGenerateSingleSku}
                    title="Сгенерировать SKU по шаблону [КАТЕГОРИЯ]-[ПОКРЫТИЕ]-[МОДЕЛЬ]-[РАЗМЕР]"
                    className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl bg-[#22212B] border border-[#353442] text-[11px] font-medium text-neutral-200 hover:border-[#E5C158] shrink-0"
                  >
                    <RefreshCw className="w-3.5 h-3.5 text-[#E5C158]" />
                    <span>Авто SKU</span>
                  </button>
                </div>
                <select
                  value={sCategory}
                  onChange={(e) => setSCategory(e.target.value)}
                  className="px-3 py-2.5 rounded-xl bg-[#101015] border border-[#2B2A34] text-xs text-white focus:outline-none focus:border-[#E5C158]"
                >
                  <option value="earrings">Серьги (earrings)</option>
                  <option value="chains">Цепочки (chains)</option>
                  <option value="pendants">Кулоны (pendants)</option>
                  <option value="brooch">Броши (brooch)</option>
                  <option value="rings">Кольца (rings)</option>
                  <option value="bracelets">Браслеты (bracelets)</option>
                </select>
              </div>
              {singleDuplicateMatch ? (
                <div className="rounded-xl bg-rose-950/60 border border-rose-500/45 px-3 py-2 flex items-center justify-between gap-2 text-[11px] text-rose-200">
                  <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
                    <AlertTriangle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                    <span className="truncate">
                      Дубликат SKU: занят «{singleDuplicateMatch.name_ru || singleDuplicateMatch.our_sku}»
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={handlePickFreeSingleSku}
                    className="shrink-0 px-2 py-1 rounded-lg bg-[#2B2212] border border-[#E5C158]/60 text-[10px] font-semibold text-[#F6DE8D]"
                  >
                    Свободный SKU
                  </button>
                </div>
              ) : !singleSkuValidation.valid && singleSkuValidation.error ? (
                <p className="text-[11px] text-rose-300">{singleSkuValidation.error}</p>
              ) : singleSkuValidation.hint ? (
                <p className="text-[11px] text-amber-300/90">{singleSkuValidation.hint}</p>
              ) : (
                <p className="text-[10.5px] font-mono text-neutral-400">
                  SKU варианта: {buildVariantSku(sOurSku, sVariantSize)}
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type="text"
                required
                value={sNameRu}
                onChange={(e) => setSNameRu(e.target.value)}
                placeholder="Название (RU)"
                className="px-3 py-2.5 rounded-xl bg-[#101015] border border-[#2B2A34] text-xs text-white focus:outline-none focus:border-[#E5C158]"
              />
              <input
                type="text"
                value={sNameUa}
                onChange={(e) => setSNameUa(e.target.value)}
                placeholder="Назва (UA)"
                className="px-3 py-2.5 rounded-xl bg-[#101015] border border-[#2B2A34] text-xs text-white focus:outline-none focus:border-[#E5C158]"
              />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              <input
                type="text"
                value={sSupplierName}
                onChange={(e) => setSSupplierName(e.target.value)}
                placeholder="Поставщик"
                className="px-3 py-2.5 rounded-xl bg-[#101015] border border-[#2B2A34] text-xs text-white"
              />
              <input
                type="text"
                value={sSupplierSku}
                onChange={(e) => setSSupplierSku(e.target.value)}
                placeholder="SKU поставщика"
                className="px-3 py-2.5 rounded-xl bg-[#101015] border border-[#2B2A34] text-xs text-white"
              />
              <input
                type="text"
                value={sCoating}
                onChange={(e) => setSCoating(e.target.value)}
                placeholder="Покрытие"
                className="px-3 py-2.5 rounded-xl bg-[#101015] border border-[#2B2A34] text-xs text-white col-span-2 sm:col-span-1"
              />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <input
                type="text"
                value={sVariantSize}
                onChange={(e) => setSVariantSize(e.target.value)}
                placeholder="Размер (50 см)"
                className="px-3 py-2.5 rounded-xl bg-[#101015] border border-[#2B2A34] text-xs text-white"
              />
              <input
                type="number"
                step="0.01"
                value={sPurchasePrice}
                onChange={(e) => {
                  const val = e.target.value;
                  setSPurchasePrice(val);
                  const p = parseFloat(val);
                  const m = parseFloat(sMarkupPercent) || 150;
                  if (Number.isFinite(p)) {
                    setSRetailPrice(
                      String(Math.round((p * (1 + m / 100)) / 10) * 10)
                    );
                  }
                }}
                placeholder="Закупка"
                className="px-3 py-2.5 rounded-xl bg-[#101015] border border-[#2B2A34] text-xs text-white"
              />
              <input
                type="number"
                step="1"
                value={sRetailPrice}
                onChange={(e) => setSRetailPrice(e.target.value)}
                placeholder="Розница (грн)"
                className="px-3 py-2.5 rounded-xl bg-[#101015] border border-[#2B2A34] text-xs text-white"
              />
              <input
                type="number"
                value={sStockQty}
                onChange={(e) => setSStockQty(e.target.value)}
                placeholder="Остаток"
                className="px-3 py-2.5 rounded-xl bg-[#101015] border border-[#2B2A34] text-xs text-white"
              />
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <input
                type="number"
                step="0.1"
                value={sWidthMm}
                onChange={(e) => setSWidthMm(e.target.value)}
                placeholder="Ширина (мм)"
                className="px-3 py-2.5 rounded-xl bg-[#101015] border border-[#2B2A34] text-xs text-white"
              />
              <input
                type="number"
                step="0.1"
                value={sHeightMm}
                onChange={(e) => setSHeightMm(e.target.value)}
                placeholder="Высота (мм)"
                className="px-3 py-2.5 rounded-xl bg-[#101015] border border-[#2B2A34] text-xs text-white"
              />
              <input
                type="number"
                step="0.1"
                value={sWeightG}
                onChange={(e) => setSWeightG(e.target.value)}
                placeholder="Вес (г)"
                className="px-3 py-2.5 rounded-xl bg-[#101015] border border-[#2B2A34] text-xs text-white"
              />
            </div>

            <div className="space-y-2">
              <label className="block text-xs text-neutral-400">
                Фото украшения (витрина + AR-спрайт)
              </label>
              <input
                type="file"
                accept="image/*"
                onChange={handleSinglePhotoChange}
                className="block w-full text-xs text-neutral-300 file:mr-3 file:py-2 file:px-3.5 file:rounded-xl file:border-0 file:bg-neutral-700 file:text-white"
              />
              <label className="flex items-center gap-2 text-xs text-neutral-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={sRemoveBg}
                  onChange={(e) => setSRemoveBg(e.target.checked)}
                  className="accent-[#E5C158]"
                />
                <span>Вырезать фон и обрезать края автоматически (если не PNG)</span>
              </label>
              {isEarringCategory(sCategory) && (
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setSSplitEarringPair(true)}
                    className={`flex-1 min-h-[32px] px-2.5 rounded-lg text-[11px] font-semibold border transition-colors ${
                      sSplitEarringPair
                        ? 'bg-[#E5C158] text-[#14120E] border-[#E5C158]'
                        : 'bg-[#101015] text-neutral-300 border-[#2D2C36]'
                    }`}
                  >
                    Разделить пару (1 серьга)
                  </button>
                  <button
                    type="button"
                    onClick={() => setSSplitEarringPair(false)}
                    className={`flex-1 min-h-[32px] px-2.5 rounded-lg text-[11px] font-semibold border transition-colors ${
                      !sSplitEarringPair
                        ? 'bg-[#E5C158] text-[#14120E] border-[#E5C158]'
                        : 'bg-[#101015] text-neutral-300 border-[#2D2C36]'
                    }`}
                  >
                    Это уже 1 серьга
                  </button>
                </div>
              )}
            </div>

            {sPhotoPreview && (
              <InteractiveAnchorPicker
                imageUrl={sPhotoPreview}
                anchorX={sAnchorX}
                anchorY={sAnchorY}
                onChange={(x, y) => {
                  setSAnchorX(x);
                  setSAnchorY(y);
                }}
              />
            )}

            {sMessage && (
              <p className="text-xs text-[#F5DFB0] bg-[#141419] border border-[#2B2A34] rounded-xl px-3 py-2">
                {sMessage}
              </p>
            )}

            <button
              type="submit"
              disabled={
                sSaving ||
                Boolean(singleDuplicateMatch) ||
                !singleSkuValidation.valid
              }
              className="w-full min-h-[44px] rounded-xl bg-[#E5C158] hover:bg-[#EED072] text-black text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-40 transition-colors"
            >
              <Save className="w-4 h-4" />
              <span>{sSaving ? 'Сохранение...' : 'Сохранить товар в Supabase'}</span>
            </button>
          </form>
        )}

        {/* MODE 3: INTERACTIVE ANCHOR CALIBRATOR FOR EXISTING SUPABASE MODELS */}
        {mode === 'CALIBRATOR' && (
          <div className="bg-[#18181E] border border-[#2B2A34] rounded-2xl p-4 sm:p-5 space-y-4">
            <div className="space-y-1">
              <h2 className="font-serif text-xl font-semibold text-[#E5C158]">
                Интерактивный калибратор якоря AR
              </h2>
              <p className="text-xs text-neutral-400">
                Выберите модель из базы Supabase и кликните по точке крепления (например, замочек серьги или верхняя петля кулона), чтобы точно откалибровать посадку.
              </p>
            </div>

            {catalogProducts.length === 0 ? (
              <p className="text-xs text-neutral-400 py-6 text-center">
                В таблице public_catalog пока нет товаров. Сначала импортируйте CSV или добавьте товар поштучно.
              </p>
            ) : (
              <>
                <select
                  value={calSelectedId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setCalSelectedId(nextId);
                    const found = catalogProducts.find(
                      (p) => p.product_id === nextId
                    );
                    if (found) {
                      setCalAnchorX(found.anchor_x);
                      setCalAnchorY(found.anchor_y);
                    }
                    setCalMessage(null);
                  }}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#101015] border border-[#2B2A34] text-sm text-white focus:outline-none focus:border-[#E5C158]"
                >
                  {catalogProducts.map((p) => (
                    <option key={p.product_id} value={p.product_id}>
                      {p.our_sku} — {p.name_ru} ({p.category})
                    </option>
                  ))}
                </select>

                {selectedCalProduct && (
                  <>
                    {selectedCalProduct.tryon_sprite_url ||
                    selectedCalProduct.catalog_image_url ? (
                      <InteractiveAnchorPicker
                        imageUrl={
                          selectedCalProduct.tryon_sprite_url ||
                          selectedCalProduct.catalog_image_url ||
                          ''
                        }
                        anchorX={calAnchorX}
                        anchorY={calAnchorY}
                        onChange={(x, y) => {
                          setCalAnchorX(x);
                          setCalAnchorY(y);
                        }}
                      />
                    ) : (
                      <p className="text-xs text-amber-300 text-center py-4">
                        У этой модели пока нет загруженного AR-спрайта.
                      </p>
                    )}

                    <div className="grid grid-cols-2 gap-3 text-xs">
                      <label className="space-y-1">
                        <span className="text-neutral-400">anchor_x (0..1)</span>
                        <input
                          type="number"
                          min={0}
                          max={1}
                          step={0.01}
                          value={calAnchorX}
                          onChange={(e) =>
                            setCalAnchorX(
                              Math.max(0, Math.min(1, parseFloat(e.target.value) || 0))
                            )
                          }
                          className="w-full px-3 py-2 rounded-xl bg-[#101015] border border-[#2B2A34] text-white font-mono"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="text-neutral-400">anchor_y (0..1)</span>
                        <input
                          type="number"
                          min={0}
                          max={1}
                          step={0.01}
                          value={calAnchorY}
                          onChange={(e) =>
                            setCalAnchorY(
                              Math.max(0, Math.min(1, parseFloat(e.target.value) || 0))
                            )
                          }
                          className="w-full px-3 py-2 rounded-xl bg-[#101015] border border-[#2B2A34] text-white font-mono"
                        />
                      </label>
                    </div>

                    {calMessage && (
                      <p className="text-xs text-[#C5F4E6] bg-[#141419] border border-[#2B2A34] rounded-xl px-3 py-2">
                        {calMessage}
                      </p>
                    )}

                    <button
                      type="button"
                      disabled={calSaving}
                      onClick={() => void handleSaveCalibratedAnchor()}
                      className="w-full min-h-[44px] rounded-xl bg-[#E5C158] hover:bg-[#EED072] text-black text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-40 transition-colors"
                    >
                      <Check className="w-4 h-4" />
                      <span>
                        {calSaving
                          ? 'Сохранение...'
                          : 'Сохранить точку крепления в Supabase'}
                      </span>
                    </button>
                  </>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
