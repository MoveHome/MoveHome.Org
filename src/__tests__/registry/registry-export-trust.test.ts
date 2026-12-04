// /registry.json (GET /api/registry/v1/all) must not present an unsigned,
// unhealthy or unproven agent in `agents`. Fixtures mirror the live registry on
// 2026-12-03: one fully verified, two signed + healthy, one failing everything.
import { describe, it, expect, vi, afterEach } from 'vitest';
import type { PublicRegistryAgent } from '@/lib/registry/types';

const listAllAgents = vi.fn();
vi.mock('@/lib/registry/store', () => ({ listAllAgents: (...a: unknown[]) => listAllAgents(...a) }));

const { GET } = await import('@/app/api/registry/v1/all/route');
const { isTrustedRegistryAgent } = await import('@/lib/registry/trust');

const agent = (slug: string, sig: boolean, dom: boolean, healthy: boolean | null) =>
  ({ slug, signature_verified: sig, domain_verified: dom, is_healthy: healthy }) as unknown as PublicRegistryAgent;

const LIVE = [
  agent('unsigned-unhealthy', false, false, false),
  agent('signed-healthy-a', true, false, true),
  agent('fully-verified', true, true, true),
  agent('signed-healthy-b', true, false, true),
];

afterEach(() => listAllAgents.mockReset());

describe('isTrustedRegistryAgent', () => {
  it.each([
    ['domain proven, even if unsigned and down', agent('x', false, true, false), true],
    ['signed and healthy', agent('x', true, false, true), true],
    ['signed but unhealthy', agent('x', true, false, false), false],
    ['signed, health never checked', agent('x', true, false, null), false],
    ['healthy but unsigned', agent('x', false, false, true), false],
  ])('%s', (_label, a, expected) => {
    expect(isTrustedRegistryAgent(a)).toBe(expected);
  });
});

describe('GET /registry.json', () => {
  it('lists only trusted agents in `agents` and keeps the rest in `unverified_agents`', async () => {
    listAllAgents.mockResolvedValue(LIVE);
    const body = await (await GET()).json();

    expect(body.agents.map((a: PublicRegistryAgent) => a.slug)).toEqual(['signed-healthy-a', 'fully-verified', 'signed-healthy-b']);
    expect(body.unverified_agents.map((a: PublicRegistryAgent) => a.slug)).toEqual(['unsigned-unhealthy']);
    expect(body.count).toBe(3);
    expect(body.total).toBe(4);
    expect(body.trust_rule).toBe('domain_verified OR (signature_verified AND is_healthy)');
  });

  it('returns empty lists, not an error, when nothing is published', async () => {
    listAllAgents.mockResolvedValue([]);
    const body = await (await GET()).json();
    expect(body).toMatchObject({ count: 0, total: 0, agents: [], unverified_agents: [] });
  });
});
