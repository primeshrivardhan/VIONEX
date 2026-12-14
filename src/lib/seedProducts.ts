import { collection, doc, getDocsFromServer, runTransaction } from "firebase/firestore";
import { standardizeCompanyName } from "./company-helper";

export const SEED_PRODUCTS_ENABLED = false;
export const SEED_FLAG_KEY = "vionex_seed_products_v1";

export type SeedSkipReason =
  | "same id"
  | "same name and company"
  | "duplicate inside the seed list"
  | "missing brandName";

export interface SeedPlanCreateItem {
  id: string;
  data: Record<string, any>;
}

export interface SeedPlanSkippedItem {
  name: string;
  reason: SeedSkipReason;
}

export interface SeedPlanResult {
  toCreate: SeedPlanCreateItem[];
  skipped: SeedPlanSkippedItem[];
}

export function normalizeProductName(name: string): string {
  if (!name || typeof name !== "string") return "";
  return name
    .replace(/\([^)]*\)/g, " ")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeSeedCompany(companyName: string): string {
  if (!companyName || typeof companyName !== "string") return "";
  const standardized = standardizeCompanyName(companyName);
  return standardized
    .join(" ")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export function buildSeedSlug(normName: string, normCompany: string): string {
  const combined = `${normName} ${normCompany}`.trim().toLowerCase();
  let slug = combined
    .replace(/[^a-z0-9\u0900-\u097f\s-]/g, " ")
    .trim()
    .replace(/[\s-]+/g, "-")
    .replace(/^-+|-+$/g, "");

  if (slug.length > 60) {
    slug = slug.slice(0, 60).replace(/-+$/g, "");
  }

  return slug || "product";
}

export function buildSeedId(brandName: string, companyName: string): string {
  const normName = normalizeProductName(brandName);
  const normCompany = normalizeSeedCompany(companyName);
  return `seed-${buildSeedSlug(normName, normCompany)}`;
}

export function planSeedProducts(
  existing: Array<Record<string, any>>,
  seeds: Array<Record<string, any>>
): SeedPlanResult {
  const existingIds = new Set<string>();
  const existingKeys = new Set<string>();

  for (const item of existing || []) {
    if (!item || typeof item !== "object") continue;
    if (typeof item.id === "string" && item.id.trim()) {
      existingIds.add(item.id.trim());
    }
    const rawName =
      typeof item.brandName === "string" && item.brandName.trim()
        ? item.brandName
        : typeof item.name === "string"
        ? item.name
        : "";
    const normName = normalizeProductName(rawName);
    if (normName) {
      const normCompany = normalizeSeedCompany(
        typeof item.companyName === "string" ? item.companyName : ""
      );
      existingKeys.add(`${normName}::${normCompany}`);
    }
  }

  const seenSeedIds = new Set<string>();
  const seenSeedKeys = new Set<string>();
  const toCreate: SeedPlanCreateItem[] = [];
  const skipped: SeedPlanSkippedItem[] = [];

  for (const seed of seeds || []) {
    const rawBrand =
      seed && typeof seed.brandName === "string" ? seed.brandName.trim() : "";

    if (!rawBrand) {
      const fallbackName =
        seed && typeof seed.name === "string" && seed.name.trim()
          ? seed.name.trim()
          : "(missing brandName)";
      skipped.push({ name: fallbackName, reason: "missing brandName" });
      continue;
    }

    const rawCompany =
      seed && typeof seed.companyName === "string" ? seed.companyName : "";
    const normName = normalizeProductName(rawBrand);
    const normCompany = normalizeSeedCompany(rawCompany);
    const key = `${normName}::${normCompany}`;
    const id = `seed-${buildSeedSlug(normName, normCompany)}`;

    if (existingIds.has(id)) {
      skipped.push({ name: seed.brandName, reason: "same id" });
      continue;
    }

    if (normName && existingKeys.has(key)) {
      skipped.push({ name: seed.brandName, reason: "same name and company" });
      continue;
    }

    if (seenSeedIds.has(id) || (normName && seenSeedKeys.has(key))) {
      skipped.push({
        name: seed.brandName,
        reason: "duplicate inside the seed list",
      });
      continue;
    }

    seenSeedIds.add(id);
    if (normName) seenSeedKeys.add(key);

    const { id: _ignoredId, notes: _ignoredNotes, ...sourceFields } = seed;
    toCreate.push({ id, data: sourceFields });
  }

  return { toCreate, skipped };
}

export function isSeedAllowedUser(user: any): boolean {
  if (!user || user.type === "farmer") return false;
  const isAdminOrAdminRole =
    user?.data?.role === "admin" || user?.type === "admin";
  const isConsultant =
    user?.type === "user" && user?.data?.role === "consultant";
  return Boolean(isAdminOrAdminRole || isConsultant);
}

let isSeedingInFlight = false;

export async function seedProductsIfNeeded(user: any): Promise<void> {
  if (!SEED_PRODUCTS_ENABLED || isSeedingInFlight) return;
  if (!isSeedAllowedUser(user)) return;
  if (typeof window === "undefined") return;

  try {
    if (window.localStorage.getItem(SEED_FLAG_KEY) === "true") {
      return;
    }
  } catch {
    return;
  }

  if (typeof navigator !== "undefined" && navigator.onLine === false) return;

  isSeedingInFlight = true;
  try {
    const [{ db }, { PRESEEDED_PRODUCTS }, { NEW_PRODUCTS }] = await Promise.all([
      import("./firebase"),
      import("./preseeded-products"),
      import("../scripts/additional-products"),
    ]);
    if (!db) return;

    const serverSnapshot = await getDocsFromServer(collection(db, "products"));
    const existing = serverSnapshot.docs.map((d) => ({
      ...d.data(),
      id: d.id,
    }));

    const plan = planSeedProducts(existing, [
      ...PRESEEDED_PRODUCTS,
      ...NEW_PRODUCTS,
    ]);

    let hadError = false;
    for (const item of plan.toCreate) {
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        hadError = true;
        break;
      }
      try {
        await runTransaction(db, async (transaction) => {
          const docRef = doc(db, "products", item.id);
          const snap = await transaction.get(docRef);
          if (snap.exists()) {
            return;
          }
          transaction.set(docRef, item.data);
        });
      } catch {
        hadError = true;
        break;
      }
    }

    if (!hadError) {
      try {
        window.localStorage.setItem(SEED_FLAG_KEY, "true");
      } catch {
        // Ignore storage write errors
      }
    }
  } catch {
    // Fail quietly without setting the done flag so next start retries
  } finally {
    isSeedingInFlight = false;
  }
}
