import { createHash } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { Prisma, type PrismaClient } from '../generated/prisma/client.js';
import { assertPermission, type RequestPrincipal } from '../modules/identity/auth.js';
import { z } from 'zod';
import { ApiDomainError } from './http.js';

export type DomainApiContext = {
  request: IncomingMessage;
  response: ServerResponse;
  requestId: string;
  principal: RequestPrincipal;
  url: URL;
};

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const decimalText = /^(?:0|[1-9]\d{0,14})(?:\.\d{1,4})?$/;
const decimalInput = (allowZero = true) => z.string().regex(decimalText).refine((v) => allowZero || new Prisma.Decimal(v).greaterThan(0), 'Nilai harus lebih dari nol.');
const categoryCreate = z.object({ name: z.string().trim().min(1).max(100) }).strict();
const unitCreate = z.object({ code: z.string().trim().min(1).max(20).transform((v) => v.toUpperCase()), name: z.string().trim().min(1).max(60), allowsFraction: z.boolean().default(false) }).strict();
const productVariantCreate = z.object({
  name: z.string().trim().min(1).max(100).default('Default'),
  sku: z.string().trim().min(1).max(80).transform((v) => v.toUpperCase()),
  barcode: z.string().trim().max(80).nullable().optional(),
  sellingPrice: decimalInput(false),
  unitCost: decimalInput().nullable().optional(),
}).strict();
const productCreate = z.object({
  name: z.string().trim().min(1).max(160),
  description: z.string().trim().max(1000).nullable().optional(),
  categoryId: z.string().regex(uuid).nullable().optional(),
  baseUnitId: z.string().regex(uuid),
  variant: productVariantCreate,
}).strict();
const productUpdate = z.object({
  name: z.string().trim().min(1).max(160).optional(),
  description: z.string().trim().max(1000).nullable().optional(),
  categoryId: z.string().regex(uuid).nullable().optional(),
  baseUnitId: z.string().regex(uuid).optional(),
  isActive: z.boolean().optional(),
  variant: z.object({ id: z.string().regex(uuid), sellingPrice: decimalInput(false), unitCost: decimalInput().nullable() }).strict().optional(),
}).strict().refine((value) => Object.keys(value).length > 0, 'Isi minimal satu perubahan.');
const variantUpdate = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  sku: z.string().trim().min(1).max(80).transform((v) => v.toUpperCase()).optional(),
  barcode: z.string().trim().max(80).nullable().optional(),
  sellingPrice: decimalInput(false).optional(),
  unitCost: decimalInput().nullable().optional(),
  isActive: z.boolean().optional(),
}).strict().refine((value) => Object.keys(value).length > 0, 'Isi minimal satu perubahan.');
const warehouseCreate = z.object({ code: z.string().trim().min(1).max(40).transform((v) => v.toUpperCase()), name: z.string().trim().min(1).max(120) }).strict();
const warehouseUpdate = z.object({ code: z.string().trim().min(1).max(40).transform((v) => v.toUpperCase()).optional(), name: z.string().trim().min(1).max(120).optional(), status: z.enum(['ACTIVE', 'INACTIVE']).optional() }).strict().refine((value) => Object.keys(value).length > 0, 'Isi minimal satu perubahan.');
const inventoryPolicyUpdate = z.object({ allowNegativeStock: z.boolean() }).strict();
const movementCreate = z.object({
  idempotencyKey: z.string().trim().min(8).max(64),
  type: z.enum(['OPENING_BALANCE', 'STOCK_ADJUSTMENT', 'RETURN', 'TRANSFER']),
  variantId: z.string().regex(uuid),
  warehouseId: z.string().regex(uuid).optional(),
  sourceWarehouseId: z.string().regex(uuid).optional(),
  destinationWarehouseId: z.string().regex(uuid).optional(),
  quantity: decimalInput(false),
  direction: z.enum(['IN', 'OUT']).optional(),
  unitCost: decimalInput().nullable().optional(),
  reference: z.string().trim().max(100).nullable().optional(),
}).strict().superRefine((value, ctx) => {
  if (value.type === 'TRANSFER') {
    if (!value.sourceWarehouseId || !value.destinationWarehouseId || value.sourceWarehouseId === value.destinationWarehouseId) ctx.addIssue({ code: 'custom', message: 'Pilih gudang asal dan tujuan yang berbeda.', path: ['destinationWarehouseId'] });
  } else if (!value.warehouseId) ctx.addIssue({ code: 'custom', message: 'Gudang wajib dipilih.', path: ['warehouseId'] });
  if ((value.type === 'STOCK_ADJUSTMENT' || value.type === 'RETURN') && !value.direction) ctx.addIssue({ code: 'custom', message: 'Arah pergerakan stok wajib dipilih.', path: ['direction'] });
  if (value.type === 'OPENING_BALANCE' && value.direction && value.direction !== 'IN') ctx.addIssue({ code: 'custom', message: 'Saldo awal harus menambah stok.', path: ['direction'] });
});

