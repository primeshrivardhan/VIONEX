/**
 * scripts/test-product-autofill.ts
 *
 * Plain Node/TS unit tests for productAutofill.ts.
 * No Firebase, no network. All data is in-memory FIXTURE data
 * (marked with comments "FIXTURE — not fetched from any API").
 *
 * Run with:  npx tsx scripts/test-product-autofill.ts
 */

import {
  normalizeSearchQuery,
  toProductFormValues,
  isOfficialSource,
  findDuplicate,
  groupByCompany,
  groupByCategory,
  mapCategory,
  mapModeOfAction,
  formatDose,
  getSlowSearchMessage,
  getServerWaitMessage,
  resolveOnlineSearchFallback,
  resolveEmptyApiUrlState,
  resolveAdviceStatus,
} from "../src/lib/productAutofill";

let passed = 0;
let failed = 0;

function assert(description: string, condition: boolean) {
  if (condition) {
    console.log(`  PASS  ${description}`);
    passed++;
  } else {
    console.error(`  FAIL  ${description}`);
    failed++;
  }
}

function assertEqual<T>(description: string, actual: T, expected: T) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (ok) {
    console.log(`  PASS  ${description}`);
    passed++;
  } else {
    console.error(
      `  FAIL  ${description}\n         expected: ${JSON.stringify(expected)}\n         actual:   ${JSON.stringify(actual)}`
    );
    failed++;
  }
}

// ════════════════════════════════════════════════════════════════════════
// 1. normalizeSearchQuery
// ════════════════════════════════════════════════════════════════════════
console.log("\n[ normalizeSearchQuery ]");

assertEqual("returns null for empty string", normalizeSearchQuery(""), null);
assertEqual("returns null for 1-char input", normalizeSearchQuery("E"), null);
assertEqual("returns null for whitespace-only", normalizeSearchQuery("  "), null);
assert("trims and returns 2-char input", normalizeSearchQuery(" AB ") === "AB");
assert("collapses interior spaces", normalizeSearchQuery("  DAP   47  ") === "DAP 47");
assert(
  "caps at 60 chars",
  normalizeSearchQuery("A".repeat(100))!.length === 60
);
// Control chars are REMOVED (not space-replaced), so "Expo\x01nus" → "Exponus"
assert("strips control chars", normalizeSearchQuery("Expo" + String.fromCharCode(1) + "nus") === "Exponus");

// ════════════════════════════════════════════════════════════════════════
// 2. isOfficialSource
// ════════════════════════════════════════════════════════════════════════
console.log("\n[ isOfficialSource ]");

assert("basf.com exact", isOfficialSource("https://www.basf.com/page"));
assert("agriculture.basf.com (real subdomain)", isOfficialSource("https://agriculture.basf.com/in/en/products/exponus.html"));
assert("basf.co.in exact", isOfficialSource("https://basf.co.in/product"));
assert("upl-ltd.com", isOfficialSource("https://www.upl-ltd.com/products"));
assert("bayer.in", isOfficialSource("https://www.bayer.in/en/crop-protection"));
assert("cibrc.nic.in (govt)", isOfficialSource("https://cibrc.nic.in/registered-products"));
assert("REJECT: evil-basf.com", !isOfficialSource("https://evil-basf.com/page"));
assert("REJECT: basf.com.evil.io", !isOfficialSource("https://basf.com.evil.io/page"));
assert("REJECT: empty string", !isOfficialSource(""));
assert("REJECT: javascript: protocol", !isOfficialSource("javascript:alert(1)"));
assert("REJECT: http without host", !isOfficialSource("http://"));
assert("REJECT: ftp protocol", !isOfficialSource("ftp://basf.com/file"));
// Allowed host with non-standard http port is STILL allowed (host is what matters)
assert("http with port on allowed host", isOfficialSource("http://basf.com:8080/page"));

// ════════════════════════════════════════════════════════════════════════
// 3. toProductFormValues — Exponus fixture (FIXTURE — not API data)
// ════════════════════════════════════════════════════════════════════════
console.log("\n[ toProductFormValues — Exponus fixture ]");

