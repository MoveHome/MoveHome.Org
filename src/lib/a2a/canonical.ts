// RAIA v0.3 wire contract for the A2A read skills (search_properties, get_property).
// Every node takes the same search parameters (raia-protocol schemas/search-request.json)
// and returns the same cards (schemas/property.json), so an agent written against one
// node works on the other. MoveHome's own field names stay accepted as deprecated
// aliases until 2027-03-31 (raia-protocol conformance/README.md).

import { getEstateAgentProfile } from '@/lib/agent-directory';
import type { Furnishing, Listing, ListingStatus, PropertyType, SearchParams, ServiceType } from '@/lib/types';

export type TransactionType = 'LETTINGS' | 'SALES';

export const CANONICAL_PROPERTY_TYPES = [
  'FLAT', 'APARTMENT', 'STUDIO', 'MAISONETTE', 'TERRACED', 'END_TERRACE', 'SEMI_DETACHED',
  'DETACHED', 'BUNGALOW', 'COTTAGE', 'TOWNHOUSE', 'LAND', 'COMMERCIAL', 'OTHER'
] as const;
export type CanonicalPropertyType = (typeof CANONICAL_PROPERTY_TYPES)[number];

// Canonical filters this node cannot apply. The contract says refuse, never ignore:
// silently dropping `furnishing` would return unfurnished flats to someone who asked
// for furnished ones.
export const UNSUPPORTED_CANONICAL_FILTERS = [
  'min_rent_pcm', 'min_price', 'currency', 'available_from', 'furnishing', 'parking',
  'outside_space', 'tenure', 'epc_min_rating', 'min_floor_area_sqm', 'term_months'
] as const;

// Each canonical filter and the MoveHome name it replaces. Sending both is an error.
export const CANONICAL_ALIASES: Record<string, string> = {
  transaction_type: 'service_type',
  min_bedrooms: 'bedrooms_min',
  max_bedrooms: 'bedrooms_max',
  max_rent_pcm: 'rent_pcm_max',
  max_price: 'asking_price_max'
};

const SERVICE_FOR_TRANSACTION: Record<TransactionType, ServiceType> = {
  LETTINGS: 'long_term',
  SALES: 'sale'
};

// MoveHome stores five coarse types. A canonical type narrows to the coarse one it
// belongs to, so DETACHED searches every house: broader, never wrong.
const COARSE_PROPERTY_TYPE: Record<CanonicalPropertyType, PropertyType> = {
  FLAT: 'flat', APARTMENT: 'flat', MAISONETTE: 'flat', STUDIO: 'studio',
  TERRACED: 'house', END_TERRACE: 'house', SEMI_DETACHED: 'house', DETACHED: 'house',
  BUNGALOW: 'house', COTTAGE: 'house', TOWNHOUSE: 'house',
  LAND: 'land', COMMERCIAL: 'commercial', OTHER: 'other'
};

const CARD_PROPERTY_TYPE: Record<PropertyType, CanonicalPropertyType> = {
  flat: 'FLAT', studio: 'STUDIO', house: 'OTHER', commercial: 'COMMERCIAL', land: 'LAND', other: 'OTHER'
};

const CARD_STATUS: Record<ListingStatus, string> = {
  available: 'AVAILABLE',
  under_offer: 'UNDER_OFFER',
  let_agreed: 'LET_AGREED',
  sale_agreed: 'SOLD_STC',
  exchanged: 'SOLD_STC',
  completed: 'OFF_MARKET',
  fallen_through: 'AVAILABLE',
  withdrawn: 'WITHDRAWN',
  paused: 'OFF_MARKET'
};

const CARD_FURNISHING: Record<Furnishing, string> = {
  furnished: 'FURNISHED',
  part_furnished: 'PART_FURNISHED',
  unfurnished: 'UNFURNISHED'
};

export interface CanonicalSearchInput {
  transaction_type?: TransactionType;
  property_type?: CanonicalPropertyType;
  min_bedrooms?: number;
  max_bedrooms?: number;
  max_rent_pcm?: number;
  max_price?: number;
}

