import { useEffect, useRef, useState, useCallback } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useCart } from "../lib/cart";
import CartModal from "../components/CartModal";
import QuickViewDrawer from "../components/QuickViewDrawer";
import WorkshopBookingModal, { type Workshop } from "../components/WorkshopBookingModal";

gsap.registerPlugin(ScrollTrigger);

/* ── Floating particle — upgraded ── */
const prefersReducedMotion = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function HeroParticle({ x, y, size, delay, dur, shape }: { x: number; y: number; size: number; delay: number; dur: number; shape?: "circle" | "line" }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (prefersReducedMotion || isMobile) return; // skip on mobile/reduced-motion
    const el = ref.current; if (!el) return;
    const isLine = shape === "line";
    const spawnX = () => x + (Math.random() - 0.5) * 160;
    const spawnY = () => y + (Math.random() - 0.5) * 100;
    const runLoop = () => {
      const sx = spawnX(), sy = spawnY();
      gsap.set(el, { x: sx, y: sy, opacity: 0, scale: 0, rotate: Math.random() * 180 });
      gsap.timeline({ delay: Math.random() * 3 })
        .to(el, { opacity: isLine ? 0.22 : 0.28, scale: 1, rotate: `+=${(Math.random()-0.5)*60}`, duration: 1.4, ease: "power2.out" })
        .to(el, {
          y: `-=${50 + Math.random() * 80}`,
          x: `+=${(Math.random() - 0.5) * 80}`,
          opacity: 0, rotate: `+=${(Math.random()-0.5)*40}`,
          duration: dur, ease: "power1.inOut",
          onComplete: runLoop,
        });
    };
    const t = setTimeout(runLoop, delay * 1000);
    return () => clearTimeout(t);
  }, []);
  if (isMobile) return null; // don't render on mobile at all
  if (shape === "line") {
    return (
      <div ref={ref} className="hero-particle absolute" style={{
        width: size * 12, height: 1, willChange: "transform, opacity",
        background: `linear-gradient(to right, transparent, rgba(253,250,246,0.45), transparent)`,
      }} />
    );
  }
  return (
    <div ref={ref} className="hero-particle absolute" style={{
      width: size, height: size, willChange: "transform, opacity",
      background: `radial-gradient(circle, rgba(253,250,246,0.55) 0%, rgba(253,250,246,0) 70%)`,
      borderRadius: "50%",
    }} />
  );
}

/* ─── DATA ───────────────────────────────────────────────── */
/* NOTE: there is intentionally NO static product list here any more. Every product shown (catalog
   grid AND the featured block) comes from the live catalog (/api/products, /api/featured), so
   stale prices / sold-out / archived items can never reappear from a hardcoded copy. */

/** Additive AI/manual inscription-or-color variants — separate from the legacy photo-view `variants` above. */
type OptionVariant = { id: string; label: string; inscription?: string; color?: string; img?: string; imgThumb?: string; images?: string[]; imagesThumb?: string[] };
type Product = {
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
  status?: "ACTIVE" | "OUT_OF_STOCK" | "DRAFT" | "ARCHIVED";
  variants?: { label: string; img: string }[];
  variantType?: "inscription" | "color" | "color_inscription";
  optionVariants?: OptionVariant[];
  /** Additive — the admin-managed photo gallery, cover photo first. Falls back to just `img` when absent (legacy products). */
  images?: string[];
  /** Additive — lighter thumb-size derivative of `img`/`images`, used for catalog cards. Absent on legacy/static products: falls back to `img`, same photo, same as before. */
  imgThumb?: string;
  imagesThumb?: string[];
};

const values = [
  { num: "01", title: "Каждое изделие уникально", text: "Нет двух одинаковых. Форма, цвет, фактура — всё складывается в единственный экземпляр." },
  { num: "02", title: "Сделано вручную", text: "От замеса глины до нанесения глазури — каждый шаг делает один человек, в своей мастерской." },
  { num: "03", title: "Для каждого дня", text: "Керамика создана для использования. Её можно мыть, греть, держать в руках утром с кофе." },
  { num: "04", title: "Лучший подарок", text: "Вещь с характером и историей. Именно такие подарки остаются надолго." },
  { num: "05", title: "Живой характер", text: "Небольшие отличия формы и оттенка — это не брак, а подпись мастера на каждом изделии." },
];

const steps = [
  { num: "1", title: "Выберите изделие", desc: "Посмотрите коллекцию на сайте и выберите то, что откликается." },
  { num: "2", title: "Напишите мне", desc: "В WhatsApp или Telegram — отвечу быстро и с удовольствием." },
  { num: "3", title: "Договоримся", desc: "Уточним наличие, способ оплаты и доставку. Всё просто." },
];

const WA = "https://wa.me/79534075007";

/* ─── HELPERS ────────────────────────────────────────────── */
function SectionLabel({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <p className={`font-body text-[13px] font-medium tracking-[0.2em] uppercase text-graphite-light ${className}`}>
      {children}
    </p>
  );
}

/** Split text into per-word spans for stagger animation */
function SplitWords({ text, className = "" }: { text: string; className?: string }) {
  return (
    <span className={className}>
      {text.split(" ").map((w, i) => (
        <span key={i} className="split-word inline-block overflow-hidden" style={{ marginRight: "0.28em" }}>
          <span className="split-inner inline-block">{w}</span>
        </span>
      ))}
    </span>
  );
}

/* ─── TILT CARD ──────────────────────────────────────────── */
const isMobile = typeof window !== "undefined" && window.matchMedia("(hover: none)").matches;
function TiltCard({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  );
}

/* ─── MAGNETIC BUTTON ────────────────────────────────────── */
function MagneticBtn({ children, href, className = "", target }: { children: React.ReactNode; href: string; className?: string; target?: string }) {
  const ref = useRef<HTMLAnchorElement>(null);
  const handleMove = (e: React.MouseEvent<HTMLAnchorElement>) => {
    const el = ref.current; if (!el) return;
    const r = el.getBoundingClientRect();
    const x = (e.clientX - r.left - r.width / 2) * 0.35;
    const y = (e.clientY - r.top - r.height / 2) * 0.35;
    gsap.to(el, { x, y, duration: 0.4, ease: "power2.out" });
  };
  const handleLeave = () => {
    const el = ref.current; if (!el) return;
    gsap.to(el, { x: 0, y: 0, duration: 0.7, ease: "elastic.out(1,0.4)" });
  };
  return (
    <a ref={ref} href={href} target={target} rel={target ? "noopener noreferrer" : undefined}
      className={className} onMouseMove={handleMove} onMouseLeave={handleLeave}>
      {children}
    </a>
  );
}

