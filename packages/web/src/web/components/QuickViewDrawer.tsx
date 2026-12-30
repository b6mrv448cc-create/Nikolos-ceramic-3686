import { useEffect, useRef, useState, type TouchEvent as ReactTouchEvent } from "react";
import gsap from "gsap";
import { useCart } from "../lib/cart";

type Product = {
  id: number;
  name: string;
  desc: string;
  price: string;
  priceNum: number;
  img: string;
  tag: string;
  stock?: number;
  variants?: { label: string; img: string }[];
  /** Additive AI/manual inscription-or-color variants — separate from the legacy `variants` photo views above. */
  variantType?: "inscription" | "color" | "color_inscription";
  optionVariants?: { id: string; label: string; inscription?: string; color?: string; img?: string; imgThumb?: string; images?: string[]; imagesThumb?: string[] }[];
  /** Additive — the admin-managed photo gallery, cover photo first. Absent on legacy products: gallery then just shows `img`/the variant photo, same as before. */
  images?: string[];
  /** Additive — thumb-size derivatives, same order as `images`/variant `images`. Used for the thumbnail strip only; the main photo always shows the full display size. */
  imgThumb?: string;
  imagesThumb?: string[];
};

interface Props {
  product: Product | null;
  onClose: () => void;
  onAddToCart: (p: Product & { img: string; name: string }) => void;
  addedId: number | null;
  selectedVariant: number;
  onVariantChange: (vi: number) => void;
  /** Additive — selection within `optionVariants` (AI-detected color/inscription variants), independent of the legacy `variants`. */
  selectedOptionVariant?: number;
  onOptionVariantChange?: (vi: number) => void;
}

