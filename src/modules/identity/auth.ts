import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { OrganizationRole } from './session';

export const SESSION_COOKIE_NAME = 'businessos_session';
const organizationIdSchema = z.string().uuid();
const sessionTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

export type SessionRecord = { userId: string; expiresAt: Date; revokedAt: Date | null };
export type MembershipRecord = {
  organizationId: string;
  role: OrganizationRole;
  organization: { id: string; name: string; slug: string };
  user: { id: string; email: string; displayName: string };
};

export interface IdentityRepository {
  findSessionByTokenHash(tokenHash: string, now: Date): Promise<SessionRecord | null>;
  findMembership(userId: string, organizationId: string): Promise<MembershipRecord | null>;
}

export type RequestPrincipal = {
  userId: string;
  organizationId: string;
  role: OrganizationRole;
  organization: MembershipRecord['organization'];
  user: MembershipRecord['user'];
};

export class IdentityRequestError extends Error {
  constructor(readonly status: 400 | 401 | 403, readonly code: 'invalid_organization' | 'unauthenticated' | 'forbidden', message: string) {
    super(message);
    this.name = 'IdentityRequestError';
  }
}

/** Resolve the opaque HttpOnly session and then bind the selected tenant through a fresh membership lookup. */
export async function resolveRequestPrincipal(
  cookieHeader: string | undefined,
  requestedOrganizationId: string | undefined,
  repository: IdentityRepository,
  now = new Date(),
): Promise<RequestPrincipal> {
  const token = readSessionCookie(cookieHeader);
  if (!token) throw new IdentityRequestError(401, 'unauthenticated', 'Sesi pengguna tidak ditemukan.');

  const parsedToken = sessionTokenSchema.safeParse(token);
  if (!parsedToken.success) throw new IdentityRequestError(401, 'unauthenticated', 'Sesi pengguna tidak valid.');
  const tokenHash = createHash('sha256').update(parsedToken.data, 'utf8').digest('hex');
  const session = await repository.findSessionByTokenHash(tokenHash, now);
  if (!session || session.revokedAt || session.expiresAt <= now) {
    throw new IdentityRequestError(401, 'unauthenticated', 'Sesi pengguna telah berakhir.');
  }

  const parsedOrganizationId = organizationIdSchema.safeParse(requestedOrganizationId);
  if (!parsedOrganizationId.success) {
    throw new IdentityRequestError(400, 'invalid_organization', 'Pilih organisasi dengan ID yang valid.');
  }

  const membership = await repository.findMembership(session.userId, parsedOrganizationId.data);
  if (!membership || membership.user.id !== session.userId || membership.organizationId !== parsedOrganizationId.data) {
    throw new IdentityRequestError(403, 'forbidden', 'Akses ke organisasi ini tidak tersedia.');
  }

  return {
    userId: membership.user.id,
    organizationId: membership.organizationId,
    role: membership.role,
    organization: membership.organization,
    user: membership.user,
  };
}

function readSessionCookie(cookieHeader: string | undefined): string | null {
  if (!cookieHeader) return null;
  const matches = cookieHeader.split(';').map((cookie) => cookie.trim()).filter((cookie) => cookie.startsWith(`${SESSION_COOKIE_NAME}=`));
  if (matches.length !== 1) return null;
  return matches[0]?.slice(SESSION_COOKIE_NAME.length + 1) || null;
}

export type Permission = 'workspace:read' | 'workspace:manage' | 'sales:write' | 'catalog:read' | 'catalog:write' | 'inventory:read' | 'inventory:write' | 'accounting:read';

const rolePermissions: Record<OrganizationRole, ReadonlySet<Permission>> = {
  OWNER: new Set(['workspace:read', 'workspace:manage', 'sales:write', 'catalog:read', 'catalog:write', 'inventory:read', 'inventory:write', 'accounting:read']),
  ADMIN: new Set(['workspace:read', 'workspace:manage', 'sales:write', 'catalog:read', 'catalog:write', 'inventory:read', 'inventory:write', 'accounting:read']),
  MANAGER: new Set(['workspace:read', 'sales:write', 'catalog:read', 'catalog:write', 'inventory:read', 'inventory:write', 'accounting:read']),
  STAFF: new Set(['workspace:read', 'sales:write', 'catalog:read', 'inventory:read']),
  VIEWER: new Set(['workspace:read', 'catalog:read', 'inventory:read', 'accounting:read']),
};

export function hasPermission(role: OrganizationRole, permission: Permission): boolean {
  return rolePermissions[role].has(permission);
}

export function assertPermission(role: OrganizationRole, permission: Permission): void {
  if (!hasPermission(role, permission)) throw new IdentityRequestError(403, 'forbidden', 'Role Anda tidak memiliki izin untuk tindakan ini.');
}