function json(response: ServerResponse, status: number, body: unknown): void {
  response.statusCode = status;
  response.setHeader('content-type', 'application/json; charset=utf-8');
  response.end(JSON.stringify(body));
}

async function readJson(request: IncomingMessage): Promise<unknown> {
  if (!request.headers['content-type']?.toLowerCase().startsWith('application/json')) throw new ApiDomainError(415, 'invalid_request', 'Gunakan Content-Type application/json.');
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.byteLength;
    if (size > 64 * 1024) throw new ApiDomainError(413, 'invalid_request', 'Ukuran permintaan melebihi batas.');
    chunks.push(buffer);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown; }
  catch { throw new ApiDomainError(400, 'invalid_request', 'JSON permintaan tidak valid.'); }
}

async function parseBody<T>(request: IncomingMessage, schema: z.ZodType<T>): Promise<T> {
  const result = schema.safeParse(await readJson(request));
  if (!result.success) throw new ApiDomainError(400, 'invalid_request', 'Data permintaan tidak valid.', result.error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })));
  return result.data;
}

function routeId(value: string | undefined): string {
  if (!value || !uuid.test(value)) throw new ApiDomainError(400, 'invalid_request', 'ID tidak valid.');
  return value;
}

function mapDatabaseError(error: unknown): never {
  if (error && typeof error === 'object' && 'code' in error) {
    const code = (error as { code?: unknown }).code;
    if (code === 'P2002') throw new ApiDomainError(409, 'conflict', 'SKU, barcode, kode, atau kunci permintaan sudah digunakan.');
    if (code === 'P2003') throw new ApiDomainError(409, 'conflict', 'Data terkait tidak tersedia di organisasi ini.');
    if (code === 'P2025') throw new ApiDomainError(404, 'not_found', 'Data tidak ditemukan.');
  }
  throw error;
}

function decimalString(value: Prisma.Decimal | null): string | null { return value?.toFixed(4) ?? null; }

