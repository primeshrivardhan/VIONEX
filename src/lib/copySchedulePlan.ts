/**
 * copySchedulePlan.ts
 *
 * Pure planning logic for "Copy schedule to other farmers/plots".
 * No React, no Firebase, no network. Import the existing date helper only.
 *
 * Hard rules:
 *  - Never writes to Firestore.
 *  - Never modifies existing schedules.
 *  - Uses real field names from the Schedule interface in ScheduleList.tsx.
 *  - Calls calculateDateForDay from masterScheduleService; does NOT copy its formula.
 */

import { calculateDateForDay } from "./masterScheduleService";

// ─── Re-export so the modal can import from one place ───────────────────────
export { calculateDateForDay };

// ─── Types (mirrors Schedule interface from ScheduleList.tsx) ────────────────

export interface ScheduleEntry {
  id?: string;
  day: string;             // day number stored as string, e.g. "10"
  scheduleDate: string;    // YYYY-MM-DD
  method: string;
  cropName: string;
  cropId?: string;
  farmerId: string;
  dealer?: string;
  selectedProducts: any[];
  notes?: string;
  done?: boolean;
  doneAt?: string;
  createdBy?: string;
  createdByUserId?: string;
  approvalStatus?: string;
  dayNo?: number;
  varietyName?: string;
  farmerName?: string;
  createdAt?: any;
  otherMethod?: string;
}

export interface FarmerTarget {
  /** The id or mobile used as farmerId in a schedule */
  farmerId: string;
  /** Display name */
  farmerName: string;
  /** Plantation date string (YYYY-MM-DD or DD-MM-YYYY) from crops[n] */
  plantationDate: string | undefined;
  /** Crop name for this plot */
  cropName?: string;
  /** cropId for this plot (c.id || String(index)) */
  cropId?: string;
  /** Original index in farmer.crops[] */
  cropIndex?: number;
  /** Acreage string from crops[n] (e.g. "5") */
  area?: string;
  /**
   * Human-readable label for this specific plot (plotName or "Plot 1" etc.).
   * Used in the picker when a farmer has multiple plots.
   */
  plotLabel?: string;
  /**
   * True when this target is the exact source plot (same farmerId+cropId).
   * The UI shows it disabled and labelled "हाच प्लॉट (स्रोत) / Source plot".
   * buildCopyPlan never includes source-plot targets in the output.
   */
  isSourcePlot?: boolean;
}

// ─── Status values ────────────────────────────────────────────────────────────

export type CopyRowStatus = "add" | "skip_duplicate" | "skip_no_plantation";

export interface CopyPlanRow {
  targetId: string;         // farmerId
  targetName: string;
  targetCropName: string;       // target's own crop name (Stage 5)
  targetPlotLabel?: string;     // display-only plot label with plot name/number and acreage
  targetPlantationDate: string; // target's own plantation date shown in preview (Stage 5)
  entryKey: string;         // source entry id or index
  day: number;              // day number (possibly corrected by user stepper)
  date: string;             // computed YYYY-MM-DD for the target
  status: CopyRowStatus;
}

export interface CopyPlanResult {
  rows: CopyPlanRow[];
  totals: {
    add: number;
    skip_duplicate: number;
    skip_no_plantation: number;
  };
}

export interface CopyPlanError {
  error: "too_many_targets";
}

// ─── MAX_TARGETS ──────────────────────────────────────────────────────────────

export const MAX_TARGETS = 50;

// ─── CopySaveResult ───────────────────────────────────────────────────────────

