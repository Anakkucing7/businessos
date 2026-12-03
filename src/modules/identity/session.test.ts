import { describe, expect, it } from 'vitest';
import { assertOrganizationScope, type AuthenticatedPrincipal } from './session';

const principal: AuthenticatedPrincipal = { userId: 'user-a', organizationId: 'org-a', role: 'OWNER' };

describe('organization request scope', () => {
  it('accepts only the authenticated organization', () => {
    expect(() => assertOrganizationScope(principal, 'org-a')).not.toThrow();
    expect(() => assertOrganizationScope(principal, 'org-b')).toThrow('Organization scope mismatch.');
  });
});