/* ═══════════════════════════════════════════════════════════
   MAIN COMPONENT
═══════════════════════════════════════════════════════════ */
export default function IndexPage() {
  const heroRef = useRef<HTMLDivElement>(null);
  const heroBg = useRef<HTMLDivElement>(null);
  const heroContent = useRef<HTMLDivElement>(null);
  const aboutText = useRef<HTMLDivElement>(null);
  const aboutImg = useRef<HTMLDivElement>(null);
  const [navSolid, setNavSolid] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);
  const [addedId, setAddedId] = useState<number | null>(null);
  const [paymentStatus, setPaymentStatus] = useState<"success" | "fail" | null>(null);
  const [activeTag, setActiveTag] = useState<string>("Все");
  const [selectedVariants, setSelectedVariants] = useState<Record<number, number>>({});
  const [selectedOptionVariants, setSelectedOptionVariants] = useState<Record<number, number>>({});
  const [liveProducts, setLiveProducts] = useState<Product[]>([]);
  /** loading → first fetch pending; ready → live catalog received; error → couldn't reach the catalog */
  const [catalogState, setCatalogState] = useState<"loading" | "ready" | "error">("loading");
  /** undefined = still loading, null = nothing available right now, Product = live featured product */
  const [featured, setFeatured] = useState<Product | null | undefined>(undefined);
  const [quickView, setQuickView] = useState<Product | null>(null);
  const [qvVariant, setQvVariant] = useState(0);
  const [qvOptionVariant, setQvOptionVariant] = useState(0);
  const gsapAnimated = useRef(false);
  const [workshops, setWorkshops] = useState<Workshop[]>([]);
  const [bookingWorkshop, setBookingWorkshop] = useState<Workshop | null>(null);
  const [bookingAll, setBookingAll] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    fetch("/api/workshops")
      .then((r) => r.json())
      .then((d: { ok: boolean; workshops: Workshop[] }) => {
        if (d.ok) setWorkshops(d.workshops);
      })
      .catch(() => {});
  }, []);

  /* ── Product cards appear on scroll via IntersectionObserver
     (independent of page-height recalculation caused by lazy-loaded images,
     unlike ScrollTrigger which can miss cards when layout shifts) ── */
  useEffect(() => {
    const cards = document.querySelectorAll<HTMLElement>(".product-card:not(.card-revealed)");
    if (cards.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            const card = entry.target as HTMLElement;
            card.classList.add("card-revealed");
            gsap.fromTo(card,
              { opacity: 0, y: 48, scale: 0.96, filter: "blur(3px)" },
              { opacity: 1, y: 0, scale: 1, filter: "blur(0px)", duration: 0.9, ease: "power3.out" }
            );
            observer.unobserve(card);
          }
        });
      },
      { threshold: 0.05, rootMargin: "0px 0px 150px 0px" }
    );

    cards.forEach((card) => {
      gsap.set(card, { opacity: 0, y: 48, scale: 0.96, filter: "blur(3px)" });
      observer.observe(card);
    });

    // Safety net: reveal any card left un-animated after a short delay
    // (covers edge cases where observer setup races with fast scrolling)
    const safetyTimer = setTimeout(() => {
      document.querySelectorAll<HTMLElement>(".product-card:not(.card-revealed)").forEach((card) => {
        card.classList.add("card-revealed");
        gsap.to(card, { opacity: 1, y: 0, scale: 1, filter: "blur(0px)", duration: 0.6, ease: "power3.out" });
      });
    }, 4000);

    return () => {
      observer.disconnect();
      clearTimeout(safetyTimer);
    };
  }, [liveProducts, activeTag]);

  /* ── Live catalog + featured product. Always replaced with fresh server data (price, stock and
     status changes included — not only when the id list changes), re-fetched on tab focus and every
     minute so a product that sells out / gets archived disappears from the recommendations. ── */
  useEffect(() => {
    let cancelled = false;
    // OUT_OF_STOCK is treated as stock 0 so cart / quick view / buttons all agree it can't be bought.
    const norm = (p: Product): Product => (p.status === "OUT_OF_STOCK" ? { ...p, stock: 0 } : p);
    const load = async () => {
      try {
        const [pr, fr] = await Promise.all([
          fetch("/api/products", { cache: "no-store" }).then(r => r.json()).catch(() => null),
          fetch("/api/featured", { cache: "no-store" }).then(r => r.json()).catch(() => null),
        ]);
        if (cancelled) return;
        if (pr?.ok && Array.isArray(pr.products)) {
          const next = (pr.products as Product[]).map(norm);
          setLiveProducts(prev => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
          setCatalogState("ready");
        } else {
          setCatalogState(c => (c === "ready" ? c : "error"));
        }
        if (fr?.ok) {
          const nf: Product | null = fr.featured ? norm(fr.featured as Product) : null;
          setFeatured(prev => (JSON.stringify(prev) === JSON.stringify(nf) ? prev : nf));
        } else {
          // Featured endpoint unreachable: keep what we have; otherwise show the elegant fallback.
          setFeatured(prev => (prev === undefined ? null : prev));
        }
      } catch { /* keep the last good data */ }
    };
    load();
    const iv = setInterval(load, 60_000);
    const onVis = () => { if (document.visibilityState === "visible") load(); };
    document.addEventListener("visibilitychange", onVis);
    return () => { cancelled = true; clearInterval(iv); document.removeEventListener("visibilitychange", onVis); };
  }, []);

  /** Purchasable-now: not sold out and not a test item. Used to count and to sort the catalog. */
  const isAvailable = (p: Product) => p.tag !== "Тест" && p.status !== "OUT_OF_STOCK" && (p.stock === undefined || p.stock > 0);
  const catalogVisible = liveProducts.filter(p => p.tag !== "Тест");
  const availableCount = catalogVisible.filter(isAvailable).length;

  /** Opens the quick view for an exact product. */
  const openProduct = useCallback((p: Product, varIdx = 0, ovIdx = 0) => {
    setQuickView(p); setQvVariant(varIdx); setQvOptionVariant(ovIdx);
  }, []);

  /* ── Deep link: #product-<id> opens that exact product (once the live catalog is known).
     Keeps the URL in sync while the quick view is open so the link can be shared. ── */
  const deepLinkHandled = useRef(false);
  useEffect(() => {
    if (catalogState !== "ready" || deepLinkHandled.current) return;
    deepLinkHandled.current = true;
    const m = window.location.hash.match(/^#product-(\d+)$/);
    if (!m) return;
    const target = liveProducts.find(x => x.id === Number(m[1]));
    if (target) openProduct(target);
    else document.getElementById("products")?.scrollIntoView();
  }, [catalogState, liveProducts, openProduct]);
  useEffect(() => {
    if (!deepLinkHandled.current) return;
    const want = quickView ? `#product-${quickView.id}` : "";
    if (quickView ? window.location.hash !== want : /^#product-\d+$/.test(window.location.hash)) {
      history.replaceState(null, "", window.location.pathname + window.location.search + want);
    }
  }, [quickView]);

  const progressRef = useRef<HTMLDivElement>(null);
  const { add, count, isMaxed } = useCart();

  /* ── Nav solid ── */
  useEffect(() => {
    const h = () => setNavSolid(window.scrollY > 80);
    window.addEventListener("scroll", h, { passive: true });
    return () => window.removeEventListener("scroll", h);
  }, []);

  /* ── Payment result from URL + СДЭК заказ ── */
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const status = p.get("payment");
    if (status === "success") {
      setPaymentStatus("success");
      // Создаём заказ СДЭК если есть сохранённые данные
      const raw = sessionStorage.getItem("cdek_pending");
      if (raw) {
        try {
          const data = JSON.parse(raw);
          sessionStorage.removeItem("cdek_pending");
          fetch("/api/cdek/order", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(data),
          })
            .then(r => r.json())
            .then(d => console.log("[CDEK] order created:", d))
            .catch(e => console.error("[CDEK] order error:", e));
        } catch { /* ignore */ }
      }
      // Самовывоз — шлём уведомление в Telegram, раз заказа СДЭК не будет
      const pickupRaw = sessionStorage.getItem("pickup_pending");
      if (pickupRaw) {
        try {
          const data = JSON.parse(pickupRaw);
          sessionStorage.removeItem("pickup_pending");
          fetch("/api/orders/pickup-notify", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(data),
          })
            .then(r => r.json())
            .then(d => console.log("[pickup] notified:", d))
            .catch(e => console.error("[pickup] notify error:", e));
        } catch { /* ignore */ }
      }
    }
    if (status === "fail") setPaymentStatus("fail");
  }, []);

  /* ── Products heading counter: counts what can really be bought right now, and follows live changes ── */
  const countPlayed = useRef(false);
  const countTarget = useRef(0);
  countTarget.current = availableCount;
  useEffect(() => {
    const el = document.querySelector(".products-count") as HTMLElement | null;
    if (!el || catalogState !== "ready") return;
    if (countPlayed.current) { el.textContent = String(availableCount); return; }
    const play = () => {
      if (countPlayed.current) return;
      countPlayed.current = true;
      const o = { val: 0 };
      gsap.to(o, { val: countTarget.current, duration: 1.4, ease: "power2.out",
        onUpdate: () => { el.textContent = String(Math.round(o.val)); },
        onComplete: () => { el.textContent = String(countTarget.current); } });
    };
    const st = ScrollTrigger.create({ trigger: "#products", start: "top 70%", onEnter: play, once: true });
    return () => st.kill();
  }, [catalogState, availableCount]);

  /* ── Add to cart ── */
  const handleAddToCart = useCallback((p: Pick<Product, "id" | "name" | "price" | "priceNum" | "img" | "stock"> & Partial<Pick<Product, "weight" | "boxL" | "boxW" | "boxH">>) => {
    if (isMaxed(p.id, p.stock)) return; // товар закончился — больше не добавляем
    add({ id: p.id, name: p.name, price: p.priceNum, priceLabel: p.price, img: p.img, weight: p.weight as number, boxL: p.boxL as number, boxW: p.boxW as number, boxH: p.boxH as number, stock: p.stock });
    setAddedId(p.id);
    setTimeout(() => setAddedId(null), 1800);
  }, [add, isMaxed]);

  /* ── Scroll progress bar ── */
  useEffect(() => {
    const bar = progressRef.current; if (!bar) return;
    const update = () => {
      const p = window.scrollY / (document.body.scrollHeight - window.innerHeight);
      bar.style.transform = `scaleX(${p})`;
    };
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, []);

  /* ── GSAP ── */
  useEffect(() => {
    if (gsapAnimated.current) return;
    gsapAnimated.current = true;
    const ctx = gsap.context(() => {

      /* ── Hero entrance — cinematic ── */
      // Сначала скрываем весь контент
      gsap.set([".hero-label", ".hero-word .split-inner", ".hero-sub", ".hero-btns", ".hero-scroll-ind", ".hero-line"], {
        opacity: 0,
      });
      gsap.set(heroContent.current, { opacity: 1 });

      const tl = gsap.timeline({ defaults: { ease: "power4.out" }, delay: 0.1 });

      // Фон: быстрый zoom из темноты
      tl.fromTo(heroBg.current,
        { scale: 1.12, filter: "brightness(0.4)" },
        { scale: 1.06, filter: "brightness(1)", duration: 2.0, ease: "power2.out" },
        0
      );

      // Оверлей: постепенно проявляется
      tl.fromTo(".hero-overlay",
        { opacity: 0 },
        { opacity: 1, duration: 1.4, ease: "power2.inOut" },
        0.2
      );

      // Лейбл сверху — fade + blur
      tl.fromTo(".hero-label",
        { opacity: 0, y: -10, letterSpacing: "0.4em", filter: "blur(6px)" },
        { opacity: 1, y: 0, letterSpacing: "0.25em", filter: "blur(0px)", duration: 1.0 },
        0.5
      );

      // Тонкая горизонтальная линия-разделитель (если есть)
      tl.fromTo(".hero-line",
        { scaleX: 0, opacity: 0 },
        { scaleX: 1, opacity: 1, duration: 0.8, ease: "power3.out", transformOrigin: "left" },
        0.7
      );

      // Заголовок: слова вылетают снизу с масштабом
      tl.fromTo(".hero-word .split-inner",
        { y: "115%", opacity: 0, scaleY: 1.1 },
        { y: "0%", opacity: 1, scaleY: 1, duration: 1.2, stagger: 0.13, ease: "power4.out" },
        0.65
      );

      // Подзаголовок: blur reveal
      tl.fromTo(".hero-sub",
        { opacity: 0, y: 18, filter: "blur(8px)" },
        { opacity: 1, y: 0, filter: "blur(0px)", duration: 1.1, ease: "power3.out" },
        1.1
      );

      // Кнопки: снизу вверх со stagger
      tl.fromTo(".hero-btn-item",
        { opacity: 0, y: 22, scale: 0.96 },
        { opacity: 1, y: 0, scale: 1, duration: 0.9, stagger: 0.14, ease: "back.out(1.3)" },
        1.35
      );

      // Scroll indicator
      tl.fromTo(".hero-scroll-ind",
        { opacity: 0, y: 10 },
        { opacity: 0.55, y: 0, duration: 1.0 },
        1.6
      );

      /* ── Hero bg subtle breathe ── */
      gsap.to(heroBg.current, {
        scale: 1.05, duration: 16, ease: "sine.inOut", yoyo: true, repeat: -1,
      });

      /* ── Hero parallax bg ── */
      gsap.to(heroBg.current, {
        yPercent: 30, ease: "none",
        scrollTrigger: { trigger: heroRef.current, start: "top top", end: "bottom top", scrub: 1.5 },
      });

      /* ── Hero content slow fade+lift on scroll ── */
      gsap.to(heroContent.current, {
        yPercent: -12, opacity: 0, ease: "none",
        scrollTrigger: { trigger: heroRef.current, start: "40% top", end: "bottom top", scrub: 1 },
      });

      /* ── About ── */
      gsap.fromTo(aboutText.current, { opacity: 0, x: -20 }, {
        opacity: 1, x: 0, duration: 1.3, ease: "power3.out",
        scrollTrigger: { trigger: aboutText.current, start: "top 80%" },
      });
      // About image: clip-path reveal left→right
      gsap.fromTo(aboutImg.current,
        { clipPath: "inset(0 100% 0 0)", opacity: 1 },
        {
          clipPath: "inset(0 0% 0 0)", duration: 1.5, ease: "power4.inOut",
          scrollTrigger: { trigger: aboutImg.current, start: "top 80%" },
        }
      );
      gsap.fromTo(aboutImg.current, { scale: 1.04 }, {
        scale: 1, duration: 1.5, ease: "power3.out",
        scrollTrigger: { trigger: aboutImg.current, start: "top 80%" },
      });
      // About parallax image
      gsap.to(".about-img-inner", {
        yPercent: -10, ease: "none",
        scrollTrigger: { trigger: "#about", start: "top bottom", end: "bottom top", scrub: 1.2 },
      });

      /* ── Section headings — mask reveal + accent line ── */
      gsap.utils.toArray<HTMLElement>(".sec-heading").forEach((heading) => {
        const inners = heading.querySelectorAll(".split-inner");
        const line = heading.parentElement?.querySelector(".sec-underline") as HTMLElement | null;

        const tl = gsap.timeline({
          scrollTrigger: { trigger: heading, start: "top 84%", once: true },
        });

        inners.forEach((el, i) => {
          tl.fromTo(el,
            { y: "108%", opacity: 0, skewX: 3 },
            { y: "0%", opacity: 1, skewX: 0, duration: 1.1, ease: "power4.out" },
            i * 0.08
          );
        });

        if (line) {
          tl.fromTo(line,
            { scaleX: 0, opacity: 0 },
            { scaleX: 1, opacity: 1, duration: 0.7, ease: "power3.out", transformOrigin: "left" },
            0.4
          );
        }
      });

      /* ── Generic fade-up with slight rotation ── */
      gsap.utils.toArray<HTMLElement>(".gsap-fade").forEach((el) => {
        gsap.fromTo(el, { opacity: 0, y: 36, rotateX: 8 }, {
          opacity: 1, y: 0, rotateX: 0, duration: 0.95, ease: "power3.out",
          scrollTrigger: { trigger: el, start: "top 86%" },
        });
      });

      /* ── Product cards — hover эффекты (появление обрабатывается IntersectionObserver'ом) ── */
      gsap.utils.toArray<HTMLElement>(".product-card").forEach((card) => {
        const img = card.querySelector(".card-img") as HTMLElement | null;
        const overlay = card.querySelector(".card-overlay") as HTMLElement | null;
        const info = card.querySelector(".card-info") as HTMLElement | null;

        card.addEventListener("mouseenter", () => {
          gsap.to(card,   { y: -6, duration: 0.5, ease: "power2.out",
            boxShadow: "0 16px 40px rgba(46,42,38,0.12), 0 3px 10px rgba(46,42,38,0.06)" });
          if (img)     gsap.to(img,     { scale: 1.04, duration: 1.1, ease: "power2.out" });
          if (overlay) gsap.to(overlay, { opacity: 1, duration: 0.45, ease: "power2.out" });
          if (info)    gsap.to(info,    { y: -2, duration: 0.45, ease: "power2.out" });
        });

        card.addEventListener("mouseleave", () => {
          gsap.to(card,   { y: 0, duration: 0.6, ease: "power2.out",
            boxShadow: "0 2px 8px rgba(46,42,38,0.04)" });
          if (img)     gsap.to(img,     { scale: 1, duration: 0.8, ease: "power2.out" });
          if (overlay) gsap.to(overlay, { opacity: 0, duration: 0.35, ease: "power2.inOut" });
          if (info)    gsap.to(info,    { y: 0, duration: 0.45, ease: "power2.out" });
        });
      });


      /* ── Value items ── */
      gsap.utils.toArray<HTMLElement>(".value-item").forEach((el, i) => {
        gsap.fromTo(el,
          { opacity: 0, y: 50, clipPath: "inset(0 0 100% 0)" },
          {
            opacity: 1, y: 0, clipPath: "inset(0 0 0% 0)",
            duration: 0.9, ease: "power3.out", delay: i * 0.08,
            scrollTrigger: { trigger: el, start: "top 87%" },
          }
        );
        // Hover: slight lift
        el.addEventListener("mouseenter", () => {
          gsap.to(el, { y: -4, duration: 0.35, ease: "power2.out" });
        });
        el.addEventListener("mouseleave", () => {
          gsap.to(el, { y: 0, duration: 0.5, ease: "elastic.out(1, 0.4)" });
        });
      });

      /* ── Value numbers count up ── */
      gsap.utils.toArray<HTMLElement>(".value-num").forEach((el) => {
        const target = parseInt(el.getAttribute("data-num") || "0");
        ScrollTrigger.create({
          trigger: el, start: "top 85%", once: true,
          onEnter: () => {
            gsap.fromTo({ n: 0 }, { n: target }, {
              duration: 1.2, ease: "power2.out",
              onUpdate: function () {
                el.textContent = String(Math.round((this as any).targets()[0].n)).padStart(2, "0");
              },
            });
          },
        });
      });

      /* ── Steps ── */
      gsap.utils.toArray<HTMLElement>(".step-item").forEach((el, i) => {
        const tl = gsap.timeline({
          scrollTrigger: { trigger: el, start: "top 85%" },
        });
        tl.fromTo(el,
          { opacity: 0, x: -40, y: 30 },
          { opacity: 1, x: 0, y: 0, duration: 1.0, ease: "power3.out", delay: i * 0.15 }
        );
        // Animate dot appearing
        const dot = el.querySelector(".step-dot");
        if (dot) {
          tl.fromTo(dot,
            { opacity: 0, scale: 0 },
            { opacity: 1, scale: 1, duration: 0.5, ease: "back.out(3)" },
            `-=0.3`
          );
          // Pulsing dot
          gsap.to(dot, {
            scale: 1.8, opacity: 0.4, repeat: -1, yoyo: true, duration: 1.2,
            ease: "sine.inOut", delay: (i * 0.15) + 1,
          });
        }
        // Animate horizontal line
        const lineH = el.querySelector(".step-line-h");
        if (lineH) {
          tl.fromTo(lineH, { scaleX: 0 }, { scaleX: 1, duration: 0.6, ease: "power2.out", transformOrigin: "left" }, `-=0.4`);
        }
        // Animate connector
        const connector = el.querySelector(".step-line");
        if (connector) {
          gsap.fromTo(connector, { scaleX: 0 }, {
            scaleX: 1, duration: 0.8, ease: "power2.out",
            scrollTrigger: { trigger: el, start: "top 80%" },
            delay: 0.5 + i * 0.1,
          });
        }
      });

      /* ── Contacts heading ── */
      /* ── Process section ── */
      gsap.fromTo(".process-video",
        { opacity: 0, x: 40, scale: 0.96 },
        { opacity: 1, x: 0, scale: 1, duration: 1.1, ease: "power3.out",
          scrollTrigger: { trigger: "#process", start: "top 75%" } }
      );
      gsap.fromTo(".process-text .split-inner",
        { opacity: 0, y: 30 },
        { opacity: 1, y: 0, duration: 0.9, ease: "power3.out",
          scrollTrigger: { trigger: "#process", start: "top 75%" } }
      );
      gsap.utils.toArray<HTMLElement>(".process-step").forEach((el, i) => {
        gsap.fromTo(el,
          { opacity: 0, x: -20 },
          { opacity: 1, x: 0, duration: 0.7, ease: "power2.out", delay: 0.15 * i,
            scrollTrigger: { trigger: "#process", start: "top 70%" } }
        );
      });

      gsap.fromTo(".contacts-block .sec-heading .split-inner",
        { y: "100%", opacity: 0 },
        {
          y: "0%", opacity: 1, duration: 1.1, ease: "power4.out", stagger: 0.12,
          scrollTrigger: { trigger: ".contacts-block", start: "top 80%" },
        }
      );
      gsap.fromTo(".contacts-block p",
        { opacity: 0, y: 20 },
        {
          opacity: 1, y: 0, duration: 1.0, ease: "power3.out",
          scrollTrigger: { trigger: ".contacts-block", start: "top 78%" },
          delay: 0.4,
        }
      );
      /* Contact pills stagger */
      gsap.utils.toArray<HTMLElement>(".contact-pill").forEach((el, i) => {
        gsap.fromTo(el,
          { opacity: 0, y: 20, scale: 0.95 },
          {
            opacity: 1, y: 0, scale: 1, duration: 0.7, ease: "back.out(1.4)", delay: i * 0.1,
            scrollTrigger: { trigger: el, start: "top 88%" },
          }
        );
      });

      /* ── Horizontal marquee on about divider ── */
      gsap.to(".marquee-inner", {
        xPercent: -50, ease: "none", duration: 18, repeat: -1,
      });

      /* ── Footer line wipe ── */
      gsap.fromTo(".footer-line", { scaleX: 0 }, {
        scaleX: 1, duration: 1.4, ease: "power3.out",
        scrollTrigger: { trigger: "footer", start: "top 90%" },
      });

      /* ── Animated horizontal dividers ── */
      gsap.utils.toArray<HTMLElement>(".line-reveal").forEach((el) => {
        gsap.fromTo(el, { scaleX: 0 }, {
          scaleX: 1, duration: 1.0, ease: "power3.out", transformOrigin: "left",
          scrollTrigger: { trigger: el, start: "top 88%" },
        });
      });

      /* ── Section heading accent char ── */
      gsap.utils.toArray<HTMLElement>(".sec-accent").forEach((el) => {
        gsap.fromTo(el, { opacity: 0, x: -10 }, {
          opacity: 1, x: 0, duration: 0.8, ease: "power3.out",
          scrollTrigger: { trigger: el, start: "top 88%" },
        });
      });

      /* ── Staggered nav links on load ── */
      gsap.fromTo(".nav-link",
        { opacity: 0, y: -8 },
        { opacity: 1, y: 0, stagger: 0.1, duration: 0.7, ease: "power2.out", delay: 1.8 }
      );

    });

    return () => ctx.revert();
  }, []);

  /* ─── RENDER ─────────────────────────────────────────── */
  return (
    <div className="bg-cream min-h-screen overflow-x-hidden">

      {/* ── Scroll progress bar ── */}
      <div ref={progressRef} className="fixed top-0 left-0 right-0 z-[9998] h-[2px] origin-left" style={{ background: "var(--color-accent)", transform: "scaleX(0)" }} />

      {/* ═══ NAV ═══ */}
      <nav className={`fixed top-0 left-0 right-0 z-50 flex items-center justify-between px-6 md:px-14 py-4 transition-all duration-500 ${navSolid ? "nav-blur bg-graphite/85" : ""}`}>
        <a href="#" className="leading-none">
          <img src="/logo-white.png" alt="Nikolos Ceramic" className="h-10 opacity-95" />
        </a>
        <div className="flex items-center gap-6 md:gap-8">
          <div className="hidden md:flex gap-10">
            {[["#about","О бренде"],["#products","Изделия"],["#workshops","Мастер-классы"],["#order","Заказать"],["#contacts","Контакты"]].map(([href, label]) => (
              <a key={href} href={href} className="nav-link font-body text-[13px] font-normal tracking-[0.18em] uppercase text-warm-white/80 hover:text-white transition-colors duration-300 no-underline relative">
                {label}
              </a>
            ))}
          </div>
          {/* Booking CTA */}
          {workshops.length > 0 && (
            <button
              onClick={() => { setMenuOpen(false); setBookingAll(true); }}
              className="nav-book-btn font-body text-[11px] md:text-[12px] font-medium tracking-[0.16em] uppercase px-3.5 md:px-5 py-2 md:py-2.5 bg-warm-white text-graphite hover:bg-accent hover:text-warm-white transition-all duration-300 whitespace-nowrap rounded-full hover:-translate-y-0.5"
            >
              Записаться
            </button>
          )}

          {/* Cart button */}
          <button onClick={() => setCartOpen(true)}
            className="relative flex items-center gap-2 text-warm-white/80 hover:text-white transition-colors duration-300"
            aria-label="Корзина">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/>
              <line x1="3" y1="6" x2="21" y2="6"/>
              <path d="M16 10a4 4 0 0 1-8 0"/>
            </svg>
            {count > 0 && (
              <span className="absolute -top-2 -right-2 w-4.5 h-4.5 min-w-[18px] min-h-[18px] bg-accent text-warm-white font-body text-[10px] font-medium rounded-full flex items-center justify-center leading-none px-1">
                {count}
              </span>
            )}
          </button>

          {/* Burger (mobile) */}
          <button
            onClick={() => setMenuOpen((v) => !v)}
            className="md:hidden text-warm-white/85 hover:text-white transition-colors duration-300"
            aria-label="Меню"
          >
            {menuOpen ? (
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
                <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
              </svg>
            ) : (
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
                <line x1="3" y1="7" x2="21" y2="7"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="17" x2="21" y2="17"/>
              </svg>
            )}
          </button>
        </div>
      </nav>

      {/* ═══ MOBILE MENU ═══ */}
      <div
        className={`md:hidden fixed inset-0 z-40 transition-opacity duration-300 ${menuOpen ? "opacity-100 pointer-events-auto" : "opacity-0 pointer-events-none"}`}
      >
        <div className="absolute inset-0" style={{ background: "#2E2A26" }} onClick={() => setMenuOpen(false)} />
        <div className="relative h-full flex flex-col justify-center px-8 gap-1">
          {[["#about","О бренде"],["#products","Изделия"],["#workshops","Мастер-классы"],["#order","Заказать"],["#contacts","Контакты"]].map(([href, label]) => (
            <a
              key={href}
              href={href}
              onClick={() => setMenuOpen(false)}
              className="font-display text-[30px] font-light text-warm-white/90 no-underline py-2.5 border-b border-warm-white/10"
            >
              {label}
            </a>
          ))}
          {workshops.length > 0 && (
            <button
              onClick={() => { setMenuOpen(false); setBookingAll(true); }}
              className="mt-8 w-full font-body text-[12px] font-medium tracking-[0.18em] uppercase py-4 bg-warm-white text-graphite"
            >
              Записаться на мастер-класс
            </button>
          )}
        </div>
      </div>

      {/* ═══ HERO ═══ */}
      <section ref={heroRef} className="relative h-screen min-h-[600px] overflow-hidden flex items-center">
        <div ref={heroBg} className="absolute -inset-[15%] bg-cover bg-center will-change-transform"
          style={{ backgroundImage: "url('/item-stakan-ribbed.jpg')", backgroundPosition: "center 40%" }} />
        <div className="hero-overlay absolute inset-0" style={{ background: "linear-gradient(135deg, rgba(22,16,10,0.86) 0%, rgba(40,34,28,0.52) 55%, rgba(22,16,10,0.32) 100%)" }} />
        <div className="grain" />

        {/* Floating particles */}
        {[
          { x: 100,  y: 180, size: 6,   delay: 0.3, dur: 6.0 },
          { x: 280,  y: 360, size: 3.5, delay: 1.0, dur: 7.0 },
          { x: 520,  y: 200, size: 5,   delay: 0.6, dur: 6.5 },
          { x: 820,  y: 420, size: 4,   delay: 1.8, dur: 5.5 },
          { x: 1080, y: 260, size: 5,   delay: 1.2, dur: 6.8 },
          { x: 180,  y: 520, size: 3,   delay: 2.5, dur: 5.8 },
          { x: 700,  y: 500, size: 4.5, delay: 2.0, dur: 7.2 },
          { x: 420,  y: 450, size: 2.5, delay: 1.5, dur: 6.2 },
          { x: 960,  y: 160, size: 3,   delay: 3.0, dur: 5.5 },
          { x: 340,  y: 140, size: 2,   delay: 0.9, dur: 7.5 },
          { x: 650,  y: 330, size: 3,   delay: 4,   dur: 5.0, shape: "line" as const },
          { x: 200,  y: 280, size: 4,   delay: 2.8, dur: 6.0, shape: "line" as const },
          { x: 900,  y: 380, size: 3,   delay: 1.6, dur: 5.5, shape: "line" as const },
        ].map((p, i) => <HeroParticle key={i} {...p} />)}

        <div ref={heroContent} className="relative z-10 w-full max-w-[1200px] mx-auto px-6 md:px-12">
          {/* Brand logo mark in hero */}
          <div className="hero-label mb-8">
            <img src="/logo-white.png" alt="Nikolos Ceramic" className="h-14 md:h-20 opacity-90" />
          </div>

          <div className="hero-line w-10 mb-8" style={{ height: "1px", background: "rgba(253,250,246,0.35)" }} />

          <h1 className="font-display font-light leading-[1.05] text-warm-white tracking-tight mb-7 max-w-[740px]"
            style={{ fontSize: "clamp(52px, 7.5vw, 96px)" }}>
            <span className="hero-word">
              <SplitWords text="Керамика" />
            </span>
            <br />
            <em className="hero-word italic font-light">
              <SplitWords text="ручной работы" />
            </em>
          </h1>

          <p className="hero-sub font-body text-lg font-normal leading-relaxed text-warm-white/85 max-w-[400px] mb-14 opacity-0">
            Авторская посуда, созданная вручную<br />в маленькой мастерской
          </p>

          <div className="hero-btns flex flex-col gap-5">
            <div className="flex gap-3 flex-wrap">
              <span className="hero-btn-item inline-block">
                <button
                  onClick={() => workshops.length > 0 ? setBookingAll(true) : (window.location.hash = "#workshops")}
                  className="btn-main btn-hero-primary"
                >
                  Записаться на мастер-класс
                </button>
              </span>
              <span className="hero-btn-item inline-block">
                <MagneticBtn href="#products" className="btn-main btn-outline-light">Смотреть изделия</MagneticBtn>
              </span>
            </div>

            <div className="hero-btn-item flex items-center gap-3">
              <span className="font-body text-[11px] tracking-[0.12em] uppercase text-warm-white/50 hidden sm:inline">Написать:</span>
              <a href={WA} target="_blank" rel="noopener noreferrer" aria-label="Написать в WhatsApp" className="hero-icon-btn" title="WhatsApp">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/>
                </svg>
              </a>
              <a href="https://max.ru/u/f9LHodD0cOJEFi0Q" target="_blank" rel="noopener noreferrer" aria-label="Написать в MAX" className="hero-icon-btn" title="MAX">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
                </svg>
              </a>
              <a href="https://t.me/nikolos_ceramica" target="_blank" rel="noopener noreferrer" aria-label="Написать в Telegram" className="hero-icon-btn" title="Telegram">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/>
                </svg>
              </a>
            </div>
          </div>
        </div>

        <div className="hero-scroll-ind absolute bottom-10 left-1/2 -translate-x-1/2 flex flex-col items-center gap-2.5 opacity-0">
          <span className="font-body text-[9px] tracking-[0.22em] uppercase text-warm-white/45">Scroll</span>
          <div className="relative w-px h-12 overflow-hidden">
            <div className="scroll-line absolute inset-0" style={{ background: "linear-gradient(to bottom, rgba(253,250,246,0.7), rgba(253,250,246,0.1))" }} />
          </div>
        </div>
      </section>

      {/* ═══ MARQUEE DIVIDER ═══ */}
      <div className="overflow-hidden border-y border-sand py-4 bg-warm-white">
        <div className="marquee-inner flex gap-16 whitespace-nowrap" style={{ width: "200%" }}>
          {[...Array(12)].map((_, i) => (
            <span key={i} className="marquee-item font-display text-base font-light tracking-[0.25em] uppercase select-none">
              Ручная работа · Авторская керамика · Nikolos Ceramic ·&nbsp;
            </span>
          ))}
        </div>
      </div>


      {/* ═══ PRODUCTS ═══ */}
      <section id="products" className="bg-warm-white py-24 md:py-32 px-6 md:px-12">
        <div className="max-w-[1200px] mx-auto">
          <div className="mb-12 md:mb-16 flex justify-between items-end flex-wrap gap-6">
            <div>
              <SectionLabel className="mb-5 gsap-fade">Коллекция</SectionLabel>
              <h2 className="font-display font-light leading-tight text-graphite tracking-tight sec-heading overflow-hidden mb-4"
                style={{ fontSize: "clamp(40px, 4.5vw, 60px)" }}>
                <span className="split-inner inline-block">Изделия —&nbsp;</span>
                <span className="split-inner inline-block text-beige products-count">0</span>
              </h2>
              <div className="sec-underline w-12 h-px bg-accent" />
            </div>
            <p className="font-body text-[15px] font-normal text-graphite-light max-w-[260px] text-right leading-relaxed gsap-fade">
              Каждое изделие в единственном экземпляре или небольшой серии
            </p>
          </div>

          {/* ── Featured — always the live product chosen by /api/featured (admin «Витрина»); never hardcoded ── */}
          {featured === undefined ? (
            <div className="featured-block mb-20 grid grid-cols-1 lg:grid-cols-2 gap-0 overflow-hidden rounded-2xl bg-sand/40 animate-pulse" aria-hidden="true">
              <div className="h-[440px] lg:h-[560px] bg-sand/60" />
              <div className="hidden lg:block" />
            </div>
          ) : featured ? (() => {
            const f = featured;
            const hasVariants = !!((f.optionVariants && f.optionVariants.length > 0) || (f.variants && f.variants.length > 0));
            const fMaxed = isMaxed(f.id, f.stock);
            const open = () => openProduct(f);
            return (
            <div id={`featured-product-${f.id}`} data-featured-id={f.id} className="featured-block mb-20 grid grid-cols-1 lg:grid-cols-2 gap-0 bg-warm-white overflow-hidden shadow-[0_4px_40px_rgba(46,42,38,0.08)] rounded-2xl">
              {/* Photo */}
              <button type="button" onClick={open} aria-label={`Открыть: ${f.name}`}
                className="relative block h-[440px] lg:h-[560px] overflow-hidden cursor-pointer text-left bg-sand">
                <img src={f.img} alt={f.name} className="w-full h-full object-cover" decoding="async" />
                <div className="absolute inset-0 pointer-events-none" style={{ background: "linear-gradient(135deg, rgba(46,42,38,0.08) 0%, transparent 60%)" }} />
              </button>
              {/* Text */}
              <div className="flex flex-col justify-center p-8 sm:p-10 lg:p-16 bg-warm-white min-w-0">
                <span className="section-label mb-6 block">Выбор мастерской{f.stock === 1 ? " · последний экземпляр" : ""}</span>
                <div className="w-8 h-px bg-accent mb-6" />
                <h3 className="font-display font-light text-graphite leading-[1.08] mb-5 break-words line-clamp-4" style={{ fontSize: "clamp(30px, 3.6vw, 50px)" }}>
                  <button type="button" onClick={open} className="text-left hover:text-accent transition-colors duration-300">{f.name}</button>
                </h3>
                <p className="font-body text-[14px] font-normal text-graphite-light leading-[1.8] mb-10 max-w-[360px] line-clamp-5">
                  {f.desc}
                </p>
                <div className="flex items-center flex-wrap gap-x-8 gap-y-5">
                  <div>
                    <span className="font-body text-[11px] tracking-[0.14em] uppercase text-graphite-light block mb-1">Цена</span>
                    <span className="font-display text-[34px] font-normal text-graphite leading-none">{f.price}</span>
                  </div>
                  <div className="flex items-center gap-5 flex-wrap">
                    {hasVariants ? (
                      <button onClick={open} className="btn-main btn-solid"><span>Выбрать вариант</span></button>
                    ) : (
                      <button
                        disabled={fMaxed}
                        onClick={() => handleAddToCart(f)}
                        className={`btn-main ${fMaxed ? "opacity-40 cursor-not-allowed" : "btn-solid"}`}
                      >
                        <span>{fMaxed ? "Раскуплено" : addedId === f.id ? "✓ Добавлено" : "В корзину"}</span>
                      </button>
                    )}
                    <button onClick={open} className="font-body text-[11px] tracking-[0.2em] uppercase text-graphite-light border-b border-graphite-light/40 pb-0.5 hover:text-accent hover:border-accent transition-all">
                      Подробнее
                    </button>
                  </div>
                </div>
              </div>
            </div>
            );
          })() : (
            /* Nothing is available right now — calm, on-brand fallback (never a sold or archived product) */
            <div data-featured-empty className="featured-block mb-20 grid grid-cols-1 lg:grid-cols-2 gap-0 bg-warm-white overflow-hidden shadow-[0_4px_40px_rgba(46,42,38,0.08)] rounded-2xl">
              <div className="relative h-[260px] lg:h-auto lg:min-h-[420px] overflow-hidden bg-sand">
                <img src="/item-stakan-ribbed.jpg" alt="" aria-hidden="true" className="absolute inset-0 w-full h-full object-cover opacity-80" decoding="async" />
                <div className="absolute inset-0" style={{ background: "linear-gradient(135deg, rgba(46,42,38,0.18) 0%, transparent 65%)" }} />
              </div>
              <div className="flex flex-col justify-center p-8 sm:p-10 lg:p-16 bg-warm-white">
                <span className="section-label mb-6 block">Скоро в мастерской</span>
                <div className="w-8 h-px bg-accent mb-6" />
                <h3 className="font-display font-light text-graphite leading-[1.08] mb-5" style={{ fontSize: "clamp(30px, 3.6vw, 50px)" }}>
                  Новая партия уже обжигается
                </h3>
                <p className="font-body text-[14px] font-normal text-graphite-light leading-[1.8] mb-10 max-w-[360px]">
                  Все изделия сейчас разобраны. Напишите мне — расскажу, что выйдет из печи следующим, и сделаю на заказ то, что вам по душе.
                </p>
                <div className="flex items-center flex-wrap gap-x-8 gap-y-4">
                  <a href={WA} target="_blank" rel="noopener noreferrer" className="btn-main btn-solid"><span>Написать в WhatsApp</span></a>
                  <a href="https://t.me/nikolos_ceramica" target="_blank" rel="noopener noreferrer" className="font-body text-[11px] tracking-[0.2em] uppercase text-graphite-light border-b border-graphite-light/40 pb-0.5 hover:text-accent hover:border-accent transition-all">Telegram</a>
                </div>
              </div>
            </div>
          )}

          {/* ── Фильтр по категориям ── */}
          <div className="flex flex-wrap gap-2.5 mb-12">
            {["Все", ...Array.from(new Set(catalogVisible.map(p => p.tag)))].map((tag) => (
              <button
                key={tag}
                onClick={() => setActiveTag(tag)}
                className={`filter-btn ${activeTag === tag ? "active" : ""}`}
              >
                {tag}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-6">
            {catalogState === "loading" && Array.from({ length: 8 }).map((_, i) => (
              <div key={`sk-${i}`} className="aspect-[4/5] rounded-2xl bg-sand/50 animate-pulse" aria-hidden="true" />
            ))}
            {catalogState === "error" && (
              <div className="col-span-full text-center py-16 font-body text-[14px] text-graphite-light leading-relaxed">
                Не удалось загрузить изделия. Обновите страницу или напишите мне в{" "}
                <a href={WA} target="_blank" rel="noopener noreferrer" className="text-accent border-b border-accent/40">WhatsApp</a>.
              </div>
            )}
            {catalogState === "ready" && catalogVisible.length === 0 && (
              <div className="col-span-full text-center py-16 font-body text-[14px] text-graphite-light leading-relaxed">
                Новые изделия появятся совсем скоро.
              </div>
            )}
            {/* Available products first (stable: admin order is kept inside each group); sold-out ones follow */}
            {[...catalogVisible.filter(p => activeTag === "Все" || p.tag === activeTag)]
              .sort((a, b) => Number(isAvailable(b)) - Number(isAvailable(a)))
              .map((p, idx) => {
              const varIdx = selectedVariants[p.id] ?? 0;
              const hasOptionVariants = !!(p.optionVariants && p.optionVariants.length > 0);
              const ovIdx = selectedOptionVariants[p.id] ?? 0;
              const activeOptionVariant = hasOptionVariants ? p.optionVariants![ovIdx] : undefined;
              const activeImg = activeOptionVariant ? (activeOptionVariant.img ?? p.img) : p.variants ? p.variants[varIdx].img : p.img;
              // Catalog card uses the lighter thumb-size derivative — falls back to the display
              // image (then nothing extra happens) on legacy/static products that have no thumb.
              const activeImgThumb = activeOptionVariant
                ? (activeOptionVariant.imgThumb ?? activeOptionVariant.img ?? p.imgThumb ?? activeImg)
                : (p.imgThumb ?? activeImg);
              const activeName = activeOptionVariant ? `${p.name} — ${activeOptionVariant.label}` : p.variants ? `${p.name} — ${p.variants[varIdx].label}` : p.name;
              const cartItem = { ...p, img: activeImg, name: activeName };
              const maxed = isMaxed(p.id, p.stock);
              return (
              <TiltCard key={p.id} className="product-card cursor-pointer">
                {/* Image */}
                <div className="overflow-hidden aspect-[4/5] bg-sand relative"
                  onClick={() => openProduct(p, varIdx, ovIdx)}>
                  <img
                    src={activeImgThumb}
                    alt={activeName}
                    className="card-img w-full h-full object-cover transition-opacity duration-500"
                    style={{ opacity: 0 }}
                    loading={idx < 8 ? "eager" : "lazy"}
                    decoding="async"
                    ref={(el) => { if (el && el.complete) el.style.opacity = "1"; }}
                    onLoad={(e) => { (e.target as HTMLImageElement).style.opacity = "1"; }}
                  />
                  <span className="card-tag">{p.tag}</span>
                  {/* Stock badge */}
                  {p.stock !== undefined && (
                    <span className={`absolute top-10 right-3 font-body text-[9px] tracking-[0.15em] uppercase px-2 py-1 rounded-md ${
                      maxed ? "bg-graphite-light/80 text-warm-white backdrop-blur-sm" : p.stock === 1 ? "bg-accent text-warm-white" : "bg-graphite/75 text-warm-white backdrop-blur-sm"
                    }`}>
                      {maxed ? "В корзине" : p.stock === 1 ? "Последняя" : `Осталось ${p.stock}`}
                    </span>
                  )}
                  {/* hover overlay */}
                  <div className="card-overlay absolute inset-0 flex items-end justify-between p-5 opacity-0"
                    style={{ background: "linear-gradient(to top, rgba(46,42,38,0.88) 0%, rgba(46,42,38,0.3) 45%, transparent 100%)" }}>
                    <button
                      onClick={(e) => { e.stopPropagation(); handleAddToCart(cartItem); }}
                      disabled={maxed}
                      className={`font-body text-[11px] tracking-[0.2em] uppercase border-b pb-0.5 transition-all ${
                        maxed
                          ? "text-warm-white/40 border-transparent cursor-not-allowed"
                          : "text-warm-white border-warm-white/40 hover:border-warm-white"
                      }`}>
                      {maxed ? "Раскуплено" : addedId === p.id ? "✓ Добавлено" : "В корзину →"}
                    </button>
                    <button
                      onClick={(e) => { e.stopPropagation(); openProduct(p, varIdx, ovIdx); }}
                      className="font-body text-[11px] tracking-[0.2em] uppercase text-warm-white/70 hover:text-warm-white transition-all">
                      Смотреть
                    </button>
                  </div>
                </div>
                {/* Info */}
                <div className="card-info p-5 pt-4 pb-5">
                  <h3 className="font-display text-[17px] sm:text-[22px] font-normal text-graphite mb-1.5 leading-tight tracking-[0.01em] line-clamp-2">{p.name}</h3>
                  <p className="hidden sm:block font-body text-[13px] text-graphite-light leading-relaxed mb-3 line-clamp-2">{p.desc}</p>
                  {/* Варианты (надпись/цвет) */}
                  {hasOptionVariants && (
                    <div className="flex gap-1.5 mb-3 flex-wrap">
                      {p.optionVariants!.map((v, vi) => (
                        <button
                          key={v.id}
                          onClick={(e) => { e.stopPropagation(); setSelectedOptionVariants(prev => ({ ...prev, [p.id]: vi })); }}
                          className={`font-body text-[10px] font-medium tracking-[0.12em] uppercase px-2.5 py-1 border transition-all duration-200 rounded-lg ${
                            ovIdx === vi
                              ? "bg-graphite text-warm-white border-graphite"
                              : "bg-transparent text-graphite-light border-sand hover:border-graphite hover:text-graphite"
                          }`}
                        >
                          {v.label}
                        </button>
                      ))}
                    </div>
                  )}
                  {/* Варианты (вид) — легаси, не используется одновременно с optionVariants */}
                  {!hasOptionVariants && p.variants && (
                    <div className="flex gap-1.5 mb-3">
                      {p.variants.map((v, vi) => (
                        <button
                          key={vi}
                          onClick={() => setSelectedVariants(prev => ({ ...prev, [p.id]: vi }))}
                          className={`font-body text-[10px] font-medium tracking-[0.12em] uppercase px-2.5 py-1 border transition-all duration-200 rounded-lg ${
                            varIdx === vi
                              ? "bg-graphite text-warm-white border-graphite"
                              : "bg-transparent text-graphite-light border-sand hover:border-graphite hover:text-graphite"
                          }`}
                        >
                          {v.label}
                        </button>
                      ))}
                    </div>
                  )}
                  {/* Price + cart */}
                  <div className="card-price-line">
                    <span className="font-display text-[22px] font-normal text-graphite leading-none">{p.price}</span>
                    <button onClick={() => handleAddToCart(cartItem)} disabled={maxed}
                      className={`font-body text-[10px] font-medium tracking-[0.16em] uppercase border-b pb-0.5 transition-all duration-300 ${
                        maxed
                          ? "text-graphite-light/40 border-transparent cursor-not-allowed"
                          : addedId === p.id
                          ? "text-accent border-accent"
                          : "text-graphite-light border-transparent hover:text-accent hover:border-accent"
                      }`}>
                      {maxed ? "Раскуплено" : addedId === p.id ? "✓ В корзине" : "В корзину"}
                    </button>
                  </div>
                </div>
              </TiltCard>
              );
            })}
          </div>
        </div>
      </section>

      {/* ═══ WHY ═══ */}
      <section className="py-28 md:py-36 px-6 md:px-12 max-w-[1200px] mx-auto">
        <div className="mb-16 md:mb-20">
          <SectionLabel className="mb-5 gsap-fade">Ценность</SectionLabel>
          <h2 className="font-display font-light text-graphite tracking-tight sec-heading overflow-hidden mb-4"
            style={{ fontSize: "clamp(40px, 4.5vw, 60px)" }}>
            <span className="split-inner inline-block">Почему ручная работа</span>
          </h2>
          <div className="sec-underline w-12 h-px bg-accent" />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-0">
          {values.map((item, i) => (
            <div key={i} className="value-item py-12 px-10 border-t border-sand"
              style={{ borderRight: i % 2 === 0 ? "1px solid var(--color-sand)" : "none" }}>
              <div className="value-num font-display text-7xl font-light text-sand leading-none mb-4"
                data-num={parseInt(item.num)}>
                {item.num}
              </div>
              <h3 className="font-display text-2xl font-normal text-graphite mb-3 leading-snug">{item.title}</h3>
              <p className="font-body text-[15px] font-normal leading-relaxed text-graphite-light max-w-[300px]">{item.text}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ═══ ABOUT ═══ */}
      <section id="about" className="py-28 md:py-36 px-6 md:px-12 max-w-[1200px] mx-auto">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-12 md:gap-20 items-center">
          <div ref={aboutText}>
            <SectionLabel className="mb-6 gsap-fade">О бренде</SectionLabel>
            <div className="w-10 h-px bg-beige mb-10 line-reveal" />
            <h2 className="font-display font-light leading-[1.2] text-graphite mb-5 tracking-tight sec-heading"
              style={{ fontSize: "clamp(40px, 4.5vw, 58px)" }}>
              <span className="block overflow-hidden"><span className="split-inner inline-block">Вещи с характером</span></span>
              <span className="block overflow-hidden italic"><span className="split-inner inline-block">и живой фактурой</span></span>
            </h2>
            <div className="sec-underline w-12 h-px bg-accent mb-8" />
            <p className="font-body text-[17px] font-normal leading-[1.9] text-graphite-light mb-6 gsap-fade">
              Каждое изделие создаётся вручную: от формы до глазури. Поэтому у каждой чашки, тарелки или пиалы есть свой характер, небольшая асимметрия и живая фактура.
            </p>
            <p className="font-body text-[17px] font-normal leading-[1.9] text-graphite-light mb-10 gsap-fade">
              Это не фабричная посуда, а предметы, которые хочется держать в руках каждый день.
            </p>

            {/* ── Преимущества ── */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-5">
              {[
                { title: "100% ручная работа", text: "Без форм и штампов — только руки мастера" },
                { title: "Экологичные материалы", text: "Натуральная глина и безопасные глазури" },
                { title: "Единственный экземпляр", text: "Каждая вещь существует в одном виде" },
                { title: "Мастер-классы для всех", text: "Приходите и попробуйте лепку сами" },
                { title: "Быстрая связь", text: "Отвечаю в WhatsApp, Telegram и MAX" },
                { title: "Подарочная упаковка", text: "Каждое изделие бережно упаковано" },
              ].map((adv, i) => (
                <div key={i} className="advantage-item flex gap-3 items-start gsap-fade">
                  <span className="shrink-0 w-6 h-6 rounded-full bg-graphite/5 flex items-center justify-center mt-0.5">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="var(--color-accent)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M20 6L9 17l-5-5"/>
                    </svg>
                  </span>
                  <div>
                    <h4 className="font-body text-[14px] font-semibold text-graphite leading-tight mb-0.5">{adv.title}</h4>
                    <p className="font-body text-[13px] text-graphite-light leading-snug">{adv.text}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div ref={aboutImg} className="relative">
            <div className="aspect-[4/5] overflow-hidden bg-sand rounded-2xl">
              <img src="/workshop.jpg" alt="Мастерская Nikolos Ceramic" className="about-img-inner w-full h-[115%] object-cover -mt-[7.5%]" />
            </div>
            <div className="about-badge absolute -bottom-5 -left-5 bg-graphite text-warm-white px-6 py-4 font-display text-sm tracking-[0.08em] gsap-fade rounded-xl">
              Мастерская · с 2023
            </div>
          </div>
        </div>
      </section>

      {/* ═══ MOODBOARD ═══ */}
      <section className="bg-cream py-24 md:py-32 px-6 md:px-12 overflow-hidden">
        <div className="max-w-[1200px] mx-auto">
          <div className="mb-14 md:mb-16">
            <SectionLabel className="mb-5 gsap-fade">Атмосфера</SectionLabel>
            <h2 className="font-display font-light text-graphite tracking-tight sec-heading overflow-hidden mb-4"
              style={{ fontSize: "clamp(40px, 4.5vw, 60px)" }}>
              <span className="split-inner inline-block">Мудборд бренда</span>
            </h2>
            <div className="sec-underline w-12 h-px bg-accent" />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3 sm:gap-4">
            {/* Фото товаров */}
            <div className="moodboard-tile gsap-fade col-span-1 row-span-2 aspect-[3/4] overflow-hidden rounded-2xl">
              <img src="/item-pause.jpg" alt="" className="w-full h-full object-cover" />
            </div>
            <div className="moodboard-tile gsap-fade col-span-1 aspect-square overflow-hidden rounded-2xl">
              <img src="/item-mug-blue-1.jpg" alt="" className="w-full h-full object-cover" />
            </div>
            {/* Цветовые плашки палитры */}
            <div className="moodboard-tile gsap-fade col-span-1 aspect-square rounded-2xl" style={{ background: "var(--color-graphite)" }} />
            <div className="moodboard-tile gsap-fade col-span-1 aspect-square overflow-hidden rounded-2xl">
              <img src="/item-piala-rose-1.jpg" alt="" className="w-full h-full object-cover" />
            </div>
            <div className="moodboard-tile gsap-fade col-span-1 row-span-2 aspect-[3/4] overflow-hidden rounded-2xl">
              <img src="/item-plate-love.jpg" alt="" className="w-full h-full object-cover" />
            </div>
            <div className="moodboard-tile gsap-fade col-span-1 aspect-square rounded-2xl" style={{ background: "var(--color-accent)" }} />

            <div className="moodboard-tile gsap-fade col-span-1 aspect-square rounded-2xl" style={{ background: "var(--color-sand)" }} />
            <div className="moodboard-tile gsap-fade col-span-1 aspect-square overflow-hidden rounded-2xl">
              <img src="/item-mug-wood.jpg" alt="" className="w-full h-full object-cover" />
            </div>
            <div className="moodboard-tile gsap-fade col-span-1 aspect-square rounded-2xl" style={{ background: "var(--color-beige)" }} />
            <div className="moodboard-tile gsap-fade col-span-1 aspect-square overflow-hidden rounded-2xl">
              <img src="/item-brooch-white.jpg" alt="" className="w-full h-full object-cover" />
            </div>
            <div className="moodboard-tile gsap-fade col-span-1 aspect-square rounded-2xl flex items-center justify-center" style={{ background: "var(--color-warm-white)", border: "1px solid var(--color-sand)" }}>
              <span className="font-display italic text-sm text-graphite-light">Nikolos</span>
            </div>
          </div>

          <p className="font-body text-[13px] text-graphite-light mt-8 max-w-[420px] gsap-fade">
            Тёплые земляные тона, живая фактура глины и характер ручной работы — то, что объединяет каждое изделие Nikolos Ceramic.
          </p>
        </div>
      </section>


      {/* ═══ PROCESS ═══ */}
      <section id="process" className="bg-graphite py-24 md:py-32 px-6 md:px-12 overflow-hidden">
        <div className="max-w-[1200px] mx-auto">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-16 md:gap-24 items-center">

            {/* Text side */}
            <div className="process-text order-2 md:order-1">
              <SectionLabel className="mb-6 !text-sand/60">Мастерство</SectionLabel>
              <h2
                className="font-display font-light text-warm-white tracking-tight sec-heading overflow-hidden mb-6"
                style={{ fontSize: "clamp(36px, 4vw, 56px)" }}
              >
                <span className="split-inner inline-block">Процесс создания</span>
              </h2>
              <div className="sec-underline w-12 h-px bg-accent mb-10" />

              <div className="space-y-8">
                {[
                  { n: "01", title: "Замес глины", desc: "Каждое изделие начинается с подготовки глиняной массы. Тщательный замес убирает воздух и делает материал пластичным." },
                  { n: "02", title: "Лепка на круге", desc: "Форма рождается под руками на гончарном круге. Толщина стенок, изгиб, высота — всё контролируется вручную." },
                  { n: "03", title: "Обжиг и глазурь", desc: "После сушки — первый обжиг. Затем глазурование и финальный обжиг при 1200°C, который раскрывает цвет." },
                ].map((step, i) => (
                  <div key={i} className="process-step flex gap-6 items-start opacity-0">
                    <span className="font-display text-sm text-accent/70 tracking-[0.2em] pt-1 shrink-0">{step.n}</span>
                    <div>
                      <h3 className="font-display text-lg font-normal text-warm-white mb-1">{step.title}</h3>
                      <p className="font-body text-[14px] leading-relaxed text-warm-white/55">{step.desc}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Video side */}
            <div className="process-video order-1 md:order-2 relative">
              <div className="relative mx-auto" style={{ maxWidth: 340 }}>
                {/* Decorative border */}
                <div className="absolute -inset-3 border border-warm-white/8 rounded-2xl pointer-events-none" />
                <video
                  src="/process.mp4"
                  autoPlay
                  loop
                  muted
                  playsInline
                  className="w-full rounded-2xl object-cover"
                  style={{ aspectRatio: "9/16", maxHeight: 600 }}
                />
                {/* Gradient overlay at bottom */}
                <div className="absolute bottom-0 left-0 right-0 h-24 rounded-b-2xl"
                  style={{ background: "linear-gradient(to top, #2C2B29, transparent)" }} />
              </div>
            </div>

          </div>
        </div>
      </section>

      {/* ═══ HOW TO ORDER ═══ */}
      <section id="order" className="bg-warm-white py-24 md:py-32 px-6 md:px-12">
        <div className="max-w-[1200px] mx-auto">
          <div className="mb-16 md:mb-20">
            <SectionLabel className="mb-5 gsap-fade">Просто</SectionLabel>
            <h2 className="font-display font-light text-graphite tracking-tight sec-heading overflow-hidden mb-4"
              style={{ fontSize: "clamp(40px, 4.5vw, 60px)" }}>
              <span className="split-inner inline-block">Как заказать</span>
            </h2>
            <div className="sec-underline w-12 h-px bg-accent" />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-12">
            {steps.map((step, i) => (
              <div key={i} className="step-item relative">
                {/* connector line between steps */}
                {i < steps.length - 1 && (
                  <div className="step-line hidden md:block" />
                )}
                <div className="step-num-wrap relative inline-block mb-6">
                  <div className="step-num font-display text-8xl font-light text-sand leading-none">{step.num}</div>
                  <div className="step-num-dot absolute -right-2 -top-2 w-2.5 h-2.5 rounded-full bg-accent opacity-0 step-dot" />
                </div>
                <div className="w-10 h-px bg-beige mb-6 step-line-h" />
                <h3 className="font-display text-[28px] font-normal text-graphite mb-4">{step.title}</h3>
                <p className="font-body text-[15px] font-normal leading-relaxed text-graphite-light">{step.desc}</p>
              </div>
            ))}
          </div>

          <div className="mt-20 text-center">
            <MagneticBtn href={WA} target="_blank" className="btn-main btn-solid">
              Написать и выбрать изделие
            </MagneticBtn>
          </div>
        </div>
      </section>

      {/* ═══ WORKSHOPS ═══ */}
      {workshops.length > 0 && (
        <section id="workshops" className="bg-warm-white py-24 md:py-32 px-6 md:px-12">
          <div className="max-w-[1200px] mx-auto">
            <div className="mb-16 md:mb-20">
              <SectionLabel className="mb-5 gsap-fade">Своими руками</SectionLabel>
              <h2 className="font-display font-light text-graphite tracking-tight sec-heading overflow-hidden mb-4"
                style={{ fontSize: "clamp(40px, 4.5vw, 60px)" }}>
                <span className="split-inner inline-block">Мастер-классы</span>
              </h2>
              <div className="sec-underline w-12 h-px bg-accent mb-6" />
              <p className="font-body text-[15px] font-normal leading-relaxed text-graphite-light max-w-[520px] gsap-fade">
                Гончарная лепка и работа на круге в студии на ул. Ямашева, 36. Никакого опыта не нужно.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
              {workshops.map((w) => (
                <div key={w.id} className="workshop-card group gsap-fade overflow-hidden bg-warm-white shadow-[0_4px_30px_rgba(46,42,38,0.06)] flex flex-col">
                  {w.img && (
                    <div className="relative w-full aspect-[16/10] overflow-hidden bg-cream">
                      <img
                        src={w.img}
                        alt={w.name}
                        className="workshop-img w-full h-full object-cover transition-transform duration-700 ease-out group-hover:scale-[1.05]"
                      />
                      <div className="absolute inset-0" style={{ background: "linear-gradient(to top, rgba(46,42,38,0.55) 0%, transparent 45%)" }} />
                      {w.duration && (
                        <span className="absolute top-4 left-4 flex items-center gap-1.5 bg-warm-white/95 backdrop-blur-sm px-3 py-1.5 rounded-full font-body text-[11px] font-medium tracking-[0.05em] text-graphite">
                          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>
                          </svg>
                          {w.duration}
                        </span>
                      )}
                      <span className="absolute bottom-4 left-4 flex items-center gap-2 text-warm-white">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
                          <circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3"/>
                        </svg>
                        <span className="font-body text-[11px] tracking-[0.16em] uppercase opacity-90">Своими руками</span>
                      </span>
                    </div>
                  )}
                  <div className="p-8 md:p-10 flex flex-col flex-1">
                    <h3 className="font-display text-[24px] font-normal text-graphite mb-3 leading-snug">{w.name}</h3>
                    <p className="font-body text-[14px] leading-relaxed text-graphite-light mb-6 flex-1">{w.desc}</p>
                    <div className="flex items-center justify-between mb-6 pt-5 border-t border-sand">
                      <span className="font-body text-[12px] text-graphite-light tracking-[0.05em]">Стоимость от</span>
                      <span className="font-display text-[28px] font-normal text-graphite">{w.price.toLocaleString("ru-RU")} ₽</span>
                    </div>
                    <button
                      onClick={() => setBookingWorkshop(w)}
                      className="btn-main btn-solid w-full text-xs tracking-[0.18em]"
                    >
                      Записаться
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* ═══ CONTACTS ═══ */}
      <section id="contacts" className="bg-cream py-24 md:py-32 px-6 md:px-12">
        <div className="contacts-block max-w-[800px] mx-auto text-center">
          <SectionLabel className="mb-6">Связаться</SectionLabel>
          <h2 className="font-display font-light leading-tight text-graphite mb-6 tracking-tight sec-heading"
            style={{ fontSize: "clamp(44px, 5.5vw, 70px)" }}>
            <span className="block overflow-hidden"><span className="split-inner inline-block">Купить или спросить —</span></span>
            <span className="block overflow-hidden italic"><span className="split-inner inline-block">просто напишите</span></span>
          </h2>
          <p className="font-body text-[17px] font-normal leading-relaxed text-graphite-light max-w-[480px] mx-auto mb-16 gsap-fade">
            Отвечаю быстро. Расскажу об изделии, уточню наличие и помогу выбрать.
          </p>

          <div className="flex justify-center flex-wrap gap-3.5 mb-12">
            {[
              { href: WA, icon: <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/>, label: "WhatsApp: +7 953 407-50-07" },
              { href: "https://max.ru/u/f9LHodD0cOJEFi0Q", icon: <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>, label: "MAX" },
              { href: "https://t.me/nikolos_ceramica", icon: <><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></>, label: "Telegram: @nikolos_ceramica" },
              { href: "https://instagram.com/nikolos_ceramic", icon: <><rect x="2" y="2" width="20" height="20" rx="5" ry="5"/><path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z"/><line x1="17.5" y1="6.5" x2="17.51" y2="6.5"/></>, label: "Instagram: @nikolos_ceramic" },
            ].map(({ href, icon, label }) => (
              <a key={href} href={href} target="_blank" rel="noopener noreferrer" className="contact-pill gsap-fade">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">{icon}</svg>
                {label}
              </a>
            ))}
          </div>

          <MagneticBtn href={WA} target="_blank" className="btn-main btn-solid text-xs tracking-[0.2em]">
            Купить / написать
          </MagneticBtn>

          {/* ── Мастерская на Яндекс Картах ── */}
          <div className="mt-20 gsap-fade">
            <SectionLabel className="mb-5">Мастерская</SectionLabel>
            <p className="font-body text-[15px] text-graphite-light mb-6">г. Казань, ул. Ямашева, 36</p>
            <div className="rounded-2xl overflow-hidden shadow-[0_8px_30px_rgba(46,42,38,0.08)]" style={{ height: 380 }}>
              <iframe
                src="https://yandex.ru/map-widget/v1/?ll=49.101788%2C55.828809&z=16&pt=49.101788,55.828809,pm2rdm"
                width="100%"
                height="100%"
                frameBorder="0"
                loading="lazy"
                title="Nikolos Ceramic на карте — ул. Ямашева, 36, Казань"
                style={{ border: 0 }}
              />
            </div>
          </div>
        </div>
      </section>

      {/* ═══ FOOTER ═══ */}
      <footer className="px-6 md:px-14 py-12 flex justify-between items-center flex-wrap gap-6 max-md:flex-col max-md:text-center">
        <div className="footer-line absolute left-0 right-0 h-px origin-left" style={{ background: "linear-gradient(to right, var(--color-accent), var(--color-beige), transparent)", transform: "scaleX(0)" }} />
        <div className="flex flex-col gap-2 max-md:items-center">
          <img src="/logo.png" alt="Nikolos Pottery Ceramic" className="w-24 h-auto opacity-90" />
          <span className="font-body text-[11px] font-normal text-beige tracking-[0.22em] uppercase">
            Авторская керамика · Ручная работа
          </span>
        </div>
        <div className="flex flex-col items-end gap-1 max-md:items-center">
          <span className="font-body text-[12px] font-normal text-graphite-light tracking-[0.08em]">
            © 2025 Nikolos Ceramic
          </span>
          <span className="font-body text-[11px] font-normal text-beige tracking-[0.06em]">
            Все изделия сделаны вручную
          </span>
          <a
            href="/terms"
            className="font-body text-[11px] font-normal text-graphite-light tracking-[0.06em] underline underline-offset-2 hover:text-graphite transition-colors mt-1"
          >
            Пользовательское соглашение
          </a>
        </div>
      </footer>

      {/* ── Cart Modal ── */}
      {cartOpen && <CartModal onClose={() => setCartOpen(false)} />}
      {bookingWorkshop && <WorkshopBookingModal workshop={bookingWorkshop} onClose={() => setBookingWorkshop(null)} />}
      {bookingAll && workshops.length > 0 && (
        <WorkshopBookingModal workshop={workshops[0]} workshops={workshops} onClose={() => setBookingAll(false)} />
      )}

      {/* ═══ FLOATING MOBILE CTA ═══ */}
      {workshops.length > 0 && (
        <button
          onClick={() => setBookingAll(true)}
          className={`md:hidden fixed bottom-5 left-4 right-4 z-[45] font-body text-[12px] font-medium tracking-[0.16em] uppercase py-4 bg-graphite text-warm-white shadow-[0_8px_30px_rgba(46,42,38,0.35)] rounded-2xl transition-all duration-500 ${
            navSolid && !menuOpen && !cartOpen && !bookingWorkshop && !bookingAll ? "opacity-100 translate-y-0" : "opacity-0 translate-y-6 pointer-events-none"
          }`}
        >
          Записаться на мастер-класс
        </button>
      )}
      <QuickViewDrawer
        product={quickView}
        onClose={() => setQuickView(null)}
        onAddToCart={(item) => handleAddToCart(item)}
        addedId={addedId}
        selectedVariant={qvVariant}
        onVariantChange={setQvVariant}
        selectedOptionVariant={qvOptionVariant}
        onOptionVariantChange={setQvOptionVariant}
      />

      {/* ── Payment success/fail banner ── */}
      {paymentStatus && (
        <div className={`fixed bottom-6 left-1/2 -translate-x-1/2 z-[9995] flex items-center gap-4 px-7 py-4 shadow-xl rounded-2xl font-body text-[14px] font-normal tracking-wide ${
          paymentStatus === "success"
            ? "bg-graphite text-warm-white"
            : "bg-red-700 text-white"
        }`}>
          {paymentStatus === "success" ? (
            <><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20 6L9 17l-5-5"/></svg>
            Оплата прошла успешно — мы скоро свяжемся с вами!</>
          ) : (
            <><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
            Оплата не прошла. Попробуйте ещё раз или напишите нам.</>
          )}
          <button onClick={() => setPaymentStatus(null)} className="ml-2 opacity-60 hover:opacity-100 transition-opacity">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button>
        </div>
      )}

      {/* ── "Added to cart" floating toast ── */}
      {addedId !== null && (
        <div className="fixed bottom-6 right-6 z-[9994] bg-graphite text-warm-white px-6 py-3.5 font-body text-[13px] font-normal tracking-wide flex items-center gap-3 shadow-xl rounded-2xl pointer-events-none">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20 6L9 17l-5-5"/></svg>
          Добавлено в корзину
        </div>
      )}
    </div>
  );
}
