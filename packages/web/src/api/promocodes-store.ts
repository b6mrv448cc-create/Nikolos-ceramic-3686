import { readFileSync, writeFileSync, existsSync, mkdirSync } from "fs";
import { join } from "path";

export interface Promocode {
  code: string;          // хранится в верхнем регистре
  type: "percent" | "fixed"; // процент или фиксированная сумма в рублях
  value: number;          // 10 (=10%) или 500 (=500₽)
  active: boolean;
  usageLimit?: number;    // максимум применений, undefined = без ограничений
  usageCount: number;     // сколько раз уже использован
  expiresAt?: string;     // ISO дата, undefined = бессрочно
}

const DATA_DIR = join(process.cwd(), "data");
const DATA_FILE = join(DATA_DIR, "promocodes.json");

const INITIAL_PROMOCODES: Promocode[] = [
  { code: "NIKOLOS10", type: "percent", value: 10, active: true, usageCount: 0 },
];

function ensureDir() {
  if (!existsSync(DATA_DIR)) mkdirSync(DATA_DIR, { recursive: true });
}

export function loadPromocodes(): Promocode[] {
  ensureDir();
  if (!existsSync(DATA_FILE)) {
    writeFileSync(DATA_FILE, JSON.stringify(INITIAL_PROMOCODES, null, 2), "utf-8");
    return INITIAL_PROMOCODES;
  }
  try {
    return JSON.parse(readFileSync(DATA_FILE, "utf-8")) as Promocode[];
  } catch {
    return INITIAL_PROMOCODES;
  }
}

export function savePromocodes(promocodes: Promocode[]) {
  ensureDir();
  writeFileSync(DATA_FILE, JSON.stringify(promocodes, null, 2), "utf-8");
}

export function findPromocode(code: string): Promocode | undefined {
  const list = loadPromocodes();
  return list.find(p => p.code === code.trim().toUpperCase());
}

export function validatePromocode(code: string): { ok: true; promo: Promocode } | { ok: false; error: string } {
  const promo = findPromocode(code);
  if (!promo) return { ok: false, error: "Промокод не найден" };
  if (!promo.active) return { ok: false, error: "Промокод больше не действует" };
  if (promo.usageLimit !== undefined && promo.usageCount >= promo.usageLimit) {
    return { ok: false, error: "Промокод исчерпан" };
  }
  if (promo.expiresAt && new Date(promo.expiresAt).getTime() < Date.now()) {
    return { ok: false, error: "Срок действия промокода истёк" };
  }
  return { ok: true, promo };
}

export function calculateDiscount(promo: Promocode, amount: number): number {
  if (promo.type === "percent") {
    return Math.round(amount * (promo.value / 100));
  }
  return Math.min(promo.value, amount);
}

export function incrementUsage(code: string) {
  const list = loadPromocodes();
  const idx = list.findIndex(p => p.code === code.trim().toUpperCase());
  if (idx !== -1) {
    list[idx].usageCount += 1;
    savePromocodes(list);
  }
}
