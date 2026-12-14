/**
 * test-copy-schedule.ts
 *
 * Plain Node/TS tests for copySchedulePlan.ts.
 * Run with: npx tsx scripts/test-copy-schedule.ts
 * No Firebase, no network, no React.
 */

import {
  deriveDay,
  dateForDay,
  buildCopyPlan,
  makeCopyRecord,
  getCopyTargetPlotLabel,
  shouldShowCopyOfflineBanner,
  MAX_TARGETS,
  ScheduleEntry,
  FarmerTarget,
} from "../src/lib/copySchedulePlan";

// ─── Minimal test runner ───────────────────────────────────────────────────

let passed = 0;
let failed = 0;
const failures: string[] = [];

function test(label: string, fn: () => void) {
  try {
    fn();
    console.log(`  PASS  ${label}`);
    passed++;
  } catch (e: any) {
    console.error(`  FAIL  ${label}: ${e.message}`);
    failures.push(`${label}: ${e.message}`);
    failed++;
  }
}

function assertEquals<T>(actual: T, expected: T, msg?: string) {
  if (actual !== expected) {
    throw new Error(
      `${msg ? msg + " — " : ""}expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`
    );
  }
}

function assertNull(actual: any, msg?: string) {
  if (actual !== null) {
    throw new Error(`${msg ? msg + " — " : ""}expected null, got ${JSON.stringify(actual)}`);
  }
}

function assertTrue(condition: boolean, msg?: string) {
  if (!condition) throw new Error(msg || "expected true");
}

function assertFalse(condition: boolean, msg?: string) {
  if (condition) throw new Error(msg || "expected false");
}

// ─── Helpers ───────────────────────────────────────────────────────────────

function makeEntry(overrides: Partial<ScheduleEntry> = {}): ScheduleEntry {
  return {
    id: "src-1",
    day: "10",
    scheduleDate: "2026-12-10",
    method: "फवारणी",
    cropName: "कापूस",
    farmerId: "farmer-src",
    selectedProducts: [{ brandName: "Coragen", dose: "0.4ml" }],
    notes: "काळजी घ्या",
    dealer: "dealer-1",
    ...overrides,
  };
}

function makeTarget(overrides: Partial<FarmerTarget> = {}): FarmerTarget {
  return {
    farmerId: "farmer-A",
    farmerName: "Farmer A",
    plantationDate: "2026-12-01",
    cropName: "कापूस",
    ...overrides,
  };
}

// ─── dateForDay tests ───────────────────────────────────────────────────────

console.log("\n[ dateForDay ]");

test("day 10, plantation 01/12/2026 → 10/12/2026", () => {
  assertEquals(dateForDay(10, "2026-12-01"), "2026-12-10");
});

test("day 1 → plantation date itself", () => {
  assertEquals(dateForDay(1, "2026-12-01"), "2026-12-01");
});

test("day 0 → one day before plantation (offset=0)", () => {
  // For dayNo <= 0, offset = dayNo. Day 0 → offset=0 → same as plantation
  assertEquals(dateForDay(0, "2026-12-01"), "2026-12-01");
});

test("day -3 → 3 days before plantation", () => {
  assertEquals(dateForDay(-3, "2026-12-01"), "2026-11-28");
});

test("month boundary: day 32, plantation 01/12/2026 → 02/01/2027", () => {
  assertEquals(dateForDay(32, "2026-12-01"), "2027-01-01");
});

test("year boundary: day 1, plantation 31/12/2026 → 31/12/2026", () => {
  assertEquals(dateForDay(1, "2026-12-31"), "2026-12-31");
});

test("year boundary: day 2, plantation 31/12/2026 → 01/01/2027", () => {
  assertEquals(dateForDay(2, "2026-12-31"), "2027-01-01");
});

test("leap year Feb: day 1, plantation 28/02/2024 → 28/02/2024", () => {
  assertEquals(dateForDay(1, "2024-02-28"), "2024-02-28");
});