export interface CopySaveCreated {
  id: string;
  targetId: string;
  entryKey: string;
}
export interface CopySaveFailed {
  targetId: string;
  entryKey: string;
  reason: string;
}
export interface CopySavePending {
  id: string;
  targetId: string;
  entryKey: string;
}
export interface CopySaveResult {
  created: CopySaveCreated[];
  failed: CopySaveFailed[];
  pending: CopySavePending[];
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

/**
 * Inverse of calculateDateForDay.
 * Given a scheduleDate and a plantationDate, returns the day number.
 *   Day 1 = plantation day → offset 0
 *   dayNo >= 1  → offset = dayNo - 1  → dayNo = offset + 1
 *   dayNo <= 0  → offset = dayNo      → dayNo = offset
 *
 * Returns null when plantationDate is missing/invalid.
 * Falls back to parseInt(entry.day) when available.
 */
export function deriveDay(
  entry: ScheduleEntry,
  plantationDate: string | undefined
): number | null {
  // If the entry already stores a numeric day, prefer it
  const storedDay = parseInt(String(entry.day ?? ""), 10);
  if (!isNaN(storedDay)) return storedDay;

  // Otherwise compute from scheduleDate - plantationDate
  if (!plantationDate || !plantationDate.trim()) return null;
  if (!entry.scheduleDate || !entry.scheduleDate.trim()) return null;

  const pDate = parseDateToLocal(plantationDate.trim());
  const sDate = parseDateToLocal(entry.scheduleDate.trim());
  if (!pDate || !sDate) return null;

  // offset = floor((sDate - pDate) / MS_PER_DAY)
  const msPerDay = 24 * 60 * 60 * 1000;
  const offset = Math.round((sDate.getTime() - pDate.getTime()) / msPerDay);

  // dayNo >= 1: offset = dayNo - 1 → dayNo = offset + 1
  // dayNo <= 0: offset = dayNo
  // The convention: offset >= 0 means day >= 1; offset < 0 means day <= 0
  return offset >= 0 ? offset + 1 : offset;
}

/**
 * Wraps calculateDateForDay — the existing helper.
 * Returns "" / null when plantation date is missing.
 */
export function dateForDay(
  day: number,
  plantationDate: string | undefined
): string {
  if (!plantationDate) return "";
  return calculateDateForDay(plantationDate, day) ?? "";
}

/** Parse YYYY-MM-DD or DD-MM-YYYY into a local midnight Date. */
function parseDateToLocal(s: string): Date | null {
  const parts = s.split(/[-/]/);
  if (parts.length !== 3) return null;
  let y: number, m: number, d: number;
  if (parts[0].length === 4) {
    y = parseInt(parts[0], 10);
    m = parseInt(parts[1], 10);
    d = parseInt(parts[2], 10);
  } else {
    d = parseInt(parts[0], 10);
    m = parseInt(parts[1], 10);
    y = parseInt(parts[2], 10);
  }
  if (isNaN(y) || isNaN(m) || isNaN(d)) return null;
  const date = new Date(y, m - 1, d);
  if (isNaN(date.getTime())) return null;
  return date;
}

/** Normalise a date string to YYYY-MM-DD for comparison. */
function toCanonicalDate(s: string | undefined): string {
  if (!s || !s.trim()) return "";
  const parts = s.trim().split(/[-/]/);
  if (parts.length !== 3) return "";
  if (parts[0].length === 4) {
    // Already YYYY-MM-DD
    return `${parts[0].padStart(4, "0")}-${parts[1].padStart(2, "0")}-${parts[2].padStart(2, "0")}`;
  }
  // DD-MM-YYYY
  return `${parts[2].padStart(4, "0")}-${parts[1].padStart(2, "0")}-${parts[0].padStart(2, "0")}`;
}

/**
 * Checks whether the target already has a schedule that is effectively the
 * same entry: same date AND same title/product(s).
 */
function isDuplicate(
  computedDate: string,
  sourceEntry: ScheduleEntry,
  existingForTarget: ScheduleEntry[]
): boolean {
  if (!computedDate) return false;
  const canonTarget = toCanonicalDate(computedDate);
  if (!canonTarget) return false;

  const sourceTitle = entryTitle(sourceEntry);

  return existingForTarget.some((ex) => {
    const exDate = toCanonicalDate(ex.scheduleDate);
    if (exDate !== canonTarget) return false;
    return entryTitle(ex) === sourceTitle;
  });
}

/** A short title for duplicate-matching: first product brandName + method. */
function entryTitle(e: ScheduleEntry): string {
  const prod = Array.isArray(e.selectedProducts) && e.selectedProducts.length > 0
    ? (e.selectedProducts[0]?.brandName || "").trim().toLowerCase()
    : "";
  return `${(e.method || "").trim().toLowerCase()}|${prod}`;
}

/** Display-only label for a target plot (includes plot name/number and acreage when available). */
export function getCopyTargetPlotLabel(target: FarmerTarget): string {
  const plotLabel = (target.plotLabel || "").trim();
  if (plotLabel) return plotLabel;
  const cropName = (target.cropName || "").trim();
  const rawArea = (target.area || "").trim();
  const areaText = rawArea ? (rawArea.endsWith("A") ? rawArea : `${rawArea}A`) : "";
  if (cropName && areaText) return `${cropName} (${areaText})`;
  return cropName || areaText;
}

/**
 * Show the offline/will-sync banner only when the device is actually offline
 * or when at least one copied entry is genuinely waiting to sync (`pending`).
 * Copies that already saved (`created.length > 0` with `pending.length === 0`)
 * never show the offline notice.
 */
export function shouldShowCopyOfflineBanner(options: {
  isOnline: boolean;
  saveResult?: CopySaveResult | null;
}): boolean {
  const { isOnline, saveResult } = options;
  if (saveResult) {
    if (saveResult.pending.length > 0) return true;
    if (saveResult.created.length > 0) return false;
  }
  return isOnline === false;
}

// ─── Main planning function ───────────────────────────────────────────────────

/**
 * Build the preview plan.
 *
 * @param sourceEntries  The schedule entries to copy (with day numbers, possibly corrected).
 * @param targets        Farmers/plots to copy to. Source farmer is excluded by the caller.
 * @param existingByTarget  Map from farmerId → that farmer's current schedules.
 *
 * Returns CopyPlanError when targets.length > MAX_TARGETS.
 */
export function buildCopyPlan(
  sourceEntries: ScheduleEntry[],
  targets: FarmerTarget[],
  existingByTarget: Map<string, ScheduleEntry[]>
): CopyPlanResult | CopyPlanError {
  if (!Array.isArray(targets) || targets.length > MAX_TARGETS) {
    return { error: "too_many_targets" };
  }

  const rows: CopyPlanRow[] = [];
  let countAdd = 0;
  let countDupSkip = 0;
  let countNoPlan = 0;

  const safeEntries = Array.isArray(sourceEntries) ? sourceEntries : [];
  const safeTargets = Array.isArray(targets) ? targets : [];

  for (const target of safeTargets) {
    // isSourcePlot targets are shown disabled in the UI; never produce plan rows.
    if (target.isSourcePlot) continue;

    const plantationDate = target.plantationDate || "";
    // Per-plot duplicate check: only look at schedules for this specific plot
    // (matched by cropId). Legacy schedules with no cropId are counted for all
    // plots of the same farmer (conservative — avoids accidental re-duplication).
    const allForFarmer = existingByTarget.get(target.farmerId) || [];
    const targetCropId = target.cropId !== undefined ? String(target.cropId).trim() : "";
    const existing = targetCropId
      ? allForFarmer.filter((s) => {
          const sCropId =
            s.cropId !== undefined && s.cropId !== null
              ? String(s.cropId).trim()
              : "";
          // Legacy schedule (no cropId) counts for all plots conservatively.
          // Schedule with explicit cropId must match target's cropId.
          return sCropId === "" || sCropId === targetCropId;
        })
      : allForFarmer;

    for (let ei = 0; ei < safeEntries.length; ei++) {
      const entry = safeEntries[ei];
      if (!entry) continue;

      const entryKey = entry.id || String(ei);
      const day = parseInt(String(entry.day ?? ""), 10);

      const targetPlotLabel = getCopyTargetPlotLabel(target);

      if (!plantationDate) {
        rows.push({
          targetId: target.farmerId,
          targetName: target.farmerName || target.farmerId,
          targetCropName: target.cropName || "",
          targetPlotLabel,
          targetPlantationDate: "",
          entryKey,
          day: isNaN(day) ? 0 : day,
          date: "",
          status: "skip_no_plantation",
        });
        countNoPlan++;
        continue;
      }

      if (isNaN(day)) {
        // Cannot compute date without a valid day number — skip
        rows.push({
          targetId: target.farmerId,
          targetName: target.farmerName || target.farmerId,
          targetCropName: target.cropName || "",
          targetPlotLabel,
          targetPlantationDate: plantationDate,
          entryKey,
          day: 0,
          date: "",
          status: "skip_no_plantation",
        });
        countNoPlan++;
        continue;
      }

      const computedDate = dateForDay(day, plantationDate);

      if (isDuplicate(computedDate, entry, existing)) {
        rows.push({
          targetId: target.farmerId,
          targetName: target.farmerName || target.farmerId,
          targetCropName: target.cropName || "",
          targetPlotLabel,
          targetPlantationDate: plantationDate,
          entryKey,
          day,
          date: computedDate,
          status: "skip_duplicate",
        });
        countDupSkip++;
        continue;
      }

      rows.push({
        targetId: target.farmerId,
        targetName: target.farmerName || target.farmerId,
        targetCropName: target.cropName || "",
        targetPlotLabel,
        targetPlantationDate: plantationDate,
        entryKey,
        day,
        date: computedDate,
        status: "add",
      });
      countAdd++;
    }
  }

  return {
    rows,
    totals: {
      add: countAdd,
      skip_duplicate: countDupSkip,
      skip_no_plantation: countNoPlan,
    },
  };
}

// ─── makeCopyRecord ───────────────────────────────────────────────────────────

/**
 * Creates a new schedule object for the target farmer/plot.
 * Copies only content fields; never copies id, timestamps, done/doneAt,
 * createdBy*, approvalStatus or createdAt.
 * The caller is responsible for adding createdBy/approvalStatus/createdAt
 * before calling saveItem (same as the existing save path in App.tsx).
 */
export function makeCopyRecord(
  sourceEntry: ScheduleEntry,
  target: FarmerTarget,
  computedDate: string,
  dayNumber: number
): Omit<ScheduleEntry, "id" | "createdAt" | "done" | "doneAt" | "createdBy" | "createdByUserId" | "approvalStatus"> {
  return {
    // Owner fields — set to target
    farmerId: target.farmerId,
    farmerName: target.farmerName || "",
    cropName: target.cropName || sourceEntry.cropName || "",
    cropId: target.cropId || "",

    // Day / date — computed for target
    day: String(dayNumber),
    scheduleDate: computedDate,
    dayNo: dayNumber,

    // Content fields — copied exactly from source
    method: sourceEntry.method || "",
    otherMethod: sourceEntry.otherMethod || "",
    selectedProducts: Array.isArray(sourceEntry.selectedProducts)
      ? sourceEntry.selectedProducts.map((p: any) => ({ ...p }))
      : [],
    notes: sourceEntry.notes || "",
    dealer: sourceEntry.dealer || "",
    varietyName: sourceEntry.varietyName || target.cropName || "",
  };
}
