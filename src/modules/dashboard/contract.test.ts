import { describe, expect, it } from 'vitest';
import { dashboardResponseSchema } from './contract';

const metric = { active: 0, activeD: 0, units: 0, unitsD: 0, conv: 0, convD: 0, score: 0, scoreD: 0, note: ['Belum ada penjualan', 'Data akan muncul setelah transaksi tercatat.'] };
const emptyScope = {
  revenue: { current: Array(12).fill(0), previous: Array(12).fill(0) }, kpi: metric, unitTarget: 1,
  equaliser: [], heatmap: Array.from({ length: 4 }, () => Array(7).fill(0)),
  visits: { total: 0, delta: 0, label: 'Kunjungan', parts: [] },
};
const validResponse = {
  workspaceMode: 'live',
  organization: { id: '0af3f99c-a64e-4e18-bf7a-42863a9c9b31', name: 'Ruang Usaha', currency: 'IDR', locale: 'id-ID', timeZone: 'Asia/Jakarta' },
  user: { id: '33e816c7-7fac-4e91-a85a-30abce80cc38', email: 'pemilik@example.com', displayName: 'Pemilik', role: 'OWNER' },
  data: {
    year: 2026, month: 11,
    revenue: { all: emptyScope.revenue, online: emptyScope.revenue, store: emptyScope.revenue },
    kpi: { all: metric, online: metric, store: metric },
    averageOrderValue: { all: 0, online: 0, store: 0 },
    monthlyOrders: { all: Array(12).fill(0), online: Array(12).fill(0), store: Array(12).fill(0) },
    ordersByTime: { all: emptyScope.heatmap, online: emptyScope.heatmap, store: emptyScope.heatmap },
    unitTarget: { all: 1, online: 1, store: 1 },
    equaliser: { all: [], online: [], store: [] },
    heatmap: { all: emptyScope.heatmap, online: emptyScope.heatmap, store: emptyScope.heatmap },
    visits: { all: emptyScope.visits, online: emptyScope.visits, store: emptyScope.visits },
    orders: [], notices: [], liveVisitors: null,
  },
};

describe('dashboard API boundary', () => {
  it('accepts empty real aggregates without inserting example records', () => {
    expect(dashboardResponseSchema.safeParse(validResponse).success).toBe(true);
  });

  it('rejects dashboard payloads with incomplete monthly series', () => {
    const invalid: unknown = structuredClone(validResponse);
    (invalid as { data: { revenue: { all: { current: number[] } } } }).data.revenue.all.current = [100, 200];
    expect(dashboardResponseSchema.safeParse(invalid).success).toBe(false);
  });

  it('rejects an order record with an unknown state', () => {
    const invalid: unknown = structuredClone(validResponse);
    (invalid as { data: { orders: unknown[] } }).data.orders = [{ id: '1', customer: 'Customer', city: '', hue: 0, channel: 'store', payment: 'Cash', status: 'new', placed: 0, lines: [], address: '', history: [] }];
    expect(dashboardResponseSchema.safeParse(invalid).success).toBe(false);
  });
});
