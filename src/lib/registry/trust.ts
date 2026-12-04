// Which published registry agents a consumer can trust as the real operator of
// their domain. Published (vw_a2a_registry_public) only means listed; it says
// nothing about whether the card is signed or the endpoint answers.
//
// The rule matches the EstateAigents portal's push-callback check
// (raia portal src/lib/raia-protocol/push-registry.ts): a proven domain, or a
// verified card signature on an endpoint that currently passes health checks.

import type { PublicRegistryAgent } from './types';

export const REGISTRY_TRUST_RULE = 'domain_verified OR (signature_verified AND is_healthy)';

export function isTrustedRegistryAgent(
  agent: Pick<PublicRegistryAgent, 'domain_verified' | 'signature_verified' | 'is_healthy'>
): boolean {
  return agent.domain_verified === true || (agent.signature_verified === true && agent.is_healthy === true);
}
