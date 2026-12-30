import { Hono } from "hono";
import { generateText } from "ai";
import dedent from "dedent";
import { loadProducts, saveProducts, nextId, effectiveImg, applyStockStatus, type Product } from "./products-store";
import { loadPromocodes, savePromocodes, type Promocode } from "./promocodes-store";
import { createSessionToken, verifySessionToken, setSessionCookie, clearSessionCookie, readSessionCookie } from "./admin-session";
import { presignUpload, presignGet, deleteObject, isS3Key } from "./lib/s3";
import { gateway } from "./lib/ai-gateway";
import { visionGateway } from "./lib/ai-gateway-vision";
import { prepareVisionImages } from "./lib/vision-image";
import { memMB, logDiag } from "./lib/diag";
import { loadShowcaseSettings, saveShowcaseSettings, selectFeatured, isPurchasable, unavailableReason } from "./showcase-store";
import { withResolvedImages as withPublicImages } from "./products";

const ADMIN_USERNAME = process.env.ADMIN_USERNAME ?? "";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "";

/**
 * Helpers below are used ONLY by /ai/generate-name and /ai/analyze-photos — the two endpoints
 * this fix targets. /ai/generate-description is intentionally left untouched (byte-for-byte),
 * per the explicit restriction not to change the existing AI Description feature.
 *
 * Short per-request id so an intermittent failure can be tied back to a specific server-side
 * log line later — returned in both success and error JSON bodies. Not a security token, just
 * a correlation id; collisions are harmless (worst case, two log lines share a label).
 */
function newAiRequestId(): string {
  return Math.random().toString(36).slice(2, 10);
}

/**
 * The model is asked for strict JSON, but real responses occasionally arrive wrapped in a
 * markdown fence with a different language tag, with stray leading/trailing prose, or with
 * both. The previous parsing only stripped an exact ```json / ``` fence and otherwise fed the
 * raw text straight to JSON.parse, so any of those variations threw a generic "bad shape" /
 * SyntaxError that looked identical to a real API failure in the logs and surfaced to the admin
 * as the same unhelpful "попробуйте ещё раз" — with no way to tell which case it actually was.
 * This also logs a truncated snippet of the raw text on failure, so a future occurrence is
 * diagnosable from the server logs instead of a bare "Unexpected token" with no context.
 */
function extractAiJson(raw: string, requestId: string, label: string): any {
  const stripped = raw.trim()
    .replace(/^```[a-zA-Z]*\s*/, "")
    .replace(/```\s*$/, "")
    .trim();
  try {
    return JSON.parse(stripped);
  } catch {
    const start = stripped.indexOf("{");
    const end = stripped.lastIndexOf("}");
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(stripped.slice(start, end + 1));
      } catch { /* fall through to the error below */ }
    }
    console.error(`[ai:${label}:${requestId}] could not find valid JSON in model response, raw text (first 500 chars): ${raw.slice(0, 500)}`);
    throw new Error("AI returned a non-JSON response");
  }
}

/**
 * Per-call timeout (ai SDK's own `timeout` option) so a hung gateway/provider call fails fast
 * with a clear, logged reason instead of hanging until an upstream proxy kills the connection —
 * which previously surfaced to the admin as a bare network error with nothing in the server
 * logs to explain why. One retry on top: both endpoints' actual failures seen in this
 * investigation (malformed/wrapped JSON, a transient gateway hiccup) are the kind that often
 * succeed on a second attempt, so a single admin click now tolerates one transient failure
 * instead of surfacing it immediately.
 */
const AI_CALL_TIMEOUT_MS = 45_000;

/**
 * The admin's `images` array mixes S3 keys (new uploads) with legacy local static paths like
 * "/item-love.jpg" (every pre-existing product). A local path needs an absolute URL for the
 * vision model to fetch it.
 *
 * SECURITY: this origin is also the allowlist boundary (see vision-image.ts) for which absolute
 * URLs the admin vision endpoints will ever hand to the AI model — so it must NEVER be derived
 * from attacker-controllable request headers. `Host` and `X-Forwarded-Host` are both trivially
 * spoofable by any client (nothing here sits behind a proxy that strips/overwrites them before
 * they'd reach this code), so trusting them would let an admin-session caller point image
 * resolution — and the "same-origin absolute URL" allowance — at an arbitrary attacker-chosen
 * domain. Fixed: in production the origin is always the one fixed, approved value below, no
 * matter what headers a request carries. `PUBLIC_SITE_ORIGIN` is an escape hatch for a future
 * domain change, not a header. Only outside production (local dev, where `NODE_ENV` is not
 * "production" and is set by the deploy config in render.yaml, not by any request) does this
 * fall back to the request's own same-process URL, which is safe because there is no untrusted
 * network hop between the test client and this process.
 */
