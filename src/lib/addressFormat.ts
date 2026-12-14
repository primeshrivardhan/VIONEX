/**
 * addressFormat.ts – Pure, side-effect-free helpers for formatting and
 * normalising geocoder output into a clean, structured address string.
 * No React, no Firebase, no network calls.
 */

// ─── Stored-value normalisers ────────────────────────────────────────────────

/**
 * Round a coordinate to 6 decimal places and return as a number.
 * Prevents floating-point drift in Firestore.
 */
export function toStoredCoord(n: number): number {
  return Number(n.toFixed(6));
}

/**
 * Return a 6-digit pincode string, or "" if the input is not exactly 6 digits.
 */
export function toStoredPincode(s: string | number | undefined | null): string {
  const digits = String(s ?? '').replace(/\D/g, '');
  return digits.length === 6 ? digits : '';
}

/**
 * Return true only when lat and lng are finite, non-zero numbers within valid
 * geographic bounds ([-90, 90] and [-180, 180]).
 */
export function canShowMapLink(lat: unknown, lng: unknown): boolean {
  if (typeof lat !== 'number' || typeof lng !== 'number') return false;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  if (lat === 0 || lng === 0) return false;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return false;
  return true;
}

export interface LocationForSaveResult {
  lat?: number;
  lon?: number;
}

/**
 * Choose coordinates safe to save:
 * - Prefer rounded (nextLat, nextLon) when valid (`canShowMapLink`).
 * - Otherwise keep rounded (prevLat, prevLon) when valid.
 * - Otherwise omit both keys (`{}`) so invalid values never reach Firestore.
 */
export function locationForSave(
  prevLat: unknown,
  prevLon: unknown,
  nextLat: unknown,
  nextLon: unknown
): LocationForSaveResult {
  if (canShowMapLink(nextLat, nextLon)) {
    return {
      lat: toStoredCoord(nextLat as number),
      lon: toStoredCoord(nextLon as number),
    };
  }
  if (canShowMapLink(prevLat, prevLon)) {
    return {
      lat: toStoredCoord(prevLat as number),
      lon: toStoredCoord(prevLon as number),
    };
  }
  return {};
}

// ─── Area / place extraction ─────────────────────────────────────────────────

export interface AreaAndPlace {
  /** Fine-grained locality: suburb / neighbourhood / hamlet / quarter / residential */
  area: string;
  /** Named settlement: village → town → city (never country) */
  place: string;
}

/**
 * Extract the two most useful human-readable parts from a parsed Nominatim address:
 *  - `area`  : suburb | neighbourhood | hamlet | quarter | residential
 *  - `place` : village | town | city
 *
 * Pass the raw `data.address` object from Nominatim, not the already-parsed object.
 * If `parsed` is the result of `parseNominatim`, pass `parsed._raw` if you kept it,
 * or the original Nominatim `data.address` object directly.
 */
export function pickAreaAndPlace(addr: Record<string, string | undefined>): AreaAndPlace {
  const area =
    addr.suburb ||
    addr.neighbourhood ||
    addr.hamlet ||
    addr.quarter ||
    addr.residential ||
    '';

  const place =
    addr.village ||
    addr.town ||
    addr.city ||
    addr.municipality ||
    '';

  return {
    area: area.trim(),
    place: place.trim(),
  };
}

// ─── De-duplication helpers ──────────────────────────────────────────────────

