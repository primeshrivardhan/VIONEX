import assert from "node:assert/strict";
import { parseNominatim, normalizeName, bestMatch, matchLocationToForm, levenshteinDistance } from "../src/lib/addressMatch";
import { filterDealers } from "../src/lib/dealerSearch";

console.log("=== RUNNING LOCATION & DEALER SEARCH TESTS ===");

// -------------------------------------------------------------
// 1. parseNominatim Tests
// -------------------------------------------------------------
console.log("\n[1] Testing parseNominatim...");

// 1.1 Manerajuri Fixture (The root cause in the video)
const manerajuriFixture = {
  address: {
    village: "Manerajuri",
    county: "Tasgaon taluka",
    state_district: "Sangli",
    state: "Maharashtra",
    postcode: "416408",
    country: "India",
    country_code: "in",
  },
  display_name: "Manerajuri, Tasgaon, Sangli district, Maharashtra, 416408, India",
};

const parsedManerajuri = parseNominatim(manerajuriFixture);
assert.equal(parsedManerajuri.village, "Manerajuri", "Village should be Manerajuri");
assert.equal(parsedManerajuri.taluka, "Tasgaon", "Taluka should be Tasgaon (stripped of 'taluka')");
assert.equal(parsedManerajuri.district, "Sangli", "District should be Sangli");
assert.equal(parsedManerajuri.pincode, "416408", "Pincode should be 416408");
assert.equal(parsedManerajuri.state, "Maharashtra", "State should be Maharashtra");
assert.equal(parsedManerajuri.country, "India", "Country should be India");
assert.equal(parsedManerajuri.countryCode, "in", "CountryCode should be in");
console.log("  ✓ Manerajuri fixture parsed correctly (village, taluka, district, pincode)");

// 1.2 City / Town Miraj with NO village (must not invent a village)
const mirajCityFixture = {
  address: {
    city: "Miraj",
    county: "Miraj taluka",
    state_district: "Sangli",
    state: "Maharashtra",
    postcode: "416410",
  },
  display_name: "Miraj, Sangli, Maharashtra, 416410, India",
};

const parsedMiraj = parseNominatim(mirajCityFixture);
assert.equal(parsedMiraj.village, "", "Village should be empty when only city is provided");
assert.equal(parsedMiraj.taluka, "Miraj", "Taluka should be Miraj");
assert.equal(parsedMiraj.district, "Sangli", "District should be Sangli");
assert.equal(parsedMiraj.pincode, "416410", "Pincode should be 416410");
console.log("  ✓ City/Town without village does not invent a village");

// 1.3 Postcode validation (6 digits only)
const invalidPostcodeFixture = {
  address: {
    village: "TestVillage",
    postcode: "416 408", // contains space or non-6 digits
  },
};
const parsedInvalidPostcode = parseNominatim(invalidPostcodeFixture);
assert.equal(parsedInvalidPostcode.pincode, "416408", "Pincode with space normalized to 6 digits");

const malformedPostcodeFixture = {
  address: {
    village: "TestVillage",
    postcode: "12345", // only 5 digits
  },
};
const parsedMalformedPostcode = parseNominatim(malformedPostcodeFixture);
assert.equal(parsedMalformedPostcode.pincode, "", "Non-6-digit postcode rejected as empty");
console.log("  ✓ Postcode normalized and validated to 6 digits");

// -------------------------------------------------------------
// 2. normalizeName & Levenshtein Distance Tests
// -------------------------------------------------------------
console.log("\n[2] Testing normalizeName & Levenshtein Distance...");

assert.equal(normalizeName("Tasgaon Taluka"), "tasgaon");
assert.equal(normalizeName("Khanapur (Vita)"), "khanapur vita");
assert.equal(normalizeName("  Sangli District  "), "sangli");
assert.equal(normalizeName("मनेराजुरी"), "मनेराजुरी");
assert.equal(normalizeName("Miraj (मिरज)"), "miraj");
console.log("  ✓ normalizeName strips noise, parentheses, devanagari, and suffixes");

