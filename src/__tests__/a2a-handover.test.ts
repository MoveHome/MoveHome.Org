import { describe, it, expect, vi } from 'vitest';
import {
  emitHandoverEnquiry,
  validateHandoverCallbackUrl,
  mintHandoverConsentToken,
} from '@/lib/a2a/handover';

describe('A2A Handover Emitter Spec (a2a.handover.enquiry)', () => {
  describe('SSRF Guard on callback_url', () => {
    it('accepts valid HTTPS public endpoints', () => {
      expect(validateHandoverCallbackUrl('https://myagent.example.com/a2a/callback')).toBe(true);
      expect(validateHandoverCallbackUrl('https://api.estateaigents.com/a2a/enquire')).toBe(true);
    });

    it('rejects HTTP, loopback, RFC1918, link-local, and internal endpoints', () => {
      expect(validateHandoverCallbackUrl('http://myagent.example.com/callback')).toBe(false);
      expect(validateHandoverCallbackUrl('https://localhost/callback')).toBe(false);
      expect(validateHandoverCallbackUrl('https://127.0.0.1/callback')).toBe(false);
      expect(validateHandoverCallbackUrl('https://10.0.0.1/callback')).toBe(false);
      expect(validateHandoverCallbackUrl('https://192.168.1.5/callback')).toBe(false);
      expect(validateHandoverCallbackUrl('https://169.254.169.254/latest/meta-data')).toBe(false);
      expect(validateHandoverCallbackUrl('https://app.internal/callback')).toBe(false);
    });
  });

  describe('Handover Packet Construction & Consent Token', () => {
    it('mints a valid consent token structure with proper scope and audience', async () => {
      const token = await mintHandoverConsentToken({
        raia_id: 'prop-gb-lon-001',
        agency_raia_id: 'org-gb-12345',
        enquirer_email: 'buyer@example.com',
      });

      expect(typeof token).toBe('string');
      const parts = token.split('.');
      expect(parts.length).toBe(3);

      const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf-8'));
      expect(payload.scope).toBe('listing:prop-gb-lon-001:enquiry');
      expect(payload.aud).toBe('org-gb-12345');
      expect(payload.sub).toBe('buyer@example.com');
      expect(payload.iss).toBe('movehome.org');
    });

    it('emits a complete signed handover packet containing all required fields', async () => {
      const packet = await emitHandoverEnquiry({
        target_listing: {
          raia_id: 'prop-gb-lon-002',
          agency_raia_id: 'org-gb-67890',
        },
        personal_agent: {
          did: 'did:key:z6MkpTHR8VNsBxYAAWGV',
          agent_card_url: 'https://myagent.example.com/.well-known/agent.json',
          callback_url: 'https://myagent.example.com/a2a/callback',
          jwks_uri: 'https://myagent.example.com/.well-known/jwks.json',
        },
        initial_enquiry: {
          enquirer_name: 'Jane Doe',
          enquirer_email: 'jane@example.com',
          message: 'Interested in booking a viewing.',
        },
      });

      expect(packet.handover_id).toMatch(/^hnd_[a-f0-9-]{36}$/);
      expect(packet.timestamp).toBeDefined();
      expect(packet.target_listing).toEqual({
        raia_id: 'prop-gb-lon-002',
        agency_raia_id: 'org-gb-67890',
      });
      expect(packet.personal_agent.callback_url).toBe('https://myagent.example.com/a2a/callback');
      expect(packet.initial_enquiry.enquirer_email).toBe('jane@example.com');
      expect(packet.consent_token).toBeDefined();

      const parts = packet.consent_token.split('.');
      const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf-8'));
      expect(payload.scope).toBe('listing:prop-gb-lon-002:enquiry');
      expect(payload.aud).toBe('org-gb-67890');
    });

    it('fails closed when an unsafe callback_url is provided to emitHandoverEnquiry', async () => {
      await expect(
        emitHandoverEnquiry({
          target_listing: { raia_id: 'prop-gb-lon-003' },
          personal_agent: { callback_url: 'https://127.0.0.1/hack' },
          initial_enquiry: {
            enquirer_name: 'Attacker',
            enquirer_email: 'bad@example.com',
            message: 'ssrf attempt',
          },
        })
      ).rejects.toThrow(/Invalid callback_url/);
    });
  });
});
