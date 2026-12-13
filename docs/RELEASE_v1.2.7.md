# VIONEX v1.2.7 Release Notes

## Release Info

| Field | Value |
|-------|-------|
| Version | 1.2.7 |
| versionCode | 8 |
| Date | 2026-11-24 |
| APK file | `releases/VIONEX-v1.2.7.apk` |
| APK size | 9,174,802 bytes (~8.75 MB) |
| Package | `com.vionex.smartfarming` |
| Signing cert SHA-256 | `16a9201aa57a75b597583adddfb69ef73dea7e09a464be847d39ae21d277bd93` |
| Signing cert SHA-1 | `24750fac6a211a9658da564cecdbe9dfd37239d4` |
| Signer DN | `CN=Shrenika Patil, OU=Unknown, O=VIONEX, L=SANGLI, ST=Maharashtra, C=IN` |
| PWA cache name | `vionex-v16` |
| Built with | Vite 6.4.3, Capacitor 8, Gradle 8.14.3, Java 21 |

---

## What's New in v1.2.7

### 1. Copy Schedule to Multiple Farmers/Plots (One-Click)
- Select one schedule entry (or multiple entries / the whole crop schedule) and copy to any set of other farmers or plots in one click.
- Each copy uses the **target farmer's own plantation date** for day-to-date calculation. No shared links — every copy is an independent, fully editable schedule record.
- Result screen shows how many entries were added and reports per-record errors.
- Undo is available immediately after a successful copy.
- Offline-safe: copies are queued through the existing `saveItem` path and sync when the device comes back online.

### 2. Precise Location & Dealer Search
- `AddFarmerForm` can now detect the farmer's GPS location and auto-fill village/taluka/district.
- `DealersView` can search dealers by proximity using the detected coordinates.
- Address matching uses fuzzy scoring (`addressMatch.ts`) to tolerate spelling differences in Marathi/English location names.

### 3. Online Product Search & Auto-Fill
- In `AddProductForm`, tap **Search** to look up any pesticide/fertiliser by brand or company name.
- Results show company, category, active ingredients (Marathi + English), official dose and target pest/disease.
- **Auto-Fill** populates the entire product form from verified official data in one tap.
- Quick-chip shortcuts for common products (DAP, Urea, Nano Urea, 10:26:26 …) and major companies (Bayer, Syngenta, BASF, UPL, FMC …).

### 4. Schedule Gap Bars
- The schedule sheet now shows gap bars between non-adjacent day entries, showing the range and day count in both Marathi and English (e.g. "गॅप दिवस 4 ते 5 (2 दिवस गॅप)").
- Multi-page PDF export uses a smart page planner that never cuts a schedule entry across a page break.

---

## What Is Unchanged

- All existing farmer, product, dealer, and schedule data — untouched.
- Login flow, Firebase Auth, Firestore rules — unchanged.
- `src/types.ts` — no new fields.
- `capacitor.config.*`, `.env*`, `server.ts`, `firestore.rules` — unchanged.
- Offline / PWA behaviour — same architecture, only cache bumped from v15 → v16 so new web assets are picked up.
- Permissions — same set as v1.2.6:
  - INTERNET, ACCESS_COARSE_LOCATION, ACCESS_FINE_LOCATION, CAMERA, POST_NOTIFICATIONS
  - Firebase: ACCESS_NETWORK_STATE, WAKE_LOCK, c2dm.permission.RECEIVE
  - Internal: DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION

---

## Test Results (all pass)

| Script | Result |
|--------|--------|
| `test-copy-schedule.ts` | **39 / 39 PASS** |
| `test-copy-save-loop.ts` | **12 / 12 PASS** |
| `test-location-dealer.ts` | **ALL PASSED** |
| `test-product-autofill.ts` | **67 / 67 PASS** |
| `test-schedule-gaps.ts` | **44 / 44 PASS** |
| `tsc --noEmit` | **0 errors** |
| Vite build | **✅ 18.42 s** |
| Gradle assembleRelease | **✅ BUILD SUCCESSFUL 2m 10s** |

---

## Rollback Instructions

If v1.2.7 has an issue, install the previous release directly from the `releases/` folder:

| Version | File | Size |
|---------|------|------|
| v1.2.6 (previous stable) | `releases/VIONEX-v1.2.6.apk` | 9,159,618 bytes |
| v1.2.5 | `releases/VIONEX-v1.2.5.apk` | 8,916,350 bytes |
| v1.2.4 | `releases/VIONEX-v1.2.4.apk` | 53,187,860 bytes |

All rollback APKs are signed with the same certificate and are directly installable as an over-the-air downgrade.

---

## Known Limits

- Copy-schedule modal allows a maximum of 50 target farmers/plots per operation.
- Online product search requires internet; results are not cached locally between sessions.
- Dealer location search accuracy depends on GPS availability and Maharashtra location data coverage.
