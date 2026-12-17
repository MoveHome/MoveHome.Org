import { describe, expect, it } from 'vitest';
import type { Listing } from '../lib/types';
import {
  buildPropertyDescriptionWithCta,
  cardFacts,
  heroPhotoOf,
  featureLabel,
  isActivatable,
  isTextEntry,
  serviceLabel,
  shortRef,
  similarListings
} from '../lib/property-card';
import {
  matchesPlace,
  parsePropertyQuery,
  selectConciergeResults,
  toConciergeResult,
  toSearchParams
} from '../lib/concierge-search';

const listing = (over: Partial<Listing> = {}): Listing =>
  ({ photos: [], features: [], service_type: 'long_term', currency: 'GBP', un_locode: 'GBLON', ...over }) as Listing;

describe('concierge: parsePropertyQuery', () => {
  it('turns the reported failing question into filters', () => {
    const pq = parsePropertyQuery('2 bed flat in east London under 2600');
    expect(pq).toMatchObject({ bedrooms: 2, propertyType: 'flat', maxPrice: 2600, region: 'east' });
    expect(pq?.places).toEqual([]);
  });

  it('reads prices with symbols, commas and k suffixes', () => {
    expect(parsePropertyQuery('flat to rent under £2,600')?.maxPrice).toBe(2600);
    expect(parsePropertyQuery('two bedroom flat, budget 2.5k')?.maxPrice).toBe(2500);
    expect(parsePropertyQuery('house to buy up to £650k')).toMatchObject({ feed: 'sales', maxPrice: 650_000 });
  });

  it('picks the feed from the wording', () => {
    expect(parsePropertyQuery('3 bed house for sale')?.feed).toBe('sales');
    expect(parsePropertyQuery('1 bed short stay in Holborn')?.feed).toBe('stay');
    expect(parsePropertyQuery('2 bed to rent')?.feed).toBe('rentals');
  });

  it('treats a studio as zero bedrooms', () => {
    expect(parsePropertyQuery('studio in Canary Wharf')).toMatchObject({ propertyType: 'studio', bedrooms: 0 });
  });

  it('captures postcodes and place names', () => {
    expect(parsePropertyQuery('2 bed in E3')?.postcodes).toEqual(['E3']);
    expect(parsePropertyQuery('flat in Canary Wharf under 3000')?.places).toEqual(['canary wharf']);
    expect(parsePropertyQuery('flat near Bow')?.places).toEqual(['bow']);
  });

  it('leaves questions about the service to the FAQ', () => {
    expect(parsePropertyQuery('how does MoveHome work?')).toBeNull();
    expect(parsePropertyQuery('how do I find a flat?')).toBeNull();
    expect(parsePropertyQuery('is it free for renters')).toBeNull();
    expect(parsePropertyQuery('')).toBeNull();
  });

  it('still searches a question that carries a concrete filter', () => {
    expect(parsePropertyQuery('do you have any 2 bed flats?')?.bedrooms).toBe(2);
  });
});

describe('concierge: search params and place matching', () => {
  it('maps the parsed query onto searchListings filters', () => {
    const params = toSearchParams(parsePropertyQuery('2 bed flat to rent in east London under 2600')!);
    expect(params).toMatchObject({ service_type: 'long_term', bedrooms_min: 2, bedrooms_max: 2, rent_pcm_max: 2600 });
    expect(params.asking_price_max).toBeUndefined();
  });

  it('reads a large budget with no feed as a purchase price', () => {
    const params = toSearchParams(parsePropertyQuery('2 bed flat under 450k')!);
    expect(params.asking_price_max).toBe(450_000);
    expect(params.rent_pcm_max).toBeUndefined();
  });

  it('matches east London by E postcodes, not EC', () => {
    const pq = parsePropertyQuery('2 bed in east london')!;
    expect(matchesPlace(listing({ postcode_district: 'E3' }), pq)).toBe(true);
    expect(matchesPlace(listing({ postcode_district: 'E14' }), pq)).toBe(true);
    expect(matchesPlace(listing({ postcode_district: 'UB1' }), pq)).toBe(false);
    expect(matchesPlace(listing({ postcode_district: 'EC1V' }), pq)).toBe(false);
  });

  it('matches named places against suburb and headline', () => {
    const pq = parsePropertyQuery('flat in Bow under 3000')!;
    expect(matchesPlace(listing({ suburb: 'Bow', postcode_district: 'E3' }), pq)).toBe(true);
    expect(matchesPlace(listing({ postcode_district: 'E3' }), pq)).toBe(true); // E3 resolves to Bow
    expect(matchesPlace(listing({ suburb: 'Southall', postcode_district: 'UB1' }), pq)).toBe(false);
  });

  it('keeps only the asked feed and shapes cards for the widget', () => {
    const pq = parsePropertyQuery('2 bed to rent in E3')!;
    const rows = [
      listing({ raia_id: 'prop-gb-a-0001', postcode_district: 'E3', bedrooms: 2, rent_pcm: 2500, photo_url: 'https://x/a.jpg' }),
      listing({ raia_id: 'prop-gb-b-0002', postcode_district: 'E3', service_type: 'sale', asking_price: 400000 })
    ];
    const picked = selectConciergeResults(rows, pq);
    expect(picked.map((l) => l.raia_id)).toEqual(['prop-gb-a-0001']);
    expect(toConciergeResult(picked[0])).toMatchObject({
      price: '£2,500 pcm',
      image: 'https://x/a.jpg',
      url: '/property/prop-gb-a-0001'
    });
  });
});

