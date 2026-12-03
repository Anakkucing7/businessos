import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { Archive, ArrowDownLeft, ArrowLeft, ArrowUpRight, Boxes, History, LoaderCircle, PackagePlus, Plus, Search, Tags, Warehouse as WarehouseIcon, X } from 'lucide-react';
import { loadPosProducts } from '../pos/api';
import type { PosProduct } from '../pos/contracts';
import { createCategory, createProduct, createUnit, createWarehouse, loadCatalog, postMovement, updateInventoryPolicy, updateProduct, updateWarehouse } from './api';
import type { Balance, Product } from './contracts';

type View = 'products' | 'stock' | 'history';
type Dialog = 'product' | 'category' | 'unit' | 'warehouse' | 'movement' | null;
type CatalogState = Awaited<ReturnType<typeof loadCatalog>>;

export function ProductCatalogPage({ organizationId, mode, role, currency, locale, onBack }: { organizationId: string; mode: 'demo' | 'live'; role: 'OWNER' | 'ADMIN' | 'MANAGER' | 'STAFF' | 'VIEWER'; currency: string; locale: string; onBack: () => void }) {
  const [view, setView] = useState<View>('products');
  const [query, setQuery] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [pageOffset, setPageOffset] = useState(0);
  const [state, setState] = useState<CatalogState | null>(null);
  const [demoProducts, setDemoProducts] = useState<PosProduct[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [movementType, setMovementType] = useState('OPENING_BALANCE');
  const [editing, setEditing] = useState<Product | null>(null);
  const [selectedVariant, setSelectedVariant] = useState<string>('');
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async (signal?: AbortSignal) => {
    setStatus('loading'); setError(null);
    try {
      if (mode === 'demo') {
        const products = await loadPosProducts(signal);
        setDemoProducts(products); setState(null);
      } else {
        const catalog = await loadCatalog(organizationId, signal, pageOffset, searchTerm);
        setState(catalog);
      }
      setStatus('ready');
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === 'AbortError') return;
      setError(cause instanceof Error ? cause.message : 'Katalog tidak dapat dimuat.'); setStatus('error');
    }
  }, [mode, organizationId, pageOffset, searchTerm]);

  useEffect(() => {
    const controller = new AbortController();
    void refresh(controller.signal);
    return () => controller.abort();
  }, [refresh]);

  useEffect(() => {
    const timer = window.setTimeout(() => { setSearchTerm(query.trim()); setPageOffset(0); }, 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  const products = useMemo(() => (state?.products ?? []).filter((product) => `${product.name} ${product.variants.map((variant) => `${variant.sku} ${variant.barcode ?? ''}`).join(' ')}`.toLocaleLowerCase(locale).includes(query.trim().toLocaleLowerCase(locale))), [state, query, locale]);
  const balances = state?.balances ?? [];
  const movementCount = state?.movements.length ?? 0;

  const withSubmit = async (event: FormEvent<HTMLFormElement>, action: () => Promise<unknown>, success: string) => {
    event.preventDefault(); setBusy(true); setError(null); setNotice(null);
    try { await action(); setDialog(null); setEditing(null); setNotice(success); await refresh(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Perubahan tidak dapat disimpan.'); }
    finally { setBusy(false); }
  };

  const saveProduct = (event: FormEvent<HTMLFormElement>) => {
    const form = new FormData(event.currentTarget);
    const name = String(form.get('name') ?? '').trim();
    const sku = String(form.get('sku') ?? '').trim();
    const barcode = String(form.get('barcode') ?? '').trim() || null;
    const price = String(form.get('sellingPrice') ?? '').trim();
    const cost = String(form.get('unitCost') ?? '').trim() || null;
    const categoryId = String(form.get('categoryId') ?? '') || null;
    const baseUnitId = String(form.get('baseUnitId') ?? '');
    const description = String(form.get('description') ?? '').trim() || null;
    const org = organizationId;
    if (editing) {
      const variant = editing.variants[0];
      if (!variant) { event.preventDefault(); setError('Varian produk tidak ditemukan.'); return; }
      void withSubmit(event, async () => {
        await updateProduct(org, editing.id, { name, description, categoryId, isActive: form.get('isActive') === 'on', variant: { id: variant.id, sellingPrice: price, unitCost: cost } });
      }, 'Produk berhasil diperbarui.');
    } else {
      void withSubmit(event, () => createProduct(org, { name, description, categoryId, baseUnitId, variant: { sku, barcode, sellingPrice: price, unitCost: cost } }), 'Produk berhasil ditambahkan.');
    }
  };

  const saveMovement = (event: FormEvent<HTMLFormElement>) => {
    const form = new FormData(event.currentTarget);
    const type = String(form.get('type'));
    const quantity = String(form.get('quantity'));
    const body: Record<string, string | undefined> = {
      idempotencyKey: crypto.randomUUID(), type, variantId: selectedVariant, quantity,
      warehouseId: String(form.get('warehouseId') ?? '') || undefined,
      sourceWarehouseId: String(form.get('sourceWarehouseId') ?? '') || undefined,
      destinationWarehouseId: String(form.get('destinationWarehouseId') ?? '') || undefined,
      direction: String(form.get('direction') ?? '') || undefined,
      unitCost: String(form.get('unitCost') ?? '') || undefined,
      reference: String(form.get('reference') ?? '') || undefined,
    };
    void withSubmit(event, () => postMovement(organizationId, body), 'Pergerakan stok berhasil dicatat.');
  };

  return <main className="cb-scroll min-h-[100dvh] px-4 pb-[112px] pt-3 text-[var(--cb-text)] sm:px-6 lg:min-h-0 lg:overflow-y-auto lg:pb-10 lg:pl-[104px] lg:pr-7">
    <header className="mb-5 flex flex-wrap items-center gap-3">
      <button className="cb-btn cb-btn-ghost cb-btn-sm" onClick={onBack} type="button"><ArrowLeft size={15} /> Dashboard</button>
      <div className="min-w-0 flex-1"><p className="cb-muted m-0 text-xs">Katalog & inventori{mode === 'demo' ? ' · Demo SQLite, hanya baca' : ''}</p><h1 className="m-0 text-2xl font-bold tracking-tight">Produk</h1></div>
      {mode === 'live' && <>
        <button className="cb-btn cb-btn-ghost cb-btn-sm" onClick={() => setDialog('unit')} type="button"><Boxes size={15} /> Satuan</button>
        <button className="cb-btn cb-btn-ghost cb-btn-sm" onClick={() => setDialog('category')} type="button"><Tags size={15} /> Kategori</button>
        <button className="cb-btn cb-btn-ghost cb-btn-sm" onClick={() => setDialog('warehouse')} type="button"><WarehouseIcon size={15} /> Gudang</button>
        <button className="cb-btn cb-btn-ink cb-btn-sm" onClick={() => { setEditing(null); setDialog('product'); }} type="button"><Plus size={15} /> Produk</button>
      </>}
    </header>

    {mode === 'demo' && <div className="mb-4 rounded-2xl border border-[var(--cb-line)] bg-[var(--cb-well)] px-4 py-3 text-sm text-[var(--cb-muted)]" role="note">Data berikut hanya berasal dari database demo SQLite. Mutasi katalog dan inventori disediakan oleh API MySQL saat workspace live.</div>}
    {error && <div className="mb-4 flex items-start gap-2 rounded-2xl border border-[var(--cb-down)]/30 bg-[var(--cb-down)]/10 px-4 py-3 text-sm" role="alert"><span className="flex-1">{error}</span><button onClick={() => setError(null)} type="button" aria-label="Tutup pesan"><X size={15} /></button></div>}
    {notice && <div className="mb-4 rounded-2xl border border-[var(--cb-line)] bg-[var(--cb-well)] px-4 py-3 text-sm" role="status">{notice}</div>}

    <div className="mb-4 flex flex-wrap gap-2" role="tablist" aria-label="Bagian katalog">
      {([{ id: 'products', label: 'Produk', icon: Tags }, { id: 'stock', label: 'Stok gudang', icon: Boxes }, { id: 'history', label: 'Riwayat', icon: History }] as const).map((tab) => <button key={tab.id} type="button" role="tab" aria-selected={view === tab.id} onClick={() => setView(tab.id)} className={`cb-btn cb-btn-sm ${view === tab.id ? 'cb-btn-ink' : 'cb-btn-ghost'}`}><tab.icon size={15} />{tab.label}</button>)}
    </div>

    {status === 'loading' && <section className="cb-pane flex min-h-48 items-center justify-center gap-2 rounded-[22px] p-6 text-sm text-[var(--cb-muted)]" role="status"><LoaderCircle size={17} className="animate-spin" /> Memuat data katalog…</section>}
    {status === 'error' && <section className="cb-pane rounded-[22px] p-6 text-sm"><h2 className="m-0 font-semibold">Data tidak tersedia</h2><p className="cb-muted">Periksa koneksi database dan izin organisasi, lalu coba lagi.</p><button type="button" className="cb-btn cb-btn-ink cb-btn-sm" onClick={() => void refresh()}>Coba lagi</button></section>}

    {status === 'ready' && view === 'products' && <section className="cb-pane overflow-hidden rounded-[22px]">
      <div className="flex flex-wrap items-center gap-3 border-b border-[var(--cb-line)] p-4 sm:p-5">
        <div className="relative min-w-[220px] flex-1"><Search size={15} className="cb-muted absolute left-3 top-1/2 -translate-y-1/2" /><input className="cb-input h-10 rounded-full pl-9" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Cari nama, SKU, barcode" aria-label="Cari produk" /></div>
        <span className="cb-muted text-sm">{mode === 'demo' ? demoProducts.length : state?.productPage.total ?? 0} produk</span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] border-collapse text-left text-sm">
          <thead className="cb-muted text-xs"><tr>{['Produk / SKU', 'Kategori', 'Harga jual', 'HPP', 'Stok', 'Status', ''].map((title) => <th key={title} className="px-4 py-3 font-semibold sm:px-5">{title}</th>)}</tr></thead>
          <tbody>
            {mode === 'demo' && demoProducts.map((product) => <tr key={product.id} className="border-t border-[var(--cb-line)]"><td className="px-4 py-3.5 sm:px-5"><b>{product.name}</b><small className="cb-muted mt-1 block">DEMO-{product.id}</small></td><td className="px-4 py-3.5">{product.category}</td><td className="px-4 py-3.5">{formatMoney(String(product.price), currency, locale)}</td><td className="cb-muted px-4 py-3.5">—</td><td className="px-4 py-3.5">{product.stock}</td><td className="px-4 py-3.5"><span className="cb-pill cb-pill-up">Aktif</span></td><td className="px-4 py-3.5" /></tr>)}
            {mode === 'live' && products.map((product) => {
              const variant = product.variants[0];
              const stock = product.variants.reduce((sum, row) => sum.plus(row.stock ?? '0'), new DecimalAccumulator()).toString();
              return <tr key={product.id} className="border-t border-[var(--cb-line)]"><td className="px-4 py-3.5 sm:px-5"><b>{product.name}</b><small className="cb-muted mt-1 block">{variant?.sku ?? 'Tanpa SKU'}{variant?.barcode ? ` · ${variant.barcode}` : ''}</small></td><td className="px-4 py-3.5">{product.category?.name ?? 'Tanpa kategori'}<small className="cb-muted mt-1 block">{product.baseUnit.code}</small></td><td className="px-4 py-3.5">{variant ? formatMoney(variant.sellingPrice, currency, locale) : '—'}</td><td className="px-4 py-3.5">{variant?.unitCost ? formatMoney(variant.unitCost, currency, locale) : <span className="cb-muted">Belum ditentukan</span>}</td><td className="px-4 py-3.5">{stock} {product.baseUnit.code}</td><td className="px-4 py-3.5"><span className={product.isActive ? 'cb-pill cb-pill-up' : 'cb-pill'}>{product.isActive ? 'Aktif' : 'Nonaktif'}</span></td><td className="px-4 py-3.5 text-right"><button className="cb-btn cb-btn-ghost cb-btn-sm" type="button" onClick={() => { setEditing(product); setDialog('product'); }}>Edit</button></td></tr>;
            })}
            {mode === 'live' && products.length === 0 && <tr><td colSpan={7}><EmptyState title={searchTerm ? 'Produk tidak ditemukan' : 'Belum ada produk'} message={searchTerm ? 'Periksa kembali nama, SKU, atau barcode yang dicari.' : 'Tambahkan produk pertama. Harga dan biaya tersimpan sebagai decimal di server.'} action={!searchTerm ? <button className="cb-btn cb-btn-ink cb-btn-sm" onClick={() => setDialog('product')} type="button"><Plus size={15} /> Tambah produk</button> : undefined} /></td></tr>}
            {mode === 'demo' && demoProducts.length === 0 && <tr><td colSpan={7}><EmptyState title="Belum ada data demo" message="Database SQLite lokal tidak memiliki produk." /></td></tr>}
          </tbody>
        </table>
      </div>
      {mode === 'live' && (state?.productPage.total ?? 0) > 100 && <div className="flex items-center justify-between border-t border-[var(--cb-line)] px-4 py-3 sm:px-5"><span className="cb-muted text-xs">{pageOffset + 1}–{Math.min(pageOffset + 100, state?.productPage.total ?? 0)} dari {state?.productPage.total} produk</span><div className="flex gap-2"><button type="button" className="cb-btn cb-btn-ghost cb-btn-sm" disabled={pageOffset === 0} onClick={() => setPageOffset((offset) => Math.max(0, offset - 100))}>Sebelumnya</button><button type="button" className="cb-btn cb-btn-ghost cb-btn-sm" disabled={pageOffset + 100 >= (state?.productPage.total ?? 0)} onClick={() => setPageOffset((offset) => offset + 100)}>Berikutnya</button></div></div>}
    </section>}

    {status === 'ready' && view === 'stock' && <section className="cb-pane overflow-hidden rounded-[22px]">
      <div className="flex flex-wrap items-center gap-3 border-b border-[var(--cb-line)] p-4 sm:p-5"><div className="min-w-0 flex-1"><h2 className="m-0 text-base font-bold">Saldo per gudang</h2><p className="cb-muted m-0 mt-1 text-xs">Saldo adalah proyeksi dari ledger pergerakan stok.</p></div>{mode === 'live' && (role === 'OWNER' || role === 'ADMIN') && <button className="cb-btn cb-btn-ghost cb-btn-sm" type="button" disabled={busy} onClick={() => { const next = !state?.policy.allowNegativeStock; setBusy(true); updateInventoryPolicy(organizationId, next).then(async () => { setNotice(next ? 'Kebijakan stok negatif diaktifkan.' : 'Kebijakan stok negatif dinonaktifkan.'); await refresh(); }).catch((cause: unknown) => setError(cause instanceof Error ? cause.message : 'Kebijakan tidak dapat disimpan.')).finally(() => setBusy(false)); }}>{state?.policy.allowNegativeStock ? 'Nonaktifkan stok negatif' : 'Izinkan stok negatif'}</button>}{mode === 'live' && <button className="cb-btn cb-btn-ink cb-btn-sm" type="button" onClick={() => { setSelectedVariant(state?.products[0]?.variants[0]?.id ?? ''); setMovementType('OPENING_BALANCE'); setDialog('movement'); }}><PackagePlus size={15} /> Catat stok</button>}</div>
      {mode === 'live' && <p className="cb-muted m-0 border-b border-[var(--cb-line)] px-4 py-2 text-xs sm:px-5">Kebijakan stok negatif: <b>{state?.policy.allowNegativeStock ? 'diizinkan' : 'dicegah'}</b>. Hanya pemilik atau admin organisasi yang dapat mengubahnya.</p>}
      {mode === 'demo' ? <EmptyState title="Ledger tidak tersedia di demo" message="Database demo lama menyimpan stok untuk kasir lokal. Ledger gudang dan mutasi tersedia pada API workspace live." /> : <div className="overflow-x-auto"><table className="w-full min-w-[620px] border-collapse text-left text-sm"><thead className="cb-muted text-xs"><tr>{['Gudang', 'Produk', 'SKU', 'Saldo', 'Status'].map((item) => <th key={item} className="px-4 py-3 font-semibold">{item}</th>)}</tr></thead><tbody>{balances.map((balance) => <BalanceRow key={`${balance.warehouse.id}-${balance.variant.id}`} balance={balance} />)}{balances.length === 0 && <tr><td colSpan={5}><EmptyState title="Belum ada saldo stok" message="Tambahkan gudang, produk, lalu catat saldo awal." action={<button className="cb-btn cb-btn-ghost cb-btn-sm" type="button" onClick={() => setDialog('warehouse')}><WarehouseIcon size={15} /> Tambah gudang</button>} /></td></tr>}</tbody></table>
        {state && state.warehouses.length > 0 && <div className="flex flex-wrap gap-2 border-t border-[var(--cb-line)] p-4">{state.warehouses.map((warehouse) => <button key={warehouse.id} type="button" className="cb-btn cb-btn-ghost cb-btn-sm" onClick={() => void withSubmit({ preventDefault() {}, currentTarget: null } as unknown as FormEvent<HTMLFormElement>, () => updateWarehouse(organizationId, warehouse.id, { status: warehouse.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE' }), `Status gudang ${warehouse.name} diperbarui.`)}>{warehouse.status === 'ACTIVE' ? 'Nonaktifkan' : 'Aktifkan'} · {warehouse.name}</button>)}</div>}</div>}
    </section>}

    {status === 'ready' && view === 'history' && <section className="cb-pane overflow-hidden rounded-[22px]"><div className="border-b border-[var(--cb-line)] p-4 sm:p-5"><h2 className="m-0 text-base font-bold">Riwayat pergerakan</h2><p className="cb-muted m-0 mt-1 text-xs">Ledger bersifat append-only; koreksi dicatat sebagai mutasi baru.</p></div>{mode === 'demo' ? <EmptyState title="Riwayat demo tidak tersedia" message="Mutasi pada tabel stok SQLite demo bukan ledger produksi." /> : <div className="divide-y divide-[var(--cb-line)]">{state?.movements.map((movement) => <div key={movement.id} className="grid grid-cols-[auto_1fr_auto] items-center gap-3 px-4 py-3.5 sm:px-5"><span className="cb-well grid h-9 w-9 place-items-center rounded-full">{movement.quantityDelta.startsWith('-') ? <ArrowUpRight size={16} /> : <ArrowDownLeft size={16} />}</span><span className="min-w-0"><b className="block truncate">{movement.product.name} · {movement.variant.sku}</b><small className="cb-muted block">{movementTypeLabel(movement.type)} · {movement.warehouse.name} · {movement.source.reference ?? movement.source.id.slice(0, 8)}</small></span><span className="text-right"><b>{movement.quantityDelta}</b><small className="cb-muted block">{new Date(movement.createdAt).toLocaleString(locale)}</small></span></div>)}{!movementCount && <EmptyState title="Belum ada pergerakan" message="Saldo awal dan koreksi stok akan tercatat di sini." />}</div>}</section>}

    {dialog && mode === 'live' && <DialogShell title={dialogTitle(dialog, editing)} onClose={() => { setDialog(null); setEditing(null); }}>
      {dialog === 'product' && <form className="grid gap-3" onSubmit={saveProduct}>
        <Field label="Nama produk"><input className="cb-input" name="name" required maxLength={160} defaultValue={editing?.name} /></Field>
        <Field label="SKU"><input className="cb-input" name="sku" required maxLength={80} defaultValue={editing?.variants[0]?.sku} disabled={Boolean(editing)} /></Field>
        <Field label="Barcode"><input className="cb-input" name="barcode" maxLength={80} defaultValue={editing?.variants[0]?.barcode ?? ''} disabled={Boolean(editing)} /></Field>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2"><Field label="Harga jual"><input className="cb-input" name="sellingPrice" inputMode="decimal" pattern="[0-9]+(\.[0-9]{1,4})?" required defaultValue={editing?.variants[0]?.sellingPrice} /></Field><Field label="HPP per unit"><input className="cb-input" name="unitCost" inputMode="decimal" pattern="[0-9]+(\.[0-9]{1,4})?" defaultValue={editing?.variants[0]?.unitCost ?? ''} placeholder="Opsional" /></Field></div>
        {!editing && <Field label="Satuan dasar"><select className="cb-input" name="baseUnitId" required defaultValue=""><option value="" disabled>Pilih satuan</option>{state?.units.map((unit) => <option key={unit.id} value={unit.id}>{unit.name} ({unit.code})</option>)}</select></Field>}
        <Field label="Kategori"><select className="cb-input" name="categoryId" defaultValue={editing?.category?.id ?? ''}><option value="">Tanpa kategori</option>{state?.categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></Field>
        <Field label="Deskripsi"><textarea className="cb-input min-h-20 py-2" name="description" maxLength={1000} defaultValue={editing?.description ?? ''} /></Field>
        {editing && <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="isActive" defaultChecked={editing.isActive} />Produk aktif</label>}
        <FormActions busy={busy} onCancel={() => setDialog(null)} />
        {!editing && state?.units.length === 0 && <p className="cb-muted m-0 text-xs">Buat satuan terlebih dahulu menggunakan tombol Satuan.</p>}
      </form>}
      {dialog === 'category' && <form className="grid gap-3" onSubmit={(event) => { const name = String(new FormData(event.currentTarget).get('name') ?? ''); void withSubmit(event, () => createCategory(organizationId, name), 'Kategori berhasil ditambahkan.'); }}><Field label="Nama kategori"><input className="cb-input" name="name" required maxLength={100} /></Field><FormActions busy={busy} onCancel={() => setDialog(null)} /></form>}
      {dialog === 'unit' && <form className="grid gap-3" onSubmit={(event) => { const form = new FormData(event.currentTarget); void withSubmit(event, () => createUnit(organizationId, { code: String(form.get('code')), name: String(form.get('name')), allowsFraction: form.get('allowsFraction') === 'on' }), 'Satuan berhasil ditambahkan.'); }}><div className="grid grid-cols-2 gap-3"><Field label="Kode"><input className="cb-input" name="code" required maxLength={20} placeholder="PCS" /></Field><Field label="Nama"><input className="cb-input" name="name" required maxLength={60} placeholder="Pcs" /></Field></div><label className="flex items-center gap-2 text-sm"><input type="checkbox" name="allowsFraction" />Menerima jumlah pecahan</label><FormActions busy={busy} onCancel={() => setDialog(null)} /></form>}
      {dialog === 'warehouse' && <form className="grid gap-3" onSubmit={(event) => { const form = new FormData(event.currentTarget); void withSubmit(event, () => createWarehouse(organizationId, { code: String(form.get('code')), name: String(form.get('name')) }), 'Gudang berhasil ditambahkan.'); }}><Field label="Kode gudang"><input className="cb-input" name="code" required maxLength={40} placeholder="UTAMA" /></Field><Field label="Nama gudang"><input className="cb-input" name="name" required maxLength={120} placeholder="Gudang Utama" /></Field><FormActions busy={busy} onCancel={() => setDialog(null)} /></form>}
      {dialog === 'movement' && <form className="grid gap-3" onSubmit={saveMovement}>
        <Field label="Produk / varian"><select className="cb-input" required value={selectedVariant} onChange={(event) => setSelectedVariant(event.target.value)}>{state?.products.flatMap((product) => product.variants.filter((variant) => variant.isActive).map((variant) => <option key={variant.id} value={variant.id}>{product.name} · {variant.sku}</option>))}</select></Field>
        <Field label="Jenis mutasi"><select name="type" className="cb-input" value={movementType} onChange={(event) => setMovementType(event.target.value)}><option value="OPENING_BALANCE">Saldo awal</option><option value="STOCK_ADJUSTMENT">Penyesuaian</option><option value="RETURN">Retur</option><option value="TRANSFER">Transfer gudang</option></select></Field>
        <Field label="Kuantitas"><input name="quantity" className="cb-input" inputMode="decimal" pattern="[0-9]+(\.[0-9]{1,4})?" required /></Field>
        {movementType === 'TRANSFER' ? <div className="grid grid-cols-2 gap-3"><Field label="Gudang asal"><select className="cb-input" name="sourceWarehouseId" required defaultValue=""><option value="">Pilih gudang asal</option>{state?.warehouses.filter((warehouse) => warehouse.status === 'ACTIVE').map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>)}</select></Field><Field label="Gudang tujuan"><select className="cb-input" name="destinationWarehouseId" required defaultValue=""><option value="">Pilih gudang tujuan</option>{state?.warehouses.filter((warehouse) => warehouse.status === 'ACTIVE').map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>)}</select></Field></div> : <Field label="Gudang"><select name="warehouseId" className="cb-input" required defaultValue=""><option value="">Pilih gudang</option>{state?.warehouses.filter((warehouse) => warehouse.status === 'ACTIVE').map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>)}</select></Field>}
        {(movementType === 'STOCK_ADJUSTMENT' || movementType === 'RETURN') && <Field label="Arah pergerakan"><select name="direction" className="cb-input" defaultValue="IN"><option value="IN">Stok masuk</option><option value="OUT">Stok keluar</option></select></Field>}
        {movementType !== 'TRANSFER' && <Field label="HPP per unit (opsional)"><input name="unitCost" className="cb-input" inputMode="decimal" pattern="[0-9]+(\.[0-9]{1,4})?" /></Field>}
        <Field label="Referensi"><input name="reference" className="cb-input" maxLength={100} placeholder="Nomor dokumen" /></Field>
        <FormActions busy={busy} onCancel={() => setDialog(null)} />
      </form>}
    </DialogShell>}
  </main>;
}

function formatMoney(decimal: string, currency: string, locale: string) {
  const [integer = '0', fraction] = decimal.split('.');
  const formatter = new Intl.NumberFormat(locale, { style: 'currency', currency, maximumFractionDigits: 0 });
  const parts = formatter.formatToParts(BigInt(integer));
  const lastInteger = parts.map((part) => part.type).lastIndexOf('integer');
  const fractional = fraction?.replace(/0+$/, '');
  if (fractional && lastInteger >= 0) {
    const separator = new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).formatToParts(1n).find((part) => part.type === 'decimal')?.value ?? '.';
    parts.splice(lastInteger + 1, 0, { type: 'decimal', value: separator }, { type: 'fraction', value: fractional });
  }
  return parts.map((part) => part.value).join('');
}

class DecimalAccumulator {
  private value = 0n;
  plus(raw: string) {
    const negative = raw.startsWith('-'); const [whole, part = ''] = raw.replace('-', '').split('.');
    const scale = 10_000n; const value = BigInt(whole || '0') * scale + BigInt(part.padEnd(4, '0').slice(0, 4));
    this.value += negative ? -value : value; return this;
  }
  toString() {
    const sign = this.value < 0 ? '-' : ''; const absolute = this.value < 0 ? -this.value : this.value;
    const whole = absolute / 10_000n; const fraction = absolute % 10_000n;
    return `${sign}${whole}${fraction === 0n ? '' : `.${fraction.toString().padStart(4, '0').replace(/0+$/, '')}`}`;
  }
}

function BalanceRow({ balance }: { balance: Balance }) {
  return <tr className="border-t border-[var(--cb-line)]"><td className="px-4 py-3.5"><b>{balance.warehouse.name}</b><small className="cb-muted mt-1 block">{balance.warehouse.code}</small></td><td className="px-4 py-3.5">{balance.product.name}</td><td className="px-4 py-3.5">{balance.variant.sku}</td><td className="px-4 py-3.5">{balance.quantity}</td><td className="px-4 py-3.5">{balance.warehouse.status === 'ACTIVE' ? 'Aktif' : 'Nonaktif'}</td></tr>;
}
function movementTypeLabel(type: string) { return ({ OPENING_BALANCE: 'Saldo awal', PURCHASE_RECEIPT: 'Penerimaan pembelian', SALE: 'Penjualan', TRANSFER_IN: 'Transfer masuk', TRANSFER_OUT: 'Transfer keluar', STOCK_ADJUSTMENT: 'Penyesuaian', RETURN: 'Retur' } as Record<string, string>)[type] ?? type; }
function dialogTitle(dialog: Dialog, product: Product | null) { return dialog === 'product' ? product ? 'Edit produk' : 'Tambah produk' : dialog === 'unit' ? 'Tambah satuan' : dialog === 'category' ? 'Tambah kategori' : dialog === 'warehouse' ? 'Tambah gudang' : 'Catat pergerakan stok'; }
function Field({ label, children }: { label: string; children: ReactNode }) { return <label className="grid gap-1.5 text-xs font-semibold">{label}{children}</label>; }
function FormActions({ busy, onCancel }: { busy: boolean; onCancel: () => void }) { return <div className="mt-2 flex justify-end gap-2"><button className="cb-btn cb-btn-ghost cb-btn-sm" type="button" onClick={onCancel}>Batal</button><button className="cb-btn cb-btn-ink cb-btn-sm" type="submit" disabled={busy}>{busy && <LoaderCircle size={14} className="animate-spin" />}{busy ? 'Menyimpan' : 'Simpan'}</button></div>; }
function DialogShell({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) { return <div className="fixed inset-0 z-[100] grid place-items-center bg-black/40 p-3" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><section className="cb-pane max-h-[min(90dvh,780px)] w-full max-w-xl overflow-y-auto rounded-[24px] p-5 text-[var(--cb-text)] sm:p-6" role="dialog" aria-modal="true" aria-labelledby="catalog-dialog-title"><header className="mb-4 flex items-center"><h2 className="m-0 flex-1 text-lg font-bold" id="catalog-dialog-title">{title}</h2><button type="button" className="cb-btn cb-btn-ghost cb-btn-sm" onClick={onClose} aria-label="Tutup"><X size={15} /></button></header>{children}</section></div>; }
function EmptyState({ title, message, action }: { title: string; message: string; action?: ReactNode }) { return <div className="grid justify-items-center gap-2 px-5 py-12 text-center"><span className="cb-well grid h-11 w-11 place-items-center rounded-full"><Archive size={18} /></span><h3 className="m-0 text-sm font-bold">{title}</h3><p className="cb-muted m-0 max-w-sm text-sm">{message}</p>{action && <div className="mt-2">{action}</div>}</div>; }
