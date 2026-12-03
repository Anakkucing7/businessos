import { z } from 'zod';
import { balanceSchema, categorySchema, inventoryPolicySchema, movementSchema, productPageSchema, productSchema, unitSchema, warehouseSchema, type Balance, type Category, type Movement, type Product, type Unit, type Warehouse } from './contracts';

const apiBase = () => import.meta.env.VITE_API_BASE_URL || '/api/v1';
const productsResult = z.object({ products: z.array(productSchema), page: productPageSchema });
const categoriesResult = z.object({ categories: z.array(categorySchema) });
const unitsResult = z.object({ units: z.array(unitSchema) });
const warehousesResult = z.object({ warehouses: z.array(warehouseSchema) });
const balancesResult = z.object({ balances: z.array(balanceSchema) });
const movementsResult = z.object({ movements: z.array(movementSchema) });
const policyResult = z.object({ policy: inventoryPolicySchema });

export class CatalogApiError extends Error {
  constructor(message: string, readonly status?: number, readonly code?: string) { super(message); this.name = 'CatalogApiError'; }
}

async function request<T>(path: string, organizationId: string, schema: z.ZodType<T>, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${apiBase()}${path}`, {
      ...init, credentials: 'include',
      headers: { accept: 'application/json', 'x-businessos-organization-id': organizationId, ...(init.body ? { 'content-type': 'application/json' } : {}), ...init.headers },
    });
  } catch {
    throw new CatalogApiError('Layanan katalog tidak dapat dijangkau.');
  }
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message = typeof payload === 'object' && payload && 'error' in payload && typeof payload.error === 'object' && payload.error && 'message' in payload.error && typeof payload.error.message === 'string'
      ? payload.error.message : 'Permintaan katalog gagal diproses.';
    const code = typeof payload === 'object' && payload && 'error' in payload && typeof payload.error === 'object' && payload.error && 'code' in payload.error && typeof payload.error.code === 'string' ? payload.error.code : undefined;
    throw new CatalogApiError(message, response.status, code);
  }
  const parsed = schema.safeParse(payload);
  if (!parsed.success) throw new CatalogApiError('Format data katalog dari server tidak valid.', response.status);
  return parsed.data;
}

export async function loadCatalog(organizationId: string, signal?: AbortSignal, offset = 0, search = '') {
  const [products, categories, units, warehouses, balances, movements, policy] = await Promise.all([
    request(`/catalog/products?limit=100&offset=${offset}&search=${encodeURIComponent(search)}`, organizationId, productsResult, { signal }),
    request('/catalog/categories', organizationId, categoriesResult, { signal }),
    request('/catalog/units', organizationId, unitsResult, { signal }),
    request('/inventory/warehouses', organizationId, warehousesResult, { signal }),
    request('/inventory/balances', organizationId, balancesResult, { signal }),
    request('/inventory/movements?limit=50', organizationId, movementsResult, { signal }),
    request('/inventory/policy', organizationId, policyResult, { signal }),
  ]);
  return {
    products: products.products as Product[], productPage: products.page, categories: categories.categories as Category[], units: units.units as Unit[],
    warehouses: warehouses.warehouses as Warehouse[], balances: balances.balances as Balance[], movements: movements.movements as Movement[], policy: policy.policy,
  };
}

const savedProduct = z.object({ product: productSchema });
const savedCategory = z.object({ category: categorySchema });
const savedUnit = z.object({ unit: unitSchema });
const savedWarehouse = z.object({ warehouse: warehouseSchema });
const savedVariant = z.object({ variant: z.object({ id: z.string().uuid(), sellingPrice: z.string(), unitCost: z.string().nullable() }) });
const savedMovement = z.object({ document: z.object({ id: z.string().uuid() }), movements: z.array(z.object({ id: z.string().uuid() })) });

export function createProduct(org: string, body: { name: string; description: string | null; categoryId: string | null; baseUnitId: string; variant: { sku: string; barcode: string | null; sellingPrice: string; unitCost: string | null } }) {
  return request('/catalog/products', org, savedProduct, { method: 'POST', body: JSON.stringify(body) });
}
export function updateProduct(org: string, id: string, body: { name: string; description: string | null; categoryId: string | null; isActive: boolean; variant: { id: string; sellingPrice: string; unitCost: string | null } }) {
  return request(`/catalog/products/${encodeURIComponent(id)}`, org, savedProduct, { method: 'PATCH', body: JSON.stringify(body) });
}
export function updateVariant(org: string, productId: string, id: string, body: { sellingPrice: string; unitCost: string | null }) {
  return request(`/catalog/products/${encodeURIComponent(productId)}/variants/${encodeURIComponent(id)}`, org, savedVariant, { method: 'PATCH', body: JSON.stringify(body) });
}
export function createCategory(org: string, name: string) { return request('/catalog/categories', org, savedCategory, { method: 'POST', body: JSON.stringify({ name }) }); }
export function createUnit(org: string, body: { code: string; name: string; allowsFraction: boolean }) { return request('/catalog/units', org, savedUnit, { method: 'POST', body: JSON.stringify(body) }); }
export function createWarehouse(org: string, body: { code: string; name: string }) { return request('/inventory/warehouses', org, savedWarehouse, { method: 'POST', body: JSON.stringify(body) }); }
export function updateWarehouse(org: string, id: string, body: { status: 'ACTIVE' | 'INACTIVE' }) { return request(`/inventory/warehouses/${encodeURIComponent(id)}`, org, savedWarehouse, { method: 'PATCH', body: JSON.stringify(body) }); }
export function postMovement(org: string, body: Record<string, string | undefined>) {
  return request('/inventory/movements', org, savedMovement, { method: 'POST', body: JSON.stringify(body) });
}
export function updateInventoryPolicy(org: string, allowNegativeStock: boolean) {
  return request('/inventory/policy', org, policyResult, { method: 'PATCH', body: JSON.stringify({ allowNegativeStock }) });
}
