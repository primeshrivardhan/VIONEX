/**
 * preciseLocation.ts – Accurate GPS location acquisition & village-level reverse geocoding.
 * Uses Capacitor Geolocation on native Android and navigator.geolocation on Web.
 *
 * Speed strategy:
 *  1. Immediate coarse fix (enableHighAccuracy: false, maximumAge 60 s, timeout 3 s)
 *     → shows something on screen within ~1-2 s.
 *  2. Parallel Nominatim + BigDataCloud lookups on the first fix.
 *  3. High-accuracy watchPosition in background (stops at ≤ 30 m or 8 s).
 *  4. Each new GPS reading that improves by ≥ 10 m triggers a new address lookup,
 *     unless the position moved < 25 m from the already-resolved address.
 */

import { fetchWithTimeout } from './fetchWithTimeout';
import { parseNominatim, ParsedAddress } from './addressMatch';

// ─── Public types ─────────────────────────────────────────────────────────────

export interface PreciseLocationResult {
  lat: number;
  lng: number;
  accuracyM: number | null;
  address?: ParsedAddress | null;
  isOffline?: boolean;
  warning?: string;
  /** True while accuracy > 100 m (show "approximate" badge) */
  isApproximate?: boolean;
}

export interface LocationProgress {
  lat: number;
  lng: number;
  accuracyM: number | null;
  address?: ParsedAddress | null;
  isOffline?: boolean;
  isApproximate?: boolean;
  /** Final = true when the watch has stopped */
  isFinal: boolean;
}

// ─── In-memory geocoding cache (4-decimal key) ────────────────────────────────
const geocodeCache = new Map<string, ParsedAddress>();

// ─── Nominatim throttle (≥ 1 request / second) ───────────────────────────────
let lastNominatimCallTime = 0;
let nominatimInFlight = false;

async function throttleNominatim(): Promise<void> {
  const now = Date.now();
  const elapsed = now - lastNominatimCallTime;
  if (elapsed < 1100) {
    await new Promise(resolve => setTimeout(resolve, 1100 - elapsed));
  }
  lastNominatimCallTime = Date.now();
}

// ─── Cache key (4 decimal places ≈ 11 m precision) ───────────────────────────
function cacheKey(lat: number, lng: number): string {
  return `${lat.toFixed(4)}_${lng.toFixed(4)}`;
}

// ─── Haversine distance in metres ────────────────────────────────────────────
function distanceM(
  lat1: number, lng1: number,
  lat2: number, lng2: number
): number {
  const R = 6_371_000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// ─── Permission check / request ──────────────────────────────────────────────
async function ensurePermission(): Promise<void> {
  if (typeof window === 'undefined') return;
  const isNative = Boolean(
    (window as any).Capacitor?.isNativePlatform?.() || (window as any).Capacitor
  );
  if (!isNative) return;

  try {
    const { Geolocation } = await import('@capacitor/geolocation');
    let perm = await Geolocation.checkPermissions();

    if (perm.location === 'prompt' || perm.location === 'prompt-with-rationale') {
      perm = await Geolocation.requestPermissions();
    }
    if (perm.location === 'denied') {
      throw new Error('PERMISSION_DENIED');
    }
    if (perm.coarseLocation === 'granted' && perm.location !== 'granted') {
      try {
        const { Toast } = await import('@capacitor/toast');
        await Toast.show({
          text: 'अचूक लोकेशन परवानगी द्या / Please allow precise location',
          duration: 'short',
        });
      } catch { /* ignore */ }
    }
  } catch (e: any) {
    if (e?.message === 'PERMISSION_DENIED') throw e;
    console.warn('Permission check fallback:', e);
  }
}

// ─── Single Nominatim reverse-geocode call ────────────────────────────────────
async function nominatimLookup(lat: number, lng: number): Promise<ParsedAddress | null> {
  if (nominatimInFlight) return null; // in-flight guard
  nominatimInFlight = true;
  try {
    await throttleNominatim();
    // Privacy: only lat, lon, language, format — no user identifiers
    const url =
      `https://nominatim.openstreetmap.org/reverse` +
      `?format=jsonv2&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1&accept-language=en`;

    let data: any;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetchWithTimeout(url, undefined, 8000);
        if (res.ok) {
          data = await res.json();
          break;
        }
      } catch (err) {
        if (attempt === 0) {
          // one automatic retry after 1 s
          await new Promise(r => setTimeout(r, 1000));
        }
      }
    }
    if (data?.address) {
      const parsed = parseNominatim(data);
      if (parsed.district || parsed.taluka || parsed.village) {
        return parsed;
      }
    }
  } finally {
    nominatimInFlight = false;
  }
  return null;
}

