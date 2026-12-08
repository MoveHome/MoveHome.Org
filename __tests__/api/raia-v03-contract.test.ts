// RAIA v0.3 wire contract for search_properties / get_property. The schemas in
// __tests__/fixtures/raia-schemas are copies of raia-protocol schemas/ (property.json,
// search-request.json, search-response.json); refresh them when those change.
// The same calls run against the live node every week in raia-protocol's
// conformance/raia_conformance.py.
import { readFileSync } from 'node:fs';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import Ajv2020 from 'ajv/dist/2020';
import type { Listing } from '@/lib/types';

const searchListings = vi.fn();
const getListingByRaiaId = vi.fn();
vi.mock('@/lib/queries', () => ({ searchListings, getListingByRaiaId }));

const { POST } = await import('@/app/api/mcp/route');

function schema(name: string) {
  const s = JSON.parse(readFileSync(new URL(`../fixtures/raia-schemas/${name}.json`, import.meta.url), 'utf8'));
  delete s.$schema; // property.json names its dialect without the trailing /schema
  return s;
}
const ajv = new Ajv2020({ strict: false, validateFormats: false, allErrors: true });
ajv.addSchema(schema('property'));
const validateRequest = ajv.compile(schema('search-request'));
const validateResponse = ajv.compile(schema('search-response'));
const validateCard = ajv.getSchema('https://estateaigents.org/schemas/property.json')!;

const LISTING = {
  raia_id: 'prop-gb-acme-000528',
  agent_id: 'org-gb-acme',
  agent_card_url: 'https://agent.example.com/.well-known/raia.json',
  enquiry_endpoint: 'https://agent.example.com/api/raia/enquire',
  headline: '2-bed flat, Fitzrovia W1T',
  marketing_description: 'Bright flat.',
  property_type: 'flat',
  service_type: 'long_term',
  listing_status: 'let_agreed',
  bedrooms: 2,
  bathrooms: 1,
  floor_area_sqm: null,
  furnishing: 'furnished',
  visibility: 'public',
  rent_pcm: 2990,
  asking_price: null,
  daily_rate: null,
  currency: 'GBP',
  available_from: '2027-02-19',
  un_locode: 'GBLON',
  postcode_district: 'W1T',
  suburb: 'Fitzrovia',
  latitude: 51.5201,
  longitude: -0.1365,
  features: Array.from({ length: 14 }, (_, i) => `FEATURE_${i}`),
  photos: [{ url: 'https://cdn.example.com/a.jpg', order: 0 }, { url: 'not a url' }],
  floor_plan_url: null,
  tour_360_url: null,
  jurisdiction_extensions: { gb: { epc_rating: 'D' } }
} as unknown as Listing;

async function tool(name: string, args: unknown) {
  const res = await POST(
    new Request('http://localhost/api/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })
    })
  );
  const body = (await res.json()) as any;
  const text: string = body.result.content[0].text;
  return { isError: body.result.isError === true, text, data: body.result.isError ? null : JSON.parse(text.slice(text.indexOf('\n\n') + 2)) };
}

const without = (o: Record<string, unknown>, key: string) => Object.fromEntries(Object.entries(o).filter(([k]) => k !== key));

beforeEach(() => {
  searchListings.mockReset();
  getListingByRaiaId.mockReset();
  searchListings.mockResolvedValue({ results: [LISTING], total: 1 });
  getListingByRaiaId.mockResolvedValue(LISTING);
});

describe('search_properties — RAIA v0.3 contract', () => {
  const canonical = { un_locode: 'GBLON', transaction_type: 'LETTINGS', property_type: 'DETACHED', min_bedrooms: 2, max_rent_pcm: 3000, limit: 5 };

  it('accepts the canonical request and maps it onto the data layer', async () => {
    expect(validateRequest(canonical)).toBe(true);
    const { isError } = await tool('search_properties', canonical);
    expect(isError).toBe(false);
    expect(searchListings).toHaveBeenCalledWith({
      un_locode: 'GBLON', service_type: 'long_term', property_type: 'house', bedrooms_min: 2, rent_pcm_max: 3000, limit: 5
    });
  });

  it('returns a result that validates against search-response.json', async () => {
    const { data } = await tool('search_properties', canonical);
    expect(data.listings).toHaveLength(1); // deprecated, still sent until 2027-03-31
    const ok = validateResponse(without(data, 'listings'));
    expect(validateResponse.errors ?? []).toEqual([]);
    expect(ok).toBe(true);
    const card = data.properties[0];
    expect(card).toMatchObject({ transaction_type: 'LETTINGS', status: 'LET_AGREED', asking_rent_pcm: 2990, rent_frequency: 'MONTHLY' });
    expect(card.location).toEqual({ district: 'Fitzrovia', postcode_district: 'W1T', un_locode: 'GBLON', lat: null, lng: null });
    expect(card.features).toHaveLength(10);
    expect(card.media.photos).toEqual([{ url: 'https://cdn.example.com/a.jpg', order: 0 }]);
  });

  it('refuses a filter it cannot apply instead of ignoring it', async () => {
    const { isError, text } = await tool('search_properties', { ...canonical, furnishing: 'FURNISHED' });
    expect(isError).toBe(true);
    expect(text).toMatch(/cannot filter by furnishing/);
    expect(searchListings).not.toHaveBeenCalled();
  });

  it('refuses a filter sent under both its canonical and deprecated names', async () => {
    const { isError, text } = await tool('search_properties', { transaction_type: 'SALES', service_type: 'sale' });
    expect(isError).toBe(true);
    expect(text).toMatch(/transaction_type or its deprecated alias service_type/);
    expect(searchListings).not.toHaveBeenCalled();
  });

  it('still accepts the deprecated MoveHome names', async () => {
    const { isError } = await tool('search_properties', { un_locode: 'gblon', service_type: 'sale', asking_price_max: 900000 });
    expect(isError).toBe(false);
    expect(searchListings).toHaveBeenCalledWith({ un_locode: 'GBLON', service_type: 'sale', asking_price_max: 900000, limit: 24 });
  });
});

describe('get_property — RAIA v0.3 contract', () => {
  it('returns the canonical card, plus the deprecated listing', async () => {
    const { data } = await tool('get_property', { raia_id: 'prop-gb-acme-000528' });
    expect(data.listing.raia_id).toBe('prop-gb-acme-000528');
    const ok = validateCard(without(data, 'listing'));
    expect(validateCard.errors ?? []).toEqual([]);
    expect(ok).toBe(true);
  });

  it('maps a sale listing to SALES with the asking price and no rent', async () => {
    getListingByRaiaId.mockResolvedValue({
      ...LISTING, service_type: 'sale', listing_status: 'sale_agreed', rent_pcm: null, asking_price: 850000,
      jurisdiction_extensions: { gb: { tenure: 'leasehold' } }
    });
    const { data } = await tool('get_property', { raia_id: 'prop-gb-acme-000528' });
    expect(data).toMatchObject({ transaction_type: 'SALES', status: 'SOLD_STC', asking_price: 850000, asking_rent_pcm: null, tenure: 'LEASEHOLD' });
    expect(validateCard(without(data, 'listing'))).toBe(true);
  });

  it('fails the card schema for the pre-v0.3 shape (must-fail check)', () => {
    expect(validateCard({ listing: { raia_id: 'prop-gb-acme-000528' } })).toBe(false);
  });
});
