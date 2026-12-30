# Admin panel overhaul — implementation log

Spec: /home/user/Attachments/pasted-1_Sxxf-K.txt (727 lines) — full requirements in handover.

## Decisions locked with user
- Session auth: HttpOnly signed cookie, one studio credential pair from env vars, 7-day expiry, logout, 401 on unauth API, redirect to /admin/login on unauth page. No registration/roles/reset.
- Photo storage: S3/Tigris presigned uploads. Bucket requires SIGNED requests for reads too (tested: plain GET → 400 InvalidArgument). So: store S3 keys on product, resolve to presigned GET urls (short expiry, e.g. 6h) every time product data is served (admin + public API). No frontend change needed for existing `img`/`variants[].img` (legacy local /public paths stay untouched, pass through as-is).
- AI model: openai/gpt-5.4-mini, manual trigger only via new admin-only endpoint.
- Price #41 stays 1620₽ — do not touch.
- Staged delivery: Stage 1 first (status/archive/restore/duplicate/stock/basic multi-photo/auth), then Stage 2 (AI desc, drag-reorder UI, polish, mobile pass, help section).

## Stage 1 scope (this pass)
1. Real session auth (jose JWT in HttpOnly cookie) replacing static bearer token.
   - New env vars: ADMIN_USERNAME, ADMIN_PASSWORD (ask user — no hardcoded fallback), ADMIN_SESSION_SECRET (generate random, don't ask user).
   - POST /api/admin/login sets cookie; POST /api/admin/logout clears it; middleware verifies cookie, 401 JSON on failure (not 500).
   - Frontend: remove localStorage token usage, rely on cookie (credentials: "include" / same-origin fetch), add /admin/login as its own path check via wouter (client-side route also fine, keep SPA gate but ensure fresh page loads still get redirected — since it's client-rendered, unauth GET to /admin still serves the SPA shell; the *API* 401s and JS shows LoginScreen — acceptable since there's no server-rendered admin content to leak).
2. Product model additions (products-store.ts): status enum, images[] (S3 keys), coverIndex, sku, shortDesc, fullDesc, materials, dimensions, volume, careInstructions, createdAt, updatedAt. Migrate existing hidden/stock into status on load (non-destructive, written back).
3. Admin API (admin.ts): status-aware create/update, archive/restore/duplicate endpoints, image presign endpoint, resolve images to presigned GET urls on read.
4. Public API (products.ts): filter by status (ACTIVE/OUT_OF_STOCK visible, DRAFT/ARCHIVED hidden), resolve images.
5. Admin UI (admin.tsx): status column+filters, Archive/Restore/Duplicate quick actions, delete confirm text per spec, multi-photo drag&drop w/ cover select, new optional fields in form, login screen posts to session endpoint.
6. bun run build after each meaningful chunk.

## Stage 2 (later)
- AI description generation endpoint + UI (gpt-5.4-mini via AI gateway), draft/editable/regenerate, never auto-run.
- Drag-and-drop product reordering UI (backend endpoint already exists: POST /api/admin/products/reorder).
- Mobile polish pass + in-admin help section.
- Full acceptance checklist run + final report in required format.

## Stage 1 — VERIFIED & DELIVERED (2026-09-20)
- Root cause found + fixed: env vars (ADMIN_USERNAME/PASSWORD/SESSION_SECRET) had been written to packages/web/.env by mistake — only the single root .env ships to production per the app skill. Moved to root .env, removed from packages/web/.env.
- `bun run build` clean (tsc --noEmit + vite build, 0 errors).
- Verified end-to-end via curl + live browser (mb):
  - Login (correct/wrong creds), session cookie, /me, logout — all correct status codes (200/401), 401 not 500 on unauth API calls.
  - Product migration on load: existing data/products.json backfilled with status/createdAt/updatedAt non-destructively, product #41 price confirmed untouched at 1620₽.
  - Presigned upload (PUT) → resolve-images (signed GET, works against the bucket's signed-reads-only requirement) → create product with images[] → cover image derived correctly.
  - Stock auto-transition: stock→0 flips ACTIVE→OUT_OF_STOCK automatically; restocking flips back to ACTIVE; never touches DRAFT/ARCHIVED.
  - Archive → hidden from public /api/products; Restore → reappears; Duplicate → new DRAFT copy, stock/hidden stripped; Delete → removed, S3 cleanup attempted.
  - Admin UI: login screen, product list w/ status pills + counts, product modal (uploader w/ drag&drop, cover badge, new fields), overflow menu (Дублировать / red Удалить), Help modal — all screenshot-verified in-browser.
  - Public storefront (/) re-checked after all changes: hero, category tags (now including Боул/Прочее), product grid, images all render correctly — unaffected.
- Removed dead `handle401` helper from admin.tsx.
- Not visually verified: mobile (<768px) card view — couldn't resize the headless browser viewport in this session; verified by code review only.
- Known gap carried into final report: no server-side overselling enforcement in payment.ts/cdek.ts (client-side isMaxed() only).

## Notes / things NOT touched
- payment.ts / cdek.ts — no server-side stock enforcement added (out of scope per user's "don't touch payments unless strictly necessary"; client-side isMaxed() already blocks overselling in UI). Flag in final report as known gap.
- Storefront index.tsx — not modified except none needed; img/variants stay as-is.
- Categories TAGS list — will extend to include Боул/Прочее (already exist in data, just missing from admin's picklist) — small additive fix, not a redesign.