// ─── BigDataCloud reverse-geocode call ───────────────────────────────────────
async function bigDataCloudLookup(lat: number, lng: number): Promise<ParsedAddress | null> {
  try {
    const url =
      `https://api.bigdatacloud.net/data/reverse-geocode-client` +
      `?latitude=${lat}&longitude=${lng}&localityLanguage=en`;
    const res = await fetchWithTimeout(url, undefined, 8000);
    if (!res.ok) return null;
    const data = await res.json();
    if (!data) return null;

    const admin = Array.isArray(data.localityInfo?.administrative)
      ? data.localityInfo.administrative
      : [];
    const distObj = admin.find(
      (a: any) => /district|division|county/i.test(a.description || '') || a.order === 5
    );
    const talukaObj = admin.find(
      (a: any) => /subdistrict|taluk|tehsil|block|mandal/i.test(a.description || '') || a.order === 6
    );
    const villageObj = admin.find(
      (a: any) =>
        /locality|village|neighbourhood|ward/i.test(a.description || '') || a.order >= 7
    );
    const pincodeMatch = (data.postcode || '').match(/^\d{6}$/);

    return {
      village: data.locality || villageObj?.name || '',
      taluka: talukaObj?.name || '',
      district: distObj?.name || '',
      state: data.principalSubdivision || '',
      pincode: pincodeMatch ? pincodeMatch[0] : '',
      fullAddress: [
        data.locality,
        data.city,
        distObj?.name,
        data.principalSubdivision,
      ]
        .filter(Boolean)
        .join(', '),
      countryCode: String(data.countryCode || 'in').toLowerCase(),
      country: data.countryName || 'India',
    };
  } catch {
    return null;
  }
}

// ─── Parallel reverse-geocode: Nominatim + BigDataCloud ──────────────────────
/**
 * Runs Nominatim and BigDataCloud in parallel.
 * Whichever resolves first fills District/State/PIN.
 * Nominatim result is preferred for Village/Taluka (it has finer detail).
 * A BigDataCloud city-level answer never overwrites a Nominatim village-level answer.
 */
async function reverseGeocodeParallel(
  lat: number,
  lng: number
): Promise<{ address: ParsedAddress | null; isOffline?: boolean }> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { address: null, isOffline: true };
  }

  const key = cacheKey(lat, lng);
  if (geocodeCache.has(key)) {
    return { address: geocodeCache.get(key)! };
  }

  // Fire both in parallel
  const [nomResult, bdcResult] = await Promise.allSettled([
    nominatimLookup(lat, lng),
    bigDataCloudLookup(lat, lng),
  ]);

  const nom = nomResult.status === 'fulfilled' ? nomResult.value : null;
  const bdc = bdcResult.status === 'fulfilled' ? bdcResult.value : null;

  let merged: ParsedAddress | null = null;

  if (nom) {
    // Use Nominatim as the primary source
    merged = { ...nom };
    // If BDC arrived and Nominatim has gaps (city-level only), supplement carefully
    if (bdc && !nom.village && bdc.village) {
      merged = { ...merged, village: bdc.village };
    }
  } else if (bdc) {
    // Nominatim failed completely — use BDC
    merged = { ...bdc };
  }

  if (merged && (merged.district || merged.taluka || merged.village)) {
    geocodeCache.set(key, merged);
  }

  return { address: merged };
}

// ─── Main streaming API ───────────────────────────────────────────────────────

/**
 * Acquire position and address using a two-phase strategy:
 *
 * Phase 1 (~1-2 s): Quick coarse fix (enableHighAccuracy: false, maximumAge 60 s).
 *   - Immediately starts parallel Nominatim + BDC lookups.
 *   - Calls `onUpdate` with the first result + isApproximate flag.
 *
 * Phase 2 (~up to 8 s): High-accuracy watchPosition.
 *   - Each reading better by ≥ 10 m triggers an address refresh,
 *     unless the position moved < 25 m from the already-resolved point.
 *   - Stops at accuracy ≤ 30 m or after 8 s.
 *   - Calls `onUpdate` with each improvement + isFinal = true on last one.
 *
 * The caller is responsible for clearing the watch via the returned `cancel()`.
 * Always call `cancel()` on unmount, Back press, or error.
 *
 * GPS is NOT started when the form opens. It starts only when this function is called.
 */