/** Strip common administrative noise words for de-dup comparison. */
function normForDedup(s: string): string {
  return s
    .toLowerCase()
    .replace(/\b(district|dist\.?|taluka|tahsil|tehsil|tal\.?|india)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Remove consecutive duplicate tokens (case-insensitive, ignoring "District",
 * "Taluka", "Tehsil"). Example: ["Sangli", "Sangli", "Maharashtra"] → ["Sangli", "Maharashtra"].
 */
function dedupConsecutive(parts: string[]): string[] {
  const result: string[] = [];
  for (const p of parts) {
    if (!p) continue;
    const norm = normForDedup(p);
    if (result.length === 0 || normForDedup(result[result.length - 1]) !== norm) {
      result.push(p);
    }
  }
  return result;
}

// ─── Main formatter ──────────────────────────────────────────────────────────

export interface AddressParts {
  /** Optional landmark / house number put first */
  landmark?: string;
  /** Colony / suburb / neighbourhood (the "area") */
  area?: string;
  /** Village, town, or city name */
  place?: string;
  /** Taluka / tehsil name (without the word "Taluka") */
  taluka?: string;
  /** District name (without the word "District") */
  district?: string;
  /** State name */
  state?: string;
  /** 6-digit pincode */
  pincode?: string;
  // country is intentionally not a field — it is never appended
}

/**
 * Build a clean, de-duplicated, delivery-app-style address string.
 *
 * Order: landmark, area, place, taluka, district, state pincode
 *
 * Rules:
 *  - Never appends country ("India").
 *  - Strips the words "District" / "Taluka" / "Tehsil" from names before dedup.
 *  - Removes consecutive duplicates (case-insensitive, noise-word-aware).
 *  - Joins with ", " except state+pincode are joined with " ".
 *  - Trims and collapses whitespace.
 *  - Caps result at 200 characters.
 */
export function formatAddress(parts: AddressParts): string {
  const {
    landmark = '',
    area = '',
    place = '',
    taluka = '',
    district = '',
    state = '',
    pincode = '',
  } = parts;

  // Clean individual parts: strip noise words, trim
  const cleanPart = (s: string) =>
    s
      .replace(/\b(district|dist\.?|taluka|tahsil|tehsil|tal\.?)\b/gi, '')
      .replace(/\s+/g, ' ')
      .trim();

  const rawParts = [
    cleanPart(landmark),
    cleanPart(area),
    cleanPart(place),
    cleanPart(taluka),
    cleanPart(district),
    cleanPart(state),
  ].filter(Boolean);

  const deduped = dedupConsecutive(rawParts);

  // State + pincode go together if both present; pincode alone joins normally
  let joined: string;
  if (pincode && deduped.length > 0) {
    const last = deduped[deduped.length - 1];
    // If the last segment is state, attach pincode with a space
    if (cleanPart(state) && normForDedup(last) === normForDedup(cleanPart(state))) {
      const withoutLast = deduped.slice(0, -1);
      const statePincode = `${last} ${pincode}`;
      joined = [...withoutLast, statePincode].join(', ');
    } else {
      joined = [...deduped, pincode].join(', ');
    }
  } else {
    joined = deduped.join(', ');
  }

  const trimmed = joined.replace(/\s+/g, ' ').trim();
  return trimmed.length > 200 ? trimmed.slice(0, 197) + '...' : trimmed;
}

// ─── Village fallback ────────────────────────────────────────────────────────

export interface VillageFallbackResult {
  /** The village string to set in the form dropdown (a real village name or 'OTHER') */
  village: string;
  /** True when "other village" manual text should be shown */
  isOtherVillage: boolean;
  /** The manual text to prefill (the place name when isOtherVillage is true) */
  detectedVillage: string;
}

/**
 * Find the best village to put in the form dropdown, trying multiple
 * Nominatim place-name candidates in order.
 *
 * Order tried: village → hamlet → town → city → suburb → area (neighbourhood).
 * For each candidate: if it matches the taluka's village list → use it directly.
 * If none matches but at least one candidate name exists → return OTHER + that name
 * so the form can show a manual-entry field pre-filled with a real place name.
 *
 * Never guesses a distant fuzzy match (maxDistance = 2 for exact/near-exact only).
 *
 * @param candidates  Place-name candidates from Nominatim address object, in priority order.
 * @param villageList The list of known villages for the matched taluka.
 * @param bestMatchFn The same `bestMatch` function used elsewhere (injected to avoid circular deps).
 */
export function villageWithFallback(
  candidates: string[],
  villageList: string[],
  bestMatchFn: (name: string, options: string[], maxDistance?: number) => string | null
): VillageFallbackResult {
  // 1. Try each candidate against the village list
  for (const candidate of candidates) {
    if (!candidate) continue;
    const matched = bestMatchFn(candidate, villageList, 2);
    if (matched) {
      return { village: matched, isOtherVillage: false, detectedVillage: candidate };
    }
  }

  // 2. No list match — use the first non-empty candidate as manual text
  const firstReal = candidates.find(c => Boolean(c)) || '';
  if (firstReal) {
    return { village: 'OTHER', isOtherVillage: true, detectedVillage: firstReal };
  }

  // 3. No place name at all
  return { village: '', isOtherVillage: false, detectedVillage: '' };
}

// ─── District / Taluka change helpers ───────────────────────────────────────

export interface LocationChangeState {
  district: string;
  taluka: string;
  village: string;
  dealer: string;
  isManualVillage: boolean;
}

export interface StateChangeState extends LocationChangeState {
  state: string;
}

/**
 * State change keeps any typed/selected village text intact while resetting
 * district (Yavatmal for Maharashtra, else empty), taluka, and dealer.
 */
export function resolveStateChange(
  prev: Pick<LocationChangeState, 'taluka' | 'village' | 'dealer' | 'isManualVillage'>,
  nextState: string
): StateChangeState {
  return {
    state: nextState,
    district: nextState === 'Maharashtra' ? 'Yavatmal' : '',
    taluka: '',
    village: prev.village,
    dealer: '',
    isManualVillage: prev.isManualVillage,
  };
}

/**
 * District change keeps any typed/selected village text intact while resetting
 * taluka and dealer for the newly chosen district.
 */
export function resolveDistrictChange(
  prev: Pick<LocationChangeState, 'taluka' | 'village' | 'dealer' | 'isManualVillage'>,
  nextDistrict: string
): LocationChangeState {
  return {
    district: nextDistrict,
    taluka: '',
    village: prev.village,
    dealer: '',
    isManualVillage: prev.isManualVillage,
  };
}

/**
 * Taluka change clears village only when taluka actually changes and the village
 * is neither in the new taluka's list nor a manual "other village" entry.
 */
export function resolveTalukaChange(
  prev: Pick<LocationChangeState, 'district' | 'taluka' | 'village' | 'dealer' | 'isManualVillage'>,
  nextTaluka: string,
  newTalukaVillages: string[]
): LocationChangeState {
  if (nextTaluka === prev.taluka) {
    return {
      district: prev.district,
      taluka: nextTaluka,
      village: prev.village,
      dealer: prev.dealer,
      isManualVillage: prev.isManualVillage,
    };
  }

  const trimmedVillage = (prev.village || '').trim();
  const matched = trimmedVillage
    ? newTalukaVillages.find(
        (v) => v.trim().toLowerCase() === trimmedVillage.toLowerCase()
      )
    : undefined;

  if (matched) {
    return {
      district: prev.district,
      taluka: nextTaluka,
      village: matched,
      dealer: '',
      isManualVillage: false,
    };
  }

  if (prev.isManualVillage && trimmedVillage) {
    return {
      district: prev.district,
      taluka: nextTaluka,
      village: prev.village,
      dealer: '',
      isManualVillage: true,
    };
  }

  return {
    district: prev.district,
    taluka: nextTaluka,
    village: '',
    dealer: '',
    isManualVillage: false,
  };
}
