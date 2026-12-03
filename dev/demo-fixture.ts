import type { DashboardResponse } from '../src/modules/dashboard/schema.ts';

const months = new Date().getMonth() + 1;
const currentYear = new Date().getFullYear();

const metric = (active: number, units: number, conv: number, score: number, note: [string, string]) => ({
  active, activeD: 0.12, units, unitsD: 0.08, conv, convD: 0.025, score, scoreD: 2.4, note,
});

const base = [4_200_000, 5_100_000, 4_800_000, 5_900_000, 6_300_000, 6_100_000, 7_200_000, 7_600_000, 8_100_000, 8_500_000, 9_100_000, 9_800_000];
const previous = [3_700_000, 4_300_000, 4_200_000, 4_800_000, 5_400_000, 5_200_000, 6_100_000, 6_300_000, 6_900_000, 7_300_000, 7_800_000, 8_100_000];
const multiply = (values: number[], ratio: number) => values.map((value) => Math.round(value * ratio));
export const demoDashboard: DashboardResponse = {
  workspaceMode: 'demo',
  organization: { id: '0af3f99c-a64e-4e18-bf7a-42863a9c9b31', name: 'Kedai Senja · Demo', currency: 'IDR', locale: 'id-ID', timeZone: 'Asia/Jakarta' },
  user: { id: '33e816c7-7fac-4e91-a85a-30abce80cc38', email: 'pemilik@demo.businessos.local', displayName: 'Pemilik Demo', role: 'OWNER' },
  data: {
    year: currentYear, month: months - 1,
    revenue: {
      all: { current: base, previous },
      online: { current: multiply(base, 0.34), previous: multiply(previous, 0.32) },
      store: { current: multiply(base, 0.66), previous: multiply(previous, 0.68) },
    },
    kpi: {
      all: metric(2_450_000, 684, 0.37, 94, ['Naik 12%', 'Dari minggu sebelumnya']),
      online: metric(840_000, 218, 0.41, 91, ['Naik 9%', 'Dari minggu sebelumnya']),
      store: metric(1_610_000, 466, 0.35, 96, ['Naik 14%', 'Dari minggu sebelumnya']),
    },
    averageOrderValue: { all: 128_000, online: 142_000, store: 119_000 },
    monthlyOrders: { all: [34, 39, 37, 45, 49, 48, 55, 58, 61, 64, 68, 72], online: [11, 13, 12, 15, 17, 16, 19, 20, 21, 22, 23, 25], store: [23, 26, 25, 30, 32, 32, 36, 38, 40, 42, 45, 47] },
    ordersByTime: {
      all: [[12, 8, 6, 9, 11, 7, 5], [17, 21, 18, 24, 20, 26, 14], [28, 32, 29, 36, 34, 41, 25], [19, 24, 27, 31, 38, 45, 30]],
      online: [[5, 4, 3, 6, 5, 4, 3], [8, 11, 9, 12, 10, 13, 7], [12, 14, 13, 17, 15, 18, 11], [7, 9, 10, 12, 14, 16, 10]],
      store: [[7, 4, 3, 3, 6, 3, 2], [9, 10, 9, 12, 10, 13, 7], [16, 18, 16, 19, 19, 23, 14], [12, 15, 17, 19, 24, 29, 20]],
    },
    unitTarget: { all: 800, online: 300, store: 500 },
    equaliser: { all: [0.2, 0.35, 0.28, 0.52, 0.43, 0.67, 0.58, 0.82, 0.72, 1], online: [0.18, 0.3, 0.24, 0.46, 0.4, 0.61, 0.55, 0.76, 0.7, 0.92], store: [0.23, 0.38, 0.32, 0.57, 0.48, 0.71, 0.62, 0.87, 0.76, 1] },
    heatmap: {
      all: [[3, 4, 2, 5, 6, 4, 2], [6, 8, 7, 9, 8, 10, 5], [9, 11, 10, 12, 11, 13, 7], [5, 7, 8, 9, 11, 14, 8]],
      online: [[2, 2, 1, 3, 3, 2, 1], [4, 5, 4, 6, 5, 7, 3], [6, 7, 6, 8, 7, 9, 5], [3, 4, 5, 6, 7, 9, 5]],
      store: [[1, 2, 1, 2, 3, 2, 1], [2, 3, 3, 3, 3, 3, 2], [3, 4, 4, 4, 4, 4, 2], [2, 3, 3, 3, 4, 5, 3]],
    },
    visits: {
      all: { total: 1_842, delta: 0.11, label: 'Pengunjung', parts: [{ label: 'Datang kembali', value: 714 }, { label: 'Pengunjung baru', value: 1_128 }] },
      online: { total: 982, delta: 0.08, label: 'Kunjungan online', parts: [{ label: 'Datang kembali', value: 392 }, { label: 'Pengunjung baru', value: 590 }] },
      store: { total: 860, delta: 0.14, label: 'Kunjungan toko', parts: [{ label: 'Datang kembali', value: 322 }, { label: 'Pengunjung baru', value: 538 }] },
    },
    orders: [
      { id: 'DEMO-2418', customer: 'Nadia Putri', city: 'Jakarta Selatan', hue: 206, channel: 'store', payment: 'QRIS', status: 'paid', placed: 18, lines: [{ name: 'Kopi susu gula aren', qty: 2, price: 28000, hue: 28 }, { name: 'Roti sourdough', qty: 1, price: 32000, hue: 40 }], address: 'Pembelian langsung di toko', history: [{ status: 'pending', ago: 18, by: 'Kasir Demo' }, { status: 'paid', ago: 16, by: 'Kasir Demo' }] },
      { id: 'DEMO-2417', customer: 'Raka Pratama', city: 'Jakarta Pusat', hue: 158, channel: 'online', payment: 'Transfer bank', status: 'packed', placed: 54, lines: [{ name: 'Biji kopi arabika 250g', qty: 2, price: 85000, hue: 25 }], address: 'Jl. Cikini Raya, Jakarta Pusat', history: [{ status: 'pending', ago: 54, by: 'Pemilik Demo' }, { status: 'paid', ago: 48, by: 'Pemilik Demo' }, { status: 'packed', ago: 20, by: 'Kasir Demo' }] },
      { id: 'DEMO-2416', customer: 'Dimas Saputra', city: 'Jakarta Barat', hue: 32, channel: 'store', payment: 'Tunai', status: 'pending', placed: 96, lines: [{ name: 'Cold brew', qty: 1, price: 36000, hue: 190 }, { name: 'Croissant butter', qty: 2, price: 26000, hue: 42 }], address: 'Pembelian langsung di toko', history: [{ status: 'pending', ago: 96, by: 'Kasir Demo' }] },
      { id: 'DEMO-2415', customer: 'Sinta Maharani', city: 'Jakarta Timur', hue: 280, channel: 'online', payment: 'QRIS', status: 'shipped', placed: 182, lines: [{ name: 'Drip bag coffee set', qty: 1, price: 96000, hue: 28 }], address: 'Jl. Matraman Raya, Jakarta Timur', history: [{ status: 'pending', ago: 182, by: 'Pemilik Demo' }, { status: 'paid', ago: 170, by: 'Pemilik Demo' }, { status: 'packed', ago: 130, by: 'Kasir Demo' }, { status: 'shipped', ago: 70, by: 'Kurir Demo' }] },
    ],
    notices: [
      { id: 'demo-notice-1', icon: 'cart', text: 'Pesanan DEMO-2418 tercatat di kasir.', ago: 18, unread: true },
      { id: 'demo-notice-2', icon: 'package', text: 'Stok biji kopi arabika perlu diperiksa.', ago: 95, unread: true },
      { id: 'demo-notice-3', icon: 'message', text: 'Ada ulasan baru untuk Kedai Senja.', ago: 210, unread: false },
    ],
    liveVisitors: 3,
  },
};

