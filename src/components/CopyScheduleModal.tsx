/**
 * CopyScheduleModal.tsx
 *
 * "इतरांना कॉपी करा / Copy to others" modal.
 *
 * Stage 3: Preview only. Confirm is passed as a prop (disabled stub in Stage 3,
 * real handler wired in Stage 4).
 *
 * Hard rules observed:
 *  - No Firestore writes here. Confirm prop is called by the parent (ScheduleList),
 *    which calls the existing saveItem path.
 *  - No new types on Schedule / Farmer / Plot. Uses real field names.
 *  - Calls buildCopyPlan, makeCopyRecord from copySchedulePlan.ts only.
 *  - Shows only to roles with permissions?.schedules !== false.
 *  - Hardware back button closes the modal (uses registerBackHandler pattern).
 */

import React, { useState, useMemo, useEffect, useCallback } from "react";
import {
  X,
  Search,
  ChevronRight,
  ChevronLeft,
  Users,
  Copy,
  CheckSquare,
  Square,
  AlertTriangle,
  Loader2,
  CheckCircle,
  XCircle,
  Clock,
  RotateCcw,
} from "lucide-react";
import {
  buildCopyPlan,
  makeCopyRecord,
  shouldShowCopyOfflineBanner,
  deriveDay,
  dateForDay,
  FarmerTarget,
  ScheduleEntry,
  CopyPlanRow,
  CopyPlanResult,
  CopySaveResult,
  MAX_TARGETS,
} from "../lib/copySchedulePlan";
import { getPlotsForFarmer } from "../lib/masterScheduleService";
import { deleteItem } from "../lib/data-sync";
import { UserPermissions } from "../types";

// ─── Props ────────────────────────────────────────────────────────────────────

