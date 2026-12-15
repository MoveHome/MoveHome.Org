// Turns a typed concierge question ("2 bed flat in east London under 2600")
// into structured search filters, and matches the place words against a
// listing. Pure: no I/O, so the parser is unit-tested and shared by the
// /api/concierge/search route.

import type { Listing, SearchParams } from './types';
import { feedOf, priceLabel, resolvedSuburbOf, titleOf, type Feed } from './property-card';

export type LondonRegion = 'east' | 'west' | 'north' | 'south' | 'central';

export interface PropertyQuery {
  feed?: Feed;
  bedrooms?: number;
  maxPrice?: number;
  propertyType?: 'flat' | 'house' | 'studio';
  region?: LondonRegion;
  /** Outward postcodes the visitor typed, upper-cased (E3, SW1A). */
  postcodes: string[];
  /** Place names the visitor typed, lower-cased ("bow", "canary wharf"). */
  places: string[];
}

const NUMBER_WORDS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6
};

// Questions about the service itself ("how do I find a flat?") stay with the
// FAQ unless they carry a concrete filter such as bedrooms or a budget.
const FAQ_LEAD_RE = /^(how|what|why|who|is|are|does|do|should|tell me)\b/;

const BED_RE = /\b(\d{1,2}|one|two|three|four|five|six)\s*-?\s*(?:bed(?:room)?s?|bd|br)\b/;
const PRICE_CUE_RE =
  /\b(?:under|below|less than|max(?:imum)?|up to|upto|budget(?: of)?|no more than|within)\s*(?:of\s*)?[£$€]?\s*(\d[\d,]*(?:\.\d+)?)\s*(k|m)?\b/;
