# Release v1.2.9 — Release Notes

- **Version:** 1.2.9 (versionCode 10)
- **Date:** 2026-12-09
- **APK File:** `releases/VIONEX-v1.2.9.apk` (also synced to `public/vionex.apk`)
- **APK Size:** 9,196,052 bytes (~8.77 MB)
- **APK SHA-256:** `127E4ED3BDD68C6825F1D2B7BAA342E9677AA5D09371D43CED6F4497DE030269`
- **Certificate SHA-256:** `16a9201aa57a75b597583adddfb69ef73dea7e09a464be847d39ae21d277bd93`
- **Certificate SHA-1:** `24750fac6a211a9658da564cecdbe9dfd37239d4`

---

## What is new in v1.2.9

1. **Curated Product Seeding (`src/lib/seedProducts.ts`, wired in `src/App.tsx`):**
   - When an authorized user (`admin` or `consultant`) logs in online, the app schedules a one-time background check 5 seconds after the initial data sync (inside `try/catch`, lazy-loaded via dynamic `import()` so startup bundle size is unchanged; `additional-products` remains in its own lazy chunk).
   - Reads curated real products from `PRESEEDED_PRODUCTS` (`src/lib/preseeded-products.ts`, 20 entries) and `NEW_PRODUCTS` (`src/scripts/additional-products.ts`, 85 entries) — **104 unique products** after skipping 1 duplicate inside the combined list (`Roundup`). Does **not** use `generate2500Catalog()` or `server-products.ts`.
   - **Never overwrites, updates, or deletes** any existing Firestore product: fetches live `products` via `getDocsFromServer`, skips any seed matching an existing `id` or normalized `(name, standardizeCompanyName(company))`, and creates missing documents only inside per-product `runTransaction` calls using deterministic `seed-<slug>` IDs.
   - **Notes exclusion (`NOTES_APPROVED: no`):** The `"notes"` field is stripped from seeded documents before creation; source product lists remain untouched.
   - Sets a local completion flag (`vionex_seed_products_v1`) once the full online check/run succeeds cleanly.

2. **Includes everything from v1.2.8 and the save fix:**
   - Firestore initialized with `{ ignoreUndefinedProperties: true }` (`src/lib/firebase.ts`) so Farmer/Dealer/Schedule saves never fail silently when optional fields are `undefined`.
   - All v1.2.8 location capture, clean address formatting, per-plot copy-schedule, dealer search/grouping, and online product search AutoFill features.

---

## What is unchanged

- Date rule: Day 1 = planting day.
- Copy-schedule behavior, location code, product search & AutoFill, schedule sheet PDF/PNG layout, and `.ics` / Google Calendar export.
- `firestore.rules`, `server.ts`, `server-products.ts`, `src/types.ts`, `src/lib/preseeded-products.ts`, `capacitor.config.*`, `.env*`, keystores, and `applicationId` (`com.vionex.smartfarming`).
- Android permissions are identical to v1.2.8.

---

## Known limits

- Seeded product `"notes"` fields are **not included** in Firestore writes (`NOTES_APPROVED: no`).
- Product seeding runs **online only** (`getDocsFromServer` + `runTransaction`) for `admin` and `consultant` users; offline users or farmer/sales/viewer logins do not execute writes.
- Pre-commit on-device testing on a physical Android phone has not yet been performed by the coding agent (verified via automated test suites, TypeScript check, Vite build, Capacitor sync, Gradle release build, and `apksigner` / `aapt` inspection).

---

## Rollback

Reinstall any preserved rollback APK from `releases/`:
- `releases/VIONEX-v1.2.8.apk` (9,176,206 bytes)
- `releases/VIONEX-v1.2.7.apk` (9,174,802 bytes)
- `releases/VIONEX-v1.2.6.apk` (9,159,618 bytes)
- `releases/VIONEX-v1.2.5.apk` (8,916,350 bytes)
- `releases/VIONEX-v1.2.4.apk` (53,187,860 bytes)
