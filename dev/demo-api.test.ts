import { describe, expect, it } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { rm } from 'node:fs/promises';
import { createServer } from 'vite';
import { dashboardResponseSchema } from '../src/modules/dashboard/schema';
import { checkoutResponseSchema, posProductsResponseSchema } from '../src/modules/pos/contracts';
import { advanceDemoOrder, installDevDemoApi } from './demo-api';
import { freshDemoDashboard } from './demo-fixture';

describe('local demo database data', () => {
  it('provides a valid dashboard payload marked as demo', () => {
    const result = dashboardResponseSchema.safeParse(freshDemoDashboard());
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.workspaceMode).toBe('demo');
  });

  it('advances an order through its allowed workflow', () => {
    const dashboard = freshDemoDashboard();
    expect(advanceDemoOrder(dashboard, 'DEMO-2416')).toBe('updated');
    expect(dashboard.data.orders.find(({ id }) => id === 'DEMO-2416')?.status).toBe('paid');
    expect(advanceDemoOrder(dashboard, 'unknown')).toBe('not-found');
  });

  it('does not advance a completed order', () => {
    const dashboard = freshDemoDashboard();
    const order = dashboard.data.orders[0];
    if (order) order.status = 'delivered';
    expect(advanceDemoOrder(dashboard, order?.id ?? '')).toBe('complete');
  });

  it('serves the seeded dashboard and persists order transitions through HTTP', async () => {
    const databasePath = join(tmpdir(), `businessos-transaction-${randomUUID()}.sqlite`);
    const server = await createServer({
      configFile: false,
      logLevel: 'silent',
      plugins: [{ name: 'businessos-demo-api-test', configureServer: (viteServer) => installDevDemoApi(viteServer, { databasePath }) }],
      server: { host: '127.0.0.1', port: 0 },
    });
    try {
      await server.listen();
      const address = server.httpServer?.address();
      if (!address || typeof address === 'string') throw new Error('Vite test server did not expose an HTTP address.');
      const baseUrl = `http://127.0.0.1:${address.port}`;
      const dashboardResponse = await fetch(`${baseUrl}/api/v1/dashboard`);
      expect(dashboardResponse.status).toBe(200);
      const dashboard = dashboardResponseSchema.parse(await dashboardResponse.json());
      expect(dashboard.workspaceMode).toBe('demo');
      expect(dashboard.data.orders).toHaveLength(4);

      const advanceResponse = await fetch(`${baseUrl}/api/v1/orders/DEMO-2416/advance`, { method: 'POST' });
      expect(advanceResponse.status).toBe(200);
      const afterAdvance = dashboardResponseSchema.parse(await (await fetch(`${baseUrl}/api/v1/dashboard`)).json());
      expect(afterAdvance.data.orders.find(({ id }) => id === 'DEMO-2416')?.status).toBe('paid');

      const missingOrder = await fetch(`${baseUrl}/api/v1/orders/not-found/advance`, { method: 'POST' });
      expect(missingOrder.status).toBe(404);

      const productsBefore = posProductsResponseSchema.parse(await (await fetch(`${baseUrl}/api/v1/pos/products`)).json());
      const stockBefore = productsBefore.products.find(({ id }) => id === 'coffee-aren')?.stock;
      expect(stockBefore).toBe(42);
      const checkoutRequest = {
        idempotencyKey: '5d74bb5e-6965-4c25-8825-2a36f7002d34', paymentMethod: 'cash', amountTendered: 100_000,
        items: [{ productId: 'coffee-aren', quantity: 2 }],
      };
      const checkoutResponse = await fetch(`${baseUrl}/api/v1/pos/checkout`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(checkoutRequest) });
      expect(checkoutResponse.status).toBe(201);
      const checkout = checkoutResponseSchema.parse(await checkoutResponse.json());
      expect(checkout.receipt.total).toBe(56_000);
      expect(checkout.receipt.change).toBe(44_000);
      expect(checkout.replayed).toBe(false);

      const replayResponse = await fetch(`${baseUrl}/api/v1/pos/checkout`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(checkoutRequest) });
      expect(checkoutResponseSchema.parse(await replayResponse.json()).replayed).toBe(true);
      const conflictingReplay = await fetch(`${baseUrl}/api/v1/pos/checkout`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...checkoutRequest, items: [{ productId: 'coffee-aren', quantity: 1 }] }),
      });
      expect(conflictingReplay.status).toBe(409);
      const productsAfter = posProductsResponseSchema.parse(await (await fetch(`${baseUrl}/api/v1/pos/products`)).json());
      expect(productsAfter.products.find(({ id }) => id === 'coffee-aren')?.stock).toBe(40);

      const updatedDashboard = dashboardResponseSchema.parse(await (await fetch(`${baseUrl}/api/v1/dashboard`)).json());
      expect(updatedDashboard.data.orders[0]?.id).toBe(checkout.receipt.id);
      expect(updatedDashboard.data.revenue.all.current[updatedDashboard.data.month] - dashboard.data.revenue.all.current[dashboard.data.month]).toBe(56_000);

      const insufficientCash = await fetch(`${baseUrl}/api/v1/pos/checkout`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...checkoutRequest, idempotencyKey: '1d2b70e8-7a46-4e5b-b4bd-4109a1d92d9a', amountTendered: 1_000 }),
      });
      expect(insufficientCash.status).toBe(400);

      const databaseProbe = new DatabaseSync(databasePath);
      try {
        databaseProbe.exec("CREATE TRIGGER reject_demo_sale BEFORE INSERT ON demo_sales BEGIN SELECT RAISE(ABORT, 'forced transaction failure'); END;");
        const failedCommit = await fetch(`${baseUrl}/api/v1/pos/checkout`, {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ ...checkoutRequest, idempotencyKey: 'f6be714d-15c2-469c-8c0c-d9f70d3e60d1', items: [{ productId: 'americano', quantity: 1 }], amountTendered: 100_000 }),
        });
        expect(failedCommit.status).toBe(500);
        databaseProbe.exec('DROP TRIGGER reject_demo_sale;');
      } finally {
        databaseProbe.close();
      }
      const productsAfterRollback = posProductsResponseSchema.parse(await (await fetch(`${baseUrl}/api/v1/pos/products`)).json());
      expect(productsAfterRollback.products.find(({ id }) => id === 'americano')?.stock).toBe(36);
      const dashboardAfterRollback = dashboardResponseSchema.parse(await (await fetch(`${baseUrl}/api/v1/dashboard`)).json());
      expect(dashboardAfterRollback.data.orders[0]?.id).toBe(checkout.receipt.id);
    } finally {
      await server.close();
      await rm(databasePath, { force: true });
      await rm(`${databasePath}-shm`, { force: true });
      await rm(`${databasePath}-wal`, { force: true });
    }
  });
});