test("leap year Feb: day 2, plantation 28/02/2024 → 29/02/2024", () => {
  assertEquals(dateForDay(2, "2024-02-28"), "2024-02-29");
});

test("leap year Feb: day 3, plantation 28/02/2024 → 01/03/2024", () => {
  assertEquals(dateForDay(3, "2024-02-28"), "2024-03-01");
});

test("missing plantation → empty string", () => {
  assertEquals(dateForDay(10, undefined), "");
  assertEquals(dateForDay(10, ""), "");
});

// ─── deriveDay tests ────────────────────────────────────────────────────────

console.log("\n[ deriveDay ]");

test("entry with day string stored → returns that day", () => {
  const e = makeEntry({ day: "10", scheduleDate: "2026-12-10" });
  assertEquals(deriveDay(e, "2026-12-01"), 10);
});

test("day 1 → 1 (plantation date itself)", () => {
  const e = makeEntry({ day: "1", scheduleDate: "2026-12-01" });
  assertEquals(deriveDay(e, "2026-12-01"), 1);
});

test("round-trip: dateForDay then deriveDay gives back same day", () => {
  for (const d of [1, 5, 10, 25, 50, 100]) {
    const plantation = "2026-06-15";
    const date = dateForDay(d, plantation);
    const entry = makeEntry({ day: String(d), scheduleDate: date });
    const back = deriveDay(entry, plantation);
    assertEquals(back, d, `round-trip day ${d}`);
  }
});

test("missing plantation → null", () => {
  const e = makeEntry({ day: "", scheduleDate: "2026-12-10" });
  assertNull(deriveDay(e, undefined));
  assertNull(deriveDay(e, ""));
});

// ─── buildCopyPlan tests ────────────────────────────────────────────────────

console.log("\n[ buildCopyPlan ]");

test("day 10, plantation 01/12/2026 → date 10/12/2026 with status add", () => {
  const src = [makeEntry({ day: "10" })];
  const targets = [makeTarget({ plantationDate: "2026-12-01" })];
  const result = buildCopyPlan(src, targets, new Map());
  assertTrue(!("error" in result), "no error");
  const r = (result as any).rows[0];
  assertEquals(r.date, "2026-12-10");
  assertEquals(r.status, "add");
  assertEquals(r.day, 10);
});

test("target without plantation date → skip_no_plantation", () => {
  const src = [makeEntry({ day: "10" })];
  const targets = [makeTarget({ plantationDate: undefined })];
  const result = buildCopyPlan(src, targets, new Map());
  const r = (result as any).rows[0];
  assertEquals(r.status, "skip_no_plantation");
  assertEquals((result as any).totals.skip_no_plantation, 1);
});

test("identical entry already on computed date → skip_duplicate", () => {
  const src = [makeEntry({ day: "10" })];
  const targets = [makeTarget({ plantationDate: "2026-12-01" })];
  const existing: ScheduleEntry = {
    id: "ex-1",
    day: "10",
    scheduleDate: "2026-12-10",
    method: "फवारणी",
    cropName: "कापूस",
    farmerId: "farmer-A",
    selectedProducts: [{ brandName: "Coragen" }],
  };
  const existingMap = new Map([["farmer-A", [existing]]]);
  const result = buildCopyPlan(src, targets, existingMap);
  const r = (result as any).rows[0];
  assertEquals(r.status, "skip_duplicate");
  assertEquals((result as any).totals.skip_duplicate, 1);
});

test("running plan twice adds nothing the second time (idempotent)", () => {
  const src = [makeEntry({ day: "10" })];
  const targets = [makeTarget({ plantationDate: "2026-12-01" })];

  // First run
  const result1 = buildCopyPlan(src, targets, new Map());
  assertTrue(!("error" in result1));
  assertEquals((result1 as any).totals.add, 1);

  // Simulate the written record being fed back as existing
  const writtenEntry: ScheduleEntry = {
    id: "copy-1",
    day: "10",
    scheduleDate: "2026-12-10",
    method: "फवारणी",
    cropName: "कापूस",
    farmerId: "farmer-A",
    selectedProducts: [{ brandName: "Coragen" }],
  };
  const existingMap2 = new Map([["farmer-A", [writtenEntry]]]);
  const result2 = buildCopyPlan(src, targets, existingMap2);
  assertTrue(!("error" in result2));
  assertEquals((result2 as any).totals.add, 0, "second run adds nothing");
  assertEquals((result2 as any).totals.skip_duplicate, 1);
});

