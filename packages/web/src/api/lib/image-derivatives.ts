import sharp from "sharp";
import convert from "heic-convert";
import { getObjectBuffer, objectExists, putObject, presignGet, isS3Key } from "./s3";
import { memMB, logDiag } from "./diag";

/**
 * Storefront image pipeline (additive, read-mostly):
 *
 * ROOT CAUSE of the broken-image bug — iPhones upload photos as HEIC. The admin
 * uploader stores whatever the browser hands it with zero conversion, so a HEIC
 * file lands in the bucket under its original key and gets served byte-for-byte
 * to the storefront's <img src>. Browsers (Chrome, Firefox, most of Android —
 * everything except recent Safari) cannot decode HEIC in an <img> tag at all,
 * so the photo renders as a broken-image icon. Confirmed on a real production
 * product: GET on the stored key returns 200 image/heic, which no mainstream
 * browser can paint.
 *
 * FIX — every public (storefront) image now goes through a cached derivative
 * instead of the raw original:
 *   - "display" (long edge ~1800px, JPEG q82): the quick-view / main photo.
 *   - "thumb"   (long edge ~500px,  JPEG q78): catalog cards + thumbnail strips.
 * Both are always plain JPEG, so format (HEIC or otherwise) stops mattering —
 * this fixes the broken-image bug and the "oversized original" perf problem
 * in the same pass. The ORIGINAL object is never modified or deleted; admin
 * editing/management still reads the untouched original (see admin.ts's own
 * resolver, which this file does not touch).
 *
 * Derivatives are generated once and cached permanently under a deterministic
 * `products/derived/<kind>/<original-key>.jpg` key — first request for a given
 * photo pays the one-time decode+resize cost, every later request (and every
 * other size) is a plain presigned GET, same as before.
 *
 * THIRD kind, added for the AirDrop-large-photo investigation: "vision" (long edge
 * ~1400px, JPEG q78) — a lighter derivative used ONLY by getDisplayUrlForVision for the
 * admin AI endpoints. Separate from "display" so storefront/admin-preview quality and
 * color accuracy are completely unaffected (unchanged spec, unchanged cache key, unchanged
 * output) — this only shrinks what the AI model receives, not what a shopper or the admin
 * preview ever sees. See the HEIC-decode concurrency gate below for the other half of the
 * fix (reproduced: a single real ~3024x4032 iPhone HEIC decode alone peaks around 350MB
 * RSS; two of them decoding concurrently — exactly what Promise.all over several admin-
 * attached photos does — already exceeds Render free plan's 512MB).
 */

type DerivativeKind = "display" | "thumb" | "vision";

const SPECS: Record<DerivativeKind, { maxEdge: number; quality: number }> = {
  display: { maxEdge: 1800, quality: 82 },
  thumb: { maxEdge: 500, quality: 78 },
  vision: { maxEdge: 1400, quality: 78 },
};

function isHeicBytes(bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false;
  const sig = String.fromCharCode(bytes[4], bytes[5], bytes[6], bytes[7]);
  if (sig !== "ftyp") return false;
  const brand = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
  return ["heic", "heix", "heim", "heis", "hevc", "hevx", "mif1", "msf1", "heid"].includes(brand);
}

function derivedKey(originalKey: string, kind: DerivativeKind): string {
  return `products/derived/${kind}/${originalKey.replace(/^products\//, "")}.jpg`;
}

/**
 * HEIC decode (heic-convert) is the expensive step — it fully decodes to an uncompressed
 * bitmap before anything else touches it, and this is measured to cost ~300-350MB RSS for a
 * single real iPhone photo, regardless of the derivative's eventual target size. Promise.all
 * over several admin-attached photos (lib/vision-image.ts) would otherwise run that decode for
 * every photo at once; a simple process-wide queue below caps real concurrent HEIC decodes at
 * 1, which keeps peak RSS bounded to roughly one decode's cost instead of multiplying with
 * photo count. This only serializes WHEN decodes run, never WHAT they produce — output bytes
 * are identical either way, so this changes no behavior visible to the admin or the storefront,
 * only protects memory under concurrent load.
 */
