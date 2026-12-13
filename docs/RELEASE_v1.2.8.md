# Release v1.2.8 — Release Notes

- **Version:** 1.2.8 (versionCode 9)
- **Date:** 2026-11-28
- **APK File:** `releases/VIONEX-v1.2.8.apk`
- **APK Size:** 9,176,206 bytes (~8.75 MB)
- **APK SHA-256:** `FDF03E7468B6F9A4DAECDE52FCE64AF57152DE31CA6FF152A2B14A09EC3919C2`
- **Certificate SHA-256:** `16a9201aa57a75b597583adddfb69ef73dea7e09a464be847d39ae21d277bd93`
- **Certificate SHA-1:** `24750fac6a211a9658da564cecdbe9dfd37239d4`

---

## What is new in v1.2.8 compared with v1.2.7

1. **Location:**
   - Faster "Use my location": quick approximate fix first (~1–2s), refined quietly in the background via streaming watch, parallel Nominatim + BigDataCloud lookups.
   - Clean, structured, de-duplicated address format (no "India", no duplicate place names, removes redundant "District"/"Taluka").
   - Storage: full formatted address and GPS accuracy in metres are now saved with the farmer (`address?: string`, `locationAccuracy?: number` on `Farmer` type).
   - Dealers form saves the clean formatted address (instead of raw Nominatim text).
   - "View on map" (`🗺 नकाशावर पहा / View on map`) direct link in the location result card.
   - Landmark input and full editable address textarea in the farmer form.
   - Firebase initialised with `ignoreUndefinedProperties: true` so Save never silently fails when location fields are absent.

2. **Copy schedule now treats each plot as its own target:**
   - Pick the exact plot of any farmer (including multiple plots of the same farmer).
   - Copy to another plot of the same farmer (only the exact source plot is excluded).
   - Per-plot duplicate check: schedules already present on that plot for the target date do not block other plots.
   - Copies saved under the target plot's own ID (`plotId` / `plotName`), matching manual schedule creation.

---

## Also included since v1.2.6 (first shipped in the unreleased/untested v1.2.7 build)

1. **Precise "Use my location":**
   - High-accuracy GPS capture on farmer form and Dealers tab form.
   - Village-level address parsing, postal code autofill, accuracy indicator (±N m), and warning badge when accuracy is worse than 200 m.
2. **Dealer selection:**
   - Search the entire dealer database with token-based multi-word search across shop name, owner, and village.
   - Grouping by Village, Taluka, and District, plus an "All Dealers" option.
   - Stored dealer format remains fully backward-compatible.
3. **Copy a schedule to other farmers/plots:**
   - Same crop day calculation mapped to each target's own plantation date.
   - Visual preview before saving, result screen with confirmation, and Undo capability.
   - Generated copies are standard editable schedules.
4. **Online product search with AutoFill:**
   - Add Product form integrates live product search with AutoFill.
   - Autofills technical name, category, dosage, unit, application method, and Marathi translations.
   - Form-only populate — user reviews and explicitly clicks Save.

---

## What is unchanged

- Date rule: Day 1 = planting day ($d \ge 1 \rightarrow \text{plantation} + (d-1)\text{ days}$; $d \le 0 \rightarrow \text{offset } d$).
- Schedule sheet PDF/PNG generation and layout.
- Calendar export (.ics / Google Calendar).
- Existing data format and schemas of farmers, dealers, products, and schedules.
- Firestore security rules (`firestore.rules`) and backend code (`server.ts`).

---

## Known limits

- Stored schedules created under the old date rule stay one day late (the copy screen shows the derived day and lets the user correct it).
- Online product results show "Unverified — check the label" because the backend does not return a source link; doses must be checked against the pack label. Known open points: the MOA/dose text format of AutoFill vs older products, the Marathi-name fallback, and the older "निवडा" button that fills default values.
- The copy feature's "added" count means saved on the phone; with weak internet records show as waiting to sync.
- Location accuracy depends on GPS signal outdoors; reverse geocoding address lookup requires active internet.
- Not tested on a physical phone by Cursor / AI assistant (tested via automated test suites and in-memory mocks).

---

## Rollback

Reinstall `releases/VIONEX-v1.2.7.apk` (9,174,802 bytes), `releases/VIONEX-v1.2.6.apk` (9,159,618 bytes), `releases/VIONEX-v1.2.5.apk` (8,916,350 bytes), or `releases/VIONEX-v1.2.4.apk` (53,187,860 bytes).
