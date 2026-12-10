// A2A skill handlers. Each maps validated params onto the existing data layer
// (src/lib/queries.ts) or the shared enquiry pipeline (src/lib/enquiry.ts) and
// returns artifacts the calling agent can consume — a machine-readable DataPart
// plus a short human-readable summary. Handlers throw SkillError for client-facing
// failures (bad params, not found); the executor turns those into a failed Task.

import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { getListingByRaiaId, searchListings } from '@/lib/queries';
import { createEnquiry } from '@/lib/enquiry';
import { createApplication, getApplicationStatus } from '@/lib/applications';
import { agentWritesEnabled, AGENT_WRITES_DISABLED_MESSAGE, buildAttribution } from '@/lib/agent-write-policy';
import type { Listing, PropertyType, SearchParams } from '@/lib/types';
import type { Artifact } from './types';
import {
  CANONICAL_ALIASES,
  CANONICAL_PROPERTY_TYPES,
  canonicalSearchParams,
  toCanonicalCard,
  UNSUPPORTED_CANONICAL_FILTERS,
  type CanonicalPropertyType
} from './canonical';

const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || 'https://movehome.org').replace(/\/$/, '');
const RAIA_ID_RE = /^prop-[a-z]{2}-[a-z0-9-]{2,32}-[0-9]{4,}$/;
// ISO 8601 date or datetime, e.g. 2026-06-15 or 2026-06-15T14:30:00Z.
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2})?(\.\d+)?(Z|[+-]\d{2}:\d{2})?)?$/;

export interface SkillResult {
  artifacts: Artifact[];
  summary: string;
}

// Thrown by skill handlers for client-facing failures. The A2A executor maps
// these to a Task with status `failed` carrying the message (not a 5xx/crash).
export class SkillError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SkillError';
  }
}

