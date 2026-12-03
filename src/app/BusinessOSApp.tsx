import { lazy, Suspense, useEffect, useState } from 'react';
import { AlertCircle, RefreshCw, Shapes } from 'lucide-react';
import { advanceOrder, DashboardApiError, loadDashboard, type DashboardResponse } from '../modules/dashboard/contract';
import { adaptDashboardData } from '../modules/dashboard/corbel-adapter';

const CorbelDashboard = lazy(() => import('../components/ui/corbel-sales-dashboard'));
const PointOfSalePage = lazy(() => import('../modules/pos/PointOfSalePage').then((module) => ({ default: module.PointOfSalePage })));
const ProductCatalogPage = lazy(() => import('../modules/catalog/ProductCatalogPage').then((module) => ({ default: module.ProductCatalogPage })));

type State = { status: 'loading' } | { status: 'ready'; response: DashboardResponse } | { status: 'error'; message: string; statusCode?: number };

export function BusinessOSApp() {
  const [state, setState] = useState<State>({ status: 'loading' });
  const [retry, setRetry] = useState(0);
  const [posOpen, setPosOpen] = useState(false);
  const [catalogOpen, setCatalogOpen] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setState({ status: 'loading' });
    loadDashboard(controller.signal).then(
      (response) => setState({ status: 'ready', response }),
      (error: unknown) => {
        if (error instanceof DOMException && error.name === 'AbortError') return;
        setState({ status: 'error', message: error instanceof Error ? error.message : 'Terjadi kesalahan saat memuat workspace.', statusCode: error instanceof DashboardApiError ? error.status : undefined });
      },
    );
    return () => controller.abort();
  }, [retry]);

  if (state.status === 'loading') return <StatusScreen title="Memuat workspace" message="Memeriksa sesi dan mengambil data organisasi." />;
  if (state.status === 'error') return <StatusScreen title={state.statusCode === 401 ? 'Sesi BusinessOS tidak ditemukan' : 'Workspace belum tersambung'} message={state.message} retry={() => setRetry((n) => n + 1)} />;

  const { organization, user, data } = state.response;
  return <Suspense fallback={<StatusScreen title="Memuat dashboard" message="Menyiapkan tampilan BusinessOS." />}><>
    {state.response.workspaceMode === 'demo' && <div className="businessos-demo-label" role="note">Database lokal · data simulasi untuk pengembangan</div>}
    <CorbelDashboard
      storeName={organization.name}
      ownerName={user.displayName}
      ownerEmail={user.email}
      currency={organization.currency}
      locale={organization.locale}
      timeZone={organization.timeZone}
      dashboardData={adaptDashboardData(data)}
      onAdvanceOrder={async (id) => { await advanceOrder(id); setRetry((n) => n + 1); }}
      onOpenPos={() => setPosOpen(true)}
      isPosOpen={posOpen}
      posView={<Suspense fallback={<div className="cb-pane p-6 text-sm" role="status">Memuat kasir…</div>}><PointOfSalePage currency={organization.currency} locale={organization.locale} onBack={() => { setPosOpen(false); setRetry((n) => n + 1); }} /></Suspense>}
      onOpenCatalog={() => setCatalogOpen(true)}
      isCatalogOpen={catalogOpen}
      catalogView={<Suspense fallback={<div className="cb-pane p-6 text-sm" role="status">Memuat katalog…</div>}><ProductCatalogPage organizationId={organization.id} mode={state.response.workspaceMode} role={user.role} currency={organization.currency} locale={organization.locale} onBack={() => { setCatalogOpen(false); setRetry((n) => n + 1); }} /></Suspense>}
    />
  </></Suspense>;
}

function StatusScreen({ title, message, retry }: { title: string; message: string; retry?: () => void }) {
  return <main className="businessos-status"><a className="businessos-wordmark" href="/"><span><Shapes size={19} /></span>BusinessOS</a><section><AlertCircle size={22} /><h1>{title}</h1><p>{message}</p>{retry && <button type="button" onClick={retry}><RefreshCw size={15} /> Coba lagi</button>}</section></main>;
}