export function createDomainApi(prisma: PrismaClient) {
  return async function handleDomain(context: DomainApiContext): Promise<boolean> {
    const { request, response, requestId, principal, url } = context;
    const { organizationId, userId } = principal;
    const path = url.pathname;

    if (path === '/api/v1/catalog/categories' && request.method === 'GET') {
      assertPermission(principal.role, 'catalog:read');
      const rows = await prisma.productCategory.findMany({ where: { organizationId }, orderBy: { name: 'asc' }, select: { id: true, name: true, isActive: true } });
      json(response, 200, { requestId, categories: rows }); return true;
    }
    if (path === '/api/v1/catalog/categories' && request.method === 'POST') {
      assertPermission(principal.role, 'catalog:write');
      const body = await parseBody(request, categoryCreate);
      try {
        const row = await prisma.$transaction(async (tx) => {
          const created = await tx.productCategory.create({ data: { organizationId, name: body.name } });
          await tx.auditEvent.create({ data: { organizationId, actorUserId: userId, requestId, action: 'catalog.category_created', resourceType: 'product_category', resourceId: created.id } });
          return created;
        });
        json(response, 201, { requestId, category: { id: row.id, name: row.name, isActive: row.isActive } }); return true;
      } catch (error) { mapDatabaseError(error); }
    }
    if (path === '/api/v1/catalog/units' && request.method === 'GET') {
      assertPermission(principal.role, 'catalog:read');
      const rows = await prisma.unitOfMeasure.findMany({ where: { organizationId }, orderBy: { name: 'asc' }, select: { id: true, code: true, name: true, allowsFraction: true } });
      json(response, 200, { requestId, units: rows }); return true;
    }
    if (path === '/api/v1/catalog/units' && request.method === 'POST') {
      assertPermission(principal.role, 'catalog:write');
      const body = await parseBody(request, unitCreate);
      try {
        const unit = await prisma.$transaction(async (tx) => {
          const created = await tx.unitOfMeasure.create({ data: { organizationId, ...body } });
          await tx.auditEvent.create({ data: { organizationId, actorUserId: userId, requestId, action: 'catalog.unit_created', resourceType: 'unit_of_measure', resourceId: created.id } });
          return created;
        });
        json(response, 201, { requestId, unit }); return true;
      } catch (error) { mapDatabaseError(error); }
    }
    if (path === '/api/v1/catalog/products' && request.method === 'GET') {
      assertPermission(principal.role, 'catalog:read');
      const search = (url.searchParams.get('search') ?? '').trim().slice(0, 100);
      const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit') || 50)));
      const offset = Number(url.searchParams.get('offset') || 0);
      if (!Number.isInteger(limit) || !Number.isInteger(offset) || offset < 0 || offset > 1_000_000) throw new ApiDomainError(400, 'invalid_request', 'Parameter halaman tidak valid.');
      const where = { organizationId, ...(search ? { OR: [{ name: { contains: search } }, { variants: { some: { organizationId, OR: [{ sku: { contains: search } }, { barcode: { contains: search } }] } } }] } : {}) };
      const [rows, total] = await Promise.all([prisma.product.findMany({
        where,
        include: {
          category: { select: { id: true, name: true } },
          baseUnit: { select: { id: true, code: true, name: true, allowsFraction: true } },
          variants: {
            where: { organizationId }, orderBy: { createdAt: 'asc' },
            include: { balances: { where: { organizationId }, include: { warehouse: { select: { id: true, name: true, status: true } } } } },
          },
        },
        orderBy: [{ isActive: 'desc' }, { name: 'asc' }], take: limit, skip: offset,
      }), prisma.product.count({ where })]);
      json(response, 200, { requestId, page: { limit, offset, total }, products: rows.map((product) => ({ ...product, variants: product.variants.map((variant) => ({ ...variant, sellingPrice: decimalString(variant.sellingPrice), unitCost: decimalString(variant.unitCost), stockByWarehouse: variant.balances.filter((balance) => balance.warehouse.status === 'ACTIVE').map((balance) => ({ warehouseId: balance.warehouse.id, warehouseName: balance.warehouse.name, quantity: decimalString(balance.quantity) })), stock: variant.balances.filter((balance) => balance.warehouse.status === 'ACTIVE').reduce((total, balance) => total.plus(balance.quantity), new Prisma.Decimal(0)).toFixed(4) })) })) }); return true;
    }
    if (path === '/api/v1/catalog/products' && request.method === 'POST') {
      assertPermission(principal.role, 'catalog:write');
      const body = await parseBody(request, productCreate);
      try {
        const product = await prisma.$transaction(async (tx) => {
          if (body.categoryId && !await tx.productCategory.findFirst({ where: { id: body.categoryId, organizationId, isActive: true }, select: { id: true } })) throw new ApiDomainError(400, 'invalid_request', 'Kategori tidak tersedia di organisasi ini.');
          if (!await tx.unitOfMeasure.findFirst({ where: { id: body.baseUnitId, organizationId }, select: { id: true } })) throw new ApiDomainError(400, 'invalid_request', 'Satuan tidak tersedia di organisasi ini.');
          const created = await tx.product.create({ data: { organizationId, name: body.name, description: body.description, categoryId: body.categoryId, baseUnitId: body.baseUnitId, variants: { create: { name: body.variant.name, sku: body.variant.sku, barcode: body.variant.barcode || null, sellingPrice: new Prisma.Decimal(body.variant.sellingPrice), unitCost: body.variant.unitCost ? new Prisma.Decimal(body.variant.unitCost) : null } } }, include: { category: true, baseUnit: true, variants: true } });
          await tx.auditEvent.create({ data: { organizationId, actorUserId: userId, requestId, action: 'catalog.product_created', resourceType: 'product', resourceId: created.id, metadata: { sku: body.variant.sku } } });
          return created;
        });
        json(response, 201, { requestId, product: serializeProduct(product) }); return true;
      } catch (error) { mapDatabaseError(error); }
    }
    const productMatch = path.match(/^\/api\/v1\/catalog\/products\/([^/]+)$/);
    if (productMatch && request.method === 'GET') {
      assertPermission(principal.role, 'catalog:read');
      const id = routeId(productMatch[1]);
      const product = await prisma.product.findFirst({ where: { id, organizationId }, include: {
        category: true, baseUnit: true,
        variants: { where: { organizationId }, include: { balances: { where: { organizationId }, include: { warehouse: { select: { id: true, name: true, status: true } } } } } },
      } });
      if (!product) throw new ApiDomainError(404, 'not_found', 'Produk tidak ditemukan.');
      json(response, 200, { requestId, product: serializeProduct(product) }); return true;
    }
    if (productMatch && request.method === 'PATCH') {
      assertPermission(principal.role, 'catalog:write');
      const id = routeId(productMatch[1]);
      const body = await parseBody(request, productUpdate);
      if (body.baseUnitId && !await prisma.unitOfMeasure.findFirst({ where: { id: body.baseUnitId, organizationId }, select: { id: true } })) throw new ApiDomainError(400, 'invalid_request', 'Satuan tidak tersedia di organisasi ini.');
      if (body.categoryId && !await prisma.productCategory.findFirst({ where: { id: body.categoryId, organizationId }, select: { id: true } })) throw new ApiDomainError(400, 'invalid_request', 'Kategori tidak tersedia di organisasi ini.');
      try {
        const product = await prisma.$transaction(async (tx) => {
          const { variant, ...changes } = body;
          await tx.product.update({ where: { organizationId_id: { organizationId, id } }, data: changes });
          if (variant) await tx.productVariant.update({
            where: { organizationId_id: { organizationId, id: variant.id }, productId: id },
            data: { sellingPrice: new Prisma.Decimal(variant.sellingPrice), unitCost: variant.unitCost === null ? null : new Prisma.Decimal(variant.unitCost) },
          });
          const updated = await tx.product.findUnique({ where: { organizationId_id: { organizationId, id } }, include: { category: true, baseUnit: true, variants: { where: { organizationId } } } });
          if (!updated) throw new ApiDomainError(404, 'not_found', 'Produk tidak ditemukan.');
          await tx.auditEvent.create({ data: { organizationId, actorUserId: userId, requestId, action: 'catalog.product_updated', resourceType: 'product', resourceId: id, metadata: { changes: Object.keys(changes), variantId: variant?.id } } });
          return updated;
        });
        json(response, 200, { requestId, product: serializeProduct(product) }); return true;
      } catch (error) { mapDatabaseError(error); }
    }
    const variantsMatch = path.match(/^\/api\/v1\/catalog\/products\/([^/]+)\/variants$/);
    if (variantsMatch && request.method === 'POST') {
      assertPermission(principal.role, 'catalog:write');
      const productId = routeId(variantsMatch[1]);
      const body = await parseBody(request, productVariantCreate);
      if (!await prisma.product.findFirst({ where: { id: productId, organizationId }, select: { id: true } })) throw new ApiDomainError(404, 'not_found', 'Produk tidak ditemukan.');
      try {
        const variant = await prisma.$transaction(async (tx) => {
          const created = await tx.productVariant.create({ data: { organizationId, productId, name: body.name, sku: body.sku, barcode: body.barcode || null, sellingPrice: new Prisma.Decimal(body.sellingPrice), unitCost: body.unitCost ? new Prisma.Decimal(body.unitCost) : null } });
          await tx.auditEvent.create({ data: { organizationId, actorUserId: userId, requestId, action: 'catalog.variant_created', resourceType: 'product_variant', resourceId: created.id, metadata: { productId, sku: body.sku } } });
          return created;
        });
        json(response, 201, { requestId, variant: { ...variant, sellingPrice: decimalString(variant.sellingPrice), unitCost: decimalString(variant.unitCost) } }); return true;
      } catch (error) { mapDatabaseError(error); }
    }
    const variantMatch = path.match(/^\/api\/v1\/catalog\/products\/([^/]+)\/variants\/([^/]+)$/);
    if (variantMatch && request.method === 'PATCH') {
      assertPermission(principal.role, 'catalog:write');
      const productId = routeId(variantMatch[1]); const variantId = routeId(variantMatch[2]); const body = await parseBody(request, variantUpdate);
      const data = { ...body, ...(body.sellingPrice ? { sellingPrice: new Prisma.Decimal(body.sellingPrice) } : {}), ...(body.unitCost !== undefined ? { unitCost: body.unitCost === null ? null : new Prisma.Decimal(body.unitCost) } : {}) };
      try {
        const updated = await prisma.$transaction(async (tx) => {
          const changed = await tx.productVariant.update({ where: { organizationId_id: { organizationId, id: variantId }, productId }, data });
          await tx.auditEvent.create({ data: { organizationId, actorUserId: userId, requestId, action: 'catalog.variant_updated', resourceType: 'product_variant', resourceId: variantId, metadata: { productId, changes: Object.keys(body) } } });
          return changed;
        });
        json(response, 200, { requestId, variant: { ...updated, sellingPrice: decimalString(updated.sellingPrice), unitCost: decimalString(updated.unitCost) } }); return true;
      } catch (error) { mapDatabaseError(error); }
    }
    if (path === '/api/v1/inventory/warehouses' && request.method === 'GET') {
      assertPermission(principal.role, 'inventory:read');
      const rows = await prisma.warehouse.findMany({ where: { organizationId }, orderBy: [{ status: 'asc' }, { name: 'asc' }], select: { id: true, code: true, name: true, status: true, createdAt: true } });
      json(response, 200, { requestId, warehouses: rows }); return true;
    }
    if (path === '/api/v1/inventory/warehouses' && request.method === 'POST') {
      assertPermission(principal.role, 'inventory:write');
      const body = await parseBody(request, warehouseCreate);
      try {
        const warehouse = await prisma.$transaction(async (tx) => {
          const created = await tx.warehouse.create({ data: { organizationId, ...body } });
          await tx.auditEvent.create({ data: { organizationId, actorUserId: userId, requestId, action: 'inventory.warehouse_created', resourceType: 'warehouse', resourceId: created.id } });
          return created;
        });
        json(response, 201, { requestId, warehouse }); return true;
      } catch (error) { mapDatabaseError(error); }
    }
    const warehouseMatch = path.match(/^\/api\/v1\/inventory\/warehouses\/([^/]+)$/);
    if (warehouseMatch && request.method === 'PATCH') {
      assertPermission(principal.role, 'inventory:write');
      const id = routeId(warehouseMatch[1]); const body = await parseBody(request, warehouseUpdate);
      try {
        const warehouse = await prisma.$transaction(async (tx) => {
          const changed = await tx.warehouse.update({ where: { organizationId_id: { organizationId, id } }, data: body });
          await tx.auditEvent.create({ data: { organizationId, actorUserId: userId, requestId, action: 'inventory.warehouse_updated', resourceType: 'warehouse', resourceId: id, metadata: body } });
          return changed;
        });
        json(response, 200, { requestId, warehouse }); return true;
      } catch (error) { mapDatabaseError(error); }
    }
    if (path === '/api/v1/inventory/balances' && request.method === 'GET') {
      assertPermission(principal.role, 'inventory:read');
      const warehouseId = url.searchParams.get('warehouseId'); const variantId = url.searchParams.get('variantId');
      if (warehouseId) routeId(warehouseId); if (variantId) routeId(variantId);
      const rows = await prisma.inventoryBalance.findMany({ where: { organizationId, ...(warehouseId ? { warehouseId } : {}), ...(variantId ? { variantId } : {}) }, include: { warehouse: { select: { id: true, code: true, name: true, status: true } }, variant: { include: { product: { select: { id: true, name: true, isActive: true } } } } }, orderBy: [{ warehouse: { name: 'asc' } }, { variant: { sku: 'asc' } }], take: 500 });
      json(response, 200, { requestId, balances: rows.map((row) => ({ warehouse: row.warehouse, product: row.variant.product, variant: { id: row.variant.id, sku: row.variant.sku, barcode: row.variant.barcode, name: row.variant.name }, quantity: decimalString(row.quantity), updatedAt: row.updatedAt })) }); return true;
    }
    if (path === '/api/v1/inventory/policy' && request.method === 'GET') {
      assertPermission(principal.role, 'inventory:read');
      const organization = await prisma.organization.findUnique({ where: { id: organizationId }, select: { allowNegativeStock: true } });
      if (!organization) throw new ApiDomainError(404, 'not_found', 'Organisasi tidak ditemukan.');
      json(response, 200, { requestId, policy: { allowNegativeStock: organization.allowNegativeStock } }); return true;
    }
    if (path === '/api/v1/inventory/policy' && request.method === 'PATCH') {
      assertPermission(principal.role, 'workspace:manage');
      const body = await parseBody(request, inventoryPolicyUpdate);
      const policy = await prisma.$transaction(async (tx) => {
        const updated = await tx.organization.update({ where: { id: organizationId }, data: { allowNegativeStock: body.allowNegativeStock }, select: { allowNegativeStock: true } });
        await tx.auditEvent.create({ data: { organizationId, actorUserId: userId, requestId, action: 'inventory.policy_updated', resourceType: 'organization', resourceId: organizationId, metadata: body } });
        return updated;
      });
      json(response, 200, { requestId, policy }); return true;
    }
    if (path === '/api/v1/inventory/movements' && request.method === 'GET') {
      assertPermission(principal.role, 'inventory:read');
      const warehouseId = url.searchParams.get('warehouseId'); const variantId = url.searchParams.get('variantId');
      if (warehouseId) routeId(warehouseId); if (variantId) routeId(variantId);
      const take = Math.min(100, Math.max(1, Number(url.searchParams.get('limit') || 50)));
      if (!Number.isInteger(take)) throw new ApiDomainError(400, 'invalid_request', 'Limit tidak valid.');
      const rows = await prisma.stockMovement.findMany({ where: { organizationId, ...(warehouseId ? { warehouseId } : {}), ...(variantId ? { variantId } : {}) }, include: { warehouse: { select: { id: true, name: true } }, variant: { select: { sku: true, name: true, product: { select: { name: true } } } }, document: { select: { id: true, type: true, reference: true, createdAt: true } } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take });
      json(response, 200, { requestId, movements: rows.map((row) => ({ id: row.id, type: row.type, quantityDelta: decimalString(row.quantityDelta), unitCost: decimalString(row.unitCost), createdAt: row.createdAt, warehouse: row.warehouse, product: row.variant.product, variant: { sku: row.variant.sku, name: row.variant.name }, source: row.document })) }); return true;
    }
    if (path === '/api/v1/inventory/movements' && request.method === 'POST') {
      assertPermission(principal.role, 'inventory:write');
      const body = await parseBody(request, movementCreate);
      const result = await postInventoryMovement(prisma, { organizationId, userId, requestId }, body);
      json(response, result.replayed ? 200 : 201, { requestId, ...result }); return true;
    }
    if (path === '/api/v1/inventory/reconciliation' && request.method === 'GET') {
      assertPermission(principal.role, 'inventory:read');
      const warehouseId = url.searchParams.get('warehouseId'); const variantId = url.searchParams.get('variantId');
      if (warehouseId) routeId(warehouseId); if (variantId) routeId(variantId);
      if (!warehouseId && !variantId) throw new ApiDomainError(400, 'invalid_request', 'Pilih gudang atau varian untuk membatasi rekonsiliasi.');
      const where = { organizationId, ...(warehouseId ? { warehouseId } : {}), ...(variantId ? { variantId } : {}) };
      const [balances, movementRows] = await Promise.all([
        prisma.inventoryBalance.findMany({ where, select: { warehouseId: true, variantId: true, quantity: true }, take: 501 }),
        prisma.stockMovement.findMany({ where, select: { warehouseId: true, variantId: true, quantityDelta: true }, take: 5001 }),
      ]);
      if (balances.length > 500 || movementRows.length > 5000) throw new ApiDomainError(413, 'invalid_request', 'Rentang rekonsiliasi terlalu besar; persempit filter.');
      const totals = new Map<string, Prisma.Decimal>();
      for (const movement of movementRows) { const key = `${movement.warehouseId}:${movement.variantId}`; totals.set(key, (totals.get(key) ?? new Prisma.Decimal(0)).plus(movement.quantityDelta)); }
      const keys = new Set([...balances.map((row) => `${row.warehouseId}:${row.variantId}`), ...totals.keys()]);
      const mismatches = [...keys].flatMap((key) => {
        const [warehouse, variant] = key.split(':');
        const projection = balances.find((row) => row.warehouseId === warehouse && row.variantId === variant)?.quantity ?? new Prisma.Decimal(0);
        const ledger = totals.get(key) ?? new Prisma.Decimal(0);
        return projection.equals(ledger) ? [] : [{ warehouseId: warehouse, variantId: variant, balance: projection.toFixed(4), ledger: ledger.toFixed(4) }];
      });
      json(response, 200, { requestId, consistent: mismatches.length === 0, checked: keys.size, mismatches }); return true;
    }
    return false;
  };
}

function serializeProduct(product: { id: string; name: string; description: string | null; isActive: boolean; category: { id: string; name: string } | null; baseUnit: { id: string; code: string; name: string; allowsFraction: boolean }; variants: Array<{ id: string; name: string; sku: string; barcode: string | null; sellingPrice: Prisma.Decimal; unitCost: Prisma.Decimal | null; isActive: boolean; balances?: Array<{ quantity: Prisma.Decimal; warehouse: { id: string; name: string; status: string } }> }> }) {
  return { id: product.id, name: product.name, description: product.description, isActive: product.isActive, category: product.category, baseUnit: product.baseUnit, variants: product.variants.map((variant) => ({ id: variant.id, name: variant.name, sku: variant.sku, barcode: variant.barcode, sellingPrice: decimalString(variant.sellingPrice), unitCost: decimalString(variant.unitCost), isActive: variant.isActive, stockByWarehouse: variant.balances?.filter((balance) => balance.warehouse.status === 'ACTIVE').map((balance) => ({ warehouseId: balance.warehouse.id, warehouseName: balance.warehouse.name, quantity: decimalString(balance.quantity) })) ?? [] })) };
}

type InventoryCommand = z.infer<typeof movementCreate>;
type InventoryActor = { organizationId: string; userId: string; requestId: string };

async function postInventoryMovement(prisma: PrismaClient, actor: InventoryActor, command: InventoryCommand): Promise<{ replayed: boolean; document: { id: string; type: string }; movements: Array<{ id: string; type: string; quantityDelta: string; warehouseId: string }> }> {
  const { organizationId, userId, requestId } = actor;
  const requestHash = createHash('sha256').update(JSON.stringify(command)).digest('hex');
  const idempotencyWhere = { organizationId_operation_key: { organizationId, operation: 'inventory.movement', key: command.idempotencyKey } };
  const replay = async () => {
    const existing = await prisma.idempotencyRecord.findUnique({ where: idempotencyWhere });
    if (!existing) return null;
    if (existing.requestHash !== requestHash) throw new ApiDomainError(409, 'conflict', 'Kunci idempotensi sudah dipakai untuk permintaan berbeda.');
    return existing.response as { replayed: boolean; document: { id: string; type: string }; movements: Array<{ id: string; type: string; quantityDelta: string; warehouseId: string }> } | null;
  };
  const amount = new Prisma.Decimal(command.quantity);
  const unitCost = command.unitCost ? new Prisma.Decimal(command.unitCost) : null;

  try {
    const posted = await withSerializableRetry(() => prisma.$transaction(async (tx) => {
      await tx.idempotencyRecord.create({ data: { organizationId, operation: 'inventory.movement', key: command.idempotencyKey, requestHash, expiresAt: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000) } });
      const [organization, variant] = await Promise.all([
        tx.organization.findUnique({ where: { id: organizationId }, select: { allowNegativeStock: true } }),
        tx.productVariant.findFirst({ where: { id: command.variantId, organizationId, isActive: true }, include: { product: { select: { baseUnit: { select: { allowsFraction: true } } } } } }),
      ]);
      if (!organization || !variant) throw new ApiDomainError(404, 'not_found', 'Produk atau organisasi tidak ditemukan.');
      if (!variant.product.baseUnit.allowsFraction && !amount.isInteger()) throw new ApiDomainError(400, 'invalid_request', 'Satuan produk tidak menerima kuantitas pecahan.');
      const activeWarehouse = async (id: string | undefined) => {
        if (!id) throw new ApiDomainError(400, 'invalid_request', 'Gudang wajib dipilih.');
        const row = await tx.warehouse.findFirst({ where: { id, organizationId, status: 'ACTIVE' }, select: { id: true } });
        if (!row) throw new ApiDomainError(404, 'not_found', 'Gudang aktif tidak ditemukan.');
        return row.id;
      };
      let sourceWarehouseId: string | null = null; let destinationWarehouseId: string | null = null;
      let movementWarehouseId: string;
      if (command.type === 'TRANSFER') {
        sourceWarehouseId = await activeWarehouse(command.sourceWarehouseId);
        destinationWarehouseId = await activeWarehouse(command.destinationWarehouseId);
        movementWarehouseId = sourceWarehouseId;
      } else {
        movementWarehouseId = await activeWarehouse(command.warehouseId);
        const outbound = command.type !== 'OPENING_BALANCE' && command.direction === 'OUT';
        if (outbound) sourceWarehouseId = movementWarehouseId;
        else destinationWarehouseId = movementWarehouseId;
      }
      if (command.type === 'OPENING_BALANCE') {
        const oldMovements = await tx.stockMovement.count({ where: { organizationId, variantId: variant.id, warehouseId: movementWarehouseId } });
        if (oldMovements > 0) throw new ApiDomainError(409, 'conflict', 'Saldo awal hanya boleh dicatat sebelum ada pergerakan stok.');
      }
      const docType = command.type === 'TRANSFER' ? 'TRANSFER' : command.type;
      const document = await tx.inventoryDocument.create({ data: { organizationId, type: docType, reference: command.reference || null, idempotencyKey: command.idempotencyKey, createdByUserId: userId } });
      const line = await tx.inventoryDocumentLine.create({ data: { organizationId, documentId: document.id, variantId: variant.id, lineNumber: 1, quantity: amount, unitCost, sourceWarehouseId, destinationWarehouseId } });
      const deltas: Array<{ warehouseId: string; type: 'OPENING_BALANCE' | 'STOCK_ADJUSTMENT' | 'RETURN' | 'TRANSFER_IN' | 'TRANSFER_OUT'; delta: Prisma.Decimal }> = [];
      if (command.type === 'TRANSFER') deltas.push({ warehouseId: sourceWarehouseId!, type: 'TRANSFER_OUT', delta: amount.negated() }, { warehouseId: destinationWarehouseId!, type: 'TRANSFER_IN', delta: amount });
      else {
        const delta = command.type === 'OPENING_BALANCE' || command.direction === 'IN' ? amount : amount.negated();
        deltas.push({ warehouseId: movementWarehouseId, type: command.type, delta });
      }
      const movements: Array<{ id: string; type: string; quantityDelta: string; warehouseId: string }> = [];
      for (const movement of deltas) {
        const negative = movement.delta.lessThan(0);
        if (negative && !organization.allowNegativeStock) {
          const changed = await tx.inventoryBalance.updateMany({ where: { organizationId, warehouseId: movement.warehouseId, variantId: variant.id, quantity: { gte: movement.delta.abs() } }, data: { quantity: { decrement: movement.delta.abs() } } });
          if (changed.count !== 1) throw new ApiDomainError(409, 'insufficient_stock', 'Stok di gudang tidak mencukupi.');
        } else {
          await tx.inventoryBalance.upsert({
            where: { organizationId_warehouseId_variantId: { organizationId, warehouseId: movement.warehouseId, variantId: variant.id } },
            create: { organizationId, warehouseId: movement.warehouseId, variantId: variant.id, quantity: movement.delta },
            update: { quantity: negative ? { decrement: movement.delta.abs() } : { increment: movement.delta } },
          });
        }
        const row = await tx.stockMovement.create({ data: { organizationId, documentId: document.id, documentLineId: line.id, variantId: variant.id, warehouseId: movement.warehouseId, type: movement.type, quantityDelta: movement.delta, unitCost, actorUserId: userId } });
        movements.push({ id: row.id, type: row.type, quantityDelta: row.quantityDelta.toFixed(4), warehouseId: row.warehouseId });
      }
      await tx.auditEvent.create({ data: { organizationId, actorUserId: userId, requestId, action: 'inventory.movement_posted', resourceType: 'inventory_document', resourceId: document.id, metadata: { type: command.type, variantId: variant.id, quantity: amount.toFixed(4), movements: movements.length } } });
      const response = { replayed: false, document: { id: document.id, type: document.type }, movements };
      await tx.idempotencyRecord.update({ where: idempotencyWhere, data: { response } });
      return response;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 10_000, timeout: 15_000 }));
    return posted;
  } catch (error) {
    if (error instanceof ApiDomainError) throw error;
    const existing = await replay();
    if (existing) return { ...existing, replayed: true };
    mapDatabaseError(error);
  }
}

async function withSerializableRetry<T>(operation: () => Promise<T>, attempts = 3): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try { return await operation(); }
    catch (error) {
      if (!(error && typeof error === 'object' && 'code' in error && (error as { code?: unknown }).code === 'P2034') || attempt >= attempts - 1) throw error;
      await new Promise((resolve) => setTimeout(resolve, 10 * 2 ** attempt + Math.floor(Math.random() * 15)));
    }
  }
}
