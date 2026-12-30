import { readFileSync, existsSync } from "fs";
import { join } from "path";
import { db } from "./database";
import { products as productsTable } from "./database/schema";
import { asc } from "drizzle-orm";

export interface ProductVariant {
  label: string;
  img: string;
}

export type ProductStatus = "ACTIVE" | "OUT_OF_STOCK" | "DRAFT" | "ARCHIVED";

/** How an AI/manually-defined option variant set divides a product. Absent/undefined = legacy single product (no change in behavior). */
export type OptionVariantType = "inscription" | "color" | "color_inscription";

/**
 * One AI-assisted or manually-added "option" of a product — e.g. one inscription
 * or one color. Entirely separate from the legacy `ProductVariant` (`variants`
 * field above), which is only an alternate-photo-view pair and is untouched by
 * this feature. `optionVariants` is additive and optional: undefined/[] means
 * the product behaves exactly as a normal, non-variant product always has.
 */
export interface ProductOptionVariant {
  /** Stable client-generated id, used for photo assignment and React keys — never the DB id. */
  id: string;
  /** Customer-facing label, e.g. "Живи для себя" or "Молочная · Живи для себя". */
  label: string;
  inscription?: string;
  color?: string;
  /** S3 keys, a subset of the parent product's `images[]`, assigned to this option. */
  photoKeys?: string[];
  /** Optional, informational only — not wired into cart/checkout stock logic. */
  stock?: number;
}

export interface Product {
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
  variants?: ProductVariant[];
  hidden?: boolean;

  /* ── Admin panel additions (additive, all optional for back-compat) ── */
  status?: ProductStatus;
  /** S3 object keys, ordered — the admin-managed photo gallery for this listing. */
  images?: string[];
  /** Index into images[] used as the effective cover shown on the storefront. */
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

  /**
   * ── AI product-naming / variant-detection (additive, Stage 3) ──
   * Both optional and independent from everything above. Undefined/[] on
   * existing or new non-variant products = zero behavior change anywhere
   * (storefront, cart, checkout, stock). Never written by AI directly —
   * only via an explicit admin "Apply" in the admin UI.
   */
  variantType?: OptionVariantType;
  optionVariants?: ProductOptionVariant[];
}

const DATA_DIR = join(process.cwd(), "data");
const DATA_FILE = join(DATA_DIR, "products.json");