const exponusFixture = {
  // FIXTURE — illustrative only; values based on public BASF label data
  brandName: "Exponus",
  marathiName: "एक्सपोनस",
  companyName: "BASF",
  category: "Insecticide",
  composition: "Broflanilide 300 g/l SC",
  compositionEnglish: "Broflanilide 300 g/l SC",
  modeOfAction: "Contact + Systemic",
  doseSpray: "0.17 ml / ltr.",
  doseDrip: "",
  doseDrenching: "",
  doseBasal: "",
  targetPests: "Thrips (फुलकिडे) / Spodoptera (स्पोडोप्टेरा)",
  targetDiseases: "",
  targetCrops: "Chilli, Tomato, Soybean",
  sourceUrl: "https://agriculture.basf.com/in/en/products/exponus.html",
};

const exponusValues = toProductFormValues(exponusFixture);
assertEqual("brandName mapped", exponusValues.brandName, "Exponus");
assertEqual("marathiName mapped", exponusValues.marathiName, "एक्सपोनस");
assertEqual("companyName mapped", exponusValues.companyName, "BASF");
assertEqual("category mapped to dropdown value", exponusValues.category, "Insecticide (कीटकनाशक)");
assertEqual("composition mapped", exponusValues.compositionEnglish, "Broflanilide 300 g/l SC");
assertEqual("MOA mapped to dropdown value", exponusValues.modeOfAction, "Contact + Systemic (स्पर्शजन्य व अंतरप्रवाही)");
assertEqual("doseSpray kept", exponusValues.doseSpray, "0.17 ml / ltr.");
assertEqual("doseDrip empty → N/A", exponusValues.doseDrip, "N/A");
assertEqual("doseDrenching empty → N/A", exponusValues.doseDrenching, "N/A");
assertEqual("doseBasal empty → N/A", exponusValues.doseBasal, "N/A");
assertEqual("targetCrops mapped", exponusValues.targetCrops, "Chilli, Tomato, Soybean");
assert("targetPests non-empty", exponusValues.targetPests.includes("Thrips"));

// ════════════════════════════════════════════════════════════════════════
// 4. Missing doses become N/A
// ════════════════════════════════════════════════════════════════════════
console.log("\n[ formatDose ]");

assertEqual("undefined → N/A", formatDose(undefined), "N/A");
assertEqual("null → N/A", formatDose(null), "N/A");
assertEqual("empty string → N/A", formatDose(""), "N/A");
assertEqual("'N/A' stays N/A", formatDose("N/A"), "N/A");
assertEqual("'0' → N/A", formatDose("0"), "N/A");
assertEqual("real dose kept as-is", formatDose("2 - 2.5 gm / ltr."), "2 - 2.5 gm / ltr.");
assertEqual("real dose trimmed", formatDose("  0.5 ml/ltr  "), "0.5 ml/ltr");

// ════════════════════════════════════════════════════════════════════════
// 5. Unknown category stays empty (user must choose)
// ════════════════════════════════════════════════════════════════════════
console.log("\n[ mapCategory ]");

assertEqual("insecticide maps correctly", mapCategory("Insecticide"), "Insecticide (कीटकनाशक)");
assertEqual("fungicide maps correctly", mapCategory("Fungicide"), "Fungicide (बुरशीनाशक)");
assertEqual("herbicide maps correctly", mapCategory("Herbicide"), "Herbicide (तणनाशक)");
assertEqual("unknown category → empty", mapCategory("Disinfectant"), "");
assertEqual("empty string → empty", mapCategory(""), "");

// ════════════════════════════════════════════════════════════════════════
// 6. Unknown MOA stays empty
// ════════════════════════════════════════════════════════════════════════
console.log("\n[ mapModeOfAction ]");

assertEqual("systemic maps", mapModeOfAction("Systemic"), "Systemic (अंतरप्रवाही)");
assertEqual("contact maps", mapModeOfAction("Contact"), "Contact (स्पर्शजन्य)");
assertEqual(
  "contact + systemic maps",
  mapModeOfAction("Contact + Systemic"),
  "Contact + Systemic (स्पर्शजन्य व अंतरप्रवाही)"
);
assertEqual("unknown MOA → empty", mapModeOfAction("Multi-site inhibitor"), "");

