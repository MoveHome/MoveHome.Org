// Tenancy applications: viewing requests and lettings offers from prospect
// agents (A2A request_viewing / submit_offer), and their stage read-back
// (get_application_status). raia ADR-509.
//
// MoveHome is a neutral emitter. It records the request, forwards a
// vendor-neutral payload to the listing agency's platform and caches the stage
// it reads back. It holds no vendor credentials and runs no identity or
// referencing checks: the agency does that on its own side.
//
// Only listings whose enquiry endpoint is the EstateAigents platform can take
// an application today, because that is the only agency intake that exists. A
// request for any other listing is refused before anything is stored.

import { randomUUID } from 'node:crypto';
import { createSupabaseAdminClient } from '@/lib/supabase-admin';
import type { Json } from '@/lib/database.types';
import { forwardRequestInit, RAIA_SERVICE_ORIGIN } from '@/lib/enquiry';
import {
  agentWritesEnabled,
  checkTestFence,
  enquiryIdForIdempotencyKey,
  type AgentAttribution
} from '@/lib/agent-write-policy';

import { isApplicationStage as isStage, type ApplicationKind, type ApplicationStage } from '@/lib/application-stages';

export { APPLICATION_STAGES, type ApplicationKind, type ApplicationStage } from '@/lib/application-stages';

export interface ViewingTerms {
  preferred_dates: string[];
  party_size?: number;
}

export interface OfferTerms {
  rent_pcm: number;
  currency: string;
  move_in_date: string;
  term_months?: number;
  occupants?: number;
}

export interface CreateApplicationInput {
  kind: ApplicationKind;
  raia_id: string;
  applicant: { name: string; email: string; phone?: string | null };
  message?: string | null;
  viewing?: ViewingTerms | null;
  offer?: OfferTerms | null;
  attribution: AgentAttribution;
  idempotencyKey?: string | null;
}

export interface ApplicationReceipt {
  application_id: string;
  kind: ApplicationKind;
  stage: ApplicationStage;
  forwarded: boolean;
}

export interface ApplicationStatus {
  application_id: string;
  kind: ApplicationKind;
  raia_id: string;
  stage: ApplicationStage;
  stage_updated_at: string | null;
  submitted_at: string;
  forwarded: boolean;
}

export type Result<T> = { ok: true; value: T } | { ok: false; httpStatus: number; error: string };

const DUP_WINDOW_MINUTES = 10;
const EMAIL_HOURLY_LIMIT = 10;
export const APPLICATIONS_URL = `${RAIA_SERVICE_ORIGIN}/api/raia/applications`;

/** The agency intake exists only on the EstateAigents platform. */
export function acceptsApplications(enquiryEndpoint: string | null | undefined): boolean {
  if (!enquiryEndpoint) return false;
  try {
    return new URL(enquiryEndpoint).origin === RAIA_SERVICE_ORIGIN;
  } catch {
    return false;
  }
}

/**
 * Whether this listing can take an application right now: the pilot switch is
 * on, the listing's org is on the TEST allowlist, it is a long-term let, and its
 * agent has an application intake. Used to show or hide the form.
 */
export function applicationsOpenFor(listing: {
  agent_id: string | null;
  enquiry_endpoint: string | null;
  service_type?: string | null;
}): boolean {
  return (
    agentWritesEnabled() &&
    checkTestFence(listing.agent_id).ok &&
    acceptsApplications(listing.enquiry_endpoint) &&
    (listing.service_type == null || listing.service_type === 'long_term')
  );
}

type Admin = ReturnType<typeof createSupabaseAdminClient>;
type ApplicationRow = {
  application_id: string;
  kind: string;
  raia_id: string;
  applicant_name: string;
  applicant_email: string;
  applicant_phone: string | null;
  message: string | null;
  viewing: Json | null;
  offer: Json | null;
  stage: string;
  stage_updated_at: string | null;
  forwarded_at: string | null;
  submitted_at: string;
};

function wirePayload(row: ApplicationRow) {
  return {
    application_id: row.application_id,
    kind: row.kind,
    raia_id: row.raia_id,
    applicant: {
      name: row.applicant_name,
      email: row.applicant_email,
      ...(row.applicant_phone ? { phone: row.applicant_phone } : {})
    },
    ...(row.message ? { message: row.message } : {}),
    ...(row.viewing ? { viewing: row.viewing } : {}),
    ...(row.offer ? { offer: row.offer } : {}),
    source: { origin: 'movehome.org' },
    submitted_at: row.submitted_at
  };
}

