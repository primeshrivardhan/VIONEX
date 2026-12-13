/**
 * test-copy-save-loop.ts
 *
 * Pure tests for the save-loop logic (timeout race, error handling, offline).
 * No Firebase import. Uses injected fake saveItem / deleteItem.
 * Uses a short injected timeout so tests do NOT wait 8 seconds.
 *
 * Run: npx tsx scripts/test-copy-save-loop.ts
 */

// ─── Minimal types (copied inline — no src/ imports that pull Firebase) ───────

interface CopySaveCreated { id: string; targetId: string; entryKey: string; }
interface CopySaveFailed  { targetId: string; entryKey: string; reason: string; }
interface CopySavePending { id: string; targetId: string; entryKey: string; }
interface CopySaveResult {
  created:  CopySaveCreated[];
  failed:   CopySaveFailed[];
  pending:  CopySavePending[];
}

// ─── Extracted save loop (mirrors onSaveCopy in App.tsx exactly, but injected) ─

async function runSaveLoop(
  records: Array<{ farmerId: string; _entryKey: string; [k: string]: any }>,
  fakeSaveItem: (id: string, data: any) => Promise<string>,
  options: {
    isOffline?: boolean;
    timeoutMs?: number;             // injected — default 8000ms in prod
    onProgress?: (done: number, total: number) => void;
  } = {}
): Promise<CopySaveResult> {
  const { isOffline = false, timeoutMs = 8000, onProgress } = options;
  const result: CopySaveResult = { created: [], failed: [], pending: [] };

  for (let i = 0; i < records.length; i++) {
    const rec = records[i];
    const uniqueId = `schedule-test-${i}`;
    const targetId: string = rec.farmerId || "";
    const entryKey: string = rec._entryKey || "";

    try {
      const TIMEOUT = Symbol("timeout");
      const effectiveTimeout = isOffline ? 300 : timeoutMs;

      const raceResult = await Promise.race([
        fakeSaveItem(uniqueId, rec).then((id) => ({ id: id || uniqueId })),
        new Promise<typeof TIMEOUT>((resolve) =>
          setTimeout(() => resolve(TIMEOUT), effectiveTimeout)
        ),
      ]);

      if (raceResult === TIMEOUT) {
        result.pending.push({ id: uniqueId, targetId, entryKey });
      } else {
        result.created.push({ id: (raceResult as { id: string }).id, targetId, entryKey });
      }
    } catch (err: any) {
      result.failed.push({ targetId, entryKey, reason: err?.message || "Unknown" });
    }

    onProgress?.(i + 1, records.length);
  }

  return result;
}

// ─── Extracted undo loop (mirrors handleUndo in CopyScheduleModal) ───────────

async function runUndoLoop(
  ids: string[],
  fakeDeleteItem: (id: string) => Promise<void>,
  timeoutMs = 8000
): Promise<{ removed: number; failed: number }> {
  let removed = 0;
  let failed = 0;

  for (const id of ids) {
    try {
      const TIMEOUT = Symbol("timeout");
      const race = await Promise.race([
        fakeDeleteItem(id).then(() => "ok"),
        new Promise<typeof TIMEOUT>((resolve) => setTimeout(() => resolve(TIMEOUT), timeoutMs)),
      ]);
      // Both ok and TIMEOUT count as removed (queued if TIMEOUT)
      void race;
      removed++;
    } catch {
      failed++;
    }
  }

  return { removed, failed };
}

// ─── Test harness ─────────────────────────────────────────────────────────────

type TestFn = () => Promise<void>;
const tests: Array<{ name: string; fn: TestFn }> = [];
let pass = 0;
let fail = 0;

function test(name: string, fn: TestFn) {
  tests.push({ name, fn });
}

function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(`ASSERT: ${msg}`);
}

async function runAll() {
  for (const t of tests) {
    try {
      await t.fn();
      console.log(`  PASS  ${t.name}`);
      pass++;
    } catch (e: any) {
      console.log(`  FAIL  ${t.name}`);
      console.log(`        ${e.message}`);
      fail++;
    }
  }
}

// ─── Records fixture ─────────────────────────────────────────────────────────

const makeRecs = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    farmerId: `farmer-${i}`,
    _entryKey: `entry-${i}`,
    day: "10",
    scheduleDate: "2026-12-10",
    cropName: "Tomato",
    method: "Spray",
    selectedProducts: [],
  }));

// ─── SAVE LOOP TESTS ─────────────────────────────────────────────────────────

console.log("\n[ save loop — all succeed ]");
test("all 3 records succeed", async () => {
  const fake = async (id: string) => id;   // succeeds immediately
  const result = await runSaveLoop(makeRecs(3), fake, { timeoutMs: 500 });
  assert(result.created.length === 3, `created=${result.created.length}`);
  assert(result.failed.length === 0,  `failed=${result.failed.length}`);
  assert(result.pending.length === 0, `pending=${result.pending.length}`);
});

test("progress callback fires for each record", async () => {
  const fake = async (id: string) => id;
  const calls: Array<[number, number]> = [];
  await runSaveLoop(makeRecs(3), fake, {
    timeoutMs: 500,
    onProgress: (done, total) => calls.push([done, total]),
  });
  assert(calls.length === 3, `progress calls=${calls.length}`);
  assert(calls[0][0] === 1 && calls[2][0] === 3, "progress values wrong");
  assert(calls.every(([, t]) => t === 3), "total wrong");
});