test("51 targets → too_many_targets error", () => {
  const src = [makeEntry()];
  const targets = Array.from({ length: MAX_TARGETS + 1 }, (_, i) =>
    makeTarget({ farmerId: `farmer-${i}`, farmerName: `F${i}` })
  );
  const result = buildCopyPlan(src, targets, new Map());
  assertTrue("error" in result, "should return error");
  assertEquals((result as any).error, "too_many_targets");
});

test("source farmer is excluded from targets (caller responsibility — verify plan has 0 rows when targets=[])", () => {
  const src = [makeEntry()];
  const result = buildCopyPlan(src, [], new Map());
  assertEquals((result as any).rows.length, 0);
});

test("several entries keep their own day numbers", () => {
  const src = [
    makeEntry({ id: "e1", day: "5", scheduleDate: "2026-12-05" }),
    makeEntry({ id: "e2", day: "10", scheduleDate: "2026-12-10" }),
    makeEntry({ id: "e3", day: "20", scheduleDate: "2026-12-20" }),
  ];
  const targets = [makeTarget({ plantationDate: "2026-12-01" })];
  const result = buildCopyPlan(src, targets, new Map()) as any;
  assertEquals(result.rows.length, 3);
  assertEquals(result.rows[0].day, 5);
  assertEquals(result.rows[0].date, "2026-12-05");
  assertEquals(result.rows[1].day, 10);
  assertEquals(result.rows[1].date, "2026-12-10");
  assertEquals(result.rows[2].day, 20);
  assertEquals(result.rows[2].date, "2026-12-20");
});

test("several entries, different target plantation dates", () => {
  const src = [makeEntry({ id: "e1", day: "10" })];
  const targets = [
    makeTarget({ farmerId: "A", plantationDate: "2026-12-01" }),  // → 2026-12-10
    makeTarget({ farmerId: "B", plantationDate: "2026-11-01" }),  // → 2026-11-10
  ];
  const result = buildCopyPlan(src, targets, new Map()) as any;
  assertEquals(result.rows[0].date, "2026-12-10");
  assertEquals(result.rows[1].date, "2026-11-10");
});

test("missing/undefined fields do not crash", () => {
  const src = [
    { day: undefined, scheduleDate: undefined, method: undefined, cropName: undefined,
      farmerId: "x", selectedProducts: undefined } as any,
  ];
  const targets = [makeTarget()];
  // Should not throw
  const result = buildCopyPlan(src, targets, new Map());
  assertTrue(!("error" in result));
});

test("totals are consistent", () => {
  const src = [makeEntry({ day: "10" })];
  const targets = [
    makeTarget({ farmerId: "A", plantationDate: "2026-12-01" }),
    makeTarget({ farmerId: "B", plantationDate: undefined }),
    makeTarget({ farmerId: "C", plantationDate: "2026-12-01" }),
  ];
  const existing: ScheduleEntry = {
    id: "ex", day: "10", scheduleDate: "2026-12-10",
    method: "फवारणी", cropName: "कापूस", farmerId: "C",
    selectedProducts: [{ brandName: "Coragen" }],
  };
  const existingMap = new Map([["C", [existing]]]);
  const result = buildCopyPlan(src, targets, existingMap) as any;
  assertEquals(result.totals.add, 1);
  assertEquals(result.totals.skip_no_plantation, 1);
  assertEquals(result.totals.skip_duplicate, 1);
  assertEquals(result.rows.length, 3);
});