const APPROVED_PUBLIC_ORIGIN = process.env.PUBLIC_SITE_ORIGIN || "https://nikolosceramic.com";

function publicOrigin(c: { req: { url: string } }): string {
  if (process.env.NODE_ENV === "production") return APPROVED_PUBLIC_ORIGIN;
  // Local dev only — same-process request, no proxy, no untrusted header involved.
  return new URL(c.req.url).origin;
}

async function withAiRetry<T>(requestId: string, label: string, attempts: number, fn: (attempt: number) => Promise<T>): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    const startedAt = Date.now();
    try {
      const result = await fn(attempt);
      console.log(`[ai:${label}:${requestId}] ok on attempt ${attempt}/${attempts} in ${Date.now() - startedAt}ms`);
      return result;
    } catch (e) {
      lastErr = e;
      console.error(`[ai:${label}:${requestId}] attempt ${attempt}/${attempts} failed after ${Date.now() - startedAt}ms:`, e);
      if (attempt < attempts) await new Promise(r => setTimeout(r, 400));
    }
  }
  throw lastErr;
}

/**
 * Resolves img/variants to fresh presigned GET urls for table display.
 * `images` (the raw gallery key list) is left untouched on purpose — the admin
 * UI needs the real S3 keys back on save, not a temporary signed url, so
 * gallery previews are resolved separately via /products/resolve-images.
 */
async function withResolvedImages(p: Product): Promise<Product> {
  const img = isS3Key(p.img) ? await presignGet(p.img) : p.img;
  const variants = p.variants
    ? await Promise.all(p.variants.map(async v => ({ ...v, img: isS3Key(v.img) ? await presignGet(v.img) : v.img })))
    : p.variants;
  return { ...p, img, variants };
}

