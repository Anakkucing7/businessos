import { dashboardResponseSchema, type DashboardResponse } from './schema';

export { dashboardResponseSchema } from './schema';
export type { DashboardResponse, CorbelDashboardData } from './schema';

export class DashboardApiError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
    this.name = 'DashboardApiError';
  }
}

export async function loadDashboard(signal?: AbortSignal): Promise<DashboardResponse> {
  const baseUrl = import.meta.env.VITE_API_BASE_URL || '/api/v1';
  let response: Response;
  try {
    response = await fetch(`${baseUrl}/dashboard`, { credentials: 'include', signal, headers: { accept: 'application/json' } });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new DashboardApiError('Tidak dapat terhubung ke layanan BusinessOS.');
  }
  if (!response.ok) throw new DashboardApiError(response.status === 401 ? 'Sesi pengguna tidak ditemukan.' : 'Data dashboard tidak dapat dimuat.', response.status);
  const parsed = dashboardResponseSchema.safeParse(await response.json());
  if (!parsed.success) throw new DashboardApiError('Layanan mengembalikan data dashboard dengan format tidak valid.', response.status);
  return parsed.data;
}

export async function advanceOrder(id: string): Promise<void> {
  const baseUrl = import.meta.env.VITE_API_BASE_URL || '/api/v1';
  const response = await fetch(`${baseUrl}/orders/${encodeURIComponent(id)}/advance`, {
    method: 'POST', credentials: 'include', headers: { accept: 'application/json' },
  });
  if (!response.ok) throw new DashboardApiError('Status pesanan tidak dapat disimpan.', response.status);
}