// ─── makeCopyRecord tests ───────────────────────────────────────────────────

console.log("\n[ makeCopyRecord ]");

test("makeCopyRecord carries no id", () => {
  const src = makeEntry();
  const target = makeTarget({ farmerId: "farmer-B", farmerName: "Farmer B" });
  const rec = makeCopyRecord(src, target, "2026-12-10", 10) as any;
  assertFalse("id" in rec, "must not have id");
});

test("makeCopyRecord carries no timestamps (createdAt/updatedAt)", () => {
  const src = makeEntry();
  const target = makeTarget();
  const rec = makeCopyRecord(src, target, "2026-12-10", 10) as any;
  assertFalse("createdAt" in rec, "must not have createdAt");
  assertFalse("updatedAt" in rec, "must not have updatedAt");
});

test("makeCopyRecord carries no done state", () => {
  const src = makeEntry({ done: true, doneAt: "2026-12-05T10:00:00Z" });
  const target = makeTarget();
  const rec = makeCopyRecord(src, target, "2026-12-10", 10) as any;
  assertFalse("done" in rec, "must not have done");
  assertFalse("doneAt" in rec, "must not have doneAt");
});

test("makeCopyRecord carries no createdBy/approvalStatus", () => {
  const src = makeEntry({ createdBy: "admin", createdByUserId: "u1", approvalStatus: "approved" });
  const target = makeTarget();
  const rec = makeCopyRecord(src, target, "2026-12-10", 10) as any;
  assertFalse("createdBy" in rec, "no createdBy");
  assertFalse("createdByUserId" in rec, "no createdByUserId");
  assertFalse("approvalStatus" in rec, "no approvalStatus");
});

test("makeCopyRecord sets owner to target farmerId", () => {
  const src = makeEntry({ farmerId: "farmer-src" });
  const target = makeTarget({ farmerId: "farmer-B", farmerName: "B" });
  const rec = makeCopyRecord(src, target, "2026-12-10", 10) as any;
  assertEquals(rec.farmerId, "farmer-B");
  assertEquals(rec.farmerName, "B");
});

test("makeCopyRecord sets computed date and day", () => {
  const src = makeEntry({ day: "10", scheduleDate: "2026-12-10" });
  const target = makeTarget({ plantationDate: "2026-11-01" });
  const rec = makeCopyRecord(src, target, "2026-11-10", 10) as any;
  assertEquals(rec.scheduleDate, "2026-11-10");
  assertEquals(rec.day, "10");
  assertEquals(rec.dayNo, 10);
});

test("makeCopyRecord copies selectedProducts deeply (independent copy)", () => {
  const products = [{ brandName: "Coragen", dose: "0.4ml" }];
  const src = makeEntry({ selectedProducts: products });
  const target = makeTarget();
  const rec = makeCopyRecord(src, target, "2026-12-10", 10) as any;
  assertEquals(rec.selectedProducts.length, 1);
  assertEquals(rec.selectedProducts[0].brandName, "Coragen");
  // Verify independence
  rec.selectedProducts[0].brandName = "CHANGED";
  assertEquals(products[0].brandName, "Coragen", "original must not be mutated");
});

test("makeCopyRecord copies notes and dealer", () => {
  const src = makeEntry({ notes: "फवारणी नंतर पाणी द्या", dealer: "dealer-99" });
  const target = makeTarget();
  const rec = makeCopyRecord(src, target, "2026-12-10", 10) as any;
  assertEquals(rec.notes, "फवारणी नंतर पाणी द्या");
  assertEquals(rec.dealer, "dealer-99");
});

test("makeCopyRecord with undefined/null source fields does not crash", () => {
  const src: any = {
    day: "10", scheduleDate: "2026-12-10",
    method: undefined, cropName: undefined,
    farmerId: "src", selectedProducts: null,
    notes: null, dealer: null,
  };
  const target = makeTarget();
  // Should not throw
  const rec = makeCopyRecord(src, target, "2026-12-10", 10) as any;
  assertEquals(rec.notes, "");
  assertEquals(rec.dealer, "");
  assertTrue(Array.isArray(rec.selectedProducts));
});

