import { Hono } from "hono";
import { loadProducts, type Product } from "./products-store";
import { isS3Key } from "./lib/s3";
import { getDisplayUrl, getDisplayUrls, getThumbUrl, getThumbUrls } from "./lib/image-derivatives";

/** Public, storefront-safe shape of one option variant — no raw S3 keys, a resolved cover photo
 *  plus (additive) every photo assigned to this option, cover-first, for the product gallery.
 *  `img`/`images` are the display-size derivative (quick-view); `imgThumb`/`imagesThumb` are the
 *  thumb-size derivative (catalog card, thumbnail strip) — same photos, lighter to load. */
interface PublicOptionVariant {
  id: string;
  label: string;
  inscription?: string;
  color?: string;
  img?: string;
  imgThumb?: string;
  /** All photos assigned to this option (resolved URLs), img repeated as the first entry. Falls back to the parent gallery in the UI when empty. */
  images?: string[];
  imagesThumb?: string[];
}

export type PublicProduct = Omit<Product, "optionVariants"> & { optionVariants?: PublicOptionVariant[]; imgThumb?: string; imagesThumb?: string[] };

/** Resolves raw keys to public URLs at one derivative size, cover key first, original order preserved for the rest. */
async function resolveGallery(keys: string[] | undefined, coverIndex: number | undefined, size: "display" | "thumb"): Promise<string[]> {
  if (!keys || keys.length === 0) return [];
  const idx = Math.min(Math.max(coverIndex ?? 0, 0), keys.length - 1);
  const ordered = [keys[idx], ...keys.filter((_, i) => i !== idx)];
  return size === "display" ? getDisplayUrls(ordered) : getThumbUrls(ordered);
}

export async function withResolvedImages(p: Product): Promise<PublicProduct> {
  const img = await getDisplayUrl(p.img);
  const imgThumb = await getThumbUrl(p.img);
  const variants = p.variants
    ? await Promise.all(p.variants.map(async v => ({ ...v, img: isS3Key(v.img) ? await getDisplayUrl(v.img) : v.img })))
    : p.variants;
  // optionVariants (AI/manual inscription-or-color variants) only reaches the storefront when the
  // admin actually set a variantType — existing products without it are completely unaffected.
  // Only a minimal, customer-safe shape goes out: no raw S3 keys, a resolved cover photo per option
  // plus (additive) the option's full photo set for the product gallery, at both derivative sizes.
  const optionVariants = p.variantType && p.optionVariants && p.optionVariants.length > 0
    ? await Promise.all(p.optionVariants.map(async v => {
        const vimages = await resolveGallery(v.photoKeys, 0, "display");
        const vthumbs = await resolveGallery(v.photoKeys, 0, "thumb");
        return { id: v.id, label: v.label, inscription: v.inscription, color: v.color, img: vimages[0], images: vimages, imgThumb: vthumbs[0], imagesThumb: vthumbs };
      }))
    : undefined;
  // The admin-managed photo gallery (images[]/coverIndex) now also reaches the storefront, cover
  // photo first, so the product detail view can show every photo (swipe/thumbnails), not just one.
  const images = await resolveGallery(p.images, p.coverIndex, "display");
  const imagesThumb = await resolveGallery(p.images, p.coverIndex, "thumb");
  const { images: _rawImages, coverIndex, sku, shortDesc, fullDesc, materials, dimensions, volume, careInstructions, createdAt, updatedAt, optionVariants: _ov, ...rest } = p;
  return { ...rest, img, imgThumb, images, imagesThumb, variants, variantType: optionVariants ? p.variantType : undefined, optionVariants };
}

const products = new Hono()

  /* GET /api/products — public, returns only ACTIVE/OUT_OF_STOCK products (DRAFT and ARCHIVED are hidden) */
  .get("/", async (c) => {
    const all = await loadProducts();
    const visible = all.filter(p => p.status === "ACTIVE" || p.status === "OUT_OF_STOCK");
    const resolved = await Promise.all(visible.map(withResolvedImages));
    return c.json({ ok: true, products: resolved }, 200);
  });

export default products;