assert.equal(levenshteinDistance("tasgaon", "tasgaon"), 0);
assert.equal(levenshteinDistance("tasgao", "tasgaon"), 1);
assert.equal(levenshteinDistance("tasgon", "tasgaon"), 1);
console.log("  ✓ levenshteinDistance computes accurate edit distances");

// -------------------------------------------------------------
// 3. bestMatch Tests
// -------------------------------------------------------------
console.log("\n[3] Testing bestMatch...");

const sangliTalukas = [
  "Miraj",
  "Tasgaon",
  "Khanapur (Vita)",
  "Walwa (Islampur)",
  "Shirala",
  "Kadegaon",
  "Atpadi",
  "Kavathe Mahankal",
  "Jat",
  "Palus",
];

// 3.1 Exact match
assert.equal(bestMatch("Tasgaon", sangliTalukas), "Tasgaon");
assert.equal(bestMatch("tasgaon", sangliTalukas), "Tasgaon");

// 3.2 Close match (distance <= 2)
assert.equal(bestMatch("Tasgao", sangliTalukas, 2), "Tasgaon");
assert.equal(bestMatch("Mirajj", sangliTalukas, 2), "Miraj");

// 3.3 Large distance returns null
assert.equal(bestMatch("Mumbai", sangliTalukas, 2), null);
assert.equal(bestMatch("Pune", sangliTalukas, 2), null);

// 3.4 Ambiguous match returns null
assert.equal(bestMatch("Ka", ["Kadegaon", "Kavathe Mahankal"], 2), null);
console.log("  ✓ bestMatch handles exact match, fuzzy <=2, distant null, and ambiguity rejection");

// -------------------------------------------------------------
// 4. matchLocationToForm Tests
// -------------------------------------------------------------
console.log("\n[4] Testing matchLocationToForm...");

const mockTalukaOptions = sangliTalukas;
const mockVillagesByTaluka: Record<string, string[]> = {
  "Tasgaon": ["Manerajuri", "Savarde", "Bastawade", "Turmuri"],
  "Miraj": ["Malgaon", "Bedag", "Mhaishal", "Kupwad"],
};

// 4.1 Valid taluka and village found in master list
const matchSuccess = matchLocationToForm(
  { village: "Manerajuri", taluka: "Tasgaon", district: "Sangli" },
  {
    talukaOptions: mockTalukaOptions,
    villageOptionsByTaluka: (tal) => mockVillagesByTaluka[tal] || [],
  }
);
assert.equal(matchSuccess.taluka, "Tasgaon");
assert.equal(matchSuccess.village, "Manerajuri");
assert.equal(matchSuccess.isOtherVillage, false);
console.log("  ✓ Known taluka and village matches cleanly");

// 4.2 Known taluka but village NOT in list -> marks isOtherVillage
const matchOtherVillage = matchLocationToForm(
  { village: "UnknownWadi", taluka: "Tasgaon", district: "Sangli" },
  {
    talukaOptions: mockTalukaOptions,
    villageOptionsByTaluka: (tal) => mockVillagesByTaluka[tal] || [],
  }
);
assert.equal(matchOtherVillage.taluka, "Tasgaon");
assert.equal(matchOtherVillage.isOtherVillage, true);
assert.equal(matchOtherVillage.detectedVillage, "UnknownWadi");
console.log("  ✓ Unlisted village sets isOtherVillage = true without losing detected name");

// 4.3 Unknown taluka -> returns no guess
const matchUnknownTaluka = matchLocationToForm(
  { village: "SomeVillage", taluka: "NonExistentTaluka", district: "Sangli" },
  {
    talukaOptions: mockTalukaOptions,
    villageOptionsByTaluka: () => [],
  }
);
assert.equal(matchUnknownTaluka.taluka, "");
assert.equal(matchUnknownTaluka.village, "OTHER");
assert.equal(matchUnknownTaluka.isOtherVillage, true);
assert.equal(matchUnknownTaluka.detectedVillage, "SomeVillage");
console.log("  ✓ Unknown taluka does not guess invalid options");

// -------------------------------------------------------------
// 5. filterDealers Tests
// -------------------------------------------------------------
console.log("\n[5] Testing filterDealers...");

