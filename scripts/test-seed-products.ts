/**
 * test-seed-products.ts
 * Pure-function unit tests for seedProducts.ts (no network, no real Firestore writes).
 * Run: npx tsx scripts/test-seed-products.ts
 */

import {
  SEED_PRODUCTS_ENABLED,
  SEED_FLAG_KEY,
  planSeedProducts,
  buildSeedSlug,
  buildSeedId,
  normalizeProductName,
  normalizeSeedCompany,
  isSeedAllowedUser,
} from "../src/lib/seedProducts";
import { PRESEEDED_PRODUCTS } from "../src/lib/preseeded-products";
import { NEW_PRODUCTS } from "../src/scripts/additional-products";

let pass = 0;
let fail = 0;

function assert(label: string, actual: unknown, expected: unknown): void {
  const ok =
    typeof expected === "object" && expected !== null
      ? JSON.stringify(actual) === JSON.stringify(expected)
      : actual === expected;
  if (ok) {
    console.log(`  PASS  ${label}`);
    pass++;
  } else {
    console.error(`  FAIL  ${label}`);
    console.error(`        expected: ${JSON.stringify(expected)}`);
    console.error(`        actual  : ${JSON.stringify(actual)}`);
    fail++;
  }
}

function assertTrue(label: string, condition: boolean): void {
  if (condition) {
    console.log(`  PASS  ${label}`);
    pass++;
  } else {
    console.error(`  FAIL  ${label} (expected true, got false)`);
    fail++;
  }
}

console.log("\n── Constants & role guards ──");
assert("SEED_PRODUCTS_ENABLED is false", SEED_PRODUCTS_ENABLED, false);
assert("SEED_FLAG_KEY matches", SEED_FLAG_KEY, "vionex_seed_products_v1");
assertTrue("admin type allowed", isSeedAllowedUser({ type: "admin", data: { id: "a1" } }));
assertTrue("user with admin role allowed", isSeedAllowedUser({ type: "user", data: { role: "admin" } }));
assertTrue("user with consultant role allowed", isSeedAllowedUser({ type: "user", data: { role: "consultant" } }));
assert("farmer denied", isSeedAllowedUser({ type: "farmer", data: { id: "f1" } }), false);
assert("sales denied", isSeedAllowedUser({ type: "user", data: { role: "sales" } }), false);
assert("viewer denied", isSeedAllowedUser({ type: "user", data: { role: "viewer" } }), false);
assert("null user denied", isSeedAllowedUser(null), false);

console.log("\n── 1. Empty database creates all valid seeds with stable deterministic ids ──");
const sampleSeeds = [
  { brandName: "Saaf (साफ)", companyName: "UPL", status: "live", doseSpray: "2 gm/L", notes: "Sample note" },
  { brandName: "Coragen (कोराजन)", companyName: "FMC", status: "live", doseSpray: "0.4 ml/L" },
];
const run1 = planSeedProducts([], sampleSeeds);
const run2 = planSeedProducts([], sampleSeeds);
assert("2 items toCreate", run1.toCreate.length, 2);
assert("0 skipped", run1.skipped.length, 0);
assertTrue("all ids start with seed-", run1.toCreate.every((x) => x.id.startsWith("seed-")));
assert("deterministic across runs", run1.toCreate.map((x) => x.id), run2.toCreate.map((x) => x.id));
const { notes: _n, ...expectedFirst } = sampleSeeds[0];
assert("source fields copied verbatim without id or notes", run1.toCreate[0].data, expectedFirst);
assertTrue("seeded document never has a notes field", run1.toCreate.every((x) => !("notes" in x.data)));

console.log("\n── 2. Same id skipped ──");
const existingById = [
  { id: run1.toCreate[0].id, brandName: "Different Label", companyName: "OtherCo" },
];
const resSameId = planSeedProducts(existingById, sampleSeeds);
assert("1 created", resSameId.toCreate.length, 1);
assert("1 skipped", resSameId.skipped.length, 1);
assert("skip reason is same id", resSameId.skipped[0].reason, "same id");

console.log("\n── 3. Same name and company with different case / extra spaces skipped ──");
const existingCaseSpaces = [
  { id: "product-custom-1", brandName: "  SAAF  ", companyName: "  upl  " },
];
const resCaseSpaces = planSeedProducts(existingCaseSpaces, [
  { brandName: "Saaf", companyName: "UPL" },
]);
assert("0 created", resCaseSpaces.toCreate.length, 0);
assert("1 skipped", resCaseSpaces.skipped.length, 1);
assert("reason is same name and company", resCaseSpaces.skipped[0].reason, "same name and company");

console.log("\n── 4. Bracketed Marathi name matches non-bracketed DB entry ──");
assert("normalizeProductName strips brackets", normalizeProductName("Acrisio (ॲक्रिसिओ)"), "acrisio");
const resBracket = planSeedProducts(
  [{ id: "custom-acrisio", brandName: "Acrisio", companyName: "BASF" }],
  [{ brandName: "Acrisio (ॲक्रिसिओ)", companyName: "BASF" }]
);
assert("bracketed seed skipped", resBracket.toCreate.length, 0);
assert("reason is same name and company", resBracket.skipped[0].reason, "same name and company");