describe('details card: features and similar listings', () => {
  it('writes feed feature codes as words', () => {
    expect(featureLabel('WASHING_MACHINE')).toBe('washing machine');
    expect(featureLabel('BALCONY')).toBe('balcony');
    expect(featureLabel('Wi-Fi')).toBe('Wi-Fi');
  });

  it('no longer prints raw codes in the synthesized description', () => {
    const text = buildPropertyDescriptionWithCta(
      listing({ bedrooms: 2, suburb: 'Bow', postcode_district: 'E3', rent_pcm: 2561, features: ['BALCONY', 'GARDEN', 'WASHING_MACHINE'] })
    );
    expect(text).toContain('balcony, garden, washing machine');
    expect(text).not.toMatch(/WASHING_MACHINE|BALCONY/);
  });

  const bow = listing({ raia_id: 'bow', suburb: 'Bow', postcode_district: 'E3', bedrooms: 2, rent_pcm: 2561 });

  it('prefers the same area over the rest of the city (the Bow → Southall bug)', () => {
    const pool = [
      bow,
      listing({ raia_id: 'southall', postcode_district: 'UB1', bedrooms: 0, rent_pcm: 1569 }),
      listing({ raia_id: 'wembley', postcode_district: 'HA9', bedrooms: 2, rent_pcm: 2305 }),
      listing({ raia_id: 'canary', postcode_district: 'E14', bedrooms: 2, rent_pcm: 2700 }),
      listing({ raia_id: 'bow2', postcode_district: 'E3', bedrooms: 1, rent_pcm: 1900 })
    ];
    const { listings, nearby } = similarListings(bow, pool);
    expect(nearby).toBe(true);
    expect(listings.map((l) => l.raia_id)).toEqual(['bow2', 'canary']);
  });

  it('never suggests a different feed', () => {
    const pool = [bow, listing({ raia_id: 'sale', postcode_district: 'E3', service_type: 'sale', asking_price: 500000 })];
    expect(similarListings(bow, pool).listings).toEqual([]);
  });

  it('falls back to the same city and says it is not nearby', () => {
    const pool = [
      bow,
      listing({ raia_id: 'far-cheap', postcode_district: 'UB1', bedrooms: 2, rent_pcm: 1500 }),
      listing({ raia_id: 'far-close', postcode_district: 'HA9', bedrooms: 2, rent_pcm: 2500 }),
      listing({ raia_id: 'bkk', un_locode: 'THBKK', currency: 'THB', rent_pcm: 30000 })
    ];
    const { listings, nearby } = similarListings(bow, pool);
    expect(nearby).toBe(false);
    expect(listings.map((l) => l.raia_id)).toEqual(['far-close', 'far-cheap']);
  });
});

describe('details card: deal type and keyboard targets', () => {
  it('writes the deal type in words, not the DB code', () => {
    expect(serviceLabel(listing({ service_type: 'long_term' }))).toBe('Long-term let');
    expect(serviceLabel(listing({ service_type: 'short_term' }))).toBe('Short let');
    expect(serviceLabel(listing({ service_type: 'sale' }))).toBe('For sale');
  });

  // Minimal stand-ins: the helpers only read tagName, role and isContentEditable.
  const el = (tagName: string, role: string | null = null, isContentEditable = false) =>
    ({ tagName, isContentEditable, getAttribute: (n: string) => (n === 'role' ? role : null) }) as unknown as EventTarget;

  it('leaves typing targets alone', () => {
    for (const t of ['INPUT', 'TEXTAREA', 'SELECT']) expect(isTextEntry(el(t))).toBe(true);
    expect(isTextEntry(el('DIV', null, true))).toBe(true);
    expect(isTextEntry(el('BUTTON'))).toBe(false);
    expect(isTextEntry(null)).toBe(false);
  });

  it('treats focused buttons and links as owning Enter (Enter on Save must not open the drawer)', () => {
    expect(isActivatable(el('BUTTON'))).toBe(true);
    expect(isActivatable(el('A'))).toBe(true);
    expect(isActivatable(el('DIV', 'button'))).toBe(true);
    expect(isActivatable(el('INPUT'))).toBe(true);
    expect(isActivatable(el('BODY'))).toBe(false);
    expect(isActivatable(el('DIV'))).toBe(false);
  });
});

describe('details card: agency reference', () => {
  it('shortens a CRM UUID but keeps short refs whole', () => {
    expect(shortRef('64cd576e-6cf8-47cc-a7d5-00d4d3da401b')).toBe('64CD576E…');
    expect(shortRef('RLF-1234')).toBe('RLF-1234');
  });
});

describe('card face: facts and hero photo', () => {
  it('lists beds, baths and type, and calls zero bedrooms a studio', () => {
    expect(cardFacts(listing({ bedrooms: 2, bathrooms: 1, property_type: 'flat' })).map((f) => f.label)).toEqual([
      '2 bed',
      '1 bath',
      'Flat'
    ]);
    expect(cardFacts(listing({ bedrooms: 0, bathrooms: null, property_type: 'studio' })).map((f) => f.label)).toEqual([
      'Studio'
    ]);
  });

  it('never uses the floorplan as the hero photo', () => {
    const l = listing({ photo_url: null, featured_image_url: null, floor_plan_url: 'fp.png', photos: [{ url: 'fp.png' }, { url: 'a.jpg' }] } as Partial<Listing>);
    expect(heroPhotoOf(l)).toBe('a.jpg');
  });
});
