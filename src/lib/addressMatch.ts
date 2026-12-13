/**
 * addressMatch.ts — Pure address parsing, normalization, and option-matching utilities.
 * No React, no Firebase, no network calls. Pure functions for Node/browser.
 */

export interface ParsedAddress {
  village: string;
  taluka: string;
  district: string;
  state: string;
  pincode: string;
  fullAddress: string;
  countryCode: string;
  country: string;
  /** Raw Nominatim address object — passed through for pickAreaAndPlace */
  _raw?: Record<string, string>;
}

/**
 * Parses a Nominatim JSON (jsonv2) reverse-geocode response into structured components.
 */
export function parseNominatim(data: any): ParsedAddress {
  if (!data || typeof data !== 'object') {
    return {
      village: '',
      taluka: '',
      district: '',
      state: '',
      pincode: '',
      fullAddress: '',
      countryCode: '',
      country: '',
    };
  }

  const addr = data.address || {};

  // 1. Village candidates in order:
  // village -> hamlet -> suburb -> neighbourhood (do NOT invent village from city or town)
  const rawVillage =
    addr.village ||
    addr.hamlet ||
    addr.suburb ||
    addr.neighbourhood ||
    '';

  // 2. Taluka candidates:
  // county -> city_district -> municipality -> city -> town
  // Strip words: taluka, tahsil, tehsil, tal., district, dist.
  const rawTalukaCandidate = addr.county || addr.city_district || addr.municipality || addr.city || addr.town || '';
  const cleanTaluka = rawTalukaCandidate
    .replace(/\b(taluka|tahsil|tehsil|tal\.|district|dist\.)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

  // 3. District candidates:
  // state_district (strip 'district'), else county (if not used for taluka or as fallback)
  let rawDistrictCandidate = addr.state_district || '';
  if (!rawDistrictCandidate) {
    if (addr.district) {
      rawDistrictCandidate = addr.district;
    } else if (addr.county && addr.county !== rawTalukaCandidate) {
      rawDistrictCandidate = addr.county;
    }
  }
  const cleanDistrict = rawDistrictCandidate
    .replace(/\b(district|dist\.)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

  // 4. Pincode: 6 digits only (strip spaces if any, validate length)
  const postcodeRaw = String(addr.postcode || '').replace(/\D/g, '');
  const pincode = postcodeRaw.length === 6 ? postcodeRaw : '';

  // 5. State & country
  const state = String(addr.state || '').trim();
  const countryCode = String(addr.country_code || '').toLowerCase().trim();
  const country = String(addr.country || '').trim() || (countryCode === 'in' ? 'India' : '');

  // 6. Full address
  const fullAddress = String(data.display_name || '').trim();

  return {
    village: String(rawVillage).trim(),
    taluka: cleanTaluka,
    district: cleanDistrict,
    state,
    pincode,
    fullAddress,
    countryCode,
    country,
    _raw: typeof data.address === 'object' && data.address !== null ? data.address : {},
  };
}

/**
 * Normalizes place names for comparison:
 * lowercase, removes punctuation, removes administrative noise words,
 * collapses spaces, strips accents/diacritics.
 */
export function normalizeName(s: string): string {
  if (!s || typeof s !== 'string') return '';
  let str = s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  // If string contains English characters, strip Devanagari annotations like (मिरज)
  if (/[a-z]/.test(str)) {
    str = str.replace(/[\u0900-\u097F]/g, ' ');
  }
  return str
    .replace(/[.,\/#!$%\^&\*;:{}=\-_`~()]/g, ' ') // remove punctuation including (m), (rural)
    .replace(/\b(taluka|tahsil|tehsil|tal|district|dist|m|rural)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Levenshtein distance between two strings.
 */
export function levenshteinDistance(a: string, b: string): number {
  const an = a.length;
  const bn = b.length;
  if (an === 0) return bn;
  if (bn === 0) return an;

  const matrix: number[][] = [];
  for (let i = 0; i <= an; i++) {
    matrix[i] = [i];
  }
  for (let j = 0; j <= bn; j++) {
    matrix[0][j] = j;
  }

  for (let i = 1; i <= an; i++) {
    for (let j = 1; j <= bn; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      matrix[i][j] = Math.min(
        matrix[i - 1][j] + 1,      // deletion
        matrix[i][j - 1] + 1,      // insertion
        matrix[i - 1][j - 1] + cost // substitution
      );
    }
  }

  return matrix[an][bn];
}

/**
 * Finds the best option matching `name` using exact match first,
 * then Levenshtein distance <= maxDistance.
 * Returns null if no match or if the best match is ambiguous.
 */
export function bestMatch(
  name: string,
  options: string[],
  maxDistance: number = 2
): string | null {
  if (!name || !options || options.length === 0) return null;

  const targetNorm = normalizeName(name);
  if (!targetNorm) return null;

  // 1. Exact normalized match
  const exactMatches = options.filter(opt => normalizeName(opt) === targetNorm);
  if (exactMatches.length === 1) {
    return exactMatches[0];
  }

  // 2. Levenshtein distance matching
  const scored = options
    .map(opt => {
      const norm = normalizeName(opt);
      const dist = levenshteinDistance(targetNorm, norm);
      return { opt, dist };
    })
    .filter(item => item.dist <= maxDistance)
    .sort((a, b) => a.dist - b.dist);

  if (scored.length === 0) return null;

  // If top 2 are tied in distance, it's ambiguous -> return null
  if (scored.length > 1 && scored[0].dist === scored[1].dist) {
    return null;
  }

  return scored[0].opt;
}

export interface MatchLocationResult {
  district: string;
  taluka: string;
  village: string;
  isOtherVillage: boolean;
  detectedVillage: string;
}

/**
 * Matches detected location hierarchy into form options.
 * Order matters: matches Taluka first, then looks for Village inside that Taluka's village list.
 * If village not found in taluka options, returns 'OTHER' with the detected village name.
 * If taluka is unknown, does NOT guess taluka.
 */
export function matchLocationToForm(
  detected: { village: string; taluka: string; district: string },
  options: {
    talukaOptions: string[];
    villageOptionsByTaluka: (taluka: string) => string[];
  }
): MatchLocationResult {
  const detectedVillage = detected.village ? detected.village.trim() : '';
  const detectedTaluka = detected.taluka ? detected.taluka.trim() : '';
  const detectedDistrict = detected.district ? detected.district.trim() : '';

  // 1. Match Taluka first
  const matchedTaluka = bestMatch(detectedTaluka, options.talukaOptions, 2);

  if (!matchedTaluka) {
    // If taluka not found in options, do not guess taluka!
    return {
      district: detectedDistrict,
      taluka: '',
      village: detectedVillage ? 'OTHER' : '',
      isOtherVillage: Boolean(detectedVillage),
      detectedVillage,
    };
  }

  // 2. Look for village inside the matched taluka's village list
  const villageOptions = options.villageOptionsByTaluka(matchedTaluka);
  const matchedVillage = detectedVillage ? bestMatch(detectedVillage, villageOptions, 2) : null;

  if (matchedVillage) {
    return {
      district: detectedDistrict,
      taluka: matchedTaluka,
      village: matchedVillage,
      isOtherVillage: false,
      detectedVillage,
    };
  }

  // Detected village exists but not in the list -> 'OTHER'
  return {
    district: detectedDistrict,
    taluka: matchedTaluka,
    village: detectedVillage ? 'OTHER' : '',
    isOtherVillage: Boolean(detectedVillage),
    detectedVillage,
  };
}