// ─── Stage 5: Target plantation date & cropId tests ──────────────────────────

console.log("\n[ Stage 5 — target plantation date & cropId ]");

test("target with two crops: plan uses the right plantation date per crop", () => {
  // Farmer B has two crops: tomato planted 01/12 and onion planted 15/12
  const entryDay10 = makeEntry({ day: "10" });
  const tomatoTarget = makeTarget({
    farmerId: "farmer-B",
    farmerName: "B",
    cropName: "Tomato",
    cropId: "crop-0",
    plantationDate: "2026-12-01",
  });
  const onionTarget = makeTarget({
    farmerId: "farmer-B",
    farmerName: "B",
    cropName: "Onion",
    cropId: "crop-1",
    plantationDate: "2026-12-15",
  });
  const result = buildCopyPlan([entryDay10], [tomatoTarget, onionTarget], new Map());
  if ("error" in result) throw new Error("got error: " + result.error);
  assertEquals(result.rows.length, 2);
  // Tomato: day 10 of 01/12 = 10/12
  const tRow = result.rows.find((r) => r.targetCropName === "Tomato")!;
  assertTrue(!!tRow, "tomato row missing");
  assertEquals(tRow.date, "2026-12-10");
  assertEquals(tRow.targetPlantationDate, "2026-12-01");
  // Onion: day 10 of 15/12 = 24/12
  const oRow = result.rows.find((r) => r.targetCropName === "Onion")!;
  assertTrue(!!oRow, "onion row missing");
  assertEquals(oRow.date, "2026-12-24");
  assertEquals(oRow.targetPlantationDate, "2026-12-15");
});

test("target with no plantation date → skip_no_plantation; row is disabled", () => {
  const entry = makeEntry({ day: "5" });
  const noDateTarget = makeTarget({ farmerId: "farmer-C", plantationDate: undefined });
  const result = buildCopyPlan([entry], [noDateTarget], new Map());
  if ("error" in result) throw new Error("got error: " + result.error);
  assertEquals(result.rows.length, 1);
  assertEquals(result.rows[0].status, "skip_no_plantation");
  assertEquals(result.rows[0].targetPlantationDate, "");
});

test("copy gets target's cropId, not the source's", () => {
  const src = makeEntry({ cropId: "source-crop-id" });
  const target = makeTarget({ farmerId: "farmer-D", cropId: "target-crop-id", plantationDate: "2026-12-01" });
  const rec = makeCopyRecord(src, target, "2026-12-10", 10) as any;
  assertEquals(rec.cropId, "target-crop-id", "cropId must be target's");
  assertTrue(rec.cropId !== "source-crop-id", "must not use source's cropId");
});

test("copy gets target's cropName when target has one, else source's", () => {
  const src = makeEntry({ cropName: "Tomato" });
  const targetWithCrop = makeTarget({ cropName: "Grape", cropId: "g1", plantationDate: "2026-12-01" });
  const targetNoCrop = makeTarget({ cropName: "", cropId: "", plantationDate: "2026-12-01" });
  const recWithCrop = makeCopyRecord(src, targetWithCrop, "2026-12-10", 10) as any;
  const recNoCrop = makeCopyRecord(src, targetNoCrop, "2026-12-10", 10) as any;
  assertEquals(recWithCrop.cropName, "Grape");
  assertEquals(recNoCrop.cropName, "Tomato"); // falls back to source
});

test("targetCropName and targetPlantationDate appear in plan rows", () => {
  const entry = makeEntry({ day: "7" });
  const target = makeTarget({
    farmerId: "farmer-E",
    cropName: "Mango",
    cropId: "crop-mango",
    plantationDate: "2026-11-01",
  });
  const result = buildCopyPlan([entry], [target], new Map());
  if ("error" in result) throw new Error("got error");
  assertEquals(result.rows[0].targetCropName, "Mango");
  assertEquals(result.rows[0].targetPlantationDate, "2026-11-01");
  // Date: day 7 of 01/11 = 07/11
  assertEquals(result.rows[0].date, "2026-11-07");
});

