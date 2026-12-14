/**
 * productAutofill.ts
 * Pure, side-effect-free functions for the "Add Live Product" feature.
 * No Firebase, no network calls, no React here.
 *
 * All Product field names match exactly what AddProductForm uses and what
 * the Product interface in src/types.ts declares.
 */

// ─── Official-domain allow-list ───────────────────────────────────────────────
// Only these hosts (and their real subdomains) qualify for the green
// "Verified Official" badge. Anything else gets the grey badge.
const OFFICIAL_HOSTS: string[] = [
  "basf.com",
  "basf.co.in",
  "upl-ltd.com",
  "bayer.in",
  "bayer.com",
  "syngenta.co.in",
  "syngenta.com",
  "fmc.com",
  "fmcindia.com",
  "dhanuka.com",
  "iffco.in",
  "iffco.com",
  "cibrc.nic.in",
  "summitomochem.co.in",
  "sumitomo-chem.co.jp",
  "indofil.com",
  "rallis.com",
  "rallis.co.in",
  "piindustries.com",
  "crystalcrop.com",
  "katyayani.in",
  "dhanukagroup.com",
  "nagarjunafertilizers.com",
  "coromandel.farm",
];

/**
 * Exact hostname/subdomain check.
 * - "basf.com" → true
 * - "agriculture.basf.com" → true (real subdomain of basf.com)
 * - "evil-basf.com" → false
 * - "basf.com.evil.io" → false
 * - "" / "javascript:..." → false
 */
export function isOfficialSource(url: string): boolean {
  if (!url || typeof url !== "string") return false;
  url = url.trim();
  if (!url.startsWith("http://") && !url.startsWith("https://")) return false;

  let hostname: string;
  try {
    hostname = new URL(url).hostname.toLowerCase();
  } catch {
    return false;
  }

  if (!hostname) return false;

  return OFFICIAL_HOSTS.some((allowed) => {
    // Exact match
    if (hostname === allowed) return true;
    // Real subdomain: hostname must end with ".<allowed>"
    if (hostname.endsWith("." + allowed)) return true;
    return false;
  });
}

// ─── Category mapping ─────────────────────────────────────────────────────────
// Exact values must match productCategories array in AddProductForm.tsx.
const CATEGORY_MAP: Array<{ keywords: string[]; value: string }> = [
  {
    keywords: ["insecticide", "insect", "pesticide", "कीटकनाशक"],
    value: "Insecticide (कीटकनाशक)",
  },
  {
    keywords: ["fungicide", "fungi", "bactericide", "बुरशीनाशक"],
    value: "Fungicide (बुरशीनाशक)",
  },
  {
    keywords: ["herbicide", "weedicide", "weed", "तणनाशक"],
    value: "Herbicide (तणनाशक)",
  },
  {
    keywords: ["water soluble fertilizer", "wsf", "विद्राव्य खत", "water soluble"],
    value: "Water Soluble Fertilizer (विद्राव्य खते)",
  },
  {
    keywords: ["fertilizer", "खत", "manure"],
    value: "Fertilizer (खत)",
  },
  {
    keywords: ["micronutrient", "micro nutrient", "सूक्ष्म अन्नद्रव्ये", "chelated", "zinc", "boron"],
    value: "Micronutrient (सूक्ष्म अन्नद्रव्ये)",
  },
  {
    keywords: ["plant growth regulator", "pgr", "growth regulator", "संप्रेरके"],
    value: "Plant Growth Regulator (PGR) (संप्रेरके)",
  },
  {
    keywords: ["bio fertilizer", "biofertilizer", "जैविक खत", "bio fert"],
    value: "Bio Fertilizer (जैविक खत)",
  },
  {
    keywords: ["bio pesticide", "biopesticide", "bio pest", "जैविक कीटकनाशक"],
    value: "Bio Pesticide (जैविक कीटकनाशक)",
  },
  {
    keywords: ["seed treatment", "बीजप्रक्रिया"],
    value: "Seed Treatment (बीजप्रक्रिया)",
  },
  {
    keywords: ["seed", "बियाणे"],
    value: "Seeds (बियाणे)",
  },
  {
    keywords: ["adjuvant", "sticker", "spreader", "स्टिकर"],
    value: "Adjuvant / Sticker / Spreader (स्टिकर/स्प्रेडर)",
  },
  {
    keywords: ["organic", "सेंद्रिय"],
    value: "Organic Product (सेंद्रिय उत्पादन)",
  },
  {
    keywords: ["trap", "pheromone", "सापळे"],
    value: "Trap / Pheromone (सापळे)",
  },
  {
    keywords: ["nematicide", "nematocide", "सूत्रकृमीनाशक"],
    value: "Nematocide (सूत्रकृमीनाशक)",
  },
  {
    keywords: ["rodenticide", "rodent", "उंदीरनाशक"],
    value: "Rodenticide (उंदीरनाशक)",
  },
  {
    keywords: ["molluscicide", "mollusc", "snail", "गोगलगायनाशक"],
    value: "Molluscicide (गोगलगायनाशक)",
  },
];

