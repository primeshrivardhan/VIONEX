/**
 * dealerSearch.ts — Pure dealer search, ranking, and grouping utilities.
 * No React, no Firebase, no network calls. Pure functions for Node/browser.
 */

import { normalizeName } from './addressMatch';

export type DealerGroup = 'village' | 'taluka' | 'district' | 'other' | 'all';

export interface FilteredDealerItem {
  dealer: any;
  group: DealerGroup;
  label: string;
}

export interface DealerSearchContext {
  village?: string;
  taluka?: string;
  district?: string;
  allMode?: boolean;
}

/**
 * Filters and ranks dealers based on query and location context.
 */
export function filterDealers(
  dealers: any[],
  query: string = '',
  context: DealerSearchContext = {}
): FilteredDealerItem[] {
  if (!Array.isArray(dealers) || dealers.length === 0) {
    return [];
  }

  const { village, taluka, district, allMode = false } = context;
  const normVillage = normalizeName(village || '');
  const normTaluka = normalizeName(taluka || '');
  const normDistrict = normalizeName(district || '');

  const q = String(query || '').trim().toLowerCase();
  const queryTokens = q ? q.split(/\s+/).filter(Boolean) : [];

  // 1. Filter out soft-deleted & filter by query
  const eligibleDealers: any[] = [];
  for (const d of dealers) {
    if (!d || d.isDeleted === true) continue;

    // Coerce all fields to strings to prevent crashes
    const shopName = String(d.shopName || '');
    const name = String(d.name || '');
    const v = String(d.village || '');
    const t = String(d.taluka || '');
    const dist = String(d.district || '');
    const mob = String(d.mobile || '');
    const altMob = String(d.alternateMobile || '');
    const code = String(d.villageCode || d.id || '');

    if (queryTokens.length > 0) {
      const haystack = `${shopName} ${name} ${v} ${t} ${dist} ${mob} ${altMob} ${code}`.toLowerCase();
      const allTokensMatch = queryTokens.every(token => haystack.includes(token));
      if (!allTokensMatch) continue;
    }

    eligibleDealers.push(d);
  }

  // 2. Helper to determine matching location group
  const getDealerGroup = (d: any): DealerGroup => {
    if (allMode) return 'all';

    const dVill = normalizeName(String(d.village || ''));
    if (normVillage && dVill && (dVill === normVillage || dVill.includes(normVillage) || normVillage.includes(dVill))) {
      return 'village';
    }

    const dTal = normalizeName(String(d.taluka || ''));
    if (normTaluka && dTal && (dTal === normTaluka || dTal.includes(normTaluka) || normTaluka.includes(dTal))) {
      return 'taluka';
    }

    const dDist = normalizeName(String(d.district || ''));
    if (normDistrict && dDist && (dDist === normDistrict || dDist.includes(normDistrict) || normDistrict.includes(dDist))) {
      return 'district';
    }

    return 'other';
  };

  // 3. Helper to format row display label
  const formatLabel = (d: any): string => {
    const dispValue = String(d.shopName || d.name || 'Unnamed Dealer');
    const owner = d.name && d.name !== d.shopName ? `${d.name} | ` : '';
    const loc = [d.village, d.taluka].filter(Boolean).join(', ');
    return loc ? `${dispValue} (${owner}${loc})` : dispValue;
  };

  // 4. Ranking & Sorting
  if (allMode) {
    // Alphabetical by shopName/name
    const sorted = [...eligibleDealers].sort((a, b) => {
      const nameA = String(a.shopName || a.name || '').toLowerCase();
      const nameB = String(b.shopName || b.name || '').toLowerCase();
      return nameA.localeCompare(nameB);
    });

    return sorted.map(dealer => ({
      dealer,
      group: 'all' as DealerGroup,
      label: formatLabel(dealer),
    }));
  }

  if (queryTokens.length === 0) {
    // No query: Group by village -> taluka -> district -> other
    const villageList: FilteredDealerItem[] = [];
    const talukaList: FilteredDealerItem[] = [];
    const districtList: FilteredDealerItem[] = [];
    const otherList: FilteredDealerItem[] = [];

    const sortFn = (a: any, b: any) => {
      const nameA = String(a.shopName || a.name || '').toLowerCase();
      const nameB = String(b.shopName || b.name || '').toLowerCase();
      return nameA.localeCompare(nameB);
    };

    for (const d of eligibleDealers) {
      const grp = getDealerGroup(d);
      const item = { dealer: d, group: grp, label: formatLabel(d) };
      if (grp === 'village') villageList.push(item);
      else if (grp === 'taluka') talukaList.push(item);
      else if (grp === 'district') districtList.push(item);
      else otherList.push(item);
    }

    villageList.sort((a, b) => sortFn(a.dealer, b.dealer));
    talukaList.sort((a, b) => sortFn(a.dealer, b.dealer));
    districtList.sort((a, b) => sortFn(a.dealer, b.dealer));
    otherList.sort((a, b) => sortFn(a.dealer, b.dealer));

    return [...villageList, ...talukaList, ...districtList, ...otherList];
  }

  // With Query: rank by relevance
  // 1. exact/starts-with shopName
  // 2. shopName contains query
  // 3. same village
  // 4. same taluka/district
  // 5. everything else
  const scored = eligibleDealers.map(d => {
    const sName = String(d.shopName || '').toLowerCase();
    const grp = getDealerGroup(d);

    let rank = 5;
    if (sName.startsWith(q)) {
      rank = 1;
    } else if (sName.includes(q)) {
      rank = 2;
    } else if (grp === 'village') {
      rank = 3;
    } else if (grp === 'taluka' || grp === 'district') {
      rank = 4;
    }

    return { dealer: d, group: grp, rank, label: formatLabel(d) };
  });

  scored.sort((a, b) => {
    if (a.rank !== b.rank) return a.rank - b.rank;
    const nameA = String(a.dealer.shopName || a.dealer.name || '').toLowerCase();
    const nameB = String(b.dealer.shopName || b.dealer.name || '').toLowerCase();
    return nameA.localeCompare(nameB);
  });

  return scored.map(({ dealer, group, label }) => ({ dealer, group, label }));
}
