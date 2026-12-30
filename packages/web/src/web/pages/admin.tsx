import { useState, useEffect, useCallback, useRef } from "react";
import ShowcaseAdmin from "../components/ShowcaseAdmin";
import { useLocation } from "wouter";

type ProductStatus = "ACTIVE" | "OUT_OF_STOCK" | "DRAFT" | "ARCHIVED";

/** How option variants (AI-assisted or manual) divide a product. Undefined = legacy, no variants. */
type OptionVariantType = "inscription" | "color" | "color_inscription";

/** One option (inscription and/or color) of a variant product. Separate from the legacy `variants` field. */
interface OptionVariant {
  id: string;
  label: string;
  inscription?: string;
  color?: string;
  photoKeys?: string[];
  stock?: number;
}

interface Product {
  id: number;
  name: string;
  desc: string;
  price: string;
  priceNum: number;
  img: string;
  tag: string;
  weight: number;
  boxL: number;
  boxW: number;
  boxH: number;
  stock?: number;
  hidden?: boolean;
  status?: ProductStatus;
  images?: string[];
  coverIndex?: number;
  sku?: string;
  shortDesc?: string;
  fullDesc?: string;
  materials?: string;
  dimensions?: string;
  volume?: string;
  careInstructions?: string;
  createdAt?: string;
  updatedAt?: string;
  variantType?: OptionVariantType;
  optionVariants?: OptionVariant[];
}

interface Promocode {
  code: string;
  type: "percent" | "fixed";
  value: number;
  active: boolean;
  usageLimit?: number;
  usageCount: number;
  expiresAt?: string;
}

const TAGS = ["Стакан", "Кружка", "Пиала", "Тарелка", "Боул", "Декор", "Украшения", "Прочее", "Тест"];

const STATUS_OPTIONS: { value: ProductStatus; label: string }[] = [
  { value: "ACTIVE", label: "Активен" },
  { value: "OUT_OF_STOCK", label: "Нет в наличии" },
  { value: "DRAFT", label: "Черновик" },
  { value: "ARCHIVED", label: "Архив" },
];

function statusLabel(s?: ProductStatus) {
  return STATUS_OPTIONS.find(o => o.value === s)?.label ?? "Черновик";
}

const EMPTY_PROMO: Promocode = {
  code: "", type: "percent", value: 10, active: true,
  usageLimit: undefined, usageCount: 0, expiresAt: undefined,
};

const EMPTY: Omit<Product, "id"> = {
  name: "", desc: "", price: "", priceNum: 0,
  img: "", tag: "Стакан", weight: 450,
  boxL: 20, boxW: 15, boxH: 15,
  stock: undefined, status: "DRAFT",
  images: [], coverIndex: undefined,
  sku: "", shortDesc: "", fullDesc: "", materials: "", dimensions: "", volume: "", careInstructions: "",
};

/* ── Session-cookie API helper — no tokens in localStorage, ever ── */
async function api(url: string, opts: RequestInit = {}) {
  return fetch(url, {
    ...opts,
    credentials: "include",
    headers: { "Content-Type": "application/json", ...(opts.headers ?? {}) },
  });
}

/**
 * `res.json()` on a non-JSON body (an unhandled server exception falls back to a
 * plain-text "Internal Server Error" response) throws — and in Safari/WebKit that
 * throws as the cryptic `SyntaxError: The string did not match the expected pattern.`
 * instead of a readable JSON-parse message. Every AI-assist call reads its response
 * through this instead of `res.json()` directly, so a server-side failure always
 * surfaces the normal "попробуйте ещё раз" message, never a raw browser exception.
 */
async function safeJson(res: Response): Promise<any> {
  try {
    return await res.json();
  } catch {
    return null;
  }
}

/**
 * Appends the backend's short requestId (see admin.ts's AI endpoints) to a user-facing error
 * message, when present — e.g. "Не удалось придумать название, попробуйте ещё раз (ID: a1b2c3d4)".
 * Lets the admin report a specific failure instead of just "it sometimes doesn't work", so an
 * intermittent AI failure can be found in server logs by that id afterwards.
 */
function withRequestId(message: string, requestId?: string | null): string {
  return requestId ? `${message} (ID: ${requestId})` : message;
}

function formatDate(iso?: string) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit", year: "2-digit" });
}

/* ── Field input (text/number/date, or multiline textarea) ── */
function Field({ label, value, onChange, type = "text", hint, multiline }: {
  label: string; value: string | number; onChange: (v: string) => void;
  type?: string; hint?: string; multiline?: boolean;
}) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-[11px] tracking-[0.15em] uppercase text-graphite-light font-medium">{label}</span>
      {multiline ? (
        <textarea
          value={value ?? ""}
          onChange={e => onChange(e.target.value)}
          rows={3}
          className="border border-sand rounded-lg px-3 py-2 text-sm font-body bg-warm-white text-graphite focus:outline-none focus:border-graphite transition-colors resize-none"
        />
      ) : (
        <input
          type={type}
          value={value ?? ""}
          onChange={e => onChange(e.target.value)}
          className="border border-sand rounded-lg px-3 py-2 text-sm font-body bg-warm-white text-graphite focus:outline-none focus:border-graphite transition-colors"
        />
      )}
      {hint && <span className="text-[10px] text-beige">{hint}</span>}
    </label>
  );
}

/* ── Status badge ── */
function StatusBadge({ status }: { status?: ProductStatus }) {
  const styles: Record<ProductStatus, string> = {
    ACTIVE: "border-graphite text-graphite",
    OUT_OF_STOCK: "border-accent text-accent",
    DRAFT: "border-beige text-beige",
    ARCHIVED: "border-red-300 text-red-400",
  };
  const s = status ?? "DRAFT";
  return (
    <span className={`text-[10px] tracking-[0.1em] uppercase px-2 py-1 border whitespace-nowrap ${styles[s]}`}>
      {statusLabel(s)}
    </span>
  );
}

