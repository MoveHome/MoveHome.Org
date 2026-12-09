// request_viewing / submit_offer / get_application_status (raia ADR-509).
// MoveHome records the request and forwards it to the agency intake; it holds
// no vendor keys. Proves:
//   T1 the three skills are hidden while agent writes are off
//   T2 writes off -> refused before any DB, limiter or network work
//   T3 MUST FAIL: the TEST fence still blocks a production listing
//   T4 an offer is stored and forwarded to the agency intake only, with the key
//   T5 a listing whose agent has no intake is refused, nothing stored
//   T6 the write throttle covers the new skills and fails closed
//   T7 a retried offer with the same idempotency key is stored and sent once
//   T8 status returns the agency's stage, caches it and carries no contact data
//   T9 status re-forwards an application the agency never acknowledged
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

interface Row { [k: string]: unknown }
const db = {
  listings: new Map<string, Row>(),
  applications: new Map<string, Row>(),
  inserts: 0
};

function fakeFrom(table: string) {
  const filters: Array<[string, unknown]> = [];
  let head = false;
  const store = table === 'tbl_external_raia_listings' ? db.listings : db.applications;
  const rows = () => [...store.values()].filter((r) => filters.every(([k, v]) => r[k] === v));
  const builder: any = {
    select: (_cols?: string, opts?: { head?: boolean }) => { head = !!opts?.head; return builder; },
    eq: (k: string, v: unknown) => { filters.push([k, v]); return builder; },
    gte: () => builder,
    maybeSingle: async () => ({ data: rows()[0] ?? null, error: null }),
    then: (resolve: (v: unknown) => void) =>
      resolve(head ? { count: rows().length, error: null } : { data: rows(), error: null }),
    insert: async (row: Row) => {
      const id = row.application_id as string;
      if (db.applications.has(id)) return { error: { code: '23505', message: 'duplicate key' } };
      db.applications.set(id, { ...row });
      db.inserts++;
      return { error: null };
    },
    update: (patch: Row) => ({
      eq: async (k: string, v: unknown) => {
        for (const r of store.values()) if (r[k] === v) Object.assign(r, patch);
        return { error: null };
      }
    })
  };
  return builder;
}
vi.mock('@/lib/supabase-admin', () => ({ createSupabaseAdminClient: () => ({ from: fakeFrom }) }));

const enforceRateLimit = vi.fn();
vi.mock('@/lib/portal/rate-limit', () => ({ enforceRateLimit, rateLimitHeaders: () => ({}) }));
vi.mock('@/lib/queries', () => ({ searchListings: vi.fn(), getListingByRaiaId: vi.fn() }));
vi.mock('@/lib/a2a/card-signing', () => ({ signAgentCard: async (c: unknown) => c }));

const agency = { postOk: true, stage: 'received' as string };
const fetchSpy = vi.fn(async (url: string, init?: RequestInit) => {
  if ((init?.method ?? 'GET') === 'GET') {
    return new Response(JSON.stringify({ stage: agency.stage, updated_at: '2026-12-09T12:00:00Z' }), { status: 200 });
  }
  return new Response('{"stage":"received"}', { status: agency.postOk ? 200 : 502 });
});
vi.stubGlobal('fetch', fetchSpy);

const { POST } = await import('@/app/api/a2a/route');
const { buildAgentCard } = await import('@/lib/a2a/card');

const INTAKE = 'https://app.estateaigents.com/api/raia/applications';
const PROD = { raia_id: 'prop-gb-rlf-000528', agent_id: 'org-gb-07798821' };
const TEST = { raia_id: 'prop-gb-mhtest-000001', agent_id: 'org-gb-mhtest' };
const OTHER = { raia_id: 'prop-gb-mhother-000002', agent_id: 'org-gb-mhother' };
const OK_DECISION = { ok: true, limit: 5, remaining: 4, resetAt: 0, retryAfter: 0 };

