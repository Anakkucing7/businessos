import { mkdirSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { ViteDevServer } from 'vite';
import { dashboardResponseSchema, type DashboardResponse } from '../src/modules/dashboard/schema.ts';
import { checkoutRequestSchema, checkoutResponseSchema, posProductsResponseSchema, type CheckoutRequest, type CheckoutResponse } from '../src/modules/pos/contracts.ts';
import { demoProductSeed, freshDemoDashboard } from './demo-fixture.ts';

const configuredDatabasePath = process.env.BUSINESSOS_DEMO_DATABASE_PATH;
const defaultDatabasePath = configuredDatabasePath ? resolve(configuredDatabasePath) : resolve(process.cwd(), 'prisma', 'dev-demo.sqlite');

function getDatabase(databasePath: string): DatabaseSync {
  if (databasePath !== ':memory:') mkdirSync(dirname(databasePath), { recursive: true });
  const database = new DatabaseSync(databasePath);
  database.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS demo_dashboard_snapshot (
      singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
      payload TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS demo_products (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      price INTEGER NOT NULL CHECK (price >= 0),
      unit_cost INTEGER NOT NULL CHECK (unit_cost >= 0),
      stock INTEGER NOT NULL CHECK (stock >= 0),
      hue INTEGER NOT NULL CHECK (hue BETWEEN 0 AND 360)
    );
    CREATE TABLE IF NOT EXISTS demo_sales (
      id TEXT PRIMARY KEY,
      idempotency_key TEXT NOT NULL UNIQUE,
      request_fingerprint TEXT NOT NULL,
      payload TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);
  const row = database.prepare('SELECT payload FROM demo_dashboard_snapshot WHERE singleton = 1').get();
  if (!row) {
    const seed = dashboardResponseSchema.parse(freshDemoDashboard());
    database.prepare('INSERT INTO demo_dashboard_snapshot (singleton, payload) VALUES (1, ?)').run(JSON.stringify(seed));
  }
  const productCount = database.prepare('SELECT COUNT(*) AS count FROM demo_products').get() as { count: number };
  if (productCount.count === 0) {
    const insertProduct = database.prepare('INSERT INTO demo_products (id, name, category, price, unit_cost, stock, hue) VALUES (?, ?, ?, ?, ?, ?, ?)');
    for (const product of demoProductSeed) insertProduct.run(product.id, product.name, product.category, product.price, product.unitCost, product.stock, product.hue);
  }
  return database;
}

function readDashboard(db: DatabaseSync): DashboardResponse {
  const row = db.prepare('SELECT payload FROM demo_dashboard_snapshot WHERE singleton = 1').get() as { payload: string } | undefined;
  if (!row) throw new Error('Database demo lokal belum memiliki snapshot.');
  return dashboardResponseSchema.parse(JSON.parse(row.payload));
}

type AdvanceResult = 'updated' | 'not-found' | 'complete';
const orderFlow = ['pending', 'paid', 'packed', 'shipped', 'delivered'] as const;

export function advanceDemoOrder(dashboard: DashboardResponse, orderId: string): AdvanceResult {
  const order = dashboard.data.orders.find(({ id }) => id === orderId);
  if (!order) return 'not-found';
  const nextStatus = orderFlow[orderFlow.indexOf(order.status) + 1];
  if (!nextStatus) return 'complete';
  order.status = nextStatus;
  order.history.push({ status: nextStatus, ago: 0, by: 'Pemilik Demo' });
  return 'updated';
}

type ProductRow = { id: string; name: string; category: string; price: number; unit_cost: number; stock: number; hue: number };
type SaleRow = { request_fingerprint: string; payload: string };

class RequestBodyError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

function readJsonBody(request: IncomingMessage): Promise<unknown> {
  return new Promise((resolveBody, rejectBody) => {
    let text = '';
    let byteLength = 0;
    let finished = false;
    request.on('data', (chunk: Buffer | string) => {
      if (finished) return;
      const part = typeof chunk === 'string' ? chunk : chunk.toString('utf8');
      byteLength += Buffer.byteLength(part);
      if (byteLength > 32_768) {
        finished = true;
        rejectBody(new RequestBodyError('Isi transaksi terlalu besar.', 413));
        return;
      }
      text += part;
    });
    request.on('end', () => {
      if (finished) return;
      try {
        resolveBody(JSON.parse(text));
      } catch {
        rejectBody(new RequestBodyError('Format transaksi harus berupa JSON yang valid.', 400));
      }
    });
    request.on('error', (error) => rejectBody(error));
  });
}

function productPayload(db: DatabaseSync) {
  const rows = db.prepare('SELECT id, name, category, price, stock, hue FROM demo_products ORDER BY category, name').all();
  return posProductsResponseSchema.parse({ products: rows });
}

function updateDashboardForSale(db: DatabaseSync, receipt: CheckoutResponse['receipt']): void {
  const row = db.prepare('SELECT payload FROM demo_dashboard_snapshot WHERE singleton = 1').get() as { payload: string };
  const dashboard = dashboardResponseSchema.parse(JSON.parse(row.payload));
  const now = new Date();
  const month = now.getMonth();
  const units = receipt.items.reduce((sum, item) => sum + item.quantity, 0);
  const paymentLabel = receipt.paymentMethod === 'cash' ? 'Tunai' : receipt.paymentMethod === 'qris' ? 'QRIS' : 'Transfer bank';

  if (dashboard.data.year === now.getFullYear()) {
    dashboard.data.revenue.all.current[month] = (dashboard.data.revenue.all.current[month] ?? 0) + receipt.total;
    dashboard.data.revenue.store.current[month] = (dashboard.data.revenue.store.current[month] ?? 0) + receipt.total;
    dashboard.data.monthlyOrders.all[month] = (dashboard.data.monthlyOrders.all[month] ?? 0) + 1;
    dashboard.data.monthlyOrders.store[month] = (dashboard.data.monthlyOrders.store[month] ?? 0) + 1;
    dashboard.data.averageOrderValue.all = Math.round(dashboard.data.revenue.all.current[month]! / dashboard.data.monthlyOrders.all[month]!);
    dashboard.data.averageOrderValue.store = Math.round(dashboard.data.revenue.store.current[month]! / dashboard.data.monthlyOrders.store[month]!);
  }
  dashboard.data.kpi.all.units += units;
  dashboard.data.kpi.store.units += units;
  const weekday = (now.getDay() + 6) % 7;
  const week = Math.min(3, Math.floor((now.getDate() - 1) / 7));
  const dayPart = Math.min(3, Math.floor(now.getHours() / 6));
  dashboard.data.ordersByTime.all[dayPart]![weekday] = (dashboard.data.ordersByTime.all[dayPart]![weekday] ?? 0) + 1;
  dashboard.data.ordersByTime.store[dayPart]![weekday] = (dashboard.data.ordersByTime.store[dayPart]![weekday] ?? 0) + 1;
  dashboard.data.heatmap.all[week]![weekday] = (dashboard.data.heatmap.all[week]![weekday] ?? 0) + 1;
  dashboard.data.heatmap.store[week]![weekday] = (dashboard.data.heatmap.store[week]![weekday] ?? 0) + 1;
  dashboard.data.orders.unshift({
    id: receipt.id, customer: 'Pelanggan langsung', city: 'Kedai Senja', hue: 206, channel: 'store', payment: paymentLabel,
    status: 'paid', placed: 0,
    lines: receipt.items.map((item) => ({ name: item.name, qty: item.quantity, price: item.unitPrice, hue: 28 })),
    address: 'Transaksi kasir lokal', history: [{ status: 'paid', ago: 0, by: 'Kasir Demo' }],
  });
  dashboard.data.orders = dashboard.data.orders.slice(0, 50);
  dashboard.data.notices.unshift({ id: receipt.id, icon: 'cart', text: `Transaksi ${receipt.id} berhasil disimpan.`, ago: 0, unread: true });
  dashboard.data.notices = dashboard.data.notices.slice(0, 20);
  db.prepare('UPDATE demo_dashboard_snapshot SET payload = ? WHERE singleton = 1').run(JSON.stringify(dashboard));
}

async function processCheckout(request: IncomingMessage, response: ServerResponse, db: DatabaseSync): Promise<void> {
  let body: unknown;
  try {
    body = await readJsonBody(request);
  } catch (error) {
    sendJson(response, error instanceof RequestBodyError ? error.status : 400, { message: error instanceof Error ? error.message : 'Permintaan transaksi tidak valid.' });
    return;
  }
  const parsed = checkoutRequestSchema.safeParse(body);
  if (!parsed.success) {
    sendJson(response, 400, { message: 'Data keranjang atau pembayaran tidak valid.' });
    return;
  }
  const checkout: CheckoutRequest = parsed.data;
  const fingerprint = createHash('sha256').update(JSON.stringify({
    items: [...checkout.items].sort((a, b) => a.productId.localeCompare(b.productId)),
    paymentMethod: checkout.paymentMethod,
    amountTendered: checkout.paymentMethod === 'cash' ? checkout.amountTendered : null,
  })).digest('hex');
  let transactionOpen = false;
  try {
    db.exec('BEGIN IMMEDIATE');
    transactionOpen = true;
    const existing = db.prepare('SELECT request_fingerprint, payload FROM demo_sales WHERE idempotency_key = ?').get(checkout.idempotencyKey) as SaleRow | undefined;
    if (existing) {
      db.exec('ROLLBACK');
      transactionOpen = false;
      if (existing.request_fingerprint !== fingerprint) {
        sendJson(response, 409, { message: 'Kunci transaksi telah dipakai untuk keranjang berbeda.' });
        return;
      }
      const replayed: CheckoutResponse = { receipt: checkoutResponseSchema.shape.receipt.parse(JSON.parse(existing.payload)), replayed: true };
      sendJson(response, 200, replayed);
      return;
    }

    const items: CheckoutResponse['receipt']['items'] = [];
    for (const item of checkout.items) {
      const product = db.prepare('SELECT id, name, category, price, unit_cost, stock, hue FROM demo_products WHERE id = ?').get(item.productId) as ProductRow | undefined;
      if (!product) {
        db.exec('ROLLBACK');
        transactionOpen = false;
        sendJson(response, 404, { message: `Produk ${item.productId} tidak ditemukan.` });
        return;
      }
      if (product.stock < item.quantity) {
        db.exec('ROLLBACK');
        transactionOpen = false;
        sendJson(response, 409, { message: `Stok ${product.name} tidak cukup. Sisa stok ${product.stock}.` });
        return;
      }
      const lineTotal = product.price * item.quantity;
      if (!Number.isSafeInteger(lineTotal)) throw new Error('Harga produk melampaui batas perhitungan aman.');
      items.push({ productId: product.id, name: product.name, quantity: item.quantity, unitPrice: product.price, lineTotal });
    }
    const total = items.reduce((sum, item) => sum + item.lineTotal, 0);
    if (!Number.isSafeInteger(total)) throw new Error('Total transaksi melampaui batas perhitungan aman.');
    const amountTendered = checkout.paymentMethod === 'cash' ? checkout.amountTendered : total;
    if (amountTendered < total) {
      db.exec('ROLLBACK');
      transactionOpen = false;
      sendJson(response, 400, { message: 'Uang diterima kurang dari total belanja.' });
      return;
    }

    for (const item of checkout.items) {
      const update = db.prepare('UPDATE demo_products SET stock = stock - ? WHERE id = ? AND stock >= ?').run(item.quantity, item.productId, item.quantity);
      if (Number(update.changes) !== 1) throw new Error('Stok berubah saat transaksi diproses.');
    }
    const receipt: CheckoutResponse['receipt'] = {
      id: `SALE-${randomUUID()}`, createdAt: new Date().toISOString(), paymentMethod: checkout.paymentMethod,
      total, amountTendered, change: checkout.paymentMethod === 'cash' ? amountTendered - total : 0, items,
    };
    checkoutResponseSchema.shape.receipt.parse(receipt);
    db.prepare('INSERT INTO demo_sales (id, idempotency_key, request_fingerprint, payload, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(receipt.id, checkout.idempotencyKey, fingerprint, JSON.stringify(receipt), receipt.createdAt);
    updateDashboardForSale(db, receipt);
    db.exec('COMMIT');
    transactionOpen = false;
    sendJson(response, 201, { receipt, replayed: false } satisfies CheckoutResponse);
  } catch {
    if (transactionOpen) db.exec('ROLLBACK');
    sendJson(response, 500, { message: 'Transaksi gagal disimpan. Stok dan kasir tidak berubah.' });
  }
}

function sendJson(response: ServerResponse, status: number, value: unknown): void {
  response.statusCode = status;
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.setHeader('Cache-Control', 'no-store');
  response.end(JSON.stringify(value));
}

export function installDevDemoApi(server: ViteDevServer, options: { databasePath?: string } = {}): void {
  const db = getDatabase(options.databasePath ?? defaultDatabasePath);
  server.httpServer?.once('close', () => db.close());
  server.middlewares.use((request, response, next) => {
    const pathname = new URL(request.url ?? '/', 'http://localhost').pathname;
    if (request.method === 'GET' && pathname === '/api/v1/dashboard') {
      try {
        sendJson(response, 200, readDashboard(db));
      } catch {
        sendJson(response, 500, { message: 'Database demo lokal tidak dapat dibaca.' });
      }
      return;
    }

    if (request.method === 'GET' && pathname === '/api/v1/pos/products') {
      try {
        sendJson(response, 200, productPayload(db));
      } catch {
        sendJson(response, 500, { message: 'Daftar produk demo tidak dapat dibaca.' });
      }
      return;
    }

    if (request.method === 'POST' && pathname === '/api/v1/pos/checkout') {
      void processCheckout(request, response, db);
      return;
    }

    const orderMatch = pathname.match(/^\/api\/v1\/orders\/([^/]+)\/advance$/);
    if (request.method === 'POST' && orderMatch) {
      let orderId: string;
      try {
        orderId = decodeURIComponent(orderMatch[1] ?? '');
      } catch {
        sendJson(response, 400, { message: 'ID pesanan tidak valid.' });
        return;
      }
      let transactionOpen = false;
      try {
        db.exec('BEGIN IMMEDIATE');
        transactionOpen = true;
        const dashboard = readDashboard(db);
        const result = advanceDemoOrder(dashboard, orderId);
        if (result === 'not-found') {
          db.exec('ROLLBACK');
          sendJson(response, 404, { message: 'Pesanan tidak ditemukan.' });
          return;
        }
        if (result === 'complete') {
          db.exec('ROLLBACK');
          sendJson(response, 409, { message: 'Pesanan sudah selesai.' });
          return;
        }
        db.prepare('UPDATE demo_dashboard_snapshot SET payload = ? WHERE singleton = 1').run(JSON.stringify(dashboard));
        db.exec('COMMIT');
        transactionOpen = false;
        sendJson(response, 200, { ok: true });
      } catch {
        if (transactionOpen) db.exec('ROLLBACK');
        sendJson(response, 500, { message: 'Perubahan pesanan demo gagal disimpan.' });
      }
      return;
    }
    next();
  });
}