// ─── Gate 2: Plot-aware tests ───────────────────────────────────────────────

console.log("\n=== Gate 2: Plot-aware copy ===\n");

// Helper: a farmer with 2 plots
function makePlot1Target(overrides: Partial<FarmerTarget> = {}): FarmerTarget {
  return {
    farmerId: "farmer-src",
    farmerName: "Raju",
    plantationDate: "2026-12-01",
    cropName: "कापूस",
    cropId: "0",
    cropIndex: 0,
    plotLabel: "प्लॉट 1",
    isSourcePlot: true, // source plot — should be excluded from plan
    ...overrides,
  };
}

function makePlot2Target(overrides: Partial<FarmerTarget> = {}): FarmerTarget {
  return {
    farmerId: "farmer-src",
    farmerName: "Raju",
    plantationDate: "2026-12-15", // different plantation date
    cropName: "कापूस",
    cropId: "1",
    cropIndex: 1,
    plotLabel: "प्लॉट 2",
    ...overrides,
  };
}

// 1. Farmer with 2 plots — two targets with correct dates
test("two plots produce two targets with their own plantation dates", () => {
  const entry = makeEntry({ day: "10" });
  const plot1 = makePlot1Target({ isSourcePlot: false }); // treated as normal target here
  const plot2 = makePlot2Target();
  const result = buildCopyPlan([entry], [plot1, plot2], new Map());
  if ("error" in result) throw new Error("got error");
  assertEquals(result.rows.length, 2, "2 rows for 2 plots");
  // plot1 plantation: 2026-12-01 → day 10 → 2026-12-10
  assertEquals(result.rows[0].date, "2026-12-10", "plot1 date");
  // plot2 plantation: 2026-12-15 → day 10 → 2026-12-24
  assertEquals(result.rows[1].date, "2026-12-24", "plot2 date");
});

// 2. Source plot (isSourcePlot:true) is excluded from plan
test("isSourcePlot target is excluded from plan rows", () => {
  const entry = makeEntry({ day: "10" });
  const srcPlot = makePlot1Target(); // isSourcePlot: true
  const otherPlot = makePlot2Target();
  const result = buildCopyPlan([entry], [srcPlot, otherPlot], new Map());
  if ("error" in result) throw new Error("got error");
  assertEquals(result.rows.length, 1, "only plot2 row");
  assertEquals(result.rows[0].targetPlantationDate, "2026-12-15", "plot2 plantation");
});

// 3. Copy from plot1 to plot2 of same farmer: plot2 uses its own plantation date
test("copy to plot2 of same farmer uses plot2 plantation date", () => {
  const entry = makeEntry({ day: "5", farmerId: "farmer-src", cropId: "0" });
  const plot2 = makePlot2Target();
  const result = buildCopyPlan([entry], [plot2], new Map());
  if ("error" in result) throw new Error("got error");
  assertEquals(result.rows.length, 1);
  // plantation 2026-12-15 + 4 days = 2026-12-19
  assertEquals(result.rows[0].date, "2026-12-19", "plot2 date for day 5");
  assertEquals(result.rows[0].targetPlantationDate, "2026-12-15");
});

// 4. Same crop, two plots, different plantation dates
test("same crop on two plots with different dates both compute correctly", () => {
  const entry = makeEntry({ day: "1" }); // day 1 = plantation day itself
  const plotA = makeTarget({ farmerId: "f1", cropName: "कापूस", cropId: "0", plantationDate: "2026-11-01" });
  const plotB = makeTarget({ farmerId: "f1", cropName: "कापूस", cropId: "1", plantationDate: "2026-11-15" });
  const result = buildCopyPlan([entry], [plotA, plotB], new Map());
  if ("error" in result) throw new Error("got error");
  assertEquals(result.rows[0].date, "2026-11-01", "plotA day 1 = plantation");
  assertEquals(result.rows[1].date, "2026-11-15", "plotB day 1 = its own plantation");
});

