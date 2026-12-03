export type OrganizationRole = 'OWNER' | 'ADMIN' | 'MANAGER' | 'STAFF' | 'VIEWER';

export interface AuthenticatedPrincipal {
  userId: string;
  organizationId: string;
  role: OrganizationRole;
}

/** Reject organization identifiers that were not bound to the authenticated membership. */
export function assertOrganizationScope(principal: AuthenticatedPrincipal, requestedOrganizationId: string): void {
  if (principal.organizationId !== requestedOrganizationId) {
    throw new Error('Organization scope mismatch.');
  }
}