const INITIAL_PRODUCTS: Product[] = [
  { id: 0,  name: "🧪 Тест-оплата (1 ₽)",              desc: "Тестовый товар для проверки оплаты. Можно удалить после проверки.",                              price: "1 ₽",         priceNum: 1,    img: "/item-pause.jpg",         tag: "Тест",       weight: 450, boxL: 20, boxW: 15, boxH: 15 },
  { id: 1,  name: "Стакан «PAUSE»",                     desc: "Тёмная глина, матовая поверхность, живая серебристая глазурь по краю.",                          price: "от 1 710 ₽",  priceNum: 1710, img: "/item-pause.jpg",         tag: "Стакан",     weight: 450, boxL: 20, boxW: 15, boxH: 15, variants: [{ label: "Вид 1", img: "/item-pause.jpg" }, { label: "Вид 2", img: "/item-pause-2.jpg" }] },
  { id: 2,  name: "Стакан «LOVE»",                      desc: "Та же форма, другое слово. Графитовая глина и тёплая глазурь.",                                   price: "от 1 710 ₽",  priceNum: 1710, img: "/item-love.jpg",          tag: "Стакан",     weight: 450, boxL: 20, boxW: 15, boxH: 15 },
  { id: 3,  name: "Стакан «МЕЧТАЙ»",                    desc: "Авторская надпись вдавлена в глину вручную. Каждая буква — след пальца мастера.",                 price: "от 1 710 ₽",  priceNum: 1710, img: "/item-mechta.jpg",        tag: "Стакан",     weight: 450, boxL: 20, boxW: 15, boxH: 15 },
  { id: 25, name: "Стакан «Шахматы»",                   desc: "Молочный фарфор, синий шахматный орнамент. Та же клетка — в формате стакана.",                    price: "1 710 ₽",     priceNum: 1710, img: "/item-stakan-chess.jpg",  tag: "Стакан",     weight: 450, boxL: 20, boxW: 15, boxH: 15, stock: 1 },
  { id: 20, name: "Кружка «Лицо»",                      desc: "Тёмная глина, матовая глазурь. Рельефное лицо вылеплено вручную.",                                 price: "2 250 ₽",     priceNum: 2250, img: "/item-face-mug-new.jpg",     tag: "Кружка",     weight: 450, boxL: 15, boxW: 11, boxH: 11 },
  { id: 19, name: "Кружка «Шахматы»",                   desc: "Молочный фарфор, синий шахматный орнамент. Та же идея — в формате кружки.",                        price: "2 250 ₽",     priceNum: 2250, img: "/item-checker-mug.jpg",    tag: "Кружка",     weight: 450, boxL: 15, boxW: 11, boxH: 11, stock: 3 },
  { id: 26, name: "Кружка «Дерево»",                    desc: "Тёмная глина с текстурой дерева, круглая ручка. Тёплая и приятная в руках.",                      price: "2 070 ₽",     priceNum: 2070, img: "/item-mug-wood.jpg",       tag: "Кружка",     weight: 450, boxL: 15, boxW: 11, boxH: 11, stock: 1 },
  { id: 27, name: "Кружка «Волны»",                     desc: "Светлая глина, синий волнистый орнамент. Лёгкая и изящная форма.",                                 price: "2 610 ₽",     priceNum: 2610, img: "/item-mug-waves.jpg",      tag: "Кружка",     weight: 450, boxL: 15, boxW: 11, boxH: 11, stock: 1 },
  { id: 28, name: "Кружка «Пудель»",                    desc: "Авторская роспись — пудель синим контуром. Характер в каждой линии.",                             price: "2 610 ₽",     priceNum: 2610, img: "/item-mug-poodle.jpg",     tag: "Кружка",     weight: 450, boxL: 15, boxW: 11, boxH: 11, stock: 1 },
  { id: 34, name: "Кружка чёрная с белой глазурью",     desc: "Чёрная глина, светлая живая глазурь по краю. Круглая ручка, приятно держать.",                    price: "2 070 ₽",     priceNum: 2070, img: "/item-mug-black-white.jpg", tag: "Кружка",     weight: 450, boxL: 15, boxW: 11, boxH: 11, stock: 1, variants: [{ label: "Вид 1", img: "/item-mug-black-white.jpg" }, { label: "Вид 2", img: "/item-mug-black-white-2.jpg" }] },
  { id: 29, name: "Пиала тёмная авторская",             desc: "Тёмная глина, молочная глазурь снизу. Небольшая, удобно лежит в ладони.",                         price: "810 ₽",       priceNum: 810,  img: "/item-piala-dark-1.jpg",  tag: "Пиала",      weight: 300, boxL: 15, boxW: 15, boxH: 8, stock: 1, variants: [{ label: "Вид 1", img: "/item-piala-dark-1.jpg" }, { label: "Вид 2", img: "/item-piala-dark-2.jpg" }, { label: "Вид 3", img: "/item-piala-dark-3.jpg" }] },
  { id: 30, name: "Пиала гранёная",                     desc: "Тёмная глина, серебристая живая глазурь сверху. Грани подчёркивают форму.",                       price: "1 350 ₽",     priceNum: 1350, img: "/item-piala-faceted.jpg", tag: "Пиала",      weight: 350, boxL: 15, boxW: 15, boxH: 8, stock: 1 },
  { id: 35, name: "Пиала с подтёками",                  desc: "Тёмная глина, молочная глазурь с живыми подтёками. Каждая — уникальна.",                          price: "1 530 ₽",     priceNum: 1530, img: "/item-piala-drip.jpg",    tag: "Пиала",      weight: 300, boxL: 15, boxW: 15, boxH: 8, stock: 1 },
  { id: 14, name: "Тарелка «Любовь спасёт мир»",        desc: "Тёмная глазурь и надпись по краю вдавлена вручную. Авторское высказывание в глине.",               price: "2 250 ₽",     priceNum: 2250, img: "/item-plate-love.jpg",    tag: "Тарелка",    weight: 650, boxL: 20, boxW: 20, boxH: 10, stock: 1 },
  { id: 15, name: "Тарелка с синей сеткой",             desc: "Геометричный орнамент синей сеткой по белому фону. Чёткий ритм и живая линия.",                    price: "2 250 ₽",     priceNum: 2250, img: "/item-plate-grid-new.jpg",    tag: "Тарелка",    weight: 650, boxL: 20, boxW: 20, boxH: 10, stock: 1 },
  { id: 21, name: "Тарелка с синей каёмкой",            desc: "Фарфор, глубокая форма с волнистым краем. Синяя полоса по ободу — строго и изящно.",               price: "2 610 ₽",     priceNum: 2610, img: "/item-plate-edge-new.jpg",   tag: "Тарелка",    weight: 550, boxL: 20, boxW: 20, boxH: 4, stock: 1 },
  { id: 23, name: "Тарелка с рюшевым краем",            desc: "Фарфор, фестончатый волнистый бортик. Синяя каёмка подчёркивает сложную форму края.",              price: "3 150 ₽",     priceNum: 3150, img: "/item-plate-ruffle-new.jpg", tag: "Тарелка",    weight: 550, boxL: 20, boxW: 20, boxH: 4, stock: 1 },

  { id: 16, name: "Подсвечник-волна",                   desc: "Синяя волнистая форма с держателем для свечи. Дерзко и лаконично.",                                price: "1 350 ₽",     priceNum: 1350, img: "/item-candle-wave-1.jpg",  tag: "Декор",      weight: 350, boxL: 20, boxW: 15, boxH: 15, stock: 1 },
  { id: 17, name: "Подставка для благовоний",           desc: "Волнообразная подставка ручной работы. Подходит для палочек и конусов.",                           price: "1 080 ₽",     priceNum: 1080, img: "/item-incense-wave.jpg",   tag: "Декор",      weight: 350, boxL: 20, boxW: 15, boxH: 15, stock: 3 },
  { id: 18, name: "Брошь с розой",                      desc: "Лепная брошь с рельефной розой. Доступна в двух цветах: белая и бронзовая.",                       price: "1 215 ₽",     priceNum: 1215, img: "/item-brooch-white.jpg",   tag: "Украшения",  weight: 50,  boxL: 15, boxW: 10, boxH: 5, variants: [{ label: "Белая", img: "/item-brooch-white.jpg" }, { label: "Бронзовая", img: "/item-brooch-bronze.jpg" }] },
  { id: 39, name: "Тарелка «Клетка» волнистая",         desc: "Фарфор ручной лепки, синяя клетка по всей поверхности, фигурный волнистый край.",                  price: "2 430 ₽",     priceNum: 2430, img: "/item-plate-grid3-1.jpg",  tag: "Тарелка",    weight: 550, boxL: 20, boxW: 20, boxH: 4, stock: 1, variants: [{ label: "Вид 1", img: "/item-plate-grid3-1.jpg" }, { label: "Вид 2", img: "/item-plate-grid3-2.jpg" }] },
  { id: 40, name: "Боул коричнево-белый",               desc: "Глубокий боул, тёмная терракотовая глазурь с молочным краем. Ручная работа, живые переходы цвета.", price: "1 980 ₽",     priceNum: 1980, img: "/item-bowl-brown-1.jpg",   tag: "Боул",       weight: 500, boxL: 20, boxW: 20, boxH: 12, stock: 1, variants: [{ label: "Вид 1", img: "/item-bowl-brown-1.jpg" }, { label: "Вид 2", img: "/item-bowl-brown-2.jpg" }] },
  { id: 41, name: "Тарелка волнистая тёмная",           desc: "Глубокая тарелка ручной лепки, живая глазурь с переходами охры и графита, фигурный волнистый край.", price: "1 620 ₽",     priceNum: 1620, img: "/item-plate-wavy-1.jpg",   tag: "Тарелка",    weight: 600, boxL: 22, boxW: 22, boxH: 6, stock: 1, variants: [{ label: "Вид 1", img: "/item-plate-wavy-1.jpg" }, { label: "Вид 2", img: "/item-plate-wavy-2.jpg" }] },
  { id: 45, name: "Кружка «Пиздец»",                    desc: "Тёмная глина, матовая глазурь. Дерзкая штампованная надпись по кругу — с юмором и без цензуры.",  price: "2 500 ₽",     priceNum: 2500, img: "/item-mug-pizdec.jpg",     tag: "Кружка",     weight: 450, boxL: 15, boxW: 11, boxH: 11, stock: 2 },
  { id: 46, name: "Бокал со звёздами",                  desc: "Бокал на ножке, бежевая глазурь, авторская роспись синими улыбающимися звёздами вручную.",         price: "1 900 ₽",     priceNum: 1900, img: "/item-goblet-stars.jpg",   tag: "Стакан",     weight: 350, boxL: 18, boxW: 12, boxH: 14, stock: 1 },
  { id: 47, name: "Бокал «Make Art»",                   desc: "Бокал на ножке, бежевая глазурь, авторская надпись «to do: look at art, be art, make art» вручную.", price: "1 900 ₽",     priceNum: 1900, img: "/item-goblet-makeart.jpg", tag: "Стакан",     weight: 350, boxL: 18, boxW: 12, boxH: 14, stock: 1 },
  { id: 48, name: "Кружка «Настроение»",                 desc: "Молочный фарфор, авторская роспись синей глазурью вручную. Честная надпись на тему настроения — с юмором и без цензуры.", price: "1 900 ₽", priceNum: 1900, img: "/item-mug-nastroenie.jpg", tag: "Кружка", weight: 450, boxL: 15, boxW: 11, boxH: 11, stock: 1 },
  { id: 49, name: "Кружка «Everything Will Bee OK»",     desc: "Молочный фарфор, авторская роспись синей глазурью вручную. Надпись «everything will bee ok» с рисунком пчелы — добрая кружка для поддержки.", price: "2 300 ₽", priceNum: 2300, img: "/item-mug-bee-ok.jpg", tag: "Кружка", weight: 450, boxL: 15, boxW: 11, boxH: 11, stock: 1 },
  { id: 50, name: "Кружка «Вино и сыр»",                 desc: "Молочный фарфор, авторская роспись синей глазурью вручную. Бокал вина, сыр, багет и круассан — всё для уютного вечера.", price: "2 300 ₽", priceNum: 2300, img: "/item-mug-wine-cheese.jpg", tag: "Кружка", weight: 450, boxL: 15, boxW: 11, boxH: 11, stock: 1 },
  { id: 51, name: "Пиала «Карамельная»",                 desc: "Тёплая карамельная глазурь с живыми переходами цвета. Ручная работа, каждая пиала — со своим характером.", price: "450 ₽", priceNum: 450, img: "/item-piala-caramel.jpg", tag: "Пиала", weight: 300, boxL: 15, boxW: 15, boxH: 8, stock: 1 },
  { id: 52, name: "Пиала «Космос»",                      desc: "Глубокая сине-чёрная глазурь с эффектом ночного неба. Ручная работа, каждая пиала — со своим характером.", price: "450 ₽", priceNum: 450, img: "/item-piala-cosmos-1.jpg", tag: "Пиала", weight: 300, boxL: 15, boxW: 15, boxH: 8, stock: 1, variants: [{ label: "Вид 1", img: "/item-piala-cosmos-1.jpg" }, { label: "Вид 2", img: "/item-piala-cosmos-2.jpg" }] },
  { id: 53, name: "Кружка в полоску",                    desc: "Молочный фарфор, авторская роспись синими полосами вручную. Простая и стильная — на каждый день.", price: "2 300 ₽", priceNum: 2300, img: "/item-mug-stripes.jpg", tag: "Кружка", weight: 450, boxL: 15, boxW: 11, boxH: 11, stock: 1 },
  { id: 54, name: "Кружка «Доброе утро»",                desc: "Молочный фарфор, авторская роспись синей глазурью вручную. Рисунки завтрака — круассан, багет, конверт с посланием и чашка кофе.", price: "2 300 ₽", priceNum: 2300, img: "/item-mug-doodles.jpg", tag: "Кружка", weight: 450, boxL: 15, boxW: 11, boxH: 11, stock: 1 },
  { id: 55, name: "Кружка «Don't Worry»",                desc: "Молочный фарфор, авторская роспись синей глазурью вручную. Надпись «don't worry we will dance together again» — тёплое напоминание о хороших временах.", price: "2 300 ₽", priceNum: 2300, img: "/item-mug-dance-1.jpg", tag: "Кружка", weight: 450, boxL: 15, boxW: 11, boxH: 11, stock: 1, variants: [{ label: "Вид 1", img: "/item-mug-dance-1.jpg" }, { label: "Вид 2", img: "/item-mug-dance-2.jpg" }] },
  { id: 56, name: "Кружка в клетку",                     desc: "Молочный фарфор, авторская роспись синей клеткой вручную. Тонкий графичный узор по всей поверхности.", price: "2 300 ₽", priceNum: 2300, img: "/item-mug-grid.jpg", tag: "Кружка", weight: 450, boxL: 15, boxW: 11, boxH: 11, stock: 1 },
  { id: 57, name: "Стакан «I'm Choosing To Be Happy»",   desc: "Тёмная глина, молочная глазурь. Авторская надпись «i'm choosing to be happy today» с улыбкой вручную.", price: "1 900 ₽", priceNum: 1900, img: "/item-cup-happy.jpg", tag: "Стакан", weight: 350, boxL: 18, boxW: 12, boxH: 14, stock: 1 },
  { id: 58, name: "Брошь-сердце с тюльпанами",           desc: "Лепная брошь-сердце, авторская роспись — жёлтые тюльпаны на белом фоне с синим контуром.", price: "1 400 ₽", priceNum: 1400, img: "/item-brooch-heart-lemons.jpg", tag: "Украшения", weight: 30, boxL: 10, boxW: 10, boxH: 5, stock: 1 },
  { id: 59, name: "Брошь-сердце в бирюзовую клетку",     desc: "Лепная брошь-сердце, глазурь в бирюзовую клетку. Ручная работа, каждая — со своим характером.", price: "1 400 ₽", priceNum: 1400, img: "/item-brooch-heart-checker-blue.jpg", tag: "Украшения", weight: 30, boxL: 10, boxW: 10, boxH: 5, stock: 1 },
  { id: 60, name: "Брошь «So Cute»",                     desc: "Лепная брошь в форме листа бумаги в линейку, авторская надпись «so cute» вручную.", price: "1 400 ₽", priceNum: 1400, img: "/item-brooch-so-cute.jpg", tag: "Украшения", weight: 30, boxL: 10, boxW: 10, boxH: 5, stock: 1 },
  { id: 61, name: "Брошь с уточкой",                     desc: "Лепная брошь, авторская роспись — жёлтая уточка на белом фоне. Милая деталь для образа.", price: "1 400 ₽", priceNum: 1400, img: "/item-brooch-duck.jpg", tag: "Украшения", weight: 30, boxL: 10, boxW: 10, boxH: 5, stock: 1 },
  { id: 62, name: "Брошь-сердце в красную полоску",      desc: "Лепная брошь-сердце, авторская роспись красными полосами вручную.", price: "1 400 ₽", priceNum: 1400, img: "/item-brooch-heart-stripes-red.jpg", tag: "Украшения", weight: 30, boxL: 10, boxW: 10, boxH: 5, stock: 1 },
  { id: 63, name: "Брошь-сердце в зелёную клетку",       desc: "Лепная брошь-сердце, глазурь в зелёную клетку. Ручная работа, каждая — со своим характером.", price: "1 400 ₽", priceNum: 1400, img: "/item-brooch-heart-checker-green.jpg", tag: "Украшения", weight: 30, boxL: 10, boxW: 10, boxH: 5, stock: 1 },
  { id: 64, name: "Брошь-сердце «Be Happy»",             desc: "Лепная брошь-сердце, авторская надпись «be happy» синей глазурью вручную.", price: "1 400 ₽", priceNum: 1400, img: "/item-brooch-be-happy.jpg", tag: "Украшения", weight: 30, boxL: 10, boxW: 10, boxH: 5, stock: 1 },
  { id: 65, name: "Брошь «I Love You» (записка)",        desc: "Лепная брошь в форме листа бумаги в линейку, авторская надпись «i love you» вручную.", price: "1 400 ₽", priceNum: 1400, img: "/item-brooch-i-love-you-note.jpg", tag: "Украшения", weight: 30, boxL: 10, boxW: 10, boxH: 5, stock: 1 },
  { id: 66, name: "Брошь-сердце в синюю полоску",        desc: "Лепная брошь-сердце, авторская роспись синими полосами вручную.", price: "1 400 ₽", priceNum: 1400, img: "/item-brooch-heart-stripes-blue.jpg", tag: "Украшения", weight: 30, boxL: 10, boxW: 10, boxH: 5, stock: 1 },
  { id: 67, name: "Брошь-сердце в розовую клетку",       desc: "Лепная брошь-сердце, глазурь в розовую клетку. Ручная работа, каждая — со своим характером.", price: "1 400 ₽", priceNum: 1400, img: "/item-brooch-heart-checker-pink.jpg", tag: "Украшения", weight: 30, boxL: 10, boxW: 10, boxH: 5, stock: 1 },
  { id: 68, name: "Брошь-сердце «I Love You»",           desc: "Лепная брошь-сердце, авторская надпись «i love you» с маленьким красным сердцем вручную.", price: "1 400 ₽", priceNum: 1400, img: "/item-brooch-i-love-you-heart.jpg", tag: "Украшения", weight: 30, boxL: 10, boxW: 10, boxH: 5, stock: 1 },
  { id: 69, name: "Брошь-сердце в оранжевую полоску",    desc: "Лепная брошь-сердце, авторская роспись оранжевыми полосами вручную.", price: "1 400 ₽", priceNum: 1400, img: "/item-brooch-heart-stripes-orange.jpg", tag: "Украшения", weight: 30, boxL: 10, boxW: 10, boxH: 5, stock: 1 },
  { id: 70, name: "Брошь-сердце «Bitch»",                desc: "Лепная брошь-сердце, дерзкая авторская надпись синей глазурью вручную — с юмором и без цензуры.", price: "1 400 ₽", priceNum: 1400, img: "/item-brooch-bitch.jpg", tag: "Украшения", weight: 30, boxL: 10, boxW: 10, boxH: 5, stock: 1 },
  { id: 71, name: "Кружка «Ocean Waves»",                desc: "Светлая глина, авторская надпись вручную: «I just wanna sit in front of the ocean & listen to the waves».", price: "2 300 ₽", priceNum: 2300, img: "/item-mug-ocean.jpg", tag: "Кружка", weight: 400, boxL: 15, boxW: 11, boxH: 11, stock: 1 },
  { id: 72, name: "Тарелка волнистая оранжевая",         desc: "Волнистый край, живая оранжево-красная глазурь с эффектом мрамора.", price: "2 300 ₽", priceNum: 2300, img: "/item-plate-wavy-orange.jpg", tag: "Тарелка", weight: 500, boxL: 26, boxW: 26, boxH: 6, stock: 1 },
  { id: 73, name: "Чайник рыжий с крапинками",           desc: "Компактный керамический чайник, рыжая глазурь и крапчатая необожжённая база, круглая ручка и носик.", price: "2 900 ₽", priceNum: 2900, img: "/item-teapot-speckled.jpg", tag: "Прочее", weight: 450, boxL: 18, boxW: 14, boxH: 12, stock: 1 },
];