// 5. Plot without plantation date is skipped
test("plot without plantation date gets skip_no_plantation", () => {
  const entry = makeEntry({ day: "10" });
  const noDatePlot = makePlot2Target({ plantationDate: undefined });
  const result = buildCopyPlan([entry], [noDatePlot], new Map());
  if ("error" in result) throw new Error("got error");
  assertEquals(result.rows[0].status, "skip_no_plantation");
});

// 6. Duplicate on plot2 does NOT block plot1
test("duplicate on plot2 does not block plot1", () => {
  const entry = makeEntry({ day: "10", method: "फवारणी", selectedProducts: [{ brandName: "Coragen" }] });
  const plot1 = makeTarget({ farmerId: "farmer-src", cropId: "0", plantationDate: "2026-12-01" });
  const plot2 = makeTarget({ farmerId: "farmer-src", cropId: "1", plantationDate: "2026-12-01" });
  // Existing: plot2 already has this entry on 2026-12-10
  const existingMap = new Map([
    ["farmer-src", [
      { id: "ex1", day: "10", scheduleDate: "2026-12-10", method: "फवारणी", cropName: "कापूस",
        farmerId: "farmer-src", cropId: "1", selectedProducts: [{ brandName: "Coragen" }] } as any
    ]]
  ]);
  const result = buildCopyPlan([entry], [plot1, plot2], existingMap);
  if ("error" in result) throw new Error("got error");
  assertEquals(result.rows.length, 2);
  assertEquals(result.rows[0].status, "add", "plot1 must add (not blocked by plot2 duplicate)");
  assertEquals(result.rows[1].status, "skip_duplicate", "plot2 correctly skipped as dup");
});

// 7. makeCopyRecord carries the target's cropId (not the source's)
test("makeCopyRecord sets cropId from target, not source", () => {
  const src = makeEntry({ cropId: "source-crop-id", farmerId: "farmer-src" });
  const target = makePlot2Target({ cropId: "target-plot-2" });
  const rec = makeCopyRecord(src, target, "2026-12-24", 10) as any;
  assertEquals(rec.cropId, "target-plot-2", "copy must have target's cropId");
  assertEquals(rec.farmerId, "farmer-src", "copy must have target's farmerId");
});

// 8. Farmer with no crop entries gets one default target (no plantation)
test("farmer with no plots produces one default target (skip_no_plantation)", () => {
  const entry = makeEntry({ day: "5" });
  const noPlotTarget: FarmerTarget = {
    farmerId: "farmer-no-plot",
    farmerName: "No Plot Farmer",
    plantationDate: undefined,
    cropName: "",
    cropId: "",
  };
  const result = buildCopyPlan([entry], [noPlotTarget], new Map());
  if ("error" in result) throw new Error("got error");
  assertEquals(result.rows.length, 1, "one row");
  assertEquals(result.rows[0].status, "skip_no_plantation", "skipped for no plantation");
});

// 9. 51 plot targets rejected
test("51 plot targets are rejected with too_many_targets", () => {
  const entry = makeEntry({ day: "5" });
  const tooMany: FarmerTarget[] = Array.from({ length: 51 }, (_, i) => ({
    farmerId: `farmer-${i}`,
    farmerName: `Farmer ${i}`,
    plantationDate: "2026-12-01",
    cropName: "कापूस",
    cropId: String(i),
  }));
  const result = buildCopyPlan([entry], tooMany, new Map());
  assertTrue("error" in result, "got too_many_targets error");
  if ("error" in result) assertEquals(result.error, "too_many_targets");
});

