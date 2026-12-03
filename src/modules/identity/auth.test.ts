import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { assertPermission, hasPermission, resolveRequestPrincipal, type IdentityRepository } from './auth';

const userId = '20000000-0000-4000-8000-000000000001';
const organizationId = '30000000-0000-4000-8000-000000000001';
const token = '0123456789012345678901234567890123456789012';
const now = new Date('2026-12-03T03:00:00.000Z');

function repository(overrides: Partial<IdentityRepository> = {}): IdentityRepository {
  return {
    findSessionByTokenHash: vi.fn(async (tokenHash, at) => tokenHash === createHash('sha256').update(token).digest('hex') && at === now
      ? { userId, expiresAt: new Date('2026-12-04T03:00:00.000Z'), revokedAt: null }
      : null),
    findMembership: vi.fn(async (memberId, orgId) => memberId === userId && orgId === organizationId
      ? { organizationId, role: 'STAFF' as const, organization: { id: organizationId, name: 'Kedai', slug: 'kedai' }, user: { id: userId, email: 'staff@example.test', displayName: 'Staff' } }
      : null),
    ...overrides,
  };
}

describe('verified session and tenant context', () => {
  it('hashes the session cookie and binds the organization through membership', async () => {
    const repo = repository();
    const principal = await resolveRequestPrincipal(`businessos_session=${token}`, organizationId, repo, now);
    expect(principal).toMatchObject({ userId, organizationId, role: 'STAFF' });
    expect(repo.findSessionByTokenHash).toHaveBeenCalledWith(createHash('sha256').update(token).digest('hex'), now);
    expect(repo.findMembership).toHaveBeenCalledWith(userId, organizationId);
  });

  it('fails closed when there is no verified session', async () => {
    const repo = repository();
    await expect(resolveRequestPrincipal(undefined, organizationId, repo, now)).rejects.toMatchObject({ status: 401, code: 'unauthenticated' });
    expect(repo.findSessionByTokenHash).not.toHaveBeenCalled();
  });

  it('rejects expired or revoked sessions', async () => {
    const expired = repository({ findSessionByTokenHash: vi.fn(async () => ({ userId, expiresAt: now, revokedAt: null })) });
    await expect(resolveRequestPrincipal(`businessos_session=${token}`, organizationId, expired, now)).rejects.toMatchObject({ status: 401 });
    const revoked = repository({ findSessionByTokenHash: vi.fn(async () => ({ userId, expiresAt: new Date('2026-12-04T03:00:00.000Z'), revokedAt: now })) });
    await expect(resolveRequestPrincipal(`businessos_session=${token}`, organizationId, revoked, now)).rejects.toMatchObject({ status: 401 });
  });

  it('rejects invalid and non-member organization scopes', async () => {
    const repo = repository();
    await expect(resolveRequestPrincipal(`businessos_session=${token}`, 'not-a-uuid', repo, now)).rejects.toMatchObject({ status: 400, code: 'invalid_organization' });
    await expect(resolveRequestPrincipal(`businessos_session=${token}`, '30000000-0000-4000-8000-000000000002', repo, now)).rejects.toMatchObject({ status: 403, code: 'forbidden' });
  });

  it('enforces permissions from the server-resolved role', () => {
    expect(hasPermission('STAFF', 'sales:write')).toBe(true);
    expect(hasPermission('STAFF', 'catalog:read')).toBe(true);
    expect(hasPermission('STAFF', 'catalog:write')).toBe(false);
    expect(hasPermission('VIEWER', 'inventory:read')).toBe(true);
    expect(hasPermission('MANAGER', 'inventory:write')).toBe(true);
    expect(hasPermission('MANAGER', 'workspace:manage')).toBe(false);
    expect(hasPermission('STAFF', 'workspace:manage')).toBe(false);
    expect(() => assertPermission('VIEWER', 'sales:write')).toThrow('Role Anda tidak memiliki izin');
  });
});