function seed() {
  db.listings.clear();
  db.applications.clear();
  db.inserts = 0;
  for (const l of [PROD, TEST]) {
    db.listings.set(l.raia_id, { ...l, enquiry_endpoint: 'https://app.estateaigents.com/api/raia/enquire', withdrawn_at: null, visibility: 'public' });
  }
  db.listings.set(OTHER.raia_id, { ...OTHER, enquiry_endpoint: 'https://agent.example.com/enquiries', withdrawn_at: null, visibility: 'public' });
}

async function call(skill: string, params: Record<string, unknown>) {
  const res = await POST(
    new Request('http://localhost/api/a2a', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.9' },
      body: JSON.stringify({
        jsonrpc: '2.0', id: 1, method: 'message/send',
        params: { message: { kind: 'message', role: 'user', messageId: 'm-1', parts: [{ kind: 'data', data: { skill, params } }] } }
      })
    })
  );
  return { res, body: (await res.json()) as any };
}
const dataOf = (body: any) => body.result.artifacts[0].parts[0].data;
const applicant = { name: 'Sam Applicant', email: 'Sam@Example.com', phone: '+447700900123' };
const offer = (raia_id: string, extra: Record<string, unknown> = {}) => ({
  raia_id, applicant, rent_pcm: 2450, move_in_date: '2027-01-15', term_months: 12, ...extra
});
const viewing = (raia_id: string) => ({ raia_id, applicant, preferred_dates: ['2026-12-12'], party_size: 2 });
const postsToIntake = () => fetchSpy.mock.calls.filter(([u, i]) => u === INTAKE && i?.method === 'POST');

beforeEach(() => {
  seed();
  agency.postOk = true;
  agency.stage = 'received';
  enforceRateLimit.mockReset().mockResolvedValue(OK_DECISION);
  fetchSpy.mockClear();
  process.env.RAIA_ENQUIRE_SERVICE_KEY = 'svc-key';
  delete process.env.AGENT_ENQUIRY_WRITES;
  delete process.env.AGENT_ENQUIRY_TEST_AGENT_IDS;
});
afterEach(() => {
  delete process.env.AGENT_ENQUIRY_WRITES;
  delete process.env.AGENT_ENQUIRY_TEST_AGENT_IDS;
  delete process.env.RAIA_ENQUIRE_SERVICE_KEY;
});

describe('flag off', () => {
  it('T1 hides the application skills while writes are off', () => {
    const ids = () => buildAgentCard().skills.map((s) => s.id);
    expect(ids()).not.toEqual(expect.arrayContaining(['request_viewing']));
    expect(ids()).not.toContain('get_application_status');
    process.env.AGENT_ENQUIRY_WRITES = 'on';
    expect(ids()).toEqual(expect.arrayContaining(['request_viewing', 'submit_offer', 'get_application_status']));
  });

  it('T2 refuses request_viewing and submit_offer before any work', async () => {
    for (const [skill, p] of [['request_viewing', viewing(TEST.raia_id)], ['submit_offer', offer(TEST.raia_id)]] as const) {
      const { res, body } = await call(skill, p);
      expect(res.status).toBe(403);
      expect(body.error.message).toMatch(/closed pilot/);
    }
    expect(db.inserts).toBe(0);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(enforceRateLimit).not.toHaveBeenCalledWith(expect.anything(), 'enquiry.write', expect.anything());
  });
});

