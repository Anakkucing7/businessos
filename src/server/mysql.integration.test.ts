import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { resolveRequestPrincipal } from '../modules/identity/auth';
import { createBusinessApiServer } from './http';
import { createPrismaIdentityRepository } from './identity-repository';
import { createPrismaClient } from './prisma';
import type { PrismaClient } from '../generated/prisma/client';
import type { Server } from 'node:http';

const enabled = process.env.BUSINESSOS_MYSQL_TEST === '1' && Boolean(process.env.MYSQL_TEST_DATABASE_URL);
const mysqlSuite = describe.skipIf(!enabled);
const organizationIds: string[] = [];
const userIds: string[] = [];
let prisma: PrismaClient;
let organizationA: { id: string; slug: string };
let organizationB: { id: string; slug: string };
let user: { id: string; email: string };
let sessionToken: string;
let apiServer: Server | undefined;
let apiOrigin: string;

mysqlSuite('MySQL/MariaDB production integration', () => {
  beforeAll(async () => {
    prisma = createPrismaClient(process.env.MYSQL_TEST_DATABASE_URL);
    const rows = await prisma.$queryRaw<Array<{ databaseName: string; engine: string }>>`
      SELECT DATABASE() AS databaseName, @@default_storage_engine AS engine
    `;
    if (rows[0]?.databaseName !== process.env.BUSINESSOS_EXPECTED_MYSQL_TEST_DB || rows[0]?.engine.toLowerCase() !== 'innodb') {
      throw new Error('MySQL integration test must connect to its dedicated database with InnoDB as the default engine.');
    }
    apiServer = createBusinessApiServer({
      identity: createPrismaIdentityRepository(prisma),
      async checkDatabase() { await prisma.$queryRaw`SELECT 1`; },
    });
    apiServer.listen(0, '127.0.0.1');
    await once(apiServer, 'listening');
    const address = apiServer.address();
    if (!address || typeof address === 'string') throw new Error('Production API test server did not bind an HTTP port.');
    apiOrigin = `http://127.0.0.1:${address.port}`;
  });

  beforeEach(async () => {
    const suffix = randomUUID();
    organizationA = { id: randomUUID(), slug: `it-a-${suffix}` };
    organizationB = { id: randomUUID(), slug: `it-b-${suffix}` };
    organizationIds.push(organizationA.id, organizationB.id);
    await prisma.organization.create({ data: { ...organizationA, name: 'Integration Organization A' } });
    await prisma.organization.create({ data: { ...organizationB, name: 'Integration Organization B' } });

    user = { id: randomUUID(), email: `it-${suffix}@example.test` };
    userIds.push(user.id);
    await prisma.user.create({ data: { ...user, identitySubject: `it:${suffix}`, displayName: 'Integration Staff' } });
    await prisma.organizationMembership.create({ data: { organizationId: organizationA.id, userId: user.id, role: 'STAFF' } });

    sessionToken = randomBytes(32).toString('base64url');
    await prisma.identitySession.create({ data: {
      tokenHash: createHash('sha256').update(sessionToken).digest('hex'),
      userId: user.id,
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    } });
  });

  afterEach(async () => {
    await prisma.organization.deleteMany({ where: { id: { in: organizationIds.splice(0) } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds.splice(0) } } });
  });

  afterAll(async () => {
    if (apiServer?.listening) await new Promise<void>((resolve, reject) => apiServer?.close((error) => error ? reject(error) : resolve()));
    if (prisma) await prisma.$disconnect();
  });

  it('connects through Prisma and persists organizations and memberships', async () => {
    const rows = await prisma.$queryRaw<Array<{ connected: number }>>`SELECT 1 AS connected`;
    expect(Number(rows[0]?.connected)).toBe(1);
    const membership = await prisma.organizationMembership.findUnique({
      where: { organizationId_userId: { organizationId: organizationA.id, userId: user.id } },
      include: { organization: true, user: true },
    });
    expect(membership).toMatchObject({ role: 'STAFF', organization: { id: organizationA.id }, user: { id: user.id } });
  });

  it('reports ready through the production HTTP endpoint after a real MySQL query', async () => {
    const response = await fetch(`${apiOrigin}/api/v1/ready`);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ status: 'ready' });
  });

  it('resolves the real membership and denies a different tenant without membership', async () => {
    const identity = createPrismaIdentityRepository(prisma);
    const principal = await resolveRequestPrincipal(`businessos_session=${sessionToken}`, organizationA.id, identity);
    expect(principal).toMatchObject({ userId: user.id, organizationId: organizationA.id });
    await expect(resolveRequestPrincipal(`businessos_session=${sessionToken}`, organizationB.id, identity)).rejects.toMatchObject({ status: 403, code: 'forbidden' });
    const context = await fetch(`${apiOrigin}/api/v1/context`, { headers: { cookie: `businessos_session=${sessionToken}`, 'x-businessos-organization-id': organizationA.id } });
    expect(context.status).toBe(200);
    expect(await context.json()).toMatchObject({ membership: { organizationId: organizationA.id, role: 'STAFF' } });
    const forbidden = await fetch(`${apiOrigin}/api/v1/context`, { headers: { cookie: `businessos_session=${sessionToken}`, 'x-businessos-organization-id': organizationB.id } });
    expect(forbidden.status).toBe(403);
  });

  it('denies another organization when membership lookup does not find a row', async () => {
    await prisma.organizationMembership.delete({ where: { organizationId_userId: { organizationId: organizationA.id, userId: user.id } } });
    await expect(resolveRequestPrincipal(
      `businessos_session=${sessionToken}`,
      organizationA.id,
      createPrismaIdentityRepository(prisma),
    )).rejects.toMatchObject({ status: 403, code: 'forbidden' });
  });

  it('rolls back every write when an interactive transaction fails', async () => {
    const rolledBackId = randomUUID();
    const rolledBackSlug = `it-rollback-${randomUUID()}`;
    await expect(prisma.$transaction(async (transaction) => {
      await transaction.organization.create({ data: { id: rolledBackId, slug: rolledBackSlug, name: 'Must Roll Back' } });
      throw new Error('forced rollback test');
    })).rejects.toThrow('forced rollback test');
    expect(await prisma.organization.count({ where: { id: rolledBackId } })).toBe(0);
  });

  it('enforces unique keys across concurrent transactions without duplicate rows', async () => {
    const slug = `it-concurrent-${randomUUID()}`;
    const attempts = await Promise.allSettled([
      prisma.$transaction((transaction) => transaction.organization.create({ data: { slug, name: 'Concurrent A' } })),
      prisma.$transaction((transaction) => transaction.organization.create({ data: { slug, name: 'Concurrent B' } })),
    ]);
    const inserted = attempts.filter((attempt) => attempt.status === 'fulfilled');
    expect(inserted).toHaveLength(1);
    expect(await prisma.organization.count({ where: { slug } })).toBe(1);
    await prisma.organization.deleteMany({ where: { slug } });
  });

  it('enforces idempotency uniqueness per tenant and operation', async () => {
    const key = randomUUID();
    const common = { operation: 'pos.checkout', key, requestHash: createHash('sha256').update(key).digest('hex'), expiresAt: new Date(Date.now() + 86_400_000) };
    await prisma.idempotencyRecord.create({ data: { ...common, organizationId: organizationA.id, response: { receipt: 'private' } } });
    await prisma.idempotencyRecord.create({ data: { ...common, organizationId: organizationB.id } });
    await expect(prisma.idempotencyRecord.create({ data: { ...common, organizationId: organizationA.id } })).rejects.toMatchObject({ code: 'P2002' });
    expect(await prisma.idempotencyRecord.count({ where: { key } })).toBe(2);
  });

  it('enforces foreign-key integrity for organization memberships', async () => {
    await expect(prisma.organizationMembership.create({
      data: { organizationId: randomUUID(), userId: user.id, role: 'STAFF' },
    })).rejects.toMatchObject({ code: 'P2003' });
  });
});