const admin = new Hono()

  /* POST /api/admin/login — sets an HttpOnly session cookie, no token in the response body */
  .post("/login", async (c) => {
    if (!ADMIN_USERNAME || !ADMIN_PASSWORD) {
      console.error("ADMIN_USERNAME/ADMIN_PASSWORD не настроены");
      return c.json({ ok: false, error: "Админ-панель не настроена" }, 500);
    }
    const { username, password } = await c.req.json<{ username?: string; password: string }>();
    const okUsername = username === undefined || username === ADMIN_USERNAME;
    if (!okUsername || password !== ADMIN_PASSWORD) {
      return c.json({ ok: false, error: "Неверный логин или пароль" }, 401);
    }
    const token = await createSessionToken(ADMIN_USERNAME);
    setSessionCookie(c, token);
    return c.json({ ok: true }, 200);
  })

  /* POST /api/admin/logout */
  .post("/logout", async (c) => {
    clearSessionCookie(c);
    return c.json({ ok: true }, 200);
  })

  /* GET /api/admin/me — lets the frontend check session validity without a write */
  .get("/me", async (c) => {
    const token = readSessionCookie(c);
    const sub = token ? await verifySessionToken(token) : null;
    if (!sub) return c.json({ ok: false }, 401);
    return c.json({ ok: true, username: sub }, 200);
  })

  /* Session auth middleware for everything below — always 401 JSON, never a 500 */
  .use("/*", async (c, next) => {
    const token = readSessionCookie(c);
    const sub = token ? await verifySessionToken(token) : null;
    if (!sub) return c.json({ ok: false, error: "Unauthorized" }, 401);
    await next();
  })

  /* GET /api/admin/products — full list, resolved images, for the admin table */
  .get("/products", async (c) => {
    const products = await loadProducts();
    const resolved = await Promise.all(products.map(withResolvedImages));
    return c.json({ ok: true, products: resolved }, 200);
  })

  /* POST /api/admin/products/resolve-images — batch-resolve raw S3 keys to previewable signed urls, without touching stored data */
  .post("/products/resolve-images", async (c) => {
    const { keys } = await c.req.json<{ keys: string[] }>();
    const urls = await Promise.all((keys ?? []).map(k => (isS3Key(k) ? presignGet(k) : Promise.resolve(k))));
    return c.json({ ok: true, urls }, 200);
  })

  /* POST /api/admin/products/upload-url — presigned PUT url for one photo */
  .post("/products/upload-url", async (c) => {
    const { filename, contentType } = await c.req.json<{ filename: string; contentType: string }>();
    if (!filename || !contentType) return c.json({ ok: false, error: "filename и contentType обязательны" }, 400);
    const safeName = filename.replace(/[^a-zA-Z0-9.\-_]/g, "_");
    const key = `products/${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${safeName}`;
    const url = await presignUpload(key, contentType);
    return c.json({ ok: true, url, key }, 200);
  })

  /* POST /api/admin/ai/generate-description — manual-trigger only, never called automatically.
     Takes whatever the admin has already typed into the form (name/category/materials/etc,
     even for a product not yet saved) and returns a suggested short + full description.
     The frontend shows this as a preview the admin must explicitly apply — it never
     overwrites existing text on its own. */
  .post("/ai/generate-description", async (c) => {
    const body = await c.req.json<{
      name?: string; tag?: string; materials?: string; dimensions?: string;
      volume?: string; careInstructions?: string;
    }>();
    if (!body.name?.trim()) return c.json({ ok: false, error: "Введите название товара перед генерацией" }, 400);
    if (!process.env.AI_GATEWAY_BASE_URL || !process.env.AI_GATEWAY_API_KEY) {
      return c.json({ ok: false, error: "AI не настроен" }, 500);
    }
    const prompt = dedent`
      Ты — копирайтер магазина авторской керамики "Nikolos Ceramic". Пиши по-русски, коротко,
      тепло и без штампов, в духе примеров ниже. Не выдумывай факты, которых нет во входных данных.

      Примеры стиля коротких описаний (1 предложение, для карточки товара):
      - "Тёмная глина, матовая поверхность, живая серебристая глазурь по краю."
      - "Фарфор, глубокая форма с волнистым краем. Синяя полоса по ободу — строго и изящно."
      - "Авторская роспись — пудель синим контуром. Характер в каждой линии."

      Данные о товаре:
      Название: ${body.name}
      Категория: ${body.tag ?? "—"}
      Материалы: ${body.materials || "—"}
      Размеры: ${body.dimensions || "—"}
      Объём: ${body.volume || "—"}
      Уход: ${body.careInstructions || "—"}

      Верни СТРОГО валидный JSON без markdown-обёртки, вида:
      {"desc": "короткое описание (1 предложение, до 120 символов)", "fullDesc": "полное описание (2-4 предложения для страницы товара)"}
    `;
    try {
      const { text } = await generateText({ model: gateway("openai/gpt-5.4-mini"), prompt });
      const cleaned = text.trim().replace(/^```json\s*/i, "").replace(/^```\s*/i, "").replace(/```\s*$/i, "");
      const parsed = JSON.parse(cleaned);
      if (typeof parsed.desc !== "string" || typeof parsed.fullDesc !== "string") throw new Error("bad shape");
      return c.json({ ok: true, desc: parsed.desc.trim(), fullDesc: parsed.fullDesc.trim() }, 200);
    } catch (e) {
      console.error("AI generate-description failed:", e);
      return c.json({ ok: false, error: "Не удалось сгенерировать описание, попробуйте ещё раз" }, 500);
    }
  })

  /* POST /api/admin/ai/generate-name — manual-trigger only. Suggests 3 product names from
     whatever's already in the form (name is NOT required — this is also how an admin names
     a brand-new product). Never overwrites the name field itself; the admin UI shows these
     as a draft list and only an explicit "Применить" click copies one into the form. */
  .post("/ai/generate-name", async (c) => {
    const requestId = newAiRequestId();
    const body = await c.req.json<{
      tag?: string; materials?: string; dimensions?: string; desc?: string; fullDesc?: string;
      inscription?: string; color?: string; images?: string[];
    }>();
    if (!process.env.AI_GATEWAY_BASE_URL || !process.env.AI_GATEWAY_API_KEY) {
      return c.json({ ok: false, error: "AI не настроен", requestId }, 500);
    }
    const keys = (body.images ?? []).slice(0, 4);
    // Never let image resolution crash the request with an uncaught exception (that's what
    // produced a raw text/plain 500 in production, which Safari's res.json() then reported as
    // "The string did not match the expected pattern") — degrade to no images instead.
    // DIAGNOSTIC ONLY: bracket the image-conversion phase separately from the AI Gateway call
    // (withAiRetry below already times/logs that part) — for the Render-502 investigation.
    const prepStart = Date.now();
    const memBeforePrep = memMB();
    const visionImages = await prepareVisionImages(keys, publicOrigin(c), requestId).catch(e => {
      console.error(`[ai:generate-name:${requestId}] prepareVisionImages threw:`, e);
      return [];
    });
    logDiag("vision-prep", {
      requestId, endpoint: "generate-name",
      requestedPhotos: keys.length, resolvedPhotos: visionImages.length,
      durationMs: Date.now() - prepStart,
      memBeforeMB: memBeforePrep, memAfterMB: memMB(),
    });
    // `keys` non-empty means the admin actually attached photos — if NONE of them resolved to a
    // usable vision image (bad/stale keys, a photo whose HEIC couldn't be converted, a storage
    // lookup failure, etc. — see lib/image-derivatives.ts getDisplayUrlForVision), that's a real
    // failure, not the normal "no photos yet" case. Fail loudly instead of silently asking the
    // model to hallucinate names with zero visual grounding. (An empty `keys` to begin with —
    // admin hasn't attached any photo — is unaffected and still generates from text fields alone.)
    if (keys.length > 0 && visionImages.length === 0) {
      console.error(`[ai:generate-name:${requestId}] all ${keys.length} photo key(s) failed to resolve for vision — failing loudly`);
      return c.json({ ok: false, error: "Не удалось загрузить фотографии — подождите, пока они полностью загрузятся, и попробуйте снова", requestId }, 422);
    }
    if (keys.length > 0 && visionImages.length < keys.length) {
      console.warn(`[ai:generate-name:${requestId}] ${keys.length - visionImages.length}/${keys.length} photo(s) could not be resolved for vision, continuing with the rest`);
    }
    const instructions = dedent`
      Ты — автор названий товаров для магазина авторской керамики "Nikolos Ceramic" (кружки, тарелки,
      стаканы, пиалы, декор — ручная работа). Придумай 3 варианта названия для товара по фото и данным ниже.

      Стиль — короткий, естественный, с характером авторского бренда. НЕ используй маркетплейс-штампы
      и избыточный маркетинговый язык (плохой пример: "Premium Luxury Handmade Ceramic Plate Best Gift").

      Хорошие примеры стиля:
      - Тарелка «Живи для себя»
      - Тарелка с надписью
      - Волнистая тарелка Nikolos
      - Кружка «Лицо»
      - Пиала гранёная

      Данные о товаре:
      Категория: ${body.tag ?? "—"}
      Материалы: ${body.materials || "—"}
      Размеры: ${body.dimensions || "—"}
      Текущее описание: ${body.desc || body.fullDesc || "—"}
      Обнаруженная надпись на изделии: ${body.inscription || "—"}
      Обнаруженный цвет: ${body.color || "—"}
      ${visionImages.length > 0 ? "Ниже приложены фотографии товара — используй их, чтобы точнее описать форму/надпись/цвет." : "Фотографии не приложены — ориентируйся только на данные выше."}

      Верни СТРОГО валидный JSON без markdown-обёртки, вида:
      {"names": ["вариант 1", "вариант 2", "вариант 3"]}
    `;
    try {
      const names = await withAiRetry(requestId, "generate-name", 2, async () => {
        const content: ({ type: "text"; text: string } | { type: "image"; image: URL | Buffer; mediaType?: string })[] = [
          { type: "text", text: instructions },
        ];
        for (const img of visionImages) content.push({ type: "image", image: img.image, mediaType: img.mediaType });
        const { text } = await generateText({
          model: visionGateway("openai/gpt-5.4-mini"),
          messages: [{ role: "user", content }],
          timeout: AI_CALL_TIMEOUT_MS,
        });
        const parsed = extractAiJson(text, requestId, "generate-name");
        if (!Array.isArray(parsed.names) || parsed.names.some((n: unknown) => typeof n !== "string")) {
          console.error(`[ai:generate-name:${requestId}] unexpected response shape: ${JSON.stringify(parsed).slice(0, 500)}`);
          throw new Error("bad shape");
        }
        return (parsed.names as string[]).map(n => n.trim()).filter(Boolean).slice(0, 3);
      });
      if (names.length === 0) throw new Error("model returned zero usable names");
      return c.json({ ok: true, names, requestId }, 200);
    } catch (e) {
      console.error(`[ai:generate-name:${requestId}] giving up after retries:`, e);
      return c.json({ ok: false, error: "Не удалось придумать название, попробуйте ещё раз", requestId }, 500);
    }
  })

  /* POST /api/admin/ai/analyze-photos — manual-trigger only, runs ONLY on explicit click
     (never on upload/open/save). Reuses the same text-capable AI Gateway model used by
     generate-description/generate-name — gpt-5.4-mini accepts image inputs through the same
     gateway, so no separate provider/configuration was needed for vision here. Returns a
     structured suggestion only; nothing is ever written to the product automatically — the
     admin UI shows this as a draft the admin must explicitly Apply, Edit manually, or Ignore. */
  .post("/ai/analyze-photos", async (c) => {
    const requestId = newAiRequestId();
    const body = await c.req.json<{ images?: string[]; tag?: string; materials?: string; dimensions?: string }>();
    const keys = (body.images ?? []).filter(Boolean);
    if (keys.length < 2) return c.json({ ok: false, error: "Нужно минимум 2 фотографии для анализа", requestId }, 400);
    if (!process.env.AI_GATEWAY_BASE_URL || !process.env.AI_GATEWAY_API_KEY) {
      return c.json({ ok: false, error: "AI не настроен", requestId }, 500);
    }
    // Cap at 6 photos to keep the call fast/cheap — admin picks which matter most via upload order.
    const sentKeys = keys.slice(0, 6);
    // DIAGNOSTIC ONLY: see the matching comment in /ai/generate-name above.
    const prepStart = Date.now();
    const memBeforePrep = memMB();
    const visionImages = await prepareVisionImages(sentKeys, publicOrigin(c), requestId).catch(e => {
      console.error(`[ai:analyze-photos:${requestId}] prepareVisionImages threw:`, e);
      return [];
    });
    logDiag("vision-prep", {
      requestId, endpoint: "analyze-photos",
      requestedPhotos: sentKeys.length, resolvedPhotos: visionImages.length,
      durationMs: Date.now() - prepStart,
      memBeforeMB: memBeforePrep, memAfterMB: memMB(),
    });
    // This endpoint always requires >=2 keys to even be called (checked above), so zero resolved
    // vision images here always means a real failure (bad/stale keys, a photo whose HEIC couldn't
    // be converted, a storage lookup failure — see lib/image-derivatives.ts getDisplayUrlForVision)
    // — never a legitimate "no photos" case. Fail loudly instead of analyzing nothing.
    if (visionImages.length === 0) {
      console.error(`[ai:analyze-photos:${requestId}] all ${sentKeys.length} photo key(s) failed to resolve for vision — failing loudly`);
      return c.json({ ok: false, error: "Не удалось загрузить фотографии для анализа — подождите, пока они полностью загрузятся, и попробуйте снова", requestId }, 422);
    }
    if (visionImages.length < sentKeys.length) {
      console.warn(`[ai:analyze-photos:${requestId}] ${sentKeys.length - visionImages.length}/${sentKeys.length} photo(s) could not be resolved for vision, continuing with the rest`);
    }
    const instructions = dedent`
      Ты анализируешь фотографии товаров авторской керамики "Nikolos Ceramic", загруженные админом
      при создании ОДНОЙ карточки товара. Фотографии пронумерованы от 0 до ${visionImages.length - 1}
      в том порядке, в котором они приложены ниже.

      Определи ОДНО из:
      - "same_product_variants" — это один и тот же товар (та же форма/размер/серия), но на фото видны
        разные варианты: разные надписи, и/или разные цвета глазури.
      - "separate_products" — это явно разные товары (разная форма, конструкция, тип изделия, размер),
        их не нужно объединять в один товар.
      - "uncertain" — недостаточно уверен, чтобы определить однозначно.

      Будь консервативен: объединяй фото в варианты ТОЛЬКО если это один и тот же гончарный силуэт,
      одни те же пропорции/размер, тот же тип изделия и стиль поверхности — а отличия только в
      надписи и/или цвете глазури/декора. Если форма, тип изделия или размерная категория отличаются
      существенно — склоняйся к "separate_products". Если не уверен — "uncertain", не выдумывай.

      Категория товара (из формы админа): ${body.tag ?? "—"}
      Материалы: ${body.materials || "—"}
      Размеры: ${body.dimensions || "—"}

      Если relationship = "same_product_variants":
      - variantType: "inscription" | "color" | "color_inscription" — какой тип варианта лучше описывает различия.
      - Попытайся прочитать видимый на изделии текст (надпись) на каждом фото, если он есть.
      - Для цвета используй человеческое название цвета (например "молочная", "чёрная", "розовая"),
        НЕ технические RGB-описания.
      - variants: список вариантов, у каждого — label (короткая подпись для покупателя), inscription
        (если применимо, иначе null), color (если применимо, иначе null), photoIndexes (массив индексов
        фото 0..${visionImages.length - 1}, относящихся к этому варианту; одно фото может относиться только
        к одному варианту).
      - suggestedProductName: короткое, естественное название товара в стиле бренда (не маркетплейс-штампы).
      - alternativeNames: 1-2 альтернативных варианта названия.

      Если relationship = "separate_products" или "uncertain" — variants может быть пустым списком,
      а в note объясни словами на русском, почему (например: "Разные формы и размер — это разные товары"
      или "Не уверен, что это один товар. Возможно: один товар с разными вариантами, или два разных товара").

      confidence — число от 0 до 1, насколько ты уверен в своём выводе. Будь честен и консервативен.

      Верни СТРОГО валидный JSON без markdown-обёртки, точно такой формы:
      {
        "productRelationship": "same_product_variants" | "separate_products" | "uncertain",
        "variantType": "inscription" | "color" | "color_inscription" | null,
        "confidence": 0.0,
        "suggestedProductName": "string или null",
        "alternativeNames": ["string", ...],
        "variants": [ { "label": "string", "inscription": "string или null", "color": "string или null", "photoIndexes": [0,1] } ],
        "note": "string или null"
      }
    `;
    try {
      const result = await withAiRetry(requestId, "analyze-photos", 2, async () => {
        const content: ({ type: "text"; text: string } | { type: "image"; image: URL | Buffer; mediaType?: string })[] = [
          { type: "text", text: instructions },
        ];
        visionImages.forEach((img, i) => {
          content.push({ type: "text", text: `Фото №${i}:` });
          content.push({ type: "image", image: img.image, mediaType: img.mediaType });
        });
        const { text } = await generateText({
          model: visionGateway("openai/gpt-5.4-mini"),
          messages: [{ role: "user", content }],
          timeout: AI_CALL_TIMEOUT_MS,
        });
        const parsed = extractAiJson(text, requestId, "analyze-photos");
        if (typeof parsed.productRelationship !== "string" || !Array.isArray(parsed.variants)) {
          console.error(`[ai:analyze-photos:${requestId}] unexpected response shape: ${JSON.stringify(parsed).slice(0, 500)}`);
          throw new Error("bad shape");
        }
        // Map AI photoIndexes (into the capped/sent subset) back to real S3 keys the admin UI already has.
        const variants = (parsed.variants as any[]).map((v) => ({
          label: typeof v.label === "string" ? v.label : "Вариант",
          inscription: typeof v.inscription === "string" ? v.inscription : undefined,
          color: typeof v.color === "string" ? v.color : undefined,
          photoKeys: Array.isArray(v.photoIndexes)
            ? v.photoIndexes.map((i: number) => sentKeys[i]).filter(Boolean)
            : [],
        }));
        return {
          productRelationship: parsed.productRelationship,
          variantType: parsed.variantType ?? null,
          confidence: typeof parsed.confidence === "number" ? parsed.confidence : null,
          suggestedProductName: typeof parsed.suggestedProductName === "string" ? parsed.suggestedProductName : null,
          alternativeNames: Array.isArray(parsed.alternativeNames) ? parsed.alternativeNames.filter((n: unknown) => typeof n === "string") : [],
          variants,
          note: typeof parsed.note === "string" ? parsed.note : null,
        };
      });
      return c.json({ ok: true, result, requestId }, 200);
    } catch (e) {
      console.error(`[ai:analyze-photos:${requestId}] giving up after retries:`, e);
      return c.json({ ok: false, error: "Не удалось проанализировать фотографии, попробуйте ещё раз", requestId }, 500);
    }
  })

  /* POST /api/admin/products — create (starts as DRAFT unless status given) */
  .post("/products", async (c) => {
    const body = await c.req.json<Partial<Product>>();
    if (!body.name?.trim()) return c.json({ ok: false, error: "Название обязательно" }, 400);
    const products = await loadProducts();
    const now = new Date().toISOString();
    let product: Product = {
      ...body,
      id: nextId(products),
      name: body.name,
      desc: body.desc ?? body.shortDesc ?? "",
      price: body.price ?? "",
      priceNum: body.priceNum ?? 0,
      tag: body.tag ?? "Прочее",
      weight: body.weight ?? 0,
      boxL: body.boxL ?? 0,
      boxW: body.boxW ?? 0,
      boxH: body.boxH ?? 0,
      status: body.status ?? "DRAFT",
      createdAt: now,
      updatedAt: now,
      img: body.img ?? "",
    };
    product.img = effectiveImg(product);
    product = applyStockStatus(product);
    products.push(product);
    await saveProducts(products);
    return c.json({ ok: true, product: await withResolvedImages(product) }, 200);
  })

  /* PUT /api/admin/products/:id — update any field */
  .put("/products/:id", async (c) => {
    const id = Number(c.req.param("id"));
    const body = await c.req.json<Partial<Product>>();
    const products = await loadProducts();
    const idx = products.findIndex(p => p.id === id);
    if (idx === -1) return c.json({ ok: false, error: "Не найден" }, 404);
    let merged: Product = { ...products[idx], ...body, id, updatedAt: new Date().toISOString() };
    merged.img = effectiveImg(merged);
    merged = applyStockStatus(merged);
    products[idx] = merged;
    await saveProducts(products);
    return c.json({ ok: true, product: await withResolvedImages(merged) }, 200);
  })

  /* POST /api/admin/products/:id/archive */
  .post("/products/:id/archive", async (c) => {
    const id = Number(c.req.param("id"));
    const products = await loadProducts();
    const idx = products.findIndex(p => p.id === id);
    if (idx === -1) return c.json({ ok: false, error: "Не найден" }, 404);
    products[idx] = { ...products[idx], status: "ARCHIVED", updatedAt: new Date().toISOString() };
    await saveProducts(products);
    return c.json({ ok: true, product: products[idx] }, 200);
  })

  /* POST /api/admin/products/:id/restore — back to ACTIVE, or OUT_OF_STOCK if no stock left */
  .post("/products/:id/restore", async (c) => {
    const id = Number(c.req.param("id"));
    const products = await loadProducts();
    const idx = products.findIndex(p => p.id === id);
    if (idx === -1) return c.json({ ok: false, error: "Не найден" }, 404);
    const restored: Product = { ...products[idx], status: "ACTIVE", updatedAt: new Date().toISOString() };
    products[idx] = applyStockStatus(restored);
    await saveProducts(products);
    return c.json({ ok: true, product: products[idx] }, 200);
  })

  /* POST /api/admin/products/:id/duplicate — copies catalog fields, not stock/inventory; new product starts DRAFT */
  .post("/products/:id/duplicate", async (c) => {
    const id = Number(c.req.param("id"));
    const products = await loadProducts();
    const source = products.find(p => p.id === id);
    if (!source) return c.json({ ok: false, error: "Не найден" }, 404);
    const now = new Date().toISOString();
    const copy: Product = {
      ...source,
      id: nextId(products),
      name: `${source.name} (копия)`,
      status: "DRAFT",
      stock: undefined,
      hidden: undefined,
      createdAt: now,
      updatedAt: now,
    };
    products.push(copy);
    await saveProducts(products);
    return c.json({ ok: true, product: await withResolvedImages(copy) }, 200);
  })

  /* DELETE /api/admin/products/:id — hard delete, separate from archive */
  .delete("/products/:id", async (c) => {
    const id = Number(c.req.param("id"));
    const products = await loadProducts();
    const idx = products.findIndex(p => p.id === id);
    if (idx === -1) return c.json({ ok: false, error: "Не найден" }, 404);
    const [removed] = products.splice(idx, 1);
    await saveProducts(products);
    // Best-effort cleanup of this product's own uploaded photos; never blocks the delete.
    if (removed?.images) {
      for (const key of removed.images) {
        if (isS3Key(key)) deleteObject(key).catch(() => {});
      }
    }
    return c.json({ ok: true }, 200);
  })

  /* POST /api/admin/products/reorder — save display order */
  .post("/products/reorder", async (c) => {
    const { ids } = await c.req.json<{ ids: number[] }>();
    const products = await loadProducts();
    const sorted = ids.map(id => products.find(p => p.id === id)).filter(Boolean) as Product[];
    // append any products not in ids list
    const rest = products.filter(p => !ids.includes(p.id));
    await saveProducts([...sorted, ...rest]);
    return c.json({ ok: true }, 200);
  })

  /* GET /api/admin/showcase — homepage "Витрина": settings, live featured product, and the pickable (available) products */
  .get("/showcase", async (c) => {
    const [catalog, settings] = await Promise.all([loadProducts(), loadShowcaseSettings()]);
    const sel = selectFeatured(catalog, settings);
    const cardOf = async (p: Product) => {
      const r = await withPublicImages(p);
      return { id: p.id, name: p.name, price: p.price, tag: p.tag, stock: p.stock, status: p.status, img: r.imgThumb ?? r.img };
    };
    const candidates = await Promise.all(catalog.filter(isPurchasable).map(cardOf));
    const current = sel.product ? await cardOf(sel.product) : null;
    const picked = settings.productId !== null ? catalog.find(p => p.id === settings.productId) : undefined;
    const pickedCard = picked ? await cardOf(picked) : null;
    return c.json({
      ok: true,
      settings,
      source: sel.source,
      current,
      picked: pickedCard,
      pickedProblem: settings.productId !== null ? unavailableReason(picked) : null,
      candidates,
      availableCount: candidates.length,
    }, 200);
  })

  /* PUT /api/admin/showcase — saves only the mode + chosen product id (its own table; never touches the catalog) */
  .put("/showcase", async (c) => {
    const body = await c.req.json<{ mode?: string; productId?: number | null }>();
    const mode = body.mode === "manual" ? "manual" : "auto";
    let productId: number | null = null;
    if (mode === "manual") {
      if (typeof body.productId !== "number") return c.json({ ok: false, error: "Выберите товар для витрины" }, 400);
      const catalog = await loadProducts();
      const target = catalog.find(p => p.id === body.productId);
      const why = unavailableReason(target);
      if (why) return c.json({ ok: false, error: `Этот товар нельзя поставить на витрину: ${why}` }, 400);
      productId = body.productId;
    }
    const saved = await saveShowcaseSettings({ mode, productId });
    return c.json({ ok: true, settings: saved }, 200);
  })

  /* GET /api/admin/promocodes */
  .get("/promocodes", (c) => {
    return c.json({ ok: true, promocodes: loadPromocodes() }, 200);
  })

  /* POST /api/admin/promocodes — create */
  .post("/promocodes", async (c) => {
    const body = await c.req.json<Omit<Promocode, "usageCount">>();
    const code = body.code.trim().toUpperCase();
    const list = loadPromocodes();
    if (list.some(p => p.code === code)) {
      return c.json({ ok: false, error: "Промокод с таким названием уже существует" }, 400);
    }
    const promo: Promocode = { ...body, code, usageCount: 0 };
    list.push(promo);
    savePromocodes(list);
    return c.json({ ok: true, promocode: promo }, 200);
  })

  /* PUT /api/admin/promocodes/:code — update */
  .put("/promocodes/:code", async (c) => {
    const code = c.req.param("code").toUpperCase();
    const body = await c.req.json<Partial<Promocode>>();
    const list = loadPromocodes();
    const idx = list.findIndex(p => p.code === code);
    if (idx === -1) return c.json({ ok: false, error: "Не найден" }, 404);
    list[idx] = { ...list[idx], ...body, code };
    savePromocodes(list);
    return c.json({ ok: true, promocode: list[idx] }, 200);
  })

  /* DELETE /api/admin/promocodes/:code */
  .delete("/promocodes/:code", (c) => {
    const code = c.req.param("code").toUpperCase();
    const list = loadPromocodes();
    const idx = list.findIndex(p => p.code === code);
    if (idx === -1) return c.json({ ok: false, error: "Не найден" }, 404);
    list.splice(idx, 1);
    savePromocodes(list);
    return c.json({ ok: true }, 200);
  })

  /**
   * SAFETY NET — not a fix for a specific reproduced bug (extensive live production testing
   * this session, across small/large JPEG and HEIC uploads via both the API directly and a real
   * browser run through the exact admin UI flow, could not reproduce a generate-name/analyze-
   * photos failure). This closes a real structural gap found while investigating a report of
   * "Не удалось придумать название" with NO request ID shown, even though every explicit error
   * response in /ai/generate-name and /ai/analyze-photos already carries one.
   *
   * Without this, ANY exception that escapes those two handlers' own try/catch — e.g. a
   * momentary provider network blip that outlives both withAiRetry attempts in a way that
   * throws from somewhere `withAiRetry` itself doesn't wrap, a body-parsing error, or any other
   * not-yet-seen failure mode — falls through to Hono's own default error response, which is
   * PLAIN TEXT, not JSON. The frontend's `safeJson()` then can't parse it, gets `null`, and shows
   * its generic hardcoded fallback with no requestId — exactly the reported symptom. This
   * `onError` guarantees every single response out of /api/admin/*, including one from a cause
   * nobody has identified yet, is valid JSON carrying a requestId the admin can report back,
   * instead of ever silently degrading to an untraceable blank error again.
   */
  .onError((err, c) => {
    const requestId = newAiRequestId();
    console.error(`[admin:unhandled:${requestId}] ${c.req.method} ${c.req.path} threw:`, err);
    return c.json({ ok: false, error: "Непредвиденная ошибка сервера, попробуйте ещё раз", requestId }, 500);
  });

export default admin;