describe('writes on', () => {
  beforeEach(() => {
    process.env.AGENT_ENQUIRY_WRITES = 'on';
    process.env.AGENT_ENQUIRY_TEST_AGENT_IDS = `${TEST.agent_id},${OTHER.agent_id}`;
  });

  it('T3 MUST FAIL: a production listing stays fenced', async () => {
    const { body } = await call('submit_offer', offer(PROD.raia_id));
    expect(body.result.status.state).toBe('failed');
    expect(JSON.stringify(body.result.status.message)).toMatch(/designated test listings/);
    expect(db.inserts).toBe(0);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('T4 stores an offer and forwards it to the agency intake with the service key', async () => {
    const { body } = await call('submit_offer', offer(TEST.raia_id));
    expect(body.result.status.state).toBe('completed');
    const receipt = dataOf(body);
    expect(receipt).toMatchObject({ kind: 'offer', stage: 'received', forwarded: true });

    const stored = db.applications.get(receipt.application_id)!;
    expect(stored.applicant_email).toBe('sam@example.com');
    expect(stored.forwarded_at).toBeTruthy();

    expect(postsToIntake()).toHaveLength(1);
    const [, init] = postsToIntake()[0]!;
    expect((init!.headers as Record<string, string>)['X-RAIA-Service-Key']).toBe('svc-key');
    expect(init!.redirect).toBe('error');
    const wire = JSON.parse(init!.body as string);
    expect(wire).toMatchObject({
      application_id: receipt.application_id,
      kind: 'offer',
      raia_id: TEST.raia_id,
      offer: { rent_pcm: 2450, currency: 'GBP', move_in_date: '2027-01-15', term_months: 12 },
      source: { origin: 'movehome.org' }
    });
    expect(wire.viewing).toBeUndefined();
  });

  it('T4b a viewing request goes the same way', async () => {
    const { body } = await call('request_viewing', viewing(TEST.raia_id));
    expect(body.result.status.state).toBe('completed');
    const wire = JSON.parse(postsToIntake()[0]![1]!.body as string);
    expect(wire).toMatchObject({ kind: 'viewing', viewing: { preferred_dates: ['2026-12-12'], party_size: 2 } });
    expect(wire.offer).toBeUndefined();
  });

  it('T5 refuses a listing whose agent has no application intake', async () => {
    const { body } = await call('submit_offer', offer(OTHER.raia_id));
    expect(body.result.status.state).toBe('failed');
    expect(JSON.stringify(body.result.status.message)).toMatch(/create_enquiry/);
    expect(db.inserts).toBe(0);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('T6 the write throttle covers the new skills and fails closed', async () => {
    await call('submit_offer', offer(TEST.raia_id));
    expect(enforceRateLimit).toHaveBeenCalledWith(expect.anything(), 'enquiry.write', 5);
    enforceRateLimit.mockImplementation(async (_k: string, group: string) => {
      if (group === 'enquiry.write') throw new Error('limiter down');
      return OK_DECISION;
    });
    const before = db.inserts;
    const { res } = await call('request_viewing', viewing(TEST.raia_id));
    expect(res.status).toBe(503);
    expect(db.inserts).toBe(before);
  });

  it('T7 a retried offer with the same idempotency key is stored and sent once', async () => {
    const p = offer(TEST.raia_id, { idempotency_key: 'retry-key-0001' });
    const a = dataOf((await call('submit_offer', p)).body);
    const b = dataOf((await call('submit_offer', p)).body);
    expect(b.application_id).toBe(a.application_id);
    expect(db.inserts).toBe(1);
    expect(postsToIntake()).toHaveLength(1);
  });

  it('T8 status returns the agency stage, caches it, and carries no contact data', async () => {
    const { application_id } = dataOf((await call('submit_offer', offer(TEST.raia_id))).body);
    agency.stage = 'offer_agreed_in_principle';
    const { body } = await call('get_application_status', { application_id });
    expect(body.result.status.state).toBe('completed');
    const status = dataOf(body);
    expect(status).toMatchObject({ application_id, kind: 'offer', stage: 'offer_agreed_in_principle', forwarded: true });
    expect(JSON.stringify(body)).not.toMatch(/sam@example\.com|7700900123|2450/i);
    expect(db.applications.get(application_id)!.stage).toBe('offer_agreed_in_principle');
    const gets = fetchSpy.mock.calls.filter(([u, i]) => u === `${INTAKE}/${application_id}` && i?.method === 'GET');
    expect(gets).toHaveLength(1);
  });

  it('T9 status re-forwards an application the agency never acknowledged', async () => {
    agency.postOk = false;
    const r = dataOf((await call('submit_offer', offer(TEST.raia_id))).body);
    expect(r.forwarded).toBe(false);
    agency.postOk = true;
    const status = dataOf((await call('get_application_status', { application_id: r.application_id })).body);
    expect(status.forwarded).toBe(true);
    expect(postsToIntake()).toHaveLength(2);
  });

  it('rejects an unknown application id and a malformed one', async () => {
    const missing = await call('get_application_status', { application_id: '00000000-0000-4000-8000-000000000000' });
    expect(missing.body.result.status.state).toBe('failed');
    const bad = await call('get_application_status', { application_id: 'nope' });
    expect(bad.body.result.status.state).toBe('failed');
  });
});

// ── MoveHome's own viewing-request form (same pipeline, same pilot) ─────────
describe('POST /api/applications (web form)', () => {
  const form = (raia_id: string, extra: Record<string, unknown> = {}) =>
    new Request('http://localhost/api/applications', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.9' },
      body: JSON.stringify({ raia_id, applicant: { name: 'Sam', email: 'sam@example.com' }, preferred_dates: ['2026-12-12'], ...extra })
    });
  let WEB: (r: Request) => Promise<Response>;
  beforeEach(async () => {
    WEB = (await import('@/app/api/applications/route')).POST;
  });

  it('W1 is closed while the pilot switch is off', async () => {
    const res = await WEB(form(TEST.raia_id));
    expect(res.status).toBe(403);
    expect(db.inserts).toBe(0);
  });

  describe('pilot on', () => {
    beforeEach(() => {
      process.env.AGENT_ENQUIRY_WRITES = 'on';
      process.env.AGENT_ENQUIRY_TEST_AGENT_IDS = TEST.agent_id;
    });

    it('W2 records a viewing request and returns its progress link', async () => {
      const res = await WEB(form(TEST.raia_id, { party_size: 2 }));
      expect(res.status).toBe(200);
      const body = (await res.json()) as { application_id: string; status_url: string };
      expect(body.status_url).toBe(`/application/${body.application_id}`);
      const row = db.applications.get(body.application_id)!;
      expect(row.kind).toBe('viewing');
      expect((row.source as Row).channel).toBe('web');
      expect(postsToIntake()).toHaveLength(1);
    });

    it('W3 MUST FAIL: a production listing stays fenced', async () => {
      const res = await WEB(form(PROD.raia_id));
      expect(res.status).toBe(403);
      expect(db.inserts).toBe(0);
    });

    it('W4 a filled honeypot looks like success and stores nothing', async () => {
      const res = await WEB(form(TEST.raia_id, { company: 'Bot Ltd' }));
      expect(res.status).toBe(200);
      expect(db.inserts).toBe(0);
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('W5 fails closed when the limiter is down', async () => {
      enforceRateLimit.mockRejectedValue(new Error('limiter down'));
      const res = await WEB(form(TEST.raia_id));
      expect(res.status).toBe(503);
      expect(db.inserts).toBe(0);
    });

    it('W6 rejects unknown fields', async () => {
      const res = await WEB(form(TEST.raia_id, { rent_pcm: 1 }));
      expect(res.status).toBe(400);
    });
  });
});

describe('applicationsOpenFor and the stepper', () => {
  it('opens the form only for a pilot, long-let listing with an agency intake', async () => {
    const { applicationsOpenFor } = await import('@/lib/applications');
    const l = { agent_id: TEST.agent_id, enquiry_endpoint: 'https://app.estateaigents.com/api/raia/enquire', service_type: 'long_term' };
    expect(applicationsOpenFor(l)).toBe(false); // switch off
    process.env.AGENT_ENQUIRY_WRITES = 'on';
    process.env.AGENT_ENQUIRY_TEST_AGENT_IDS = TEST.agent_id;
    expect(applicationsOpenFor(l)).toBe(true);
    expect(applicationsOpenFor({ ...l, agent_id: PROD.agent_id })).toBe(false);
    expect(applicationsOpenFor({ ...l, enquiry_endpoint: 'https://agent.example.com/x' })).toBe(false);
    expect(applicationsOpenFor({ ...l, service_type: 'sale' })).toBe(false);
  });

  it('a viewing request shows three steps, an offer all six', async () => {
    const { stagesFor } = await import('@/components/ApplicationProgressStepper');
    expect(stagesFor('viewing')).toEqual(['received', 'under_review', 'closed']);
    expect(stagesFor('offer')).toHaveLength(6);
  });
});