function parse<T>(schema: z.ZodType<T>, params: unknown): T {
  const result = schema.safeParse(params ?? {});
  if (!result.success) {
    const details = result.error.issues
      .map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`)
      .join('; ');
    throw new SkillError(`Invalid parameters: ${details}`);
  }
  return result.data;
}

// A zero or negative price is never a real one — publish it as "no price" (null)
// so agents say "price on application" rather than quoting £0.
function priceOrNull(n: number | null): number | null {
  return n != null && n > 0 ? n : null;
}

// Curated public projection of a listing — the same data the public card shows,
// shaped for agent consumption (no internal sync/snapshot bookkeeping).
function toPublicListing(l: Listing) {
  const rent_pcm = priceOrNull(l.rent_pcm);
  const daily_rate = priceOrNull(l.daily_rate);
  const asking_price = priceOrNull(l.asking_price);
  return {
    raia_id: l.raia_id,
    agent_id: l.agent_id,
    url: `${SITE_URL}/property/${l.raia_id}`,
    headline: l.headline,
    description: l.marketing_description,
    property_type: l.property_type,
    service_type: l.service_type,
    status: l.listing_status,
    bedrooms: l.bedrooms,
    bathrooms: l.bathrooms,
    floor_area_sqm: l.floor_area_sqm,
    furnishing: l.furnishing,
    available_from: l.available_from,
    price: {
      rent_pcm,
      daily_rate,
      asking_price,
      currency: (rent_pcm ?? daily_rate ?? asking_price) != null ? l.currency : null
    },
    location: {
      un_locode: l.un_locode,
      jurisdiction: l.jurisdiction,
      street_name: l.street_name,
      suburb: l.suburb,
      postcode_district: l.postcode_district,
      latitude: l.latitude,
      longitude: l.longitude
    },
    features: l.features,
    media: {
      photo_url: l.photo_url,
      photos: l.photos,
      floor_plan_url: l.floor_plan_url,
      video_url: l.video_url,
      tour_360_url: l.tour_360_url
    },
    jurisdiction_extensions: l.jurisdiction_extensions
  };
}

// ── search_properties ─────────────────────────────────────────────────────
// Takes the RAIA v0.3 parameters every node accepts (raia-protocol
// schemas/search-request.json). MoveHome's earlier names stay accepted as
// deprecated aliases until 2027-03-31.
const LEGACY_PROPERTY_TYPES = ['flat', 'house', 'studio', 'commercial', 'land', 'other'] as const;

const searchSchema = z
  .object({
    // Clients send lowercase/padded codes in practice; normalise before matching.
    un_locode: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{2}[A-Z0-9]{3}$/, 'un_locode must be a 5-char UN/LOCODE, e.g. GBLON')
      .optional(),
    transaction_type: z.enum(['LETTINGS', 'SALES']).optional(),
    property_type: z.union([z.enum(CANONICAL_PROPERTY_TYPES), z.enum(LEGACY_PROPERTY_TYPES)]).optional(),
    min_bedrooms: z.number().int().min(0).max(50).optional(),
    max_bedrooms: z.number().int().min(0).max(50).optional(),
    max_rent_pcm: z.number().finite().min(0).max(1_000_000).optional(),
    max_price: z.number().finite().min(0).max(1_000_000_000).optional(),
    // Deprecated MoveHome names.
    service_type: z.enum(['long_term', 'short_term', 'sale']).optional(),
    bedrooms_min: z.number().int().min(0).max(50).optional(),
    bedrooms_max: z.number().int().min(0).max(50).optional(),
    rent_pcm_max: z.number().finite().min(0).max(1_000_000).optional(),
    asking_price_max: z.number().finite().min(0).max(1_000_000_000).optional(),
    features: z.array(z.string().trim().min(1).max(60)).max(20).optional(),
    limit: z.number().int().min(1).max(50).optional(),
    offset: z.number().int().min(0).max(10_000).optional()
  })
  .strict();

// Refuse what this node cannot honour, with a message an agent can act on,
// instead of a generic unknown-key error or a silently ignored filter.
function rejectUnsupportedSearch(params: unknown): void {
  if (!params || typeof params !== 'object' || Array.isArray(params)) return;
  const keys = Object.keys(params);
  const unsupported = keys.filter((k) => (UNSUPPORTED_CANONICAL_FILTERS as readonly string[]).includes(k));
  if (unsupported.length) {
    throw new SkillError(`This node cannot filter by ${unsupported.join(', ')}. Send the search without it.`);
  }
  for (const [canonical, legacy] of Object.entries(CANONICAL_ALIASES)) {
    if (keys.includes(canonical) && keys.includes(legacy)) {
      throw new SkillError(`Send ${canonical} or its deprecated alias ${legacy}, not both.`);
    }
  }
}

async function searchProperties(params: unknown): Promise<SkillResult> {
  rejectUnsupportedSearch(params);
  const input = parse(searchSchema, params);
  const { transaction_type, property_type, min_bedrooms, max_bedrooms, max_rent_pcm, max_price, ...rest } = input;
  const canonicalType = (CANONICAL_PROPERTY_TYPES as readonly string[]).includes(property_type ?? '')
    ? (property_type as CanonicalPropertyType)
    : undefined;
  const searchParams: SearchParams = {
    ...rest,
    ...(property_type && !canonicalType ? { property_type: property_type as PropertyType } : {}),
    ...canonicalSearchParams({ transaction_type, property_type: canonicalType, min_bedrooms, max_bedrooms, max_rent_pcm, max_price }),
    limit: input.limit ?? 24
  };
  const { results, total } = await searchListings(searchParams);
  const properties = results.map(toCanonicalCard);
  const listings = results.map(toPublicListing); // deprecated: removed after 2027-03-31

  return {
    summary:
      total === 0
        ? 'No listings matched the search criteria.'
        : `Found ${total} listing${total === 1 ? '' : 's'}; returning ${listings.length}.`,
    artifacts: [
      {
        artifactId: randomUUID(),
        name: 'search_results',
        parts: [
          {
            kind: 'data',
            data: {
              properties,
              total,
              count: properties.length,
              offset: searchParams.offset ?? 0,
              limit: searchParams.limit,
              listings
            }
          }
        ]
      }
    ]
  };
}

// ── get_property ────────────────────────────────────────────────────────────
const getSchema = z
  .object({
    raia_id: z.string().regex(RAIA_ID_RE, 'raia_id must look like prop-gb-acme-12345678')
  })
  .strict();

async function getProperty(params: unknown): Promise<SkillResult> {
  const { raia_id } = parse(getSchema, params);
  const listing = await getListingByRaiaId(raia_id);
  if (!listing || listing.visibility !== 'public') {
    throw new SkillError(`No public listing found for ${raia_id}.`);
  }

  return {
    summary: listing.headline ? `Listing: ${listing.headline}` : `Listing ${raia_id}`,
    artifacts: [
      {
        artifactId: randomUUID(),
        name: 'property',
        // The data is the canonical card itself; `listing` is deprecated (removed after 2027-03-31).
        parts: [{ kind: 'data', data: { ...toCanonicalCard(listing), listing: toPublicListing(listing) } }]
      }
    ]
  };
}

// ── create_enquiry ────────────────────────────────────────────────────────
const enquirySchema = z
  .object({
    raia_id: z.string().regex(RAIA_ID_RE, 'raia_id must look like prop-gb-acme-12345678'),
    enquirer: z
      .object({
        name: z.string().trim().min(1).max(200),
        email: z.string().trim().email(),
        phone: z.string().trim().max(40).optional(),
        preferred_contact: z.enum(['email', 'phone', 'whatsapp']).optional()
      })
      .strict(),
    message: z.string().trim().min(1).max(2000),
    viewing_request: z
      .object({
        preferred_dates: z
          .array(z.string().max(40).regex(ISO_DATE_RE, 'preferred_dates must be ISO 8601 dates'))
          .min(1)
          .max(3),
        party_size: z.number().int().min(1).max(50).optional()
      })
      .strict()
      .optional(),
    // Caller-asserted platform (e.g. "grok", "gemini", "muse"). Recorded as
    // claimed_platform only; it never sets verified_platform.
    claimed_platform: z.string().trim().min(1).max(64).optional(),
    // Retrying with the same key returns the original receipt, no second send.
    idempotency_key: z.string().trim().min(8).max(128).optional()
  })
  .strict();

async function createEnquirySkill(params: unknown): Promise<SkillResult> {
  // Ruling #1/#5 (MoveHome/MoveHome.Org#34): agent writes are flag-gated,
  // default off. The route rejects earlier; this is defence in depth.
  if (!agentWritesEnabled()) {
    throw new SkillError(AGENT_WRITES_DISABLED_MESSAGE);
  }
  const input = parse(enquirySchema, params);
  const result = await createEnquiry({
    agent: {
      attribution: buildAttribution('a2a', input.claimed_platform),
      idempotencyKey: input.idempotency_key ?? null
    },
    raia_id: input.raia_id,
    name: input.enquirer.name,
    email: input.enquirer.email,
    phone: input.enquirer.phone ?? null,
    preferred_contact: input.enquirer.preferred_contact ?? null,
    message: input.message,
    viewing_request: input.viewing_request ?? null,
    userId: null,
    ipCountry: null
  });

  if (!result.ok) {
    throw new SkillError(result.error);
  }

  return {
    summary: `Enquiry ${result.enquiry_id} received and routed to the source agent.`,
    artifacts: [
      {
        artifactId: randomUUID(),
        name: 'enquiry_receipt',
        parts: [
          { kind: 'data', data: { enquiry_id: result.enquiry_id, status: result.status } }
        ]
      }
    ]
  };
}

// ── request_viewing / submit_offer / get_application_status (raia ADR-510) ──
// MoveHome records the request and forwards it to the listing agency, which
// files it for a human. Writes share create_enquiry's pilot flag and TEST fence.
const applicantSchema = z
  .object({
    name: z.string().trim().min(1).max(200),
    email: z.string().trim().email().max(254),
    phone: z.string().trim().max(40).optional()
  })
  .strict();
const ISO_DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

const requestViewingSchema = z
  .object({
    raia_id: z.string().regex(RAIA_ID_RE, 'raia_id must look like prop-gb-acme-12345678'),
    applicant: applicantSchema,
    preferred_dates: z.array(z.string().regex(ISO_DAY_RE, 'preferred_dates must be YYYY-MM-DD')).min(1).max(3),
    party_size: z.number().int().min(1).max(20).optional(),
    message: z.string().trim().max(2000).optional(),
    claimed_platform: z.string().trim().min(1).max(64).optional(),
    idempotency_key: z.string().trim().min(8).max(128).optional()
  })
  .strict();

const submitOfferSchema = z
  .object({
    raia_id: z.string().regex(RAIA_ID_RE, 'raia_id must look like prop-gb-acme-12345678'),
    applicant: applicantSchema,
    rent_pcm: z.number().positive().max(1_000_000),
    currency: z.string().regex(/^[A-Z]{3}$/, 'currency must be an ISO 4217 code').default('GBP'),
    move_in_date: z.string().regex(ISO_DAY_RE, 'move_in_date must be YYYY-MM-DD'),
    term_months: z.number().int().min(1).max(60).optional(),
    occupants: z.number().int().min(1).max(20).optional(),
    message: z.string().trim().max(2000).optional(),
    claimed_platform: z.string().trim().min(1).max(64).optional(),
    idempotency_key: z.string().trim().min(8).max(128).optional()
  })
  .strict();

const applicationStatusSchema = z
  .object({ application_id: z.string().uuid('application_id must be the id returned when the request was sent') })
  .strict();

/** Read-only progress page; shows the stage only, safe to hand to the applicant. */
function statusUrl(applicationId: string): string {
  return `${SITE_URL}/application/${applicationId}`;
}

function receiptArtifact(name: string, data: Record<string, unknown>): Artifact {
  return { artifactId: randomUUID(), name, parts: [{ kind: 'data', data }] };
}

function forwardNote(forwarded: boolean): string {
  return forwarded
    ? 'It has been sent to the letting agent, who will reply to the applicant directly.'
    : 'It is recorded and will be sent to the letting agent when get_application_status is next called.';
}

async function requestViewingSkill(params: unknown): Promise<SkillResult> {
  if (!agentWritesEnabled()) throw new SkillError(AGENT_WRITES_DISABLED_MESSAGE);
  const input = parse(requestViewingSchema, params);
  const result = await createApplication({
    kind: 'viewing',
    raia_id: input.raia_id,
    applicant: input.applicant,
    message: input.message ?? null,
    viewing: { preferred_dates: input.preferred_dates, ...(input.party_size ? { party_size: input.party_size } : {}) },
    attribution: buildAttribution('a2a', input.claimed_platform),
    idempotencyKey: input.idempotency_key ?? null
  });
  if (!result.ok) throw new SkillError(result.error);
  const r = result.value;
  return {
    summary: `Viewing request ${r.application_id} received. ${forwardNote(r.forwarded)}`,
    artifacts: [receiptArtifact('application_receipt', { ...r, status_url: statusUrl(r.application_id) })]
  };
}

async function submitOfferSkill(params: unknown): Promise<SkillResult> {
  if (!agentWritesEnabled()) throw new SkillError(AGENT_WRITES_DISABLED_MESSAGE);
  const input = parse(submitOfferSchema, params);
  const result = await createApplication({
    kind: 'offer',
    raia_id: input.raia_id,
    applicant: input.applicant,
    message: input.message ?? null,
    offer: {
      rent_pcm: input.rent_pcm,
      currency: input.currency ?? 'GBP',
      move_in_date: input.move_in_date,
      ...(input.term_months ? { term_months: input.term_months } : {}),
      ...(input.occupants ? { occupants: input.occupants } : {})
    },
    attribution: buildAttribution('a2a', input.claimed_platform),
    idempotencyKey: input.idempotency_key ?? null
  });
  if (!result.ok) throw new SkillError(result.error);
  const r = result.value;
  return {
    summary: `Offer ${r.application_id} received. ${forwardNote(r.forwarded)} The offer is not accepted until the agent confirms it.`,
    artifacts: [receiptArtifact('application_receipt', { ...r, status_url: statusUrl(r.application_id) })]
  };
}

async function applicationStatusSkill(params: unknown): Promise<SkillResult> {
  const input = parse(applicationStatusSchema, params);
  const result = await getApplicationStatus(input.application_id);
  if (!result.ok) throw new SkillError(result.error);
  const s = result.value;
  return {
    summary: `Application ${s.application_id} (${s.kind}) is at stage ${s.stage}.`,
    artifacts: [receiptArtifact('application_status', { ...s, status_url: statusUrl(s.application_id) })]
  };
}

// ── Skill router ────────────────────────────────────────────────────────────
const SKILLS: Record<string, (params: unknown) => Promise<SkillResult>> = {
  search_properties: searchProperties,
  get_property: getProperty,
  create_enquiry: createEnquirySkill,
  request_viewing: requestViewingSkill,
  submit_offer: submitOfferSkill,
  get_application_status: applicationStatusSkill
};

export function resolveSkill(skillId: string): ((params: unknown) => Promise<SkillResult>) | null {
  return SKILLS[skillId] ?? null;
}

export const SKILL_IDS = Object.keys(SKILLS);
