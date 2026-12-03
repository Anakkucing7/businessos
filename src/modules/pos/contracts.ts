import { z } from 'zod';

export const paymentMethodSchema = z.enum(['cash', 'qris', 'transfer']);

export const posProductSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  category: z.string().min(1),
  price: z.number().int().nonnegative(),
  stock: z.number().int().nonnegative(),
  hue: z.number().int().min(0).max(360),
});

export const posProductsResponseSchema = z.object({ products: z.array(posProductSchema) });

export const checkoutRequestSchema = z.object({
  idempotencyKey: z.string().uuid(),
  paymentMethod: paymentMethodSchema,
  amountTendered: z.number().int().nonnegative(),
  items: z.array(z.object({ productId: z.string().min(1).max(64), quantity: z.number().int().positive().max(100) })).min(1).max(50),
}).superRefine((request, context) => {
  const ids = request.items.map(({ productId }) => productId);
  if (new Set(ids).size !== ids.length) context.addIssue({ code: 'custom', path: ['items'], message: 'Produk duplikat harus digabungkan dalam satu baris.' });
});

export const checkoutResponseSchema = z.object({
  receipt: z.object({
    id: z.string().min(1),
    createdAt: z.string().datetime(),
    paymentMethod: paymentMethodSchema,
    total: z.number().int().nonnegative(),
    amountTendered: z.number().int().nonnegative(),
    change: z.number().int().nonnegative(),
    items: z.array(z.object({
      productId: z.string(),
      name: z.string(),
      quantity: z.number().int().positive(),
      unitPrice: z.number().int().nonnegative(),
      lineTotal: z.number().int().nonnegative(),
    })),
  }),
  replayed: z.boolean(),
});

export type PosProduct = z.infer<typeof posProductSchema>;
export type CheckoutRequest = z.infer<typeof checkoutRequestSchema>;
export type CheckoutResponse = z.infer<typeof checkoutResponseSchema>;
