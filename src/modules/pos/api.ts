import { checkoutResponseSchema, posProductsResponseSchema, type CheckoutRequest, type CheckoutResponse, type PosProduct } from './contracts';

const apiUrl = () => import.meta.env.VITE_API_BASE_URL || '/api/v1';

export class PosApiError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
    this.name = 'PosApiError';
  }
}

export async function loadPosProducts(signal?: AbortSignal): Promise<PosProduct[]> {
  const response = await fetch(`${apiUrl()}/pos/products`, { credentials: 'include', signal, headers: { accept: 'application/json' } });
  if (!response.ok) throw new PosApiError('Daftar produk tidak dapat dimuat.', response.status);
  const parsed = posProductsResponseSchema.safeParse(await response.json());
  if (!parsed.success) throw new PosApiError('Format data produk tidak valid.', response.status);
  return parsed.data.products;
}

export async function submitCheckout(request: CheckoutRequest): Promise<CheckoutResponse> {
  let response: Response;
  try {
    response = await fetch(`${apiUrl()}/pos/checkout`, {
      method: 'POST', credentials: 'include', headers: { accept: 'application/json', 'content-type': 'application/json' }, body: JSON.stringify(request),
    });
  } catch {
    throw new PosApiError('Transaksi tidak terkirim. Periksa koneksi lokal lalu coba lagi.');
  }
  if (!response.ok) {
    const payload = await response.json().catch(() => null) as { message?: string } | null;
    throw new PosApiError(payload?.message ?? 'Transaksi tidak dapat disimpan.', response.status);
  }
  const parsed = checkoutResponseSchema.safeParse(await response.json());
  if (!parsed.success) throw new PosApiError('Struk transaksi dari server memiliki format tidak valid.', response.status);
  return parsed.data;
}