/** Maps a free-text category string to one of the exact dropdown values, or "" if no match. */
export function mapCategory(raw: string): string {
  if (!raw || typeof raw !== "string") return "";
  const lower = raw.toLowerCase().trim();
  for (const { keywords, value } of CATEGORY_MAP) {
    if (keywords.some((k) => lower.includes(k))) return value;
  }
  return "";
}

// ─── MOA mapping ─────────────────────────────────────────────────────────────
// Exact values must match modeOfActions array in AddProductForm.tsx.
const MOA_MAP: Array<{ keywords: string[]; value: string }> = [
  {
    keywords: ["contact + systemic", "contact and systemic", "contact & systemic"],
    value: "Contact + Systemic (स्पर्शजन्य व अंतरप्रवाही)",
  },
  {
    keywords: ["systemic", "अंतरप्रवाही"],
    value: "Systemic (अंतरप्रवाही)",
  },
  {
    keywords: ["contact", "स्पर्शजन्य"],
    value: "Contact (स्पर्शजन्य)",
  },
  {
    keywords: ["translaminar", "ट्रान्सलॅमिनर"],
    value: "Translaminar (ट्रान्सलॅमिनर)",
  },
  {
    keywords: ["stomach poison", "stomach"],
    value: "Stomach Poison (पोटातील विष)",
  },
  {
    keywords: ["fumigant", "fumigation"],
    value: "Fumigant (धुरीजन्य)",
  },
  {
    keywords: ["ovicide", "ovi"],
    value: "Ovicide (अंडीनाशक)",
  },
  {
    keywords: ["larvicide", "larvi"],
    value: "Larvicide (अळीनाशक)",
  },
  {
    keywords: ["adulticide"],
    value: "Adulticide (प्रौढनाशक)",
  },
  {
    keywords: ["growth regulator", "वाढ नियामक"],
    value: "Growth Regulator (वाढ नियामक)",
  },
  {
    keywords: ["protectant", "protective"],
    value: "Protectant (संरक्षक)",
  },
  {
    keywords: ["curative"],
    value: "Curative (निवारक)",
  },
  {
    keywords: ["eradicant"],
    value: "Eradicant (निर्मूलक)",
  },
];

/** Maps a free-text MOA string to one of the exact dropdown values, or "" if no match. */
export function mapModeOfAction(raw: string): string {
  if (!raw || typeof raw !== "string") return "";
  const lower = raw.toLowerCase().trim();
  // Check compound first (contact + systemic before individual terms)
  for (const { keywords, value } of MOA_MAP) {
    if (keywords.some((k) => lower.includes(k))) return value;
  }
  return "";
}

// ─── Dose formatting ─────────────────────────────────────────────────────────
/**
 * Returns "N/A" if the dose string is missing or obviously empty.
 * Otherwise trims and returns as-is (we never compute or convert doses).
 */
