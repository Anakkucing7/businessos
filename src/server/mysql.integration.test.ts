import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { resolveRequestPrincipal } from '../modules/identity/auth';
import { createBusinessApiServer } from './http';
import { createDomainApi } from './domain-api';
import { createPrismaIdentityRepository } from './identity-repository';
import { createPrismaClient } from './prisma';
import type { PrismaClient } from '../generated/prisma/client';
import type { Server } from 'node:http';

const enabled = process.env.BUSINESSOS_MYSQL_TEST === '1' && Boolean(process.env.MYSQL_TEST_DATABASE_URL);
const mysqlSuite = describe.skipIf(!enabled);
let prisma: PrismaClient;
let organizationA: { id: string; slug: string };
let organizationB: { id: string; slug: string };
let user: { id: string; email: string };
let sessionToken: string;
let domainSessionToken: string;
let domainUser: { id: string; email: string };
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
      domain: createDomainApi(prisma),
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
    await prisma.organization.create({ data: { ...organizationA, name: 'Integration Organization A' } });
    await prisma.organization.create({ data: { ...organizationB, name: 'Integration Organization B' } });

    user = { id: randomUUID(), email: `it-${suffix}@example.test` };
    await prisma.user.create({ data: { ...user, identitySubject: `it:${suffix}`, displayName: 'Integration Staff' } });
    await prisma.organizationMembership.create({ data: { organizationId: organizationA.id, userId: user.id, role: 'STAFF' } });

    domainUser = { id: randomUUID(), email: `owner-${suffix}@example.test` };
    await prisma.user.create({ data: { ...domainUser, identitySubject: `owner:${suffix}`, displayName: 'Integration Owner' } });
    await prisma.organizationMembership.createMany({ data: [
      { organizationId: organizationA.id, userId: domainUser.id, role: 'OWNER' },
      { organizationId: organizationB.id, userId: domainUser.id, role: 'OWNER' },
    ] });

    sessionToken = randomBytes(32).toString('base64url');
    await prisma.identitySession.create({ data: {
      tokenHash: createHash('sha256').update(sessionToken).digest('hex'),
      userId: user.id,
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    } });
    domainSessionToken = randomBytes(32).toString('base64url');
    await prisma.identitySession.create({ data: {
      tokenHash: createHash('sha256').update(domainSessionToken).digest('hex'),
      userId: domainUser.id,
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    } });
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

  it('persists product decimals and enforces tenant-scoped SKU and cross-tenant access', async () => {
    const unitA = await createUnit(organizationA.id);
    const categoryResponse = await apiRequest('/api/v1/catalog/categories', organizationA.id, 'POST', { name: 'Coffee' });
    expect(categoryResponse.status).toBe(201);
    const categoryId = ((await categoryResponse.json()) as { category: { id: string } }).category.id;
    const first = await apiRequest('/api/v1/catalog/products', organizationA.id, 'POST', {
      name: 'Arabica', baseUnitId: unitA.id, categoryId, variant: { sku: 'COFFEE-01', sellingPrice: '12500.1250', unitCost: '7123.4567' },
    });
    expect(first.status).toBe(201);
    const productA = ((await first.json()) as { product: { id: string; variants: Array<{ id: string }> } }).product;
    const stored = await prisma.productVariant.findFirst({ where: { organizationId: organizationA.id, productId: productA.id } });
    expect(stored?.sellingPrice.toFixed(4)).toBe('12500.1250');
    expect(stored?.unitCost?.toFixed(4)).toBe('7123.4567');
    const updated = await apiRequest(`/api/v1/catalog/products/${productA.id}`, organizationA.id, 'PATCH', {
      name: 'Arabica Updated', description: 'Roasted coffee', categoryId, isActive: true,
      variant: { id: productA.variants[0]!.id, sellingPrice: '15000.0001', unitCost: '7000' },
    });
    expect(updated.status).toBe(200);
    expect((await prisma.productVariant.findUnique({ where: { organizationId_id: { organizationId: organizationA.id, id: productA.variants[0]!.id } } }))?.sellingPrice.toFixed(4)).toBe('15000.0001');
    const second = await apiRequest('/api/v1/catalog/products', organizationA.id, 'POST', {
      name: 'Espresso', baseUnitId: unitA.id, variant: { sku: 'COFFEE-02', sellingPrice: '8000' },
    });
    expect(second.status).toBe(201);
    const page = await apiRequest('/api/v1/catalog/products?limit=1&offset=1', organizationA.id, 'GET');
    expect((await page.json()) as { page: { total: number; offset: number; limit: number } }).toMatchObject({ page: { total: 2, offset: 1, limit: 1 } });
    const searched = await apiRequest('/api/v1/catalog/products?search=COFFEE-01', organizationA.id, 'GET');
    expect(((await searched.json()) as { products: Array<{ id: string }> }).products.map((row) => row.id)).toContain(productA.id);

    const duplicate = await apiRequest('/api/v1/catalog/products', organizationA.id, 'POST', {
      name: 'Different product', baseUnitId: unitA.id, variant: { sku: 'COFFEE-01', sellingPrice: '20000' },
    });
    expect(duplicate.status).toBe(409);

    const unitB = await createUnit(organizationB.id);
    const sameSkuOtherTenant = await apiRequest('/api/v1/catalog/products', organizationB.id, 'POST', {
      name: 'Cacao', baseUnitId: unitB.id, variant: { sku: 'COFFEE-01', sellingPrice: '9000' },
    });
    expect(sameSkuOtherTenant.status).toBe(201);
    const foreignRead = await apiRequest(`/api/v1/catalog/products/${productA.id}`, organizationB.id, 'GET');
    expect(foreignRead.status).toBe(404);
    const foreignUpdate = await apiRequest(`/api/v1/catalog/products/${productA.id}`, organizationB.id, 'PATCH', { name: 'Cross tenant tamper' });
    expect(foreignUpdate.status).toBe(404);
    const crossTenantUnit = await apiRequest('/api/v1/catalog/products', organizationB.id, 'POST', {
      name: 'Invalid cross tenant', baseUnitId: unitA.id, variant: { sku: 'INVALID-01', sellingPrice: '100' },
    });
    expect(crossTenantUnit.status).toBe(400);
  });

  it('isolates warehouses and product balances by organization', async () => {
    const warehouse = await createWarehouse(organizationA.id, 'STORE-A');
    const unit = await createUnit(organizationA.id);
    const product = await apiRequest('/api/v1/catalog/products', organizationA.id, 'POST', { name: 'Tenant scoped', baseUnitId: unit.id, variant: { sku: 'TENANT-ONLY', sellingPrice: '100' } });
    const variantId = (((await product.json()) as { product: { variants: Array<{ id: string }> } }).product.variants[0]!).id;
    await expect(prisma.inventoryBalance.create({ data: { organizationId: organizationB.id, warehouseId: warehouse.id, variantId, quantity: '1' } })).rejects.toMatchObject({ code: 'P2003' });
    const foreign = await apiRequest(`/api/v1/inventory/balances?warehouseId=${warehouse.id}`, organizationB.id, 'GET');
    expect(foreign.status).toBe(200);
    expect(await foreign.json()).toMatchObject({ balances: [] });
    const list = await apiRequest('/api/v1/inventory/warehouses', organizationB.id, 'GET');
    expect(((await list.json()) as { warehouses: unknown[] }).warehouses).toEqual([]);
  });

  it('posts stock atomically, rejects negative balances, and reconciles ledger to projection', async () => {
    const fixture = await createInventoryFixture('ATOMIC-01', true);
    const opening = await apiRequest('/api/v1/inventory/movements', organizationA.id, 'POST', {
      idempotencyKey: randomUUID(), type: 'OPENING_BALANCE', variantId: fixture.variantId, warehouseId: fixture.warehouseId, quantity: '10.0000', unitCost: '2.1250',
    });
    expect(opening.status).toBe(201);
    const openingBody = (await opening.json()) as { document: { id: string }; movements: Array<{ id: string }> };
    await expect(prisma.stockMovement.updateMany({ where: { id: openingBody.movements[0]!.id, organizationId: organizationA.id }, data: { quantityDelta: '0' } })).rejects.toBeTruthy();
    await expect(prisma.stockMovement.deleteMany({ where: { id: openingBody.movements[0]!.id, organizationId: organizationA.id } })).rejects.toBeTruthy();
    await expect(prisma.inventoryDocument.updateMany({ where: { id: openingBody.document.id, organizationId: organizationA.id }, data: { reference: 'tampered' } })).rejects.toBeTruthy();
    const sourceLine = await prisma.inventoryDocumentLine.findFirst({ where: { organizationId: organizationA.id, documentId: openingBody.document.id } });
    expect(sourceLine).not.toBeNull();
    await expect(prisma.inventoryDocumentLine.deleteMany({ where: { id: sourceLine!.id, organizationId: organizationA.id } })).rejects.toBeTruthy();
    const movementCount = await prisma.stockMovement.count({ where: { organizationId: organizationA.id } });
    const documentCount = await prisma.inventoryDocument.count({ where: { organizationId: organizationA.id } });
    const insufficient = await apiRequest('/api/v1/inventory/movements', organizationA.id, 'POST', {
      idempotencyKey: randomUUID(), type: 'STOCK_ADJUSTMENT', direction: 'OUT', variantId: fixture.variantId, warehouseId: fixture.warehouseId, quantity: '11',
    });
    expect(insufficient.status).toBe(409);
    expect(((await insufficient.json()) as { error: { code: string } }).error.code).toBe('insufficient_stock');
    expect(await prisma.stockMovement.count({ where: { organizationId: organizationA.id } })).toBe(movementCount);
    expect(await prisma.inventoryDocument.count({ where: { organizationId: organizationA.id } })).toBe(documentCount);

    const decrement = await apiRequest('/api/v1/inventory/movements', organizationA.id, 'POST', {
      idempotencyKey: randomUUID(), type: 'STOCK_ADJUSTMENT', direction: 'OUT', variantId: fixture.variantId, warehouseId: fixture.warehouseId, quantity: '3.25',
    });
    expect(decrement.status).toBe(201);
    const balance = await prisma.inventoryBalance.findUnique({ where: { organizationId_warehouseId_variantId: { organizationId: organizationA.id, warehouseId: fixture.warehouseId, variantId: fixture.variantId } } });
    expect(balance?.quantity.toFixed(4)).toBe('6.7500');
    const ledger = await prisma.stockMovement.aggregate({ where: { organizationId: organizationA.id, warehouseId: fixture.warehouseId, variantId: fixture.variantId }, _sum: { quantityDelta: true } });
    expect(ledger._sum.quantityDelta?.toFixed(4)).toBe(balance?.quantity.toFixed(4));
    const reconciliation = await apiRequest(`/api/v1/inventory/reconciliation?warehouseId=${fixture.warehouseId}`, organizationA.id, 'GET');
    expect(await reconciliation.json()).toMatchObject({ consistent: true, mismatches: [] });
  });

  it('serializes concurrent stock decrements without allowing overselling', async () => {
    const fixture = await createInventoryFixture('CONCURRENT-01');
    const opening = await apiRequest('/api/v1/inventory/movements', organizationA.id, 'POST', {
      idempotencyKey: randomUUID(), type: 'OPENING_BALANCE', variantId: fixture.variantId, warehouseId: fixture.warehouseId, quantity: '10',
    });
    expect(opening.status).toBe(201);
    const results = await Promise.all([7, 7].map((quantity) => apiRequest('/api/v1/inventory/movements', organizationA.id, 'POST', {
      idempotencyKey: randomUUID(), type: 'STOCK_ADJUSTMENT', direction: 'OUT', variantId: fixture.variantId, warehouseId: fixture.warehouseId, quantity: String(quantity),
    })));
    expect(results.map((response) => response.status).sort()).toEqual([201, 409]);
    const balance = await prisma.inventoryBalance.findUnique({ where: { organizationId_warehouseId_variantId: { organizationId: organizationA.id, warehouseId: fixture.warehouseId, variantId: fixture.variantId } } });
    expect(balance?.quantity.toFixed(4)).toBe('3.0000');
  });

  it('rolls back failed warehouse transfers and posts balanced paired movements', async () => {
    const fixture = await createInventoryFixture('TRANSFER-01');
    const target = await createWarehouse(organizationA.id, 'BACKROOM');
    await apiRequest('/api/v1/inventory/movements', organizationA.id, 'POST', { idempotencyKey: randomUUID(), type: 'OPENING_BALANCE', variantId: fixture.variantId, warehouseId: fixture.warehouseId, quantity: '4' });
    const beforeDocs = await prisma.inventoryDocument.count({ where: { organizationId: organizationA.id } });
    const rejected = await apiRequest('/api/v1/inventory/movements', organizationA.id, 'POST', { idempotencyKey: randomUUID(), type: 'TRANSFER', variantId: fixture.variantId, sourceWarehouseId: fixture.warehouseId, destinationWarehouseId: target.id, quantity: '5' });
    expect(rejected.status).toBe(409);
    expect(await prisma.inventoryDocument.count({ where: { organizationId: organizationA.id } })).toBe(beforeDocs);
    expect(await prisma.inventoryBalance.findUnique({ where: { organizationId_warehouseId_variantId: { organizationId: organizationA.id, warehouseId: target.id, variantId: fixture.variantId } } })).toBeNull();
    const transfer = await apiRequest('/api/v1/inventory/movements', organizationA.id, 'POST', { idempotencyKey: randomUUID(), type: 'TRANSFER', variantId: fixture.variantId, sourceWarehouseId: fixture.warehouseId, destinationWarehouseId: target.id, quantity: '2' });
    expect(transfer.status).toBe(201);
    expect(((await transfer.json()) as { movements: unknown[] }).movements).toHaveLength(2);
  });

  it('replays a movement idempotently and rejects reuse with a different payload', async () => {
    const fixture = await createInventoryFixture('IDEMPOTENT-01'); const key = randomUUID();
    const body = { idempotencyKey: key, type: 'OPENING_BALANCE', variantId: fixture.variantId, warehouseId: fixture.warehouseId, quantity: '6' };
    const first = await apiRequest('/api/v1/inventory/movements', organizationA.id, 'POST', body);
    const replayed = await apiRequest('/api/v1/inventory/movements', organizationA.id, 'POST', body);
    expect(first.status).toBe(201); expect(replayed.status).toBe(200); expect(((await replayed.json()) as { replayed: boolean }).replayed).toBe(true);
    const conflict = await apiRequest('/api/v1/inventory/movements', organizationA.id, 'POST', { ...body, quantity: '7' });
    expect(conflict.status).toBe(409);
    expect(await prisma.stockMovement.count({ where: { organizationId: organizationA.id, variantId: fixture.variantId } })).toBe(1);
  });

  it('requires a write permission and validates decimal amounts before database writes', async () => {
    const denied = await apiRequest('/api/v1/catalog/units', organizationA.id, 'POST', { code: 'PC', name: 'Pcs' }, sessionToken);
    expect(denied.status).toBe(403);
    const unit = await createUnit(organizationA.id);
    const invalid = await apiRequest('/api/v1/catalog/products', organizationA.id, 'POST', { name: 'Unsafe amount', baseUnitId: unit.id, variant: { sku: 'UNSAFE-01', sellingPrice: '1e8' } });
    expect(invalid.status).toBe(400);
    expect(await prisma.product.count({ where: { organizationId: organizationA.id } })).toBe(0);
  });

  it('defaults to preventing negative stock and permits it only through owner policy', async () => {
    const fixture = await createInventoryFixture('NEGATIVE-01');
    const deniedPolicy = await apiRequest('/api/v1/inventory/policy', organizationA.id, 'PATCH', { allowNegativeStock: true }, sessionToken);
    expect(deniedPolicy.status).toBe(403);
    expect((await prisma.organization.findUnique({ where: { id: organizationA.id }, select: { allowNegativeStock: true } }))?.allowNegativeStock).toBe(false);
    const enabled = await apiRequest('/api/v1/inventory/policy', organizationA.id, 'PATCH', { allowNegativeStock: true });
    expect(enabled.status).toBe(200);
    const adjustment = await apiRequest('/api/v1/inventory/movements', organizationA.id, 'POST', { idempotencyKey: randomUUID(), type: 'STOCK_ADJUSTMENT', direction: 'OUT', variantId: fixture.variantId, warehouseId: fixture.warehouseId, quantity: '2' });
    expect(adjustment.status).toBe(201);
    const balance = await prisma.inventoryBalance.findUnique({ where: { organizationId_warehouseId_variantId: { organizationId: organizationA.id, warehouseId: fixture.warehouseId, variantId: fixture.variantId } } });
    expect(balance?.quantity.toFixed(4)).toBe('-2.0000');
  });
});