// ════════════════════════════════════════════════════════════════════════
// 7. Result with undefined fields does NOT crash
// ════════════════════════════════════════════════════════════════════════
console.log("\n[ toProductFormValues — undefined fields ]");

const emptyResult = toProductFormValues({} as any);
assertEqual("brandName defaults to empty", emptyResult.brandName, "");
assertEqual("doseDrip defaults to N/A", emptyResult.doseDrip, "N/A");
assertEqual("category defaults to empty", emptyResult.category, "");

const nullResult = toProductFormValues(undefined as any);
assertEqual("null result: brandName defaults to empty", nullResult.brandName, "");
assertEqual("null result: doseSpray defaults to N/A", nullResult.doseSpray, "N/A");

// ════════════════════════════════════════════════════════════════════════
// 8. findDuplicate
// ════════════════════════════════════════════════════════════════════════
console.log("\n[ findDuplicate ]");

const existingProducts = [
  { brandName: "Exponus", id: "product-123" },
  { brandName: "Coragen", id: "product-456" },
  { brandName: "Saaf / साफ", id: "product-789" },
];

assert("finds exact match (case-insensitive)", findDuplicate(existingProducts, "exponus") !== null);
assert("finds match with trailing spaces", findDuplicate(existingProducts, "Exponus ") !== null);
assert("finds match ignoring slash/spaces", findDuplicate(existingProducts, "Saaf") !== null);
assertEqual("returns null for genuinely new brand", findDuplicate(existingProducts, "Nativo"), null);
assertEqual("returns null for empty brand", findDuplicate(existingProducts, ""), null);
assertEqual("returns null for empty array", findDuplicate([], "Exponus"), null);

// ════════════════════════════════════════════════════════════════════════
// 9. groupByCompany + groupByCategory
// ════════════════════════════════════════════════════════════════════════
console.log("\n[ groupByCompany / groupByCategory ]");

// FIXTURE — illustrative products for grouping tests
const sampleResults = [
  { brandName: "Cabrio Top", companyName: "BASF", category: "Fungicide" },
  { brandName: "Exponus", companyName: "BASF", category: "Insecticide" },
  { brandName: "Movento", companyName: "Bayer", category: "Insecticide" },
  { brandName: "Mancozeb", companyName: "BASF", category: "Fungicide" },
  { brandName: "Coragen", companyName: "FMC", category: "Insecticide" },
];

const byCompany = groupByCompany(sampleResults);
assertEqual("All count is total", byCompany.get("All"), 5);
assertEqual("BASF count is 3", byCompany.get("BASF"), 3);
assertEqual("Bayer count is 1", byCompany.get("Bayer"), 1);
assertEqual("FMC count is 1", byCompany.get("FMC"), 1);

const byCategory = groupByCategory(sampleResults);
assertEqual("All count is total", byCategory.get("All"), 5);
assertEqual("Fungicide count is 2", byCategory.get("Fungicide (बुरशीनाशक)"), 2);
assertEqual("Insecticide count is 3", byCategory.get("Insecticide (कीटकनाशक)"), 3);

// groupByCompany handles empty array
const emptyGroups = groupByCompany([]);
assertEqual("empty array: All is 0", emptyGroups.get("All"), 0);

// ════════════════════════════════════════════════════════════════════════
// 10. resolveOnlineSearchFallback / getSlowSearchMessage
// ════════════════════════════════════════════════════════════════════════
console.log("\n[ resolveOnlineSearchFallback / getSlowSearchMessage ]");

const localFixtures = [
  { brandName: "Coragen", companyName: "FMC" },
  { brandName: "Exponus", companyName: "BASF" },
];

const timeoutResEn = resolveOnlineSearchFallback({
  error: new Error("Request timed out after 45s"),
  localResults: localFixtures,
  isEn: true,
});
assertEqual("timeout keeps local results", timeoutResEn.results.length, 2);
assertEqual("timeout keeps first item", timeoutResEn.results[0].brandName, "Coragen");
assertEqual("timeout detected", timeoutResEn.isTimeout, true);
assertEqual(
  "EN slow-search message",
  timeoutResEn.message,
  "Online search is slow right now. Local results are shown below. Try again in a minute."
);

