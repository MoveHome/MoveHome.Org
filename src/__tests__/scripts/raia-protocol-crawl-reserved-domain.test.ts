import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const { isReservedTestHost } = require('../../../scripts/raia-protocol-crawl.cjs') as {
  isReservedTestHost: (url: string) => boolean;
};

describe('isReservedTestHost', () => {
  it('detects RFC-2606 reserved domains and localhost', () => {
    expect(isReservedTestHost('https://0105561135324.example/.well-known/raia-agent.json')).toBe(true);
    expect(isReservedTestHost('https://agent.test/api')).toBe(true);
    expect(isReservedTestHost('https://sub.invalid/well-known')).toBe(true);
    expect(isReservedTestHost('http://localhost:3000/agent.json')).toBe(true);
    expect(isReservedTestHost('http://agent.localhost/well-known')).toBe(true);
  });

  it('allows valid partner domains', () => {
    expect(isReservedTestHost('https://app.estateaigents.com/.well-known/agent.json')).toBe(false);
    expect(isReservedTestHost('https://example.partner-agency.co.uk/raia')).toBe(false);
    expect(isReservedTestHost('https://movehome.org/api/a2a')).toBe(false);
  });

  it('handles invalid URLs gracefully without throwing', () => {
    expect(isReservedTestHost('not-a-valid-url')).toBe(false);
    expect(isReservedTestHost('')).toBe(false);
  });
});

describe('selectCandidates / crawlStatus (synthetic agents never fail a run)', () => {
  const { selectCandidates, crawlStatus } = require('../../../scripts/raia-protocol-crawl.cjs') as {
    selectCandidates: (a: Array<Record<string, unknown>>, o?: { all?: boolean }) => { candidates: Array<Record<string, unknown>>; synthetic: Array<Record<string, unknown>> };
    crawlStatus: (n: number, ok: number) => string;
  };
  const synthetic = { agent_id: 'org-th-0105561135324', agent_card_url: 'https://0105561135324.example/.well-known/raia-agent.json', last_crawled_at: null };
  const fresh = { agent_id: 'org-gb-rlf', agent_card_url: 'https://app.estateaigents.com/.well-known/agent.json', last_crawled_at: new Date().toISOString() };

  it('leaves a stale synthetic agent out of the candidates', () => {
    const { candidates, synthetic: skipped } = selectCandidates([synthetic, fresh]);
    expect(candidates).toEqual([]);
    expect(skipped.map((a) => a.agent_id)).toEqual(['org-th-0105561135324']);
    // The run that used to exit 2 ("failure") is now a clean no-op.
    expect(crawlStatus(candidates.length, 0)).toBe('success');
  });

  it('still forces every real agent, but never a synthetic one', () => {
    expect(selectCandidates([synthetic, fresh], { all: true }).candidates.map((a) => a.agent_id)).toEqual(['org-gb-rlf']);
  });

  it('keeps failure and partial for real agents', () => {
    expect(crawlStatus(1, 0)).toBe('failure');
    expect(crawlStatus(2, 1)).toBe('partial');
    expect(crawlStatus(2, 2)).toBe('success');
  });
});