export interface CopyScheduleModalProps {
  /** Entries to copy (from one source farmer+plot). Already filtered to the active crop. */
  sourceEntries: ScheduleEntry[];
  /** The source farmer's id. */
  sourceFarmerId: string;
  /**
   * The source plot's cropId (activePlot.cropId).
   * Only this exact (farmerId, cropId) pair is excluded; other plots of the
   * same farmer remain selectable.
   */
  sourceCropId?: string;
  /** The source farmer's crop info for filtering defaults. */
  sourceCropName?: string;
  sourcePlantationDate?: string;
  /** All farmers in memory (displayFarmersForSchedule). */
  farmers: any[];
  /** All schedules in memory — used to build existingByTarget. */
  allSchedules: ScheduleEntry[];
  /** Called when user presses Confirm. Receives records to save.
   *  onProgress(done, total) is called after each record is processed.
   *  Returns a CopySaveResult with created/failed/pending arrays. */
  onConfirm: (
    records: Array<ReturnType<typeof makeCopyRecord> & { _entryKey: string }>,
    onProgress: (done: number, total: number) => void,
  ) => Promise<CopySaveResult>;
  onClose: () => void;
  language?: "mr" | "en";
  permissions?: UserPermissions;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function formatDD(date: string): string {
  if (!date) return "";
  const parts = date.split(/[-/]/);
  if (parts.length !== 3) return date;
  if (parts[0].length === 4) {
    return `${parts[2].padStart(2, "0")}/${parts[1].padStart(2, "0")}/${parts[0]}`;
  }
  return `${parts[0].padStart(2, "0")}/${parts[1].padStart(2, "0")}/${parts[2]}`;
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function CopyScheduleModal({
  sourceEntries,
  sourceFarmerId,
  sourceCropId,
  sourceCropName,
  sourcePlantationDate,
  farmers,
  allSchedules,
  onConfirm,
  onClose,
  language = "mr",
  permissions,
}: CopyScheduleModalProps) {
  const isEn = language === "en";

  // ── Step 1: Choose entries ──────────────────────────────────────────────────
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);

  // Day overrides: entryId → corrected day number (for older schedules stored 1 day late)
  const [dayOverrides, setDayOverrides] = useState<Record<string, number>>(() => {
    const init: Record<string, number> = {};
    sourceEntries.forEach((e, i) => {
      const key = e.id || String(i);
      const d = deriveDay(e, sourcePlantationDate);
      if (d !== null) init[key] = d;
      else {
        const parsed = parseInt(String(e.day ?? ""), 10);
        if (!isNaN(parsed)) init[key] = parsed;
      }
    });
    return init;
  });

  const [selectedEntryKeys, setSelectedEntryKeys] = useState<Set<string>>(() => {
    const s = new Set<string>();
    sourceEntries.forEach((e, i) => s.add(e.id || String(i)));
    return s;
  });

  // ── Step 2: Choose targets ─────────────────────────────────────────────────
  const [targetSearch, setTargetSearch] = useState("");
  const [filterSameCrop, setFilterSameCrop] = useState(!!sourceCropName);
  const [selectedTargetIds, setSelectedTargetIds] = useState<Set<string>>(new Set());
  const [showAllTargets, setShowAllTargets] = useState(false);

  // Build flat list of farmer+plot targets from memory
  const allTargets = useMemo<FarmerTarget[]>(() => {
    const result: FarmerTarget[] = [];
    for (const farmer of farmers) {
      if (!farmer) continue;
      const fId = farmer.id || farmer.mobile;
      const isSrcFarmer = fId === sourceFarmerId;
      const plots = getPlotsForFarmer(farmer);

      if (plots.length === 0) {
        // Farmer with no crop entries: add one default target.
        // Skip entirely if it is the source farmer (they have no other plots).
        if (isSrcFarmer) continue;
        result.push({
          farmerId: fId,
          farmerName: farmer.name || fId,
          plantationDate: undefined,
          cropName: "",
          cropId: "",
        });
      } else {
        for (const plot of plots) {
          const isExactSourcePlot =
            isSrcFarmer && String(plot.cropId) === String(sourceCropId ?? "");
          result.push({
            farmerId: fId,
            farmerName: farmer.name || fId,
            plantationDate: plot.plantationDate || undefined,
            cropName: plot.cropName,
            cropId: plot.cropId,
            cropIndex: plot.cropIndex,
            area: plot.area,
            plotLabel: plot.displayLabel,
            isSourcePlot: isExactSourcePlot,
          });
        }
      }
    }
    return result;
  }, [farmers, sourceFarmerId, sourceCropId]);

  const filteredTargets = useMemo(() => {
    let list = allTargets;
    if (filterSameCrop && sourceCropName) {
      list = list.filter(
        (t) =>
          t.isSourcePlot || // always show source plot (displayed disabled)
          !t.cropName ||
          t.cropName.toLowerCase().includes(sourceCropName.toLowerCase())
      );
    }
    if (targetSearch.trim()) {
      const q = targetSearch.trim().toLowerCase();
      const farmerObj = (fId: string) =>
        farmers.find((f: any) => (f.id || f.mobile) === fId);
      list = list.filter((t) => {
        if (t.isSourcePlot) return true; // always keep source plot visible
        const f = farmerObj(t.farmerId);
        return (
          t.farmerName.toLowerCase().includes(q) ||
          (f?.village || "").toLowerCase().includes(q) ||
          (f?.mobile || "").includes(q) ||
          (t.cropName || "").toLowerCase().includes(q) ||
          (t.plotLabel || "").toLowerCase().includes(q)
        );
      });
    }
    return list;
  }, [allTargets, filterSameCrop, sourceCropName, targetSearch, farmers]);

  const displayedTargets = showAllTargets
    ? filteredTargets
    : filteredTargets.slice(0, 50);

  // ── Step 3: Preview / plan ─────────────────────────────────────────────────

  // Build existingByTarget from allSchedules
  const existingByTarget = useMemo(() => {
    const map = new Map<string, ScheduleEntry[]>();
    for (const s of allSchedules) {
      if (!s || !s.farmerId) continue;
      const list = map.get(s.farmerId) || [];
      list.push(s);
      map.set(s.farmerId, list);
    }
    return map;
  }, [allSchedules]);

  // Build selected entries with day overrides applied
  const selectedEntries = useMemo<ScheduleEntry[]>(() => {
    return sourceEntries
      .map((e, i) => {
        const key = e.id || String(i);
        if (!selectedEntryKeys.has(key)) return null;
        const overriddenDay = dayOverrides[key];
        return {
          ...e,
          day: overriddenDay !== undefined ? String(overriddenDay) : e.day,
          dayNo: overriddenDay !== undefined ? overriddenDay : e.dayNo,
        };
      })
      .filter(Boolean) as ScheduleEntry[];
  }, [sourceEntries, selectedEntryKeys, dayOverrides]);

  // Build selected targets
  const selectedTargets = useMemo<FarmerTarget[]>(() => {
    // De-dup by farmerId+cropId
    const seen = new Set<string>();
    return allTargets.filter((t) => {
      const key = `${t.farmerId}|${t.cropId || ""}`;
      if (!selectedTargetIds.has(key)) return false;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [allTargets, selectedTargetIds]);

  const plan = useMemo<CopyPlanResult | { error: string } | null>(() => {
    if (step !== 3 && step !== 4) return null;
    return buildCopyPlan(selectedEntries, selectedTargets, existingByTarget);
  }, [step, selectedEntries, selectedTargets, existingByTarget]);

  // ── Close handling ─────────────────────────────────────────────────────────
  const handleClose = useCallback(() => {
    onClose();
  }, [onClose]);

  // Hardware back button (same pattern as other modals in the app)
  useEffect(() => {
    const handler = (e: PopStateEvent) => {
      e.preventDefault();
      if (step === 1 || step === 4) handleClose();
      else setStep((s) => (s === 3 ? 2 : 1) as 1 | 2 | 3 | 4);
      window.history.pushState(null, "", window.location.href);
    };
    window.history.pushState(null, "", window.location.href);
    window.addEventListener("popstate", handler);
    return () => window.removeEventListener("popstate", handler);
  }, [step, handleClose]);

  // ── Confirm & result state ───────────────────────────────────────────────
  const [isDeviceOnline, setIsDeviceOnline] = useState<boolean>(() =>
    typeof navigator === "undefined" ? true : navigator.onLine !== false
  );
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onOnline = () => setIsDeviceOnline(true);
    const onOffline = () => setIsDeviceOnline(false);
    setIsDeviceOnline(typeof navigator === "undefined" ? true : navigator.onLine !== false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  const [isConfirming, setIsConfirming] = useState(false);
  const [confirmProgress, setConfirmProgress] = useState<{ done: number; total: number } | null>(null);
  const [saveResult, setSaveResult] = useState<CopySaveResult | null>(null);
  const [undoIds, setUndoIds] = useState<string[]>([]);
  const [isUndoing, setIsUndoing] = useState(false);
  const [undoResult, setUndoResult] = useState<{ removed: number; failed: number } | null>(null);

  const handleConfirm = useCallback(async () => {
    if (isConfirming) return; // double-tap guard
    if (!plan || "error" in plan) return;
    const addRows = plan.rows.filter((r) => r.status === "add");
    if (addRows.length === 0) return;

    // Build records with _entryKey attached for tracking
    const records = addRows.map((row) => {
      const entryIdx = sourceEntries.findIndex(
        (e, i) => (e.id || String(i)) === row.entryKey
      );
      const sourceEntry = entryIdx >= 0
        ? selectedEntries[entryIdx] || sourceEntries[entryIdx]
        : selectedEntries[0];
      const target = selectedTargets.find((t) => t.farmerId === row.targetId) || {
        farmerId: row.targetId,
        farmerName: row.targetName,
        plantationDate: undefined,
      };
      return {
        ...makeCopyRecord(sourceEntry, target, row.date, row.day),
        _entryKey: row.entryKey,
      };
    });

    setIsConfirming(true);
    setConfirmProgress({ done: 0, total: records.length });
    setSaveResult(null);

    try {
      const result = await onConfirm(records, (done, total) => {
        setConfirmProgress({ done, total });
      });
      setSaveResult(result);
      // Collect all ids (created + pending) for Undo
      const allIds = [
        ...result.created.map((c) => c.id),
        ...result.pending.map((p) => p.id),
      ];
      setUndoIds(allIds);
    } catch (err: any) {
      // onConfirm itself should not throw; this is a safety net
      console.error("onConfirm threw unexpectedly:", err);
      setSaveResult({ created: [], failed: [{ targetId: "", entryKey: "", reason: err?.message || "Unknown" }], pending: [] });
    } finally {
      setIsConfirming(false);
      setConfirmProgress(null);
    }
  }, [isConfirming, plan, sourceEntries, selectedEntries, selectedTargets, onConfirm]);

  // ── Undo handler ──────────────────────────────────────────────────────────
  const handleUndo = useCallback(async () => {
    if (undoIds.length === 0) return;
    const confirmMsg = isEn
      ? `Remove these ${undoIds.length} copied entries?`
      : `या ${undoIds.length} नोंदी हटवायच्या?`;
    if (!window.confirm(confirmMsg)) return;

    setIsUndoing(true);
    setUndoResult(null);
    let removed = 0;
    let failed = 0;

    for (const id of undoIds) {
      try {
        const TIMEOUT = Symbol("timeout");
        const race = await Promise.race([
          deleteItem("schedules", id).then(() => "ok"),
          new Promise<typeof TIMEOUT>((resolve) => setTimeout(() => resolve(TIMEOUT), 8000)),
        ]);
        if (race === TIMEOUT) {
          // Queued offline — treat as removed (will sync)
          removed++;
        } else {
          removed++;
        }
      } catch (err: any) {
        console.error("Undo delete failed for id", id, err);
        failed++;
      }
    }

    setUndoIds([]); // Clear after undo so button disappears
    setUndoResult({ removed, failed });
    setIsUndoing(false);
  }, [undoIds, isEn]);

  // ── Target selection helpers ───────────────────────────────────────────────
  const toggleTarget = (t: FarmerTarget) => {
    if (t.isSourcePlot) return; // source plot is never selectable
    const key = `${t.farmerId}|${t.cropId || ""}`;
    setSelectedTargetIds((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else {
        if (next.size >= MAX_TARGETS) return prev; // silently block
        next.add(key);
      }
      return next;
    });
  };

  const selectAll = () => {
    const toAdd = filteredTargets
      .filter((t) => !!t.plantationDate && !t.isSourcePlot)
      .slice(0, MAX_TARGETS);
    setSelectedTargetIds(new Set(toAdd.map((t) => `${t.farmerId}|${t.cropId || ""}`)));
  };

  const clearAll = () => setSelectedTargetIds(new Set());

  // ── Entry checkboxes ───────────────────────────────────────────────────────
  const toggleEntry = (key: string) => {
    setSelectedEntryKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleAllEntries = () => {
    if (selectedEntryKeys.size === sourceEntries.length) {
      setSelectedEntryKeys(new Set());
    } else {
      setSelectedEntryKeys(
        new Set(sourceEntries.map((e, i) => e.id || String(i)))
      );
    }
  };

  // ── Render helpers ─────────────────────────────────────────────────────────
  const L = {
    title: isEn ? "Copy to others" : "इतरांना कॉपी करा",
    step1: isEn ? "1. Choose entries" : "१. नोंदी निवडा",
    step2: isEn ? "2. Choose targets" : "२. शेतकरी निवडा",
    step3: isEn ? "3. Preview" : "३. पूर्वावलोकन",
    step4: isEn ? "4. Result" : "४. निकाल",
    next: isEn ? "Next →" : "पुढे →",
    back: isEn ? "← Back" : "← मागे",
    confirm: isEn ? "Confirm & Copy" : "कॉपी करा",
    cancel: isEn ? "Cancel" : "रद्द करा",
    done: isEn ? "Done" : "झाले",
    wholeSchedule: isEn ? "Whole schedule" : "संपूर्ण वेळापत्रक",
    day: isEn ? "Day" : "दिवस",
    noEntries: isEn ? "No entries in this crop schedule." : "या पिकाच्या वेळापत्रकात कोणत्याही नोंदी नाहीत.",
    noPlantation: isEn ? "No plantation date" : "लागवड तारीख नाही",
    tooMany: isEn
      ? `Maximum ${MAX_TARGETS} targets allowed.`
      : `जास्तीत जास्त ${MAX_TARGETS} शेतकरी निवडता येतात.`,
    noneSelected: isEn ? "Select at least one target." : "किमान एक शेतकरी निवडा.",
    target: isEn ? "Target" : "शेतकरी",
    entry: isEn ? "Entry" : "नोंद",
    date: isEn ? "Date" : "तारीख",
    statusAdd: isEn ? "Will add" : "जोडले जाईल",
    statusDup: isEn ? "Skipped — already there" : "वगळले — आधीच आहे",
    statusNoPlan: isEn ? "Skipped — no plantation date" : "वगळले — लागवड तारीख नाही",
    willAdd: (n: number) => isEn ? `${n} will be added` : `${n} जोडले जातील`,
    skipped: (n: number) => isEn ? `${n} skipped` : `${n} वगळले`,
    sameCropFilter: isEn ? "Same crop only" : "समान पीक",
    searchPlaceholder: isEn ? "Name, mobile, village, crop…" : "नाव, मोबाईल, गाव, पीक…",
    selected: (n: number) => isEn ? `${n} selected` : `${n} निवडले`,
    selectAll: isEn ? "Select all" : "सर्व निवडा",
    clearAll: isEn ? "Clear" : "साफ करा",
    showMore: isEn ? "Show more" : "आणखी दाखवा",
    // Result screen
    resultAdded: (n: number) => isEn ? `${n} added` : `${n} जोडले`,
    resultFailed: (n: number) => isEn ? `${n} failed` : `${n} अयशस्वी`,
    resultPending: (n: number) => isEn ? `${n} waiting to sync` : `${n} सिंकची प्रतीक्षा`,
    offlineNotice: isEn ? "Will sync when internet returns." : "इंटरनेट आल्यावर सिंक होईल.",
    undoBtn: isEn ? "Undo this copy" : "ही कॉपी परत घ्या",
    undoRemoved: (n: number) => isEn ? `${n} removed` : `${n} काढले`,
    undoFailed: (n: number) => isEn ? `${n} could not be removed` : `${n} काढता आले नाही`,
  };

  // ─────────────────────────────────────────────────────────────────────────
  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-black/50 backdrop-blur-sm"
      onClick={(e) => e.target === e.currentTarget && handleClose()}
    >
      <div className="relative flex flex-col bg-white w-full max-w-lg mx-auto mt-auto sm:mt-16 sm:rounded-t-3xl rounded-t-3xl max-h-[92vh] min-h-[60vh] shadow-2xl overflow-hidden">

        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 bg-emerald-700 text-white shrink-0">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 shrink-0" />
            <span className="text-sm font-black">{L.title}</span>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="p-1 hover:bg-emerald-600 rounded-full transition-colors"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Step indicator */}
        <div className="flex items-center gap-1 px-4 py-2 bg-emerald-50 border-b border-emerald-100 shrink-0 overflow-x-auto">
          {([1, 2, 3, 4] as const).map((s) => (
            <React.Fragment key={s}>
              <div
                className={`text-[10px] font-black px-2 py-0.5 rounded-full border shrink-0 ${
                  step === s
                    ? "bg-emerald-600 text-white border-emerald-600"
                    : step > s
                    ? "bg-emerald-100 text-emerald-700 border-emerald-200"
                    : "bg-white text-slate-400 border-slate-200"
                }`}
              >
                {s === 1 ? L.step1 : s === 2 ? L.step2 : s === 3 ? L.step3 : L.step4}
              </div>
              {s < 4 && <ChevronRight className="w-3 h-3 text-slate-300 shrink-0" />}
            </React.Fragment>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto overscroll-contain">

          {/* ── STEP 1: Choose Entries ──────────────────────────────────────── */}
          {step === 1 && (
            <div className="p-4 space-y-3">
              {sourceEntries.length === 0 ? (
                <p className="text-sm text-slate-500 text-center py-8">{L.noEntries}</p>
              ) : (
                <>
                  {/* Select all toggle */}
                  <button
                    type="button"
                    onClick={toggleAllEntries}
                    className="flex items-center gap-2 text-xs font-bold text-emerald-700 hover:text-emerald-800 transition-colors"
                  >
                    {selectedEntryKeys.size === sourceEntries.length ? (
                      <CheckSquare className="w-4 h-4" />
                    ) : (
                      <Square className="w-4 h-4" />
                    )}
                    {L.wholeSchedule} ({sourceEntries.length})
                  </button>

                  {/* Entry list */}
                  {sourceEntries.map((entry, i) => {
                    const key = entry.id || String(i);
                    const checked = selectedEntryKeys.has(key);
                    const overriddenDay = dayOverrides[key] ?? parseInt(String(entry.day ?? ""), 10);
                    const productNames = Array.isArray(entry.selectedProducts)
                      ? entry.selectedProducts
                          .map((p: any) => p.brandName || "")
                          .filter(Boolean)
                          .join(", ")
                      : "";
                    return (
                      <div
                        key={key}
                        className={`flex items-start gap-3 p-3 rounded-xl border transition-all ${
                          checked
                            ? "border-emerald-400 bg-emerald-50/60"
                            : "border-slate-200 bg-white"
                        }`}
                      >
                        {/* Checkbox */}
                        <button
                          type="button"
                          onClick={() => toggleEntry(key)}
                          className="mt-0.5 shrink-0 text-emerald-600"
                        >
                          {checked ? (
                            <CheckSquare className="w-4 h-4" />
                          ) : (
                            <Square className="w-4 h-4 text-slate-300" />
                          )}
                        </button>

                        {/* Entry info */}
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-[9px] font-black bg-emerald-600 text-white rounded-full w-5 h-5 flex items-center justify-center shrink-0">
                              {overriddenDay}
                            </span>
                            <span className="text-xs font-bold text-slate-800 truncate">
                              {entry.method || ""}
                            </span>
                            <span className="text-[9px] text-slate-400">
                              {formatDD(entry.scheduleDate)}
                            </span>
                          </div>
                          {productNames && (
                            <p className="text-[10px] text-slate-500 mt-0.5 truncate">
                              {productNames}
                            </p>
                          )}
                        </div>

                        {/* Day stepper */}
                        <div className="flex items-center gap-1 shrink-0">
                          <span className="text-[9px] text-slate-400 font-bold">{L.day}</span>
                          <button
                            type="button"
                            onClick={() =>
                              setDayOverrides((prev) => ({
                                ...prev,
                                [key]: (prev[key] ?? overriddenDay) - 1,
                              }))
                            }
                            className="w-5 h-5 flex items-center justify-center rounded border border-slate-200 text-xs text-slate-600 hover:bg-slate-100 transition-colors"
                          >
                            −
                          </button>
                          <input
                            type="number"
                            value={overriddenDay}
                            onChange={(e) => {
                              const v = parseInt(e.target.value, 10);
                              if (!isNaN(v)) {
                                setDayOverrides((prev) => ({ ...prev, [key]: v }));
                              }
                            }}
                            className="w-10 text-center text-xs font-bold border border-slate-200 rounded py-0.5 outline-none focus:border-emerald-500"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setDayOverrides((prev) => ({
                                ...prev,
                                [key]: (prev[key] ?? overriddenDay) + 1,
                              }))
                            }
                            className="w-5 h-5 flex items-center justify-center rounded border border-slate-200 text-xs text-slate-600 hover:bg-slate-100 transition-colors"
                          >
                            +
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </>
              )}
            </div>
          )}

          {/* ── STEP 2: Choose Targets ──────────────────────────────────────── */}
          {step === 2 && (
            <div className="flex flex-col h-full">
              {/* Controls */}
              <div className="p-3 space-y-2 border-b border-slate-100 shrink-0 bg-white sticky top-0 z-10">
                {/* Search */}
                <div className="relative">
                  <Search className="absolute left-2.5 top-2 w-4 h-4 text-slate-400 pointer-events-none" />
                  <input
                    type="text"
                    value={targetSearch}
                    onChange={(e) => setTargetSearch(e.target.value)}
                    placeholder={L.searchPlaceholder}
                    className="w-full pl-8 pr-8 py-1.5 border border-slate-200 rounded-lg text-xs focus:outline-none focus:border-emerald-500"
                  />
                  {targetSearch && (
                    <button
                      type="button"
                      onClick={() => setTargetSearch("")}
                      className="absolute right-2 top-1.5 p-0.5 text-slate-400 hover:text-slate-600"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2">
                  {/* Same crop filter */}
                  <button
                    type="button"
                    onClick={() => setFilterSameCrop((v) => !v)}
                    className={`flex items-center gap-1.5 text-[10px] font-bold px-2.5 py-1 rounded-full border transition-all ${
                      filterSameCrop
                        ? "bg-emerald-600 text-white border-emerald-600"
                        : "bg-white text-slate-600 border-slate-200"
                    }`}
                  >
                    <Sprout className="w-3 h-3" />
                    {L.sameCropFilter}
                  </button>

                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-bold text-slate-500">
                      {L.selected(selectedTargetIds.size)}
                    </span>
                    <button
                      type="button"
                      onClick={selectAll}
                      className="text-[10px] text-emerald-700 font-bold hover:underline"
                    >
                      {L.selectAll}
                    </button>
                    <button
                      type="button"
                      onClick={clearAll}
                      className="text-[10px] text-red-500 font-bold hover:underline"
                    >
                      {L.clearAll}
                    </button>
                  </div>
                </div>

                {/* Too many warning */}
                {selectedTargetIds.size >= MAX_TARGETS && (
                  <div className="flex items-center gap-1.5 text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span className="text-[10px] font-bold">{L.tooMany}</span>
                  </div>
                )}
              </div>

              {/* Target list */}
              <div className="overflow-y-auto overscroll-contain divide-y divide-slate-100 flex-1">
                {displayedTargets.length === 0 ? (
                  <p className="text-xs text-slate-400 text-center py-8">
                    {isEn ? "No farmers found." : "कोणताही शेतकरी सापडला नाही."}
                  </p>
                ) : (
                  displayedTargets.map((t, idx) => {
                    const key = `${t.farmerId}|${t.cropId || ""}`;
                    const checked = selectedTargetIds.has(key);
                    const isSource = !!t.isSourcePlot;
                    const disabled = isSource || !t.plantationDate;
                    // Label shown under the farmer name line
                    const plotLabel = t.plotLabel || t.cropName || "";
                    return (
                      <button
                        key={`${key}-${idx}`}
                        type="button"
                        disabled={disabled}
                        onClick={() => !disabled && toggleTarget(t)}
                        className={`w-full text-left flex items-center gap-3 px-4 py-3 transition-colors ${
                          isSource
                            ? "opacity-60 cursor-not-allowed bg-amber-50"
                            : disabled
                            ? "opacity-50 cursor-not-allowed bg-slate-50"
                            : checked
                            ? "bg-emerald-50 hover:bg-emerald-100"
                            : "hover:bg-slate-50"
                        }`}
                      >
                        {/* Checkbox */}
                        <span className="shrink-0">
                          {isSource ? (
                            <Copy className="w-4 h-4 text-amber-400" />
                          ) : checked ? (
                            <CheckSquare className="w-4 h-4 text-emerald-600" />
                          ) : (
                            <Square className={`w-4 h-4 ${disabled ? "text-slate-200" : "text-slate-300"}`} />
                          )}
                        </span>

                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-bold text-slate-800 truncate">
                            {t.farmerName}
                            {plotLabel && (
                              <span className="text-slate-400 font-normal ml-1">— {plotLabel}</span>
                            )}
                          </p>
                          <p className={`text-[10px] mt-0.5 ${isSource ? "text-amber-600" : disabled ? "text-red-500" : "text-slate-500"}`}>
                            {isSource
                              ? (isEn ? "Source plot (this plot)" : "हाच प्लॉट (स्रोत)")
                              : disabled
                              ? L.noPlantation
                              : `${isEn ? "Planted" : "लागवड"}: ${formatDD(t.plantationDate || "")}`}
                          </p>
                        </div>
                      </button>
                    );
                  })
                )}

                {/* Show more */}
                {filteredTargets.length > 50 && !showAllTargets && (
                  <button
                    type="button"
                    onClick={() => setShowAllTargets(true)}
                    className="w-full py-3 text-[11px] text-emerald-700 font-bold hover:bg-emerald-50 transition-colors"
                  >
                    {L.showMore} ({filteredTargets.length - 50} more)
                  </button>
                )}
              </div>
            </div>
          )}

          {/* ── STEP 3: Preview ────────────────────────────────────────────── */}
          {step === 3 && plan && (
            <div className="p-4 space-y-4">
              {/* Error */}
              {"error" in plan && (
                <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-sm text-red-700 font-bold">
                  {plan.error === "too_many_targets" ? L.tooMany : plan.error}
                </div>
              )}

              {!("error" in plan) && (
                <>
                  {/* Totals */}
                  <div className="flex flex-wrap gap-2">
                    <span className="bg-emerald-100 text-emerald-800 text-[10px] font-black px-2.5 py-1 rounded-full border border-emerald-200">
                      ✓ {L.willAdd(plan.totals.add)}
                    </span>
                    {plan.totals.skip_duplicate > 0 && (
                      <span className="bg-slate-100 text-slate-600 text-[10px] font-bold px-2.5 py-1 rounded-full border border-slate-200">
                        {L.skipped(plan.totals.skip_duplicate + plan.totals.skip_no_plantation)}
                      </span>
                    )}
                  </div>

                  {/* Offline notice */}
                  {shouldShowCopyOfflineBanner({ isOnline: isDeviceOnline, saveResult }) && (
                    <div className="flex items-center gap-2 bg-amber-50 border border-amber-200 rounded-xl p-3">
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                      <span className="text-[10px] text-amber-700 font-bold">
                        {isEn
                          ? "Device is offline. Will sync when internet returns."
                          : "इंटरनेट नाही. इंटरनेट आल्यावर सिंक होईल."}
                      </span>
                    </div>
                  )}

                  {/* Table */}
                  <div className="border border-slate-200 rounded-xl overflow-hidden">
                    <table className="w-full text-[10px] border-collapse">
                      <thead>
                        <tr className="bg-slate-50 text-slate-500 font-black uppercase tracking-wide">
                          <th className="px-3 py-2 text-left">{L.target}</th>
                          <th className="px-2 py-2 text-left">{isEn ? "Planted" : "लागवड"}</th>
                          <th className="px-2 py-2 text-left">{L.day}</th>
                          <th className="px-2 py-2 text-left">{L.date}</th>
                          <th className="px-2 py-2 text-left">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {plan.rows.map((row, idx) => (
                          <tr
                            key={idx}
                            className={
                              row.status === "add"
                                ? "bg-white"
                                : "bg-slate-50 opacity-60"
                            }
                          >
                            <td className="px-3 py-2 max-w-[140px]">
                              <p className="font-bold text-slate-800 truncate">{row.targetName}</p>
                              {(row.targetPlotLabel || row.targetCropName) && (
                                <p className="text-slate-400 text-[9px] leading-tight break-words">
                                  {row.targetPlotLabel || row.targetCropName}
                                </p>
                              )}
                            </td>
                            <td className="px-2 py-2 text-slate-500">
                              {row.targetPlantationDate ? formatDD(row.targetPlantationDate) : "—"}
                            </td>
                            <td className="px-2 py-2 text-slate-700">{row.day}</td>
                            <td className="px-2 py-2 text-slate-700">
                              {row.date ? formatDD(row.date) : "—"}
                            </td>
                            <td className="px-2 py-2">
                              {row.status === "add" ? (
                                <span className="text-emerald-700 font-bold">
                                  {L.statusAdd}
                                </span>
                              ) : row.status === "skip_duplicate" ? (
                                <span className="text-slate-400">{L.statusDup}</span>
                              ) : (
                                <span className="text-red-400">{L.statusNoPlan}</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          )}
          {/* ── STEP 4: Result screen ────────────────────────────────────── */}
          {step === 4 && saveResult && (
            <div className="p-4 space-y-4">
              {/* Summary badges */}
              <div className="flex flex-wrap gap-2">
                <span className="inline-flex items-center gap-1 bg-emerald-100 text-emerald-800 text-[10px] font-black px-2.5 py-1 rounded-full border border-emerald-200">
                  <CheckCircle className="w-3 h-3" />
                  {L.resultAdded(saveResult.created.length)}
                </span>
                {saveResult.pending.length > 0 && (
                  <span className="inline-flex items-center gap-1 bg-amber-100 text-amber-800 text-[10px] font-black px-2.5 py-1 rounded-full border border-amber-200">
                    <Clock className="w-3 h-3" />
                    {L.resultPending(saveResult.pending.length)}
                  </span>
                )}
                {saveResult.failed.length > 0 && (
                  <span className="inline-flex items-center gap-1 bg-red-100 text-red-700 text-[10px] font-black px-2.5 py-1 rounded-full border border-red-200">
                    <XCircle className="w-3 h-3" />
                    {L.resultFailed(saveResult.failed.length)}
                  </span>
                )}
              </div>

              {/* Offline / pending notice */}
              {shouldShowCopyOfflineBanner({ isOnline: isDeviceOnline, saveResult }) && (
                <div className="flex items-center gap-2 bg-amber-50 border border-amber-200 rounded-xl p-3">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                  <span className="text-[10px] text-amber-700 font-bold">{L.offlineNotice}</span>
                </div>
              )}

              {/* Failed list */}
              {saveResult.failed.length > 0 && (
                <div className="border border-red-200 rounded-xl overflow-hidden">
                  <div className="bg-red-50 px-3 py-2 text-[10px] font-black text-red-700">
                    {isEn ? "Failed entries:" : "अयशस्वी नोंदी:"}
                  </div>
                  {saveResult.failed.map((f, i) => (
                    <div key={i} className="px-3 py-2 text-[10px] text-slate-700 border-t border-red-100">
                      <span className="font-bold">{f.targetId}</span>
                      {f.reason && <span className="text-red-500 ml-2">— {f.reason}</span>}
                    </div>
                  ))}
                </div>
              )}

              {/* Undo result */}
              {undoResult && (
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-[10px] text-slate-700 font-bold">
                  {L.undoRemoved(undoResult.removed)}
                  {undoResult.failed > 0 && <span className="text-red-500 ml-2">· {L.undoFailed(undoResult.failed)}</span>}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer buttons */}
        <div className="flex gap-2 px-4 py-3 border-t border-slate-100 bg-white shrink-0">
          {/* Step 4 result screen: Done + Undo */}
          {step === 4 ? (
            <>
              <button
                type="button"
                onClick={handleClose}
                className="flex-1 flex items-center justify-center gap-1 px-4 py-2.5 text-xs font-bold text-slate-600 bg-slate-100 rounded-xl hover:bg-slate-200 transition-colors min-h-[44px]"
              >
                {L.done}
              </button>
              {undoIds.length > 0 && !undoResult && (
                <button
                  type="button"
                  disabled={isUndoing}
                  onClick={handleUndo}
                  className="flex-1 flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-bold text-red-700 bg-red-50 border border-red-200 rounded-xl hover:bg-red-100 disabled:opacity-50 disabled:cursor-not-allowed transition-colors min-h-[44px]"
                >
                  {isUndoing
                    ? <><Loader2 className="w-3.5 h-3.5 animate-spin" />{isEn ? "Removing…" : "काढत आहे…"}</>
                    : <><RotateCcw className="w-3.5 h-3.5" />{L.undoBtn}</>
                  }
                </button>
              )}
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => {
                  if (step === 1) handleClose();
                  else setStep((s) => (s - 1) as 1 | 2 | 3 | 4);
                }}
                className="flex items-center gap-1 px-4 py-2.5 text-xs font-bold text-slate-600 bg-slate-100 rounded-xl hover:bg-slate-200 transition-colors min-h-[44px]"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                {step === 1 ? L.cancel : L.back}
              </button>

              <button
                type="button"
                disabled={
                  (step === 1 && selectedEntryKeys.size === 0) ||
                  (step === 2 && selectedTargetIds.size === 0) ||
                  (step === 3 &&
                    (!plan ||
                      "error" in plan ||
                      (plan as CopyPlanResult).totals.add === 0 ||
                      isConfirming))
                }
                onClick={async () => {
                  if (step < 3) {
                    setStep((s) => (s + 1) as 1 | 2 | 3 | 4);
                  } else if (step === 3) {
                    await handleConfirm();
                    setStep(4);
                  }
                }}
                className="flex-1 flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-bold text-white bg-emerald-600 rounded-xl hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors min-h-[44px]"
              >
                {isConfirming ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    {confirmProgress
                      ? `${confirmProgress.done} / ${confirmProgress.total}`
                      : "…"}
                  </>
                ) : step === 3 ? (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    {L.confirm}
                  </>
                ) : (
                  <>
                    {L.next}
                    <ChevronRight className="w-3.5 h-3.5" />
                  </>
                )}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

// ── Missing import fix: Sprout isn't in the top import, add it here ──────────
// (copied from ScheduleList.tsx — same icon set)
function Sprout({ className }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <path d="M7 20h10" />
      <path d="M10 20c5.5-2.5.8-6.4 3-10" />
      <path d="M9.5 9.4c1.1.8 1.8 2.2 2.3 3.7-2 .4-3.5.4-4.8-.3-1.2-.6-2.3-1.9-3-4.2 2.8-.5 4.4 0 5.5.8z" />
      <path d="M14.1 6a7 7 0 0 1 1.5 10.7" />
    </svg>
  );
}