/**
 * One-time, non-destructive migration for products written before the
 * status/gallery admin fields existed. Never deletes or overwrites data —
 * only fills in fields that are missing.
 */
function normalizeProduct(p: Product): Product {
  let status = p.status;
  if (!status) {
    if (p.hidden) status = "DRAFT";
    else if (p.stock === 0) status = "OUT_OF_STOCK";
    else status = "ACTIVE";
  }
  const now = new Date().toISOString();
  return {
    ...p,
    status,
    createdAt: p.createdAt ?? now,
    updatedAt: p.updatedAt ?? now,
  };
}

/** Effective cover image: gallery cover if a gallery exists, else the legacy single img field. */
export function effectiveImg(p: Pick<Product, "img" | "images" | "coverIndex">): string {
  if (p.images && p.images.length > 0) {
    const idx = Math.min(Math.max(p.coverIndex ?? 0, 0), p.images.length - 1);
    return p.images[idx];
  }
  return p.img;
}

/** Qty 0 auto-moves an ACTIVE product to OUT_OF_STOCK; qty positive again returns it to ACTIVE. Never touches DRAFT/ARCHIVED. */
export function applyStockStatus(p: Product): Product {
  if (p.status === "DRAFT" || p.status === "ARCHIVED") return p;
  if (p.stock !== undefined && p.stock !== null) {
    if (p.stock <= 0) return { ...p, status: "OUT_OF_STOCK" };
    if (p.status === "OUT_OF_STOCK" && p.stock > 0) return { ...p, status: "ACTIVE" };
  }
  return p;
}

