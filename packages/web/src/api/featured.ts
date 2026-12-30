import { Hono } from "hono";
import { loadProducts } from "./products-store";
import { loadShowcaseSettings, selectFeatured } from "./showcase-store";
import { withResolvedImages } from "./products";

/**
 * GET /api/featured — public. The homepage featured product, chosen from the LIVE catalog on
 * every request (never cached, never a snapshot): archived / draft / sold-out / test products
 * are never returned. `featured: null` means nothing is currently available.
 */
const featured = new Hono().get("/", async (c) => {
  try {
    const [catalog, settings] = await Promise.all([loadProducts(), loadShowcaseSettings()]);
    const sel = selectFeatured(catalog, settings);
    const product = sel.product ? await withResolvedImages(sel.product) : null;
    c.header("Cache-Control", "no-store");
    return c.json({ ok: true, source: sel.source, featured: product }, 200);
  } catch (e) {
    console.error("[featured] failed:", e);
    return c.json({ ok: false, featured: null }, 500);
  }
});

export default featured;
