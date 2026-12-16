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