/** Canonical filters → the data layer's SearchParams. */
export function canonicalSearchParams(input: CanonicalSearchInput): Partial<SearchParams> {
  const out: Partial<SearchParams> = {};
  if (input.transaction_type) out.service_type = SERVICE_FOR_TRANSACTION[input.transaction_type];
  if (input.property_type) out.property_type = COARSE_PROPERTY_TYPE[input.property_type];
  if (input.min_bedrooms != null) out.bedrooms_min = input.min_bedrooms;
  if (input.max_bedrooms != null) out.bedrooms_max = input.max_bedrooms;
  if (input.max_rent_pcm != null) out.rent_pcm_max = input.max_rent_pcm;
  if (input.max_price != null) out.asking_price_max = input.max_price;
  return out;
}

function positiveOrNull(n: number | null): number | null {
  return n != null && n > 0 ? n : null;
}

function intOrNull(n: number | null): number | null {
  return n != null && Number.isInteger(n) && n >= 0 ? n : null;
}

function isHttpUrl(s: string | null | undefined): s is string {
  if (!s || s.length > 500) return false;
  try {
    const u = new URL(s);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

/**
 * One listing as a RAIA v0.3 property card (raia-protocol schemas/property.json).
 * Location stays masked: postcode district and suburb only, and no coordinates,
 * because the card allows district centroids only and MoveHome may hold plot-level ones.
 */
export function toCanonicalCard(l: Listing) {
  const profile = getEstateAgentProfile(l.agent_id);
  const sale = l.service_type === 'sale';
  const rent = sale ? null : positiveOrNull(l.rent_pcm);
  const price = sale ? positiveOrNull(l.asking_price) : null;
  const gb = l.jurisdiction_extensions?.gb;
  const photos = (l.photos ?? [])
    .filter((p) => isHttpUrl(p.url))
    .slice(0, 50)
    .map((p, i) => ({
      url: p.url,
      ...(p.caption ? { caption: p.caption.slice(0, 200) } : {}),
      order: Number.isInteger(p.order) && (p.order as number) >= 0 ? (p.order as number) : i
    }));
  const description = l.marketing_description?.trim();

  return {
    raia_id: l.raia_id,
    raia_version: '0.3',
    agent_card_url: l.agent_card_url ?? profile?.agent_card_url ?? null,
    transaction_type: (sale ? 'SALES' : 'LETTINGS') as TransactionType,
    status: CARD_STATUS[l.listing_status ?? 'available'] ?? 'AVAILABLE',
    property_type: l.property_type ? CARD_PROPERTY_TYPE[l.property_type] : null,
    location: {
      district: l.suburb ?? l.postcode_district ?? null,
      postcode_district: l.postcode_district ?? null,
      un_locode: l.un_locode && /^[A-Z]{2}[A-Z0-9]{3}$/.test(l.un_locode) ? l.un_locode : null,
      lat: null,
      lng: null
    },
    headline: (l.headline ?? l.raia_id).slice(0, 150),
    description: description ? description.slice(0, 5000) : null,
    bedrooms: intOrNull(l.bedrooms),
    bathrooms: intOrNull(l.bathrooms),
    floor_area_sqm: positiveOrNull(l.floor_area_sqm),
    available_from: l.available_from && /^\d{4}-\d{2}-\d{2}/.test(l.available_from) ? l.available_from.slice(0, 10) : null,
    asking_rent_pcm: rent,
    rent_frequency: rent != null ? 'MONTHLY' : null,
    asking_price: price,
    currency: (rent ?? price) != null && l.currency && /^[A-Z]{3}$/.test(l.currency) ? l.currency : null,
    tenure: sale && gb?.tenure ? gb.tenure.toUpperCase() : null,
    furnishing: l.furnishing ? CARD_FURNISHING[l.furnishing] ?? null : null,
    epc_rating: gb?.epc_rating ?? null,
    features: (l.features ?? []).slice(0, 10),
    media: {
      photos,
      ...(isHttpUrl(l.floor_plan_url) ? { floorplans: [{ url: l.floor_plan_url, order: 0 }] } : {}),
      ...(isHttpUrl(l.tour_360_url) ? { virtual_tours: [{ url: l.tour_360_url, order: 0 }] } : {})
    },
    listing_agent: {
      name: profile?.name ?? l.agent_id,
      raia_id: l.agent_id,
      // A curated profile (company registration checked by hand) is the only
      // verification MoveHome holds for an agency.
      verified: profile != null
    },
    enquiry_endpoint: l.enquiry_endpoint
  };
}
