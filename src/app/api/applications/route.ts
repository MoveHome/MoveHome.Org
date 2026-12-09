// POST /api/applications — MoveHome's own viewing-request form (raia ADR-509).
//
// Same pipeline as the A2A request_viewing skill (src/lib/applications.ts) and
// the same closed pilot: the agent-write switch must be on and the listing's org
// on the TEST allowlist. The form only renders where both hold
// (applicationsOpenFor), so this check is defence in depth.
//
// Abuse controls: honeypot, per-IP throttle that fails CLOSED, and the per-email
// limits inside createApplication.
import { NextResponse } from 'next/server';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { enforceRateLimit, rateLimitHeaders } from '@/lib/portal/rate-limit';
import { agentWritesEnabled, buildAttribution } from '@/lib/agent-write-policy';
import { createApplication } from '@/lib/applications';

const PER_MIN = 5;
const RAIA_ID_RE = /^prop-[a-z]{2}-[a-z0-9-]{2,32}-[0-9]{4,}$/;
const ISO_DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

const bodySchema = z
  .object({
    raia_id: z.string().regex(RAIA_ID_RE),
    applicant: z
      .object({
        name: z.string().trim().min(1).max(200),
        email: z.string().trim().email().max(254),
        phone: z.string().trim().max(40).optional()
      })
      .strict(),
    preferred_dates: z.array(z.string().regex(ISO_DAY_RE)).min(1).max(3),
    party_size: z.number().int().min(1).max(20).optional(),
    message: z.string().trim().max(2000).optional(),
    company: z.string().max(200).optional() // honeypot
  })
  .strict();

function ipKey(request: Request): string {
  const fwd = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  const ip = fwd || request.headers.get('x-real-ip') || 'unknown';
  return `applications:${createHash('sha256').update(ip).digest('hex').slice(0, 32)}`;
}

export async function POST(request: Request) {
  if (!agentWritesEnabled()) {
    return NextResponse.json({ error: 'Viewing requests are not open yet. Please use the enquiry form.' }, { status: 403 });
  }

  let headers: Record<string, string> = {};
  try {
    const decision = await enforceRateLimit(ipKey(request), 'enquiry.write', PER_MIN);
    headers = rateLimitHeaders(decision);
    if (!decision.ok) {
      return NextResponse.json(
        { error: 'Too many requests. Please wait a moment and try again.' },
        { status: 429, headers: { ...headers, 'Retry-After': String(decision.retryAfter) } }
      );
    }
  } catch {
    return NextResponse.json({ error: 'Viewing requests are temporarily unavailable.' }, { status: 503, headers: { 'Retry-After': '60' } });
  }

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request.' }, { status: 400, headers });
  }
  const parsed = bodySchema.safeParse(raw);
  if (!parsed.success) {
    const field = parsed.error.issues[0]?.path.join('.') || 'request';
    return NextResponse.json({ error: `Please check ${field}.` }, { status: 400, headers });
  }
  const input = parsed.data;

  // Honeypot filled: answer like a success so the bot learns nothing; store nothing.
  if (input.company) {
    return NextResponse.json({ application_id: null, status_url: null }, { headers });
  }

  const result = await createApplication({
    kind: 'viewing',
    raia_id: input.raia_id,
    applicant: input.applicant,
    message: input.message ?? null,
    viewing: { preferred_dates: input.preferred_dates, ...(input.party_size ? { party_size: input.party_size } : {}) },
    attribution: buildAttribution('web', null)
  });
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.httpStatus, headers });
  }
  return NextResponse.json(
    { application_id: result.value.application_id, status_url: `/application/${result.value.application_id}` },
    { headers }
  );
}