export default function QuickViewDrawer({ product, onClose, onAddToCart, addedId, selectedVariant, onVariantChange, selectedOptionVariant = 0, onOptionVariantChange }: Props) {
  const backdropRef = useRef<HTMLDivElement>(null);
  const drawerRef = useRef<HTMLDivElement>(null);
  const [isVisible, setIsVisible] = useState(false);
  const [galleryIndex, setGalleryIndex] = useState(0);
  const touchStartX = useRef<number | null>(null);
  const touchDeltaX = useRef(0);

  // Open animation
  useEffect(() => {
    if (product) {
      setIsVisible(true);
      document.body.style.overflow = "hidden";
      requestAnimationFrame(() => {
        gsap.fromTo(backdropRef.current, { opacity: 0 }, { opacity: 1, duration: 0.3, ease: "power2.out" });
        gsap.fromTo(drawerRef.current,
          { x: "100%" },
          { x: "0%", duration: 0.45, ease: "power3.out" }
        );
      });
    }
  }, [product?.id]);

  const handleClose = () => {
    gsap.to(drawerRef.current, { x: "100%", duration: 0.35, ease: "power3.in" });
    gsap.to(backdropRef.current, {
      opacity: 0, duration: 0.3, ease: "power2.in",
      onComplete: () => {
        setIsVisible(false);
        document.body.style.overflow = "";
        onClose();
      }
    });
  };

  const hasOptionVariants = !!(product?.optionVariants && product.optionVariants.length > 0);
  const activeOptionVariant = hasOptionVariants ? product!.optionVariants![selectedOptionVariant] ?? product!.optionVariants![0] : undefined;
  const activeImg = activeOptionVariant
    ? activeOptionVariant.img ?? product?.img ?? ""
    : product?.variants ? product.variants[selectedVariant]?.img ?? product.img : product?.img ?? "";
  const activeName = activeOptionVariant
    ? `${product?.name} — ${activeOptionVariant.label}`
    : product?.variants ? `${product.name} — ${product.variants[selectedVariant]?.label}` : product?.name ?? "";
  const optionVariantGroupLabel = product?.variantType === "color" ? "Цвет" : product?.variantType === "inscription" ? "Надпись" : "Вариант";

  /* ── Multi-photo gallery (additive): a selected variant's own photos come first, the parent
     product's full gallery fills in behind them (and is all there is when the variant/product
     carries no gallery of its own) — so switching variants never loses the rest of the photos. */
  const parentGallery = product?.images && product.images.length > 0 ? product.images : (product?.img ? [product.img] : []);
  const variantGallery = activeOptionVariant?.images && activeOptionVariant.images.length > 0 ? activeOptionVariant.images : [];
  const legacyVariantImg = !activeOptionVariant && product?.variants ? product.variants[selectedVariant]?.img : undefined;
  const combinedGallery = variantGallery.length > 0
    ? [...variantGallery, ...parentGallery.filter(u => !variantGallery.includes(u))]
    : legacyVariantImg
    ? [legacyVariantImg, ...parentGallery.filter(u => u !== legacyVariantImg)]
    : parentGallery.length > 0 ? parentGallery : [activeImg];
  const galleryImages = combinedGallery.filter(Boolean);
  const galleryKey = `${product?.id}-${selectedVariant}-${selectedOptionVariant}`;
  const mainImg = galleryImages[galleryIndex] ?? galleryImages[0] ?? activeImg;

  /* ── Thumb-size lookup for the thumbnail strip only (main photo always shows the full display
     size, per spec). Built by pairing each display url with its thumb at the same index in the
     same source array that produced it — so it survives the gallery's own reordering/filtering.
     A url with no match (legacy product, no thumb derivative) just falls back to itself. */
  const urlToThumb = new Map<string, string>();
  const parentGalleryThumb = product?.imagesThumb && product.imagesThumb.length > 0 ? product.imagesThumb : (product?.imgThumb ? [product.imgThumb] : []);
  const variantGalleryThumb = activeOptionVariant?.imagesThumb && activeOptionVariant.imagesThumb.length > 0 ? activeOptionVariant.imagesThumb : [];
  parentGallery.forEach((u, i) => { if (parentGalleryThumb[i]) urlToThumb.set(u, parentGalleryThumb[i]); });
  variantGallery.forEach((u, i) => { if (variantGalleryThumb[i]) urlToThumb.set(u, variantGalleryThumb[i]); });
  const thumbFor = (url: string) => urlToThumb.get(url) ?? url;

  // Reset to the first (cover/variant) photo whenever the product or selected variant changes.
  // NOTE: this effect (and every hook below) must run on every render, before any conditional
  // `return null` — otherwise React sees a different number of hooks between renders and throws.
  useEffect(() => { setGalleryIndex(0); }, [galleryKey]);

  const { isMaxed } = useCart();

  if (!isVisible && !product) return null;

  const maxed = product ? isMaxed(product.id, product.stock) : false;

  const goTo = (i: number) => setGalleryIndex(((i % galleryImages.length) + galleryImages.length) % galleryImages.length);
  const onTouchStart = (e: ReactTouchEvent) => { touchStartX.current = e.touches[0].clientX; touchDeltaX.current = 0; };
  const onTouchMove = (e: ReactTouchEvent) => {
    if (touchStartX.current === null) return;
    touchDeltaX.current = e.touches[0].clientX - touchStartX.current;
  };
  const onTouchEnd = () => {
    if (Math.abs(touchDeltaX.current) > 50) {
      goTo(galleryIndex + (touchDeltaX.current < 0 ? 1 : -1));
    }
    touchStartX.current = null;
    touchDeltaX.current = 0;
  };

  const stock = product?.stock;
  const isLow = stock !== undefined && stock <= 3;

  const stockLabel = () => {
    if (maxed) return "В корзине";
    if (stock === undefined) return null;
    if (stock === 1) return "Последняя";
    if (stock <= 3) return `Осталось ${stock} шт.`;
    return `В наличии ${stock} шт.`;
  };

  return (
    <div className="fixed inset-0 z-[9990] flex justify-end" style={{ pointerEvents: isVisible ? "auto" : "none" }}>
      {/* Backdrop */}
      <div
        ref={backdropRef}
        className="absolute inset-0 bg-graphite/50 backdrop-blur-sm"
        onClick={handleClose}
        style={{ opacity: 0 }}
      />

      {/* Drawer */}
      <div
        ref={drawerRef}
        className="relative w-full max-w-[480px] h-full bg-warm-white flex flex-col overflow-hidden rounded-l-[28px]"
        style={{ transform: "translateX(100%)" }}
      >
        {/* Close button */}
        <button
          onClick={handleClose}
          className="absolute top-5 right-5 z-10 w-9 h-9 flex items-center justify-center rounded-full border border-sand hover:border-graphite transition-colors group"
        >
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
            <path d="M1 1L13 13M13 1L1 13" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" className="text-graphite-light group-hover:text-graphite transition-colors" />
          </svg>
        </button>

        {/* Image gallery — swipe on mobile, thumbnails on desktop. Degrades to a single static
            photo (no dots/thumbnails/arrows) when there's only one, exactly like before. */}
        <div
          className="relative w-full overflow-hidden bg-sand flex-shrink-0 group"
          style={{ height: "55%" }}
          onTouchStart={onTouchStart}
          onTouchMove={onTouchMove}
          onTouchEnd={onTouchEnd}
        >
          <img
            key={mainImg}
            src={mainImg}
            alt={activeName}
            className="w-full h-full object-cover"
            style={{ animation: "drawerImgFadeIn 0.4s ease" }}
          />
          {/* Tag */}
          <span className="absolute top-5 left-5 font-body text-[10px] tracking-[0.2em] uppercase text-graphite-light bg-warm-white/90 backdrop-blur-sm px-3 py-1.5 rounded-md">
            {product?.tag}
          </span>
          {/* Stock badge */}
          {stock !== undefined && (
            <span className={`absolute bottom-5 left-5 font-body text-[10px] tracking-[0.15em] uppercase px-3 py-1.5 rounded-md ${
              isLow
                ? "bg-accent text-warm-white"
                : "bg-graphite/80 text-warm-white backdrop-blur-sm"
            }`}>
              {stockLabel()}
            </span>
          )}

          {galleryImages.length > 1 && (
            <>
              {/* Prev/next arrows — desktop hover affordance, harmless to tap on mobile too */}
              <button
                type="button"
                aria-label="Предыдущее фото"
                onClick={() => goTo(galleryIndex - 1)}
                className="absolute left-2 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center rounded-full bg-warm-white/80 text-graphite opacity-0 sm:group-hover:opacity-100 hover:opacity-100 transition-opacity"
              >
                <svg width="7" height="12" viewBox="0 0 7 12" fill="none"><path d="M6 1L1 6L6 11" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
              </button>
              <button
                type="button"
                aria-label="Следующее фото"
                onClick={() => goTo(galleryIndex + 1)}
                className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center rounded-full bg-warm-white/80 text-graphite opacity-0 sm:group-hover:opacity-100 hover:opacity-100 transition-opacity"
              >
                <svg width="7" height="12" viewBox="0 0 7 12" fill="none"><path d="M1 1L6 6L1 11" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
              </button>

              {/* Dots — primary position indicator on mobile where thumbnails are hidden */}
              <div className="absolute bottom-5 right-5 flex gap-1.5 sm:hidden">
                {galleryImages.map((_, i) => (
                  <button
                    key={i}
                    aria-label={`Фото ${i + 1}`}
                    onClick={() => goTo(i)}
                    className={`w-1.5 h-1.5 rounded-full transition-all ${i === galleryIndex ? "bg-graphite w-4" : "bg-graphite/35"}`}
                  />
                ))}
              </div>
            </>
          )}
        </div>

        {/* Thumbnails — desktop/tablet only; mobile relies on swipe + dots above */}
        {galleryImages.length > 1 && (
          <div className="hidden sm:flex gap-2 px-7 pt-4 overflow-x-auto flex-shrink-0">
            {galleryImages.map((url, i) => (
              <button
                key={url + i}
                onClick={() => goTo(i)}
                className={`shrink-0 w-14 h-14 rounded-lg overflow-hidden border-2 transition-colors ${i === galleryIndex ? "border-graphite" : "border-sand hover:border-graphite/50"}`}
              >
                <img src={thumbFor(url)} alt="" className="w-full h-full object-cover" loading="lazy" decoding="async" />
              </button>
            ))}
          </div>
        )}

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-7 flex flex-col gap-5">
          {/* Name + price */}
          <div>
            <h2 className="font-display text-[28px] font-normal text-graphite leading-tight tracking-[0.01em] mb-2">
              {product?.name}
            </h2>
            <span className="font-display text-[24px] font-normal text-graphite">
              {product?.price}
            </span>
          </div>

          {/* Option variants (AI-detected color/inscription) — additive, takes priority over legacy variants */}
          {hasOptionVariants && (
            <div>
              <p className="font-body text-[11px] tracking-[0.15em] uppercase text-graphite-light mb-2.5">{optionVariantGroupLabel}</p>
              <div className="flex gap-2 flex-wrap">
                {product!.optionVariants!.map((v, vi) => (
                  <button
                    key={v.id}
                    onClick={() => onOptionVariantChange?.(vi)}
                    className={`font-body text-[11px] font-medium tracking-[0.12em] uppercase px-3.5 py-2 border transition-all duration-200 rounded-lg ${
                      selectedOptionVariant === vi
                        ? "bg-graphite text-warm-white border-graphite"
                        : "bg-transparent text-graphite-light border-sand hover:border-graphite hover:text-graphite"
                    }`}
                  >
                    {v.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Legacy photo-view variants */}
          {!hasOptionVariants && product?.variants && (
            <div>
              <p className="font-body text-[11px] tracking-[0.15em] uppercase text-graphite-light mb-2.5">Вариант</p>
              <div className="flex gap-2 flex-wrap">
                {product.variants.map((v, vi) => (
                  <button
                    key={vi}
                    onClick={() => onVariantChange(vi)}
                    className={`font-body text-[11px] font-medium tracking-[0.12em] uppercase px-3.5 py-2 border transition-all duration-200 rounded-lg ${
                      selectedVariant === vi
                        ? "bg-graphite text-warm-white border-graphite"
                        : "bg-transparent text-graphite-light border-sand hover:border-graphite hover:text-graphite"
                    }`}
                  >
                    {v.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Description */}
          <div>
            <p className="font-body text-[15px] font-normal leading-relaxed text-graphite-light">
              {product?.desc}
            </p>
          </div>

          {/* Details */}
          <div className="border-t border-sand pt-5 space-y-3">
            {[
              { label: "Материал", val: "Керамика, ручная работа" },
              { label: "Уход", val: "Можно мыть в посудомойке" },
              { label: "Доставка", val: "СДЭК по всей России" },
            ].map(({ label, val }) => (
              <div key={label} className="flex justify-between items-baseline gap-4">
                <span className="font-body text-[12px] tracking-[0.1em] uppercase text-graphite-light">{label}</span>
                <span className="font-body text-[13px] text-graphite text-right">{val}</span>
              </div>
            ))}
          </div>

          {/* CTA */}
          <div className="mt-auto pt-4 flex flex-col gap-3">
            <button
              disabled={maxed}
              onClick={() => product && !maxed && onAddToCart({ ...product, img: activeImg, name: activeName })}
              className={`w-full font-body text-[12px] tracking-[0.2em] uppercase py-4 rounded-xl transition-all duration-300 ${
                maxed
                  ? "bg-sand text-graphite-light/60 cursor-not-allowed"
                  : addedId === product?.id
                  ? "bg-accent text-warm-white hover:-translate-y-0.5"
                  : "bg-graphite text-warm-white hover:bg-graphite-light hover:-translate-y-0.5"
              }`}
            >
              {maxed ? "Раскуплено" : addedId === product?.id ? "✓ Добавлено в корзину" : "В корзину"}
            </button>
            <a
              href={`https://wa.me/79999999999?text=Хочу заказать: ${encodeURIComponent(activeName)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full font-body text-[12px] tracking-[0.2em] uppercase py-4 border border-graphite text-graphite text-center rounded-xl hover:bg-graphite hover:text-warm-white hover:-translate-y-0.5 transition-all duration-300"
            >
              Написать в WhatsApp
            </a>
          </div>
        </div>
      </div>

      <style>{`
        @keyframes drawerImgFadeIn {
          from { opacity: 0; transform: scale(1.03); }
          to   { opacity: 1; transform: scale(1); }
        }
      `}</style>
    </div>
  );
}