/**
 * Forward one stored application to the agency intake. Never throws: the row is
 * already durable, and a failed forward is retried on the next status read.
 */
async function forward(admin: Admin, row: ApplicationRow): Promise<boolean> {
  try {
    const res = await fetch(APPLICATIONS_URL, {
      method: 'POST',
      ...forwardRequestInit(APPLICATIONS_URL),
      body: JSON.stringify(wirePayload(row)),
      signal: AbortSignal.timeout(10_000)
    });
    const text = await res.text().catch(() => '');
    const { error } = await admin
      .from('tbl_a2a_tenancy_applications')
      .update({
        forwarded_at: res.ok ? new Date().toISOString() : null,
        forwarded_response: { status: res.status, ok: res.ok, body: text.slice(0, 2000) }
      })
      .eq('application_id', row.application_id);
    if (error) console.error('[applications] forward receipt not saved', error.message);
    return res.ok;
  } catch (e) {
    console.error('[applications] forward failed', e instanceof Error ? e.message : e);
    return false;
  }
}

const ROW_COLUMNS =
  'application_id, kind, raia_id, applicant_name, applicant_email, applicant_phone, message, viewing, offer, stage, stage_updated_at, forwarded_at, submitted_at';

export async function createApplication(input: CreateApplicationInput): Promise<Result<ApplicationReceipt>> {
  const admin = createSupabaseAdminClient();

  const { data: listing, error: listingError } = await admin
    .from('tbl_external_raia_listings')
    .select('agent_id, enquiry_endpoint, withdrawn_at, visibility')
    .eq('raia_id', input.raia_id)
    .maybeSingle();
  if (listingError) {
    console.error('[applications] listing lookup', listingError.message);
    return { ok: false, httpStatus: 500, error: 'Listing lookup failed' };
  }
  if (!listing || listing.withdrawn_at || listing.visibility !== 'public') {
    return { ok: false, httpStatus: 404, error: 'Listing not found' };
  }
  // The owning org comes from the database, never the caller (agent-write fence).
  const fence = checkTestFence(listing.agent_id);
  if (!fence.ok) return { ok: false, httpStatus: 403, error: fence.error };
  if (!acceptsApplications(listing.enquiry_endpoint)) {
    return {
      ok: false,
      httpStatus: 409,
      error: "This listing's agent does not take applications over RAIA yet. Send an enquiry with create_enquiry instead."
    };
  }
  if (input.kind === 'offer' && /-sale$/.test(input.raia_id)) {
    return { ok: false, httpStatus: 400, error: 'Offers over RAIA are accepted for lettings only.' };
  }

  let application_id: string = randomUUID();
  const key = input.idempotencyKey?.trim();
  if (key) {
    application_id = enquiryIdForIdempotencyKey(`${input.attribution.channel}:${input.kind}:${input.raia_id}`, key);
    const { data: existing, error } = await admin
      .from('tbl_a2a_tenancy_applications')
      .select('application_id, kind, stage, forwarded_at')
      .eq('application_id', application_id)
      .maybeSingle();
    if (error) {
      console.error('[applications] idempotency lookup', error.message);
      return { ok: false, httpStatus: 500, error: 'Could not record application' };
    }
    if (existing) {
      return {
        ok: true,
        value: {
          application_id,
          kind: existing.kind as ApplicationKind,
          stage: isStage(existing.stage) ? existing.stage : 'received',
          forwarded: existing.forwarded_at != null
        }
      };
    }
  }

  const email = input.applicant.email.trim().toLowerCase();

  // Abuse limits fail CLOSED here: this is an agent write door, not the human form.
  const now = Date.now();
  const [dup, hourly] = await Promise.all([
    admin
      .from('tbl_a2a_tenancy_applications')
      .select('application_id', { count: 'exact', head: true })
      .eq('raia_id', input.raia_id)
      .eq('kind', input.kind)
      .eq('applicant_email', email)
      .gte('submitted_at', new Date(now - DUP_WINDOW_MINUTES * 60_000).toISOString()),
    admin
      .from('tbl_a2a_tenancy_applications')
      .select('application_id', { count: 'exact', head: true })
      .eq('applicant_email', email)
      .gte('submitted_at', new Date(now - 60 * 60_000).toISOString())
  ]);
  if (dup.error || hourly.error) {
    console.error('[applications] abuse check failed', dup.error?.message ?? hourly.error?.message);
    return { ok: false, httpStatus: 503, error: 'Applications are temporarily unavailable. Please retry shortly.' };
  }
  if ((dup.count ?? 0) > 0) {
    return { ok: false, httpStatus: 429, error: `This applicant already sent this ${input.kind === 'offer' ? 'offer' : 'viewing request'} in the last few minutes.` };
  }
  if ((hourly.count ?? 0) >= EMAIL_HOURLY_LIMIT) {
    return { ok: false, httpStatus: 429, error: 'Too many applications from this email address in the last hour.' };
  }

  const row: ApplicationRow = {
    application_id,
    kind: input.kind,
    raia_id: input.raia_id,
    applicant_name: input.applicant.name.trim(),
    applicant_email: email,
    applicant_phone: input.applicant.phone?.trim() || null,
    message: input.message?.trim() || null,
    viewing: (input.kind === 'viewing' ? input.viewing : null) as unknown as Json,
    offer: (input.kind === 'offer' ? input.offer : null) as unknown as Json,
    stage: 'received',
    stage_updated_at: null,
    forwarded_at: null,
    submitted_at: new Date(now).toISOString()
  };

  const { error: insertError } = await admin.from('tbl_a2a_tenancy_applications').insert({
    ...row,
    agent_id: listing.agent_id,
    source: { origin: 'movehome.org', ...input.attribution } as unknown as Json
  });
  if (insertError) {
    if (key && insertError.code === '23505') {
      return { ok: true, value: { application_id, kind: input.kind, stage: 'received', forwarded: false } };
    }
    console.error('[applications] insert', insertError.message);
    return { ok: false, httpStatus: 500, error: 'Could not record application' };
  }

  const forwarded = await forward(admin, row);
  return { ok: true, value: { application_id, kind: input.kind, stage: 'received', forwarded } };
}