export function startPreciseLocation(
  onUpdate: (result: LocationProgress) => void
): { cancel: () => void } {
  let cancelled = false;
  let watchIdWeb: number | null = null;
  let watchIdNative: string | null = null;
  let timer8s: ReturnType<typeof setTimeout> | null = null;
  let isDone = false;

  // The lat/lng of the last address lookup (for the 25 m reuse guard)
  let lastResolvedLat: number | null = null;
  let lastResolvedLng: number | null = null;

  // Best GPS reading seen so far
  let bestAccuracy = Infinity;

  async function doCancel() {
    if (isDone) return;
    isDone = true;
    if (timer8s !== null) clearTimeout(timer8s);
    if (watchIdWeb !== null && typeof navigator !== 'undefined') {
      navigator.geolocation.clearWatch(watchIdWeb);
      watchIdWeb = null;
    }
    if (watchIdNative !== null) {
      try {
        const { Geolocation } = await import('@capacitor/geolocation');
        await Geolocation.clearWatch({ id: watchIdNative });
        watchIdNative = null;
      } catch { /* ignore */ }
    }
  }

  async function handleCoords(
    lat: number,
    lng: number,
    accuracyM: number,
    isFinalForcedByTimeout: boolean
  ) {
    if (cancelled || isDone) return;

    const improvement = bestAccuracy - accuracyM;
    if (accuracyM >= bestAccuracy && !isFinalForcedByTimeout) return; // not better
    bestAccuracy = Math.min(bestAccuracy, accuracyM);

    // Determine whether to re-fetch address:
    // Skip if position moved < 25 m from the last resolved point
    let skipAddressLookup = false;
    if (lastResolvedLat !== null && lastResolvedLng !== null) {
      const moved = distanceM(lastResolvedLat, lastResolvedLng, lat, lng);
      if (moved < 25 && improvement < 10) {
        skipAddressLookup = true;
      }
    }

    const isApproximate = accuracyM > 100;
    const isFinal =
      isFinalForcedByTimeout || accuracyM <= 30;

    if (skipAddressLookup) {
      // Reuse cached address
      const cached = geocodeCache.get(cacheKey(lastResolvedLat!, lastResolvedLng!)) ||
                     geocodeCache.get(cacheKey(lat, lng)) ||
                     null;
      onUpdate({
        lat: Number(lat.toFixed(6)),
        lng: Number(lng.toFixed(6)),
        accuracyM: Math.round(accuracyM),
        address: cached,
        isApproximate,
        isFinal,
      });
    } else {
      // Emit immediately with no address (shows coordinates fast)
      const cached = geocodeCache.get(cacheKey(lat, lng));
      onUpdate({
        lat: Number(lat.toFixed(6)),
        lng: Number(lng.toFixed(6)),
        accuracyM: Math.round(accuracyM),
        address: cached || null,
        isApproximate,
        isFinal: false,
      });

      // Fetch address in parallel
      lastResolvedLat = lat;
      lastResolvedLng = lng;
      const { address, isOffline } = await reverseGeocodeParallel(lat, lng);

      if (!cancelled) {
        onUpdate({
          lat: Number(lat.toFixed(6)),
          lng: Number(lng.toFixed(6)),
          accuracyM: Math.round(accuracyM),
          address,
          isOffline,
          isApproximate,
          isFinal,
        });
      }
    }

    if (isFinal && !isDone) {
      await doCancel();
    }
  }

  async function run() {
    try {
      await ensurePermission();
    } catch (e: any) {
      if (e?.message === 'PERMISSION_DENIED') {
        onUpdate({
          lat: 0, lng: 0, accuracyM: null, isFinal: true,
          address: null, isApproximate: true,
        });
        return;
      }
    }

    if (cancelled) return;

    const isNative =
      typeof window !== 'undefined' &&
      Boolean(
        (window as any).Capacitor?.isNativePlatform?.() ||
          (window as any).Capacitor
      );

    // ── Phase 1: quick coarse fix ────────────────────────────────────────────
    const firstFix: Promise<{ latitude: number; longitude: number; accuracy: number } | null> =
      new Promise(resolve => {
        const opts = {
          enableHighAccuracy: false,
          maximumAge: 60_000,
          timeout: 3_000,
        };

        if (isNative) {
          import('@capacitor/geolocation')
            .then(({ Geolocation }) =>
              Geolocation.getCurrentPosition({
                enableHighAccuracy: false,
                maximumAge: 60_000,
                timeout: 3_000,
              })
            )
            .then(pos =>
              resolve({
                latitude: pos.coords.latitude,
                longitude: pos.coords.longitude,
                accuracy: pos.coords.accuracy,
              })
            )
            .catch(() => resolve(null));
        } else if (typeof navigator !== 'undefined' && 'geolocation' in navigator) {
          navigator.geolocation.getCurrentPosition(
            pos =>
              resolve({
                latitude: pos.coords.latitude,
                longitude: pos.coords.longitude,
                accuracy: pos.coords.accuracy,
              }),
            () => resolve(null),
            opts
          );
        } else {
          resolve(null);
        }
      });

    const coarse = await firstFix;
    if (cancelled) return;

    if (coarse) {
      // Show first result immediately (Phase 1)
      await handleCoords(coarse.latitude, coarse.longitude, coarse.accuracy, false);
      if (isDone) return; // already accurate enough
    }

    // ── Phase 2: high-accuracy watch (up to 8 s) ─────────────────────────────
    if (cancelled) return;

    // 8-second hard stop
    timer8s = setTimeout(async () => {
      if (!isDone) {
        // Emit final with whatever we have
        const lat = lastResolvedLat ?? coarse?.latitude ?? 0;
        const lng = lastResolvedLng ?? coarse?.longitude ?? 0;
        const cached = geocodeCache.get(cacheKey(lat, lng)) || null;
        onUpdate({
          lat: Number(lat.toFixed(6)),
          lng: Number(lng.toFixed(6)),
          accuracyM: bestAccuracy === Infinity ? null : Math.round(bestAccuracy),
          address: cached,
          isApproximate: bestAccuracy > 100,
          isFinal: true,
        });
        await doCancel();
      }
    }, 8_000);

    if (isNative) {
      try {
        const { Geolocation } = await import('@capacitor/geolocation');
        const id = await Geolocation.watchPosition(
          { enableHighAccuracy: true },
          (pos, err) => {
            if (err || !pos) return;
            handleCoords(
              pos.coords.latitude,
              pos.coords.longitude,
              pos.coords.accuracy,
              false
            );
          }
        );
        watchIdNative = id;
      } catch { /* ignore */ }
    } else if (typeof navigator !== 'undefined' && 'geolocation' in navigator) {
      watchIdWeb = navigator.geolocation.watchPosition(
        pos => {
          handleCoords(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy, false);
        },
        err => {
          console.warn('Browser watchPosition error:', err);
        },
        { enableHighAccuracy: true, timeout: 8_000, maximumAge: 0 }
      );
    }
  }

  run().catch(err => console.warn('startPreciseLocation error:', err));

  return {
    cancel: () => {
      cancelled = true;
      doCancel();
    },
  };
}

