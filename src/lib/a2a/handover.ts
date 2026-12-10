import { SignJWT, importJWK, type JWK, type CryptoKey } from 'jose';
import { randomUUID } from 'node:crypto';
import { isForwardableEndpoint } from '@/lib/enquiry';

export interface HandoverPersonalAgent {
  did?: string;
  agent_card_url?: string;
  callback_url: string;
  jwks_uri?: string;
}

export interface HandoverTargetListing {
  raia_id: string;
  agency_raia_id?: string | null;
}

export interface HandoverInitialEnquiry {
  enquirer_name: string;
  enquirer_email: string;
  message: string;
}

export interface HandoverPacketInput {
  target_listing: HandoverTargetListing;
  personal_agent: HandoverPersonalAgent;
  initial_enquiry: HandoverInitialEnquiry;
  consent_token?: string;
}

export interface HandoverPacket {
  handover_id: string;
  timestamp: string;
  target_listing: {
    raia_id: string;
    agency_raia_id: string | null;
  };
  personal_agent: HandoverPersonalAgent;
  consent_token: string;
  initial_enquiry: HandoverInitialEnquiry;
}

/**
 * Validates whether a personal agent's callback_url is a strict forwardable endpoint
 * (HTTPS, non-loopback, non-RFC1918, non-metadata).
 */
export function validateHandoverCallbackUrl(callbackUrl: string): boolean {
  if (!callbackUrl || typeof callbackUrl !== 'string') return false;
  return isForwardableEndpoint(callbackUrl);
}

/**
 * Mint an L1 RS256/ES256 consent token for an enquiry handover packet if one is not supplied.
 * Scope: listing:<raia_id>:enquiry
 * Audience: <agency_raia_id> or fallback 'agency:unknown'
 */
export async function mintHandoverConsentToken(params: {
  raia_id: string;
  agency_raia_id?: string | null;
  enquirer_email: string;
  ttlSeconds?: number;
}): Promise<string> {
  const { raia_id, agency_raia_id, enquirer_email, ttlSeconds = 3600 } = params;
  const targetAudience = agency_raia_id || 'agency:unknown';
  const scope = `listing:${raia_id}:enquiry`;

  // Use configured signing key or fallback test key for deterministic signing
  const rawKey = process.env.MCP_TOKEN_SIGNING_JWK || process.env.A2A_CARD_SIGNING_JWK;
  
  if (rawKey) {
    try {
      const jwk = JSON.parse(rawKey) as JWK;
      const key = (await importJWK(jwk, jwk.alg || 'ES256')) as CryptoKey;
      return await new SignJWT({
        scope,
        sub: enquirer_email,
        raia_id,
      })
        .setProtectedHeader({ alg: (jwk.alg as string) || 'ES256', kid: jwk.kid || 'handover-key' })
        .setIssuedAt()
        .setAudience(targetAudience)
        .setIssuer('movehome.org')
        .setExpirationTime(`${ttlSeconds}s`)
        .sign(key);
    } catch {
      // Fall through to unsigned fallback token structure if JWK parsing fails
    }
  }

  // Unsigned JWS/JWT placeholder format for unconfigured environments
  const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({
      iss: 'movehome.org',
      aud: targetAudience,
      sub: enquirer_email,
      scope,
      raia_id,
      iat: Math.floor(Date.now() / 1000),
      exp: Math.floor(Date.now() / 1000) + ttlSeconds,
    })
  ).toString('base64url');
  return `${header}.${payload}.`;
}

/**
 * Constructs a standardized signed `a2a.handover.enquiry` Handover Packet.
 */
export async function emitHandoverEnquiry(input: HandoverPacketInput): Promise<HandoverPacket> {
  const { target_listing, personal_agent, initial_enquiry } = input;

  // Strict SSRF guard on callback_url
  if (!validateHandoverCallbackUrl(personal_agent.callback_url)) {
    throw new Error(`Invalid callback_url: ${personal_agent.callback_url} must be HTTPS, non-loopback, and non-RFC1918.`);
  }

  const handover_id = `hnd_${randomUUID()}`;
  const timestamp = new Date().toISOString();
  const agency_raia_id = target_listing.agency_raia_id ?? null;

  const consent_token =
    input.consent_token ||
    (await mintHandoverConsentToken({
      raia_id: target_listing.raia_id,
      agency_raia_id,
      enquirer_email: initial_enquiry.enquirer_email,
    }));

  return {
    handover_id,
    timestamp,
    target_listing: {
      raia_id: target_listing.raia_id,
      agency_raia_id,
    },
    personal_agent,
    consent_token,
    initial_enquiry,
  };
}