/**
 * ── Durable store (Turso/libSQL via Drizzle) ──
 * Replaces the old local `data/products.json` file, which was written with plain
 * `fs.writeFileSync` to the container's own filesystem — not durable across restarts/
 * redeploys and not shared between instances, which is why admin edits could appear to
 * save and then "come back old" later. The full `Product` object is still kept as one
 * JSON blob per row (`productsTable.data`) so the already-battle-tested Product shape
 * (optional fields, nested images/variants/optionVariants arrays) is never redesigned or
 * mapped field-by-field into relational columns. `sortOrder` is the only thing promoted to
 * a real column, because it is what `ORDER BY` needs to reproduce the admin's manual
 * drag-reorder.
 */

let migrationChecked = false;

/**
 * Runs at most once per process. If the `products` table is already populated, does
 * nothing (this is what makes every subsequent server start a no-op here — a restart or
 * redeploy never re-imports or resets anything). Only on a genuinely empty table does it
 * import the legacy `data/products.json` file if one exists (one-time, read-only on the
 * file — the file is never deleted or written back to), or seed `INITIAL_PRODUCTS` on a
 * truly fresh install with no file at all.
 */
async function ensureMigrated(): Promise<void> {
  if (migrationChecked) return;
  const existing = await db.select({ id: productsTable.id }).from(productsTable).limit(1);
  if (existing.length === 0) {
    let seed: Product[];
    if (existsSync(DATA_FILE)) {
      const raw = JSON.parse(readFileSync(DATA_FILE, "utf-8")) as Product[];
      seed = raw.map(normalizeProduct);
    } else {
      seed = INITIAL_PRODUCTS.map(normalizeProduct);
    }
    if (seed.length > 0) {
      await db.insert(productsTable).values(
        seed.map((p, i) => ({ id: p.id, sortOrder: i, data: p })),
      );
    }
  }
  migrationChecked = true;
}

export async function loadProducts(): Promise<Product[]> {
  await ensureMigrated();
  const rows = await db.select().from(productsTable).orderBy(asc(productsTable.sortOrder));
  return rows.map(r => normalizeProduct(r.data as Product));
}

/**
 * Replaces the full catalog atomically: delete + re-insert every row inside one
 * transaction, so a reader never observes a half-written table (and a crash mid-write
 * leaves the previous, still-complete table in place rather than a partial one).
 * `sortOrder` is taken from the array's position, matching the old file's "array order
 * is display order" behavior exactly.
 */
export async function saveProducts(products: Product[]): Promise<void> {
  await ensureMigrated();
  await db.transaction(async (tx) => {
    await tx.delete(productsTable);
    if (products.length > 0) {
      await tx.insert(productsTable).values(
        products.map((p, i) => ({ id: p.id, sortOrder: i, data: p })),
      );
    }
  });
}

export function nextId(products: Product[]): number {
  return products.length === 0 ? 1 : Math.max(...products.map(p => p.id)) + 1;
}
