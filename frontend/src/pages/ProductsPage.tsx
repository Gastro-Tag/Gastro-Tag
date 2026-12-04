import { useEffect, useState, useCallback } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router';
import {
  Plus, Search, Filter, RefreshCw, Trash2, Tag,
  Package, ChevronDown, Utensils, Refrigerator, Snowflake, Calendar,
  Edit2, Boxes
} from 'lucide-react';
import { productApi } from '@/services';
import type { Product, ProductFilters, ProductStatus, ProductStorageFilter } from '@/types';
import { FilterChips, type FilterOption } from '@/components/ui/FilterChips';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { EmptyState }  from '@/components/ui/EmptyState';
import { Pagination }  from '@/components/ui/Pagination';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { InlineLoader } from '@/components/ui/Spinner';
import { LoadError } from '@/components/ui/LoadError';
import { useToastContext } from '@/components/ui/Toast';
import { useDebounce }   from '@/hooks/useDebounce';
import { formatBR, productStatusLabel } from '@/utils/date';
import { cn } from '@/utils/cn';
import { diasText } from '@/utils/vencimento';
import { extractError } from '@/services/api';
import { useAuthStore } from '@/store/authStore';

const STORAGE_OPTIONS: FilterOption<ProductStorageFilter>[] = [
  { value: 'refrigerado', label: 'Refrigerado' },
  { value: 'congelado',   label: 'Congelado' },
  { value: 'ambiente',    label: 'Ambiente' },
];

// ── Filter tab config ────────────────────────────────────
const statusTabs: { value: ProductStatus; label: string }[] = [
  { value: 'all',      label: 'Todos os itens' },
  { value: 'valid',    label: 'Lote em dia' },
  { value: 'expiring', label: 'Lote vence em 7 dias' },
  { value: 'expired',  label: 'Lote vencido' },
  { value: 'no_lot',   label: 'Sem lote' },
  { value: 'recent',   label: 'Recentes' },
];

