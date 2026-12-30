import { sql } from "drizzle-orm";
import { db } from "./database";
import { effectiveImg, type Product } from "./products-store";

/**
 * Homepage "Витрина" (showcase) settings + featured-product selection.
 *
 * Settings live in their OWN tiny key/value table (`site_settings`), created lazily with
 * CREATE TABLE IF NOT EXISTS. This never touches the `products` table and never calls
 * saveProducts() (which rewrites the whole catalog) — saving showcase settings cannot
 * affect a single product row.
 *
 * Which product is shown is NEVER stored as a snapshot: only the admin's choice (mode + an
 * optional product id) is stored. Name, price, photo, description and availability are always
 * read from the live catalog at request time, so a stale copy can't exist.
 */

export type ShowcaseMode = "auto" | "manual";
export interface ShowcaseSettings {
  mode: ShowcaseMode;
  /** Manually chosen product (used only in "manual" mode). */
  productId: number | null;
}

export const DEFAULT_SHOWCASE: ShowcaseSettings = { mode: "auto", productId: null };

const KEY = "homepage_showcase";
let tableReady = false;

async function ensureTable(): Promise<void> {
  if (tableReady) return;
  await db.run(sql`CREATE TABLE IF NOT EXISTS site_settings (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL)`);
  tableReady = true;
}

function sanitize(raw: unknown): ShowcaseSettings {
  const r = (raw ?? {}) as Partial<ShowcaseSettings>;
  const mode: ShowcaseMode = r.mode === "manual" ? "manual" : "auto";
  const id = typeof r.productId === "number" && Number.isInteger(r.productId) ? r.productId : null;
  return { mode, productId: id };
}

export async function loadShowcaseSettings(): Promise<ShowcaseSettings> {
  try {
    await ensureTable();
    const res = await db.all<{ value: string }>(sql`SELECT value FROM site_settings WHERE key = ${KEY} LIMIT 1`);
    if (!res.length) return { ...DEFAULT_SHOWCASE };
    return sanitize(JSON.parse(res[0].value));
  } catch (e) {
    // A settings problem must never break the storefront — fall back to automatic selection.
    console.error("[showcase] failed to load settings, using auto:", e);
    return { ...DEFAULT_SHOWCASE };
  }
}

export async function saveShowcaseSettings(input: unknown): Promise<ShowcaseSettings> {
  const s = sanitize(input);
  await ensureTable();
  const value = JSON.stringify(s);
  await db.run(sql`INSERT INTO site_settings (key, value) VALUES (${KEY}, ${value}) ON CONFLICT(key) DO UPDATE SET value = excluded.value`);
  return s;
}

/** Why a product cannot be shown as a purchasable recommendation (null = it can). */
export function unavailableReason(p: Product | undefined): string | null {
  if (!p) return "товар не найден";
  if (p.status === "ARCHIVED") return "товар в архиве";
  if (p.status === "DRAFT") return "товар — черновик";
  if (p.status === "OUT_OF_STOCK") return "товар закончился";
  if (p.stock !== undefined && p.stock !== null && p.stock <= 0) return "товар закончился";
  if (p.tag === "Тест") return "тестовый товар";
  if (!(p.priceNum > 0)) return "не указана цена";
  if (!p.name?.trim()) return "нет названия";
  if (!effectiveImg(p)) return "нет фото";
  return null;
}

export const isPurchasable = (p: Product | undefined): p is Product => unavailableReason(p) === null;

export type FeaturedSource = "manual" | "auto" | "auto-fallback" | "none";
export interface FeaturedResult {
  product: Product | null;
  source: FeaturedSource;
  /** Set when the manual pick was unavailable and had to be replaced. */
  manualProblem?: string;
}

/**
 * `catalog` is the live catalog in admin order. Auto mode = first purchasable product in that
 * order (so the admin's drag-reorder also controls the auto choice).
 */
export function selectFeatured(catalog: Product[], settings: ShowcaseSettings): FeaturedResult {
  const firstAvailable = catalog.find(isPurchasable) ?? null;
  if (settings.mode === "manual" && settings.productId !== null) {
    const picked = catalog.find(p => p.id === settings.productId);
    const why = unavailableReason(picked);
    if (!why && picked) return { product: picked, source: "manual" };
    return { product: firstAvailable, source: firstAvailable ? "auto-fallback" : "none", manualProblem: why ?? undefined };
  }
  return { product: firstAvailable, source: firstAvailable ? "auto" : "none" };
}