const sampleDealers = [
  { id: "1", name: "Ramesh Patil", shopName: "Kisan Krushi Seva Kendra", village: "Manerajuri", taluka: "Tasgaon", district: "Sangli", mobile: "9876543210" },
  { id: "2", name: "Suresh Shinde", shopName: "Shree Krushi Seva", village: "Savarde", taluka: "Tasgaon", district: "Sangli", mobile: "9876543211" },
  { id: "3", name: "Anil Kadam", shopName: "Kadam Agro Agency", village: "Malgaon", taluka: "Miraj", district: "Sangli", mobile: "9876543212" },
  { id: "4", name: "Vikas Deshmukh", shopName: "Deshmukh Agro", village: "Satara City", taluka: "Satara", district: "Satara", mobile: "9876543213" },
  { id: "5", name: "Deleted Dealer", shopName: "Deleted Shop", village: "Manerajuri", taluka: "Tasgaon", district: "Sangli", isDeleted: true },
  { id: "6", name: null, shopName: "Z Agro Agency", village: undefined, taluka: null, district: "Sangli" }, // undefined/null fields resilience
];

// 5.1 Soft-deleted excluded
const activeDealers = filterDealers(sampleDealers, "", { allMode: true });
assert.ok(!activeDealers.some((d) => d.dealer.id === "5"), "Soft deleted dealer must be excluded");
console.log("  ✓ Soft-deleted dealers excluded");

// 5.2 Empty query grouping by context
const grouped = filterDealers(sampleDealers, "", {
  village: "Manerajuri",
  taluka: "Tasgaon",
  district: "Sangli",
  allMode: false,
});
// Dealer 1 is village
const d1 = grouped.find((g) => g.dealer.id === "1");
assert.ok(d1 && d1.group === "village", "Dealer 1 should be in village group");

// Dealer 2 is taluka
const d2 = grouped.find((g) => g.dealer.id === "2");
assert.ok(d2 && d2.group === "taluka", "Dealer 2 should be in taluka group");

// Dealer 3 is district
const d3 = grouped.find((g) => g.dealer.id === "3");
assert.ok(d3 && d3.group === "district", "Dealer 3 should be in district group");

// Dealer 4 is other
const d4 = grouped.find((g) => g.dealer.id === "4");
assert.ok(d4 && d4.group === "other", "Dealer 4 should be in other group");
console.log("  ✓ Empty query correctly groups by village -> taluka -> district -> other");

// 5.3 Query across villages / whole dealer list
const searchResults = filterDealers(sampleDealers, "Kadam", {
  village: "Manerajuri",
  taluka: "Tasgaon",
  district: "Sangli",
});
assert.equal(searchResults.length, 1);
assert.equal(searchResults[0].dealer.shopName, "Kadam Agro Agency");
assert.equal(searchResults[0].dealer.village, "Malgaon", "Found dealer in Malgaon even though context is Manerajuri");
console.log("  ✓ Search query works across all villages in company dealer list");

// 5.4 allMode alphabetical sort
const allModeList = filterDealers(sampleDealers, "", { allMode: true });
assert.equal(allModeList[0].dealer.shopName, "Deshmukh Agro");
assert.equal(allModeList[1].dealer.shopName, "Kadam Agro Agency");
console.log("  ✓ allMode sorts alphabetically across entire dealer catalog");

// 5.5 Resilience with missing/null fields
const resilientTest = filterDealers([{ id: "99", name: null, shopName: null }], "test");
assert.equal(resilientTest.length, 0, "Null/undefined dealer fields do not throw error");
console.log("  ✓ Null and undefined fields handled safely without crashing");

// 5.6 Multi-word query matching
const multiWordResults = filterDealers(sampleDealers, "Kisan Manerajuri");
assert.equal(multiWordResults.length, 1);
assert.equal(multiWordResults[0].dealer.id, "1");
console.log("  ✓ Multi-word tokens match across shopName, owner, and village");

// 5.7 Empty input array
assert.deepEqual(filterDealers([], "test"), []);
console.log("  ✓ Empty dealer array returns []");

console.log("\nALL TESTS PASSED SUCCESSFULLY! (100% assertions verified)");
