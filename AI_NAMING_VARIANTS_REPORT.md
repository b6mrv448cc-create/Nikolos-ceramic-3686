AI PRODUCT NAME:
Implemented. "✨ Придумать название" button in ProductModal, calls POST /api/admin/ai/generate-name with photos/category/materials/dimensions/description. Suggestions shown as a reviewable list — admin clicks "Применить" to copy a suggestion into the Название field. Never auto-overwrites.

NUMBER OF NAME SUGGESTIONS:
3

AI PHOTO ANALYSIS:
Implemented. "✨ Проанализировать фотографии" button, shown only when the product has ≥2 photos, runs only on explicit click. Calls POST /api/admin/ai/analyze-photos.

IMAGE-CAPABLE MODEL / ROUTE USED:
New vision-capable AI Gateway instance (packages/web/src/api/lib/ai-gateway-vision.ts), used only by the two new routes (/api/admin/ai/generate-name, /api/admin/ai/analyze-photos). Same gateway/model family as the existing AI Description feature, routed through a separate createGateway() instance with a custom fetch shim that fixes image-part media-type encoding so multimodal (image) calls are accepted by the backend. The original /api/admin/ai/generate-description endpoint and its gateway instance were not touched.

VARIANT TYPES:
Надписи / Цвету / Цвету и надписи / Без вариантов (variantType: "inscription" | "color" | "color_inscription" | unset). Default is "Без вариантов" for every product.

INSCRIPTION DETECTION:
Supported — analyzer can report variantType "inscription" with per-variant `inscription` text.

COLOR DETECTION:
Supported — analyzer can report variantType "color" with per-variant `color` text.

COLOR + INSCRIPTION:
Supported — analyzer can report variantType "color_inscription" with both fields per variant.

LOW-CONFIDENCE HANDLING:
Result always carries a `confidence` score and a `productRelationship` of same_product_variants / separate_products / uncertain. Admin UI always shows the result as a review card with three explicit actions — Применить (apply), Изменить вручную (edit manually, opens the VariantEditor pre-filled), Игнорировать (dismiss) — regardless of confidence. Nothing is auto-applied at any confidence level.

AI AUTO-SAVES:
NO

ADMIN REVIEW REQUIRED:
YES

PHOTO → VARIANT ASSIGNMENT:
Manual, via VariantEditor's per-variant photo-assignment grid (click a thumbnail to toggle it onto that variant's photoKeys[]). AI analysis pre-fills suggested assignments when applied, but admin can freely re-assign/add/remove afterward.

VARIANT COVER PHOTO:
Each option variant's first photoKeys[] entry is used as its cover photo everywhere (admin photo grid order and the public API's resolved `optionVariants[].img`).

LEGACY PRODUCTS CHANGED:
NO

STOREFRONT CORE CHANGED:
No core change. Additive only: QuickViewDrawer and index.tsx gained rendering branches for `optionVariants` (a new pill selector that swaps the active photo/name), used only when a product has `variantType` + non-empty `optionVariants`. Products without variants render exactly as before — same code path, same markup, verified via the legacy `variants` block still rendering unconditionally for all other products. The product catalog grid still renders one card per product.

CHECKOUT CORE CHANGED:
NO

PAYMENT FILES MODIFIED:
NONE

ADMIN AUTH MODIFIED:
NO

AI DESCRIPTION CORE MODIFIED:
NO

VARIANT STOCK:
Optional per-variant `stock` field on ProductOptionVariant, set manually in VariantEditor. Not wired into automatic stock-decrement logic (same as the base product's existing manual stock field) — purely informational/editable, no change to the existing stock-status pipeline.

CHECKOUT VARIANT METADATA:
None added. Variant selection on the storefront is folded into the existing `name`/`img` override pattern that the pre-existing legacy `variants` mechanism already used for cart items — no changes to CartItem's schema or cart.tsx were needed or made.

KNOWN LIMITATIONS:
- AI name suggestions and photo analysis require photos already attached to the product (uploaded or path-referenced); analysis needs ≥2.
- Variant stock is a plain optional number, not integrated with any auto out-of-stock logic beyond what already exists on the base product.
- The vision gateway fetch shim guesses image MIME type from file extension when the backend doesn't supply a real one; non-standard extensions default to image/jpeg.
- Bundle is a single ~855 kB JS chunk (pre-existing condition, unrelated to this feature — flagged by Vite's chunk-size warning, not a functional issue).

QA PRODUCT:
Draft product id 74 ("QA ТЕСТ..." / "QA ТЕСТ МОБ — удалить"), created twice during this work (once for endpoint QA, once for the mobile-layout check) with 2 sample photos each time, status DRAFT. Both deleted immediately after use. Confirmed via GET /api/products that the catalog is back to exactly 52 products with no id 74 after each cleanup.

AI CALLS USED:
2 successful calls counted toward the "max ~2 real AI analysis calls per endpoint" budget: 1x /api/admin/ai/generate-name (succeeded) and 1x /api/admin/ai/analyze-photos (succeeded), both against the id-74 QA product. Honesty note: getting the vision gateway working required 3–4 additional failed calls during debugging (schema/media-type errors from the gateway before the fetch shim in ai-gateway-vision.ts was fixed) — these failed before reaching the model or were rejected by the backend's validation, not full model generations charged against real product data. No AI call was made against any of the 52 production products at any point.

PRODUCTION PRODUCTS MODIFIED:
0 (confirmed 52 products intact before and after all QA)

MOBILE 390×844:
Verified via Playwright screenshots (iPhone 12 viewport) of the live admin: AI name button + "Фотографии товара" grid, "✨ Проанализировать фотографии" button, variant-type radios, and the VariantEditor's two variant rows with photo-assignment thumbnails all render full-width within the modal with no horizontal overflow or clipped controls.

MOBILE 430×932:
Verified the same screens at the iPhone 14 Pro Max viewport — identical clean layout, no overflow.

FILES CHANGED:
- packages/web/src/api/products-store.ts (added OptionVariantType, ProductOptionVariant, extended Product — additive/optional)
- packages/web/src/api/admin.ts (added /ai/generate-name, /ai/analyze-photos routes; imports visionGateway)
- packages/web/src/api/lib/ai-gateway-vision.ts (new file — vision-capable gateway wrapper, used only by the two new routes)
- packages/web/src/api/products.ts (extended withResolvedImages/types to optionally expose optionVariants in the public API)
- packages/web/src/web/pages/admin.tsx (AI name UI, AI photo-analysis UI, new VariantEditor component, extended ProductModal save payload)
- packages/web/src/web/components/QuickViewDrawer.tsx (extended Product type, added optionVariants pill selector/rendering)
- packages/web/src/web/pages/index.tsx (extended Product/OptionVariant types, option-variant pill selector in the catalog grid, QuickViewDrawer prop wiring)

DATABASE CHANGE:
None — product storage format unchanged (JSON-file-backed products-store), only new optional fields on the existing Product shape. No migration needed; absence of the fields is the default state for all 52 existing products.

TYPECHECK:
PASS (bunx tsc --noEmit — 0 errors)

PRODUCTION BUILD:
PASS (bun run build — clean, dist/index.html 1.18 kB, dist/assets/index-*.css 55.93 kB, dist/assets/index-*.js 854.92 kB gzip 230.57 kB; only the pre-existing non-blocking chunk-size advisory)