export function ProductsPage() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  // Vindo dos botões "Etiquetar um produto": guarda só na entrada (o filtro reescreve a URL e perde o state).
  const [showLabelHint] = useState(() => (location.state as { etiquetar?: boolean } | null)?.etiquetar === true);
  const { toast } = useToastContext();
  const isAdmin = useAuthStore((state) => state.user?.role === 'ADMIN');

  // ── State ──────────────────────────────────────────────
  const [products, setProducts]     = useState<Product[]>([]);
  const [meta, setMeta]             = useState({ total: 0, totalPages: 1, page: 1 });
  const [loading, setLoading]       = useState(true);
  const [loadError, setLoadError]   = useState('');
  const [removing, setRemoving]     = useState(false);
  const [categories, setCategories] = useState<string[]>([]);
  const [toDelete, setToDelete]     = useState<Product | null>(null);
  // Abre já aberto quando a URL traz filtro marcado, para ele não ficar escondido.
  const [filtersOpen, setFiltersOpen] = useState(() => params.has('storage') || params.has('category'));

  // ── Filters from URL ───────────────────────────────────
  const [search,   setSearch]   = useState(params.get('search')   ?? '');
  const [status,   setStatus]   = useState<ProductStatus>((params.get('status')  as ProductStatus) ?? 'all');
  const [storage,  setStorage]  = useState<ProductStorageFilter[]>(() =>
    params.getAll('storage').filter((v): v is ProductStorageFilter => STORAGE_OPTIONS.some((o) => o.value === v)));
  const [category, setCategory] = useState<string[]>(() => params.getAll('category').filter(Boolean));
  const [sort,     setSort]     = useState(params.get('sort')     ?? 'name');
  const [order,    setOrder]    = useState<'asc'|'desc'>((params.get('order') as 'asc'|'desc') ?? 'asc');
  const [page,     setPage]     = useState(Number(params.get('page')) || 1);

  const debouncedSearch = useDebounce(search, 400);

  // ── Load categories once ───────────────────────────────
  useEffect(() => {
    // Sem categorias o filtro só fica vazio; sessão encerrada já leva ao login.
    productApi.getCategories().then((r) => setCategories(r.data.data)).catch(() => undefined);
  }, []);

  // ── Fetch ──────────────────────────────────────────────
  const fetchProducts = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const filters: ProductFilters = {
        search:   debouncedSearch || undefined,
        status:   status !== 'all' ? status : undefined,
        storage:  storage.length ? storage : undefined,
        category: category.length ? category : undefined,
        sort:     (sort as any) || 'name',
        order,
        page,
        limit:    15,
      };
      // Sync URL
      const p = new URLSearchParams();
      if (debouncedSearch) p.set('search', debouncedSearch);
      if (status !== 'all') p.set('status', status);
      storage.forEach((v) => p.append('storage', v));
      category.forEach((v) => p.append('category', v));
      p.set('sort', sort); p.set('order', order); p.set('page', String(page));
      setParams(p, { replace: true });

      const res = await productApi.list(filters);
      setProducts(res.data.data);
      setMeta({ total: res.data.meta.total, totalPages: res.data.meta.totalPages, page: res.data.meta.page });
    } catch (err) {
      setLoadError(extractError(err));
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, status, storage, category, sort, order, page, setParams]);

  useEffect(() => { fetchProducts(); }, [fetchProducts]);

  // ── Delete ─────────────────────────────────────────────
  async function confirmDelete() {
    if (!toDelete || removing) return;
    setRemoving(true);
    try {
      await productApi.remove(toDelete.id);
      toast(`"${toDelete.name}" desativado.`, 'success');
      setToDelete(null);
      fetchProducts();
    } catch (err) {
      toast(extractError(err), 'error');
    } finally {
      setRemoving(false);
    }
  }

  // ── Reset page when filters change ─────────────────────
  function changeFilter<T>(setter: (v: T) => void) {
    return (v: T) => { setter(v); setPage(1); };
  }

  return (
    <div className="space-y-6">

      {showLabelHint && !loading && products.length > 0 && (
        <p role="status" className="notice rounded-2xl bg-brand-50 px-4 py-3 text-sm font-bold text-charcoal-800">
          Escolha o produto para etiquetar: toque em Etiquetar no produto.
        </p>
      )}

      {/* ── Header ──────────────────────────────────── */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-charcoal-800 tracking-tight">
            Controle de produtos
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-1 font-medium">
            {meta.total} {meta.total === 1 ? 'produto cadastrado' : 'produtos cadastrados no catálogo'}
          </p>
        </div>
        {isAdmin && (
          <button
            className="btn btn-primary shadow-sm"
            onClick={() => navigate('/products/new')}
          >
            <Plus className="w-4 h-4 text-brand-400" />
            <span>Novo produto</span>
          </button>
        )}
      </div>

      {/* ── Status Tabs (Clean Pills) ───────────────── */}
      <div className="flex items-center gap-1.5 p-1 rounded-2xl bg-white border border-slate-200/80 shadow-xs overflow-x-auto">
        {statusTabs.map((tab) => {
          const isActive = status === tab.value;
          return (
            <button
              key={tab.value}
              onClick={() => changeFilter(setStatus)(tab.value)}
              className={cn(
                'px-3.5 py-2 rounded-xl text-xs font-bold transition-all whitespace-nowrap shrink-0',
                isActive
                  ? 'bg-charcoal-800 text-white shadow-xs'
                  : 'text-slate-600 hover:text-charcoal-800 hover:bg-slate-50'
              )}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* ── Search + Filter Bar ─────────────────────── */}
      <div className="space-y-3">
        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="relative min-w-0 flex-1">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              placeholder="Buscar por nome do produto ou marca..."
              className="input pl-10"
            />
          </div>
          <div className="flex gap-2">
            <button
              onClick={() => setFiltersOpen(!filtersOpen)}
              className={cn(
                'btn btn-outline flex-1 sm:flex-none gap-2 text-xs font-bold',
                filtersOpen && 'border-charcoal-800 bg-slate-100 text-charcoal-800'
              )}
              aria-expanded={filtersOpen}
            >
              <Filter className="h-4 w-4" />
              <span>Filtros</span>
              <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', filtersOpen && 'rotate-180')} />
            </button>
            <button
              onClick={fetchProducts}
              className="btn btn-outline px-3"
              aria-label="Atualizar lista"
              title="Atualizar lista"
            >
              <RefreshCw className={cn('h-4 w-4 text-slate-500', loading && 'animate-spin')} />
            </button>
          </div>
        </div>

        {/* Advanced filters dropdown card */}
        {filtersOpen && (
          <div className="card grid grid-cols-1 gap-4 p-5 sm:grid-cols-2 bg-white">
            <FilterChips
              label="Armazenamento"
              options={STORAGE_OPTIONS}
              selected={storage}
              onChange={changeFilter(setStorage)}
            />
            <FilterChips
              label="Categoria"
              options={[...new Set([...categories, ...category])].map((c) => ({ value: c, label: c }))}
              selected={category}
              onChange={changeFilter(setCategory)}
            />
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                Ordenar por
              </label>
              <select value={sort} onChange={(e) => changeFilter(setSort)(e.target.value)} className="input text-xs">
                <option value="name">Nome do produto</option>
                <option value="brand">Marca</option>
                <option value="date">Data de validade</option>
                <option value="created">Data de cadastro</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                Ordem
              </label>
              <select value={order} onChange={(e) => changeFilter(setOrder)(e.target.value as 'asc'|'desc')} className="input text-xs">
                <option value="asc">Crescente (A → Z / Antigos)</option>
                <option value="desc">Decrescente (Z → A / Novos)</option>
              </select>
            </div>
          </div>
        )}
      </div>

      {/* ── Product List ────────────────────────────── */}
      {loading ? (
        <InlineLoader text="Carregando produtos…" />
      ) : loadError ? (
        <LoadError title="Não foi possível carregar os produtos." message={loadError} onRetry={() => void fetchProducts()} />
      ) : products.length === 0 ? (
        <EmptyState
          icon="📦"
          title="Nenhum produto encontrado"
          desc={debouncedSearch ? `Sem resultados para "${debouncedSearch}".` : 'Cadastre seu primeiro produto para começar a rotulagem.'}
          action={isAdmin ? (
            <button className="btn btn-primary" onClick={() => navigate('/products/new')}>
              <Plus className="w-4 h-4 text-brand-400" /> Cadastrar produto
            </button>
          ) : undefined}
        />
      ) : (
        <>
          <div className="space-y-3">
            {products.map((p) => (
              <ProductCard
                key={p.id}
                product={p}
                onLabel={() => navigate(`/labels/new?productId=${p.id}`)}
                onEdit={() => navigate(`/products/${p.id}/edit`)}
                onLots={() => navigate(`/products/${p.id}/lots`)}
                onDelete={() => setToDelete(p)}
              />
            ))}
          </div>
          <Pagination page={meta.page} totalPages={meta.totalPages} onPage={setPage} />
        </>
      )}

      {/* ── Confirm delete ───────────────────────────── */}
      <ConfirmDialog
        open={!!toDelete}
        title="Desativar produto"
        body={`Desativar "${toDelete?.name}"? O produto deixa de aparecer na lista e não pode mais ser etiquetado. Etiquetas, lotes e regras já registrados continuam no histórico. Por enquanto não há botão para reativar pela tela.`}
        confirmLabel="Desativar"
        danger
        busy={removing}
        onConfirm={confirmDelete}
        onCancel={() => setToDelete(null)}
      />
    </div>
  );
}

// ── Product Card Component (Matching Reference) ─────────
function ProductCard({ product: p, onLabel, onEdit, onLots, onDelete }: {
  product:  Product;
  onLabel:  () => void;
  onEdit:   () => void;
  onLots:   () => void;
  onDelete: () => void;
}) {
  const isAdmin = useAuthStore((state) => state.user?.role === 'ADMIN');

  // Badge squircle icon styling based on status
  const iconStyle =
    p.computedStatus === 'expired'  ? 'bg-rose-50 text-rose-600' :
    p.computedStatus === 'expiring' ? 'bg-amber-50 text-amber-600' :
    p.computedStatus === 'no_lot'   ? 'bg-slate-100 text-slate-600' :
    'bg-emerald-50 text-emerald-600';

  return (
    <div className="card p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-all hover:border-slate-300/80 hover:shadow-card-hover group">

      {/* Left Item Info */}
      <div className="flex items-start gap-4 min-w-0 flex-1">
        <div className={cn('w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 shadow-2xs', iconStyle)}>
          <Utensils className="w-5 h-5" />
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2 mb-1">
            <h3 className="font-bold text-charcoal-800 text-base group-hover:text-brand-600 transition-colors truncate">
              {p.name}
            </h3>
            <StatusBadge
              status={p.computedStatus}
              label={productStatusLabel(p)}
            />
          </div>

          <div className="text-xs text-slate-500 flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-medium text-slate-600">{p.brand}</span>
            {p.category && <span>• {p.category}</span>}
            {p.unit && <span>({p.unit})</span>}
          </div>

          <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
            <span className="inline-flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-slate-500" />
              {p.nextExpiryDate
                ? <span>Próximo lote vence: <strong className="text-charcoal-800">{formatBR(p.nextExpiryDate)}</strong></span>
                : <span>{p.computedStatus === 'no_lot' ? 'Nenhum lote em uso' : 'Todos os lotes vencidos'}</span>}
            </span>

            {p.daysValidRefrigerated > 0 && (
              <span className="tag">
                <Refrigerator className="w-3 h-3" />
                <span>Refrigerado: {diasText(p.daysValidRefrigerated)}</span>
              </span>
            )}

            {p.daysValidFrozen > 0 && (
              <span className="tag">
                <Snowflake className="w-3 h-3" />
                <span>Congelado: {diasText(p.daysValidFrozen)}</span>
              </span>
            )}

            {(p.daysValidAmbient ?? 0) > 0 && (
              <span className="tag">
                <Package className="w-3 h-3" />
                <span>Ambiente: {diasText(p.daysValidAmbient ?? 0)}</span>
              </span>
            )}

            {p.pendingLotCount > 0 && (
              <span className="badge badge-expiring">
                Lote a revisar
              </span>
            )}

            <span className="text-[11px] text-slate-600 font-medium">
              {p.labelCount} {p.labelCount === 1 ? 'etiqueta gerada' : 'etiquetas geradas'}
            </span>
          </div>
        </div>
      </div>

      {/* Right Actions */}
      <div className="flex items-center gap-2 pt-3 sm:pt-0 border-t sm:border-t-0 border-slate-100 shrink-0">
        <button
          onClick={onLabel}
          className="btn btn-accent btn-sm flex-1 sm:flex-none gap-1.5 shadow-xs"
        >
          <Tag className="w-3.5 h-3.5" />
          <span>Etiquetar</span>
        </button>

        {isAdmin && (
          <button
            onClick={onLots}
            className="btn btn-outline btn-sm px-3 text-slate-600"
            title="Lotes do produto"
          >
            <Boxes className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Lotes</span>
          </button>
        )}

        {isAdmin && (
          <button
            onClick={onEdit}
            className="btn btn-outline btn-sm px-3 text-slate-600"
            title="Editar produto"
          >
            <Edit2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Editar</span>
          </button>
        )}

        {isAdmin && (
          <button
            onClick={onDelete}
            className="btn btn-ghost btn-sm p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50"
            aria-label={`Desativar ${p.name}`}
            title="Desativar produto"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );
}