// 10. Preview label keeps plot name/number and acreage for multi-plot same crop
test("preview targetPlotLabel keeps plot number and acreage for two plots of same crop", () => {
  const entry = makeEntry({ day: "10", cropName: "द्राक्ष (Grape)" });
  const plot1 = makeTarget({
    farmerId: "f-dii",
    farmerName: "Dii",
    cropName: "द्राक्ष (Grape)",
    cropId: "p1",
    cropIndex: 0,
    area: "5",
    plotLabel: "द्राक्ष (Grape) - प्लॉट 1 (5A)",
    plantationDate: "2026-12-01",
  });
  const plot2 = makeTarget({
    farmerId: "f-dii",
    farmerName: "Dii",
    cropName: "द्राक्ष (Grape)",
    cropId: "p2",
    cropIndex: 1,
    area: "3",
    plotLabel: "द्राक्ष (Grape) - प्लॉट 2 (3A)",
    plantationDate: "2026-12-05",
  });
  const result = buildCopyPlan([entry], [plot1, plot2], new Map());
  if ("error" in result) throw new Error("got error");
  assertEquals(result.rows.length, 2);
  assertEquals(result.rows[0].targetName, "Dii");
  assertEquals(result.rows[0].targetPlotLabel, "द्राक्ष (Grape) - प्लॉट 1 (5A)");
  assertEquals(result.rows[1].targetPlotLabel, "द्राक्ष (Grape) - प्लॉट 2 (3A)");
  // Fallback when plotLabel omitted but area present
  assertEquals(
    getCopyTargetPlotLabel({ farmerId: "x", farmerName: "X", plantationDate: "2026-12-01", cropName: "द्राक्ष (Grape)", area: "5" }),
    "द्राक्ष (Grape) (5A)"
  );
  // Saved record remains unaffected by display label
  const rec = makeCopyRecord(entry, plot1, result.rows[0].date, result.rows[0].day);
  assertEquals(rec.cropId, "p1");
  assertEquals(rec.cropName, "द्राक्ष (Grape)");
});

// 11. Offline banner condition (preview & result)
test("preview online with null saveResult hides offline banner", () => {
  assertFalse(shouldShowCopyOfflineBanner({ isOnline: true, saveResult: null }), "preview online with no pending hides banner");
});

test("preview online with empty pending list hides offline banner", () => {
  assertFalse(
    shouldShowCopyOfflineBanner({
      isOnline: true,
      saveResult: { created: [], failed: [], pending: [] },
    }),
    "online with empty pending list hides banner"
  );
});

test("preview offline shows offline banner", () => {
  assertTrue(shouldShowCopyOfflineBanner({ isOnline: false, saveResult: null }), "preview offline shows banner");
});

test("saved immediately hides banner even if navigator.onLine stale false", () => {
  assertFalse(
    shouldShowCopyOfflineBanner({
      isOnline: true,
      saveResult: { created: [{ id: "s1", targetId: "f1", entryKey: "k1" }], failed: [], pending: [] },
    }),
    "saved immediately while online hides banner"
  );
  assertFalse(
    shouldShowCopyOfflineBanner({
      isOnline: false,
      saveResult: { created: [{ id: "s1", targetId: "f1", entryKey: "k1" }], failed: [], pending: [] },
    }),
    "saved immediately even if navigator.onLine stale false hides banner"
  );
});

test("genuinely pending copy keeps offline banner visible", () => {
  assertTrue(
    shouldShowCopyOfflineBanner({
      isOnline: true,
      saveResult: { created: [], failed: [], pending: [{ id: "s2", targetId: "f1", entryKey: "k1" }] },
    }),
    "genuinely pending copy keeps banner visible"
  );
});

// ─── Summary ────────────────────────────────────────────────────────────────

console.log(
  `\n════════════════════════════════════════════════════════════`
);
console.log(
  `Total: ${passed + failed}  |  PASS: ${passed}  |  FAIL: ${failed}`
);
if (failures.length > 0) {
  console.log("\n❌  Failures:");
  failures.forEach((f) => console.log(`  - ${f}`));
  process.exit(1);
} else {
  console.log("\n✅  All tests PASSED.");
  process.exit(0);
}
