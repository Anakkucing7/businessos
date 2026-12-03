export type OrganizationRole = 'OWNER' | 'ADMIN' | 'MANAGER' | 'STAFF' | 'VIEWER';

export interface AuthenticatedPrincipal {
  userId: string;
  organizationId: string;
  role: OrganizationRole;
}

/** Bind every tenant-owned query to organization membership resolved by the server. */
export function assertOrganizationScope(principal: AuthenticatedPrincipal, requestedOrganizationId: string): void {
  if (principal.organizationId !== requestedOrganizationId) throw new Error('Organization scope mismatch.');
}