/* ── Multi-photo uploader: drag & drop, progress, reorder, cover select ── */
function ImageUploader({ images, coverKey, onImagesChange, onCoverChange, onUploadingChange }: {
  images: string[];
  coverKey: string | undefined;
  onImagesChange: (next: string[]) => void;
  onCoverChange: (key: string) => void;
  onUploadingChange?: (uploading: boolean) => void;
}) {
  const [previewMap, setPreviewMap] = useState<Record<string, string>>({});
  const [progress, setProgress] = useState<Record<string, number>>({});
  const [dragOver, setDragOver] = useState(false);
  const dragIndexRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const unresolved = images.filter(k => !previewMap[k]);
    if (unresolved.length === 0) return;
    (async () => {
      try {
        const r = await api("/api/admin/products/resolve-images", { method: "POST", body: JSON.stringify({ keys: unresolved }) });
        const d = await r.json() as { ok: boolean; urls: string[] };
        if (d.ok) {
          setPreviewMap(m => {
            const next = { ...m };
            unresolved.forEach((k, i) => { next[k] = d.urls[i]; });
            return next;
          });
        }
      } catch { /* ignore preview failures */ }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [images.join("|")]);

  async function handleFiles(files: FileList | File[]) {
    // `images` is a prop snapshot taken once when handleFiles starts — selecting several files
    // at once (or dropping several) used to call onImagesChange([...images, key]) per file with
    // that same stale snapshot, so each upload's state update overwrote the previous one and only
    // the LAST file of a multi-select survived. `current` accumulates locally across the loop so
    // every call carries every file uploaded so far in this batch.
    let current = images;
    onUploadingChange?.(true);
    try {
      for (const file of Array.from(files)) {
        if (!file.type.startsWith("image/")) continue;
        const localUrl = URL.createObjectURL(file);
        try {
          const presignRes = await api("/api/admin/products/upload-url", {
            method: "POST",
            body: JSON.stringify({ filename: file.name, contentType: file.type }),
          });
          const presign = await presignRes.json() as { ok: boolean; url?: string; key?: string };
          if (!presign.ok || !presign.url || !presign.key) continue;
          const { url, key } = presign;
          setPreviewMap(m => ({ ...m, [key]: localUrl }));
          setProgress(p => ({ ...p, [key]: 0 }));
          await new Promise<void>((resolve, reject) => {
            const xhr = new XMLHttpRequest();
            xhr.open("PUT", url);
            xhr.setRequestHeader("Content-Type", file.type);
            xhr.upload.onprogress = e => {
              if (e.lengthComputable) setProgress(p => ({ ...p, [key]: Math.round((e.loaded / e.total) * 100) }));
            };
            xhr.onload = () => (xhr.status >= 200 && xhr.status < 300) ? resolve() : reject(new Error("upload failed"));
            xhr.onerror = () => reject(new Error("upload failed"));
            xhr.send(file);
          });
          current = [...current, key];
          onImagesChange(current);
          setProgress(p => { const next = { ...p }; delete next[key]; return next; });
        } catch {
          URL.revokeObjectURL(localUrl);
        }
      }
    } finally {
      onUploadingChange?.(false);
    }
  }

  function removeAt(idx: number) {
    onImagesChange(images.filter((_, i) => i !== idx));
  }

  function moveTo(from: number, to: number) {
    const next = [...images];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    onImagesChange(next);
  }

  return (
    <div className="flex flex-col gap-3">
      <span className="text-[11px] tracking-[0.15em] uppercase text-graphite-light font-medium">Фотографии товара</span>

      {images.length > 0 && (
        <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
          {images.map((key, idx) => (
            <div
              key={key}
              draggable
              onDragStart={() => { dragIndexRef.current = idx; }}
              onDragOver={e => e.preventDefault()}
              onDrop={() => {
                if (dragIndexRef.current !== null && dragIndexRef.current !== idx) moveTo(dragIndexRef.current, idx);
                dragIndexRef.current = null;
              }}
              className={`relative group rounded-lg overflow-hidden border-2 cursor-move ${coverKey === key ? "border-graphite" : "border-sand"}`}
            >
              {previewMap[key]
                ? <img src={previewMap[key]} alt="" className="w-full h-24 object-cover" />
                : <div className="w-full h-24 bg-sand animate-pulse" />}
              {progress[key] !== undefined && (
                <div className="absolute inset-0 bg-graphite/60 flex items-center justify-center text-warm-white text-xs">{progress[key]}%</div>
              )}
              {coverKey === key && (
                <span className="absolute top-1 left-1 bg-graphite text-warm-white text-[9px] px-1.5 py-0.5 rounded uppercase tracking-wide">Обложка</span>
              )}
              <div className="absolute inset-x-0 bottom-0 flex items-center justify-between opacity-0 group-hover:opacity-100 transition-opacity bg-graphite/75 px-1.5 py-1">
                {coverKey !== key && (
                  <button type="button" onClick={() => onCoverChange(key)} className="text-[9px] text-warm-white hover:underline">Сделать обложкой</button>
                )}
                <button type="button" onClick={() => removeAt(idx)} className="text-[9px] text-red-300 hover:text-red-100 ml-auto">Удалить</button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div
        onDragOver={e => { e.preventDefault(); setDragOver(true); }}
        onDragLeave={() => setDragOver(false)}
        onDrop={e => { e.preventDefault(); setDragOver(false); if (e.dataTransfer.files) handleFiles(e.dataTransfer.files); }}
        onClick={() => fileInputRef.current?.click()}
        className={`border-2 border-dashed rounded-lg px-4 py-6 text-center cursor-pointer transition-colors ${dragOver ? "border-graphite bg-sand/30" : "border-sand hover:border-graphite/50"}`}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={e => { if (e.target.files) handleFiles(e.target.files); e.target.value = ""; }}
        />
        <p className="text-sm text-graphite-light">Перетащите фото сюда или нажмите, чтобы выбрать</p>
        <p className="text-[11px] text-beige mt-1">Можно загрузить сразу несколько. Первое фото — обложка, если не выбрано другое.</p>
      </div>
    </div>
  );
}

const VARIANT_TYPE_OPTIONS: { value: OptionVariantType | "none"; label: string }[] = [
  { value: "inscription", label: "Надписи" },
  { value: "color", label: "Цвету" },
  { value: "color_inscription", label: "Цвету и надписи" },
  { value: "none", label: "Без вариантов" },
];

/* ── Manual variant editor: type picker, variant rows, photo→variant assignment.
     Independent of AI — AI (analyze-photos) only pre-fills this via Apply; everything
     here stays fully editable by hand, exactly as section 7/8/12 of the spec requires. ── */
function VariantEditor({ variantType, onVariantTypeChange, variants, images, onAdd, onUpdate, onRemove, onTogglePhoto }: {
  variantType: OptionVariantType | "none";
  onVariantTypeChange: (t: OptionVariantType | "none") => void;
  variants: OptionVariant[];
  images: string[];
  onAdd: () => void;
  onUpdate: (id: string, patch: Partial<OptionVariant>) => void;
  onRemove: (id: string) => void;
  onTogglePhoto: (id: string, key: string) => void;
}) {
  const [previewMap, setPreviewMap] = useState<Record<string, string>>({});

  useEffect(() => {
    const unresolved = images.filter(k => !previewMap[k]);
    if (unresolved.length === 0) return;
    (async () => {
      try {
        const r = await api("/api/admin/products/resolve-images", { method: "POST", body: JSON.stringify({ keys: unresolved }) });
        const d = await r.json() as { ok: boolean; urls: string[] };
        if (d.ok) setPreviewMap(m => { const next = { ...m }; unresolved.forEach((k, i) => { next[k] = d.urls[i]; }); return next; });
      } catch { /* ignore preview failures */ }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [images.join("|")]);

  const showInscription = variantType === "inscription" || variantType === "color_inscription";
  const showColor = variantType === "color" || variantType === "color_inscription";

  return (
    <div className="flex flex-col gap-3">
      <span className="text-[11px] tracking-[0.15em] uppercase text-graphite-light font-medium">Разделять варианты по:</span>
      <div className="flex flex-wrap gap-3">
        {VARIANT_TYPE_OPTIONS.map(o => (
          <label key={o.value} className="flex items-center gap-1.5 text-sm text-graphite cursor-pointer">
            <input type="radio" name="variantType" checked={variantType === o.value} onChange={() => onVariantTypeChange(o.value)} />
            {o.label}
          </label>
        ))}
      </div>

      {variantType !== "none" && (
        <div className="flex flex-col gap-3">
          {variants.map((v, idx) => (
            <div key={v.id} className="border border-sand rounded-lg p-3 flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] tracking-[0.1em] uppercase text-beige">{String(idx + 1).padStart(2, "0")}</span>
                <button type="button" onClick={() => onRemove(v.id)} className="text-[11px] text-red-400 hover:text-red-600">Удалить</button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <Field label="Название варианта" value={v.label} onChange={val => onUpdate(v.id, { label: val })} hint="Как увидит покупатель" />
                <Field label="Остаток (шт.), необязательно" value={v.stock ?? ""} onChange={val => onUpdate(v.id, { stock: val === "" ? undefined : Number(val) })} type="number" />
                {showInscription && (
                  <Field label="Надпись" value={v.inscription ?? ""} onChange={val => onUpdate(v.id, { inscription: val })} />
                )}
                {showColor && (
                  <Field label="Цвет" value={v.color ?? ""} onChange={val => onUpdate(v.id, { color: val })} hint='Например: "молочная"' />
                )}
              </div>
              {images.length > 0 && (
                <div className="flex flex-col gap-1">
                  <span className="text-[10px] tracking-[0.1em] uppercase text-beige">Фотографии этого варианта</span>
                  <div className="flex flex-wrap gap-2">
                    {images.map(key => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => onTogglePhoto(v.id, key)}
                        className={`w-14 h-14 rounded-md overflow-hidden border-2 ${v.photoKeys?.includes(key) ? "border-graphite" : "border-sand opacity-60"}`}
                      >
                        {previewMap[key]
                          ? <img src={previewMap[key]} alt="" className="w-full h-full object-cover" />
                          : <div className="w-full h-full bg-sand animate-pulse" />}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ))}
          <button type="button" onClick={onAdd}
            className="self-start px-3 py-1.5 border border-sand text-xs rounded-md text-graphite-light hover:border-graphite transition-colors">
            + Добавить вариант
          </button>
        </div>
      )}
    </div>
  );
}

/* ── Product form modal ── */
function ProductModal({ product, onSave, onClose }: {
  product: Partial<Product> & { id?: number };
  onSave: (p: Partial<Product>) => Promise<void>;
  onClose: () => void;
}) {
  const [form, setForm] = useState<Omit<Product, "id">>({
    name: product.name ?? "",
    desc: product.desc ?? "",
    price: product.price ?? "",
    priceNum: product.priceNum ?? 0,
    img: product.img ?? "",
    tag: product.tag ?? "Стакан",
    weight: product.weight ?? 450,
    boxL: product.boxL ?? 20,
    boxW: product.boxW ?? 15,
    boxH: product.boxH ?? 15,
    stock: product.stock,
    status: product.status ?? "DRAFT",
    sku: product.sku ?? "",
    shortDesc: product.shortDesc ?? "",
    fullDesc: product.fullDesc ?? "",
    materials: product.materials ?? "",
    dimensions: product.dimensions ?? "",
    volume: product.volume ?? "",
    careInstructions: product.careInstructions ?? "",
  });
  const [images, setImages] = useState<string[]>(product.images ?? []);
  const [coverKey, setCoverKey] = useState<string | undefined>(
    product.images && product.images.length > 0 ? product.images[Math.min(product.coverIndex ?? 0, product.images.length - 1)] : undefined
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState("");
  const [aiPreview, setAiPreview] = useState<{ desc: string; fullDesc: string } | null>(null);

  /* ── AI product name (Stage 3, additive) — never auto-applies, admin must click Применить ── */
  const [nameLoading, setNameLoading] = useState(false);
  const [nameError, setNameError] = useState("");
  const [nameSuggestions, setNameSuggestions] = useState<string[] | null>(null);

  /* ── Variant system (Stage 3, additive) — manual editor + optional AI photo analysis ── */
  const [variantType, setVariantType] = useState<OptionVariantType | "none">(product.variantType ?? "none");
  const [optionVariants, setOptionVariants] = useState<OptionVariant[]>(product.optionVariants ?? []);
  const [photoLoading, setPhotoLoading] = useState(false);
  const [photoError, setPhotoError] = useState("");
  const [photoResult, setPhotoResult] = useState<{
    productRelationship: string; variantType: OptionVariantType | null; confidence: number | null;
    suggestedProductName: string | null; alternativeNames: string[];
    variants: { label: string; inscription?: string; color?: string; photoKeys: string[] }[];
    note: string | null;
  } | null>(null);

  /* ── Tracks whether ImageUploader is mid-upload (presign + PUT to storage in flight).
     `images` only gains a key AFTER its upload fully resolves (see ImageUploader.handleFiles),
     so a brand-new unsaved product's `images` array can still be empty/incomplete right after
     photos are selected but before upload finishes — clicking the AI buttons in that window
     sends too few/no real keys. Gates the AI buttons below; does not change the uploader itself. ── */
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    if (!coverKey && images.length > 0) setCoverKey(images[0]);
    if (coverKey && !images.includes(coverKey)) setCoverKey(images[0]);
  }, [images, coverKey]);

  const set = (key: keyof typeof form) => (v: string) =>
    setForm(prev => ({ ...prev, [key]: ["priceNum", "weight", "boxL", "boxW", "boxH", "stock"].includes(key) ? (v === "" ? undefined : Number(v)) : v }));

  async function handleSave() {
    if (!form.name.trim()) { setError("Введите название"); return; }
    if (!form.priceNum) { setError("Введите цену (число)"); return; }
    setSaving(true);
    setError("");
    const coverIndex = images.length > 0 ? Math.max(0, images.indexOf(coverKey ?? images[0])) : undefined;
    // "Без вариантов" (or an empty list) saves exactly like a legacy product — no variant fields at all.
    const variantPayload = variantType !== "none" && optionVariants.length > 0
      ? { variantType, optionVariants }
      : { variantType: undefined, optionVariants: undefined };
    try {
      await onSave({ ...form, images, coverIndex, ...variantPayload });
      onClose();
    } catch (e: any) { setError(e.message ?? "Ошибка сохранения"); }
    setSaving(false);
  }

  async function handleGenerateName() {
    setNameLoading(true);
    setNameError("");
    setNameSuggestions(null);
    try {
      const res = await api("/api/admin/ai/generate-name", {
        method: "POST",
        body: JSON.stringify({
          tag: form.tag, materials: form.materials, dimensions: form.dimensions,
          desc: form.desc, fullDesc: form.fullDesc, images,
        }),
      });
      const data = await safeJson(res);
      if (!res.ok || !data?.ok) throw new Error(withRequestId(data?.error ?? "Не удалось придумать название", data?.requestId));
      setNameSuggestions(data.names);
    } catch (e: any) {
      setNameError(e.message ?? "Не удалось придумать название");
    }
    setNameLoading(false);
  }

  function applyNameSuggestion(name: string) {
    setForm(prev => ({ ...prev, name }));
    setNameSuggestions(null);
  }

  function dismissNameSuggestion(name: string) {
    setNameSuggestions(prev => (prev ? prev.filter(n => n !== name) : prev));
  }

  async function handleAnalyzePhotos() {
    setPhotoLoading(true);
    setPhotoError("");
    setPhotoResult(null);
    try {
      const res = await api("/api/admin/ai/analyze-photos", {
        method: "POST",
        body: JSON.stringify({ images, tag: form.tag, materials: form.materials, dimensions: form.dimensions }),
      });
      const data = await safeJson(res);
      if (!res.ok || !data?.ok) throw new Error(withRequestId(data?.error ?? "Не удалось проанализировать фотографии", data?.requestId));
      setPhotoResult(data.result);
    } catch (e: any) {
      setPhotoError(e.message ?? "Не удалось проанализировать фотографии");
    }
    setPhotoLoading(false);
  }

  /** Explicit admin confirmation only — populates the normal editor fields, never saves by itself. */
  function applyPhotoResult() {
    if (!photoResult) return;
    if (photoResult.variantType) setVariantType(photoResult.variantType);
    if (photoResult.variants.length > 0) {
      setOptionVariants(photoResult.variants.map((v, i) => ({
        id: `ai-${Date.now()}-${i}`,
        label: v.label,
        inscription: v.inscription,
        color: v.color,
        photoKeys: v.photoKeys,
      })));
    }
    if (photoResult.suggestedProductName) setForm(prev => ({ ...prev, name: photoResult.suggestedProductName! }));
    setPhotoResult(null);
  }

  /** Keeps the detected variant type as a starting point, but leaves rows empty for the admin to fill in by hand. */
  function editPhotoResultManually() {
    if (!photoResult) return;
    if (photoResult.variantType) setVariantType(photoResult.variantType);
    setPhotoResult(null);
  }

  function addVariantRow() {
    setOptionVariants(prev => [...prev, { id: `v-${Date.now()}-${prev.length}`, label: "", photoKeys: [] }]);
  }

  function updateVariantRow(id: string, patch: Partial<OptionVariant>) {
    setOptionVariants(prev => prev.map(v => (v.id === id ? { ...v, ...patch } : v)));
  }

  function removeVariantRow(id: string) {
    setOptionVariants(prev => prev.filter(v => v.id !== id));
  }

  function toggleVariantPhoto(id: string, key: string) {
    setOptionVariants(prev => prev.map(v => {
      if (v.id !== id) return v;
      const keys = v.photoKeys ?? [];
      return { ...v, photoKeys: keys.includes(key) ? keys.filter(k => k !== key) : [...keys, key] };
    }));
  }

  async function handleGenerateDescription() {
    if (!form.name.trim()) { setAiError("Введите название товара"); return; }
    setAiLoading(true);
    setAiError("");
    setAiPreview(null);
    try {
      const res = await api("/api/admin/ai/generate-description", {
        method: "POST",
        body: JSON.stringify({
          name: form.name, tag: form.tag, materials: form.materials,
          dimensions: form.dimensions, volume: form.volume, careInstructions: form.careInstructions,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error ?? "Не удалось сгенерировать описание");
      setAiPreview({ desc: data.desc, fullDesc: data.fullDesc });
    } catch (e: any) {
      setAiError(e.message ?? "Не удалось сгенерировать описание");
    }
    setAiLoading(false);
  }

  function applyAiPreview() {
    if (!aiPreview) return;
    setForm(prev => ({ ...prev, desc: aiPreview.desc, fullDesc: aiPreview.fullDesc }));
    setAiPreview(null);
  }

  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-graphite/60 backdrop-blur-sm">
      <div className="bg-warm-white w-full max-w-2xl max-h-[90vh] overflow-y-auto shadow-2xl rounded-2xl">
        <div className="flex items-center justify-between px-6 py-4 border-b border-sand sticky top-0 bg-warm-white z-10">
          <h2 className="font-display text-xl font-light text-graphite">
            {product.id !== undefined ? "Редактировать товар" : "Новый товар"}
          </h2>
          <button onClick={onClose} className="text-beige hover:text-graphite transition-colors text-2xl leading-none">×</button>
        </div>
        <div className="p-6 grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="sm:col-span-2">
            <Field label="Название" value={form.name} onChange={set("name")} />
            <div className="flex items-center gap-3 mt-2">
              <button
                type="button"
                onClick={handleGenerateName}
                disabled={nameLoading || uploading}
                className="px-4 py-2 text-xs tracking-[0.1em] uppercase border border-graphite text-graphite rounded-lg hover:bg-graphite hover:text-warm-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {nameLoading ? "Придумываю…" : uploading ? "Дождитесь загрузки фотографий" : "✨ Придумать название"}
              </button>
              {nameError && <span className="text-red-600 text-xs">{nameError}</span>}
            </div>
            {nameSuggestions && nameSuggestions.length > 0 && (
              <div className="border border-accent/60 bg-accent/5 rounded-lg p-3 mt-2 space-y-2">
                <p className="text-[11px] tracking-[0.15em] uppercase text-graphite-light font-medium">Предложения AI — название не применено</p>
                {nameSuggestions.map(n => (
                  <div key={n} className="flex flex-wrap items-center justify-between gap-2 py-1 border-b border-sand/60 last:border-0">
                    <span className="text-sm text-graphite">{n}</span>
                    <div className="flex gap-2">
                      <button type="button" onClick={() => applyNameSuggestion(n)}
                        className="px-3 py-1 bg-graphite text-warm-white text-[11px] rounded-md hover:bg-accent transition-colors">
                        Применить
                      </button>
                      <button type="button" onClick={() => dismissNameSuggestion(n)}
                        className="px-3 py-1 border border-sand text-[11px] rounded-md text-graphite-light hover:border-graphite transition-colors">
                        Отклонить
                      </button>
                    </div>
                  </div>
                ))}
                <button type="button" onClick={handleGenerateName}
                  className="text-[11px] text-beige hover:text-graphite underline transition-colors">
                  Другой вариант
                </button>
              </div>
            )}
          </div>

          <div className="sm:col-span-2">
            <ImageUploader
              images={images}
              coverKey={coverKey}
              onImagesChange={setImages}
              onCoverChange={setCoverKey}
              onUploadingChange={setUploading}
            />
          </div>

          {images.length === 0 && (
            <div className="sm:col-span-2">
              <Field label="Фото (путь), если без загрузки" value={form.img} onChange={set("img")} hint='Например: /item-pause.jpg — используется, только если фото выше не загружены' />
            </div>
          )}

          <div className="sm:col-span-2 border border-sand rounded-lg p-4 space-y-4">
            <p className="text-[11px] tracking-[0.15em] uppercase text-beige font-medium">AI-помощник и варианты</p>

            {images.length >= 2 && (
              <div className="flex flex-col gap-2">
                <div className="flex items-center gap-3 flex-wrap">
                  <button
                    type="button"
                    onClick={handleAnalyzePhotos}
                    disabled={photoLoading || uploading}
                    className="px-4 py-2 text-xs tracking-[0.1em] uppercase border border-graphite text-graphite rounded-lg hover:bg-graphite hover:text-warm-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {photoLoading ? "Анализирую…" : uploading ? "Дождитесь загрузки фотографий" : "✨ Проанализировать фотографии"}
                  </button>
                  {photoError && <span className="text-red-600 text-xs">{photoError}</span>}
                </div>

                {photoResult && (
                  <div className="border border-accent/60 bg-accent/5 rounded-lg p-3 space-y-2">
                    <p className="text-[11px] tracking-[0.15em] uppercase text-graphite-light font-medium">AI определил — черновик, не применён</p>
                    <p className="text-sm text-graphite">
                      {photoResult.productRelationship === "same_product_variants" && "Один товар с вариантами"}
                      {photoResult.productRelationship === "separate_products" && "Похоже, это разные товары"}
                      {photoResult.productRelationship === "uncertain" && "Не уверен — нужно решение админа"}
                      {photoResult.variantType && (
                        <span className="text-beige">
                          {" · Тип: "}
                          {photoResult.variantType === "inscription" ? "Надпись" : photoResult.variantType === "color" ? "Цвет" : "Цвет и надпись"}
                        </span>
                      )}
                      {typeof photoResult.confidence === "number" && (
                        <span className="text-beige"> · Уверенность: {Math.round(photoResult.confidence * 100)}%</span>
                      )}
                    </p>
                    {photoResult.note && <p className="text-sm text-graphite-light italic">{photoResult.note}</p>}
                    {photoResult.suggestedProductName && (
                      <p className="text-sm text-graphite"><span className="text-beige">Название: </span>{photoResult.suggestedProductName}</p>
                    )}
                    {photoResult.alternativeNames.length > 0 && (
                      <p className="text-sm text-graphite-light"><span className="text-beige">Другие варианты: </span>{photoResult.alternativeNames.join(", ")}</p>
                    )}
                    {photoResult.variants.length > 0 && (
                      <ol className="text-sm text-graphite space-y-1 list-decimal list-inside">
                        {photoResult.variants.map((v, i) => (
                          <li key={i}>{v.label}{v.inscription ? ` — «${v.inscription}»` : ""}{v.color ? ` — ${v.color}` : ""}</li>
                        ))}
                      </ol>
                    )}
                    <div className="flex gap-2 pt-1 flex-wrap">
                      <button type="button" onClick={applyPhotoResult}
                        className="px-3 py-1.5 bg-graphite text-warm-white text-xs rounded-md hover:bg-accent transition-colors">
                        Применить
                      </button>
                      <button type="button" onClick={editPhotoResultManually}
                        className="px-3 py-1.5 border border-sand text-xs rounded-md text-graphite-light hover:border-graphite transition-colors">
                        Изменить вручную
                      </button>
                      <button type="button" onClick={() => setPhotoResult(null)}
                        className="px-3 py-1.5 border border-sand text-xs rounded-md text-graphite-light hover:border-graphite transition-colors">
                        Игнорировать
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            <VariantEditor
              variantType={variantType}
              onVariantTypeChange={setVariantType}
              variants={optionVariants}
              images={images}
              onAdd={addVariantRow}
              onUpdate={updateVariantRow}
              onRemove={removeVariantRow}
              onTogglePhoto={toggleVariantPhoto}
            />
          </div>

          <div className="sm:col-span-2">
            <Field label="Короткое описание (для карточки)" value={form.desc} onChange={set("desc")} />
          </div>

          <div className="sm:col-span-2 flex flex-col gap-2">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={handleGenerateDescription}
                disabled={aiLoading || !form.name.trim()}
                className="px-4 py-2 text-xs tracking-[0.1em] uppercase border border-graphite text-graphite rounded-lg hover:bg-graphite hover:text-warm-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {aiLoading ? "Генерирую…" : "✨ Сгенерировать описание (AI)"}
              </button>
              {aiError && <span className="text-red-600 text-xs">{aiError}</span>}
            </div>
            {aiPreview && (
              <div className="border border-accent/60 bg-accent/5 rounded-lg p-3 space-y-2">
                <p className="text-[11px] tracking-[0.15em] uppercase text-graphite-light font-medium">Черновик от AI — не применён</p>
                <p className="text-sm text-graphite"><span className="text-beige">Короткое: </span>{aiPreview.desc}</p>
                <p className="text-sm text-graphite"><span className="text-beige">Полное: </span>{aiPreview.fullDesc}</p>
                <div className="flex gap-2 pt-1">
                  <button type="button" onClick={applyAiPreview}
                    className="px-3 py-1.5 bg-graphite text-warm-white text-xs rounded-md hover:bg-accent transition-colors">
                    Применить (заменит текущий текст)
                  </button>
                  <button type="button" onClick={() => setAiPreview(null)}
                    className="px-3 py-1.5 border border-sand text-xs rounded-md text-graphite-light hover:border-graphite transition-colors">
                    Отклонить
                  </button>
                </div>
              </div>
            )}
          </div>

          <Field label="Цена (текст)" value={form.price} onChange={set("price")} hint='Например: "от 1 900 ₽"' />
          <Field label="Цена (число, ₽)" value={form.priceNum} onChange={set("priceNum")} type="number" hint="Для корзины и оплаты" />

          <label className="flex flex-col gap-1">
            <span className="text-[11px] tracking-[0.15em] uppercase text-graphite-light font-medium">Категория</span>
            <select
              value={form.tag}
              onChange={e => setForm(prev => ({ ...prev, tag: e.target.value }))}
              className="border border-sand rounded-lg px-3 py-2 text-sm font-body bg-warm-white text-graphite focus:outline-none focus:border-graphite transition-colors"
            >
              {TAGS.map(t => <option key={t}>{t}</option>)}
            </select>
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-[11px] tracking-[0.15em] uppercase text-graphite-light font-medium">Статус</span>
            <select
              value={form.status}
              onChange={e => setForm(prev => ({ ...prev, status: e.target.value as ProductStatus }))}
              className="border border-sand rounded-lg px-3 py-2 text-sm font-body bg-warm-white text-graphite focus:outline-none focus:border-graphite transition-colors"
            >
              {STATUS_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </label>

          <Field label="Остаток (шт.)" value={form.stock ?? ""} onChange={set("stock")} type="number" hint="0 — товар автоматически помечается «Нет в наличии»" />
          <Field label="Артикул (SKU)" value={form.sku ?? ""} onChange={set("sku")} hint="Необязательно" />

          <Field label="Вес с упаковкой (г)" value={form.weight} onChange={set("weight")} type="number" />
          <Field label="Коробка: длина (см)" value={form.boxL} onChange={set("boxL")} type="number" />
          <Field label="Коробка: ширина (см)" value={form.boxW} onChange={set("boxW")} type="number" />
          <Field label="Коробка: высота (см)" value={form.boxH} onChange={set("boxH")} type="number" />

          <div className="sm:col-span-2 border-t border-sand pt-4 mt-1">
            <p className="text-[11px] tracking-[0.15em] uppercase text-beige font-medium mb-3">Дополнительно (необязательно)</p>
          </div>

          <div className="sm:col-span-2">
            <Field label="Полное описание" value={form.fullDesc ?? ""} onChange={set("fullDesc")} multiline />
          </div>
          <Field label="Материалы" value={form.materials ?? ""} onChange={set("materials")} />
          <Field label="Размеры (примерно)" value={form.dimensions ?? ""} onChange={set("dimensions")} hint='Например: "10 × 8 см"' />
          <Field label="Объём" value={form.volume ?? ""} onChange={set("volume")} hint='Например: "250 мл", если применимо' />
          <div className="sm:col-span-2">
            <Field label="Уход за изделием" value={form.careInstructions ?? ""} onChange={set("careInstructions")} multiline />
          </div>

          {error && <p className="sm:col-span-2 text-red-600 text-sm">{error}</p>}
        </div>
        <div className="px-6 pb-6 flex gap-3 justify-end sticky bottom-0 bg-warm-white pt-2">
          <button onClick={onClose} className="px-6 py-2.5 border border-sand rounded-lg text-sm font-body text-graphite-light hover:border-graphite transition-colors">
            Отмена
          </button>
          <button onClick={handleSave} disabled={saving}
            className="px-6 py-2.5 bg-graphite text-warm-white text-sm font-body hover:bg-accent transition-colors disabled:opacity-50">
            {saving ? "Сохранение..." : "Сохранить"}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ── Promocode form modal ── */
function PromoModal({ promo, onSave, onClose }: {
  promo: Promocode & { isNew?: boolean };
  onSave: (p: Promocode) => Promise<void>;
  onClose: () => void;
}) {
  const [form, setForm] = useState<Promocode>({
    code: promo.code ?? "",
    type: promo.type ?? "percent",
    value: promo.value ?? 10,
    active: promo.active ?? true,
    usageLimit: promo.usageLimit,
    usageCount: promo.usageCount ?? 0,
    expiresAt: promo.expiresAt,
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function handleSave() {
    if (!form.code.trim()) { setError("Введите код промокода"); return; }
    if (!form.value || form.value <= 0) { setError("Введите значение скидки больше 0"); return; }
    if (form.type === "percent" && form.value > 100) { setError("Процент не может быть больше 100"); return; }
    setSaving(true);
    setError("");
    try { await onSave({ ...form, code: form.code.trim().toUpperCase() }); onClose(); }
    catch (e: any) { setError(e.message ?? "Ошибка сохранения"); }
    setSaving(false);
  }

  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-graphite/60 backdrop-blur-sm">
      <div className="bg-warm-white w-full max-w-lg max-h-[90vh] overflow-y-auto shadow-2xl rounded-2xl">
        <div className="flex items-center justify-between px-6 py-4 border-b border-sand">
          <h2 className="font-display text-xl font-light text-graphite">
            {promo.isNew ? "Новый промокод" : "Редактировать промокод"}
          </h2>
          <button onClick={onClose} className="text-beige hover:text-graphite transition-colors text-2xl leading-none">×</button>
        </div>
        <div className="p-6 grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="sm:col-span-2">
            <Field
              label="Код промокода"
              value={form.code}
              onChange={v => setForm(prev => ({ ...prev, code: v.toUpperCase() }))}
              hint="Например: NIKOLOS10. Клиент вводит его в корзине"
            />
          </div>

          <label className="flex flex-col gap-1">
            <span className="text-[11px] tracking-[0.15em] uppercase text-graphite-light font-medium">Тип скидки</span>
            <select
              value={form.type}
              onChange={e => setForm(prev => ({ ...prev, type: e.target.value as "percent" | "fixed" }))}
              className="border border-sand rounded-lg px-3 py-2 text-sm font-body bg-warm-white text-graphite focus:outline-none focus:border-graphite transition-colors"
            >
              <option value="percent">Процент (%)</option>
              <option value="fixed">Фиксированная сумма (₽)</option>
            </select>
          </label>

          <Field
            label={form.type === "percent" ? "Скидка (%)" : "Скидка (₽)"}
            value={form.value}
            onChange={v => setForm(prev => ({ ...prev, value: v === "" ? 0 : Number(v) }))}
            type="number"
          />

          <Field
            label="Лимит использований"
            value={form.usageLimit ?? ""}
            onChange={v => setForm(prev => ({ ...prev, usageLimit: v === "" ? undefined : Number(v) }))}
            type="number"
            hint="Оставьте пустым — без ограничений"
          />

          <Field
            label="Действует до"
            value={form.expiresAt ? form.expiresAt.slice(0, 10) : ""}
            onChange={v => setForm(prev => ({ ...prev, expiresAt: v === "" ? undefined : new Date(v).toISOString() }))}
            type="date"
            hint="Оставьте пустым — бессрочно"
          />

          <label className="flex items-center gap-3 cursor-pointer sm:col-span-2">
            <input
              type="checkbox"
              checked={form.active}
              onChange={e => setForm(prev => ({ ...prev, active: e.target.checked }))}
              className="w-4 h-4 accent-graphite"
            />
            <span className="text-sm text-graphite-light">Промокод активен</span>
          </label>

          {!promo.isNew && (
            <p className="sm:col-span-2 text-[12px] text-beige">Использован {form.usageCount} раз(а)</p>
          )}

          {error && <p className="sm:col-span-2 text-red-600 text-sm">{error}</p>}
        </div>
        <div className="px-6 pb-6 flex gap-3 justify-end">
          <button onClick={onClose} className="px-6 py-2.5 border border-sand rounded-lg text-sm font-body text-graphite-light hover:border-graphite transition-colors">
            Отмена
          </button>
          <button onClick={handleSave} disabled={saving}
            className="px-6 py-2.5 bg-graphite text-warm-white text-sm font-body hover:bg-accent transition-colors disabled:opacity-50">
            {saving ? "Сохранение..." : "Сохранить"}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ── Help modal ── */
function HelpModal({ onClose }: { onClose: () => void }) {
  const steps = [
    "Нажмите «+ Новый товар». Обязательны только название и цена — остальное можно оставить пустым и заполнить позже.",
    "Загрузите фото — перетащите несколько сразу или нажмите на область загрузки. Отметьте обложку кнопкой «Сделать обложкой», перетаскивайте фото, чтобы изменить порядок.",
    "Новый товар сохраняется как «Черновик» — он не виден на сайте. Когда всё готово, откройте товар и поставьте статус «Активен».",
    "Остаток меняйте кнопками «+/−» прямо в списке. При остатке 0 товар автоматически становится «Нет в наличии» — купить его будет нельзя.",
    "Если товар больше не продаётся, но может понадобиться позже — нажмите «Архивировать», а не «Удалить». Архивные товары можно восстановить в любой момент.",
    "«Удалить» — безвозвратно. Используйте только для явных ошибок, например тестовых товаров.",
    "«Дублировать» создаёт копию товара (категория, описание, материалы, цена) как новый черновик — без остатка и истории заказов.",
  ];
  return (
    <div className="fixed inset-0 z-[300] flex items-center justify-center p-4 bg-graphite/60 backdrop-blur-sm">
      <div className="bg-warm-white p-8 max-w-lg w-full shadow-2xl flex flex-col gap-5 rounded-2xl max-h-[85vh] overflow-y-auto">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-xl font-light text-graphite">Как пользоваться панелью</h3>
          <button onClick={onClose} className="text-beige hover:text-graphite transition-colors text-2xl leading-none">×</button>
        </div>
        <ol className="flex flex-col gap-3 text-sm text-graphite-light list-decimal list-inside">
          {steps.map((s, i) => <li key={i}>{s}</li>)}
        </ol>
        <button onClick={onClose} className="self-end px-6 py-2.5 bg-graphite text-warm-white text-sm font-body hover:bg-accent transition-colors">
          Понятно
        </button>
      </div>
    </div>
  );
}

/* ══════════════════════════════════════════════════════════
   MAIN ADMIN PAGE
══════════════════════════════════════════════════════════ */
export default function AdminPage() {
  const [location, setLocation] = useLocation();
  const [authed, setAuthed] = useState<boolean | null>(null);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState("");
  const [loginLoading, setLoginLoading] = useState(false);

  const [tab, setTab] = useState<"products" | "promocodes" | "showcase">("products");

  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(false);
  const [editProduct, setEditProduct] = useState<Product | null | "new">(null);
  const [deleteId, setDeleteId] = useState<number | null>(null);
  const [filterTag, setFilterTag] = useState("Все");
  const [filterStatus, setFilterStatus] = useState<"Все" | ProductStatus>("Все");
  const [search, setSearch] = useState("");
  const [toast, setToast] = useState("");
  const [menuOpenId, setMenuOpenId] = useState<number | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const dragProductIdRef = useRef<number | null>(null);
  const [reordering, setReordering] = useState(false);

  const [promocodes, setPromocodes] = useState<Promocode[]>([]);
  const [promoLoading, setPromoLoading] = useState(false);
  const [editPromo, setEditPromo] = useState<(Promocode & { isNew?: boolean }) | null>(null);
  const [deletePromoCode, setDeletePromoCode] = useState<string | null>(null);

  function showToast(msg: string) {
    setToast(msg);
    setTimeout(() => setToast(""), 2500);
  }

  /* ── Session check on mount ── */
  useEffect(() => {
    (async () => {
      try {
        const r = await api("/api/admin/me");
        setAuthed(r.ok);
      } catch { setAuthed(false); }
    })();
  }, []);

  /* ── Route guard: /admin needs a session, /admin/login redirects once already in ── */
  useEffect(() => {
    if (authed === null) return;
    if (authed && location === "/admin/login") setLocation("/admin");
    if (!authed && location === "/admin") setLocation("/admin/login");
  }, [authed, location, setLocation]);

  const loadProducts = useCallback(async () => {
    setLoading(true);
    try {
      const r = await api("/api/admin/products");
      if (r.status === 401) { setAuthed(false); return; }
      const d = await r.json() as { ok: boolean; products: Product[] };
      if (d.ok) setProducts(d.products);
    } catch { /* ignore */ }
    setLoading(false);
  }, []);

  const loadPromocodes = useCallback(async () => {
    setPromoLoading(true);
    try {
      const r = await api("/api/admin/promocodes");
      if (r.status === 401) { setAuthed(false); return; }
      const d = await r.json() as { ok: boolean; promocodes: Promocode[] };
      if (d.ok) setPromocodes(d.promocodes);
    } catch { /* ignore */ }
    setPromoLoading(false);
  }, []);

  useEffect(() => { if (authed) { loadProducts(); loadPromocodes(); } }, [authed, loadProducts, loadPromocodes]);

  async function handleLogin() {
    setLoginLoading(true); setLoginError("");
    try {
      const r = await api("/api/admin/login", {
        method: "POST",
        body: JSON.stringify({ username, password }),
      });
      const d = await r.json() as { ok: boolean; error?: string };
      if (d.ok) {
        setAuthed(true);
        setLocation("/admin");
      } else {
        setLoginError(d.error ?? "Ошибка входа");
      }
    } catch { setLoginError("Нет соединения"); }
    setLoginLoading(false);
  }

  async function handleLogout() {
    try { await api("/api/admin/logout", { method: "POST" }); } catch { /* ignore */ }
    setAuthed(false);
    setProducts([]);
    setLocation("/admin/login");
  }

  async function handleSave(data: Partial<Product>) {
    if (editProduct === "new") {
      const r = await api("/api/admin/products", { method: "POST", body: JSON.stringify(data) });
      const d = await r.json() as { ok: boolean; error?: string };
      if (!d.ok) throw new Error(d.error ?? "Не удалось создать товар");
      showToast("Товар добавлен");
    } else if (editProduct) {
      const r = await api(`/api/admin/products/${editProduct.id}`, { method: "PUT", body: JSON.stringify(data) });
      const d = await r.json() as { ok: boolean; error?: string };
      if (!d.ok) throw new Error(d.error ?? "Не удалось обновить товар");
      showToast("Сохранено");
    }
    await loadProducts();
  }

  async function handleDelete(id: number) {
    await api(`/api/admin/products/${id}`, { method: "DELETE" });
    setDeleteId(null);
    showToast("Удалено");
    await loadProducts();
  }

  async function handleArchive(p: Product) {
    await api(`/api/admin/products/${p.id}/archive`, { method: "POST" });
    setMenuOpenId(null);
    showToast("Товар архивирован");
    await loadProducts();
  }

  async function handleRestore(p: Product) {
    await api(`/api/admin/products/${p.id}/restore`, { method: "POST" });
    setMenuOpenId(null);
    showToast("Товар восстановлен");
    await loadProducts();
  }

  async function handleDuplicate(p: Product) {
    await api(`/api/admin/products/${p.id}/duplicate`, { method: "POST" });
    setMenuOpenId(null);
    showToast("Товар продублирован как черновик");
    await loadProducts();
  }

  /* ── Product list order: persists to /api/admin/products/reorder, which is what
     the public catalog renders in (products.ts returns store order as-is). Only
     enabled on the full, unfiltered list — reordering a filtered subset can't map
     cleanly back onto full order, so drag/arrows are disabled while filtered. */
  const canReorder = filterTag === "Все" && filterStatus === "Все" && search === "";

  async function persistOrder(next: Product[]) {
    setProducts(next);
    setReordering(true);
    try {
      await api("/api/admin/products/reorder", { method: "POST", body: JSON.stringify({ ids: next.map(p => p.id) }) });
    } catch { /* optimistic — a failed save just gets overwritten on next load */ }
    setReordering(false);
  }

  function moveProduct(id: number, direction: -1 | 1) {
    const idx = products.findIndex(p => p.id === id);
    const swapWith = idx + direction;
    if (idx === -1 || swapWith < 0 || swapWith >= products.length) return;
    const next = [...products];
    [next[idx], next[swapWith]] = [next[swapWith], next[idx]];
    persistOrder(next);
  }

  function handleRowDrop(targetId: number) {
    const fromId = dragProductIdRef.current;
    dragProductIdRef.current = null;
    if (fromId === null || fromId === targetId) return;
    const next = [...products];
    const fromIdx = next.findIndex(p => p.id === fromId);
    const toIdx = next.findIndex(p => p.id === targetId);
    if (fromIdx === -1 || toIdx === -1) return;
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    persistOrder(next);
  }

  async function adjustStock(p: Product, delta: number) {
    const current = p.stock ?? null;
    const next = current === null ? (delta > 0 ? delta : 0) : Math.max(0, current + delta);
    await api(`/api/admin/products/${p.id}`, { method: "PUT", body: JSON.stringify({ stock: next }) });
    await loadProducts();
  }

  async function handleSavePromo(data: Promocode) {
    if (editPromo?.isNew) {
      const r = await api("/api/admin/promocodes", { method: "POST", body: JSON.stringify(data) });
      const d = await r.json() as { ok: boolean; error?: string };
      if (!d.ok) throw new Error(d.error ?? "Не удалось создать промокод");
      showToast("Промокод создан");
    } else if (editPromo) {
      const r = await api(`/api/admin/promocodes/${editPromo.code}`, { method: "PUT", body: JSON.stringify(data) });
      const d = await r.json() as { ok: boolean; error?: string };
      if (!d.ok) throw new Error(d.error ?? "Не удалось обновить промокод");
      showToast("Сохранено");
    }
    await loadPromocodes();
  }

  async function handleDeletePromo(code: string) {
    await api(`/api/admin/promocodes/${code}`, { method: "DELETE" });
    setDeletePromoCode(null);
    showToast("Промокод удалён");
    await loadPromocodes();
  }

  async function togglePromoActive(p: Promocode) {
    await api(`/api/admin/promocodes/${p.code}`, { method: "PUT", body: JSON.stringify({ active: !p.active }) });
    showToast(p.active ? "Промокод отключён" : "Промокод включён");
    await loadPromocodes();
  }

  const filtered = products.filter(p =>
    (filterTag === "Все" || p.tag === filterTag) &&
    (filterStatus === "Все" || (p.status ?? "DRAFT") === filterStatus) &&
    (search === "" || p.name.toLowerCase().includes(search.toLowerCase()))
  );

  const statusCounts = STATUS_OPTIONS.map(o => ({ ...o, count: products.filter(p => (p.status ?? "DRAFT") === o.value).length }));

  /* ── Loading session check ── */
  if (authed === null) return (
    <div className="min-h-screen bg-cream flex items-center justify-center">
      <p className="text-graphite-light text-sm">Загрузка...</p>
    </div>
  );

  /* ── Login screen ── */
  if (!authed) return (
    <div className="min-h-screen bg-cream flex items-center justify-center px-4">
      <div className="w-full max-w-sm bg-warm-white shadow-lg p-8 flex flex-col gap-6">
        <div className="flex flex-col gap-1">
          <img src="/logo.png" alt="Nikolos Ceramic" className="w-16 h-auto mb-2" />
          <h1 className="font-display text-2xl font-light text-graphite">Вход в панель</h1>
          <p className="text-sm text-graphite-light">Только для администратора</p>
        </div>
        <div className="flex flex-col gap-3">
          <Field label="Логин" value={username} onChange={setUsername} />
          <Field label="Пароль" value={password} onChange={setPassword} type="password" />
          {loginError && <p className="text-red-600 text-sm">{loginError}</p>}
          <button
            onClick={handleLogin}
            disabled={loginLoading}
            onKeyDown={e => e.key === "Enter" && handleLogin()}
            className="w-full py-3 bg-graphite text-warm-white font-body text-sm tracking-[0.12em] uppercase hover:bg-accent transition-colors disabled:opacity-50"
          >
            {loginLoading ? "Вход..." : "Войти"}
          </button>
        </div>
      </div>
    </div>
  );

  /* ── Admin panel ── */
  return (
    <div className="min-h-screen bg-cream font-body">
      {/* Header */}
      <header className="bg-graphite text-warm-white px-6 md:px-10 py-4 flex items-center justify-between gap-4 sticky top-0 z-50">
        <div className="flex items-center gap-4">
          <img src="/logo-white.png" alt="Nikolos" className="h-7 opacity-90" />
          <span className="text-[11px] tracking-[0.2em] uppercase text-warm-white/50 hidden sm:inline">Админ-панель</span>
        </div>
        <div className="flex items-center gap-4">
          <button onClick={() => setHelpOpen(true)} className="text-[11px] tracking-[0.15em] uppercase text-warm-white/60 hover:text-warm-white transition-colors">
            Помощь
          </button>
          <a href="/" className="text-[11px] tracking-[0.15em] uppercase text-warm-white/60 hover:text-warm-white transition-colors">
            ← На сайт
          </a>
          <button onClick={handleLogout} className="text-[11px] tracking-[0.15em] uppercase text-warm-white/60 hover:text-warm-white transition-colors">
            Выйти
          </button>
        </div>
      </header>

      {/* Tabs */}
      <div className="bg-warm-white border-b border-sand px-6 md:px-10">
        <div className="max-w-7xl mx-auto flex gap-6">
          <button
            onClick={() => setTab("products")}
            className={`py-4 text-[12px] tracking-[0.15em] uppercase border-b-2 transition-colors ${
              tab === "products" ? "border-graphite text-graphite" : "border-transparent text-graphite-light hover:text-graphite"
            }`}
          >
            Товары
          </button>
          <button
            onClick={() => setTab("promocodes")}
            className={`py-4 text-[12px] tracking-[0.15em] uppercase border-b-2 transition-colors ${
              tab === "promocodes" ? "border-graphite text-graphite" : "border-transparent text-graphite-light hover:text-graphite"
            }`}
          >
            Промокоды
          </button>
          <button
            onClick={() => setTab("showcase")}
            className={`py-4 text-[12px] tracking-[0.15em] uppercase border-b-2 transition-colors ${
              tab === "showcase" ? "border-graphite text-graphite" : "border-transparent text-graphite-light hover:text-graphite"
            }`}
          >
            Витрина
          </button>
        </div>
      </div>

      <div className="px-6 md:px-10 py-8 max-w-7xl mx-auto">
        {tab === "products" && <>
        {/* Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
          <div className="flex items-center gap-3 flex-wrap">
            <input
              type="text"
              placeholder="Поиск по названию..."
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="border border-sand rounded-lg px-3 py-2 text-sm bg-warm-white text-graphite focus:outline-none focus:border-graphite w-52"
            />
            <select
              value={filterTag}
              onChange={e => setFilterTag(e.target.value)}
              className="border border-sand rounded-lg px-3 py-2 text-sm bg-warm-white text-graphite focus:outline-none focus:border-graphite"
            >
              {["Все", ...TAGS].map(t => <option key={t}>{t}</option>)}
            </select>
            <span className="text-sm text-graphite-light">{filtered.length} товаров</span>
            {!canReorder && <span className="text-[11px] text-beige">Сбросьте поиск/фильтры, чтобы менять порядок товаров</span>}
            {reordering && <span className="text-[11px] text-graphite-light">Сохраняю порядок…</span>}
          </div>
          <button
            onClick={() => setEditProduct("new")}
            className="flex items-center gap-2 px-5 py-2.5 bg-graphite text-warm-white text-sm hover:bg-accent transition-colors"
          >
            <span className="text-lg leading-none">+</span> Новый товар
          </button>
        </div>

        {/* Status filter pills */}
        <div className="flex items-center gap-2 flex-wrap mb-6">
          <button
            onClick={() => setFilterStatus("Все")}
            className={`text-[11px] tracking-[0.1em] uppercase px-3 py-1.5 border transition-colors ${filterStatus === "Все" ? "border-graphite text-graphite bg-sand/40" : "border-sand text-graphite-light hover:border-graphite"}`}
          >
            Все ({products.length})
          </button>
          {statusCounts.map(o => (
            <button
              key={o.value}
              onClick={() => setFilterStatus(o.value)}
              className={`text-[11px] tracking-[0.1em] uppercase px-3 py-1.5 border transition-colors ${filterStatus === o.value ? "border-graphite text-graphite bg-sand/40" : "border-sand text-graphite-light hover:border-graphite"}`}
            >
              {o.label} ({o.count})
            </button>
          ))}
        </div>

        {/* Table — desktop */}
        {loading ? (
          <p className="text-graphite-light text-sm py-12 text-center">Загрузка...</p>
        ) : (
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="border-b border-sand text-left">
                  <th className="pb-3 pr-2 w-6"></th>
                  <th className="pb-3 pr-4 text-[10px] tracking-[0.2em] uppercase text-beige font-medium w-12">Фото</th>
                  <th className="pb-3 pr-4 text-[10px] tracking-[0.2em] uppercase text-beige font-medium">Название</th>
                  <th className="pb-3 pr-4 text-[10px] tracking-[0.2em] uppercase text-beige font-medium">Категория</th>
                  <th className="pb-3 pr-4 text-[10px] tracking-[0.2em] uppercase text-beige font-medium">Цена</th>
                  <th className="pb-3 pr-4 text-[10px] tracking-[0.2em] uppercase text-beige font-medium text-center">Остаток</th>
                  <th className="pb-3 pr-4 text-[10px] tracking-[0.2em] uppercase text-beige font-medium text-center">Статус</th>
                  <th className="pb-3 pr-4 text-[10px] tracking-[0.2em] uppercase text-beige font-medium">Обновлён</th>
                  <th className="pb-3 text-[10px] tracking-[0.2em] uppercase text-beige font-medium text-right">Действия</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map(p => (
                  <tr key={p.id}
                    draggable={canReorder}
                    onDragStart={() => { dragProductIdRef.current = p.id; }}
                    onDragOver={e => { if (canReorder) e.preventDefault(); }}
                    onDrop={() => canReorder && handleRowDrop(p.id)}
                    className={`border-b border-sand/60 hover:bg-warm-white transition-colors ${p.status === "ARCHIVED" || p.status === "DRAFT" ? "opacity-50" : ""} ${canReorder ? "cursor-move" : ""}`}>
                    <td className="py-3 pr-2 text-beige/60 select-none" title={canReorder ? "Перетащите, чтобы изменить порядок" : "Сбросьте поиск и фильтры, чтобы менять порядок"}>
                      {canReorder ? "⠿" : ""}
                    </td>
                    <td className="py-3 pr-4">
                      <img src={p.img} alt={p.name} className="w-10 h-10 object-cover" />
                    </td>
                    <td className="py-3 pr-4">
                      <span className="font-medium text-graphite">{p.name}</span>
                      <p className="text-[11px] text-beige mt-0.5 line-clamp-1 max-w-[220px]">{p.desc}</p>
                    </td>
                    <td className="py-3 pr-4">
                      <span className="text-[10px] tracking-[0.12em] uppercase bg-sand/50 px-2 py-1 text-graphite-light">{p.tag}</span>
                    </td>
                    <td className="py-3 pr-4 text-graphite-light whitespace-nowrap">{p.price}</td>
                    <td className="py-3 pr-4 text-center">
                      <div className="flex items-center justify-center gap-1">
                        <button onClick={() => adjustStock(p, -1)}
                          className="w-6 h-6 rounded-full flex items-center justify-center border border-sand text-graphite-light hover:border-graphite hover:text-graphite transition-colors text-sm">−</button>
                        <span className="w-10 text-center text-graphite font-medium text-sm">
                          {p.stock !== undefined && p.stock !== null ? p.stock : "∞"}
                        </span>
                        <button onClick={() => adjustStock(p, +1)}
                          className="w-6 h-6 rounded-full flex items-center justify-center border border-sand text-graphite-light hover:border-graphite hover:text-graphite transition-colors text-sm">+</button>
                      </div>
                    </td>
                    <td className="py-3 pr-4 text-center"><StatusBadge status={p.status} /></td>
                    <td className="py-3 pr-4 text-graphite-light text-[12px] whitespace-nowrap">{formatDate(p.updatedAt)}</td>
                    <td className="py-3 text-right relative">
                      <div className="flex items-center justify-end gap-2">
                        <button onClick={() => setEditProduct(p)}
                          className="text-[11px] tracking-[0.1em] uppercase text-accent hover:text-accent-dark transition-colors px-2 py-1">
                          Изменить
                        </button>
                        {p.status === "ARCHIVED" ? (
                          <button onClick={() => handleRestore(p)}
                            className="text-[11px] tracking-[0.1em] uppercase text-graphite-light hover:text-graphite transition-colors px-2 py-1">
                            Восстановить
                          </button>
                        ) : (
                          <button onClick={() => handleArchive(p)}
                            className="text-[11px] tracking-[0.1em] uppercase text-graphite-light hover:text-graphite transition-colors px-2 py-1">
                            Архивировать
                          </button>
                        )}
                        <div className="relative">
                          <button onClick={() => setMenuOpenId(menuOpenId === p.id ? null : p.id)}
                            className="text-graphite-light hover:text-graphite transition-colors px-2 py-1 text-sm">⋯</button>
                          {menuOpenId === p.id && (
                            <div className="absolute right-0 top-full mt-1 bg-warm-white border border-sand rounded-lg shadow-xl z-20 flex flex-col min-w-[140px] overflow-hidden">
                              <button onClick={() => handleDuplicate(p)} className="px-4 py-2.5 text-left text-[12px] text-graphite hover:bg-sand/40 transition-colors">
                                Дублировать
                              </button>
                              <button onClick={() => { setMenuOpenId(null); setDeleteId(p.id); }} className="px-4 py-2.5 text-left text-[12px] text-red-500 hover:bg-red-50 transition-colors">
                                Удалить
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    </td>
                  </tr>
                ))}
                {filtered.length === 0 && (
                  <tr><td colSpan={9} className="py-12 text-center text-graphite-light">Ничего не найдено</td></tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* Cards — mobile */}
        {!loading && (
          <div className="md:hidden flex flex-col gap-3">
            {filtered.map((p, i) => (
              <div key={p.id} className={`bg-warm-white border border-sand rounded-xl p-3 flex gap-3 ${p.status === "ARCHIVED" || p.status === "DRAFT" ? "opacity-60" : ""}`}>
                {canReorder && (
                  <div className="flex flex-col gap-1 justify-center flex-shrink-0">
                    <button onClick={() => moveProduct(p.id, -1)} disabled={i === 0}
                      className="w-6 h-6 flex items-center justify-center text-graphite-light disabled:opacity-30 text-xs border border-sand rounded">▲</button>
                    <button onClick={() => moveProduct(p.id, +1)} disabled={i === filtered.length - 1}
                      className="w-6 h-6 flex items-center justify-center text-graphite-light disabled:opacity-30 text-xs border border-sand rounded">▼</button>
                  </div>
                )}
                <img src={p.img} alt={p.name} className="w-16 h-16 object-cover rounded-lg flex-shrink-0" />
                <div className="flex-1 min-w-0">
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-medium text-graphite text-sm leading-tight">{p.name}</p>
                    <StatusBadge status={p.status} />
                  </div>
                  <p className="text-graphite-light text-sm mt-1">{p.price}</p>
                  <div className="flex items-center justify-between mt-2 gap-2 flex-wrap">
                    <div className="flex items-center gap-1">
                      <button onClick={() => adjustStock(p, -1)}
                        className="w-7 h-7 rounded-full flex items-center justify-center border border-sand text-graphite-light">−</button>
                      <span className="w-8 text-center text-graphite text-sm">{p.stock !== undefined && p.stock !== null ? p.stock : "∞"}</span>
                      <button onClick={() => adjustStock(p, +1)}
                        className="w-7 h-7 rounded-full flex items-center justify-center border border-sand text-graphite-light">+</button>
                    </div>
                    <div className="flex items-center gap-3 text-[11px] uppercase tracking-[0.08em]">
                      <button onClick={() => setEditProduct(p)} className="text-accent">Изменить</button>
                      {p.status === "ARCHIVED" ? (
                        <button onClick={() => handleRestore(p)} className="text-graphite-light">Вернуть</button>
                      ) : (
                        <button onClick={() => handleArchive(p)} className="text-graphite-light">Архив</button>
                      )}
                      <button onClick={() => handleDuplicate(p)} className="text-graphite-light">Копия</button>
                      <button onClick={() => setDeleteId(p.id)} className="text-red-500">Удалить</button>
                    </div>
                  </div>
                </div>
              </div>
            ))}
            {filtered.length === 0 && <p className="text-center text-graphite-light py-12">Ничего не найдено</p>}
          </div>
        )}
        </>}

        {tab === "showcase" && <ShowcaseAdmin showToast={showToast} />}

        {tab === "promocodes" && <>
        {/* Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
          <span className="text-sm text-graphite-light">{promocodes.length} промокодов</span>
          <button
            onClick={() => setEditPromo({ ...EMPTY_PROMO, isNew: true })}
            className="flex items-center gap-2 px-5 py-2.5 bg-graphite text-warm-white text-sm hover:bg-accent transition-colors"
          >
            <span className="text-lg leading-none">+</span> Добавить промокод
          </button>
        </div>

        {/* Promo table */}
        {promoLoading ? (
          <p className="text-graphite-light text-sm py-12 text-center">Загрузка...</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="border-b border-sand text-left">
                  <th className="pb-3 pr-4 text-[10px] tracking-[0.2em] uppercase text-beige font-medium">Код</th>
                  <th className="pb-3 pr-4 text-[10px] tracking-[0.2em] uppercase text-beige font-medium">Скидка</th>
                  <th className="pb-3 pr-4 text-[10px] tracking-[0.2em] uppercase text-beige font-medium text-center">Использовано</th>
                  <th className="pb-3 pr-4 text-[10px] tracking-[0.2em] uppercase text-beige font-medium">Действует до</th>
                  <th className="pb-3 pr-4 text-[10px] tracking-[0.2em] uppercase text-beige font-medium text-center">Статус</th>
                  <th className="pb-3 text-[10px] tracking-[0.2em] uppercase text-beige font-medium text-right">Действия</th>
                </tr>
              </thead>
              <tbody>
                {promocodes.map(p => (
                  <tr key={p.code} className={`border-b border-sand/60 hover:bg-warm-white transition-colors ${!p.active ? "opacity-40" : ""}`}>
                    <td className="py-3 pr-4">
                      <span className="font-mono font-medium text-graphite tracking-wide">{p.code}</span>
                    </td>
                    <td className="py-3 pr-4 text-graphite-light whitespace-nowrap">
                      {p.type === "percent" ? `${p.value}%` : `${p.value.toLocaleString("ru-RU")} ₽`}
                    </td>
                    <td className="py-3 pr-4 text-center text-graphite">
                      {p.usageCount}{p.usageLimit ? ` / ${p.usageLimit}` : ""}
                    </td>
                    <td className="py-3 pr-4 text-graphite-light whitespace-nowrap">
                      {p.expiresAt ? new Date(p.expiresAt).toLocaleDateString("ru-RU") : "Бессрочно"}
                    </td>
                    <td className="py-3 pr-4 text-center">
                      <button onClick={() => togglePromoActive(p)}
                        className={`text-[10px] tracking-[0.1em] uppercase px-2 py-1 border transition-colors ${!p.active ? "border-beige text-beige hover:border-graphite hover:text-graphite" : "border-graphite text-graphite hover:border-beige hover:text-beige"}`}>
                        {p.active ? "Активен" : "Отключён"}
                      </button>
                    </td>
                    <td className="py-3 text-right">
                      <div className="flex items-center justify-end gap-2">
                        <button onClick={() => setEditPromo(p)}
                          className="text-[11px] tracking-[0.1em] uppercase text-accent hover:text-accent-dark transition-colors px-2 py-1">
                          Изменить
                        </button>
                        <button onClick={() => setDeletePromoCode(p.code)}
                          className="text-[11px] tracking-[0.1em] uppercase text-red-400 hover:text-red-600 transition-colors px-2 py-1">
                          Удалить
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {promocodes.length === 0 && (
                  <tr><td colSpan={6} className="py-12 text-center text-graphite-light">Промокодов пока нет</td></tr>
                )}
              </tbody>
            </table>
          </div>
        )}
        </>}
      </div>

      {/* Edit modal */}
      {editProduct !== null && (
        <ProductModal
          product={editProduct === "new" ? { ...EMPTY } : editProduct}
          onSave={handleSave}
          onClose={() => setEditProduct(null)}
        />
      )}

      {/* Promo edit modal */}
      {editPromo !== null && (
        <PromoModal
          promo={editPromo}
          onSave={handleSavePromo}
          onClose={() => setEditPromo(null)}
        />
      )}

      {/* Help modal */}
      {helpOpen && <HelpModal onClose={() => setHelpOpen(false)} />}

      {/* Promo delete confirm */}
      {deletePromoCode !== null && (
        <div className="fixed inset-0 z-[300] flex items-center justify-center p-4 bg-graphite/60 backdrop-blur-sm">
          <div className="bg-warm-white p-8 max-w-sm w-full shadow-2xl flex flex-col gap-5 rounded-2xl">
            <h3 className="font-display text-xl font-light text-graphite">Удалить промокод?</h3>
            <p className="text-sm text-graphite-light">Это действие нельзя отменить.</p>
            <div className="flex gap-3 justify-end">
              <button onClick={() => setDeletePromoCode(null)} className="px-5 py-2 border border-sand rounded-lg text-sm text-graphite-light hover:border-graphite transition-colors">
                Отмена
              </button>
              <button onClick={() => handleDeletePromo(deletePromoCode)} className="px-5 py-2 bg-red-500 text-white text-sm hover:bg-red-600 transition-colors">
                Удалить
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete confirm */}
      {deleteId !== null && (
        <div className="fixed inset-0 z-[300] flex items-center justify-center p-4 bg-graphite/60 backdrop-blur-sm">
          <div className="bg-warm-white p-8 max-w-sm w-full shadow-2xl flex flex-col gap-5 rounded-2xl">
            <h3 className="font-display text-xl font-light text-graphite">Удалить товар?</h3>
            <p className="text-sm text-graphite-light">
              Это действие нельзя отменить. Если товар может понадобиться позже — используйте «Архивировать» вместо удаления.
              Данные предыдущих заказов сохранятся отдельно и не будут затронуты.
            </p>
            <div className="flex gap-3 justify-end">
              <button onClick={() => setDeleteId(null)} className="px-5 py-2 border border-sand rounded-lg text-sm text-graphite-light hover:border-graphite transition-colors">
                Отмена
              </button>
              <button onClick={() => handleDelete(deleteId)} className="px-5 py-2 bg-red-500 text-white text-sm hover:bg-red-600 transition-colors">
                Удалить
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Toast */}
      {toast && (
        <div className="fixed bottom-6 right-6 z-[400] bg-graphite text-warm-white px-5 py-3 text-sm shadow-xl">
          {toast}
        </div>
      )}
    </div>
  );
}
