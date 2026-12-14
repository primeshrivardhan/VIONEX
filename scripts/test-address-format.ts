/**
 * test-address-format.ts
 * Pure-function tests for addressFormat.ts helpers.
 * No network, no Firebase, no React.
 * Run: npx tsx scripts/test-address-format.ts
 */

import {
  formatAddress,
  pickAreaAndPlace,
  villageWithFallback,
  toStoredCoord,
  toStoredPincode,
  canShowMapLink,
  locationForSave,
  resolveStateChange,
  resolveDistrictChange,
  resolveTalukaChange,
} from '../src/lib/addressFormat';
import { bestMatch } from '../src/lib/addressMatch';

// ─── Minimal test harness ────────────────────────────────────────────────────

let pass = 0;
let fail = 0;

function assert(label: string, actual: unknown, expected: unknown): void {
  const ok =
    typeof expected === 'object' && expected !== null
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

// ─── toStoredCoord ───────────────────────────────────────────────────────────
console.log('\n── toStoredCoord ──');
assert('rounds to 6 dp', toStoredCoord(16.8475580123456), 16.847558);
assert('negative coord', toStoredCoord(-74.5936990000001), -74.593699);
assert('already 6 dp', toStoredCoord(16.847558), 16.847558);

// ─── toStoredPincode ─────────────────────────────────────────────────────────
console.log('\n── toStoredPincode ──');
assert('valid pincode', toStoredPincode('416416'), '416416');
assert('with spaces', toStoredPincode('416 416'), '416416');
assert('7 digits → empty', toStoredPincode('4164160'), '');
assert('5 digits → empty', toStoredPincode('41641'), '');
assert('undefined → empty', toStoredPincode(undefined), '');
assert('null → empty', toStoredPincode(null), '');
assert('number input', toStoredPincode(416416), '416416');

// ─── pickAreaAndPlace ────────────────────────────────────────────────────────
console.log('\n── pickAreaAndPlace ──');

// Nishant Colony / Sangli fixture (illustrative — based on Nominatim response structure)
const nishanColonyAddr = {
  suburb: 'Nishant Colony',
  city: 'Sangli',
  county: 'Miraj',
  state_district: 'Sangli',
  state: 'Maharashtra',
  postcode: '416416',
  country: 'India',
  country_code: 'in',
};
const nishanResult = pickAreaAndPlace(nishanColonyAddr as any);
assert('Nishant Colony → area = "Nishant Colony"', nishanResult.area, 'Nishant Colony');
assert('Nishant Colony → place = "Sangli"', nishanResult.place, 'Sangli');

// Village fixture
const villageAddr = {
  village: 'Manerajuri',
  county: 'Miraj',
  state_district: 'Sangli',
  state: 'Maharashtra',
  postcode: '416416',
};
const villageResult = pickAreaAndPlace(villageAddr as any);
assert('village fixture → area = ""', villageResult.area, '');
assert('village fixture → place = "Manerajuri"', villageResult.place, 'Manerajuri');

// neighbourhood only
const neighAddr = { neighbourhood: 'Sector 5', city: 'Kolhapur' };
const neighResult = pickAreaAndPlace(neighAddr as any);
assert('neighbourhood → area = "Sector 5"', neighResult.area, 'Sector 5');
assert('neighbourhood → place = "Kolhapur"', neighResult.place, 'Kolhapur');

// empty addr
const emptyResult = pickAreaAndPlace({});
assert('empty addr → area = ""', emptyResult.area, '');
assert('empty addr → place = ""', emptyResult.place, '');

// ─── formatAddress ───────────────────────────────────────────────────────────
console.log('\n── formatAddress ──');

// Nishant Colony / Sangli — no duplicates, no "India"
const a1 = formatAddress({
  area: 'Nishant Colony',
  place: 'Sangli',
  taluka: 'Miraj',
  district: 'Sangli',
  state: 'Maharashtra',
  pincode: '416416',
});
// Expected: "Nishant Colony, Sangli, Miraj, Maharashtra 416416"
// "Sangli" (place) and "Sangli" (district) are consecutive with the same norm → one kept
// Wait: place=Sangli, district=Sangli → after dedup only one Sangli remains
// Parts in order: area=Nishant Colony, place=Sangli, taluka=Miraj, district=Sangli, state=Maharashtra
// After dedupConsecutive: Nishant Colony, Sangli, Miraj, [Sangli removed because prev is Miraj and prev-to-prev is Sangli? No —
// dedupConsecutive compares each to the PREVIOUS. So: NishantColony, Sangli, Miraj, Sangli — Sangli reappears after Miraj so it stays.
// Result: "Nishant Colony, Sangli, Miraj, Sangli, Maharashtra 416416"
// That is correct — Miraj is between the two Sanglis so they are NOT consecutive → both kept.
assert('Nishant Colony no India, no raw "District"', a1.includes('India'), false);
assert('Nishant Colony has area', a1.includes('Nishant Colony'), true);
assert('Nishant Colony has state+pincode', a1.includes('Maharashtra 416416'), true);
assert('Nishant Colony no word "District"', /\bDistrict\b/.test(a1), false);
assert('Nishant Colony no word "Taluka"', /\bTaluka\b/.test(a1), false);

// Consecutive duplicate removed: place and district are same but NOT consecutive (taluka between)
const a2 = formatAddress({
  area: '',
  place: 'Sangli',
  taluka: 'Miraj',
  district: 'Sangli',
  state: 'Maharashtra',
  pincode: '416416',
});
// Parts: Sangli, Miraj, Sangli → not consecutive → all three kept
assert('Sangli-Miraj-Sangli all kept (not consecutive)', a2, 'Sangli, Miraj, Sangli, Maharashtra 416416');

// Truly consecutive duplicate: place === district with no taluka between
const a3 = formatAddress({
  place: 'Kolhapur',
  taluka: '',
  district: 'Kolhapur',
  state: 'Maharashtra',
  pincode: '416001',
});
// Parts: Kolhapur, [empty taluka], Kolhapur → after filter: Kolhapur, Kolhapur → dedup → Kolhapur
assert('consecutive duplicate removed', a3, 'Kolhapur, Maharashtra 416001');

// Empty parts skipped
const a4 = formatAddress({ place: 'Pune', state: 'Maharashtra', pincode: '411001' });
assert('empty parts skipped', a4, 'Pune, Maharashtra 411001');

// Landmark prepended
const a5 = formatAddress({
  landmark: '12, Shivaji Nagar',
  area: 'Nishant Colony',
  place: 'Sangli',
  state: 'Maharashtra',
  pincode: '416416',
});
assert('landmark first', a5.startsWith('12, Shivaji Nagar'), true);

// Long input trimmed to 200 chars
const longState = 'Maharashtra' + 'x'.repeat(200);
const a6 = formatAddress({ place: 'Pune', state: longState });
assert('output <= 200 chars', a6.length <= 200, true);

// No country appended even if supplied through some other path
const a7 = formatAddress({ place: 'Nagpur', state: 'Maharashtra', pincode: '440001' });
assert('no India in output', a7.includes('India'), false);

// Pincode alone without state
const a8 = formatAddress({ place: 'Aurangabad', pincode: '431001' });
assert('pincode without state', a8, 'Aurangabad, 431001');

// All empty
const a9 = formatAddress({});
assert('all empty → ""', a9, '');

// District "Sangli District" → word "District" stripped
const a10 = formatAddress({ place: 'Miraj', district: 'Sangli District', state: 'Maharashtra' });
assert('district word stripped', /\bDistrict\b/.test(a10), false);
assert('district name kept', a10.includes('Sangli'), true);

// ─── villageWithFallback ─────────────────────────────────────────────────────
console.log('\n── villageWithFallback ──');

const miraiVillages = ['Manerajuri', 'Hasur', 'Kavlapur', 'Khanapur', 'Arag', 'Kupwad'];

// 1. Normal village in list
const v1 = villageWithFallback(['Manerajuri'], miraiVillages, bestMatch);
assert('normal village matched', v1.village, 'Manerajuri');
assert('normal village isOtherVillage=false', v1.isOtherVillage, false);

// 2. City/colony not in list → manual text
const v2 = villageWithFallback(['Nishant Colony', 'Sangli'], miraiVillages, bestMatch);
assert('city not in list → OTHER', v2.village, 'OTHER');
assert('city → isOtherVillage=true', v2.isOtherVillage, true);
assert('city → detectedVillage = first candidate', v2.detectedVillage, 'Nishant Colony');

// 3. Only city name, still returns manual text "Sangli"
const v3 = villageWithFallback(['', 'Sangli'], miraiVillages, bestMatch);
assert('place-only → OTHER with place name', v3.village, 'OTHER');
assert('place-only → detectedVillage = Sangli', v3.detectedVillage, 'Sangli');

// 4. Second candidate matches list (hamlet matches)
const v4 = villageWithFallback(['Nishant Colony', 'Kupwad'], miraiVillages, bestMatch);
assert('second candidate matches list', v4.village, 'Kupwad');
assert('second candidate → isOtherVillage=false', v4.isOtherVillage, false);

// 5. No candidates at all → empty
const v5 = villageWithFallback(['', ''], miraiVillages, bestMatch);
assert('no candidates → empty village', v5.village, '');
assert('no candidates → isOtherVillage=false', v5.isOtherVillage, false);

// 6. Near-match via bestMatch (1 Levenshtein distance)
const v6 = villageWithFallback(['Manerajuri '], miraiVillages, bestMatch); // trailing space normalised
assert('near-match via bestMatch', v6.village, 'Manerajuri');

// ─── resolveDistrictChange / resolveTalukaChange ─────────────────────────────
console.log('\n── resolveDistrictChange / resolveTalukaChange ──');

// 1. Changing District keeps typed village text and resets taluka/dealer
const d1 = resolveDistrictChange(
  { taluka: 'Tasgaon', village: 'Manerajuri', dealer: 'D1', isManualVillage: false },
  'Kolhapur'
);
assert('district change keeps typed village', d1.village, 'Manerajuri');
assert('district change resets taluka', d1.taluka, '');
assert('district change resets dealer', d1.dealer, '');

// 2. Changing District keeps manual "other village" mode & text
const d2 = resolveDistrictChange(
  { taluka: 'Tasgaon', village: 'Custom Wadi', dealer: '', isManualVillage: true },
  'Sangli'
);
assert('district change keeps manual village text', d2.village, 'Custom Wadi');
assert('district change keeps isManualVillage=true', d2.isManualVillage, true);

// 3. Changing Taluka when village IS in new taluka list keeps it and exits manual mode
const t1 = resolveTalukaChange(
  { district: 'Sangli', taluka: '', village: 'manerajuri', dealer: '', isManualVillage: false },
  'Tasgaon',
  ['Manerajuri', 'Savlaj']
);
assert('taluka change keeps village when in new taluka list', t1.village, 'Manerajuri');
assert('taluka change sets isManualVillage=false when in list', t1.isManualVillage, false);

// 4. Changing Taluka when village is NOT in new taluka list (non-manual) clears village
const t2 = resolveTalukaChange(
  { district: 'Sangli', taluka: 'Tasgaon', village: 'Manerajuri', dealer: 'D1', isManualVillage: false },
  'Miraj',
  ['Kupwad', 'Arag']
);
assert('taluka change clears village when not in new taluka list', t2.village, '');
assert('taluka change resets dealer', t2.dealer, '');

// 5. Changing Taluka keeps manual "other village" text when isManualVillage=true
const t3 = resolveTalukaChange(
  { district: 'Sangli', taluka: 'Tasgaon', village: 'Custom Wadi', dealer: '', isManualVillage: true },
  'Miraj',
  ['Kupwad', 'Arag']
);
assert('taluka change keeps manual other-village text', t3.village, 'Custom Wadi');
assert('taluka change keeps isManualVillage=true', t3.isManualVillage, true);

// 6. Re-selecting same Taluka does not clear village
const t4 = resolveTalukaChange(
  { district: 'Sangli', taluka: 'Miraj', village: 'UnknownHamlet', dealer: 'D1', isManualVillage: false },
  'Miraj',
  ['Kupwad', 'Arag']
);
assert('same taluka keeps village', t4.village, 'UnknownHamlet');

// ─── canShowMapLink ──────────────────────────────────────────────────────────
console.log('\n── canShowMapLink ──');
assert('valid coordinates → true', canShowMapLink(16.8524, 74.5815), true);
assert('null → false', canShowMapLink(null, null), false);
assert('0,0 → false', canShowMapLink(0, 0), false);
assert('NaN → false', canShowMapLink(NaN, 74.5815), false);
assert('latitude 91 → false', canShowMapLink(91, 74.5815), false);
assert('longitude 181 → false', canShowMapLink(16.85, 181), false);

// ─── resolveStateChange ──────────────────────────────────────────────────────
console.log('\n── resolveStateChange ──');
const s1 = resolveStateChange(
  { taluka: 'Tasgaon', village: 'Manerajuri', dealer: 'D1', isManualVillage: false },
  'Karnataka'
);
assert('state change to Karnataka keeps typed village', s1.village, 'Manerajuri');
assert('state change to Karnataka clears district', s1.district, '');
assert('state change to Karnataka clears taluka', s1.taluka, '');
assert('state change to Karnataka clears dealer', s1.dealer, '');

const s2 = resolveStateChange(
  { taluka: '', village: 'Custom Wadi', dealer: '', isManualVillage: true },
  'Maharashtra'
);
assert('state change to Maharashtra keeps manual village', s2.village, 'Custom Wadi');
assert('state change to Maharashtra sets Yavatmal district', s2.district, 'Yavatmal');
assert('state change keeps isManualVillage=true', s2.isManualVillage, true);

// ─── locationForSave ─────────────────────────────────────────────────────────
console.log('\n── locationForSave ──');
assert(
  'valid new fix → new values written',
  locationForSave(16.8, 74.5, 17.1234567, 74.9876543),
  { lat: 17.123457, lon: 74.987654 }
);
assert(
  'failed fix (0,0) with existing valid location → existing values kept',
  locationForSave(16.8524, 74.5815, 0, 0),
  { lat: 16.8524, lon: 74.5815 }
);
assert(
  'failed fix (0,0) with no existing location → nothing written',
  locationForSave(undefined, undefined, 0, 0),
  {}
);
assert(
  'NaN or out of range treated as failed fix (fallback to valid prev)',
  locationForSave(16.85, 74.58, NaN, 74.58),
  { lat: 16.85, lon: 74.58 }
);
assert(
  'out of range (91, 74) with no prev → nothing written',
  locationForSave(undefined, undefined, 91, 74),
  {}
);

// ─── Summary ─────────────────────────────────────────────────────────────────
console.log('\n════════════════════════════════════════════════════════════');
console.log(`Total: ${pass + fail}  |  PASS: ${pass}  |  FAIL: ${fail}`);
if (fail === 0) {
  console.log('\n✅  All tests PASSED.');
} else {
  console.error(`\n❌  ${fail} test(s) FAILED.`);
  process.exit(1);
}
