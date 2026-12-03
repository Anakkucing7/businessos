import { z } from 'zod';

const scopeSchema = z.enum(['all', 'online', 'store']);
const monthlySchema = z.array(z.number().finite()).length(12);
const metricSchema = z.object({
  active: z.number().nonnegative(), activeD: z.number(), units: z.number().nonnegative(), unitsD: z.number(),
  conv: z.number().min(0).max(1), convD: z.number(), score: z.number().min(0).max(100), scoreD: z.number(),
  note: z.tuple([z.string(), z.string()]),
});
const lineSchema = z.object({ name: z.string(), qty: z.number().positive(), price: z.number().nonnegative(), hue: z.number().min(0).max(360) });
const orderSchema = z.object({
  id: z.string(), customer: z.string(), city: z.string(), hue: z.number().min(0).max(360),
  channel: z.enum(['online', 'store']), payment: z.string(), status: z.enum(['pending', 'paid', 'packed', 'shipped', 'delivered']),
  placed: z.number().nonnegative(), lines: z.array(lineSchema), address: z.string(),
  history: z.array(z.object({ status: z.enum(['pending', 'paid', 'packed', 'shipped', 'delivered']), ago: z.number().nonnegative(), by: z.string() })),
});

export const dashboardResponseSchema = z.object({
  workspaceMode: z.enum(['demo', 'live']),
  organization: z.object({ id: z.string().uuid(), name: z.string().min(1), currency: z.string().length(3), locale: z.string(), timeZone: z.string() }),
  user: z.object({ id: z.string().uuid(), email: z.string().email(), displayName: z.string().min(1), role: z.enum(['OWNER', 'ADMIN', 'MANAGER', 'STAFF', 'VIEWER']) }),
  data: z.object({
    year: z.number().int(), month: z.number().int().min(0).max(11),
    revenue: z.record(scopeSchema, z.object({ current: monthlySchema, previous: monthlySchema })),
    kpi: z.record(scopeSchema, metricSchema),
    averageOrderValue: z.record(scopeSchema, z.number().nonnegative()),
    monthlyOrders: z.record(scopeSchema, z.array(z.number().int().nonnegative()).length(12)),
    ordersByTime: z.record(scopeSchema, z.array(z.array(z.number().nonnegative()).length(7)).length(4)),
    unitTarget: z.record(scopeSchema, z.number().positive()),
    equaliser: z.record(scopeSchema, z.array(z.number().min(0).max(1))),
    heatmap: z.record(scopeSchema, z.array(z.array(z.number().nonnegative()).length(7)).length(4)),
    visits: z.record(scopeSchema, z.object({
      total: z.number().nonnegative(), delta: z.number(), label: z.string(),
      parts: z.array(z.object({ label: z.string(), value: z.number().nonnegative() })),
    })),
    orders: z.array(orderSchema),
    notices: z.array(z.object({ id: z.string(), icon: z.enum(['cart', 'message', 'alert', 'package']), text: z.string(), ago: z.number().nonnegative(), unread: z.boolean() })),
    liveVisitors: z.number().int().nonnegative().nullable(),
  }),
});

export type DashboardResponse = z.infer<typeof dashboardResponseSchema>;
export type CorbelDashboardData = DashboardResponse['data'];