console.log("\n── 5. Company variant matches via standardizeCompanyName ──");
assert("BASF India Ltd. == BASF", normalizeSeedCompany("BASF India Ltd."), normalizeSeedCompany("BASF"));
const resCompanyVar = planSeedProducts(
  [{ id: "custom-1", brandName: "Acrisio", companyName: "BASF" }],
  [{ brandName: "Acrisio (ॲक्रिसिओ)", companyName: "BASF India Ltd." }]
);
assert("company variant skipped", resCompanyVar.toCreate.length, 0);
assert("reason is same name and company", resCompanyVar.skipped[0].reason, "same name and company");

console.log("\n── 6. Duplicate inside seed list skipped once ──");
const resSeedDupe = planSeedProducts([], [
  { brandName: "Roundup (राऊंडअप)", companyName: "Bayer", doseSpray: "first" },
  { brandName: "  roundup  ", companyName: "Bayer CropScience Limited", doseSpray: "second" },
]);
assert("first created", resSeedDupe.toCreate.length, 1);
assert("first entry preserved", resSeedDupe.toCreate[0].data.doseSpray, "first");
assert("second skipped", resSeedDupe.skipped.length, 1);
assert("reason is duplicate inside the seed list", resSeedDupe.skipped[0].reason, "duplicate inside the seed list");

console.log("\n── 7. Existing products never returned for update or delete ──");
const existingExtra = [
  { id: "custom-existing-only", brandName: "Farmer Special", companyName: "LocalCo" },
  { id: buildSeedId("Saaf (साफ)", "UPL"), brandName: "Saaf (साफ)", companyName: "UPL" },
];
const resNoMut = planSeedProducts(existingExtra, sampleSeeds);
assert("only return keys are toCreate and skipped", Object.keys(resNoMut).sort(), ["skipped", "toCreate"]);
assertTrue(
  "existing custom product is never in toCreate",
  !resNoMut.toCreate.some((x) => x.id === "custom-existing-only")
);
assertTrue(
  "existing seed id is never in toCreate",
  !resNoMut.toCreate.some((x) => x.id === buildSeedId("Saaf (साफ)", "UPL"))
);

console.log("\n── 8. Missing brandName skipped ──");
const resMissing = planSeedProducts([], [
  { companyName: "UPL" },
  { brandName: "   ", companyName: "FMC" },
  { brandName: "Nativo", companyName: "Bayer" },
]);
assert("1 valid created", resMissing.toCreate.length, 1);
assert("2 missing skipped", resMissing.skipped.length, 2);
assert("first reason missing brandName", resMissing.skipped[0].reason, "missing brandName");
assert("second reason missing brandName", resMissing.skipped[1].reason, "missing brandName");

console.log("\n── 9. Empty input gives empty output ──");
const resEmpty = planSeedProducts([], []);
assert("empty toCreate", resEmpty.toCreate.length, 0);
assert("empty skipped", resEmpty.skipped.length, 0);

console.log("\n── 10. Slug max 60 chars, never empty, preserves Marathi letters ──");
const longSlug = buildSeedSlug(
  "super extra mega long product brand name with lots of words in english",
  "very long agrochemicals corporation india limited"
);
assertTrue(`longSlug <= 60 chars (got ${longSlug.length})`, longSlug.length <= 60 && longSlug.length > 0);
assertTrue("longSlug does not end with hyphen", !longSlug.endsWith("-"));

const emptyNormSlug = buildSeedSlug("", "");
assertTrue("empty slug fallback is non-empty", emptyNormSlug.length > 0);

const marathiSlug = buildSeedSlug("साफ स्पर्श", "यूपीएल");
assertTrue("Marathi letters preserved in slug", /[\u0900-\u097F]/.test(marathiSlug));

console.log("\n── 11. Real combined list (PRESEEDED_PRODUCTS + NEW_PRODUCTS) ──");
const realPlan = planSeedProducts([], [...PRESEEDED_PRODUCTS, ...NEW_PRODUCTS]);
assert("combined input is 105", PRESEEDED_PRODUCTS.length + NEW_PRODUCTS.length, 105);
assert("realPlan.toCreate is 104", realPlan.toCreate.length, 104);
assert("realPlan.skipped is 1 (Roundup duplicate)", realPlan.skipped.length, 1);
assert("real skipped reason", realPlan.skipped[0].reason, "duplicate inside the seed list");

const idSet = new Set(realPlan.toCreate.map((x) => x.id));
assert("no duplicate ids among real toCreate", idSet.size, realPlan.toCreate.length);
assertTrue(
  "every real id starts with seed- and slug is 1..60 chars",
  realPlan.toCreate.every((x) => {
    const slug = x.id.slice("seed-".length);
    return x.id.startsWith("seed-") && slug.length >= 1 && slug.length <= 60;
  })
);
assertTrue(
  "no real toCreate data has id field inside data",
  realPlan.toCreate.every((x) => !("id" in x.data))
);
assertTrue(
  "no real toCreate data has notes field",
  realPlan.toCreate.every((x) => !("notes" in x.data))
);

console.log("\n" + "═".repeat(60));
console.log(`Total: ${pass + fail}  |  PASS: ${pass}  |  FAIL: ${fail}`);
if (fail > 0) {
  console.error("\n❌  Some tests FAILED.");
  process.exit(1);
} else {
  console.log("\n✅  All tests PASSED.");
}
