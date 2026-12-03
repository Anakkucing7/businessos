import { once } from 'node:events';
import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createBusinessApiServer } from './http';
import type { IdentityRepository } from '../modules/identity/auth';

const userId = '20000000-0000-4000-8000-000000000001';
const organizationId = '30000000-0000-4000-8000-000000000001';
const token = '0123456789012345678901234567890123456789012';
const tokenHash = createHash('sha256').update(token).digest('hex');
const servers: ReturnType<typeof createBusinessApiServer>[] = [];

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()))));
});

async function startApi(overrides: { identity?: IdentityRepository; checkDatabase?: () => Promise<void>; logError?: (event: { requestId: string; errorName: string }) => void } = {}) {
  const identity: IdentityRepository = overrides.identity ?? {
    findSessionByTokenHash: vi.fn(async (hash, now) => hash === tokenHash ? { userId, expiresAt: new Date(now.getTime() + 60_000), revokedAt: null } : null),
    findMembership: vi.fn(async (memberId, orgId) => memberId === userId && orgId === organizationId
      ? { organizationId, role: 'STAFF' as const, organization: { id: organizationId, name: 'Kedai', slug: 'kedai' }, user: { id: userId, email: 'staff@example.test', displayName: 'Staff' } }
      : null),
  };
  const server = createBusinessApiServer({ identity, checkDatabase: overrides.checkDatabase ?? vi.fn(async () => undefined), logError: overrides.logError });
  servers.push(server);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('API test server did not bind an HTTP port.');
  return { baseUrl: `http://127.0.0.1:${address.port}`, identity };
}

describe('independent production API', () => {
  it('serves liveness without a database and exposes safe response headers', async () => {
    const { baseUrl } = await startApi({ checkDatabase: async () => { throw new Error('password=secret'); } });
    const response = await fetch(`${baseUrl}/api/v1/health`);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(await response.json()).toMatchObject({ status: 'ok' });
  });

  it('reports database readiness as unavailable without leaking the database error', async () => {
    const logError = vi.fn();
    const { baseUrl } = await startApi({ checkDatabase: async () => { throw new Error('mysql://private:secret@db'); }, logError });
    const response = await fetch(`${baseUrl}/api/v1/ready`);
    expect(response.status).toBe(503);
    const payload = await response.json();
    expect(payload).toMatchObject({ error: { code: 'database_unavailable', message: 'Database belum siap.' } });
    expect(JSON.stringify(payload)).not.toContain('secret');
    expect(logError).toHaveBeenCalledWith(expect.objectContaining({ errorName: 'Error' }));
  });

  it('rejects invalid organization input before querying membership', async () => {
    const { baseUrl, identity } = await startApi();
    const response = await fetch(`${baseUrl}/api/v1/context`, { headers: { cookie: `businessos_session=${token}`, 'x-businessos-organization-id': 'invalid' } });
    expect(response.status).toBe(400);
    expect(identity.findMembership).not.toHaveBeenCalled();
  });

  it('returns only the organization membership bound to the valid session', async () => {
    const { baseUrl } = await startApi();
    const response = await fetch(`${baseUrl}/api/v1/context`, { headers: { cookie: `businessos_session=${token}`, 'x-businessos-organization-id': organizationId } });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ user: { id: userId }, organization: { id: organizationId }, membership: { organizationId, role: 'STAFF' } });
  });

  it('rejects cookie-authenticated catalog mutations without a matching Origin', async () => {
    const { baseUrl } = await startApi();
    const response = await fetch(`${baseUrl}/api/v1/catalog/categories`, {
      method: 'POST', headers: { cookie: `businessos_session=${token}`, 'x-businessos-organization-id': organizationId, 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Retail' }),
    });
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ error: { code: 'forbidden', message: 'Origin permintaan tidak dapat diverifikasi.' } });
  });

  it('fails closed for missing sessions, other tenants, unsupported methods, and unknown routes', async () => {
    const { baseUrl } = await startApi();
    const noSession = await fetch(`${baseUrl}/api/v1/context`, { headers: { 'x-businessos-organization-id': organizationId } });
    expect(noSession.status).toBe(401);
    const otherTenant = await fetch(`${baseUrl}/api/v1/context`, { headers: { cookie: `businessos_session=${token}`, 'x-businessos-organization-id': '30000000-0000-4000-8000-000000000002' } });
    expect(otherTenant.status).toBe(403);
    expect((await fetch(`${baseUrl}/api/v1/health`, { method: 'POST' })).status).toBe(405);
    expect((await fetch(`${baseUrl}/api/v1/missing`)).status).toBe(404);
  });
});
