import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Check, Minus, Plus, Search, ShoppingBag, X } from 'lucide-react';
import { loadPosProducts, PosApiError, submitCheckout } from './api';
import type { CheckoutResponse, PosProduct } from './contracts';

type Cart = Record<string, number>;
type PaymentMethod = 'cash' | 'qris' | 'transfer';

const paymentOptions: { id: PaymentMethod; label: string }[] = [
  { id: 'cash', label: 'Tunai' },
  { id: 'qris', label: 'QRIS' },
  { id: 'transfer', label: 'Transfer' },
];

function formatMoney(value: number, currency: string, locale: string) {
  return new Intl.NumberFormat(locale, { style: 'currency', currency, maximumFractionDigits: 0 }).format(value);
}

export function PointOfSalePage({ currency, locale, onBack }: { currency: string; locale: string; onBack: () => void }) {
  const [products, setProducts] = useState<PosProduct[]>([]);
  const [cart, setCart] = useState<Cart>({});
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('Semua');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [amountTendered, setAmountTendered] = useState('');
  const [receipt, setReceipt] = useState<CheckoutResponse['receipt'] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const idempotencyKey = useRef<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    loadPosProducts(controller.signal).then(setProducts).catch((cause: unknown) => {
      if (cause instanceof DOMException && cause.name === 'AbortError') return;
      setError(cause instanceof Error ? cause.message : 'Produk tidak dapat dimuat.');
    }).finally(() => setLoading(false));
    return () => controller.abort();
  }, []);

  const categories = useMemo(() => ['Semua', ...new Set(products.map((product) => product.category))], [products]);
  const shownProducts = useMemo(() => products.filter((product) =>
    (category === 'Semua' || product.category === category) && product.name.toLocaleLowerCase(locale).includes(query.trim().toLocaleLowerCase(locale))), [products, category, query, locale]);
  const lines = useMemo(() => products.flatMap((product) => {
    const quantity = cart[product.id] ?? 0;
    return quantity > 0 ? [{ product, quantity, lineTotal: product.price * quantity }] : [];
  }), [products, cart]);
  const total = lines.reduce((sum, line) => sum + line.lineTotal, 0);
  const cashReceived = paymentMethod === 'cash' ? Number(amountTendered) || 0 : total;
  const change = Math.max(0, cashReceived - total);
  const itemCount = lines.reduce((sum, line) => sum + line.quantity, 0);

  const setQuantity = (product: PosProduct, quantity: number) => {
    setCart((current) => {
      const next = { ...current };
      if (quantity <= 0) delete next[product.id];
      else next[product.id] = Math.min(quantity, product.stock);
      return next;
    });
    setError(null);
  };

  const completeSale = async () => {
    if (!lines.length || submitting) return;
    setSubmitting(true);
    setError(null);
    idempotencyKey.current ??= crypto.randomUUID();
    try {
      const result = await submitCheckout({
        idempotencyKey: idempotencyKey.current,
        paymentMethod,
        amountTendered: cashReceived,
        items: lines.map(({ product, quantity }) => ({ productId: product.id, quantity })),
      });
      setReceipt(result.receipt);
      setCart({});
      setAmountTendered('');
      idempotencyKey.current = null;
      setProducts(await loadPosProducts());
    } catch (cause) {
      setError(cause instanceof PosApiError ? cause.message : cause instanceof Error ? cause.message : 'Transaksi gagal disimpan.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="pos-page min-h-[100dvh] bg-[var(--cb-bg)] p-3 text-[var(--cb-text)] sm:p-6">
      <div className="mx-auto grid min-h-[calc(100dvh-24px)] max-w-[1500px] grid-rows-[auto_1fr] gap-4 sm:min-h-[calc(100dvh-48px)] sm:gap-6">
        <header className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={onBack} className="cb-btn" aria-label="Kembali ke dashboard"><ArrowLeft size={16} /> Dashboard</button>
          <div className="min-w-0 flex-1">
            <p className="cb-faint text-xs font-semibold uppercase tracking-[0.12em]">Kedai Senja · Demo</p>
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Kasir</h1>
          </div>
          <div className="cb-pane flex items-center gap-2 rounded-full px-3 py-2 text-sm"><ShoppingBag size={16} aria-hidden="true" />{itemCount} item</div>
        </header>

        <div className="grid min-h-0 gap-4 lg:grid-cols-[minmax(0,1fr)_390px] lg:gap-6">
          <section className="cb-pane flex min-h-[55vh] flex-col gap-4 rounded-[24px] p-4 sm:p-5 lg:min-h-0" aria-label="Daftar produk">
            <div className="flex flex-wrap items-center gap-3">
              <label className="cb-input flex min-w-[220px] flex-1 items-center gap-2 rounded-full px-3.5">
                <Search size={16} className="cb-faint" aria-hidden="true" />
                <span className="sr-only">Cari produk</span>
                <input className="min-w-0 flex-1 bg-transparent py-2.5 outline-none" placeholder="Cari produk…" value={query} onChange={(event) => setQuery(event.target.value)} />
              </label>
            </div>
            <div className="cb-noscroll flex gap-2 overflow-x-auto pb-1" aria-label="Kategori produk">
              {categories.map((item) => <button key={item} type="button" aria-pressed={category === item} className={`cb-btn shrink-0 ${category === item ? 'cb-btn-ink' : ''}`} onClick={() => setCategory(item)}>{item}</button>)}
            </div>
            {loading ? <p className="cb-muted py-10 text-center">Memuat produk…</p> : null}
            {!loading && shownProducts.length === 0 ? <p className="cb-muted py-10 text-center">Produk tidak ditemukan.</p> : null}
            <div className="grid auto-rows-fr grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
              {shownProducts.map((product) => {
                const quantity = cart[product.id] ?? 0;
                return (
                  <button key={product.id} type="button" disabled={product.stock === 0} onClick={() => setQuantity(product, quantity + 1)} aria-label={`Tambah ${product.name}`} className="cb-surface group flex min-h-[150px] flex-col justify-between rounded-[18px] p-3 text-left transition-transform hover:-translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-50 sm:p-4">
                    <span className="grid h-10 w-10 place-items-center rounded-[13px] text-lg font-bold" style={{ background: `hsl(${product.hue} 45% 90%)`, color: `hsl(${product.hue} 38% 28%)` }}>{product.name.slice(0, 1)}</span>
                    <span className="mt-4 block">
                      <span className="block line-clamp-2 min-h-10 text-sm font-semibold leading-snug">{product.name}</span>
                      <span className="cb-muted mt-1 block text-xs">Stok {product.stock}</span>
                      <span className="mt-2 block text-sm font-bold">{formatMoney(product.price, currency, locale)}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          <aside className="cb-pane flex min-h-[420px] flex-col rounded-[24px] p-4 sm:p-5 lg:max-h-[calc(100dvh-48px)]" aria-label="Keranjang belanja">
            <div className="flex items-center justify-between border-b border-[var(--cb-line)] pb-4">
              <div><h2 className="text-lg font-bold">Pesanan saat ini</h2><p className="cb-faint mt-0.5 text-xs">{itemCount} item di keranjang</p></div>
              {lines.length > 0 && <button type="button" className="cb-btn" onClick={() => { setCart({}); setError(null); }} aria-label="Kosongkan keranjang"><X size={15} /> Bersihkan</button>}
            </div>

            <div className="cb-scroll min-h-24 flex-1 space-y-3 overflow-y-auto py-4">
              {lines.length === 0 ? <p className="cb-muted grid min-h-32 place-items-center text-center text-sm">Pilih produk untuk memulai transaksi.</p> : null}
              {lines.map(({ product, quantity, lineTotal }) => (
                <div key={product.id} className="flex items-center gap-3" data-testid={`cart-line-${product.id}`}>
                  <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{product.name}</p><p className="cb-faint mt-0.5 text-xs">{formatMoney(product.price, currency, locale)} / item</p></div>
                  <div className="flex items-center gap-1.5">
                    <button type="button" className="cb-btn h-8 w-8 justify-center p-0" aria-label={`Kurangi ${product.name}`} onClick={() => setQuantity(product, quantity - 1)}><Minus size={14} /></button>
                    <span className="w-6 text-center text-sm font-semibold" aria-label={`Jumlah ${product.name}`}>{quantity}</span>
                    <button type="button" className="cb-btn h-8 w-8 justify-center p-0" aria-label={`Tambah ${product.name}`} disabled={quantity >= product.stock} onClick={() => setQuantity(product, quantity + 1)}><Plus size={14} /></button>
                  </div>
                  <span className="w-24 text-right text-sm font-bold">{formatMoney(lineTotal, currency, locale)}</span>
                </div>
              ))}
            </div>

            <div className="border-t border-[var(--cb-line)] pt-4">
              <div className="mb-4 flex items-center justify-between"><span className="cb-muted text-sm">Total</span><strong className="text-xl">{formatMoney(total, currency, locale)}</strong></div>
              <fieldset className="mb-4">
                <legend className="mb-2 text-xs font-semibold">Metode pembayaran</legend>
                <div className="grid grid-cols-3 gap-2">
                  {paymentOptions.map((option) => <button key={option.id} type="button" aria-pressed={paymentMethod === option.id} onClick={() => setPaymentMethod(option.id)} className={`cb-btn justify-center ${paymentMethod === option.id ? 'cb-btn-ink' : ''}`}>{option.label}</button>)}
                </div>
              </fieldset>
              {paymentMethod === 'cash' ? <label className="mb-3 block text-xs font-semibold">Uang diterima
                <input aria-label="Uang diterima" inputMode="numeric" type="number" min={0} step={1000} value={amountTendered} onChange={(event) => setAmountTendered(event.target.value)} className="cb-input mt-1.5 w-full rounded-xl px-3 py-2.5 text-sm" placeholder="Masukkan nominal tunai" />
              </label> : null}
              <div className="mb-4 flex items-center justify-between text-sm"><span className="cb-muted">Kembalian</span><strong data-testid="cash-change">{formatMoney(change, currency, locale)}</strong></div>
              {error ? <p role="alert" className="mb-3 rounded-xl bg-[var(--cb-down-soft)] px-3 py-2 text-sm text-[var(--cb-down)]">{error}</p> : null}
              <button type="button" className="cb-btn cb-btn-ink w-full justify-center py-3 text-sm" disabled={!lines.length || submitting || (paymentMethod === 'cash' && cashReceived < total)} onClick={() => void completeSale()}>
                {submitting ? 'Menyimpan transaksi…' : `Selesaikan transaksi · ${formatMoney(total, currency, locale)}`}
              </button>
            </div>
          </aside>
        </div>
      </div>

      {receipt ? <div className="fixed inset-0 z-[120] grid place-items-center bg-black/45 p-4" role="presentation">
        <section role="dialog" aria-modal="true" aria-label="Struk transaksi berhasil" className="cb-pane w-full max-w-md rounded-[24px] p-5 shadow-2xl sm:p-6">
          <div className="mb-4 flex items-center gap-3"><span className="grid h-10 w-10 place-items-center rounded-full bg-[var(--cb-up-soft)] text-[var(--cb-up)]"><Check size={20} /></span><div><h2 className="text-lg font-bold">Transaksi berhasil</h2><p className="cb-faint text-xs">{receipt.id}</p></div></div>
          <div className="cb-scroll max-h-56 space-y-2 overflow-y-auto border-y border-[var(--cb-line)] py-3">
            {receipt.items.map((item) => <div key={item.productId} className="flex justify-between gap-3 text-sm"><span>{item.quantity} × {item.name}</span><strong>{formatMoney(item.lineTotal, currency, locale)}</strong></div>)}
          </div>
          <div className="space-y-2 py-4 text-sm"><div className="flex justify-between"><span className="cb-muted">Total</span><strong>{formatMoney(receipt.total, currency, locale)}</strong></div><div className="flex justify-between"><span className="cb-muted">Dibayar</span><strong>{formatMoney(receipt.amountTendered, currency, locale)}</strong></div><div className="flex justify-between"><span className="cb-muted">Kembalian</span><strong>{formatMoney(receipt.change, currency, locale)}</strong></div></div>
          <button type="button" className="cb-btn cb-btn-ink w-full justify-center" onClick={() => setReceipt(null)}>Transaksi baru</button>
        </section>
      </div> : null}
    </main>
  );
}
