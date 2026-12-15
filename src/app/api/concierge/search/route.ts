// GET /api/concierge/search?q=2+bed+flat+in+east+London+under+2600
//
// Backs the AI Concierge widget: parses the visitor's sentence into filters,
// runs the same public listing search as the deck and the A2A skill, then
// narrows by the place words. Returns `{ search: false }` when the message is
// not a listing search, so the widget answers from its FAQ instead.

import { NextResponse } from 'next/server';
import { createHash } from 'node:crypto';
import { searchListings } from '@/lib/queries';
import {
  parsePropertyQuery,
  selectConciergeResults,
  toConciergeResult,
  toSearchParams
} from '@/lib/concierge-search';
import { enforceRateLimit, rateLimitHeaders } from '@/lib/portal/rate-limit';

export const dynamic = 'force-dynamic';

const SEARCH_PER_MIN = 30;
const MAX_RESULTS = 5;

function clientIpKey(request: Request): string {
  const fwd = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  const ip = fwd || request.headers.get('x-real-ip') || 'unknown';
  return `concierge:${createHash('sha256').update(ip).digest('hex').slice(0, 32)}`;
}

export async function GET(request: Request) {
  const q = new URL(request.url).searchParams.get('q')?.slice(0, 300) ?? '';
  const pq = parsePropertyQuery(q);
  if (!pq) return NextResponse.json({ search: false });

  // Fail open if the limiter store is unavailable, as /api/enquire does.
  let rlHeaders: Record<string, string> = {};
  try {
    const decision = await enforceRateLimit(clientIpKey(request), 'concierge.search', SEARCH_PER_MIN);
    rlHeaders = rateLimitHeaders(decision);
    if (!decision.ok) {
      return NextResponse.json(
        { error: 'Too many searches. Please wait a moment and try again.' },
        { status: 429, headers: { ...rlHeaders, 'Retry-After': String(decision.retryAfter) } }
      );
    }
  } catch {
    /* limiter unavailable — fail open */
  }

  const { results } = await searchListings(toSearchParams(pq));
  const matched = selectConciergeResults(results, pq);
  return NextResponse.json(
    {
      search: true,
      query: pq,
      total: matched.length,
      results: matched.slice(0, MAX_RESULTS).map(toConciergeResult)
    },
    { headers: { ...rlHeaders, 'Cache-Control': 'no-store' } }
  );
}
