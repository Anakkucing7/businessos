import { z } from 'zod';

const decimal = z.string().regex(/^-?\d+(?:\.\d{1,4})?$/);
export const catalogVariantSchema = z.object({
  id: z.string().uuid(), name: z.string(), sku: z.string(), barcode: z.string().nullable(),
  sellingPrice: decimal, unitCost: decimal.nullable(), isActive: z.boolean(), stock: decimal.optional(),
  stockByWarehouse: z.array(z.object({ warehouseId: z.string().uuid(), warehouseName: z.string(), quantity: decimal })),
});
export const productSchema = z.object({
  id: z.string().uuid(), name: z.string(), description: z.string().nullable(), isActive: z.boolean(),
  category: z.object({ id: z.string().uuid(), name: z.string() }).nullable(),
  baseUnit: z.object({ id: z.string().uuid(), code: z.string(), name: z.string(), allowsFraction: z.boolean() }),
  variants: z.array(catalogVariantSchema),
});
export const productPageSchema = z.object({ limit: z.number().int().positive(), offset: z.number().int().nonnegative(), total: z.number().int().nonnegative() });
export const categorySchema = z.object({ id: z.string().uuid(), name: z.string(), isActive: z.boolean() });
export const unitSchema = z.object({ id: z.string().uuid(), code: z.string(), name: z.string(), allowsFraction: z.boolean() });
export const warehouseSchema = z.object({ id: z.string().uuid(), code: z.string(), name: z.string(), status: z.enum(['ACTIVE', 'INACTIVE']), createdAt: z.string().datetime().optional() });
export const balanceSchema = z.object({
  warehouse: z.object({ id: z.string().uuid(), code: z.string(), name: z.string(), status: z.enum(['ACTIVE', 'INACTIVE']) }),
  product: z.object({ id: z.string().uuid(), name: z.string(), isActive: z.boolean() }),
  variant: z.object({ id: z.string().uuid(), sku: z.string(), barcode: z.string().nullable(), name: z.string() }), quantity: decimal,
  updatedAt: z.string().datetime(),
});
export const movementSchema = z.object({
  id: z.string().uuid(), type: z.enum(['OPENING_BALANCE', 'PURCHASE_RECEIPT', 'SALE', 'TRANSFER_IN', 'TRANSFER_OUT', 'STOCK_ADJUSTMENT', 'RETURN']),
  quantityDelta: decimal, unitCost: decimal.nullable(), createdAt: z.string().datetime(),
  warehouse: z.object({ id: z.string().uuid(), name: z.string() }),
  product: z.object({ name: z.string() }), variant: z.object({ sku: z.string(), name: z.string() }),
  source: z.object({ id: z.string().uuid(), type: z.string(), reference: z.string().nullable(), createdAt: z.string().datetime() }),
});
export const inventoryPolicySchema = z.object({ allowNegativeStock: z.boolean() });

export type Product = z.infer<typeof productSchema>;
export type Category = z.infer<typeof categorySchema>;
export type Unit = z.infer<typeof unitSchema>;
export type Warehouse = z.infer<typeof warehouseSchema>;
export type Balance = z.infer<typeof balanceSchema>;
export type Movement = z.infer<typeof movementSchema>;