async function apiRequest(path: string, organizationId: string, method: 'GET' | 'POST' | 'PATCH', body?: unknown, token = domainSessionToken): Promise<Response> {
  return fetch(`${apiOrigin}${path}`, { method, headers: { cookie: `businessos_session=${token}`, 'x-businessos-organization-id': organizationId, ...(method === 'GET' ? {} : { origin: apiOrigin }), ...(body === undefined ? {} : { 'content-type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
}

async function createUnit(organizationId: string, allowsFraction = false): Promise<{ id: string }> {
  const response = await apiRequest('/api/v1/catalog/units', organizationId, 'POST', { code: allowsFraction ? 'KG' : 'PCS', name: allowsFraction ? 'Kilogram' : 'Pcs', allowsFraction });
  expect(response.status).toBe(201);
  return ((await response.json()) as { unit: { id: string } }).unit;
}

async function createWarehouse(organizationId: string, code: string): Promise<{ id: string }> {
  const response = await apiRequest('/api/v1/inventory/warehouses', organizationId, 'POST', { code, name: code });
  expect(response.status).toBe(201);
  return ((await response.json()) as { warehouse: { id: string } }).warehouse;
}

async function createInventoryFixture(sku: string, allowsFraction = false): Promise<{ variantId: string; warehouseId: string }> {
  const unit = await createUnit(organizationA.id, allowsFraction);
  const warehouse = await createWarehouse(organizationA.id, `W-${sku.slice(0, 12)}`);
  const response = await apiRequest('/api/v1/catalog/products', organizationA.id, 'POST', { name: `Product ${sku}`, baseUnitId: unit.id, variant: { sku, sellingPrice: '100', unitCost: '20' } });
  expect(response.status).toBe(201);
  const product = ((await response.json()) as { product: { variants: Array<{ id: string }> } }).product;
  return { variantId: product.variants[0]!.id, warehouseId: warehouse.id };
}