const PRICE_SYMBOL_RE = /[£$€]\s*(\d[\d,]*(?:\.\d+)?)\s*(k|m)?\b/;
const POSTCODE_RE = /\b([a-z]{1,2}\d{1,2}[a-z]?)\b/g;
// "in Bow", "around Canary Wharf": the words up to the next filter cue.
const PLACE_RE =
  /\b(?:in|near|around|at)\s+([a-z][a-z'\s-]{1,40}?)(?=\s+(?:under|below|less|for|with|max|up|upto|budget|around|near|within|no|pcm|per|a|that)\b|\s*[£$€\d]|[,.?!]|$)/g;

const REGION_RE = /\b(east|west|north|south|central)\s+london\b/;
// Words that look like places after "in" but are not.
const NOT_PLACES = new Set(['london', 'the uk', 'uk', 'england', 'a', 'the', 'my', 'budget', 'total', 'month']);

function toNumber(raw: string, suffix?: string): number | undefined {
  const n = Number(raw.replace(/,/g, ''));
  if (!Number.isFinite(n) || n <= 0) return undefined;
  if (suffix === 'k') return Math.round(n * 1_000);
  if (suffix === 'm') return Math.round(n * 1_000_000);
  return Math.round(n);
}

/**
 * Parse a concierge message. Returns null when it is not a listing search, so
 * the caller can answer from the FAQ instead.
 */
export function parsePropertyQuery(text: string): PropertyQuery | null {
  if (!text || typeof text !== 'string') return null;
  const q = text.toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 300);
  if (!q) return null;

  const out: PropertyQuery = { postcodes: [], places: [] };

  const bed = q.match(BED_RE);
  if (bed) out.bedrooms = NUMBER_WORDS[bed[1]] ?? Number(bed[1]);

  if (/\bstudio\b/.test(q)) {
    out.propertyType = 'studio';
    out.bedrooms ??= 0;
  } else if (/\b(flat|flats|apartment|apartments|condo)\b/.test(q)) {
    out.propertyType = 'flat';
  } else if (/\b(house|houses|home with a garden)\b/.test(q)) {
    out.propertyType = 'house';
  }

  const price = q.match(PRICE_CUE_RE) ?? q.match(PRICE_SYMBOL_RE);
  if (price) out.maxPrice = toNumber(price[1], price[2]);

  if (/\b(short[\s-]?(?:stay|let|term)|holiday|per night|nightly|airbnb)\b/.test(q)) out.feed = 'stay';
  else if (/\b(buy|buying|for sale|purchase|own)\b/.test(q)) out.feed = 'sales';
  else if (/\b(rent|renting|to let|lettings?|pcm|per month|a month|tenancy)\b/.test(q)) out.feed = 'rentals';

  const region = q.match(REGION_RE);
  if (region) out.region = region[1] as LondonRegion;

  for (const m of q.matchAll(POSTCODE_RE)) {
    const code = m[1].toUpperCase();
    // A bare "2b" or "3k" is not a postcode; outward codes start with letters.
    if (/^[A-Z]{1,2}\d/.test(code) && !BED_RE.test(m[0])) out.postcodes.push(code);
  }

  for (const m of q.matchAll(PLACE_RE)) {
    const place = m[1].replace(/\s+london$/, '').trim();
    if (!place || NOT_PLACES.has(place) || REGION_RE.test(`${place} london`)) continue;
    if (/^[a-z]{1,2}\d/.test(place)) continue; // already captured as a postcode
    out.places.push(place);
  }

  const hasFilter = out.bedrooms != null || out.maxPrice != null;
  const hasTarget = Boolean(out.propertyType || out.region || out.postcodes.length || out.places.length);
  if (hasFilter) return out;
  if (hasTarget && !FAQ_LEAD_RE.test(q)) return out;
  return null;
}

/** Server-side filters for searchListings; place matching happens after. */
export function toSearchParams(pq: PropertyQuery): SearchParams {
  const params: SearchParams = { limit: 200 };
  if (pq.feed === 'sales') params.service_type = 'sale';
  else if (pq.feed === 'stay') params.service_type = 'short_term';
  else if (pq.feed === 'rentals') params.service_type = 'long_term';
  if (pq.bedrooms != null) {
    params.bedrooms_min = pq.bedrooms;
    params.bedrooms_max = pq.bedrooms;
  }
  if (pq.maxPrice != null) {
    // Without a stated feed the budget's size says which price it caps.
    if (pq.feed === 'sales' || (!pq.feed && pq.maxPrice >= 50_000)) params.asking_price_max = pq.maxPrice;
    else if (pq.feed !== 'stay') params.rent_pcm_max = pq.maxPrice;
  }
  if (pq.propertyType === 'house') params.property_type = 'house';
  return params;
}

const REGION_DISTRICTS: Record<LondonRegion, RegExp> = {
  east: /^E\d/,
  west: /^W\d/,
  north: /^(N|NW)\d/,
  south: /^(SE|SW)\d/,
  central: /^(EC|WC|W1|SW1)/
};

/** Does a listing sit where the visitor asked? No place asked → always true. */
export function matchesPlace(l: Listing, pq: PropertyQuery): boolean {
  if (!pq.region && !pq.postcodes.length && !pq.places.length) return true;
  const district = (l.postcode_district ?? l.postcode_full ?? '').trim().toUpperCase();
  if (pq.postcodes.some((p) => district === p || district.startsWith(p))) return true;
  if (pq.region && district && REGION_DISTRICTS[pq.region].test(district)) return true;
  if (pq.places.length) {
    const hay = [resolvedSuburbOf(l), l.suburb, l.street_name, l.development_name, l.headline]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    if (pq.places.some((p) => hay.includes(p))) return true;
  }
  return false;
}

export interface ConciergeResult {
  raia_id: string;
  title: string;
  price: string;
  image: string | null;
  url: string;
}

export function toConciergeResult(l: Listing): ConciergeResult {
  const image =
    [l.photo_url, l.featured_image_url, ...(l.photos ?? []).map((p) => p.url)].find(
      (u) => u && u !== l.floor_plan_url
    ) ?? null;
  return { raia_id: l.raia_id, title: titleOf(l), price: priceLabel(l), image, url: `/property/${l.raia_id}` };
}

/** Narrow server results to the asked place and feed; keep the deck's order. */
export function selectConciergeResults(listings: Listing[], pq: PropertyQuery): Listing[] {
  return listings.filter((l) => (!pq.feed || feedOf(l) === pq.feed) && matchesPlace(l, pq));
}