export function freshDemoDashboard(): DashboardResponse {
  return structuredClone(demoDashboard);
}

export const demoProductSeed = [
  { id: 'coffee-aren', name: 'Kopi susu gula aren', category: 'Kopi', price: 28000, unitCost: 9000, stock: 42, hue: 28 },
  { id: 'americano', name: 'Americano', category: 'Kopi', price: 24000, unitCost: 6500, stock: 36, hue: 190 },
  { id: 'matcha-latte', name: 'Matcha latte', category: 'Non-kopi', price: 32000, unitCost: 11000, stock: 20, hue: 120 },
  { id: 'cold-brew', name: 'Cold brew', category: 'Kopi', price: 36000, unitCost: 12000, stock: 24, hue: 205 },
  { id: 'croissant', name: 'Croissant butter', category: 'Makanan', price: 26000, unitCost: 13000, stock: 18, hue: 42 },
  { id: 'sourdough', name: 'Roti sourdough', category: 'Makanan', price: 32000, unitCost: 17000, stock: 14, hue: 32 },
  { id: 'arabica-250g', name: 'Biji kopi arabika 250g', category: 'Retail', price: 85000, unitCost: 48000, stock: 12, hue: 24 },
  { id: 'drip-bag', name: 'Drip bag coffee set', category: 'Retail', price: 96000, unitCost: 52000, stock: 9, hue: 34 },
] as const;