// ─── Legacy one-shot API (kept for callers that have not migrated yet) ────────
/**
 * @deprecated Use startPreciseLocation for the streaming / progressive API.
 * This wrapper awaits the first final result for backward compatibility.
 */
export async function getPreciseLocationWithAddress(
  onProgress?: (accuracyM: number | null) => void
): Promise<PreciseLocationResult> {
  return new Promise<PreciseLocationResult>((resolve, reject) => {
    let handle: { cancel: () => void } | null = null;

    handle = startPreciseLocation(result => {
      if (onProgress) onProgress(result.accuracyM);
      if (result.isFinal) {
        resolve({
          lat: result.lat,
          lng: result.lng,
          accuracyM: result.accuracyM,
          address: result.address,
          isOffline: result.isOffline,
          isApproximate: result.isApproximate,
          warning:
            result.accuracyM === null
              ? 'Location not accurate (accuracy unknown). Move to an open area and retry.'
              : result.accuracyM > 200
                ? `Location not accurate (±${result.accuracyM} m). Move to an open area and retry.`
                : undefined,
        });
        handle?.cancel();
      }
    });

    // Safety fallback: resolve after 12 s even if isFinal never fires
    setTimeout(() => {
      resolve({
        lat: 0, lng: 0, accuracyM: null, address: null, isApproximate: true,
        warning: 'Location timed out.',
      });
      handle?.cancel();
    }, 12_000);
  });
}

// Keep the old name as a re-export alias for any import that uses it directly
export { reverseGeocodeParallel as reverseGeocodeVillage };