const timeoutResMr = resolveOnlineSearchFallback({
  error: { name: "AbortError", message: "The user aborted a request." },
  localResults: localFixtures,
  isEn: false,
});
assertEqual("AbortError detected as timeout", timeoutResMr.isTimeout, true);
assertEqual("MR slow-search message matches helper", timeoutResMr.message, getSlowSearchMessage(false));
assertEqual("AbortError preserves local results", timeoutResMr.results.length, 2);

const emptyApiEn = resolveEmptyApiUrlState(true);
assertEqual("empty apiUrl resets isSearching", emptyApiEn.isSearching, false);
assertEqual("empty apiUrl sets EN slow-search message", emptyApiEn.searchError, getSlowSearchMessage(true));
const emptyApiMr = resolveEmptyApiUrlState(false);
assertEqual("empty apiUrl MR resets isSearching", emptyApiMr.isSearching, false);
assertEqual("empty apiUrl sets MR slow-search message", emptyApiMr.searchError, getSlowSearchMessage(false));

// ════════════════════════════════════════════════════════════════════════
// 11. getServerWaitMessage (Advisory & Alerts neutral wait message)
// ════════════════════════════════════════════════════════════════════════
console.log("\n[ getServerWaitMessage ]");

const waitEn = getServerWaitMessage(true);
const waitMr = getServerWaitMessage(false);
assertEqual("wait EN exact", waitEn, "Server is slow right now. Please try again in a minute.");
assertEqual("wait MR exact", waitMr, "सर्व्हर सध्या धीमा आहे. कृपया एका मिनिटानंतर पुन्हा प्रयत्न करा.");
assert("wait EN does not mention Local results", !waitEn.includes("Local results"));
assert("wait MR does not mention Local results", !waitMr.includes("Local results") && !waitMr.includes("स्थानिक निकाल"));

// ════════════════════════════════════════════════════════════════════════
// 12. resolveAdviceStatus (AI Advice & Alerts loading/failed/loaded states)
// ════════════════════════════════════════════════════════════════════════
console.log("\n[ resolveAdviceStatus ]");

const adviceIdle = resolveAdviceStatus("idle");
assertEqual("idle hides Offline badge", adviceIdle.showOfflineBadge, false);
assertEqual("idle hides Retry", adviceIdle.showRetry, false);
assertEqual("idle enables fetch button", adviceIdle.isFetchButtonDisabled, false);

const adviceLoading = resolveAdviceStatus("loading");
assertEqual("loading hides Offline badge", adviceLoading.showOfflineBadge, false);
assertEqual("loading hides Retry", adviceLoading.showRetry, false);
assertEqual("loading disables fetch button", adviceLoading.isFetchButtonDisabled, true);

const adviceFailed = resolveAdviceStatus("failed");
assertEqual("failed shows Offline badge", adviceFailed.showOfflineBadge, true);
assertEqual("failed shows Retry", adviceFailed.showRetry, true);
assertEqual("failed enables fetch button for retry", adviceFailed.isFetchButtonDisabled, false);

const adviceLoaded = resolveAdviceStatus("loaded");
assertEqual("loaded hides Offline badge", adviceLoaded.showOfflineBadge, false);
assertEqual("loaded hides Retry", adviceLoaded.showRetry, false);
assertEqual("loaded enables fetch button", adviceLoaded.isFetchButtonDisabled, false);

// ════════════════════════════════════════════════════════════════════════
// SUMMARY
// ════════════════════════════════════════════════════════════════════════
console.log(`\n${"═".repeat(60)}`);
console.log(`Total: ${passed + failed}  |  PASS: ${passed}  |  FAIL: ${failed}`);
if (failed > 0) {
  console.error("\n❌  Some tests FAILED.");
  process.exit(1);
} else {
  console.log("\n✅  All tests PASSED.");
  process.exit(0);
}
