import { getDisplayUrlForVision } from "./image-derivatives";
import { isS3Key } from "./s3";

export type VisionImage = { image: URL; mediaType?: string };

function guessMediaType(pathOrUrl: string): string {
  const ext = pathOrUrl.split("?")[0]?.split(".").pop()?.toLowerCase();
  switch (ext) {
    case "png": return "image/png";
    case "webp": return "image/webp";
    case "gif": return "image/gif";
    case "jpg":
    case "jpeg":
    default: return "image/jpeg";
  }
}

/**
 * True for a loopback/link-local/private-network hostname or literal IP — rejected even if it
 * somehow matched the configured origin, as defense in depth against ever handing the AI model
 * (or whatever fetches on its behalf) a reference to an internal address.
 */
function isPrivateOrLoopbackHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  if (h === "localhost" || h.endsWith(".localhost") || h === "0.0.0.0" || h === "[::1]" || h === "::1") return true;
  const m = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  if (a === 127) return true; // loopback
  if (a === 10) return true; // private
  if (a === 172 && b >= 16 && b <= 31) return true; // private
  if (a === 192 && b === 168) return true; // private
  if (a === 169 && b === 254) return true; // link-local (cloud metadata endpoints live here)
  return false;
}

/**
 * SECURITY: an admin-submitted `images[]` entry that is already an absolute http(s) URL is
 * only ever allowed through if it is same-origin with `approvedOrigin` (the fixed, non-header-
 * derived origin from admin.ts's `publicOrigin()`) — never an arbitrary external domain. Without
 * this, the admin vision endpoints would hand the AI model's own downloader whatever URL a caller
 * supplied, which is an open proxy / SSRF-adjacent primitive (abuse the server's AI quota to make
 * the model fetch arbitrary attacker-chosen URLs, or probe internal/cloud-metadata addresses) —
 * exactly what the task's security review flagged. A relative "/..." path can't carry a foreign
 * host at all (it's always resolved against `approvedOrigin`), so it needs no such check; only an
 * already-absolute URL does. The loopback/private-network check above is extra defense in depth
 * even though same-origin already rules out those addresses in production, where the origin is
 * pinned to https://nikolosceramic.com.
 */
function isAllowedAbsoluteImageUrl(url: URL, approvedOrigin: string): boolean {
  if (isPrivateOrLoopbackHost(url.hostname)) return false;
  try {
    return url.origin === new URL(approvedOrigin).origin;
  } catch {
    return false;
  }
}

/**
 * Resolves one stored image key to a URL safe to hand the vision model.
 *
 * Previously this file ran its own, separate HEIC->JPEG conversion (heic-convert)
 * just for the AI naming/photo-analysis endpoints. That duplicated the storefront's
 * derivative pipeline (image-derivatives.ts) and was itself the root cause of a
 * real production crash: whenever `prepareVisionImage` fell back to
 * `new URL(url)` on a value that wasn't actually a parseable absolute URL (e.g.
 * a non-S3 reference slipping into the `images` array), that `new URL()` call
 * threw *inside* the fallback branch itself, with nothing left to catch it —
 * the exception escaped `prepareVisionImages` entirely and crashed the Hono
 * handler (`/ai/generate-name` / `/ai/analyze-photos` call it before their own
 * try/catch). (Fixed in an earlier session.)
 *
 * SECOND root cause (fixed in an earlier session): `getDisplayUrl` is intentionally
 * lenient for its storefront/admin-preview callers — if a HEIC derivative can't be
 * generated, it falls back to presigning the ORIGINAL (non-JPEG) object, which vision
 * then mislabeled as `image/jpeg` anyway. Fixed by `getDisplayUrlForVision`, which
 * returns null instead of a possibly-wrong fallback.
 *
 * THIRD root cause (fixed in an earlier session) — the one actually matching "works with
 * no photo, always fails with a photo": every one of the 53 existing products stores its
 * image(s) as a LEGACY LOCAL STATIC PATH (e.g. "/item-love.jpg", served straight out of
 * `public/`), not an S3 key — only brand-new photos uploaded through the admin uploader
 * land in S3. `isS3Key()` correctly returns false for a local path (it isn't a storage
 * key), but this function then treated "not an S3 key" as "not a usable photo at all"
 * and unconditionally skipped it. Fix: resolve a local "/..." path against the caller's
 * `approvedOrigin` instead of discarding it.
 *
 * FOURTH item, this session (pre-publish security review, not a bug report): the THIRD
 * fix's "or an already-absolute URL" branch, taken at face value, let an admin-session
 * caller submit ANY external URL in `images[]` and have it handed straight to the AI
 * model's downloader — see `isAllowedAbsoluteImageUrl` above. Locked down to same-origin
 * with `approvedOrigin` only, which `admin.ts`'s `publicOrigin()` now pins to the fixed,
 * approved production domain in production (never derived from a request header).
 */
export async function prepareVisionImage(key: string, approvedOrigin: string, requestId?: string): Promise<VisionImage | null> {
  if (isS3Key(key)) {
    try {
      const resolved = await getDisplayUrlForVision(key, requestId);
      if (!resolved) return null;
      return { image: new URL(resolved.url), mediaType: resolved.mediaType };
    } catch (e) {
      console.error("prepareVisionImage: failed to resolve S3 key", key, e);
      return null;
    }
  }
  if (typeof key !== "string") {
    console.warn("prepareVisionImage: skipping unrecognized image reference:", key);
    return null;
  }
  // Legacy local static asset ("/item-love.jpg") — always same-origin by construction, since it
  // carries no host of its own; resolved against the approved origin only.
  if (key.startsWith("/") && !key.startsWith("//")) {
    try {
      const absolute = new URL(key, approvedOrigin);
      return { image: absolute, mediaType: guessMediaType(key) };
    } catch (e) {
      console.error("prepareVisionImage: failed to resolve local image reference", key, e);
      return null;
    }
  }
  // Already-absolute URL — only ever allowed if it is same-origin with the approved origin
  // (see isAllowedAbsoluteImageUrl); any external domain, internal address, or localhost URL is
  // rejected rather than ever reaching the AI model.
  if (key.startsWith("http://") || key.startsWith("https://")) {
    try {
      const parsed = new URL(key);
      if (!isAllowedAbsoluteImageUrl(parsed, approvedOrigin)) {
        console.warn("prepareVisionImage: rejected non-approved-origin absolute image URL:", key);
        return null;
      }
      return { image: parsed, mediaType: guessMediaType(key) };
    } catch (e) {
      console.error("prepareVisionImage: failed to parse absolute image reference", key, e);
      return null;
    }
  }
  console.warn("prepareVisionImage: skipping unrecognized image reference:", key);
  return null;
}

export async function prepareVisionImages(keys: string[], approvedOrigin: string, requestId?: string): Promise<VisionImage[]> {
  const resolved = await Promise.all(keys.map(k => prepareVisionImage(k, approvedOrigin, requestId)));
  return resolved.filter((v): v is VisionImage => v !== null);
}