console.log("\n[ save loop — one record throws ]");
test("thrown error → failed; others still run", async () => {
  let callCount = 0;
  const fake = async (id: string) => {
    callCount++;
    if (callCount === 2) throw new Error("Firestore permission denied");
    return id;
  };
  const result = await runSaveLoop(makeRecs(3), fake, { timeoutMs: 500 });
  assert(result.created.length === 2, `created=${result.created.length}`);
  assert(result.failed.length === 1,  `failed=${result.failed.length}`);
  assert(result.pending.length === 0, `pending=${result.pending.length}`);
  assert(result.failed[0].reason.includes("permission"), `reason="${result.failed[0].reason}"`);
});

test("failure does NOT stop remaining records", async () => {
  const ran: number[] = [];
  const fake = async (_id: string, data: any) => {
    const idx = parseInt(data._entryKey.split("-")[1]);
    ran.push(idx);
    if (idx === 0) throw new Error("first fails");
    return _id;
  };
  const result = await runSaveLoop(makeRecs(3), fake, { timeoutMs: 500 });
  assert(ran.length === 3, `only ${ran.length} records ran`);
  assert(result.failed.length === 1, "wrong failed count");
  assert(result.created.length === 2, "wrong created count");
});

console.log("\n[ save loop — one record never resolves ]");
test("never-resolving save → pending after short timeout; others run", async () => {
  let callCount = 0;
  const fake = async (id: string) => {
    callCount++;
    if (callCount === 2) {
      // Never resolves
      await new Promise<void>(() => {});
    }
    return id;
  };
  // Use 50ms timeout so the test doesn't wait forever
  const result = await runSaveLoop(makeRecs(3), fake, { timeoutMs: 50 });
  assert(result.pending.length === 1, `pending=${result.pending.length}`);
  assert(result.created.length === 2, `created=${result.created.length}`);
  assert(result.failed.length === 0,  `failed=${result.failed.length}`);
  // Confirm the pending record has an id (so Undo can reference it)
  assert(result.pending[0].id.startsWith("schedule-"), `pending id="${result.pending[0].id}"`);
});

test("timeout does NOT cancel the original write (no second call)", async () => {
  let callsMade = 0;
  const fake = async (id: string) => {
    callsMade++;
    // Simulate very slow but eventually resolves (after test timeout)
    await new Promise<void>((resolve) => setTimeout(resolve, 500));
    return id;
  };
  await runSaveLoop(makeRecs(1), fake, { timeoutMs: 50 });
  // callsMade should be exactly 1 — we don't retry
  assert(callsMade === 1, `saveItem called ${callsMade} times (expected 1)`);
});

console.log("\n[ save loop — offline mode ]");
test("offline flag uses 300ms timeout, all become pending", async () => {
  const fake = async (id: string) => {
    // Simulate Firestore queuing (never resolves in offline mode)
    await new Promise<void>(() => {});
    return id;
  };
  const result = await runSaveLoop(makeRecs(2), fake, { isOffline: true, timeoutMs: 8000 });
  assert(result.pending.length === 2, `pending=${result.pending.length}`);
  assert(result.created.length === 0, `created=${result.created.length}`);
});

console.log("\n[ save loop — results counted correctly ]");
test("mixed: 2 succeed, 1 fails, 1 pending → totals correct", async () => {
  let n = 0;
  const fake = async (id: string) => {
    n++;
    if (n === 2) throw new Error("fail");
    if (n === 3) await new Promise<void>(() => {}); // never resolves
    return id;
  };
  const result = await runSaveLoop(makeRecs(4), fake, { timeoutMs: 50 });
  assert(result.created.length === 2, `created=${result.created.length}`);
  assert(result.failed.length === 1,  `failed=${result.failed.length}`);
  assert(result.pending.length === 1, `pending=${result.pending.length}`);
});

// ─── UNDO LOOP TESTS ─────────────────────────────────────────────────────────

console.log("\n[ undo loop ]");
test("undo passes exactly the listed ids to delete", async () => {
  const deleted: string[] = [];
  const fakeDelete = async (id: string) => { deleted.push(id); };
  await runUndoLoop(["id-1", "id-2", "id-3"], fakeDelete, 500);
  assert(deleted.length === 3, `deleted ${deleted.length} ids`);
  assert(deleted[0] === "id-1" && deleted[2] === "id-3", "wrong ids");
});

test("undo does NOT delete ids not in the list", async () => {
  const deleted: string[] = [];
  const fakeDelete = async (id: string) => { deleted.push(id); };
  await runUndoLoop(["id-A"], fakeDelete, 500);
  assert(!deleted.includes("id-B"), "deleted something outside the list");
  assert(!deleted.includes("id-C"), "deleted something outside the list");
});

test("undo: one delete fails, others still run, counts correct", async () => {
  let n = 0;
  const fakeDelete = async () => {
    n++;
    if (n === 2) throw new Error("delete failed");
  };
  const r = await runUndoLoop(["a", "b", "c"], fakeDelete, 500);
  assert(r.removed === 2, `removed=${r.removed}`);
  assert(r.failed === 1,  `failed=${r.failed}`);
});

test("undo with empty id list → 0 removed 0 failed", async () => {
  const r = await runUndoLoop([], async () => {}, 500);
  assert(r.removed === 0 && r.failed === 0, "wrong counts");
});

// ─── RUN ─────────────────────────────────────────────────────────────────────

console.log("\n[ Stage 2+4 save-loop & undo tests ]\n");
await runAll();

console.log(`\n${"═".repeat(60)}`);
console.log(`Total: ${pass + fail}  |  PASS: ${pass}  |  FAIL: ${fail}`);
if (fail > 0) {
  console.log("\n❌  Some tests FAILED.");
  process.exit(1);
} else {
  console.log("\n✅  All tests PASSED.");
  process.exit(0);
}