const MAX_CONCURRENT_HEIC_DECODES = 1;
let activeHeicDecodes = 0;
const heicDecodeQueue: Array<() => void> = [];

async function withHeicDecodeSlot<T>(fn: () => Promise<T>): Promise<T> {
  if (activeHeicDecodes >= MAX_CONCURRENT_HEIC_DECODES) {
    await new Promise<void>(resolve => heicDecodeQueue.push(resolve));
  }
  activeHeicDecodes++;
  try {
    return await fn();
  } finally {
    activeHeicDecodes--;
    const next = heicDecodeQueue.shift();
    if (next) next();
  }
}

/** Decodes whatever format the original is into a plain JPEG buffer sharp can resize from. */
async function decodeToJpeg(buf: Buffer): Promise<Buffer> {
  if (isHeicBytes(buf)) {
    // Sharp's bundled libheif build lacks the HEVC codec plugin, so HEIC must be
    // decoded by heic-convert first; everything else sharp reads natively.
    // Gated through withHeicDecodeSlot — see its comment above.
    return withHeicDecodeSlot(async () => Buffer.from(await convert({ buffer: buf, format: "JPEG", quality: 1 })));
  }
  return buf;
}

const inFlight = new Map<string, Promise<string>>();

function sleep(ms: number) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Generates (or reuses) one derivative, returns its storage key. DOES throw on failure (a
 * permanently-undecodable original, e.g. a HEIC/HEIF file libheif can't parse, or a storage
 * read/write error) — callers decide how to degrade. `derivativeUrl` below falls back to the
 * original for the storefront/admin-preview use case; `getDisplayUrlForVision` further down does
 * not, because handing an unconverted non-JPEG original to the AI vision model is worse than
 * skipping that photo (see ai/generate-name, ai/analyze-photos root-cause notes in admin.ts).
 *
 * One retry with a short backoff is included for the decode+resize+upload step itself — this
 * only helps a one-off transient failure (a network blip reading the original from storage, a
 * momentary storage write error); it does nothing for a deterministic failure like a HEIC file
 * libheif genuinely cannot decode, which fails the same way on both attempts.
 */
async function ensureDerivative(originalKey: string, kind: DerivativeKind, requestId?: string): Promise<string> {
  const key = derivedKey(originalKey, kind);
  const cacheKey = `${key}`;
  const existing = inFlight.get(cacheKey);
  if (existing) return existing;

  const task = (async () => {
    if (await objectExists(key)) return key;
    const spec = SPECS[kind];
    let lastErr: unknown;
    for (let attempt = 1; attempt <= 2; attempt++) {
      // DIAGNOSTIC ONLY (not part of the real pipeline's control flow): timing + memory
      // bracket around the actual decode/resize/upload work, for the 502 investigation.
      const diagStart = Date.now();
      const memBefore = memMB();
      try {
        const original = await getObjectBuffer(originalKey);
        const jpeg = await decodeToJpeg(original);
        const probe = sharp(jpeg);
        const meta = await probe.metadata().catch(() => undefined); // best-effort only, never fails the real conversion
        const resized = await probe
          .rotate() // apply EXIF orientation so the derivative is upright regardless of source rotation
          .resize({ width: spec.maxEdge, height: spec.maxEdge, fit: "inside", withoutEnlargement: true })
          .jpeg({ quality: spec.quality })
          .toBuffer();
        await putObject(key, resized, "image/jpeg");
        if (requestId) {
          logDiag("img-derivative", {
            requestId, originalKey, kind, attempt,
            format: meta?.format ?? "unknown",
            widthPx: meta?.width ?? null, heightPx: meta?.height ?? null,
            originalBytes: original.length, resizedBytes: resized.length,
            durationMs: Date.now() - diagStart,
            memBeforeMB: memBefore, memAfterMB: memMB(),
          });
        }
        return key;
      } catch (e) {
        lastErr = e;
        if (requestId) {
          logDiag("img-derivative-error", {
            requestId, originalKey, kind, attempt,
            durationMs: Date.now() - diagStart,
            memBeforeMB: memBefore, memAfterMB: memMB(),
            error: e instanceof Error ? e.message : String(e),
          });
        }
        if (attempt === 1) await sleep(300);
      }
    }
    throw lastErr;
  })();
  inFlight.set(cacheKey, task);
  try {
    return await task;
  } finally {
    inFlight.delete(cacheKey);
  }
}

