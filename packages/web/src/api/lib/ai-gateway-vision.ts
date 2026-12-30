import { createGateway } from "ai";

/**
 * Separate gateway instance used ONLY by the AI photo-naming/variant-detection
 * endpoints (/ai/generate-name, /ai/analyze-photos). The shared `gateway` export
 * in ./ai-gateway.ts (used by the existing /ai/generate-description endpoint,
 * which is text-only) is intentionally left untouched.
 *
 * Why this exists — two client-library quirks that only matter once an image
 * is in the message, both fixed by rewriting the outgoing HTTP body right
 * before it leaves the process (text-only requests are untouched, so every
 * other AI call in the app is unaffected):
 *
 * 1. The installed `ai` package encodes a `file`/`image` content part's data as
 *    a nested object (`{ type: "url", url }` or `{ type: "data", data }`)
 *    inside the `data` field. The gateway backend's schema expects `data` to
 *    be the flat string/URL directly, and rejects the nested shape.
 * 2. For an `image`-type message part with no explicit `mediaType`, the `ai`
 *    package defaults to the bare string `"image"` (not a real MIME type like
 *    `"image/jpeg"`) when it normalizes the part into a `file` part. The
 *    gateway's schema accepts that string fine, but forwards it to the
 *    underlying provider, which then rejects `"image"` as an unrecognized
 *    file extension/media type. Supplying a real `image/<subtype>` fixes it.
 */
function flattenNestedFileData(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  if (!value || typeof value !== "object") return undefined;
  const v = value as Record<string, unknown>;
  if (v.type === "url" && typeof v.url === "string") return v.url;
  if (v.type === "data" && typeof v.data === "string") return v.data;
  return undefined;
}

function guessImageMediaType(url: string): string {
  const ext = url.split("?")[0]?.split(".").pop()?.toLowerCase();
  switch (ext) {
    case "png": return "image/png";
    case "webp": return "image/webp";
    case "gif": return "image/gif";
    case "jpg":
    case "jpeg":
    default: return "image/jpeg";
  }
}

const visionFetch: typeof fetch = async (input, init) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : (input as Request).url;
  if (init?.body && typeof init.body === "string" && url.includes("/language-model")) {
    try {
      const parsed = JSON.parse(init.body);
      if (Array.isArray(parsed?.prompt)) {
        for (const message of parsed.prompt) {
          if (!Array.isArray(message?.content)) continue;
          for (const part of message.content) {
            if (!part || part.type !== "file") continue;
            const flat = flattenNestedFileData(part.data);
            if (flat === undefined) continue;
            part.data = flat;
            if (!part.mediaType || part.mediaType === "image") {
              part.mediaType = guessImageMediaType(flat);
            }
          }
        }
        return fetch(input, { ...init, body: JSON.stringify(parsed) });
      }
    } catch {
      // fall through to the original, unmodified request if parsing failed
    }
  }
  return fetch(input, init);
};

export const visionGateway = createGateway({
  baseURL: process.env.AI_GATEWAY_BASE_URL,
  apiKey: process.env.AI_GATEWAY_API_KEY,
  fetch: visionFetch,
});