export function formatDose(raw: string | undefined | null): string {
  if (!raw || typeof raw !== "string") return "N/A";
  const trimmed = raw.trim();
  if (
    trimmed === "" ||
    trimmed === "N/A" ||
    trimmed === "na" ||
    trimmed === "nil" ||
    trimmed === "लागू नाही" ||
    trimmed === "0"
  )
    return "N/A";
  return trimmed;
}

// ─── Query normalisation ──────────────────────────────────────────────────────
/**
 * Trims, collapses whitespace, strips control chars, caps at 60 chars.
 * Returns null if input is too short (< 2 chars) after cleaning.
 */
export function normalizeSearchQuery(q: string): string | null {
  if (!q || typeof q !== "string") return null;
  // Remove control characters (codepoints 0–31 and 127) entirely, then collapse spaces
  const clean = q
    .replace(/[\x00-\x1F\x7F]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .substring(0, 60);
  if (clean.length < 2) return null;
  return clean;
}

// ─── Main AutoFill mapper ─────────────────────────────────────────────────────
/**
 * A "result" is any object returned from /api/search-products.
 * We map it onto the exact form-field names used in AddProductForm's formData
 * and the Product interface. No invention — only copy or N/A.
 */
export interface ProductFormValues {
  brandName: string;
  marathiName: string;
  companyName: string;
  category: string;
  composition: string;
  compositionEnglish: string;
  modeOfAction: string;
  doseSpray: string;
  doseDrip: string;
  doseDrenching: string;
  doseBasal: string;
  targetCrops: string;
  targetPests: string;
}

export interface SearchResult {
  brandName?: string;
  marathiName?: string;
  companyName?: string;
  category?: string;
  composition?: string;
  compositionEnglish?: string;
  modeOfAction?: string;
  doseSpray?: string;
  doseDrip?: string;
  doseDrenching?: string;
  doseBasal?: string;
  targetCrops?: string;
  targetPests?: string;
  targetDiseases?: string;
  sourceUrl?: string;
  [key: string]: any;
}

/**
 * Converts one search result into form field values ready for AutoFill.
 * Never crashes; missing values → "" or "N/A" for dose fields.
 */
export function toProductFormValues(result: SearchResult): ProductFormValues {
  const str = (v: any): string =>
    v && typeof v === "string" ? v.trim().replace(/\s+/g, " ") : "";

  const brandName = str(result?.brandName);
  const marathiName = str(result?.marathiName);
  const companyName = str(result?.companyName);

  // Category: try mapped value first, then raw if it already matches a known value
  const rawCategory = str(result?.category);
  const category = mapCategory(rawCategory) || "";

  // Composition: prefer compositionEnglish, fallback to composition
  const compositionEnglish =
    str(result?.compositionEnglish) || str(result?.composition);
  const composition = str(result?.composition) || compositionEnglish;

  // MOA
  const rawMoa = str(result?.modeOfAction);
  const modeOfAction = mapModeOfAction(rawMoa) || "";

  // Doses — always "N/A" if not found
  const doseSpray = formatDose(result?.doseSpray);
  const doseDrip = formatDose(result?.doseDrip);
  const doseDrenching = formatDose(result?.doseDrenching);
  const doseBasal = formatDose(result?.doseBasal);

  // Pest/disease: merge targetPests and targetDiseases from source
  const rawPests = str(result?.targetPests);
  const rawDiseases = str(result?.targetDiseases);
  const targetPests =
    rawPests && rawDiseases
      ? `${rawPests}, ${rawDiseases}`
      : rawPests || rawDiseases;

  const targetCrops = str(result?.targetCrops);

  return {
    brandName,
    marathiName,
    companyName,
    category,
    composition,
    compositionEnglish,
    modeOfAction,
    doseSpray,
    doseDrip,
    doseDrenching,
    doseBasal,
    targetCrops,
    targetPests,
  };
}

// ─── Grouping helpers ─────────────────────────────────────────────────────────
/**
 * Returns a map of { companyName → count }.
 * Keys are normalised (title-case first word). "All" key is always included.
 */
export function groupByCompany(results: SearchResult[]): Map<string, number> {
  const map = new Map<string, number>();
  if (!Array.isArray(results)) return map;
  map.set("All", results.length);
  for (const r of results) {
    const co = (r?.companyName || "").trim();
    if (!co) continue;
    map.set(co, (map.get(co) ?? 0) + 1);
  }
  return map;
}

/**
 * Returns a map of { category (mapped) → count }.
 * "All" key is always included.
 */
export function groupByCategory(results: SearchResult[]): Map<string, number> {
  const map = new Map<string, number>();
  if (!Array.isArray(results)) return map;
  map.set("All", results.length);
  for (const r of results) {
    const cat = mapCategory(r?.category || "") || (r?.category || "").trim() || "Other";
    map.set(cat, (map.get(cat) ?? 0) + 1);
  }
  return map;
}

// ─── Duplicate detection ──────────────────────────────────────────────────────
/**
 * Returns the existing product if a case-insensitive brand-name match is found,
 * ignoring spaces and common punctuation. Returns null if no match.
 */
export function findDuplicate(
  existingProducts: Array<{ brandName?: string; [key: string]: any }>,
  brandName: string
): any | null {
  if (!Array.isArray(existingProducts) || !brandName) return null;

  // Normalise: lowercase, strip spaces/punctuation/slashes.
  // For brands that contain Devanagari after a slash (e.g. "Saaf / साफ"),
  // we also check just the first segment before "/" so "Saaf" matches.
  const normalize = (s: string) =>
    (s || "")
      .split("/")[0]           // take only the English part before "/"
      .toLowerCase()
      .replace(/[\s\-\\.,']+/g, "");

  const target = normalize(brandName);
  if (!target) return null;
  return (
    existingProducts.find((p) => {
      const pName = normalize(p?.brandName || "");
      return pName && pName === target;
    }) ?? null
  );
}

// ─── Slow / timed-out online search fallback ──────────────────────────────────
export const SLOW_SEARCH_MESSAGES = {
  en: "Online search is slow right now. Local results are shown below. Try again in a minute.",
  mr: "ऑनलाइन शोध सध्या संथ आहे. खाली स्थानिक निकाल दाखवले आहेत. एक मिनिटाने पुन्हा प्रयत्न करा.",
} as const;

export function getSlowSearchMessage(isEn: boolean): string {
  return isEn ? SLOW_SEARCH_MESSAGES.en : SLOW_SEARCH_MESSAGES.mr;
}

export const SERVER_WAIT_MESSAGES = {
  en: "Server is slow right now. Please try again in a minute.",
  mr: "सर्व्हर सध्या धीमा आहे. कृपया एका मिनिटानंतर पुन्हा प्रयत्न करा.",
} as const;

export function getServerWaitMessage(isEn: boolean): string {
  return isEn ? SERVER_WAIT_MESSAGES.en : SERVER_WAIT_MESSAGES.mr;
}

export function isSearchTimeoutError(error: unknown): boolean {
  const name = (error as any)?.name || "";
  const message = typeof error === "string" ? error : (error as any)?.message || "";
  return name === "AbortError" || /timed?\s*out/i.test(String(message));
}

export function resolveOnlineSearchFallback<T>(options: {
  error: unknown;
  localResults: T[];
  isEn: boolean;
}): { results: T[]; message: string; isTimeout: boolean } {
  const isTimeout = isSearchTimeoutError(options.error);
  return {
    results: Array.isArray(options.localResults) ? options.localResults : [],
    message: getSlowSearchMessage(options.isEn),
    isTimeout,
  };
}

export function resolveEmptyApiUrlState(isEn: boolean): {
  isSearching: false;
  searchError: string;
} {
  return {
    isSearching: false,
    searchError: getSlowSearchMessage(isEn),
  };
}

export type AdviceFetchPhase = "idle" | "loading" | "failed" | "loaded";

export function resolveAdviceStatus(phase: AdviceFetchPhase): {
  showOfflineBadge: boolean;
  showRetry: boolean;
  isFetchButtonDisabled: boolean;
} {
  return {
    showOfflineBadge: phase === "failed",
    showRetry: phase === "failed",
    isFetchButtonDisabled: phase === "loading",
  };
}