/** Public URL for one key at one size. Legacy /public paths pass through unchanged — nothing to optimize, no behavior change. */
async function derivativeUrl(key: string | undefined | null, kind: DerivativeKind): Promise<string> {
  if (!key) return "";
  if (!isS3Key(key)) return key;
  try {
    const dKey = await ensureDerivative(key, kind);
    return await presignGet(dKey);
  } catch (e) {
    console.error(`derivativeUrl(${kind}) failed for ${key}, falling back to original:`, e);
    return presignGet(key);
  }
}

export async function getDisplayUrl(key: string | undefined | null): Promise<string> {
  return derivativeUrl(key, "display");
}

/**
 * Vision-only variant of getDisplayUrl, used exclusively by lib/vision-image.ts for the AI
 * generate-name / analyze-photos endpoints.
 *
 * ROOT CAUSE of their intermittent "Не удалось придумать название" / "...проанализировать
 * фотографии" failures: `getDisplayUrl` above is intentionally lenient — if the JPEG derivative
 * can't be generated (most commonly a HEIC/HEIF photo libheif's bundled decoder chokes on, which
 * does happen for a real subset of real-world iPhone photos — burst/live-photo variants, certain
 * encoder versions — not hypothetical), it falls back to presigning the ORIGINAL object so the
 * storefront/admin preview still has *something* to point an <img> at. But the AI vision model is
 * handed that same URL as an `image/jpeg` part (nothing else ever set the part's real media type
 * — confirmed by reading prepareVisionImage/ai-gateway-vision.ts), so whenever that fallback
 * fires, the model receives raw HEIC bytes mislabeled as JPEG. The provider then fails to decode
 * the "image" and the whole generateText call throws — surfacing as the generic "попробуйте ещё
 * раз" error, even though the photo really was fully uploaded. Reproduced directly: a HEIC file
 * ensureDerivative can't convert resolves via getDisplayUrl to a URL that serves
 * Content-Type: image/heic, non-JPEG bytes — exactly what used to get sent to the model.
 *
 * Fix: for vision only, never settle for the original. Either the derivative really is a verified
 * JPEG, or this returns null and the caller skips that photo entirely (vision-image.ts) — the
 * admin-facing endpoints already treat "zero usable photos out of N" as a clear, actionable error
 * instead of silently feeding the model something it can't read.
 */
export async function getDisplayUrlForVision(key: string | undefined | null, requestId?: string): Promise<{ url: string; mediaType: "image/jpeg" } | null> {
  if (!key || !isS3Key(key)) return null;
  try {
    const dKey = await ensureDerivative(key, "vision", requestId);
    return { url: await presignGet(dKey), mediaType: "image/jpeg" };
  } catch (e) {
    console.error(`getDisplayUrlForVision: could not produce a JPEG derivative for ${key}, skipping for vision:`, e);
    return null;
  }
}

export async function getThumbUrl(key: string | undefined | null): Promise<string> {
  return derivativeUrl(key, "thumb");
}

export async function getDisplayUrls(keys: string[]): Promise<string[]> {
  return Promise.all(keys.map(getDisplayUrl));
}

export async function getThumbUrls(keys: string[]): Promise<string[]> {
  return Promise.all(keys.map(getThumbUrl));
}