/**
 * Stage of one application. Re-forwards it first if the agency never
 * acknowledged it, then reads the stage from the agency and caches it. Falls
 * back to the cached stage when the agency cannot be reached.
 */
export async function getApplicationStatus(applicationId: string): Promise<Result<ApplicationStatus>> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from('tbl_a2a_tenancy_applications')
    .select(ROW_COLUMNS)
    .eq('application_id', applicationId)
    .maybeSingle();
  if (error) {
    console.error('[applications] status lookup', error.message);
    return { ok: false, httpStatus: 500, error: 'Could not read application' };
  }
  if (!data) return { ok: false, httpStatus: 404, error: 'Application not found' };
  const row = data as ApplicationRow;

  let forwarded = row.forwarded_at != null;
  if (!forwarded) forwarded = await forward(admin, row);

  let stage: ApplicationStage = isStage(row.stage) ? row.stage : 'received';
  let stageUpdatedAt = row.stage_updated_at;
  if (forwarded) {
    try {
      const url = `${APPLICATIONS_URL}/${encodeURIComponent(applicationId)}`;
      const init = forwardRequestInit(url);
      const res = await fetch(url, { method: 'GET', headers: init.headers, redirect: init.redirect, signal: AbortSignal.timeout(8_000) });
      if (res.ok) {
        const body = (await res.json()) as { stage?: unknown; updated_at?: unknown };
        if (isStage(body.stage)) {
          const changed = body.stage !== stage;
          stage = body.stage;
          stageUpdatedAt = typeof body.updated_at === 'string' ? body.updated_at : stageUpdatedAt;
          if (changed) {
            const { error: upErr } = await admin
              .from('tbl_a2a_tenancy_applications')
              .update({ stage, stage_updated_at: stageUpdatedAt })
              .eq('application_id', applicationId);
            if (upErr) console.error('[applications] stage cache not saved', upErr.message);
          }
        }
      }
    } catch (e) {
      // swallow-ok: the cached stage below is still a true (possibly older) answer
      console.error('[applications] stage read failed (using cached stage)', e instanceof Error ? e.message : e);
    }
  }

  return {
    ok: true,
    value: {
      application_id: row.application_id,
      kind: row.kind as ApplicationKind,
      raia_id: row.raia_id,
      stage,
      stage_updated_at: stageUpdatedAt,
      submitted_at: row.submitted_at,
      forwarded
    }
  };
}
